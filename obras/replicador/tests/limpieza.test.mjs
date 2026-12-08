// La réplica no puede traer precios ajenos ni un catálogo interminable.
//
// El fallo, medido en producción con la obra `floristeria-en-chapinero`: al
// replicar tres floristerías reales, la propuesta A se quedó con los precios de
// la referencia (`$ 179.900`, `$ 170 910`, `$ 900 000`) y la B con 20.000 px de
// tarjetas de producto iguales, porque el mecanismo de réplica copia lo que hay y
// la referencia era una tienda.
//
// Aquí se fija, sobre fixtures escritos a mano y con el mismo camino que usa el
// estudio (`capturarEsqueleto`):
//
//   · una página con precios y botón de carrito sale sin precios y sin carrito;
//   · lo quitado se anota en el informe, con su motivo y su número;
//   · 30 bloques repetidos de la misma forma se quedan en 6, y se anota;
//   · una página que pasa del tope de alto se recorta por sus bloques repetidos
//     hasta bajar de 12.000 px;
//   · una página sin precios ni repeticiones no se toca.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { capturarEsqueleto, textoPlano } from '../lib/esqueleto.mjs';
import { temporal } from './helpers/entorno.mjs';

const RAIZ = path.resolve(import.meta.dirname, '..');
const FIXTURES = path.join(RAIZ, 'tests', 'fixtures');

const CAP_REPETIDOS = 6;
const TOPE_ALTO = 12_000;

// Una captura por fixture, y una sola: cada una abre su navegador y lo cierra.
const capturas = new Map();
function capturar(nombre) {
  if (capturas.has(nombre)) return capturas.get(nombre);
  const promesa = capturarEsqueleto({
    url: `file://${path.join(FIXTURES, nombre)}`,
    destino: temporal(`esqueleto-${nombre.replace('.html', '')}`),
  }).then(({ directorio, esqueleto }) => ({
    directorio,
    esqueleto,
    html: fs.readFileSync(path.join(directorio, 'plantilla.html'), 'utf8'),
  }));
  capturas.set(nombre, promesa);
  return promesa;
}

const motivos = (esqueleto, patron) =>
  (esqueleto.quitado || []).filter((q) => patron.test(q.motivo || ''));

// --- 1. precios y carrito ----------------------------------------------------

test('una página con precios y carrito sale sin ninguno de los dos', async () => {
  const { html } = await capturar('pagina-tienda.html');
  const visible = textoPlano(html);

  // Ni un precio con forma de precio.
  const precios = [...visible.matchAll(/[$€]\s?\d|\d\s?[$€]/g)].map((m) => m[0]);
  assert.deepEqual(precios, [], `quedaron precios de la referencia: ${precios.join(', ')}`);
  assert.ok(!/IVA incluido/i.test(visible), 'quedó un «IVA incluido» de la referencia');
  assert.ok(!/\bPrecio\s*:/i.test(visible), 'quedó una etiqueta «Precio:» de la referencia');

  // Ni un botón que invite a comprar o a llenar la cesta.
  assert.ok(!/a[ñn]adir al carrito/i.test(visible), 'quedó un «Añadir al carrito»');
  assert.ok(!/comprar ahora/i.test(visible), 'quedó un «Comprar ahora»');
  assert.ok(!/finalizar compra|\bcheckout\b/i.test(visible), 'quedó un paso de compra');
});

test('se anota qué se quitó, con motivo', async () => {
  const { esqueleto } = await capturar('pagina-tienda.html');

  const dePrecio = motivos(esqueleto, /precio/i);
  const deCarrito = motivos(esqueleto, /carrito|compra/i);
  assert.ok(dePrecio.length > 0, 'no anotó ningún precio quitado');
  assert.ok(deCarrito.length > 0, 'no anotó ningún botón de compra quitado');
  for (const quitado of [...dePrecio, ...deCarrito]) {
    assert.ok(typeof quitado.motivo === 'string' && quitado.motivo.length > 3, JSON.stringify(quitado));
  }

  // Y el recuento queda en el informe, no solo la lista.
  assert.ok(esqueleto.limpieza.precios > 0, JSON.stringify(esqueleto.limpieza));
  assert.ok(esqueleto.limpieza.carrito > 0, JSON.stringify(esqueleto.limpieza));
});

// --- 2. el catálogo interminable --------------------------------------------

test('30 bloques repetidos se quedan en 6 y lo anota', async () => {
  const { esqueleto, html } = await capturar('pagina-tienda.html');

  const tarjetas = (html.match(/class="producto\b/g) || []).length;
  assert.equal(tarjetas, CAP_REPETIDOS, `quedaron ${tarjetas} tarjetas de 30`);

  const grupo = (esqueleto.recorte?.grupos || []).find((g) => g.tenia === 30);
  assert.ok(grupo, `no anotó el grupo de 30: ${JSON.stringify(esqueleto.recorte)}`);
  assert.equal(grupo.quedan, CAP_REPETIDOS);
  assert.equal(grupo.quitados, 30 - CAP_REPETIDOS);

  // Las seis que quedan son las seis primeras, no seis cualesquiera.
  for (const i of [1, 2, 3, 4, 5, 6]) assert.ok(html.includes(`id="tarjeta-${i}"`), `falta la tarjeta ${i}`);
  for (const i of [7, 30]) assert.ok(!html.includes(`id="tarjeta-${i}"`), `sobra la tarjeta ${i}`);
});

test('una página que pasa del tope se recorta hasta bajar de 12.000 px', async () => {
  const { esqueleto, html } = await capturar('pagina-alta.html');

  // El listado de la fixture mide más de 12.000 px con los seis bloques que
  // quedarían tras el tope, así que hay que recortar más.
  assert.ok(esqueleto.recorte.alto_antes > TOPE_ALTO, `la fixture no llega al tope: ${esqueleto.recorte.alto_antes}`);
  assert.ok(esqueleto.recorte.por_alto > 0, 'no recortó nada por alto');
  assert.ok(
    esqueleto.recorte.alto_despues <= TOPE_ALTO,
    `la réplica sigue en ${esqueleto.recorte.alto_despues} px`
  );

  const bloques = (html.match(/class="bloque\b/g) || []).length;
  assert.ok(bloques >= 1 && bloques <= CAP_REPETIDOS, `quedaron ${bloques} bloques`);
  assert.ok(html.includes('id="bloque-1"'), 'el recorte no respetó el orden: falta el primero');
  assert.ok(!html.includes('id="bloque-30"'), 'el recorte dejó el último bloque');
});

// --- 3. la que no tiene nada que limpiar ------------------------------------

test('una página sin precios ni repeticiones no se toca', async () => {
  const { esqueleto, html } = await capturar('pagina-sobria.html');
  const visible = textoPlano(html);

  assert.deepEqual(motivos(esqueleto, /precio|carrito|compra/i), [], 'quitó algo que no era precio ni compra');
  assert.deepEqual(esqueleto.recorte.grupos, [], 'recortó bloques que no se repetían');
  assert.equal(esqueleto.recorte.por_alto, 0, 'recortó por alto una página corta');
  assert.equal(esqueleto.limpieza.precios, 0);
  assert.equal(esqueleto.limpieza.carrito, 0);

  // Las tres secciones de la referencia siguen ahí.
  assert.equal((html.match(/<h2/g) || []).length, 3, 'cambió el número de secciones');
  assert.equal((html.match(/<h1/g) || []).length, 1);
  // El esqueleto guarda marcadores, no palabras: el texto de esta fixture ya no
  // está y el sitio de cada frase está reservado.
  assert.ok(/@@rep:/.test(html), 'el esqueleto no se guardó con marcadores');
  assert.ok(!/Mecánica general en el barrio/.test(visible), 'quedó texto de la referencia');
});

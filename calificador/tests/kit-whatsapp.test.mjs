// El botón flotante de WhatsApp no es la identidad del sitio.
//
// Tres corridas reales seguidas publicaron el verde del widget como color del
// negocio: primero como acento, después como fondo (#25d366 con bandas rojas).
// El medidor tiene que excluir el widget por su forma —fijo, anclado a una
// esquina, pocas decenas de píxeles— y el kit tiene que sacar el fondo del área
// pintada más grande, no del elemento que más veces aparece.

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { abrirPagina, cerrarPagina, lanzarNavegador, navegarYEsperar } from '../lib/cdp.mjs';
import { medirPagina } from '../lib/medir.mjs';
import { kitDeMedidas } from '../lib/kit.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(AQUI, 'fixtures');
const VIEWPORT = { ancho: 1440, alto: 900 };

const VERDES_WEB = ['#25d366', '#08b91e', '#128c7e'];

let navegador = null;
const cache = new Map();

async function medirFixture(nombre) {
  if (cache.has(nombre)) return cache.get(nombre);
  const pagina = await abrirPagina(navegador.cdp, VIEWPORT);
  try {
    await navegarYEsperar(navegador.cdp, pagina.sessionId, `file://${path.join(FIXTURES, nombre)}`);
    const medidas = await medirPagina(navegador.cdp, pagina.sessionId);
    cache.set(nombre, medidas);
    return medidas;
  } finally {
    await cerrarPagina(navegador.cdp, pagina.targetId);
  }
}

before(async () => {
  assert.ok(fs.existsSync(path.join(FIXTURES, 'pagina-widget-whatsapp.html')));
  navegador = await lanzarNavegador();
  await medirFixture('pagina-widget-whatsapp.html');
  await medirFixture('pagina-verde-de-verdad.html');
  await medirFixture('pagina-marca-roja-con-widget.html');
});

after(async () => {
  if (navegador) navegador.cerrar();
});

const tokens = (kit) => [
  kit.colores.fondo,
  kit.colores.fondo_secundario,
  kit.colores.acento,
  kit.colores.texto,
].filter(Boolean);

test('el widget flotante queda fuera de la paleta medida', async () => {
  const medidas = await medirFixture('pagina-widget-whatsapp.html');
  const paleta = medidas.estetica.colores;
  assert.deepEqual(
    paleta.fondos.map((f) => f.color),
    ['255,255,255'],
    `la paleta del documento solo es blanca: ${JSON.stringify(paleta.fondos)}`
  );
  assert.ok(
    paleta.widgets_excluidos.some((w) => w.color === '37,211,102'),
    `el botón no se excluyó: ${JSON.stringify(paleta.widgets_excluidos)}`
  );
});

test('página blanca con botón verde de 60x60: el fondo es blanco', async () => {
  const medidas = await medirFixture('pagina-widget-whatsapp.html');
  const kit = kitDeMedidas({ estetica: medidas.estetica });
  assert.ok(kit, 'tiene que haber kit');
  assert.equal(kit.colores.fondo.toLowerCase(), '#ffffff');
  for (const token of tokens(kit)) {
    assert.ok(
      !VERDES_WEB.includes(token.toLowerCase()),
      `el verde de WhatsApp (${token}) no puede ser token del kit`
    );
  }
});

test('el área manda: el fondo es el color que más píxeles pinta', async () => {
  const medidas = await medirFixture('pagina-marca-roja-con-widget.html');
  const paleta = medidas.estetica.colores;
  assert.ok(paleta.area_documento > 0, 'el informe tiene que traer el área del documento');
  const [primero, segundo] = paleta.fondos;
  assert.ok(primero.area >= segundo.area, 'los fondos vienen ordenados por área');
  assert.equal(primero.color, '255,255,255');
});

test('un sitio de marca verde de verdad sí puede tener fondo verde', async () => {
  const medidas = await medirFixture('pagina-verde-de-verdad.html');
  const kit = kitDeMedidas({ estetica: medidas.estetica });
  assert.ok(kit, 'tiene que haber kit');
  assert.equal(kit.colores.fondo.toLowerCase(), '#25d366');
  // Y es legítimo porque el verde pinta el documento, no por el widget.
  assert.ok(
    kit.colores.fondo_area_px / kit.colores.area_documento >= 0.5,
    `el verde cubre ${kit.colores.fondo_area_px} de ${kit.colores.area_documento} px`
  );
});

test('marca roja real con widget: conserva el rojo y descarta el verde', async () => {
  const medidas = await medirFixture('pagina-marca-roja-con-widget.html');
  const kit = kitDeMedidas({ estetica: medidas.estetica });
  assert.ok(kit, 'tiene que haber kit');
  const colores = tokens(kit).map((c) => c.toLowerCase());
  assert.ok(colores.includes('#d4142a'), `se perdió el rojo de la marca: ${colores.join(', ')}`);
  for (const token of colores) {
    assert.ok(!VERDES_WEB.includes(token), `el verde de WhatsApp entró como ${token}`);
  }
  assert.ok(
    kit.descartados.some((d) => d.color === '#25d366' && d.motivo === 'whatsapp'),
    `no consta el descarte del verde: ${JSON.stringify(kit.descartados)}`
  );
});

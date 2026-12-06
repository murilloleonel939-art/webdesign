import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanzarNavegador, abrirPagina, cerrarPagina, navegarYEsperar } from '../lib/cdp.mjs';
import { medirPagina } from '../lib/medir.mjs';
import { puntuarConsistencia, puntuarAdaptabilidad, puntuar } from '../lib/puntuar.mjs';

// Medidas nuevas de la rúbrica de 10 dimensiones, contra fixtures escritos a mano.

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(AQUI, 'fixtures');
const VIEWPORT = { ancho: 1440, alto: 900 };

let navegador = null;
const cache = new Map();

async function medirFixture(nombre) {
  if (cache.has(nombre)) return cache.get(nombre);
  const ruta = path.join(FIXTURES, nombre);
  assert.ok(fs.existsSync(ruta), `falta el fixture ${ruta}`);
  const pagina = await abrirPagina(navegador.cdp, VIEWPORT);
  try {
    await navegarYEsperar(navegador.cdp, pagina.sessionId, `file://${ruta}`);
    const medidas = await medirPagina(navegador.cdp, pagina.sessionId);
    cache.set(nombre, medidas);
    return medidas;
  } finally {
    await cerrarPagina(navegador.cdp, pagina.targetId);
  }
}

before(async () => {
  navegador = await lanzarNavegador();
  // Se miden de una vez para no pagar el arranque de Chromium por test.
  await medirFixture('pagina-conocida.html');
  await medirFixture('pagina-desbordada.html');
  await medirFixture('pagina-pixelada.html');
  await medirFixture('pagina-alineada.html');
  await medirFixture('pagina-desalineada.html');
});

after(async () => {
  if (navegador) navegador.cerrar();
});

test('las cinco fixtures se miden sin errores internos', () => {
  for (const [nombre, medidas] of cache) {
    assert.deepEqual(medidas.errores_medicion, [], `${nombre} reportó errores`);
  }
});

test('medidas.json trae los siete bloques nuevos de la rúbrica', async () => {
  const m = await medirFixture('pagina-conocida.html');
  for (const clave of ['jerarquia', 'estetica', 'consistencia', 'legibilidad', 'navegacion', 'semantica', 'adaptabilidad']) {
    assert.ok(m[clave] && typeof m[clave] === 'object', `falta el bloque ${clave}`);
  }
  // Jerarquía: ratios, pesos, competencia y CTA dominante.
  assert.ok(Number.isFinite(m.jerarquia.escala.ratio_h1_cuerpo));
  assert.ok(Number.isFinite(m.jerarquia.peso.diferencia));
  assert.ok(Number.isFinite(m.jerarquia.competencia_primer_viewport.total));
  assert.ok(m.jerarquia.cta_dominante, 'sin CTA dominante en el primer viewport');
  // Estética: colores, familias, aire y radios/sombras.
  assert.ok(Number.isFinite(m.estetica.colores.fondos_distintos));
  assert.ok(Number.isFinite(m.estetica.colores.textos_distintos));
  assert.ok(Number.isFinite(m.estetica.aire.pct_aire));
  assert.ok(Number.isFinite(m.estetica.familias_tipograficas.cantidad));
  assert.ok(Number.isFinite(m.estetica.radios_y_sombras.radios_distintos));
  // Legibilidad: interlineado y longitud de línea.
  assert.equal(m.legibilidad.line_height.ratio, 1.5);
  assert.equal(m.legibilidad.longitud_linea_px, 640);
  // Semántica y adaptabilidad quedan medidas aunque no haya nav ni main.
  assert.ok(Number.isFinite(m.semantica.main_count));
  assert.equal(m.adaptabilidad.desborde_horizontal_px, 0);
});

test('página con un bloque de 2000px → desborde horizontal detectado y penalizado', async () => {
  const m = await medirFixture('pagina-desbordada.html');
  assert.ok(m.adaptabilidad.desborde_horizontal_px > 0, 'no detectó desborde');
  assert.equal(m.adaptabilidad.hay_desborde, true);
  assert.ok(m.adaptabilidad.elementos_fuera_viewport >= 1, 'no detectó elementos fuera del viewport');
  assert.ok(
    m.adaptabilidad.ejemplos_fuera.some((e) => e.exceso_px > 0),
    'los ejemplos de elementos fuera no traen el exceso en px'
  );
  const regla = puntuarAdaptabilidad(m).reglas.find((r) => r.id === 'ADA.desborde');
  assert.equal(regla.puntos, 3);
});

test('página sin desborde → ADA.desborde da 10', async () => {
  const m = await medirFixture('pagina-conocida.html');
  assert.equal(puntuarAdaptabilidad(m).reglas.find((r) => r.id === 'ADA.desborde').puntos, 10);
});

test('imagen de 50x50 pintada a 600px → marcada como ampliada', async () => {
  const m = await medirFixture('pagina-pixelada.html');
  const imagenes = m.consistencia.imagenes;
  assert.equal(imagenes.total, 1);
  assert.equal(imagenes.medibles, 1);
  assert.equal(imagenes.ampliadas, 1);
  assert.equal(imagenes.pct_ampliadas, 100);
  const detalle = imagenes.detalle[0];
  assert.equal(detalle.natural_px, 50);
  assert.equal(detalle.mostrado_px, 600);
  assert.equal(detalle.ampliada, true);
  assert.ok(detalle.factor < 0.2, `factor inesperado: ${detalle.factor}`);
  const regla = puntuarConsistencia(m).reglas.find((r) => r.id === 'CON.resolucion');
  assert.equal(regla.puntos, 3);
});

test('una imagen con alt correcto no engorda el conteo de imágenes sin alt', async () => {
  const m = await medirFixture('pagina-pixelada.html');
  assert.equal(m.consistencia.imagenes.sin_alt, 0);
  assert.equal(m.semantica.imagenes_sin_alt, 0);
});

test('buena alineación vs desalineada: valores X distintos y notas de consistencia diferentes', async () => {
  const alineada = await medirFixture('pagina-alineada.html');
  const desalineada = await medirFixture('pagina-desalineada.html');

  assert.ok(
    alineada.consistencia.alineacion.valores_x_distintos <= 3,
    `alineada con ${alineada.consistencia.alineacion.valores_x_distintos} bordes distintos`
  );
  assert.ok(
    desalineada.consistencia.alineacion.valores_x_distintos >= 6,
    `desalineada con solo ${desalineada.consistencia.alineacion.valores_x_distintos} bordes distintos`
  );

  const notaAlineada = puntuarConsistencia(alineada).nota;
  const notaDesalineada = puntuarConsistencia(desalineada).nota;
  assert.ok(
    notaAlineada > notaDesalineada,
    `consistencia: alineada ${notaAlineada} debería superar a desalineada ${notaDesalineada}`
  );
  assert.equal(
    puntuarConsistencia(alineada).reglas.find((r) => r.id === 'CON.alineacion').puntos,
    10
  );
  assert.equal(
    puntuarConsistencia(desalineada).reglas.find((r) => r.id === 'CON.alineacion').puntos,
    3
  );

  // Y la nota final también se mueve.
  assert.ok(puntuar(alineada).nota_final > puntuar(desalineada).nota_final);
});

test('la auditoría del número es completa: 10 dimensiones con reglas en cualquier página', async () => {
  const m = await medirFixture('pagina-conocida.html');
  const r = puntuar(m);
  assert.equal(Object.keys(r.dimensiones).length, 10);
  for (const [id, dimension] of Object.entries(r.dimensiones)) {
    assert.ok(dimension.reglas.length > 0, `${id} sin reglas`);
    assert.equal(dimension.peso, 10);
  }
});

test('lo que se sale del viewport dentro de un carrusel recortado no cuenta como desborde roto', async () => {
  const m = await medirFixture('pagina-desbordada.html');
  // El bloque de 2000px en flujo normal sí cuenta; la pista de 3000px dentro de
  // un contenedor con overflow:hidden no.
  assert.equal(m.adaptabilidad.elementos_fuera_viewport, 1);
  assert.ok(
    (m.adaptabilidad.elementos_fuera_excluidos['contenedor recortado'] || 0) >= 1,
    'no registró el elemento recortado como excluido'
  );
  assert.ok(m.adaptabilidad.ejemplos_fuera.every((e) => e.elemento.includes('bloque-gigante')));
});

test('una franja alta sin texto no se toma por el CTA principal: gana el botón con texto', async () => {
  const m = await medirFixture('pagina-pixelada.html');
  const cta = m.jerarquia.cta_dominante;
  assert.ok(cta, 'no encontró CTA dominante');
  assert.match(cta.texto, /Reservar una consulta/);
  assert.ok(cta.alto_px <= 200, `alto inesperado del CTA: ${cta.alto_px}`);
  assert.ok(cta.destaca_sobre_fondo, 'el botón oscuro debería destacar sobre el fondo blanco');
});

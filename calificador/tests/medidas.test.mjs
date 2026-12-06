import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanzarNavegador, abrirPagina, cerrarPagina, navegarYEsperar, capturaPantallaCompleta } from '../lib/cdp.mjs';
import { medirPagina } from '../lib/medir.mjs';

// Compara lo que mide la herramienta en Chromium contra lo escrito a mano en
// tests/fixtures/pagina-conocida.html.

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(AQUI, 'fixtures', 'pagina-conocida.html');
const VIEWPORT = { ancho: 1440, alto: 900 };

let navegador = null;
let pagina = null;
let medidas = null;
let captura = null;

before(async () => {
  assert.ok(fs.existsSync(FIXTURE), `falta el fixture ${FIXTURE}`);
  navegador = await lanzarNavegador();
  pagina = await abrirPagina(navegador.cdp, VIEWPORT);
  await navegarYEsperar(navegador.cdp, pagina.sessionId, `file://${FIXTURE}`);
  medidas = await medirPagina(navegador.cdp, pagina.sessionId);

  const destino = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-test-')), 'captura.png');
  captura = await capturaPantallaCompleta(navegador.cdp, pagina.sessionId, destino, { ancho: VIEWPORT.ancho });
  captura.archivo = destino;
});

after(async () => {
  if (pagina) await cerrarPagina(navegador.cdp, pagina.targetId);
  if (navegador) navegador.cerrar();
});

test('la corrida no dejó errores de medición', () => {
  assert.deepEqual(medidas.errores_medicion, []);
});

test('mide el viewport de escritorio 1440x900', () => {
  assert.deepEqual(medidas.viewport, { ancho: 1440, alto: 900 });
});

test('H1: uno solo, con el texto y 5 palabras escritas en el HTML', () => {
  assert.equal(medidas.h1_count, 1);
  assert.equal(medidas.h1_texto, 'Abogados para empresas en Madrid');
  assert.equal(medidas.h1_palabras, 5);
});

test('title con 4 palabras', () => {
  assert.equal(medidas.title_pagina, 'Prueba de medidas conocidas');
  assert.equal(medidas.title_palabras, 4);
});

test('detecta el subtítulo tras el H1', () => {
  assert.equal(medidas.hay_subtitulo_tras_h1.hay, true);
  assert.equal(medidas.hay_subtitulo_tras_h1.etiqueta, 'p');
});

test('tipografía: body 16px y H1 48px tal como dice el CSS', () => {
  assert.equal(medidas.fuente_body_px, 16);
  assert.equal(medidas.fuente_base_px, 16);
  assert.equal(medidas.escala_tipografica.h1_px, 48);
  assert.equal(medidas.escala_tipografica.h2_px, 28);
});

test('contraste real: párrafo negro sobre blanco = 21:1 y H1 #777 sobre blanco ≈ 4.48', () => {
  assert.equal(medidas.contraste_wcag.parrafo.ratio, 21);
  assert.equal(medidas.contraste_wcag.parrafo.nivel, 'AAA');
  assert.equal(medidas.contraste_wcag.parrafo.indeterminado, false);
  assert.equal(medidas.contraste_wcag.parrafo.color_fondo, 'rgb(255, 255, 255)');
  assert.equal(medidas.contraste_wcag.h1.ratio, 4.48);
  // #777 sobre blanco = 4.4776: se muestra 4.48 y NO alcanza AA (< 4.5).
  assert.ok(medidas.contraste_wcag.h1.ratio_exacto < 4.5);
  assert.equal(medidas.contraste_wcag.h1.nivel, 'falla');
});

test('caracteres por línea salen del ancho real (640px) y del ancho medio de carácter', () => {
  const cpl = medidas.caracteres_por_linea;
  assert.equal(cpl.ancho_px, 640);
  assert.ok(cpl.ancho_medio_caracter_px > 0);
  assert.equal(cpl.caracteres, Math.round(cpl.ancho_px / cpl.ancho_medio_caracter_px));
  assert.equal(cpl.dentro_de_rango, cpl.caracteres >= 45 && cpl.caracteres <= 75);
});

test('contenedor de 640px centrado en 1440 → margen lateral 400px', () => {
  assert.equal(medidas.ancho_contenedor_px, 640);
  assert.ok(Math.abs(medidas.margen_lateral_px - 400) <= 1, `margen inesperado: ${medidas.margen_lateral_px}`);
});

test('salto de nivel heading h2→h4 detectado (no hay h3 en el HTML)', () => {
  assert.equal(medidas.saltos_de_nivel_heading.cantidad, 1);
  assert.deepEqual(medidas.saltos_de_nivel_heading.saltos, ['h2→h4']);
});

test('recoge las familias computadas: Arial en el body y Georgia en el H1', () => {
  const valores = medidas.familias_tipograficas_distintas.valores.join(' | ');
  assert.match(valores, /Arial, sans-serif/);
  assert.match(valores, /Georgia, serif/);
  // El <button> no hereda: Chromium le pone font-family:Arial. El set es literal
  // sobre las cadenas computadas, así que "Arial" y "Arial, sans-serif" cuentan
  // como dos entradas distintas (2 familias declaradas + el botón = 3).
  assert.ok(
    medidas.familias_tipograficas_distintas.cantidad >= 2 && medidas.familias_tipograficas_distintas.cantidad <= 3,
    `cantidad inesperada: ${medidas.familias_tipograficas_distintas.cantidad}`
  );
});

test('formulario: uno, con 40 campos (el input hidden no cuenta)', () => {
  assert.equal(medidas.formularios.cantidad, 1);
  assert.equal(medidas.formularios.total_campos, 40);
  assert.equal(medidas.campos_por_formulario.length, 1);
  assert.equal(medidas.campos_por_formulario[0].length, 40);
  const nombres = medidas.campos_por_formulario[0].map((c) => c.nombre);
  assert.ok(nombres.includes('nombre'));
  assert.ok(!nombres.includes('oculto'));
});

test('teléfono, email, dirección y enlace legal del HTML', () => {
  assert.equal(medidas.telefono_visible.encontrado, true);
  assert.equal(medidas.telefono_visible.valor, '+34 910 123 456');
  assert.equal(medidas.email_visible.encontrado, true);
  assert.equal(medidas.email_visible.valor, 'bufete@ejemplo.es');
  assert.equal(medidas.direccion_visible.encontrado, true);
  assert.match(medidas.direccion_visible.valor, /Mayor 14/);
  assert.equal(medidas.aviso_legal_o_privacidad.encontrado, true);
});

test('schema.org: LegalService con PostalAddress', () => {
  assert.deepEqual(medidas.schema_org.relevantes, ['LegalService']);
  assert.ok(medidas.schema_org.tipos.includes('LegalService'));
});

test('testimonio: el blockquote cuenta como indicio', () => {
  assert.equal(medidas.testimonios.encontrado, true);
  assert.equal(medidas.testimonios.blockquotes, 1);
});

test('CTAs: el botón de la consulta y el submit del formulario', () => {
  assert.ok(medidas.total_ctas_pagina >= 2, `obtuve ${medidas.total_ctas_pagina}`);
  assert.ok(medidas.ctas_primer_viewport >= 1, `obtuve ${medidas.ctas_primer_viewport}`);
  const textos = medidas.cta_texto.join(' | ');
  assert.match(textos, /Solicitar primera consulta/);
});

test('el bloque centrado se detecta sin pasarse de rango', () => {
  assert.ok(medidas.elementos_centrados_pct > 0);
  assert.ok(medidas.elementos_centrados_pct <= 40, `pct inesperado: ${medidas.elementos_centrados_pct}`);
});

test('la captura es un PNG de 1440 de ancho y más alto que el viewport', () => {
  const cabecera = fs.readFileSync(captura.archivo).subarray(0, 33);
  assert.equal(cabecera.subarray(1, 4).toString('latin1'), 'PNG');
  const ancho = cabecera.readUInt32BE(16);
  const alto = cabecera.readUInt32BE(20);
  assert.equal(ancho, 1440);
  assert.ok(alto > 900, `alto inesperado: ${alto}`);
  assert.equal(captura.ancho, 1440);
  assert.equal(captura.alto, alto);
});

test('texto blanco sobre una foto real → contraste indeterminado, no un ratio inventado', async () => {
  const fixture = path.join(AQUI, 'fixtures', 'pagina-imagen-fondo.html');
  const otra = await abrirPagina(navegador.cdp, VIEWPORT);
  try {
    await navegarYEsperar(navegador.cdp, otra.sessionId, `file://${fixture}`);
    const medidasConImagen = await medirPagina(navegador.cdp, otra.sessionId);
    assert.equal(medidasConImagen.contraste_wcag.parrafo.indeterminado, true);
    // Y el resto de medidas sigue funcionando en esa página.
    assert.equal(medidasConImagen.h1_count, 1);
    assert.equal(medidasConImagen.h1_texto, 'Contacto urgente');
  } finally {
    await cerrarPagina(navegador.cdp, otra.targetId);
  }
});

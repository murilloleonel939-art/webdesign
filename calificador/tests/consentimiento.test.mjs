import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  lanzarNavegador,
  abrirPagina,
  cerrarPagina,
  navegarYEsperar,
  capturaPantallaCompleta,
  evaluar,
} from '../lib/cdp.mjs';
import { medirPagina } from '../lib/medir.mjs';
import { cerrarConsentimiento, SELECTORES_CONSENTIMIENTO, PATRONES_TEXTO } from '../lib/consentimiento.mjs';
import { puntuarSemantica } from '../lib/puntuar.mjs';

// El banner de cookies no puede medirse ni capturarse encima de la página.

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(AQUI, 'fixtures');
const VIEWPORT = { ancho: 1440, alto: 900 };

let navegador = null;

const rutaFixture = (nombre) => {
  const ruta = path.join(FIXTURES, nombre);
  assert.ok(fs.existsSync(ruta), `falta el fixture ${ruta}`);
  return `file://${ruta}`;
};

async function abrirYEsperar(nombre) {
  const pagina = await abrirPagina(navegador.cdp, VIEWPORT);
  await navegarYEsperar(navegador.cdp, pagina.sessionId, rutaFixture(nombre));
  return pagina;
}

before(async () => {
  navegador = await lanzarNavegador();
});

after(async () => {
  if (navegador) navegador.cerrar();
});

test('el módulo trae los CMP conocidos y el orden rechazar → cerrar → aceptar', () => {
  const cmps = SELECTORES_CONSENTIMIENTO.map((c) => c.cmp);
  for (const esperado of ['OneTrust', 'Cookiebot', 'Didomi', 'TrustArc', 'Quantcast', 'Usercentrics', 'Osano', 'Complianz', 'Borlabs', 'CookieYes', 'Sourcepoint', 'Google Funding Choices']) {
    assert.ok(cmps.includes(esperado), `falta el CMP ${esperado}`);
  }
  assert.ok(SELECTORES_CONSENTIMIENTO.every((c) => 'rechazar' in c && 'aceptar' in c));
  assert.ok(PATRONES_TEXTO.rechazar.includes('solo necesarias'));
  assert.ok(PATRONES_TEXTO.aceptar.includes('accept all'));
});

test('banner con "Rechazar" y "Aceptar": cierra por el botón de rechazar y desbloquea el scroll', async () => {
  const pagina = await abrirYEsperar('pagina-con-banner.html');
  try {
    const antes = await evaluar(navegador.cdp, pagina.sessionId, 'document.body.style.overflow');
    assert.equal(antes, '', 'el fixture debería bloquear el scroll desde el CSS');

    const consentimiento = await cerrarConsentimiento(navegador.cdp, pagina.sessionId);

    assert.equal(consentimiento.detectado, true, 'no detectó el banner');
    assert.ok(
      ['selector', 'heuristica'].includes(consentimiento.metodo),
      `método inesperado: ${consentimiento.metodo}`
    );
    assert.equal(consentimiento.texto_boton, 'rechazar');
    assert.equal(consentimiento.overflow_desbloqueado, true, 'no desbloqueó el overflow');
    assert.equal(consentimiento.medicion_contaminada, false);
    assert.deepEqual(consentimiento.residual_oculto, []);
    assert.ok(consentimiento.tiempo_ms >= 0);

    // Se rechazó antes de aceptar: el CMP no activa rastreo si había alternativa.
    assert.equal(await evaluar(navegador.cdp, pagina.sessionId, 'window.__clic'), 'rechazar-cookies');
    // Y el banner ya no está en el DOM.
    assert.equal(await evaluar(navegador.cdp, pagina.sessionId, 'document.getElementById("cookie-banner") === null'), true);
    // El scroll está desbloqueado de verdad.
    const overflow = await evaluar(
      navegador.cdp,
      pagina.sessionId,
      'getComputedStyle(document.body).overflow + "/" + getComputedStyle(document.documentElement).overflow'
    );
    assert.equal(overflow, 'visible/visible');
  } finally {
    await cerrarPagina(navegador.cdp, pagina.targetId);
  }
});

test('banner sin botón reconocible: cae en residual_oculto y deja medicion_contaminada', async () => {
  const pagina = await abrirYEsperar('pagina-con-banner-sin-botones.html');
  try {
    const consentimiento = await cerrarConsentimiento(navegador.cdp, pagina.sessionId);

    assert.equal(consentimiento.detectado, true, 'no detectó el overlay sin botones');
    assert.equal(consentimiento.metodo, 'oculto');
    assert.equal(consentimiento.medicion_contaminada, true, 'ocultar no es cerrar: debe quedar marcado');
    assert.ok(consentimiento.residual_oculto.length >= 1, 'no anotó el overlay residual');
    assert.equal(consentimiento.residual_oculto[0].selector, '#cookie-banner');
    assert.equal(consentimiento.residual_oculto[0].parece_banner, true);
    // El enlace "Política de privacidad" no se toma por un botón de consentimiento.
    assert.equal(consentimiento.texto_boton, null);
    assert.equal(
      await evaluar(navegador.cdp, pagina.sessionId, 'getComputedStyle(document.getElementById("cookie-banner")).display'),
      'none'
    );
  } finally {
    await cerrarPagina(navegador.cdp, pagina.targetId);
  }
});

test('medir sin cerrar y medir tras cerrar dan palabras distintas en el primer viewport', async () => {
  const conBanner = await abrirYEsperar('pagina-con-banner.html');
  let palabrasContaminadas;
  try {
    const medidas = await medirPagina(navegador.cdp, conBanner.sessionId);
    assert.equal(medidas.consentimiento, undefined, 'sin cierre no debe haber bloque de consentimiento');
    palabrasContaminadas = medidas.palabras_primer_viewport;
  } finally {
    await cerrarPagina(navegador.cdp, conBanner.targetId);
  }

  const cerrada = await abrirYEsperar('pagina-con-banner.html');
  try {
    const consentimiento = await cerrarConsentimiento(navegador.cdp, cerrada.sessionId);
    const medidas = await medirPagina(navegador.cdp, cerrada.sessionId, { consentimiento });
    assert.notEqual(medidas.palabras_primer_viewport, palabrasContaminadas, 'las palabras no cambiaron');
    assert.ok(
      medidas.palabras_primer_viewport < palabrasContaminadas,
      `tras cerrar debería haber menos texto de overlay: ${medidas.palabras_primer_viewport} vs ${palabrasContaminadas}`
    );
    assert.equal(medidas.consentimiento.metodo, consentimiento.metodo);
    assert.equal(medidas.medicion_contaminada, false);
  } finally {
    await cerrarPagina(navegador.cdp, cerrada.targetId);
  }
});

// --- H1: visible, oculto y ausente son tres casos distintos

async function medirH1(nombre) {
  const pagina = await abrirYEsperar(nombre);
  try {
    return await medirPagina(navegador.cdp, pagina.sessionId);
  } finally {
    await cerrarPagina(navegador.cdp, pagina.targetId);
  }
}

const reglaSemantica = (medidas, id) => puntuarSemantica(medidas).reglas.find((r) => r.id === id);

test('H1 visible, oculto y ausente: contadores y notas de semántica distintas', async () => {
  const visible = await medirH1('pagina-h1-visible.html');
  const oculto = await medirH1('pagina-h1-oculto.html');
  const ausente = await medirH1('pagina-h1-ausente.html');

  assert.deepEqual(
    [visible.h1_total, visible.h1_visibles, visible.h1_ocultos],
    [1, 1, 0],
    'H1 visible mal contado'
  );
  assert.deepEqual([oculto.h1_total, oculto.h1_visibles, oculto.h1_ocultos], [1, 0, 1], 'H1 oculto mal contado');
  assert.deepEqual([ausente.h1_total, ausente.h1_visibles, ausente.h1_ocultos], [0, 0, 0], 'sin H1 mal contado');

  // h1_count sigue siendo "lo que ve el usuario" para claridad y la tabla.
  assert.equal(oculto.h1_count, 0);
  assert.equal(visible.h1_count, 1);

  // Semántica usa el total: el H1 oculto existe como encabezado...
  assert.equal(reglaSemantica(oculto, 'SEM.h1_unico').puntos, 10);
  // ...pero resta por estar escondido.
  assert.equal(reglaSemantica(oculto, 'SEM.h1_oculto').puntos, 4);
  assert.equal(reglaSemantica(visible, 'SEM.h1_oculto').puntos, 10);
  assert.equal(reglaSemantica(ausente, 'SEM.h1_unico').puntos, 3);

  const notas = [visible, oculto, ausente].map((m) => puntuarSemantica(m).nota);
  assert.equal(new Set(notas).size, 3, `las tres notas deberían ser distintas: ${notas.join(', ')}`);
  assert.ok(notas[0] > notas[1] && notas[1] > notas[2], `orden inesperado: ${notas.join(' > ')}`);
  assert.deepEqual(oculto.h1_ocultos_detalle[0].motivo, 'display:none');
});

test('la captura se toma después del cierre del banner', async () => {
  const pagina = await abrirYEsperar('pagina-con-banner.html');
  const directorio = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-captura-'));
  try {
    const consentimiento = await cerrarConsentimiento(navegador.cdp, pagina.sessionId);
    const capturadoEn = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const ruta = path.join(directorio, 'captura.png');
    const captura = await capturaPantallaCompleta(navegador.cdp, pagina.sessionId, ruta, { ancho: VIEWPORT.ancho });

    assert.ok(fs.existsSync(ruta) && fs.statSync(ruta).size > 0, 'no escribió el PNG');
    assert.ok(captura.alto > 0);
    assert.ok(
      new Date(consentimiento.terminado_en).getTime() <= new Date(capturadoEn).getTime(),
      `el cierre (${consentimiento.terminado_en}) debe ser anterior a la captura (${capturadoEn})`
    );
    // La captura no puede llevar el banner: el nodo ya no existe al capturar.
    assert.equal(await evaluar(navegador.cdp, pagina.sessionId, 'document.getElementById("cookie-banner") === null'), true);
  } finally {
    fs.rmSync(directorio, { recursive: true, force: true });
    await cerrarPagina(navegador.cdp, pagina.targetId);
  }
});

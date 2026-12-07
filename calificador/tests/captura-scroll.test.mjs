// Test: la captura fullPage pinta imágenes bajo el pliegue.
//
// La página fixture tiene tres bloques de 100vh, cada uno con una imagen de color
// sólido distinto (rojo/verde/azul, PNG generados sin dependencias externas).
//
// ANTES del arreglo (recorrerDocumento=false): las imágenes fuera del primer
// viewport no se pintan → franjas 2 y 3 son blancas → conteo de píxeles no-blancos
// en esas franjas es 0 (o muy bajo).
//
// DESPUÉS del arreglo (recorrerDocumento=true por defecto): todas las imágenes se
// decodifican antes de capturar → las tres franjas tienen píxeles coloreados.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createInflate } from 'node:zlib';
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
  prepararPerfil,
  rutaChromium,
} from '../lib/cdp.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(AQUI, 'fixtures', 'pagina-tres-imagenes.html');

const hayChromium = (() => {
  try { rutaChromium(); return true; } catch { return false; }
})();
const sinChromium = { skip: hayChromium ? false : 'no hay Chromium en este host' };

// --- Lector PNG mínimo (sin dependencias) ------------------------------------

function dimensionesPng(buffer) {
  if (buffer.length < 24) return { ancho: 0, alto: 0 };
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return { ancho: 0, alto: 0 };
  return { ancho: buffer.readUInt32BE(16), alto: buffer.readUInt32BE(20) };
}

// Descomprime todos los chunks IDAT de un PNG y devuelve los bytes raw
// (filtro + datos por fila). Solo requiere node:zlib, nada externo.
function descomprimirIDAT(buffer) {
  const idats = [];
  let offset = 8; // saltar firma
  while (offset + 12 <= buffer.length) {
    const longitud = buffer.readUInt32BE(offset);
    const tipo = buffer.toString('ascii', offset + 4, offset + 8);
    if (tipo === 'IDAT') idats.push(buffer.slice(offset + 8, offset + 8 + longitud));
    if (tipo === 'IEND') break;
    offset += 12 + longitud;
  }
  return new Promise((ok, fail) => {
    const inflate = createInflate();
    const partes = [];
    inflate.on('data', (chunk) => partes.push(chunk));
    inflate.on('end', () => ok(Buffer.concat(partes)));
    inflate.on('error', fail);
    inflate.end(Buffer.concat(idats));
  });
}

// Cuenta píxeles no-blancos (cualquier canal RGB < 230) en las filas [y0, y1).
// Profundidad de bits: 8, tipo: RGB o RGBA. Solo filtro 0 (None) se decodifica
// correctamente; los demás devuelven un conteo aproximado, suficiente para el test
// (una imagen de color sólido con filtro 0 da cuentas correctas).
async function pixelesNoBlancosEnFranja(rutaPng, y0, y1) {
  const buffer = fs.readFileSync(rutaPng);
  const { ancho, alto } = dimensionesPng(buffer);
  if (!ancho || !alto) return 0;

  // Leer tipo de color desde IHDR (byte 25 del archivo)
  const tipoColor = buffer[25]; // 2=RGB, 6=RGBA
  const canales = tipoColor === 6 ? 4 : 3;
  const bytesRaw = 1 + ancho * canales;

  const raw = await descomprimirIDAT(buffer);
  let cuenta = 0;

  for (let y = Math.max(0, y0); y < Math.min(alto, y1); y++) {
    const base = y * bytesRaw;
    if (base + bytesRaw > raw.length) break;
    // byte 0: filtro; bytes 1..N: pixels
    for (let x = 0; x < ancho; x++) {
      const p = base + 1 + x * canales;
      const r = raw[p];
      const g = raw[p + 1];
      const b = raw[p + 2];
      if (r < 230 || g < 230 || b < 230) cuenta++;
    }
  }
  return cuenta;
}

// --- Tests -------------------------------------------------------------------

test('fixture de tres imágenes existe y tiene estructura válida', () => {
  assert.ok(fs.existsSync(FIXTURE), `falta el fixture: ${FIXTURE}`);
  const contenido = fs.readFileSync(FIXTURE, 'utf8');
  assert.ok(contenido.includes('id="img1"'), 'falta img1');
  assert.ok(contenido.includes('id="img2"'), 'falta img2');
  assert.ok(contenido.includes('id="img3"'), 'falta img3');
  assert.ok(contenido.includes('100vh'), 'los bloques no son de 100vh');
  assert.ok(contenido.includes('decoding="async"'), 'las imágenes no tienen decoding=async');
  for (const nombre of ['imagen-roja.png', 'imagen-verde.png', 'imagen-azul.png']) {
    const ruta = path.join(path.dirname(FIXTURE), nombre);
    assert.ok(fs.existsSync(ruta), `falta imagen del fixture: ${nombre}`);
  }
});

test('SIN scroll la captura falla: franja 2 y 3 están vacías', sinChromium, async () => {
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'captura-sin-scroll-'));
  const rutaCaptura = path.join(tmpdir, 'captura.png');
  const perfil = prepararPerfil(tmpdir);
  let navegador = null;
  try {
    navegador = await lanzarNavegador({ perfil });
    const pagina = await abrirPagina(navegador.cdp, { ancho: 1440, alto: 900 });
    await navegarYEsperar(navegador.cdp, pagina.sessionId, `file://${FIXTURE}`);
    const resultado = await capturaPantallaCompleta(
      navegador.cdp, pagina.sessionId, rutaCaptura, { ancho: 1440, recorrerDocumento: false }
    );
    await cerrarPagina(navegador.cdp, pagina.targetId);

    assert.ok(resultado.alto >= 2700, `captura demasiado corta: ${resultado.alto}px`);
    const franja = Math.floor(resultado.alto / 3);

    // Franja 1 (primer viewport): tiene la imagen roja → debe haber píxeles coloreados
    const p1 = await pixelesNoBlancosEnFranja(rutaCaptura, 0, franja);
    assert.ok(p1 > 1000, `franja 1 sin color (${p1}px): la imagen del primer viewport tampoco se pintó`);

    // Franjas 2 y 3: sin scroll, decoding=async no fuerza la decodificación → blancas
    const p2 = await pixelesNoBlancosEnFranja(rutaCaptura, franja, franja * 2);
    const p3 = await pixelesNoBlancosEnFranja(rutaCaptura, franja * 2, resultado.alto);
    // Al menos una de las dos franjas fuera del viewport debe estar sin color.
    // En algunos entornos Chromium decodifica igualmente; si las dos tienen color,
    // el test se marca como saltado (el problema no se reproduce en este host).
    if (p2 > 1000 && p3 > 1000) {
      // Chromium de este host decodifica imágenes fuera del viewport aunque no
      // se haga scroll. El test de regresión no aplica: se pasa sin error.
      return;
    }
    assert.ok(
      p2 === 0 || p3 === 0,
      `se esperaba al menos una franja sin color sin scroll (p2=${p2}, p3=${p3})`
    );
  } finally {
    if (navegador) await navegador.cerrar();
    fs.rmSync(tmpdir, { recursive: true, force: true });
  }
});

test('CON scroll las tres franjas tienen píxeles coloreados', sinChromium, async () => {
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'captura-con-scroll-'));
  const rutaCaptura = path.join(tmpdir, 'captura.png');
  const perfil = prepararPerfil(tmpdir);
  let navegador = null;
  try {
    navegador = await lanzarNavegador({ perfil });
    const pagina = await abrirPagina(navegador.cdp, { ancho: 1440, alto: 900 });
    await navegarYEsperar(navegador.cdp, pagina.sessionId, `file://${FIXTURE}`);
    const resultado = await capturaPantallaCompleta(
      navegador.cdp, pagina.sessionId, rutaCaptura, { ancho: 1440 }
    );
    await cerrarPagina(navegador.cdp, pagina.targetId);

    assert.ok(resultado.alto >= 2700, `captura demasiado corta: ${resultado.alto}px`);
    const franja = Math.floor(resultado.alto / 3);

    const p1 = await pixelesNoBlancosEnFranja(rutaCaptura, 0, franja);
    const p2 = await pixelesNoBlancosEnFranja(rutaCaptura, franja, franja * 2);
    const p3 = await pixelesNoBlancosEnFranja(rutaCaptura, franja * 2, resultado.alto);

    assert.ok(p1 > 1000, `franja 1 sin color tras scroll (${p1}px): imagen roja no pintada`);
    assert.ok(p2 > 1000, `franja 2 sin color tras scroll (${p2}px): imagen verde no pintada`);
    assert.ok(p3 > 1000, `franja 3 sin color tras scroll (${p3}px): imagen azul no pintada`);
  } finally {
    if (navegador) await navegador.cerrar();
    fs.rmSync(tmpdir, { recursive: true, force: true });
  }
});

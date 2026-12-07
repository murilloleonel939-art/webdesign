// E: la captura no puede perder fotos.
//
// La captura de producción de `taller-el-progreso-2` trajo dos regiones planas
// grises de 784 y 728 px donde debían estar las fotos: una carrera entre la
// decodificación de las imágenes y el disparo de la captura, no un fallo
// determinista.
//
// Aquí se sirve una página con cinco fotos desde un `node:http` propio y se
// comprueba, píxel a píxel, que dentro de cada imagen no queda ninguna franja de
// un solo color de más de 400 px de alto.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  lanzarNavegador,
  abrirPagina,
  cerrarPagina,
  navegarYEsperar,
  capturaPantallaCompleta,
  prepararPerfil,
  rutaChromium,
} from '../lib/cdp.mjs';
import { escribirPng, leerPng } from '../lib/png.mjs';

const hayChromium = (() => {
  try {
    rutaChromium();
    return true;
  } catch {
    return false;
  }
})();
const sinChromium = { skip: hayChromium ? false : 'no hay Chromium en este host' };

const ANCHO_IMG = 1200;
const ALTO_IMG = 600;

// Una imagen con variación en cada fila: si la captura la pinta, ninguna franja
// es de un solo color; si no la pinta, se ve el gris del hueco.
function imagenDePrueba(semilla) {
  const pixeles = new Uint8Array(ANCHO_IMG * ALTO_IMG * 4);
  for (let y = 0; y < ALTO_IMG; y += 1) {
    for (let x = 0; x < ANCHO_IMG; x += 1) {
      const i = (y * ANCHO_IMG + x) * 4;
      pixeles[i] = (x * 7 + y * 13 + semilla * 41) % 256;
      pixeles[i + 1] = (x * 3 + y * 29 + semilla * 67) % 256;
      pixeles[i + 2] = (x * 17 + y * 5 + semilla * 83) % 256;
      pixeles[i + 3] = 255;
    }
  }
  return escribirPng({ ancho: ANCHO_IMG, alto: ALTO_IMG, pixeles });
}

function html(cantidad, { retrasoMs = 0 } = {}) {
  // Con retraso las imágenes se piden desde un `data-src`: así el evento `load`
  // de la página llega pronto y las fotos aparecen después, que es exactamente
  // la carrera de producción (la página está lista, los píxeles no).
  const cajas = Array.from({ length: cantidad }, (_, i) =>
    retrasoMs
      ? `<figure class="foto"><img data-src="/foto-${i}.png" alt="foto ${i}" width="${ANCHO_IMG}" height="${ALTO_IMG}"></figure>`
      : `<figure class="foto"><img src="/foto-${i}.png" alt="foto ${i}" width="${ANCHO_IMG}" height="${ALTO_IMG}"></figure>`
  ).join('\n');
  const guion = retrasoMs
    ? `<script>setTimeout(() => { for (const img of document.images) if (img.dataset.src) img.src = img.dataset.src; }, ${retrasoMs});</script>`
    : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>cinco fotos</title>
<style>
  body { margin: 0; background: #ffffff; font-family: sans-serif; }
  figure.foto { margin: 0; height: ${ALTO_IMG}px; background: #d9d9d9; }
  figure.foto img { display: block; width: 100%; height: ${ALTO_IMG}px; object-fit: cover; }
  p { margin: 0; padding: 40px; }
</style></head><body>
${cajas}
<p>fin</p>
${guion}
</body></html>`;
}

// Servidor mínimo: la página y cinco PNG generados en memoria. `retrasoMs` hace
// que las fotos lleguen tarde, que es como se reproducía la carrera.
function servir({ retrasoMs = 0 } = {}) {
  const fotos = new Map();
  for (let i = 0; i < 5; i += 1) fotos.set(`/foto-${i}.png`, imagenDePrueba(i + 1));

  const servidor = http.createServer((peticion, respuesta) => {
    if (peticion.url === '/') {
      respuesta.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      respuesta.end(html(5, { retrasoMs }));
      return;
    }
    const png = fotos.get(peticion.url);
    if (!png) {
      respuesta.writeHead(404).end('no');
      return;
    }
    respuesta.writeHead(200, { 'content-type': 'image/png', 'content-length': png.length });
    respuesta.end(png);
  });

  return new Promise((ok) => {
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address();
      ok({ servidor, url: `http://127.0.0.1:${port}/` });
    });
  });
}

// Comprobación independiente: dentro de cada imagen de la página, ¿hay alguna
// franja de un solo color de más de 400 px?
async function huecos(cdp, sessionId, rutaCaptura) {
  const cajas = await (async () => {
    const { evaluar } = await import('../lib/cdp.mjs');
    return evaluar(
      cdp,
      sessionId,
      `(() => Array.from(document.images).map((img) => {
        const r = img.getBoundingClientRect();
        return { x: r.left + window.scrollX, y: r.top + window.scrollY, ancho: r.width, alto: r.height };
      }))()`
    );
  })();

  const imagen = leerPng(fs.readFileSync(rutaCaptura));
  assert.ok(imagen, 'la captura no se pudo leer como PNG');

  const encontrados = [];
  for (const caja of cajas) {
    const x0 = Math.max(0, Math.floor(caja.x));
    const x1 = Math.min(imagen.ancho, Math.ceil(caja.x + caja.ancho));
    const y0 = Math.max(0, Math.floor(caja.y));
    const y1 = Math.min(imagen.alto, Math.ceil(caja.y + caja.alto));
    if (x1 - x0 < 8 || y1 - y0 < 400) continue;

    let inicio = null;
    for (let y = y0; y <= y1; y += 1) {
      let plana = false;
      if (y < y1) {
        const base = (y * imagen.ancho + x0) * 4;
        const r = imagen.pixeles[base];
        const g = imagen.pixeles[base + 1];
        const b = imagen.pixeles[base + 2];
        plana = true;
        for (let x = x0 + 4; x < x1; x += 4) {
          const i = (y * imagen.ancho + x) * 4;
          if (imagen.pixeles[i] !== r || imagen.pixeles[i + 1] !== g || imagen.pixeles[i + 2] !== b) {
            plana = false;
            break;
          }
        }
      }
      if (plana && inicio === null) inicio = y;
      if (!plana && inicio !== null) {
        if (y - inicio > 400) encontrados.push({ y: inicio, alto: y - inicio });
        inicio = null;
      }
    }
  }
  return encontrados;
}

async function capturar(url, opciones = {}) {
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'captura-fotos-'));
  const rutaCaptura = path.join(tmpdir, 'captura.png');
  const perfil = prepararPerfil(tmpdir);
  let navegador = null;
  try {
    navegador = await lanzarNavegador({ perfil });
    const pagina = await abrirPagina(navegador.cdp, { ancho: 1440, alto: 900 });
    await navegarYEsperar(navegador.cdp, pagina.sessionId, url);
    const resultado = await capturaPantallaCompleta(navegador.cdp, pagina.sessionId, rutaCaptura, {
      ancho: 1440,
      ...opciones,
    });
    const franjas = await huecos(navegador.cdp, pagina.sessionId, rutaCaptura);
    await cerrarPagina(navegador.cdp, pagina.targetId);
    return { resultado, franjas };
  } finally {
    if (navegador) await navegador.cerrar();
    fs.rmSync(tmpdir, { recursive: true, force: true });
  }
}

test('E: la captura de una página con cinco fotos no deja franjas planas', sinChromium, async () => {
  const { servidor, url } = await servir();
  try {
    const { resultado, franjas } = await capturar(url);
    assert.equal(resultado.reintentos, 0, 'no hacía falta reintentar: las fotos estaban listas');
    assert.deepEqual(franjas, [], `franjas planas dentro de las fotos: ${JSON.stringify(franjas)}`);
  } finally {
    servidor.close();
  }
});

test('E: si las fotos llegan tarde, el reintento las recupera', sinChromium, async () => {
  // Las fotos tardan más que la espera de decodificación: la primera captura
  // sale con huecos, la verificación lo detecta y se repite.
  const { servidor, url } = await servir({ retrasoMs: 2000 });
  try {
    const { resultado, franjas } = await capturar(url, {
      esperaDecodificacionMs: 300,
      pausaEntreReintentosMs: 2000,
    });
    assert.ok(resultado.reintentos >= 1, `no consta ningún reintento: ${resultado.reintentos}`);
    assert.deepEqual(franjas, [], `quedaron franjas planas: ${JSON.stringify(franjas)}`);
  } finally {
    servidor.close();
  }
});

test('E: sin reintentos la captura tardía sí deja huecos (el defecto reproducido)', sinChromium, async () => {
  const { servidor, url } = await servir({ retrasoMs: 2000 });
  try {
    const { resultado, franjas } = await capturar(url, {
      esperaDecodificacionMs: 300,
      maxReintentos: 0,
    });
    assert.equal(resultado.reintentos, 0);
    assert.ok(franjas.length > 0, 'con maxReintentos 0 se esperaban franjas planas');
    assert.ok(
      franjas.every((f) => f.alto > 400),
      `las franjas tienen que pasar de 400 px: ${JSON.stringify(franjas)}`
    );
  } finally {
    servidor.close();
  }
});

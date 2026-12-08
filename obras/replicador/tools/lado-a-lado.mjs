#!/usr/bin/env node
// lado-a-lado.mjs — deja dos capturas de página completa en una sola imagen,
// la referencia a la izquierda y la réplica a la derecha.
//
//   node tools/lado-a-lado.mjs --izquierda ref.png --derecha replica.png \
//                              --salida lado-a-lado.png [--ancho 700]
//
// Se compone con el mismo Chromium que usa el replicador: una página con dos
// <img> y una captura. Sin librerías de imagen.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  abrirPagina,
  capturaPantallaCompleta,
  cerrarPagina,
  evaluar,
  lanzarNavegador,
  navegarYEsperar,
} from '../../../calificador/lib/cdp.mjs';

function argumentos(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    args[argv[i].slice(2)] = argv[i + 1];
    i += 1;
  }
  return args;
}

const args = argumentos(process.argv.slice(2));
if (!args.izquierda || !args.derecha || !args.salida) {
  process.stderr.write('uso: node tools/lado-a-lado.mjs --izquierda a.png --derecha b.png --salida c.png\n');
  process.exit(2);
}

const ancho = Number(args.ancho || 700);
const margen = 24;
const total = ancho * 2 + margen * 3;

const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: ${margen}px; background: #0d1117; color: #e6edf3;
         font: 600 13px/1.3 system-ui, sans-serif; letter-spacing: .06em; text-transform: uppercase; }
  .par { display: flex; gap: ${margen}px; align-items: flex-start; }
  figure { margin: 0; }
  figcaption { padding: 0 0 10px; opacity: .75; }
  img { display: block; width: ${ancho}px; height: auto; border: 1px solid #30363d; }
</style></head>
<body>
<div class="par">
  <figure><figcaption>Referencia</figcaption><img src="${pathToFileURL(args.izquierda).href}" alt="referencia"></figure>
  <figure><figcaption>Réplica con nuestro contenido</figcaption><img src="${pathToFileURL(args.derecha).href}" alt="replica"></figure>
</div>
</body></html>`;

const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'lado-a-lado-'));
const pagina = path.join(temporal, 'lado-a-lado.html');
fs.writeFileSync(pagina, html, 'utf8');

const navegador = await lanzarNavegador();
try {
  const { targetId, sessionId } = await abrirPagina(navegador.cdp, { ancho: total, alto: 900 });
  try {
    await navegarYEsperar(navegador.cdp, sessionId, pathToFileURL(pagina).href);
    await evaluar(
      navegador.cdp,
      sessionId,
      `(async () => { const fotos = Array.from(document.images);
        await Promise.all(fotos.map((i) => i.decode().catch(() => {}))); return fotos.length; })()`,
      { awaitPromise: true }
    );
    const salida = await capturaPantallaCompleta(navegador.cdp, sessionId, args.salida, { ancho: total });
    process.stdout.write(`${args.salida} (${salida.ancho}×${salida.alto})\n`);
  } finally {
    await cerrarPagina(navegador.cdp, targetId);
  }
} finally {
  await navegador.cerrar();
  fs.rmSync(temporal, { recursive: true, force: true });
}

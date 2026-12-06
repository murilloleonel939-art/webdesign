#!/usr/bin/env node
// Capturas de página completa de las páginas generadas.
//
// El capturador del calificador dispara la captura con captureBeyondViewport: las
// fotos que quedan por debajo del primer viewport no llegan a pintarse y salen en
// blanco. Aquí se estira el viewport hasta el alto real del documento —así todo
// queda «a la vista»— y solo entonces se captura. Usa el mismo Chromium y las
// mismas primitivas de CDP que el calificador: se importan, no se copian.
//
//   node capturar.mjs --salida salida
//
// Escribe capturas/<estructura>.png junto a la carpeta de salida.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CALIFICADOR = path.resolve('/root/proyectos/calificador');

const { lanzarNavegador, abrirPagina, cerrarPagina, navegarYEsperar, evaluar } = await import(
  path.join(CALIFICADOR, 'lib', 'cdp.mjs')
);

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ANCHO = 1440;
const ALTO_VIEWPORT = 900;
const ALTO_MAXIMO = 16000;

// El alto de pantalla de las hojas es un token (--alto-pantalla: 100vh). Al
// estirar el viewport para capturar la página entera ese 100vh se vuelve enorme y
// desarma la maqueta, así que se fija al alto real de la pantalla de escritorio.
const FIJAR_ALTO = `(() => {
  const estilo = document.createElement('style');
  estilo.textContent = ':root { --alto-pantalla: 828px }';
  document.head.appendChild(estilo);
  return true;
})()`;

const DECODIFICAR = `(async () => {
  await Promise.all(
    Array.from(document.images).map((img) => (img.complete ? null : img.decode().catch(() => null)))
  );
  return {
    imagenes: document.images.length,
    alto: Math.ceil(document.documentElement.getBoundingClientRect().height),
  };
})()`;

const argumentos = process.argv.slice(2);
const indiceSalida = argumentos.indexOf('--salida');
const salida = path.resolve(AQUI, indiceSalida >= 0 ? argumentos[indiceSalida + 1] : 'salida');
const capturas = path.join(AQUI, 'capturas');
fs.mkdirSync(capturas, { recursive: true });

const estructuras = fs
  .readdirSync(salida, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(salida, e.name, 'index.html')))
  .map((e) => e.name)
  .sort();

if (!estructuras.length) {
  process.stderr.write(`No hay páginas generadas en ${salida}\n`);
  process.exit(2);
}

const navegador = await lanzarNavegador();
try {
  for (const nombre of estructuras) {
    const archivo = path.join(salida, nombre, 'index.html');
    const pagina = await abrirPagina(navegador.cdp, { ancho: ANCHO, alto: ALTO_VIEWPORT });
    try {
      await navegarYEsperar(navegador.cdp, pagina.sessionId, pathToFileURL(archivo).href);
      await evaluar(navegador.cdp, pagina.sessionId, FIJAR_ALTO);
      const { imagenes, alto } = await evaluar(navegador.cdp, pagina.sessionId, DECODIFICAR, {
        awaitPromise: true,
      });
      const altoFinal = Math.min(alto, ALTO_MAXIMO);

      // Viewport del alto del documento: sin vista virtual, todo se pinta.
      await navegador.cdp.enviar(
        'Emulation.setDeviceMetricsOverride',
        { width: ANCHO, height: altoFinal, deviceScaleFactor: 1, mobile: false },
        pagina.sessionId
      );
      await evaluar(navegador.cdp, pagina.sessionId, 'window.scrollTo(0, 0); true;');
      await new Promise((r) => setTimeout(r, 400));

      const { data } = await navegador.cdp.enviar(
        'Page.captureScreenshot',
        { format: 'png', captureBeyondViewport: false },
        pagina.sessionId
      );
      const destino = path.join(capturas, `${nombre}.png`);
      fs.writeFileSync(destino, Buffer.from(data, 'base64'));
      process.stdout.write(
        `  ${nombre}: ${path.relative(AQUI, destino)} · ${ANCHO}x${altoFinal} · ${imagenes} imágenes\n`
      );
    } finally {
      await cerrarPagina(navegador.cdp, pagina.targetId);
    }
  }
} finally {
  await navegador.cerrar();
}

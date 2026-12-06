// Escritura de la salida.
//
// Cada página es una carpeta con index.html, css/estilos.css e img/ con las fotos
// que esa estructura realmente usa. Doble clic y ya está: sin build, sin servidor.
// Las carpetas se vacían antes de escribir para que dos corridas no dejen restos
// de la anterior, pero solo si están dentro de esta salida.

import fs from 'node:fs';
import path from 'node:path';

export function vaciarCarpeta(destino, raizPermitida) {
  const resuelto = path.resolve(destino);
  const raiz = path.resolve(raizPermitida);
  if (resuelto === raiz || !resuelto.startsWith(`${raiz}${path.sep}`)) {
    throw new Error(`me niego a vaciar ${resuelto}: queda fuera de ${raiz}`);
  }
  fs.rmSync(resuelto, { recursive: true, force: true });
  fs.mkdirSync(resuelto, { recursive: true });
}

export function escribirPagina({ destino, html, css, archivos: fotos, carpetaImg, raizPermitida }) {
  vaciarCarpeta(destino, raizPermitida);

  const cssDir = path.join(destino, 'css');
  const imgDir = path.join(destino, 'img');
  fs.mkdirSync(cssDir, { recursive: true });
  fs.mkdirSync(imgDir, { recursive: true });

  fs.writeFileSync(path.join(destino, 'index.html'), html);
  fs.writeFileSync(path.join(cssDir, 'estilos.css'), css);

  for (const archivo of fotos) {
    fs.copyFileSync(path.join(carpetaImg, archivo), path.join(imgDir, archivo));
  }

  return {
    directorio: destino,
    index: path.join(destino, 'index.html'),
    estilos: path.join(cssDir, 'estilos.css'),
    fotos: fotos.map((archivo) => path.join(imgDir, archivo)),
  };
}

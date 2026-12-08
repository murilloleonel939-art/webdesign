// Escritura de la salida.
//
// La carpeta es autocontenida: index.html, css/estilo.css e img/ con las fotos
// que la página realmente usa. Doble clic y se abre; servida por HTTP, igual.
// Se vacía antes de escribir para que dos corridas no mezclen restos, y solo si
// está dentro de lo que el replicador considera su carpeta de salida.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// `preservar` deja intactas las entradas de primer nivel que nombra. El
// esqueleto vive dentro de la carpeta de la propuesta y no es una salida: si se
// borrara al aplicar, la réplica se quedaría sin el molde que la genera.
export function vaciarCarpeta(destino, { preservar = [] } = {}) {
  const resuelto = path.resolve(destino);
  if (!resuelto || resuelto === path.parse(resuelto).root) {
    throw new Error(`me niego a vaciar ${resuelto}`);
  }
  const guardadas = new Set(preservar);
  if (fs.existsSync(resuelto)) {
    for (const entrada of fs.readdirSync(resuelto)) {
      if (guardadas.has(entrada)) continue;
      fs.rmSync(path.join(resuelto, entrada), { recursive: true, force: true });
    }
  }
  fs.mkdirSync(resuelto, { recursive: true });
}

const sha256 = (datos) => crypto.createHash('sha256').update(datos).digest('hex');

export function escribirSalida({
  destino,
  html,
  css,
  fotos,
  carpetaFotos,
  origenDe = null,
  nombreHtml = 'index.html',
  preservar = [],
}) {
  vaciarCarpeta(destino, { preservar });
  const dirCss = path.join(destino, 'css');
  const dirImg = path.join(destino, 'img');
  fs.mkdirSync(dirCss, { recursive: true });
  fs.mkdirSync(dirImg, { recursive: true });

  fs.writeFileSync(path.join(destino, nombreHtml), html, 'utf8');
  fs.writeFileSync(path.join(dirCss, 'estilo.css'), css, 'utf8');

  // Orden alfabético: la carpeta tiene que quedar igual byte a byte entre dos
  // corridas, y el orden en que las fotos se asignaron es otro asunto.
  const usadas = [...new Set(fotos)].sort();
  const copiadas = [];
  for (const archivo of usadas) {
    // La foto puede vivir en más de una carpeta (la biblioteca y lo que subió el
    // cliente): `origenDe` decide de cuál, y `carpetaFotos` es el caso de una
    // sola carpeta de siempre.
    const origen = (origenDe && origenDe(archivo)) || path.join(carpetaFotos || '', archivo);
    if (!fs.existsSync(origen)) continue;
    fs.copyFileSync(origen, path.join(dirImg, archivo));
    copiadas.push(archivo);
  }

  const archivos = listarArchivos(destino).map((relativa) => {
    const datos = fs.readFileSync(path.join(destino, relativa));
    return { ruta: relativa, bytes: datos.length, sha256: sha256(datos) };
  });

  return {
    directorio: destino,
    index: path.join(destino, nombreHtml),
    estilos: path.join(dirCss, 'estilo.css'),
    fotos: copiadas,
    archivos,
    huella: sha256(archivos.map((a) => `${a.ruta}:${a.sha256}`).join('\n')),
  };
}

export function listarArchivos(raiz) {
  const salida = [];
  const recorrer = (dir, prefijo) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const relativa = prefijo ? `${prefijo}/${entrada.name}` : entrada.name;
      if (entrada.isDirectory()) recorrer(path.join(dir, entrada.name), relativa);
      else salida.push(relativa);
    }
  };
  if (fs.existsSync(raiz)) recorrer(raiz, '');
  return salida;
}

export { sha256 };

/**
 * Copia las miniaturas de los temas del catálogo de Hallmark a `web/public/referencias/`.
 *
 * Se copian a propósito: la app no puede servir desde la ruta absoluta del skill (es de solo
 * lectura y puede cambiar de sitio), y el proyecto tiene que ser autocontenido. No se editan,
 * solo se copian; si el skill trae un tema nuevo, se vuelve a correr.
 *
 * Uso: npm run referencias
 */
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { HALLMARK } from './hallmark.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ORIGEN = path.join(HALLMARK.dir, 'references/themes');
const DESTINO = path.join(ROOT, 'web/public/referencias');

const archivos = (await readdir(ORIGEN)).filter((f) => f.toLowerCase().endsWith('.jpg')).sort();
if (!archivos.length) {
  console.error(`no hay miniaturas .jpg en ${ORIGEN}`);
  process.exit(1);
}

await mkdir(DESTINO, { recursive: true });

let copiadas = 0;
let bytes = 0;
for (const archivo of archivos) {
  const destino = path.join(DESTINO, archivo);
  await copyFile(path.join(ORIGEN, archivo), destino);
  bytes += (await stat(destino)).size;
  copiadas += 1;
}

console.log(`${copiadas} miniaturas copiadas a web/public/referencias/ (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
if (copiadas < 50) console.warn(`aviso: el catálogo trae 50 temas y se copiaron ${copiadas}`);

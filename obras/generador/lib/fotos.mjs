// Fotos del brief: búsqueda por sección, HTML de imagen y créditos.
//
// Esto sí lo pueden compartir las tres estructuras: no decide recorte, ni
// proporción, ni posición. Solo resuelve qué archivo entra y con qué alt, y deja
// que cada estructura lo envuelva como quiera.

import path from 'node:path';
import { esc, atributos } from './html.mjs';
import { dimensionesDeArchivo } from './imagen.mjs';

export function fotosDe(brief) {
  return Array.isArray(brief.fotos) ? brief.fotos : [];
}

// Primero por `seccion` exacta; si no hay, por etiqueta. Si tampoco, null: la
// sección se imprime sin foto. Nunca se reutiliza una foto al azar como relleno.
export function fotoDe(brief, { seccion = null, etiqueta = null, excluir = [] } = {}) {
  const fotos = fotosDe(brief).filter((f) => !excluir.includes(f.archivo));
  if (seccion) {
    const exacta = fotos.find((f) => f.seccion === seccion);
    if (exacta) return exacta;
  }
  if (etiqueta) {
    const porEtiqueta = fotos.find((f) => f.etiquetas.includes(etiqueta));
    if (porEtiqueta) return porEtiqueta;
  }
  return null;
}

// Mapa archivo → {ancho, alto} para no releer el mismo JPEG cinco veces.
export function dimensionesDeFotos(brief, carpetaImg) {
  const mapa = new Map();
  for (const foto of fotosDe(brief)) {
    if (mapa.has(foto.archivo)) continue;
    mapa.set(foto.archivo, dimensionesDeArchivo(path.join(carpetaImg, foto.archivo)));
  }
  return mapa;
}

export function imagen(foto, { clase = null, dimensiones = null, prefijo = 'img', carga = null } = {}) {
  if (!foto) return '';
  const tamano = dimensiones && dimensiones.get(foto.archivo);
  return `<img${atributos({
    class: clase,
    src: `${prefijo}/${foto.archivo}`,
    width: tamano ? tamano.ancho : null,
    height: tamano ? tamano.alto : null,
    alt: foto.alt,
    loading: carga,
    decoding: 'async',
  })}>`;
}

export function creditoDe(foto) {
  if (!foto || !foto.credito) return null;
  const { fotografo, fotografo_url: fotografoUrl, origen, licencia } = foto.credito;
  const partes = [];
  if (fotografo) {
    partes.push(
      fotografoUrl
        ? `<a href="${esc(fotografoUrl)}" rel="noopener">${esc(fotografo)}</a>`
        : esc(fotografo)
    );
  }
  if (origen) partes.push(esc(origen));
  if (licencia) partes.push(esc(licencia));
  return partes.length ? partes.join(' · ') : null;
}

// Créditos únicos de todas las fotos usadas, en el orden del brief.
export function creditosUsados(brief, archivos) {
  const vistos = new Set();
  const salida = [];
  for (const foto of fotosDe(brief)) {
    if (!archivos.includes(foto.archivo)) continue;
    const credito = creditoDe(foto);
    if (!credito || vistos.has(credito)) continue;
    vistos.add(credito);
    salida.push(credito);
  }
  return salida;
}

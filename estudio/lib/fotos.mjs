// Fotos: plan por sección, búsqueda en Unsplash, descarga a la biblioteca.
//
// Reglas que no se negocian:
// - Nunca se usan imágenes de los sitios medidos: solo Unsplash, con licencia.
// - El alt no se inventa: si Unsplash no describe la foto, la foto no entra.
// - Cada foto se guarda con sus etiquetas y su crédito; el crédito se imprime.

import fs from 'node:fs';
import path from 'node:path';

import { LIMITES } from './config.mjs';
import { slug } from './util.mjs';

// Un término de búsqueda es una frase corta, no el párrafo que escribió el
// cliente. Se corta en la primera coma o paréntesis y se queda con tres palabras:
// si no, la consulta mete en las etiquetas media conversación.
export const terminoCorto = (texto, palabras = 3) => {
  const limpio = String(texto ?? '')
    .split(/[(:;,.«»"']/)[0]
    .replace(/\s+/g, ' ')
    .trim();
  return limpio.split(' ').filter(Boolean).slice(0, palabras).join(' ');
};

// Palabra que orienta la imagen de cada sección. No son datos del negocio: son
// criterios del estudio sobre qué foto sirve en cada sitio de la página. Van en
// inglés porque así está descrito casi todo el catálogo de Unsplash: en español
// "familia" devuelve la señal de un aparcamiento y "family hands" devuelve manos.
//
// Ninguna consulta va sola: siempre empieza por el tipo de negocio del encargo.
// Una búsqueda de "family hands" o del nombre de la ciudad a secas devuelve lo
// que sea —una silueta al atardecer en mitad de un taller mecánico—, porque
// Unsplash no sabe de qué negocio es la página.
export const CLAVE_DE_SECCION = {
  hero: '',
  familia: 'family hands',
  comercial: 'signing contract',
  proceso: 'business meeting',
  ciudad: '',
};

// Las tres estructuras piden, como mucho, estas cinco secciones.
export function planDeFotos(encargo) {
  const negocio = encargo?.negocio || {};
  const ciudad = negocio.ciudad || '';
  const pais = negocio.pais || '';
  // El sector manda: es lo que hace que la foto sea de este negocio y no de
  // cualquiera. Si el encargo no lo trae, se cae al genérico de servicios.
  const sector = terminoCorto(negocio.tipo, 4) || 'servicios profesionales';
  const lugar = [ciudad, pais].filter(Boolean).join(' ');

  const consulta = (concepto) => [sector, concepto, lugar].filter(Boolean).join(' ');

  return [
    // El hero y la sección de dónde se atiende llevan el lugar: son las dos en
    // las que el visitante tiene que reconocer su ciudad.
    { seccion: 'hero', etiqueta: 'hero', consulta: consulta('') },
    { seccion: 'familia', etiqueta: 'familia', consulta: [sector, CLAVE_DE_SECCION.familia].join(' ') },
    { seccion: 'comercial', etiqueta: 'comercial', consulta: [sector, CLAVE_DE_SECCION.comercial].join(' ') },
    { seccion: 'proceso', etiqueta: 'reunión', consulta: [sector, CLAVE_DE_SECCION.proceso].join(' ') },
    { seccion: 'ciudad', etiqueta: 'ciudad', consulta: consulta('') },
  ].slice(0, LIMITES.fotos);
}

export class ErrorDeFotos extends Error {}

async function buscarUnsplash({ consulta, clave, fetchImpl = fetch, timeoutMs = 20_000 }) {
  const url = new URL('https://api.unsplash.com/search/photos');
  url.searchParams.set('query', consulta);
  url.searchParams.set('per_page', '6');
  url.searchParams.set('orientation', 'landscape');
  url.searchParams.set('content_filter', 'high');

  const respuesta = await fetchImpl(url.toString(), {
    headers: { authorization: `Client-ID ${clave}`, 'accept-version': 'v1' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!respuesta.ok) throw new Error(`Unsplash ${respuesta.status}`);
  const datos = await respuesta.json();
  return Array.isArray(datos.results) ? datos.results : [];
}

const altDe = (foto) => {
  const alt = String(foto?.alt_description || '').trim();
  if (alt) return alt;
  const descripcion = String(foto?.description || '').trim();
  return descripcion || null;
};

// Convierte un resultado de Unsplash en la foto del brief, sin rellenar huecos.
export function fotoDeUnsplash({ resultado, seccion, etiqueta, consulta }) {
  const alt = altDe(resultado);
  if (!alt) return null;
  if (!resultado?.id || !resultado?.urls?.raw) return null;

  const usuario = resultado.user || {};
  const etiquetas = Array.from(
    new Set([
      seccion,
      etiqueta,
      ...String(consulta || '')
        .toLowerCase()
        .split(/\s+/)
        .filter((palabra) => palabra.length > 3),
    ])
  ).slice(0, 8);

  return {
    archivo: `${seccion}-${slug(resultado.id)}.jpg`,
    alt,
    descripcion: String(resultado.description || alt).trim(),
    seccion,
    etiquetas,
    credito: {
      fotografo: usuario.name || null,
      fotografo_url: usuario.links?.html || null,
      origen: 'Unsplash',
      licencia: 'Unsplash License',
    },
    unsplash: {
      id: resultado.id,
      consulta,
      descarga: resultado.links?.download_location || null,
      autor: usuario.username || null,
    },
  };
}

const urlDeDescarga = (resultado) => {
  const crudo = resultado.urls.raw;
  const separador = crudo.includes('?') ? '&' : '?';
  return `${crudo}${separador}w=1600&q=80&fm=jpg&fit=max`;
};

// Pistas para descartar la foto que no tiene nada que ver. El alt de Unsplash
// viene en inglés casi siempre; las palabras del cliente, en español. Se compara
// contra el alt sin acentos y por tallo ("famil" alcanza "family" y "familia").
export function pistasDe(consulta, extra = []) {
  const palabras = String(consulta || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((p) => p.length > 3 && !['para', 'desde', 'sobre', 'pequeñas', 'pequeños'].includes(p));
  const tallos = new Set([...palabras, ...extra]);
  return [...tallos].map((t) => t.replace(/[aeiou]s?$/, '').slice(0, 5)).filter((t) => t.length >= 4);
}

export function ordenarPorRelevancia(resultados, pistas) {
  const normalizado = (resultado) => {
    const alt = `${resultado?.alt_description || ''} ${resultado?.description || ''}`.toLowerCase();
    const texto = alt.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const aciertos = pistas.filter((pista) => texto.includes(pista)).length;
    return { resultado, aciertos };
  };
  return resultados
    .map(normalizado)
    .sort((a, b) => b.aciertos - a.aciertos)
    .map((entrada) => entrada.resultado);
}

// Si alguna foto coincide con la consulta, se elige entre las que coinciden: es
// preferible una foto de manos a un edificio solo porque llegó primero.
export function soloRelevantes(resultados, pistas) {
  const conAciertos = resultados.filter((resultado) => {
    const texto = `${resultado?.alt_description || ''} ${resultado?.description || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return pistas.some((pista) => texto.includes(pista));
  });
  return conAciertos.length ? conAciertos : resultados;
}

export async function descargarFoto({ foto, resultado, carpeta, fetchImpl = fetch, timeoutMs = 45_000 }) {
  const destino = path.join(carpeta, foto.archivo);
  const respuesta = await fetchImpl(urlDeDescarga(resultado), { signal: AbortSignal.timeout(timeoutMs) });
  if (!respuesta.ok) throw new Error(`No se pudo descargar la foto (${respuesta.status})`);
  const tipo = respuesta.headers.get('content-type') || '';
  if (!tipo.startsWith('image/')) throw new Error('La descarga no devolvió una imagen');
  const bytes = Buffer.from(await respuesta.arrayBuffer());
  if (bytes.length < 1024) throw new Error('La imagen llegó vacía');
  fs.writeFileSync(destino, bytes);
  return { archivo: foto.archivo, bytes: bytes.length };
}

// Descarga una foto por cada sección del plan. Si una sección se queda sin foto,
// se sigue: la estructura imprime esa sección sin imagen, nunca con una al azar.
export async function conseguirFotos({ encargo, cfg, fetchImpl = fetch, alDescartar = null }) {
  if (!cfg.unsplash) throw new ErrorDeFotos('Falta UNSPLASH_ACCESS_KEY: no se pueden buscar fotos.');

  fs.mkdirSync(cfg.biblioteca, { recursive: true });
  const usados = new Set();
  const fotos = [];
  const descartes = [];

  for (const plan of planDeFotos(encargo)) {
    let elegida = null;
    try {
      const crudos = await buscarUnsplash({ consulta: plan.consulta, clave: cfg.unsplash, fetchImpl });
      const pistas = pistasDe(plan.consulta, plan.pistas || []);
      const resultados = ordenarPorRelevancia(soloRelevantes(crudos, pistas), pistas);
      for (const resultado of resultados) {
        if (usados.has(resultado.id)) continue;
        const foto = fotoDeUnsplash({ resultado, ...plan });
        if (!foto) {
          descartes.push({ seccion: plan.seccion, motivo: 'sin descripción: no se inventa el alt' });
          continue;
        }
        await descargarFoto({ foto, resultado, carpeta: cfg.biblioteca, fetchImpl });
        usados.add(resultado.id);
        elegida = foto;
        break;
      }
      if (!elegida) {
        descartes.push({ seccion: plan.seccion, motivo: 'ningún resultado utilizable' });
        if (alDescartar) alDescartar(plan, 'ningún resultado utilizable');
      }
    } catch (error) {
      descartes.push({ seccion: plan.seccion, motivo: error.message });
      if (alDescartar) alDescartar(plan, error.message);
    }
    if (elegida) fotos.push(elegida);
  }

  if (!fotos.length) {
    throw new ErrorDeFotos('Unsplash no devolvió ninguna foto utilizable para este encargo.');
  }

  actualizarIndice(cfg.biblioteca, fotos);
  return { fotos, descartes };
}

// Índice acumulado de la biblioteca: qué se bajó, con qué consulta, con qué
// etiquetas y con qué crédito. Es el registro que permite auditar de dónde salió
// cada imagen de una obra ya publicada.
export function actualizarIndice(carpeta, fotos) {
  const ruta = path.join(carpeta, 'indice.json');
  let indice = [];
  try {
    const previo = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    if (Array.isArray(previo)) indice = previo;
  } catch {
    indice = [];
  }

  const porArchivo = new Map(indice.map((entrada) => [entrada.archivo, entrada]));
  for (const foto of fotos) {
    porArchivo.set(foto.archivo, {
      archivo: foto.archivo,
      alt: foto.alt,
      seccion: foto.seccion,
      etiquetas: foto.etiquetas,
      credito: foto.credito,
      unsplash: foto.unsplash,
    });
  }
  fs.writeFileSync(ruta, `${JSON.stringify([...porArchivo.values()], null, 2)}\n`);
  return ruta;
}

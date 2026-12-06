// Descubrimiento de referencias: de las áreas declaradas a una lista corta de
// sitios medibles.
//
// La muestra se construye con lo que dijo el cliente (áreas, ciudad, alcance), no
// con una taxonomía inventada: "divorcios" y "derecho de familia" devuelven
// arquetipos distintos y el brief solo autoriza lo que el cliente dijo.

import { LIMITES } from './config.mjs';
import { slug } from './util.mjs';

// Directorios, redes, portales de empleo y universidades: no son competencia y
// medirlos ensucia la muestra.
export const EXCLUIDOS = [
  'indeed.',
  'computrabajo',
  'elempleo',
  'jooble',
  'glassdoor',
  'facebook.',
  'instagram.',
  'linkedin.',
  'twitter.',
  'x.com',
  'tiktok.',
  'youtube.',
  'pinterest.',
  'wikipedia.',
  'wikidata.',
  'paginasamarillas',
  'paginas-amarillas',
  'amarillas',
  'yelp.',
  'tripadvisor',
  'google.com',
  'googleusercontent',
  'maps.google',
  'bing.com',
  'duckduckgo',
  'abogados.com',
  'guiadelabogado',
  'todoslosabogados',
  'mercadolibre',
  'amazon.',
  'blogspot.',
  'wordpress.com',
  'medium.com',
  'reddit.',
  'quora.',
  '.edu.',
  '.edu/',
  '.gov',
  'universia',
  'noticias',
  'eltiempo.com',
  'elespectador',
  'semana.com',
  'portafolio.co',
  'lamancha',
];

const dominioDe = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
};

export const esExcluido = (dominio) => {
  if (!dominio) return true;
  const d = dominio.toLowerCase();
  return EXCLUIDOS.some((marca) => d.includes(marca));
};

// Una consulta por área y una general. El alcance decide si la ciudad entra o
// no: un despacho nacional no se busca solo por la ciudad donde tiene la oficina.
export function consultasDe(encargo) {
  const negocio = encargo?.negocio || {};
  const ciudad = negocio.ciudad || '';
  const pais = negocio.pais || '';
  const tipo = negocio.tipo || '';
  const areas = (Array.isArray(encargo?.areas) ? encargo.areas : [])
    .map((area) => (typeof area === 'string' ? area : area?.titulo))
    .filter(Boolean);

  const alcance = encargo?.alcance || negocio.alcance || null;
  const lugar = alcance === 'nacional' && pais ? pais : ciudad || pais;
  const sufijo = [lugar].filter(Boolean).join(' ');
  const consultas = [];

  for (const area of areas) {
    consultas.push({ etiqueta: area, q: [area, sufijo].filter(Boolean).join(' ').trim() });
  }

  const nucleo = [tipo || 'servicios profesionales', sufijo].filter(Boolean).join(' ').trim();
  consultas.push({ etiqueta: 'general', q: nucleo });

  // Dos áreas que producen la misma consulta se buscan una vez.
  const vistas = new Set();
  return consultas.filter((c) => {
    const clave = c.q.toLowerCase();
    if (!clave || vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

// Deduplicación por dominio, exclusión y tope. El mismo despacho puede aparecer
// en tres consultas y con cuatro URLs distintas; cuenta una vez.
export function candidatosDe(respuestas, { tope = LIMITES.candidatos } = {}) {
  const vistos = new Set();
  const candidatos = [];
  const descartados = [];

  for (const respuesta of respuestas) {
    for (const resultado of respuesta?.resultados || []) {
      const dominio = dominioDe(resultado.url);
      if (esExcluido(dominio)) {
        descartados.push({ url: resultado.url, motivo: 'excluido' });
        continue;
      }
      if (vistos.has(dominio)) continue;
      vistos.add(dominio);
      candidatos.push({
        url: resultado.url,
        dominio,
        titulo: resultado.titulo,
        consulta: respuesta.etiqueta ?? respuesta.q ?? null,
      });
    }
  }

  return { candidatos: candidatos.slice(0, tope), descartados, total: candidatos.length };
}

export { dominioDe, slug };

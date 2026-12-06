// Descubrimiento de referencias: de las áreas declaradas a una lista corta de
// sitios medibles.
//
// La muestra se construye con lo que dijo el cliente (áreas, ciudad, alcance), no
// con una taxonomía inventada: "divorcios" y "derecho de familia" devuelven
// arquetipos distintos y el brief solo autoriza lo que el cliente dijo.

import { LIMITES } from './config.mjs';
import { slug } from './util.mjs';

// Criterio, por TIPO DE SITIO y no por sector: se excluye lo que no es la web de
// un negocio del sector, porque medirlo no dice nada de cómo se presenta un
// competidor y ensucia la muestra con puntuaciones de terceros. La lista no
// nombra ningún sector a propósito: el estudio sirve para cualquier brief, así que
// lo que se descarta es la clase de sitio (directorio, red social, marketplace…),
// nunca "las webs de tal oficio".
export const EXCLUIDOS = [
  // Directorios, páginas amarillas y guías de empresas: listan a otros.
  'paginasamarillas',
  'paginas-amarillas',
  'paginasblancas',
  'amarillas',
  'einforma',
  'infobel',
  'cylex',
  'hotfrog',
  'directorio',
  'guiaempresas',
  // Redes sociales: el perfil no es el sitio del negocio.
  'facebook.',
  'instagram.',
  'linkedin.',
  'twitter.',
  'x.com',
  'tiktok.',
  'youtube.',
  'pinterest.',
  // Portales de empleo: publican vacantes, no servicios.
  'indeed.',
  'computrabajo',
  'elempleo',
  'jooble',
  'glassdoor',
  'infojobs',
  'bumeran',
  // Marketplaces: la ficha de un vendedor no es su web.
  'mercadolibre',
  'amazon.',
  'ebay.',
  'alibaba',
  'etsy.',
  // Sitios de reseñas: puntúan a otros, no se presentan a sí mismos.
  'yelp.',
  'tripadvisor',
  'doctoralia',
  'trustpilot',
  'foursquare',
  'booking.com',
  // Enciclopedias y wikis.
  'wikipedia.',
  'wikidata.',
  'wikiwand',
  'fandom.',
  // Agregadores de noticias y foros.
  'reddit.',
  'quora.',
  'noticias',
  'eltiempo.com',
  'elespectador',
  'semana.com',
  'portafolio.co',
  'lamancha',
  'pulzo',
  'infobae',
  // Blogs gratuitos: la plantilla mide el blog, no el negocio.
  'blogspot.',
  'wordpress.com',
  'medium.com',
  'tumblr.',
  'substack',
  // Universidades, organismos públicos y sus repositorios.
  '.edu.',
  '.edu/',
  'edu.co',
  '.gov',
  'universia',
  // Buscadores, sus cachés y mensajería.
  'google.com',
  'googleusercontent',
  'maps.google',
  'bing.com',
  'duckduckgo',
  'whatsapp.com',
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

// Tope de consultas: cada una es una llamada al buscador y un puñado de
// resultados que hay que medir después. Con un brief de muchas áreas el tope
// corta por el final, así que las cinco consultas fijas entran siempre (hacen
// falta cinco áreas declaradas para que el corte las alcance).
export const MAX_CONSULTAS = 10;

// Consultas derivadas del brief. Todas salen de lo que el cliente dijo —tipo,
// áreas y lugar—; no hay ningún sector escrito a mano, así que el mismo código
// funciona para una clínica dental o una agencia. Cada una busca algo distinto:
//
//   1. <area> <lugar>            el área tal como la nombró el cliente: devuelve
//                                los sitios que compiten por ese servicio.
//   2. <tipo> <lugar>            el negocio completo: la referencia más directa.
//   3. mejores <tipo> <lugar>    listas y comparativas del sector: es donde
//                                aparecen los nombres que el cliente reconoce.
//   4. <tipo> portafolio <lugar> negocios que publican su trabajo, que son los
//                                que suelen tener un sitio bien construido.
//   5. <tipo> sitio web <lugar>  quién hizo qué: solo cuando el tipo no lo dice
//                                ya, para no buscar dos veces lo mismo.
//
// El alcance decide el lugar: un negocio nacional no se busca solo por la ciudad
// donde tiene la oficina.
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

  const compuesta = (...piezas) => [piezas.filter(Boolean).join(' '), sufijo].filter(Boolean).join(' ').trim();

  // 1. Una por área.
  for (const area of areas) {
    consultas.push({ etiqueta: area, q: [area, sufijo].filter(Boolean).join(' ').trim() });
  }

  const tipoNegocio = tipo || 'servicios profesionales';

  // 2. El negocio completo.
  consultas.push({ etiqueta: 'general', q: compuesta(tipoNegocio) });

  // 3. Referentes del sector según quien lo escribe (listas, "mejores").
  consultas.push({ etiqueta: 'referentes', q: compuesta('mejores', tipoNegocio) });

  // 4. Portafolio: el trabajo publicado es la mejor muestra de diseño.
  consultas.push({ etiqueta: 'portafolio', q: compuesta(tipoNegocio, 'portafolio') });

  // 5. Solo si aporta: un tipo que ya habla de web o de diseño no necesita que se
  // le añada "sitio web" ni "diseño" otra vez.
  if (!/\b(web|sitio|dise[ñn]o|digital|software)\b/i.test(tipoNegocio)) {
    consultas.push({ etiqueta: 'estudio', q: compuesta(tipoNegocio, 'sitio web') });
  }

  // Dos consultas iguales se buscan una vez, y el tope sigue en pie.
  const vistas = new Set();
  return consultas.filter((c) => {
    const clave = c.q.toLowerCase();
    if (!clave || vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  }).slice(0, MAX_CONSULTAS);
}

// Deduplicación por dominio, exclusión y tope. El mismo negocio puede aparecer en
// tres consultas y con cuatro URLs distintas; cuenta una vez.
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

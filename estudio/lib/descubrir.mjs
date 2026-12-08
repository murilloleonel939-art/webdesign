// Descubrimiento de referencias: de las áreas declaradas a una lista corta de
// sitios medibles.
//
// La muestra se construye con lo que dijo el cliente (áreas, ciudad, alcance), no
// con una taxonomía inventada: "divorcios" y "derecho de familia" devuelven
// arquetipos distintos y el brief solo autoriza lo que el cliente dijo.

import { LIMITES } from './config.mjs';
import { zonaDe } from './pedido.mjs';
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

// Concordancia de la consulta de referentes. El tipo llega del encargo tal como
// lo dijo el cliente, y en un brief normal está en singular ("agencia de diseño
// web"): anteponerle "mejores" producía "mejores agencia de diseño web", que
// además de sonar mal busca peor. El adjetivo se alinea con el número del tipo.
const ARTICULOS = { el: 'los', la: 'las', un: 'unos', una: 'unas' };
// Palabras que no admiten plural: se buscan con el adjetivo en singular.
const SIN_PLURAL = new Set(['web', 'online', 'gratis', 'marketing', 'branding', 'software', 'diseño']);
// Con estas palabras empieza un complemento (o una coordinación): lo que viene
// detrás ya no concuerda con el sustantivo y se deja igual.
const CORTE = new Set(['de', 'del', 'en', 'para', 'con', 'sin', 'por', 'a', 'al', 'y', 'o', 'u', 'e', 'que']);

const esPlural = (palabra) => /s$/i.test(palabra) && !/(sis|isis)$/i.test(palabra);

function enPlural(palabra) {
  if (!palabra || SIN_PLURAL.has(palabra.toLowerCase()) || esPlural(palabra)) return palabra;
  if (/z$/i.test(palabra)) return `${palabra.slice(0, -1)}ces`;
  if (/[aeiouáéíóúü]$/i.test(palabra)) return `${palabra}s`;
  return `${palabra}es`;
}

// Devuelve el adjetivo y el tipo ya concordados: { adjetivo: 'mejores', tipo:
// 'agencias de diseño web' }.
export function concordarReferentes(tipo) {
  const limpio = String(tipo || '').trim();
  const palabras = limpio.split(/\s+/).filter(Boolean);
  if (!palabras.length) return { adjetivo: 'mejores', tipo: limpio };

  const conArticulo = Boolean(ARTICULOS[palabras[0].toLowerCase()]);
  const nucleo = palabras[conArticulo ? 1 : 0] || '';
  const clave = nucleo.toLowerCase();

  // Ya en plural, o un tipo que no se pluraliza: el adjetivo acompaña sin tocar
  // el sustantivo (en singular si no hay forma razonable de pluralizarlo).
  if (esPlural(nucleo)) return { adjetivo: 'mejores', tipo: limpio };
  if (!nucleo || SIN_PLURAL.has(clave) || CORTE.has(clave)) return { adjetivo: 'mejor', tipo: limpio };

  const salida = [];
  for (let i = 0; i < palabras.length; i += 1) {
    const palabra = palabras[i];
    const minuscula = palabra.toLowerCase();
    if (ARTICULOS[minuscula]) {
      salida.push(ARTICULOS[minuscula]);
      continue;
    }
    if (i > 0 && CORTE.has(minuscula)) {
      salida.push(...palabras.slice(i));
      break;
    }
    salida.push(enPlural(palabra));
  }

  return { adjetivo: 'mejores', tipo: salida.join(' ') };
}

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
//
// Defensa en profundidad con el tipo: el esquema pide un sintagma corto y
// validarTurno lo hace cumplir, pero un encargo guardado antes de esa validación
// sigue trayendo la frase entera —"estudio de dos personas dedicado a la venta de
// páginas web; proyectos de 3 a 8 millones…"—. Una frase así como consulta no
// devuelve nada útil: aquí se recorta al primer segmento (antes de ';' o ',') y a
// sus primeras seis palabras, que es la forma que pide el esquema. No se inventa
// un sector: se usa lo que el cliente dijo, lo más corto posible.
export const MAX_PALABRAS_TIPO = 6;

// Cortar a seis palabras puede dejar el sintagma colgando de una preposición
// ("estudio de dos personas dedicado a"). Una consulta no termina en "a" ni en
// "de": se quitan esas palabras del final, nunca del principio.
const SIN_VALOR_AL_FINAL = new Set([
  'a', 'al', 'de', 'del', 'en', 'con', 'para', 'por', 'y', 'e', 'o', 'u',
  'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'que', 'su', 'sus',
]);

export function tipoConsultable(tipo) {
  const limpio = String(tipo || '').trim();
  if (!limpio) return '';
  const segmento = limpio.split(/[;,]/, 1)[0].trim();
  const palabras = segmento.split(/\s+/).filter(Boolean).slice(0, MAX_PALABRAS_TIPO);
  while (palabras.length > 1 && SIN_VALOR_AL_FINAL.has(palabras[palabras.length - 1].toLowerCase())) {
    palabras.pop();
  }
  return palabras.join(' ');
}

// Consultas que salen de la intención dicha: si el cliente pidió una landing, se
// busca una landing del sector en su ciudad, no «el sector» a secas; si pidió
// tienda, se busca tienda. La diferencia no es cosmética: el mismo sector
// devuelve catálogos distintos según lo que se le pida al buscador.
export function consultasDeIntencion(encargo, pedido, { tipo = '', sufijo = '' } = {}) {
  if (!pedido || !pedido.clase || pedido.clase === 'sitio') return [];

  const negocio = encargo?.negocio || {};
  const tipoConsultado = tipo || tipoConsultable(negocio.tipo) || 'servicios profesionales';
  const lugar = sufijo || [negocio.ciudad || negocio.pais || ''].filter(Boolean).join(' ');
  const zona = zonaDe(encargo);
  const con = (...piezas) => piezas.filter(Boolean).join(' ').trim();

  if (pedido.clase === 'tienda') {
    return [
      { etiqueta: 'intencion-tienda', q: con(tipoConsultado, lugar, 'tienda online') },
      { etiqueta: 'intencion-catalogo', q: con(tipoConsultado, lugar, 'catálogo') },
    ];
  }

  // Landing. La primera es el negocio con su ciudad y el vocabulario de una web
  // de presentación; la segunda mete la zona que nombró el cliente; la tercera
  // busca quien las hace, que es donde aparecen las de una sola página.
  return [
    { etiqueta: 'intencion-pagina', q: con(tipoConsultado, lugar, 'página web') },
    { etiqueta: 'intencion-landing', q: con(tipoConsultado, zona || lugar, 'landing') },
    { etiqueta: 'intencion-diseno', q: con(tipoConsultado, 'diseño web') },
  ];
}

export function consultasDe(encargo, { pedido = null } = {}) {
  const negocio = encargo?.negocio || {};
  const ciudad = negocio.ciudad || '';
  const pais = negocio.pais || '';
  const tipo = tipoConsultable(negocio.tipo);
  const areas = (Array.isArray(encargo?.areas) ? encargo.areas : [])
    .map((area) => (typeof area === 'string' ? area : area?.titulo))
    .filter(Boolean);

  const alcance = encargo?.alcance || negocio.alcance || null;
  const lugar = alcance === 'nacional' && pais ? pais : ciudad || pais;
  const sufijo = [lugar].filter(Boolean).join(' ');
  const consultas = [];

  const compuesta = (...piezas) => [piezas.filter(Boolean).join(' '), sufijo].filter(Boolean).join(' ').trim();

  const tipoNegocio = tipo || 'servicios profesionales';

  // 0. La intención que dijo el cliente, antes que nada: es la consulta más
  //    afinada y el tope corta por el final.
  consultas.push(...consultasDeIntencion(encargo, pedido, { tipo: tipoNegocio, sufijo }));

  // 1. Una por área.
  for (const area of areas) {
    consultas.push({ etiqueta: area, q: [area, sufijo].filter(Boolean).join(' ').trim() });
  }

  // 2. El negocio completo.
  consultas.push({ etiqueta: 'general', q: compuesta(tipoNegocio) });

  // 3. Referentes del sector según quien lo escribe (listas, "mejores").
  const referentes = concordarReferentes(tipoNegocio);
  consultas.push({ etiqueta: 'referentes', q: compuesta(referentes.adjetivo, referentes.tipo) });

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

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

// Qué foto sirve en cada sitio de la página. No es un adjetivo de catálogo
// («family hands», «team work», «happy people»): esas búsquedas devuelven la
// misma foto de banco de imágenes en un taller mecánico, en una floristería y en
// un despacho, y ninguna dice nada del negocio. Lo que se pide es el oficio
// concreto en acción: quién trabaja, con qué, para quién.
//
// El vocabulario va en español porque el encargo y sus palabras están en
// español: buscando el oficio en el idioma del cliente se parece más a lo que
// ese negocio enseña en su escaparate.
export const OFICIOS = [
  {
    // Taller mecánico, taller de motos, servicio automotriz.
    coincide: /taller|mecanic|automotriz|carrocer/,
    hero: 'mecánico trabajando',
    familia: 'mecánico equipo',
    comercial: 'entrega carro cliente',
    proceso: 'reparación carro',
  },
  {
    coincide: /florister|florer|flor/,
    hero: 'florista trabajando',
    familia: 'florista equipo',
    comercial: 'ramo flores cliente',
    proceso: 'preparación ramo',
  },
  {
    coincide: /dental|odontolog|dentista|clinica/,
    hero: 'odontólogo trabajando',
    familia: 'odontólogo equipo',
    comercial: 'paciente consulta dental',
    proceso: 'tratamiento dental sillón',
  },
  {
    coincide: /abogad|juridic|despacho|notari|legal/,
    hero: 'abogado trabajando',
    familia: 'abogado equipo',
    comercial: 'abogado cliente reunión',
    proceso: 'abogado revisando documentos',
  },
  {
    coincide: /panader|pasteler/,
    hero: 'panadero trabajando',
    familia: 'panadero equipo',
    comercial: 'cliente comprando pan',
    proceso: 'amasado de pan',
  },
  {
    coincide: /cafeter|café|bar /,
    hero: 'barista preparando café',
    familia: 'barista equipo',
    comercial: 'cliente en barra',
    proceso: 'preparación de café',
  },
  {
    coincide: /restaurant|cocina|comida|comedor/,
    hero: 'cocinero trabajando',
    familia: 'cocina equipo',
    comercial: 'cliente servido mesa',
    proceso: 'preparación plato',
  },
];

// Sector que no está en la tabla: se pide el oficio sin ponerle nombre propio,
// pero siempre pegado al tipo de negocio y sin adjetivos de catálogo.
export const OFICIO_POR_DEFECTO = {
  hero: 'profesional trabajando',
  familia: 'equipo del oficio',
  comercial: 'cliente atendido',
  proceso: 'trabajo en proceso',
};

// Un concepto de este tipo no describe el negocio: describe un catálogo. Ninguna
// consulta del plan puede contenerlos, ni hoy ni cuando se añada un sector.
export const TERMINOS_DE_ESTILO_DE_VIDA = [
  'family hands',
  'team work',
  'teamwork',
  'business meeting',
  'signing contract',
  'happy people',
  'office lifestyle',
  'office life',
  'people smiling',
  'smiling',
];

// El error de programación: el plan dejó de atar la búsqueda al negocio.
export class ErrorDeConsulta extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeConsulta';
  }
}

const sinAcentos = (texto) =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// Rechazo explícito: una consulta que no nombra el tipo de negocio, o que pide
// un concepto de estilo de vida, es un error de programación y revienta aquí —
// no se descubre tres semanas después mirando la foto publicada.
export function validarConsulta(consulta, sector) {
  const texto = String(consulta || '').toLowerCase();
  const tipo = String(sector || '').toLowerCase();
  if (!tipo || !texto.includes(tipo)) {
    throw new ErrorDeConsulta(
      `Consulta «${consulta}» sin el tipo de negocio «${sector}»: es un error de programación en planDeFotos.`
    );
  }
  // El tipo de negocio lo dijo el cliente: se aparta antes de mirar si la
  // consulta pide un concepto de catálogo. Lo que se juzga es el vocabulario que
  // pone el plan, no las palabras del encargo.
  const sinSector = texto.split(tipo).join(' ');
  const generico = TERMINOS_DE_ESTILO_DE_VIDA.find((termino) => sinSector.includes(termino));
  if (generico) {
    throw new ErrorDeConsulta(
      `Consulta «${consulta}» pide «${generico}», que devuelve foto de banco de imágenes: es un error de programación en planDeFotos.`
    );
  }
  return consulta;
}

export function oficioDe(sector) {
  const tipo = sinAcentos(terminoCorto(sector, 4));
  const encontrado = tipo ? OFICIOS.find((oficio) => oficio.coincide.test(tipo)) : null;
  return encontrado || OFICIO_POR_DEFECTO;
}

// Las tres estructuras piden, como mucho, estas cinco secciones. `oficio` es
// inyectable para poder probar el rechazo: el plan real nunca lo pasa.
export function construirPlan({ sector, ciudad = '', pais = '', oficio = null } = {}) {
  // En minúsculas: una consulta de búsqueda no lleva mayúsculas a mitad de frase
  // aunque el cliente escriba su sector en mayúsculas.
  const tipo = (terminoCorto(sector, 4) || 'servicios profesionales').toLowerCase();
  const vocabulario = oficio || oficioDe(tipo);
  const lugar = [tipo, ciudad, pais].filter(Boolean).join(' ');

  const plan = [
    // El hero enseña el oficio en acción: es la foto que dice a qué se dedica
    // este negocio antes de leer una palabra.
    { seccion: 'hero', etiqueta: 'hero', consulta: `${vocabulario.hero} ${tipo}` },
    // Confianza es gente del oficio trabajando junta, no manos anónimas.
    { seccion: 'familia', etiqueta: 'familia', consulta: `${vocabulario.familia} ${tipo}` },
    { seccion: 'comercial', etiqueta: 'comercial', consulta: `${vocabulario.comercial} ${tipo}` },
    { seccion: 'proceso', etiqueta: 'reunión', consulta: `${vocabulario.proceso} ${tipo}` },
    // El lugar es la única sección donde el visitante tiene que reconocer su
    // ciudad, y va con el tipo de negocio para no traer una postal cualquiera.
    { seccion: 'ciudad', etiqueta: 'ciudad', consulta: lugar },
  ];

  for (const paso of plan) validarConsulta(paso.consulta, tipo);
  return plan.slice(0, LIMITES.fotos);
}

export function planDeFotos(encargo) {
  const negocio = encargo?.negocio || {};
  // El sector manda: es lo que hace que la foto sea de este negocio y no de
  // cualquiera. Si el encargo no lo trae, se cae al genérico de servicios.
  return construirPlan({
    sector: negocio.tipo,
    ciudad: negocio.ciudad || '',
    pais: negocio.pais || '',
  });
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

// Fotos: plan por sección, búsqueda en Unsplash, descarga a la biblioteca.
//
// Reglas que no se negocian:
// - Nunca se usan imágenes de los sitios medidos: solo Unsplash, con licencia.
// - El alt no se inventa: si Unsplash no describe la foto, la foto no entra.
// - Cada foto se guarda con sus etiquetas y su crédito; el crédito se imprime.
//
// Lo que se comprobó contra la API real de Unsplash y manda sobre la intuición:
// - Pegar el tipo de negocio detrás del oficio deja la búsqueda en cero:
//   «mecánico trabajando taller mecánico de autos» no devuelve nada, y
//   «mecánico trabajando» devuelve miles. Por eso la consulta es corta y del
//   oficio, y el sector no se concatena nunca.
// - Los alt vienen en inglés casi siempre. El filtro que decide si la foto sirve
//   compara contra el vocabulario del oficio en los dos idiomas, no contra la
//   consulta: comparar con la consulta en español descartaba fotos buenas.
// - Ninguna sección se queda sin foto mientras quede una consulta de la cadena.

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
// Cada sección lleva tres consultas en orden: la del oficio, una más ancha y una
// de reserva. La primera va en español porque así se habla el encargo; las otras
// dos, en inglés, que es donde Unsplash tiene el inventario completo. Y ninguna
// lleva el tipo de negocio pegado: eso fue exactamente lo que dejó la página sin
// fotos.
//
// `palabras` es el vocabulario con el que se acepta un alt: si la descripción de
// la foto no nombra el oficio en español o en inglés, la foto no sirve y se pasa
// a la siguiente consulta de la cadena.
export const OFICIOS = [
  {
    // Taller mecánico, taller de motos, servicio automotriz.
    coincide: /taller|mecanic|automotriz|carrocer/,
    palabras: [
      'mechanic',
      'mechanics',
      'garage',
      'workshop',
      'repair',
      'engine',
      'car',
      'auto',
      'vehicle',
      'tire',
      'wrench',
      'technician',
      'motor',
      'taller',
      'mecanic',
    ],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'mechanic tools workbench',
    secciones: {
      hero: ['mecánico trabajando', 'mechanic car repair', 'auto mechanic workshop'],
      familia: ['mecánico equipo', 'mechanics in garage', 'car repair workshop'],
      comercial: ['car handover customer', 'entrega carro cliente', 'mechanic customer keys'],
      proceso: ['reparación carro', 'mechanic car repair', 'car engine repair'],
      ciudad: ['mechanic tools workbench', 'workshop tools close up', 'car engine detail'],
    },
  },
  {
    coincide: /florister|florer|flor/,
    palabras: ['florist', 'florists', 'flower', 'flowers', 'bouquet', 'shop', 'floristeria', 'flores', 'ramo', 'plants'],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'florist scissors and ribbon',
    secciones: {
      hero: ['florista trabajando', 'florist working', 'flower shop arranging'],
      familia: ['florista equipo', 'florist team shop', 'flower shop staff'],
      comercial: ['florist handing flowers to customer', 'ramo flores cliente', 'flower shop customer'],
      proceso: ['florist arranging flowers in shop', 'preparación ramo', 'florist arranging bouquet'],
      ciudad: ['florist scissors and ribbon', 'flower wrapping table', 'florist workbench detail'],
    },
  },
  {
    coincide: /dental|odontolog|dentista|clinica/,
    palabras: [
      'dentist',
      'dentists',
      'dental',
      'tooth',
      'teeth',
      'odontolog',
      'clinic',
      'patient',
      'hygienist',
      'x-ray',
    ],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'dental instruments tray',
    secciones: {
      hero: ['odontólogo trabajando', 'dentist working', 'dentist treating patient'],
      familia: ['odontólogo equipo', 'dentist team', 'dental team clinic'],
      comercial: ['paciente consulta dental', 'dentist talking to patient', 'dental patient consultation'],
      proceso: ['tratamiento dental sillón', 'dentist treating patient', 'dental treatment chair'],
      ciudad: ['dental instruments tray', 'dental chair detail', 'dentist tools close up'],
    },
  },
  {
    coincide: /abogad|juridic|despacho|notari|legal/,
    palabras: [
      'lawyer',
      'lawyers',
      'attorney',
      'legal',
      'law',
      'office',
      'desk',
      'documents',
      'abogado',
      'abogada',
      'contrato',
      'contract',
      'court',
    ],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'lawyer desk documents and pen',
    secciones: {
      hero: ['abogado trabajando', 'lawyer working', 'attorney at desk'],
      familia: ['abogado equipo', 'lawyers meeting office', 'law firm team'],
      comercial: ['abogado cliente reunión', 'lawyer client meeting', 'attorney consulting client'],
      proceso: ['abogado revisando documentos', 'lawyer reviewing documents', 'legal documents signing'],
      ciudad: ['lawyer desk documents and pen', 'law books shelf detail', 'desk papers close up'],
    },
  },
  {
    coincide: /panader|pasteler/,
    palabras: ['baker', 'bakers', 'bakery', 'bread', 'dough', 'oven', 'panadero', 'pastry', 'cake', 'pan'],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'bakery tools rolling pin flour',
    secciones: {
      hero: ['panadero trabajando', 'baker working', 'baker kneading dough'],
      familia: ['panadero equipo', 'bakery team', 'bakers in bakery'],
      comercial: ['cliente comprando pan', 'bakery customer', 'customer buying bread'],
      proceso: ['amasado de pan', 'kneading bread dough', 'bread baking oven'],
      ciudad: ['bakery tools rolling pin flour', 'bread on the shelf', 'baker hands dough detail'],
    },
  },
  {
    coincide: /cafeter|café|bar /,
    palabras: ['barista', 'coffee', 'cafe', 'espresso', 'latte', 'cafeteria', 'cup'],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'coffee grinder and beans',
    secciones: {
      hero: ['barista preparando café', 'barista making coffee', 'barista espresso machine'],
      familia: ['barista equipo', 'barista team cafe', 'coffee shop staff'],
      comercial: ['cliente en barra', 'coffee shop customer', 'customer at cafe counter'],
      proceso: ['preparación de café', 'espresso preparation', 'coffee brewing'],
      ciudad: ['coffee grinder and beans', 'espresso machine detail', 'coffee beans close up'],
    },
  },
  {
    coincide: /restaurant|cocina|comida|comedor/,
    palabras: ['chef', 'cook', 'kitchen', 'restaurant', 'food', 'plate', 'cocinero', 'dish', 'waiter'],
    // El lugar se enseña con el detalle del oficio —herramientas, banco,
    // instrumental—, nunca con una fachada: ver `TERMINOS_DE_FACHADA`.
    detalle: 'kitchen pans and utensils',
    secciones: {
      hero: ['cocinero trabajando', 'chef cooking', 'chef in kitchen'],
      familia: ['cocina equipo', 'kitchen staff', 'chefs working kitchen'],
      comercial: ['cliente servido mesa', 'waiter serving customer', 'restaurant customer table'],
      proceso: ['preparación plato', 'plating food', 'cooking dish kitchen'],
      ciudad: ['kitchen pans and utensils', 'chef knives and board', 'stove and pans detail'],
    },
  },
];

// Sector que no está en la tabla: se pide el oficio sin ponerle nombre propio.
// Aun así la cadena tiene tres consultas: quedarse sin foto no es una opción.
export const OFICIO_POR_DEFECTO = {
  palabras: ['professional', 'worker', 'office', 'shop', 'team', 'business', 'trabajo', 'profesional'],
  detalle: 'tools of the trade workbench',
  secciones: {
    hero: ['profesional trabajando', 'professional at work', 'worker on the job'],
    familia: ['equipo del oficio', 'small business team', 'staff working shop'],
    comercial: ['cliente atendido', 'customer being served', 'shop owner customer'],
    proceso: ['trabajo en proceso', 'craftsman working', 'work in progress shop'],
    ciudad: ['tools of the trade workbench', 'workbench tools close up', 'hand tools detail'],
  },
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

// Del lugar no se pide la fachada. Desde el alt no se sabe si el cartel está en
// otro idioma ni de qué país es la matrícula, y la última página publicada
// enseñó un garaje de Ontario con «RUST CHECK» bajo un titular que decía
// Laureles. La sección del lugar usa una foto de detalle del oficio —herramientas,
// banco de trabajo, motor, llantas—, que no delata país. El día que el cliente
// suba su propia foto de fachada, esa sí entrará: hoy no hay carga de fotos y no
// se inventa la función.
export const TERMINOS_DE_FACHADA = [
  'exterior',
  'storefront',
  'shop front',
  'front door',
  'facade',
  'fachada',
  'building',
  'office front',
  'street view',
];

// Lo que la foto no puede enseñar por muy bien que puntúe: postales de ciudad,
// paisaje, siluetas y manos anónimas. No es una lista negra de mil palabras: es
// el criterio que se comprobó en la página publicada, donde la única foto que
// quedó fue «a city with mountains in the background».
export const NO_SIRVE = [
  'city',
  'cities',
  'cityscape',
  'skyline',
  'sky',
  'sunset',
  'sunrise',
  'landscape',
  'mountain',
  'mountains',
  'beach',
  'forest',
  'silhouette',
  'silhouettes',
  'postcard',
  'aerial',
  'panorama',
  'tourist',
  'tourists',
  'tourism',
];

// Nombres de persona u oficio: con uno de estos en el alt, la foto enseña a
// alguien trabajando y no un objeto suelto ni unas manos sin dueño.
export const PERSONAS = [
  'man',
  'men',
  'woman',
  'women',
  'person',
  'people',
  'mechanic',
  'mechanics',
  'florist',
  'florists',
  'dentist',
  'dentists',
  'baker',
  'bakers',
  'barista',
  'chef',
  'cook',
  'lawyer',
  'lawyers',
  'attorney',
  'technician',
  'worker',
  'workers',
  'team',
  'staff',
  'owner',
  'assistant',
  'patient',
  'customer',
  'client',
  'boy',
  'girl',
  'child',
  'couple',
  'hygienist',
];

// Dónde se atiende: el local. En la sección del lugar manda esto y no la cara:
// una fachada con el cartel de «OPEN» dice más de dónde llevar el carro que un
// empleado puliendo una carrocería.
export const LUGARES = [
  'shop',
  'garage',
  'workshop',
  'storefront',
  'store',
  'office',
  'building',
  'entrance',
  'front',
  'center',
  'centre',
  'premises',
  'studio',
  'clinic',
  'facade',
];

// El momento de atender a alguien. Se comprobó contra la API: «ramo flores
// cliente» devuelve novias con ramo y «entrega carro cliente» devuelve furgones
// de reparto; lo que enseña el trato con el cliente son estas palabras en el alt.
export const CLIENTES = [
  'customer',
  'customers',
  'client',
  'clients',
  'patient',
  'patients',
  'handing',
  'shaking',
  'assisting',
  'talking',
  'serving',
  'buying',
  'consultation',
  'meeting',
  'greeting',
];

// El error de programación: el plan volvió a pegar el tipo de negocio detrás del
// oficio, o pidió un concepto de catálogo.
export class ErrorDeConsulta extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeConsulta';
  }
}

export const sinAcentos = (texto) =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const tokens = (texto) => sinAcentos(texto).split(/[^a-z0-9]+/).filter(Boolean);

// Rechazo explícito: una consulta que vuelve a pegar el tipo de negocio detrás
// del oficio, o que pide un concepto de estilo de vida, es un error de
// programación y revienta aquí — no se descubre tres semanas después mirando la
// página publicada y viendo que cuatro de cinco secciones se quedaron sin foto.
export function validarConsulta(consulta, sector, seccion = null) {
  const texto = String(consulta || '').toLowerCase();
  const tipo = String(sector || '').toLowerCase();
  // La fachada de banco de imágenes es un error de programación, no un fallo de
  // la búsqueda: se rechaza aquí y se ve en las pruebas, no tres semanas después
  // en la página publicada.
  if (seccion === 'ciudad') {
    const fachada = TERMINOS_DE_FACHADA.find((termino) => texto.includes(termino));
    if (fachada) {
      throw new ErrorDeConsulta(
        `Consulta «${consulta}» pide la fachada («${fachada}») en la sección del lugar: desde el alt no se sabe de qué país es el local. La sección del lugar pide el detalle del oficio.`
      );
    }
  }
  // El defecto que se vio en la API fue pegar la frase entera del sector detrás
  // del oficio: «mecánico trabajando taller mecánico de autos», cero resultados.
  // Un sector de una sola palabra puede ser parte legítima del oficio —«abogado»
  // en «abogado trabajando», «café» en «barista preparando café»— y ahí no hay
  // nada que rechazar.
  const pegado = tipo.split(/\s+/).filter(Boolean).length > 1 && texto.includes(tipo);
  if (pegado) {
    throw new ErrorDeConsulta(
      `Consulta «${consulta}» vuelve a pegar el tipo de negocio «${sector}»: con el sector detrás, Unsplash devuelve cero. Es un error de programación en planDeFotos.`
    );
  }
  // El tipo de negocio lo dijo el cliente: se aparta antes de mirar si la
  // consulta pide un concepto de catálogo. Lo que se juzga es el vocabulario que
  // pone el plan, no las palabras del encargo.
  const sinSector = tipo ? texto.split(tipo).join(' ') : texto;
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
  const secciones = vocabulario.secciones || OFICIO_POR_DEFECTO.secciones;
  const palabras = vocabulario.palabras || OFICIO_POR_DEFECTO.palabras;

  const seccion = (nombre, etiqueta) => {
    // La ciudad no entra en ninguna consulta: «taller mecánico de autos Medellín
    // Colombia» devolvió dos resultados y una postal de ciudad. El lugar se
    // enseña con el local del oficio, no con el panorama.
    const propias = secciones[nombre] || OFICIO_POR_DEFECTO.secciones[nombre];
    // La sección del lugar ya pide detalle del oficio en la tabla de oficios; la
    // fachada de banco de imágenes no entra.
    const cadena = propias
      .map((consulta) => consulta.toLowerCase().trim())
      .filter(Boolean);
    // Hero, confianza y atención al cliente enseñan a alguien trabajando: es lo
    // que el juez visual echó de menos («no hay una sola cara»). El proceso y el
    // local pueden ser el objeto del oficio sin una persona delante.
    const persona = nombre === 'hero' || nombre === 'familia' || nombre === 'comercial';
    // Cada sección se juzga por lo suyo: el trato con el cliente, el local, o
    // una persona trabajando.
    const preferir = nombre === 'comercial' ? 'cliente' : nombre === 'ciudad' ? 'lugar' : 'persona';
    return { seccion: nombre, etiqueta, cadena, consulta: cadena[0], palabras, persona, preferir };
  };

  const plan = [
    // El hero enseña el oficio en acción: es la foto que dice a qué se dedica
    // este negocio antes de leer una palabra.
    seccion('hero', 'hero'),
    // Confianza es gente del oficio trabajando junta, no manos anónimas.
    seccion('familia', 'familia'),
    seccion('comercial', 'comercial'),
    seccion('proceso', 'reunión'),
    // El lugar es la única sección donde el visitante tiene que reconocer dónde
    // lo atienden; se pide el local del oficio, no una postal.
    seccion('ciudad', 'ciudad'),
  ].slice(0, LIMITES.fotos);

  for (const paso of plan) for (const consulta of paso.cadena) validarConsulta(consulta, tipo, paso.seccion);
  // La ciudad y el país siguen en la firma porque el encargo los trae, pero no
  // entran en ninguna consulta: lo que se enseña es el local, no el panorama.
  return plan;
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

// La variante de cada palabra que aparece en un alt en inglés («car» → «cars»,
// «repair» → «repairing»), sin abrir la puerta a «carpet» o «scarce».
const variantes = (palabra) => {
  const base = [palabra, `${palabra}s`, `${palabra}es`];
  if (palabra.length >= 4) base.push(`${palabra}ing`, `${palabra}ed`, `${palabra}er`, `${palabra}ers`);
  return base;
};

// ¿El alt nombra alguna palabra del oficio? Palabra entera, no trozo.
export function palabraEnAlt(alt, palabras) {
  const texto = sinAcentos(alt);
  const partes = new Set(tokens(alt));
  return (palabras || []).some((palabra) => {
    const limpia = sinAcentos(palabra).trim();
    if (!limpia) return false;
    if (limpia.includes(' ') || limpia.includes('-')) return texto.includes(limpia);
    return variantes(limpia).some((forma) => partes.has(forma));
  });
}

// Cuántas palabras de la lista nombra el alt: sirve para preferir la foto que
// dice «mechanic» y «engine» sobre la que solo dice «workshop».
const aciertos = (alt, palabras) => {
  const texto = sinAcentos(alt);
  const partes = new Set(tokens(alt));
  return (palabras || []).filter((palabra) => {
    const limpia = sinAcentos(palabra).trim();
    if (!limpia) return false;
    if (limpia.includes(' ') || limpia.includes('-')) return texto.includes(limpia);
    return variantes(limpia).some((forma) => partes.has(forma));
  }).length;
};

// ¿La foto es de postal o de manos sin dueño? Los dos casos que se vieron en la
// página publicada: la vista de la ciudad y las manos con grasa sin una cara.
export function esAltGenerico(alt) {
  const partes = new Set(tokens(alt));
  if (NO_SIRVE.some((palabra) => partes.has(palabra))) return true;
  const manos = partes.has('hand') || partes.has('hands') || partes.has('arm') || partes.has('arms');
  if (!manos) return false;
  const hayPersona = PERSONAS.some((persona) => partes.has(persona) || partes.has(`${persona}s`));
  return !hayPersona;
}

// Rótulos en inglés: lo que delata que el local de la foto está en otro país.
// Se comprobó en la página publicada, donde el alt de la sección `ciudad`
// citaba el cartel de un garaje de Ontario («OPEN») debajo de un titular que
// hablaba de Laureles. Un rótulo extranjero no se arregla con un recorte: la
// foto no vale para un negocio en español.
//
// La lista no es una sola: hay palabras que nombran el cartel y palabras que
// describen la escena. Tratadas igual se comían 4 de los 10 alts reales de
// `mechanic car repair`, entre ellos el del hero publicado —«Mechanics working
// on cars in a bright, spacious automotive repair workshop»—, donde «repair»
// cuenta el local, no copia un letrero. Quedaban 2 alts utilizables de 10.

// Estas no describen una escena: dicen lo que está pintado en el cartel. Cuentan
// siempre, en cualquier caja y en cualquier posición del alt.
export const ROTULOS_SIEMPRE = [
  'auto service',
  'days a week',
  'since',
  'motors',
  'tires',
  '7 days',
  'mon-fri',
];

// Y estas sí pueden describir la escena («a man working on a car in a garage»).
// Solo son rótulo si van como van los carteles: en mayúsculas, copiadas tras
// «sign reading» / «sign that reads» / «reads», o entre comillas.
export const ROTULOS_EN_CARTEL = ['open', 'repair', 'garage'];

// El alt que cita un cartel. La comilla es la señal más fuerte —está copiando lo
// que leyó, en cualquier idioma—, y le sigue el anuncio explícito del letrero. La
// matrícula legible no se puede ver desde el alt: esa parte se mira en la foto.
const CITA_DE_CARTEL = /\bsign\s+(?:reading|saying|that\s+reads|that\s+says)\b|\breads\b/i;

// La palabra tal como está pintada en el cartel: en mayúsculas, con la caja que
// no usa una descripción.
const enMayusculas = (texto, palabras) => {
  const crudos = String(texto).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return palabras.some((palabra) => crudos.includes(palabra.toUpperCase()));
};

export function citaRotuloExtranjero(alt) {
  const texto = String(alt ?? '');
  if (!texto.trim()) return false;
  if (/["“”«»]/.test(texto)) return true;
  if (CITA_DE_CARTEL.test(texto)) return true;
  if (palabraEnAlt(texto, ROTULOS_SIEMPRE)) return true;
  return enMayusculas(texto, ROTULOS_EN_CARTEL);
}

// Elige la candidata cuyo alt nombra el oficio (y lo nombra mejor: dos palabras
// del oficio valen más que una), prefiriendo la que además enseña a alguien
// trabajando —o el local, en la sección del lugar— y saltando las fotos ya
// usadas en otra sección. En las secciones que piden personas, una foto sin una
// cara no entra aunque su alt nombre el oficio. Devuelve null si ninguna sirve:
// entonces manda la siguiente consulta de la cadena, no la primera que llegó.
export function elegirCandidata(
  resultados,
  { palabras = [], usados = new Set(), persona = false, preferir = 'persona' } = {}
) {
  const favoritas = preferir === 'lugar' ? LUGARES : preferir === 'cliente' ? CLIENTES : PERSONAS;
  let mejor = null;
  let mejorPuntaje = 0;
  for (const candidato of resultados || []) {
    if (!candidato?.id || usados.has(candidato.id)) continue;
    if (!candidato?.urls?.raw) continue;
    const alt = altDe(candidato);
    if (!alt) continue;
    if (esAltGenerico(alt)) continue;
    // Un cartel en inglés pone un local de otro país en una página que habla de
    // este: antes sin foto que con una fachada que no es la del cliente.
    if (citaRotuloExtranjero(alt)) continue;
    const delOficio = aciertos(alt, palabras);
    if (!delOficio) continue;
    if (persona && !palabraEnAlt(alt, PERSONAS)) continue;
    // Con lo propio de la sección en el alt —una persona, un cliente, el local—
    // la foto enseña el oficio; sin eso enseña un objeto: vale, pero solo si no
    // hay nada mejor.
    const puntaje = delOficio + 2 * aciertos(alt, favoritas);
    if (puntaje > mejorPuntaje) {
      mejor = candidato;
      mejorPuntaje = puntaje;
    }
  }
  return mejor;
}

export class ErrorDeFotos extends Error {}

async function buscarUnsplash({ consulta, clave, fetchImpl = fetch, timeoutMs = 20_000 }) {
  const url = new URL('https://api.unsplash.com/search/photos');
  url.searchParams.set('query', consulta);
  url.searchParams.set('per_page', '10');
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

// Tamaño de la foto: 1600 de ancho es lo que pide la hoja, y 620 de alto es
// exactamente la proporción de la banda de la estructura (alto de pantalla
// 0.62 sobre 1440 px de ancho son 558 px; 1440/558 = 1600/620). Con ese par el
// archivo ya trae la forma que se va a pintar y el `object-fit: cover` no tiene
// que reencuadrar nada.
export const ANCHO_FOTO = 1600;
export const ALTO_BANDA = 620;

// ¿El alt de la foto habla de alguien? En una foto de personas se pide el
// recorte centrado en caras; en una fachada, no: recortar por caras una foto sin
// caras la deja en un detalle arbitrario.
export function mencionaPersonas(alt) {
  return palabraEnAlt(alt, [...PERSONAS, ...PERSONAS_ES]);
}

const PERSONAS_ES = [
  'mecánico',
  'mecanico',
  'mecánicos',
  'manos',
  'mano',
  'retrato',
  'retratos',
  'equipo',
  'cliente',
  'clientes',
  'dentista',
  'dentistas',
  'florista',
  'floristas',
  'persona',
  'personas',
];

// La URL que de verdad se pide, con el recorte ya aplicado por imgix. Se
// devuelve aparte para poder guardarla en el registro y auditar en el informe
// qué se pidió, no solo qué archivo quedó.
export function urlDeDescarga(resultado, { personas = false } = {}) {
  const crudo = resultado.urls.raw;
  const separador = crudo.includes('?') ? '&' : '?';
  const comunes = `w=${ANCHO_FOTO}&q=80&fm=jpg`;
  return personas
    ? `${crudo}${separador}${comunes}&h=${ALTO_BANDA}&fit=crop&crop=faces`
    : `${crudo}${separador}${comunes}&fit=max`;
}

export async function descargarFoto({ foto, resultado, carpeta, fetchImpl = fetch, timeoutMs = 45_000 }) {
  const destino = path.join(carpeta, foto.archivo);
  const personas = mencionaPersonas(foto.alt);
  const url = urlDeDescarga(resultado, { personas });
  // Queda en el registro (y en el informe): la URL pedida es la prueba de que el
  // recorte se aplicó.
  foto.unsplash = { ...(foto.unsplash || {}), url_pedida: url, recorte: personas ? 'caras' : 'completo' };
  const respuesta = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!respuesta.ok) throw new Error(`No se pudo descargar la foto (${respuesta.status})`);
  const tipo = respuesta.headers.get('content-type') || '';
  if (!tipo.startsWith('image/')) throw new Error('La descarga no devolvió una imagen');
  const bytes = Buffer.from(await respuesta.arrayBuffer());
  if (bytes.length < 1024) throw new Error('La imagen llegó vacía');
  fs.writeFileSync(destino, bytes);
  return { archivo: foto.archivo, bytes: bytes.length };
}

// Descarga una foto por cada sección del plan, bajando por la cadena de respaldo
// hasta que alguna consulta dé una foto cuyo alt nombre el oficio. Devuelve las
// fotos, los descartes y el plan con lo que pasó en cada sección: qué consulta
// ganó, cuántos resultados trajo y cuáles fallaron. Eso es lo que se imprime en
// el informe.
export async function conseguirFotos({
  encargo,
  cfg,
  fetchImpl = fetch,
  maxConsultas = LIMITES.consultas_fotos,
}) {
  if (!cfg.unsplash) throw new ErrorDeFotos('Falta UNSPLASH_ACCESS_KEY: no se pueden buscar fotos.');

  fs.mkdirSync(cfg.biblioteca, { recursive: true });
  const usados = new Set();
  const fotos = [];
  const descartes = [];
  // La misma consulta no se pide dos veces: hero y proceso comparten la ancha.
  const cache = new Map();
  let peticiones = 0;
  const planFinal = [];

  for (const paso of planDeFotos(encargo)) {
    const intentos = [];
    let elegida = null;
    let ganadora = null;
    let resultadosGanadora = 0;
    let falloCorto = null;

    for (const consulta of paso.cadena) {
      // Lo ya pedido se reutiliza aunque el tope esté agotado: son cero peticiones.
      if (!cache.has(consulta) && peticiones >= maxConsultas) {
        const motivo = `tope de peticiones de la obra (${maxConsultas}) alcanzado`;
        intentos.push({ consulta, motivo, resultados: 0 });
        continue;
      }

      let crudos;
      try {
        if (cache.has(consulta)) crudos = cache.get(consulta);
        else {
          peticiones += 1;
          crudos = await buscarUnsplash({ consulta, clave: cfg.unsplash, fetchImpl });
          cache.set(consulta, crudos);
        }
      } catch (error) {
        // Un 429 o un corte de red no dicen nada de la consulta: se apunta el
        // fallo y se sigue con la siguiente sección, sin gastar más peticiones.
        intentos.push({ consulta, motivo: error.message, resultados: 0 });
        falloCorto = `${consulta}: ${error.message}`;
        break;
      }

      if (!crudos.length) {
        const motivo = '0 resultados';
        intentos.push({ consulta, motivo, resultados: 0 });
        continue;
      }

      const candidata = elegirCandidata(crudos, {
        palabras: paso.palabras,
        usados,
        persona: paso.persona,
        preferir: paso.preferir,
      });
      if (!candidata) {
        // Cuántas cayeron por cartel se dice aparte: no es lo mismo que la
        // consulta no traiga nada a que traiga fotos de un garaje de Ontario.
        const conRotulo = crudos.filter((c) => citaRotuloExtranjero(altDe(c))).length;
        const motivo = conRotulo
          ? `${conRotulo} de ${crudos.length} resultados con cartel o rótulo en inglés`
          : `ningún alt del oficio entre ${crudos.length} resultados`;
        intentos.push({ consulta, motivo, resultados: crudos.length, descartadas_por_rotulo: conRotulo });
        continue;
      }

      const foto = fotoDeUnsplash({ resultado: candidata, ...paso, consulta });
      if (!foto) {
        const motivo = 'sin descripción: no se inventa el alt';
        intentos.push({ consulta, motivo, resultados: crudos.length });
        continue;
      }

      try {
        await descargarFoto({ foto, resultado: candidata, carpeta: cfg.biblioteca, fetchImpl });
      } catch (error) {
        intentos.push({ consulta, motivo: error.message, resultados: crudos.length });
        // La descarga falla después de gastar la petición: se prueba la
        // siguiente consulta de la cadena en vez de dejar la sección vacía.
        continue;
      }

      usados.add(candidata.id);
      elegida = foto;
      ganadora = consulta;
      resultadosGanadora = crudos.length;
      break;
    }

    if (!elegida) {
      // El motivo conserva la causa: un 429 o una sección sin resultados no son
      // lo mismo cuando alguien lee el informe tres semanas después.
      const motivo = falloCorto || `las ${paso.cadena.length} consultas de la cadena fallaron`;
      descartes.push({ seccion: paso.seccion, motivo });
    }
    planFinal.push({
      ...paso,
      ganadora,
      resultados: resultadosGanadora,
      alt: elegida?.alt || null,
      intentos,
    });
    if (elegida) fotos.push(elegida);
  }

  if (!fotos.length) {
    throw new ErrorDeFotos('Unsplash no devolvió ninguna foto utilizable para este encargo.');
  }

  actualizarIndice(cfg.biblioteca, fotos);
  // `peticiones` es lo que de verdad se gastó de cuota: el tope se cuenta sobre
  // esto, no sobre las consultas que se pensaron.
  return { fotos, descartes, plan: planFinal, peticiones };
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

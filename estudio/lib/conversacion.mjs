// El turno de conversación.
//
// El sistema le pasa al modelo la skill `encargo-web` tal cual —es el razonamiento
// que ya está escrito y probado— más las reglas del contrato y el estado actual.
// El modelo devuelve SIEMPRE el mismo objeto JSON; aquí se comprueba, y si no
// cumple se reintenta una vez con el motivo. No se inventa el turno que falta.

import fs from 'node:fs';
import path from 'node:path';

import { extraerTelefono } from './contacto.mjs';
import { conReintentos, esTexto, primerJson, sinAcentos, texto } from './util.mjs';

export const ESTADOS = ['conversando', 'trabajando', 'listo', 'error'];

// ---------------------------------------------------------------------------
// Esquema del turno
// ---------------------------------------------------------------------------

export const ESQUEMA = `Devuelve SIEMPRE un único objeto JSON, sin texto alrededor:
{
  "respuesta": "lo que se le dice al cliente, en su idioma, en dos o tres frases",
  "pregunta": "la única pregunta del turno, o null",
  "listo": false,
  "brief": {
    "negocio": { "nombre": "...", "tipo": "sintagma del sector, máximo 6 palabras: «estudio de diseño web», «clínica dental»", "ciudad": "...", "pais": "...", "alcance": "local|nacional|internacional" },
    "areas": [ { "id": "slug", "titulo": "el área tal como la dijo el cliente" } ],
    "vende_a": "personas|empresas|ambas|null",
    "arquetipo": "uno de los seis arquetipos de la skill, con su razón aparte",
    "direccion_diseno": { "frase": "...", "por_que": "..." },
    "tono": { "valor": "sobrio|con_fuerza|neutro", "origen": "dicho|inferido" },
    "contacto": { "telefono": "solo si el cliente lo escribió", "whatsapp": "solo dígitos con indicativo, solo si lo escribió" },
    "faltantes": ["dato que sigue faltando y no bloquea"],
    "procedencia": {
      "negocio.ciudad": { "origen": "dicho|inferido", "confianza": "alta|media|baja" }
    }
  }
}`;

export const REGLAS = `Reglas del turno, sin excepciones:
1. Una sola pregunta por turno. Si "pregunta" no es null, "listo" es false.
2. No se pregunta lo que el cliente ya dijo. Todo lo que dijo va en el brief con "origen": "dicho"; lo que deduces, con "origen": "inferido" y su "confianza".
3. Toda inferencia se declara en "procedencia". Si no estás seguro, la confianza es "baja".
4. "listo" es true cuando el brief ya tiene áreas, ciudad y país y no queda nada que cambie el diseño. Ahí "pregunta" es null.
5. Nada de datos inventados: ni cifras, ni años, ni testimonios, ni nombres de socios, ni casos de éxito. Lo que el cliente no dijo no existe.
6. Los "id" de las áreas son slugs en minúsculas sin acentos.
7. "respuesta" va en el idioma del cliente y no repite el cuestionario: dice qué entendiste y qué corregirías.
8. "negocio.tipo" nombra el sector en un sintagma corto de 6 palabras como máximo: «estudio de diseño web», «clínica dental», «despacho de abogados». Sin cifras, sin punto y coma, sin dos puntos y sin verbos conjugados. Cuánta gente trabaja, desde qué año, precios, proyectos o cualquier otra explicación no van ahí: cada dato tiene su campo, y si no lo tiene, va en "faltantes".`;

// El tono y el negocio sí se preguntan, con opciones cerradas; lo demás se
// inventa y se marca. El contacto no se pregunta nunca: lo pone el estudio de
// ejemplo y el cliente lo cambia en el editor.
export const REGLAS_DATOS = `9. "tono" es el ánimo que el cliente pidió para la página, en valor cerrado: "sobrio", "con_fuerza" o "neutro". "origen": "dicho" solo si lo pidió con esas palabras; si lo deduces, "inferido". Si no hay señal clara, "neutro" con "inferido".
10. El teléfono y el WhatsApp no se inventan en este turno: "contacto" lleva solo los dígitos que el cliente escribió. Si no los dio, déjalo vacío y no los pidas: el estudio pone un número de ejemplo, marcado como tal, y el cliente lo cambia en el editor.`;

// ---------------------------------------------------------------------------
// Normalización del brief de encargo
// ---------------------------------------------------------------------------

const ORIGENES = ['dicho', 'inferido'];
const CONFIANZAS = ['alta', 'media', 'baja'];

// Valores cerrados del tono: la paleta decide con esto, así que no puede ser
// texto libre.
export const TONOS = ['sobrio', 'con_fuerza', 'neutro'];

const TONO_ALIAS = new Map([
  ['sobrio', 'sobrio'],
  ['sobria', 'sobrio'],
  ['serio', 'sobrio'],
  ['seria', 'sobrio'],
  ['discreto', 'sobrio'],
  ['discreta', 'sobrio'],
  ['callado', 'sobrio'],
  ['con_fuerza', 'con_fuerza'],
  ['fuerza', 'con_fuerza'],
  ['fuerte', 'con_fuerza'],
  ['intenso', 'con_fuerza'],
  ['intensa', 'con_fuerza'],
  ['que_grite', 'con_fuerza'],
  ['atrevido', 'con_fuerza'],
  ['atrevida', 'con_fuerza'],
  ['neutro', 'neutro'],
  ['neutra', 'neutro'],
  ['neutral', 'neutro'],
]);

// Acepta la forma del esquema ({valor, origen}) y también un texto suelto, que
// es lo que devuelven algunos modelos. Lo que no está en la lista no es un tono:
// se descarta en vez de inventarse.
export function normalizarTono(crudo) {
  if (crudo === null || crudo === undefined) return null;
  const objeto =
    typeof crudo === 'string' ? { valor: crudo } : crudo && typeof crudo === 'object' && !Array.isArray(crudo) ? crudo : null;
  if (!objeto) return null;
  const clave = sinAcentos(texto(objeto.valor) || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const valor = TONO_ALIAS.get(clave);
  if (!valor) return null;
  return { valor, origen: ORIGENES.includes(objeto.origen) ? objeto.origen : 'inferido' };
}

// "negocio.tipo" nombra el sector, no cuenta la vida del negocio. Un modelo
// devolvió "estudio de dos personas dedicado a la venta de páginas web; proyectos
// de 3 a 8 millones de pesos, activo desde 2019" y esa frase acabó literalmente
// en la consulta del buscador, que no encontró nada. La forma se comprueba aquí:
// seis palabras, sin cifras y sin ';' ni ':'.
export const MAX_PALABRAS_TIPO = 6;

// Devuelve los motivos por los que el tipo no sirve, o null si es válido.
export function motivosDeTipo(tipo) {
  const limpio = texto(tipo);
  if (!limpio) return null; // vacío no es un error de forma: puede faltar aún
  const motivos = [];
  const palabras = limpio.split(/\s+/).filter(Boolean);
  if (palabras.length > MAX_PALABRAS_TIPO) {
    motivos.push(`ocupa ${palabras.length} palabras y el máximo es ${MAX_PALABRAS_TIPO}`);
  }
  if (/\d/.test(limpio)) motivos.push('contiene cifras');
  if (limpio.includes(';') || limpio.includes(':')) motivos.push("contiene ';' o ':'");
  return motivos.length ? motivos : null;
}

const normalizarArea = (area, indice) => {
  if (typeof area === 'string') {
    const titulo = area.trim();
    return { id: idDe(titulo), titulo, origen: 'dicho', confianza: 'alta', indice };
  }
  if (!area || typeof area !== 'object') return null;
  const titulo = texto(area.titulo) || texto(area.nombre) || texto(area.id);
  if (!titulo) return null;
  const origen = ORIGENES.includes(area.origen) ? area.origen : 'dicho';
  const confianza = CONFIANZAS.includes(area.confianza) ? area.confianza : origen === 'dicho' ? 'alta' : 'media';
  return { id: idDe(texto(area.id) || titulo), titulo, origen, confianza, indice };
};

export const idDe = (titulo) =>
  sinAcentos(texto(titulo) || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// Construye el brief de trabajo a partir de lo que devolvió el modelo. Los
// valores nunca se inventan aquí: si falta, queda en null.
export function normalizarBrief(crudo) {
  const raiz = crudo && typeof crudo === 'object' && !Array.isArray(crudo) ? crudo : {};
  const negocioCrudo = raiz.negocio && typeof raiz.negocio === 'object' ? raiz.negocio : {};

  const areas = (Array.isArray(raiz.areas) ? raiz.areas : [])
    .map(normalizarArea)
    .filter(Boolean)
    .filter((area, i, lista) => lista.findIndex((otra) => otra.id === area.id) === i)
    .map((area, i) => ({ id: area.id, titulo: area.titulo, origen: area.origen, confianza: area.confianza, indice: i }));

  const procedencia = {};
  if (raiz.procedencia && typeof raiz.procedencia === 'object') {
    for (const [campo, valor] of Object.entries(raiz.procedencia)) {
      if (!valor || typeof valor !== 'object') continue;
      procedencia[campo] = {
        origen: ORIGENES.includes(valor.origen) ? valor.origen : 'inferido',
        confianza: CONFIANZAS.includes(valor.confianza) ? valor.confianza : 'media',
      };
    }
  }

  const direccion = raiz.direccion_diseno && typeof raiz.direccion_diseno === 'object' ? raiz.direccion_diseno : {};
  const contactoCrudo = raiz.contacto && typeof raiz.contacto === 'object' && !Array.isArray(raiz.contacto) ? raiz.contacto : {};

  return {
    negocio: {
      nombre: texto(negocioCrudo.nombre),
      tipo: texto(negocioCrudo.tipo),
      ciudad: texto(negocioCrudo.ciudad),
      pais: texto(negocioCrudo.pais),
      alcance: texto(negocioCrudo.alcance),
    },
    areas,
    vende_a: ['personas', 'empresas', 'ambas'].includes(raiz.vende_a) ? raiz.vende_a : null,
    arquetipo: texto(raiz.arquetipo),
    direccion_diseno: {
      frase: texto(direccion.frase),
      por_que: texto(direccion.por_que),
    },
    tono: normalizarTono(raiz.tono),
    contacto: {
      telefono: texto(contactoCrudo.telefono),
      whatsapp: texto(contactoCrudo.whatsapp),
    },
    faltantes: (Array.isArray(raiz.faltantes) ? raiz.faltantes : []).filter(esTexto).map((f) => f.trim()),
    procedencia,
  };
}

// ---------------------------------------------------------------------------
// Validación del turno
// ---------------------------------------------------------------------------

// `exigirEsenciales` en false se usa cuando el estudio ya decidió cerrar: aunque
// el cliente nunca dijera la ciudad, el encargo se cierra y lo que falta queda en
// "faltantes". Antes se rechazaba el cierre y la conversación volvía a preguntar,
// que es justo lo que se quiere evitar.
export function validarTurno(datos, { exigirEsenciales = true } = {}) {
  const errores = [];
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    return { ok: false, errores: ['La respuesta no es un objeto JSON.'] };
  }
  if (!esTexto(datos.respuesta)) errores.push('"respuesta" es obligatoria y debe ser texto.');

  const pregunta = datos.pregunta === null || datos.pregunta === undefined ? null : String(datos.pregunta).trim();
  if (pregunta !== null && !pregunta) errores.push('"pregunta" es null o una frase; no puede ser una cadena vacía.');

  if (typeof datos.listo !== 'boolean') errores.push('"listo" debe ser true o false.');
  if (pregunta && datos.listo === true) errores.push('Si hay "pregunta", "listo" no puede ser true.');

  const brief = normalizarBrief(datos.brief);
  if (!datos.brief || typeof datos.brief !== 'object' || Array.isArray(datos.brief)) {
    errores.push('Falta "brief" y debe ser un objeto.');
  }
  // El nombre del negocio no se exige en el turno: es lo primero que un cliente
  // no dice, y el encargo tiene que poder avanzar sin él. Si sigue faltando al
  // final, el contenido usa uno descriptivo y provisional y así se avisa.
  if (!Array.isArray(datos.brief?.areas) && datos.brief?.areas !== undefined) {
    errores.push('"brief.areas" debe ser una lista.');
  }

  // El tipo alimenta la búsqueda de referentes: si es una frase, la consulta no
  // encuentra nada. El reintento del turno lleva este motivo y lo corrige.
  const motivosTipo = motivosDeTipo(brief.negocio.tipo);
  if (motivosTipo) {
    errores.push(
      `"negocio.tipo" debe nombrar el sector en un sintagma corto («estudio de diseño web», «clínica dental») y ${motivosTipo.join(', ')}. ` +
        'El resto de los datos va en su campo; si no hay campo, va en "faltantes".'
    );
  }

  if (datos.listo === true) {
    if (!brief.areas.length) errores.push('No se puede cerrar el encargo sin áreas.');
    if (exigirEsenciales) {
      if (!brief.negocio.ciudad) errores.push('No se puede cerrar el encargo sin ciudad.');
      if (!brief.negocio.pais) errores.push('No se puede cerrar el encargo sin país.');
    }
  }

  return { ok: errores.length === 0, errores, brief, pregunta, listo: datos.listo === true };
}

// ---------------------------------------------------------------------------
// ¿La pregunta repite algo que el cliente ya dijo?
// ---------------------------------------------------------------------------

// Cada dato declarado como "dicho" tiene sus formas de ser preguntado. Si la
// pregunta entra por ahí, se rechaza: preguntar lo dicho es la señal más clara de
// que el turno no leyó nada.
export const TOPICOS = {
  'negocio.ciudad': /\b(ciudad|donde|dónde|ubicad[oa]s?|ubicaci[oó]n|localidad|plaza)\b/i,
  'negocio.pais': /\b(pa[ií]s|pais|jurisdicci[oó]n|en qu[eé] pa[ií]s)\b/i,
  'negocio.nombre': /\b(c[oó]mo se llama|nombre del negocio|raz[oó]n social|c[oó]mo te llamas)\b/i,
  'negocio.tipo': /\b(a qu[eé] te dedicas|a qu[eé] se dedica|qu[eé] tipo de negocio|de qu[eé] es el negocio)\b/i,
  areas: /\b(areas|áreas|servicios|especialidad|especialidades|ramas|en qu[eé] casos|qu[eé] casos)\b/i,
  vende_a: /\b(a qui[eé]n le vendes|a qui[eé]n atiendes|personas o empresas|clientes particulares|empresas o personas)\b/i,
};

const camposDichos = (brief) => {
  const dichos = new Set();
  for (const [campo, valor] of Object.entries(brief?.procedencia || {})) {
    if (valor?.origen === 'dicho') dichos.add(campo);
  }
  // Un área sin procedencia explícita pero con origen "dicho" también cuenta.
  if ((brief?.areas || []).some((area) => area.origen === 'dicho')) dichos.add('areas');
  for (const [campo, valor] of Object.entries(brief?.negocio || {})) {
    if (!valor) continue;
    const declarado = brief?.procedencia?.[`negocio.${campo}`];
    if (declarado?.origen === 'dicho') dichos.add(`negocio.${campo}`);
  }
  return dichos;
};

// Devuelve el dato repetido, o null.
export function datoRepetido(brief, pregunta) {
  if (!pregunta) return null;
  const p = String(pregunta);
  const dichos = camposDichos(brief);

  for (const campo of dichos) {
    const topico = TOPICOS[campo];
    if (topico && topico.test(p)) return campo;
  }

  // Además del tema: si la pregunta escupe el valor literal que el cliente dio,
  // está pidiéndolo otra vez.
  const valores = [];
  for (const [campo, valor] of Object.entries(brief?.negocio || {})) {
    if (dichos.has(`negocio.${campo}`) && valor) valores.push({ campo: `negocio.${campo}`, valor });
  }
  for (const area of brief?.areas || []) {
    if (dichos.has('areas') && area.titulo) valores.push({ campo: 'areas', valor: area.titulo });
  }
  const preguntaNormal = sinAcentos(p).toLowerCase();
  for (const { campo, valor } of valores) {
    const limpio = sinAcentos(valor).toLowerCase().trim();
    if (limpio.length >= 4 && preguntaNormal.includes(limpio)) return campo;
  }
  return null;
}

// Pregunta de respaldo cuando el modelo insiste en repetir: se arma con lo que
// de verdad falta, sin inventar contexto.
export function preguntaDeRespaldo(brief) {
  if (!brief?.negocio?.ciudad) return '¿En qué ciudad está el negocio?';
  if (!brief?.negocio?.pais) return '¿En qué país?';
  if (!brief?.areas?.length) return '¿Qué servicios o áreas atiende? Nómbralos como los nombras con un cliente.';
  if (!brief?.vende_a) return '¿Le vende sobre todo a personas, a empresas, o a las dos?';
  return null;
}

// Un encargo no es un cuestionario: dos respuestas del cliente y se cierra. Con
// el tope en tres, y con el cierre forzado exigiendo ciudad y país, el cierre
// llegaba en el cuarto turno y el cliente vivía un interrogatorio. Si al agotar
// las respuestas falta la ciudad o el país, no se insiste: se cierra y lo que
// falte queda en "faltantes".
export const MAX_PREGUNTAS = 2;

export function faltanEsenciales(brief) {
  const faltan = [];
  if (!brief?.negocio?.nombre) faltan.push('nombre');
  if (!brief?.areas?.length) faltan.push('áreas');
  if (!brief?.negocio?.ciudad) faltan.push('ciudad');
  if (!brief?.negocio?.pais) faltan.push('país');
  return faltan;
}

// ¿El nombre del negocio lo dijo el cliente o lo puso el estudio para poder
// imprimir algo? Se decide por la procedencia declarada, no por si el campo viene
// vacío: un nombre descriptivo tampoco es el nombre del negocio.
export function nombreEsProvisional(encargo) {
  const nombre = encargo?.negocio?.nombre;
  if (!nombre) return true;
  const procedencia = encargo?.procedencia?.['negocio.nombre'];
  return !procedencia || procedencia.origen !== 'dicho';
}

// Lo que falta para poder trabajar, en una sola frase y solo por eso. Ciudades y
// países son lo único que el cierre exige; el nombre y lo demás van en
// "faltantes". Devuelve null cuando no falta nada.
export function preguntaFaltante(brief) {
  const ciudad = brief?.negocio?.ciudad;
  const pais = brief?.negocio?.pais;
  if (!ciudad && !pais) return '¿En qué ciudad y país está el negocio?';
  if (!ciudad) return '¿En qué ciudad está el negocio?';
  if (!pais) return '¿En qué país?';
  return null;
}

// --- Las dos preguntas que sí se hacen --------------------------------------
//
// El dueño del producto fue tajante con la del WhatsApp: «para eso tiene el
// editor, para quitarlo, cambiarlo, hacer lo que sea». Así que no se pregunta, no
// se menciona y no se insinúa: el WhatsApp se rellena con un número de ejemplo,
// plausible para el país, marcado como tal en el informe y en la página de
// opciones, y el cliente lo cambia cuando quiera. Si lo dicta por su cuenta, se
// usa el suyo.
//
// Quedan dos preguntas, en este orden y ninguna más: qué vende el negocio y
// dónde está, y cómo quiere el tono. Las dos son de opciones cerradas, con una
// salida «decide tú» que el estudio resuelve por su cuenta. Cada dato se pregunta
// una sola vez: si el cliente contesta «no sé», se sigue adelante con lo que haya.

export const PREGUNTA_NEGOCIO = '¿Qué vende el negocio de verdad, y en qué ciudad está?';
export const PREGUNTA_NEGOCIO_CIUDAD = '¿En qué ciudad está el negocio?';
export const PREGUNTA_NEGOCIO_QUE = '¿Qué vende el negocio de verdad?';
export const PREGUNTA_TONO = '¿Cómo quieres que se sienta la página?';

// Tres caminos numerados, cada uno con a qué sabe ese tono, y una salida que
// decide el estudio. El cliente puede contestar con el número o con sus palabras.
export const OPCIONES_TONO = [
  '1. Limpio y sobrio — blanco y gris, tipografía grande: transmite orden.',
  '2. Cálido y cercano — tonos suaves, fotos de personas, trato de barrio.',
  '3. Con fuerza — colores saturados, titular grande, que grite en la calle.',
  '4. Decide tú — elijo el tono que le corresponde al negocio y lo dejo dicho.',
];

const DECIDE_TU =
  /^\s*(4|decide t[uú]|dec[ií]delo t[uú]|lo que sea|lo que veas|t[uú] decides?|me da igual|no s[eé])\s*[.!]?\s*$/i;

const mayuscula = (valor) => {
  const limpio = texto(valor) || '';
  return limpio ? limpio.charAt(0).toUpperCase() + limpio.slice(1) : limpio;
};

// Las opciones del negocio salen de lo que el cliente ya dijo: sus áreas tal
// cual, o —si aún no hay áreas— los dos caminos de siempre. Siempre hay «las
// dos» y siempre hay «decide tú», para que nadie tenga que redactar nada.
export function opcionesDeNegocio(encargo) {
  const areas = (Array.isArray(encargo?.areas) ? encargo.areas : [])
    .map((area) => texto(typeof area === 'string' ? area : area?.titulo))
    .filter(Boolean)
    .slice(0, 2);
  const base = areas.length ? areas : ['Lo que ya vendo hoy', 'Algo nuevo que quiero ofrecer'];
  const opciones = base.map((titulo, i) => `${i + 1}. ${mayuscula(titulo)}`);
  opciones.push(`${base.length + 1}. Las dos`);
  opciones.push(`${base.length + 2}. Decide tú — lo deduzco de lo que ya me contaste.`);
  return opciones;
}

// Qué pregunta el estudio por el negocio: solo lo que no consta. Si ya dijo qué
// vende y dónde, no hay pregunta de negocio.
export function preguntaDeNegocio(encargo) {
  const tipo = texto(encargo?.negocio?.tipo);
  const areas = Array.isArray(encargo?.areas) && encargo.areas.length ? true : false;
  const sabeQueVende = Boolean(tipo || areas);
  const sabeDonde = Boolean(texto(encargo?.negocio?.ciudad) || texto(encargo?.negocio?.pais));
  if (sabeQueVende && sabeDonde) return null;
  if (sabeQueVende) return PREGUNTA_NEGOCIO_CIUDAD;
  if (sabeDonde) return PREGUNTA_NEGOCIO_QUE;
  return PREGUNTA_NEGOCIO;
}

const TEMA_NEGOCIO =
  /\b(qu[eé] vende|qu[eé] ofrece|a qu[eé] se dedica|qu[eé] hace|d[oó]nde est[aá]|en qu[eé] ciudad|ciudad|pa[ií]s|ubicad[oa]s?|ubicaci[oó]n|negocio)\b/i;
const TEMA_TONO = /\btono\b|\bsobri[oa]s?\b|\bcon fuerza\b|\bque grite\b|\bse sienta\b|\bneutr[oa]\b/i;

// Qué dato pide una pregunta. Solo se reconocen las dos que el estudio escribe;
// lo que pregunte el modelo por su cuenta no gasta el presupuesto de estas dos.
export function temaDeLaPregunta(pregunta) {
  const limpia = sinAcentos(texto(pregunta) || '');
  if (!limpia) return null;
  if (TEMA_TONO.test(limpia)) return 'tono';
  if (TEMA_NEGOCIO.test(limpia)) return 'negocio';
  return null;
}

// Lo que ya se le preguntó al cliente, leído de los turnos del estudio. Es lo
// que evita el bucle: una pregunta hecha no se repite aunque el cliente no
// conteste el dato.
export function datosPreguntados(sesion) {
  const vistos = new Set();
  for (const mensaje of sesion?.mensajes || []) {
    if (mensaje?.rol !== 'estudio') continue;
    const tema = temaDeLaPregunta(mensaje.pregunta);
    if (tema) vistos.add(tema);
  }
  return [...vistos];
}

const tonoDicho = (encargo) => encargo?.tono?.origen === 'dicho' && Boolean(encargo?.tono?.valor);

// El siguiente dato que el estudio pregunta: el negocio y el tono, en ese orden.
// Devuelve null cuando no queda nada que preguntar. El WhatsApp no está en esta
// lista ni puede estarlo: lo pone el estudio de ejemplo y lo cambia el cliente.
export function preguntaPendiente(sesion) {
  const encargo = sesion?.encargo;
  const hechas = datosPreguntados(sesion);

  const deNegocio = preguntaDeNegocio(encargo);
  if (deNegocio && !hechas.includes('negocio')) {
    return { dato: 'negocio', pregunta: deNegocio, opciones: opcionesDeNegocio(encargo) };
  }

  // El tono que el modelo dedujo no es una respuesta del cliente: si no consta
  // dicho, se pregunta igual.
  if (!hechas.includes('tono') && !tonoDicho(encargo)) {
    return { dato: 'tono', pregunta: PREGUNTA_TONO, opciones: OPCIONES_TONO };
  }

  return null;
}

// --- El tono: de la respuesta del cliente al valor cerrado ------------------
//
// Sean cuales sean las tres opciones, el valor que la paleta entiende es uno de
// tres. Se resuelve aquí, con lo que el cliente escribió, y no se le deja al
// modelo adivinar un número.

const TONO_DE_LA_RESPUESTA = [
  { tono: 'sobrio', patron: /\b(1|limpio|sobri[oa]|seri[oa]|discret[oa]|orden)\b/i },
  { tono: 'neutro', patron: /\b(2|c[aá]lid[oa]|cercan[oa]|suave|barrio)\b/i },
  { tono: 'con_fuerza', patron: /\b(3|fuerza|fuerte|grite|atrevid[oa]|intens[oa]|saturad[oa])\b/i },
];

// El tono que le corresponde al negocio cuando el cliente dice «decide tú» o no
// contesta. Se mira el arquetipo y, si no basta, el sector: un despacho o una
// clínica piden orden; una floristería, un bar o una barbería piden cercanía con
// algo de fuerza.
const ARQUETIPO_SOBRIO =
  /\b(corporativ|elite|élite|despacho|banca|seguro|notar|consultor|medic|cl[ií]nic|dental|abogad|auditor|contab|arquitect|inmobiliar)/i;
const ARQUETIPO_FUERZA =
  /\b(barber|peluquer|gimnasio|tattoo|tatuaje|moda|restaurant|bar\b|caf[eé]|cervecer|florister|deportiv|moto|taller|panader|helader|food ?truck)/i;

export function tonoDeArquetipo(encargo) {
  const textoDeNegocio = [encargo?.arquetipo, encargo?.negocio?.tipo, encargo?.negocio?.nombre]
    .filter((valor) => typeof valor === 'string' && valor.trim())
    .join(' ');
  if (ARQUETIPO_FUERZA.test(textoDeNegocio)) return 'con_fuerza';
  if (ARQUETIPO_SOBRIO.test(textoDeNegocio)) return 'sobrio';
  return 'neutro';
}

// Devuelve el tono resuelto —valor cerrado y de dónde salió— o null si lo que
// escribió el cliente no habla de tono.
export function resolverTono(respuesta, encargo) {
  const limpio = texto(respuesta) || '';
  if (!limpio.trim()) return null;
  for (const { tono, patron } of TONO_DE_LA_RESPUESTA) {
    if (patron.test(limpio)) return { valor: tono, origen: 'dicho' };
  }
  if (DECIDE_TU.test(limpio)) return { valor: tonoDeArquetipo(encargo), origen: 'inferido', decidido_por_el_estudio: true };
  return null;
}

// -- La pregunta que el estudio escribe en el turno ---------------------------

// Qué hace el estudio en este turno, decidido aquí y no por el modelo:
//
//   libre      el modelo lleva la conversación como siempre.
//   preguntar  falta el negocio (qué vende y dónde) o el tono: la pregunta la
//              escribe el estudio, con sus opciones cerradas, y el modelo no
//              vuelve a abrir el cuestionario.
//   cerrar     ya se hicieron las dos preguntas: se cierra con lo que haya. Lo
//              que falte se dice en "faltantes" y se marca como ejemplo.
//
// Así el cliente nunca recibe una tercera pregunta, y nunca se queda en bucle:
// cada dato se pregunta una vez.
export function planificarTurno(sesion, { maxPreguntas = MAX_PREGUNTAS } = {}) {
  const respuestas = (sesion?.mensajes || []).filter((m) => m.rol === 'cliente').length;
  if (!respuestas) return { accion: 'libre' };

  const hechas = datosPreguntados(sesion);
  if (hechas.length >= maxPreguntas) return { accion: 'cerrar' };

  const pendiente = preguntaPendiente(sesion);
  if (pendiente) return { accion: 'preguntar', pregunta: pendiente.pregunta, opciones: pendiente.opciones, dato: pendiente.dato };

  // No queda dato que preguntar: el modelo cierra cuando el brief esté entero,
  // y si se alarga, el estudio cierra por su cuenta.
  if (respuestas >= maxPreguntas) return { accion: 'cerrar' };
  return { accion: 'libre' };
}

// La pregunta que este turno escribe el estudio, ya con el brief actualizado: si
// el cliente acaba de decir qué vende y dónde, no se le vuelve a pedir.
export function preguntaDelTurno(sesion) {
  return preguntaPendiente(sesion);
}

// La pregunta "¿ya toca cerrar?" se responde con el mismo plan que usa el
// servidor: una sola regla, no dos.
export function debeCerrar(sesion, { maxPreguntas = MAX_PREGUNTAS } = {}) {
  return planificarTurno(sesion, { maxPreguntas }).accion === 'cerrar';
}

// ---------------------------------------------------------------------------
// El turno completo
// ---------------------------------------------------------------------------

export function cargarSkill(carpetaCalificador) {
  const ruta = path.join(carpetaCalificador, 'skills', 'encargo-web', 'SKILL.md');
  try {
    return fs.readFileSync(ruta, 'utf8');
  } catch {
    return null;
  }
}

export function sistemaDe(skill) {
  const cabecera = skill
    ? `Vas a trabajar con esta skill. Es el razonamiento del estudio y manda sobre cualquier otra costumbre:\n\n${skill}`
    : 'Trabajas como diseñador de encargos: razonas antes de preguntar y no inventas datos.';
  return `${cabecera}\n\n---\n\n## Contrato de la herramienta\n\n${ESQUEMA}\n\n${REGLAS}\n${REGLAS_DATOS}\n\nEn esta herramienta el brief se entrega como JSON, no como página; el resto de la skill se aplica igual.`;
}

const mensajesDe = (sesion) =>
  sesion.mensajes.map((m) => ({ role: m.rol === 'cliente' ? 'user' : 'assistant', content: m.texto }));

const ESTADO_ACTUAL = (sesion) => {
  const brief = sesion.encargo || {};
  return `Estado del brief hasta ahora (JSON):\n${JSON.stringify(brief, null, 2)}\n\nMensajes del cliente hasta ahora: ${sesion.mensajes.filter(
    (m) => m.rol === 'cliente'
  ).length}. Datos que el cliente ya dijo y NO se vuelven a preguntar: ${
    [...camposDichos({ ...brief, procedencia: brief.procedencia || {} })].join(', ') || 'ninguno'
  }.`;
};

// Una llamada al modelo por intento. El reintento lleva el motivo tal cual, sin
// adornos: es el único feedback que necesita.
export async function avanzar(
  { sesion, mensaje, sistema, llamar, maxIntentos = 2, forzarCierre = false }
) {
  sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: new Date().toISOString() });

  const mensajes = mensajesDe(sesion);
  mensajes.push({ role: 'user', content: ESTADO_ACTUAL(sesion) });
  if (forzarCierre) {
    mensajes.push({
      role: 'user',
      content:
        'El cliente ya respondió lo convenido. No preguntes nada más: cierra el encargo con "listo": true y "pregunta": null. Lo que falte —aunque sea la ciudad o el país— va en "faltantes" y se dice en "respuesta"; no se pregunta.',
    });
  }

  let ultimoError = null;
  for (let intento = 1; intento <= maxIntentos; intento += 1) {
    const { texto: crudo } = await llamar({ sistema, mensajes });

    const datos = primerJson(crudo);
    if (!datos) {
      ultimoError = 'La respuesta no traía un objeto JSON.';
    } else {
      const revision = validarTurno(datos, { exigirEsenciales: !forzarCierre });
      if (!revision.ok) {
        ultimoError = revision.errores.join(' ');
      } else {
        // Con el cierre forzado, una pregunta de más no puede volver a abrir el
        // cuestionario: se cierra con lo que haya. Si falta la ciudad, el encargo
        // se cierra igual y se dice en "faltantes": volver a preguntar sería una
        // tercera pregunta al cliente.
        if (forzarCierre) {
          const faltan = faltanEsenciales(revision.brief).filter((dato) => dato !== 'nombre');
          return {
            intentos: intento,
            respuesta: texto(datos.respuesta),
            pregunta: null,
            listo: true,
            // Lo que faltó se queda en el brief: el encargo se cierra igual y la
            // página se escribe sin ese dato, pero queda dicho.
            brief: { ...revision.brief, faltantes: [...new Set([...(revision.brief.faltantes || []), ...faltan])] },
            cerrado_a_la_fuerza: Boolean(revision.pregunta) || !revision.listo || faltan.length > 0,
            crudo,
          };
        }
        const repetido = revision.pregunta ? datoRepetido(revision.brief, revision.pregunta) : null;
        if (!repetido) {
          return {
            intentos: intento,
            respuesta: texto(datos.respuesta),
            pregunta: revision.pregunta,
            listo: revision.listo,
            brief: revision.brief,
            crudo,
          };
        }
        ultimoError = `La pregunta repite un dato que el cliente ya dio (${repetido}). Prohibido volver a preguntarlo.`;
      }
    }

    if (intento < maxIntentos) {
      mensajes.push({ role: 'assistant', content: crudo });
      mensajes.push({
        role: 'user',
        content: `Ese turno no sirve: ${ultimoError}\nDevuelve solo el JSON corregido, con el mismo esquema.`,
      });
    }
  }

  throw new ErrorDeTurno(ultimoError || 'El modelo no devolvió un turno utilizable.');
}

export class ErrorDeTurno extends Error {
  constructor(mensaje, { crudo = null } = {}) {
    super(mensaje);
    this.name = 'ErrorDeTurno';
    this.crudo = crudo;
  }
}

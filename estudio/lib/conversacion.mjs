// El turno de conversación.
//
// El sistema le pasa al modelo la skill `encargo-web` tal cual —es el razonamiento
// que ya está escrito y probado— más las reglas del contrato y el estado actual.
// El modelo devuelve SIEMPRE el mismo objeto JSON; aquí se comprueba, y si no
// cumple se reintenta una vez con el motivo. No se inventa el turno que falta.

import fs from 'node:fs';
import path from 'node:path';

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

// ---------------------------------------------------------------------------
// Normalización del brief de encargo
// ---------------------------------------------------------------------------

const ORIGENES = ['dicho', 'inferido'];
const CONFIANZAS = ['alta', 'media', 'baja'];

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

// Qué hace el estudio en este turno, decidido aquí y no por el modelo:
//
//   libre      el modelo lleva la conversación como siempre.
//   preguntar  queda una respuesta por recibir y falta ciudad o país: la última
//              pregunta la escribe el estudio, solo por ese dato, y el modelo no
//              vuelve a abrir el cuestionario.
//   cerrar     ya se recibieron las respuestas convenidas: se cierra con lo que
//              haya. Lo que falte se dice en "faltantes", no se pregunta más.
//
// Así el cliente nunca recibe una tercera pregunta.
export function planificarTurno(sesion, { maxPreguntas = MAX_PREGUNTAS } = {}) {
  const respuestas = (sesion?.mensajes || []).filter((m) => m.rol === 'cliente').length;
  if (respuestas >= maxPreguntas) return { accion: 'cerrar' };
  if (respuestas === maxPreguntas - 1) {
    const pregunta = preguntaFaltante(sesion?.encargo);
    if (pregunta) return { accion: 'preguntar', pregunta };
  }
  return { accion: 'libre' };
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
  return `${cabecera}\n\n---\n\n## Contrato de la herramienta\n\n${ESQUEMA}\n\n${REGLAS}\n\nEn esta herramienta el brief se entrega como JSON, no como página; el resto de la skill se aplica igual.`;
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

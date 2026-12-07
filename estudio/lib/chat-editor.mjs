// El chat que edita la página: el cliente escribe lo que quiere cambiar y el
// estudio lo aplica.
//
// Lo que pidió el dueño del producto: «que el cliente pueda escribir “cambia el
// titular a X”, “pon otra foto en la portada”, “quita el segundo testimonio”, y
// que se aplique».
//
// Tres reglas que sostienen esto, y que son el motivo de que el esquema sea
// cerrado en vez de texto libre:
//
//   1. El modelo NO escribe la página. Devuelve una operación de una lista
//      cerrada —cambiar un campo de texto permitido, asignar a una sección una
//      foto que ya está en la obra, quitar un testimonio— y nada más. Ni HTML,
//      ni CSS, ni rutas, ni nombres de archivo que no existan.
//   2. Una instrucción, una llamada al modelo, y se aplica entera o no se aplica.
//      Si la operación no se puede validar, no se toca nada y se dice.
//   3. Lo que se aplica se guarda por el mismo camino que la edición a mano:
//      `ediciones.json`, con el brief original intacto y el estado anterior
//      guardado para poder deshacer.

import {
  aplicarEdiciones,
  camposDeFormulario,
  editarDesdeFormulario,
  ErrorDeEdicion,
  fotosDeObra,
  normalizarEdiciones,
  SECCIONES_FOTO,
  ETIQUETA_SECCION,
  valorEn,
} from './editor.mjs';

export const OPERACIONES = ['campo', 'foto', 'quitar_testimonio', 'ninguna'];

export class ErrorDeInstruccion extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeInstruccion';
  }
}

const MENSAJE_DISENO =
  'El editor cambia el contenido, no el diseño: la estructura y la paleta las elige el estudio al componer la página. Puedo cambiar textos, poner una foto que ya tenga la obra y quitar un testimonio.';

// Lo que no se intenta siquiera: pedir diseño o escribir HTML no es una
// instrucción de contenido. Se responde sin gastar la llamada al modelo.
// Solo las palabras que no son contenido: «estructura», «paleta», «colores».
// «Estilo» o «fuente» se quedan fuera a propósito: también son texto de un
// titular, y bloquear una frase legítima es peor que gastar una llamada.
const PIDE_DISENO = /\b(html|css|javascript|estructura|paleta|paletas|colores|color|tipograf[ií]a|plantilla|dise[ñn]o)\b/i;
const TRAE_HTML = /<\/?[a-z][^>]*>|&lt;|&gt;/i;

export const SISTEMA = `Trabajas para una persona que quiere cambiar el contenido de su propia página web escribiendo lo que quiere.

Devuelves SOLO un objeto JSON, sin texto alrededor, con una de estas cuatro formas exactas:

{"operacion":"campo","ruta":"<una ruta de la lista>","valor":"<el texto nuevo>"}
{"operacion":"foto","seccion":"<una sección de la lista>","archivo":"<un archivo de la lista>"}
{"operacion":"quitar_testimonio","indice":<número de la lista>}
{"operacion":"ninguna","motivo":"<por qué no se puede>"}

Reglas:
- Una sola operación por instrucción. Si la instrucción pide varias cosas, devuelve "ninguna".
- En "valor" va texto plano, exactamente lo que el cliente pidió. Nunca HTML, ni CSS, ni etiquetas.
- No inventes rutas, secciones ni archivos: usa solo los de la lista. Si no hay una operación que encaje, devuelve "ninguna" y dilo en "motivo".
- El diseño no se cambia desde aquí: si piden otra estructura, otra paleta, colores o HTML, devuelve "ninguna" diciendo que el editor solo cambia el contenido.`;

// El catálogo de lo que se puede tocar, con el valor que hay ahora: es lo que
// hace que «cambia el titular a X» se resuelva a `propuesta.titular`.
export function catalogo(brief, ediciones = null) {
  const conEdiciones = aplicarEdiciones(brief, ediciones);
  const campos = camposDeFormulario(conEdiciones).map((campo) => {
    const valor = valorEn(conEdiciones, campo.ruta);
    return { ruta: campo.ruta, etiqueta: campo.etiqueta, valor: valor === null || valor === undefined ? '' : String(valor) };
  });
  const testimonios = (Array.isArray(conEdiciones?.testimonios) ? conEdiciones.testimonios : []).map((t, indice) => ({
    indice,
    texto: String(t?.texto || ''),
    autor: String(t?.autor || ''),
  }));
  const archivos = fotosDeObra(brief, ediciones).map((foto) => foto.archivo);
  return { campos, testimonios, archivos, secciones: [...SECCIONES_FOTO] };
}

function promptDe(instruccion, cat) {
  return `Instrucción del cliente: ${JSON.stringify(String(instruccion))}

Campos de texto que puede cambiar (ruta · etiqueta · valor actual):
${cat.campos.map((c) => `- ${c.ruta} · ${c.etiqueta} · ${JSON.stringify(c.valor)}`).join('\n')}

Secciones con foto: ${cat.secciones.join(', ')}
Fotos que ya están en la obra: ${cat.archivos.length ? cat.archivos.join(', ') : '(ninguna)'}

Testimonios, en orden:
${cat.testimonios.length ? cat.testimonios.map((t) => `- ${t.indice}: «${t.texto}» — ${t.autor}`).join('\n') : '(ninguno)'}`;
}

// Del texto del modelo al objeto. Si no hay un JSON limpio, no hay operación.
export function leerOperacion(texto) {
  const crudo = String(texto ?? '');
  const desde = crudo.indexOf('{');
  const hasta = crudo.lastIndexOf('}');
  if (desde === -1 || hasta <= desde) return null;
  try {
    const datos = JSON.parse(crudo.slice(desde, hasta + 1));
    return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : null;
  } catch {
    return null;
  }
}

const clavesExactas = (datos, esperadas) => {
  const claves = Object.keys(datos).sort();
  return claves.length === esperadas.length && claves.every((clave, i) => clave === [...esperadas].sort()[i]);
};

const textoLimpio = (valor) => typeof valor === 'string' && valor.trim() && !TRAE_HTML.test(valor);

// La operación se valida contra la obra real antes de aplicarla: una ruta que no
// está en la lista cerrada, un archivo que no existe o un índice fuera de rango
// no tocan nada.
export function validarOperacion(datos, cat) {
  if (!datos || typeof datos !== 'object') return { ok: false, mensaje: 'No entendí la instrucción. ¿Puedes decirlo de otra forma?' };

  if (datos.operacion === 'ninguna') {
    return { ok: false, mensaje: datos.motivo ? String(datos.motivo) : 'No entendí la instrucción.' };
  }

  if (datos.operacion === 'campo') {
    if (!clavesExactas(datos, ['operacion', 'ruta', 'valor'])) {
      return { ok: false, mensaje: 'No entendí la instrucción: la respuesta traía datos de más. No se cambió nada.' };
    }
    const campo = cat.campos.find((c) => c.ruta === datos.ruta);
    if (!campo) {
      return { ok: false, mensaje: 'Ese texto no se puede editar desde aquí. No se cambió nada.' };
    }
    if (!textoLimpio(datos.valor)) {
      return {
        ok: false,
        mensaje: 'El editor escribe texto plano: no acepta HTML ni etiquetas. Dime el texto nuevo y lo pongo tal cual.',
      };
    }
    return { ok: true, operacion: { tipo: 'campo', ruta: campo.ruta, valor: datos.valor.trim() }, campo };
  }

  if (datos.operacion === 'foto') {
    if (!clavesExactas(datos, ['operacion', 'seccion', 'archivo'])) {
      return { ok: false, mensaje: 'No entendí la instrucción: la respuesta traía datos de más. No se cambió nada.' };
    }
    if (!cat.secciones.includes(datos.seccion)) {
      return { ok: false, mensaje: 'Esa sección no tiene foto. No se cambió nada.' };
    }
    if (!cat.archivos.includes(datos.archivo)) {
      return { ok: false, mensaje: 'Esa foto no está en la obra: primero hay que subirla. No se cambió nada.' };
    }
    return { ok: true, operacion: { tipo: 'foto', seccion: datos.seccion, archivo: datos.archivo } };
  }

  if (datos.operacion === 'quitar_testimonio') {
    if (!clavesExactas(datos, ['operacion', 'indice'])) {
      return { ok: false, mensaje: 'No entendí la instrucción: la respuesta traía datos de más. No se cambió nada.' };
    }
    const indice = Number(datos.indice);
    if (!Number.isInteger(indice) || indice < 0 || indice >= cat.testimonios.length) {
      return { ok: false, mensaje: 'No encuentro ese testimonio. No se cambió nada.' };
    }
    return { ok: true, operacion: { tipo: 'quitar_testimonio', indice } };
  }

  // Cualquier otra cosa es diseño o algo que este editor no hace.
  return { ok: false, mensaje: MENSAJE_DISENO };
}

const entrecomillado = (texto, maximo = 60) => {
  const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return limpio.length > maximo ? `${limpio.slice(0, maximo - 1)}…` : limpio;
};

// Aplica la operación por el camino de siempre. `guardarFoto` no se usa aquí:
// este editor no sube archivos, solo pone los que ya están en la obra.
function aplicarOperacion({ operacion, brief, ediciones, campo = null }) {
  const campos = {};
  if (operacion.tipo === 'campo') campos[operacion.ruta] = operacion.valor;
  else if (operacion.tipo === 'foto') campos[`foto.${operacion.seccion}`] = operacion.archivo;
  else if (operacion.tipo === 'quitar_testimonio') campos[`testimonios.${operacion.indice}.texto`] = '';

  const resultado = editarDesdeFormulario({ brief, ediciones, campos });
  return { ...resultado, etiqueta: campo?.etiqueta || null };
}

function fraseDeLaOperacion({ operacion, campo, quitado = null }) {
  if (operacion.tipo === 'campo') {
    return `Listo: «${entrecomillado(campo?.etiqueta || operacion.ruta)}» ahora dice «${entrecomillado(operacion.valor)}».`;
  }
  if (operacion.tipo === 'foto') {
    return `Listo: ${ETIQUETA_SECCION[operacion.seccion] || operacion.seccion} lleva ahora la foto ${operacion.archivo}.`;
  }
  return `Listo: quité el testimonio de ${entrecomillado(quitado?.autor || `el número ${operacion.indice + 1}`)}.`;
}

// La instrucción completa: mirar, preguntar al modelo una vez, validar y
// aplicar. Devuelve siempre un mensaje para el cliente.
export async function editarConInstruccion({ instruccion, brief, ediciones = null, llamar, fotos = null }) {
  const texto = String(instruccion ?? '').trim();
  if (!texto) throw new ErrorDeInstruccion('Escribe qué quieres cambiar.');

  const actual = normalizarEdiciones(ediciones);
  const cat = catalogo(brief, actual);
  if (fotos) cat.archivos = fotos.map((foto) => (typeof foto === 'string' ? foto : foto?.archivo)).filter(Boolean);

  // Lo que no es contenido no llega al modelo.
  if (TRAE_HTML.test(texto)) {
    return { aplicado: false, mensaje: 'El editor escribe texto plano: no acepta HTML ni etiquetas. Dime el texto y lo pongo tal cual.', ediciones: actual };
  }
  if (PIDE_DISENO.test(texto)) return { aplicado: false, mensaje: MENSAJE_DISENO, ediciones: actual };

  if (typeof llamar !== 'function') throw new ErrorDeInstruccion('No hay con qué interpretar la instrucción.');

  let respuesta;
  try {
    respuesta = await llamar({ sistema: SISTEMA, mensajes: [{ role: 'user', content: promptDe(texto, cat) }] });
  } catch (error) {
    throw new ErrorDeInstruccion(error?.message || 'No se pudo entender la instrucción ahora mismo.');
  }

  const datos = leerOperacion(respuesta?.texto ?? respuesta);
  const juicio = validarOperacion(datos, cat);
  if (!juicio.ok) return { aplicado: false, mensaje: juicio.mensaje, ediciones: actual };

  // Quién era el testimonio que se quita, antes de que el índice se mueva.
  const quitado = juicio.operacion.tipo === 'quitar_testimonio' ? cat.testimonios[juicio.operacion.indice] : null;

  const { ediciones: nuevas, brief: nuevoBrief } = aplicarOperacion({
    operacion: juicio.operacion,
    campo: juicio.campo || null,
    brief,
    ediciones: actual,
  });

  // El estado anterior se guarda con la edición: es lo que permite deshacerla.
  nuevas.anterior = { campos: { ...actual.campos }, fotos: { ...actual.fotos }, subidas: [...actual.subidas] };

  const mensaje = fraseDeLaOperacion({ operacion: juicio.operacion, campo: juicio.campo, quitado });

  return { aplicado: true, mensaje, ediciones: nuevas, brief: nuevoBrief, operacion: juicio.operacion };
}

// Deshacer la última edición del chat: se vuelve al estado que había antes.
export function deshacerUltima(ediciones) {
  const actual = normalizarEdiciones(ediciones);
  const antes = actual.anterior;
  if (!antes || typeof antes !== 'object') {
    return { deshecho: false, mensaje: 'No hay ningún cambio del chat que deshacer.', ediciones: actual };
  }
  return {
    deshecho: true,
    mensaje: 'Deshecho: la página vuelve a como estaba antes del último cambio.',
    ediciones: normalizarEdiciones({
      actualizado_en: actual.actualizado_en,
      campos: antes.campos,
      fotos: antes.fotos,
      subidas: antes.subidas,
      anterior: null,
    }),
  };
}

export { ErrorDeEdicion };

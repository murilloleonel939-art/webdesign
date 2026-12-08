// Las dos preguntas: el negocio y el tono, las dos con opciones cerradas.
//
// El cliente escribió «quiero una landing page para una floristería» y lo primero
// que recibió fue «¿A qué WhatsApp quieres que te escriban?». El dueño del
// producto lo zanjó: el WhatsApp se rellena de ejemplo y se cambia en el editor
// («para eso tiene el editor»), y no se pregunta, no se menciona, no se insinúa.
//
// Quedan dos preguntas, en este orden: qué vende el negocio y dónde está, y cómo
// quiere el tono. Nada más.

import assert from 'node:assert/strict';
import test from 'node:test';

import * as conversacion from '../lib/conversacion.mjs';
import { completarContacto, datosDeEjemplo } from '../lib/contacto.mjs';
import {
  MAX_PREGUNTAS,
  OPCIONES_TONO,
  PREGUNTA_NEGOCIO,
  PREGUNTA_TONO,
  avanzar,
  opcionesDeNegocio,
  planificarTurno,
  preguntaDelTurno,
  resolverTono,
  tonoDeArquetipo,
} from '../lib/conversacion.mjs';

const CLIENTE = 'quiero una landing page para una floristería';

const conAreas = {
  negocio: { nombre: 'Floristería La Orquídea', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
  areas: [
    { id: 'ramos', titulo: 'ramos por encargo' },
    { id: 'eventos', titulo: 'flores para eventos' },
  ],
  vende_a: 'personas',
};

const sinWhatsApp = (plan) => {
  const texto = [plan?.pregunta, ...(plan?.opciones || [])].filter(Boolean).join(' ');
  assert.doesNotMatch(texto, /whats|wsp|celular|tel[eé]fono|n[uú]mero/i, `la pregunta habla de contacto: ${texto}`);
};

// --- El WhatsApp no se pregunta ---------------------------------------------

test('la pregunta del WhatsApp no existe en el módulo', () => {
  assert.equal(conversacion.PREGUNTA_WHATSAPP, undefined);
  assert.equal(conversacion.tieneTelefonoDelCliente, undefined);
});

test('con «quiero una landing page para una floristería» no se pregunta el WhatsApp', () => {
  const sesion = { mensajes: [{ rol: 'cliente', texto: CLIENTE }], encargo: null };
  const plan = planificarTurno(sesion);
  assert.equal(plan.accion, 'preguntar');
  sinWhatsApp(plan);
  // Lo primero es el negocio: qué vende y dónde está.
  assert.equal(plan.pregunta, PREGUNTA_NEGOCIO);
  assert.match(plan.pregunta, /qu[eé] vende/i);
  assert.match(plan.pregunta, /ciudad/i);
});

test('el WhatsApp inventado se marca como ejemplo y no se le pregunta nada al cliente', () => {
  const contacto = completarContacto({ whatsapp: '573001234567' }, { mensajes: [CLIENTE] });
  assert.equal(contacto.origen.whatsapp, 'inventado');
  assert.equal(contacto.origen.telefono, 'inventado');

  const { campos, frase } = datosDeEjemplo({ contacto, testimonios: [] });
  assert.ok(campos.includes('teléfono'), JSON.stringify(campos));
  assert.match(frase, /ejemplo/i);

  // Y si el cliente lo dicta por su cuenta, manda el suyo.
  const dictado = completarContacto({ whatsapp: '573001234567' }, { mensajes: ['mi celular es 300 214 5566'] });
  assert.equal(dictado.origen.whatsapp, 'dicho');
  assert.equal(dictado.whatsapp, '573002145566');
});

// --- Opciones cerradas -------------------------------------------------------

test('el negocio se pregunta con opciones cerradas sacadas de lo que el cliente dijo', () => {
  const opciones = opcionesDeNegocio(conAreas);
  assert.ok(opciones.length >= 3, JSON.stringify(opciones));
  assert.ok(opciones.some((o) => /ramos por encargo/i.test(o)), JSON.stringify(opciones));
  assert.ok(opciones.some((o) => /flores para eventos/i.test(o)), JSON.stringify(opciones));
  assert.ok(opciones.some((o) => /las dos/i.test(o)), JSON.stringify(opciones));
  assert.ok(opciones.some((o) => /decide t[uú]/i.test(o)), JSON.stringify(opciones));
  // Numeradas: el cliente puede contestar con un número.
  assert.ok(opciones.every((o) => /^\d+\./.test(o)), JSON.stringify(opciones));

  // Sin áreas todavía, también hay dos caminos y la salida.
  const sinNada = opcionesDeNegocio(null);
  assert.ok(sinNada.length >= 3, JSON.stringify(sinNada));
  assert.ok(sinNada.some((o) => /decide t[uú]/i.test(o)), JSON.stringify(sinNada));
});

test('el tono se pregunta con tres caminos numerados y una salida «decide tú»', () => {
  const sesion = { mensajes: [{ rol: 'cliente', texto: CLIENTE }], encargo: conAreas };
  const plan = planificarTurno(sesion);
  assert.equal(plan.accion, 'preguntar');
  sinWhatsApp(plan);
  assert.equal(plan.pregunta, PREGUNTA_TONO);
  assert.equal(plan.opciones, OPCIONES_TONO);

  const numeradas = OPCIONES_TONO.filter((o) => /^\d+\./.test(o));
  assert.equal(numeradas.length, 4, JSON.stringify(OPCIONES_TONO));
  assert.match(OPCIONES_TONO[0], /^1\. Limpio y sobrio/);
  assert.match(OPCIONES_TONO[1], /^2\. Cálido y cercano/);
  assert.match(OPCIONES_TONO[2], /^3\. Con fuerza/);
  assert.match(OPCIONES_TONO[3], /decide t[uú]/i);
  // Cada camino dice a qué sabe: sin eso, elegir un número es una adivinanza.
  assert.match(OPCIONES_TONO[0], /—\s/);
  assert.match(OPCIONES_TONO[1], /—\s/);
  assert.match(OPCIONES_TONO[2], /—\s/);
});

test('si ya dijo qué vende y dónde, la única pregunta es el tono', () => {
  const sesion = { mensajes: [{ rol: 'cliente', texto: CLIENTE }], encargo: conAreas };
  assert.equal(preguntaDelTurno(sesion).pregunta, PREGUNTA_TONO);
});

test('si sabe qué vende pero no dónde, se pregunta solo la ciudad', () => {
  const sesion = {
    mensajes: [{ rol: 'cliente', texto: CLIENTE }],
    encargo: { negocio: { tipo: 'floristería' }, areas: [{ id: 'ramos', titulo: 'ramos' }] },
  };
  const pendiente = preguntaDelTurno(sesion);
  assert.match(pendiente.pregunta, /ciudad/i);
  assert.doesNotMatch(pendiente.pregunta, /qu[eé] vende/i);
});

test('con el tono dicho no queda nada del tono; con todo, el modelo sigue libre', () => {
  const conTono = { mensajes: [{ rol: 'cliente', texto: CLIENTE }], encargo: { ...conAreas, tono: { valor: 'sobrio', origen: 'dicho' } } };
  assert.deepEqual(planificarTurno(conTono), { accion: 'libre' });
});

// --- El presupuesto de dos preguntas ----------------------------------------

test('nunca más de dos preguntas, y se cierra con lo que haya', () => {
  const sesion = {
    mensajes: [
      { rol: 'cliente', texto: CLIENTE },
      { rol: 'estudio', texto: '', pregunta: PREGUNTA_NEGOCIO },
      { rol: 'cliente', texto: 'flores, en Bogotá' },
      { rol: 'estudio', texto: '', pregunta: PREGUNTA_TONO },
      { rol: 'cliente', texto: '2' },
      { rol: 'estudio', texto: '', pregunta: '¿Otra cosa?' },
    ],
    encargo: { negocio: {} },
  };
  assert.equal(MAX_PREGUNTAS, 2);
  assert.deepEqual(planificarTurno(sesion), { accion: 'cerrar' });
});

test('un primer mensaje recibe dos preguntas y en la tercera se cierra', async () => {
  const llamar = async () => ({
    texto: JSON.stringify({
      respuesta: 'Entendido.',
      pregunta: '¿Cuál es tu público?',
      listo: false,
      brief: { negocio: { nombre: 'Floristería', tipo: 'floristería' }, areas: [{ titulo: 'ramos' }] },
    }),
  });

  const sesion = { id: 'x', mensajes: [], encargo: null };
  const preguntas = [];
  const cierres = [];

  // Se replica el turno del servidor: planificar, avanzar y anotar lo que ve el
  // cliente.
  for (const mensaje of [CLIENTE, 'en Bogotá', '2']) {
    const plan = planificarTurno({ ...sesion, mensajes: [...sesion.mensajes, { rol: 'cliente', texto: mensaje }] });
    let turno = await avanzar({ sesion, mensaje, sistema: 'sys', llamar, forzarCierre: plan.accion === 'cerrar' });
    if (plan.accion === 'preguntar') {
      const falta = preguntaDelTurno({ ...sesion, encargo: turno.brief });
      if (falta) turno = { ...turno, pregunta: falta.pregunta, opciones: falta.opciones, listo: false };
    }
    sesion.encargo = turno.brief;
    sesion.mensajes.push({ rol: 'estudio', texto: turno.respuesta || '', pregunta: turno.pregunta, opciones: turno.opciones });
    if (turno.pregunta) preguntas.push({ texto: turno.pregunta, opciones: turno.opciones });
    if (turno.listo) {
      cierres.push(mensaje);
      break;
    }
  }

  assert.equal(preguntas.length, 2, JSON.stringify(preguntas));
  sinWhatsApp({ pregunta: preguntas[0].texto, opciones: preguntas[0].opciones });
  for (const pregunta of preguntas) sinWhatsApp(pregunta);
  // La primera es el negocio; la segunda, el tono con sus opciones.
  assert.match(preguntas[0].texto, /ciudad|vende/i);
  assert.equal(preguntas[1].texto, PREGUNTA_TONO);
  assert.deepEqual(preguntas[1].opciones, OPCIONES_TONO);
  assert.deepEqual(cierres, ['2']);
});

// --- El tono que se resuelve sin modelo --------------------------------------

test('resolverTono traduce la respuesta del cliente al valor cerrado', () => {
  assert.deepEqual(resolverTono('1', conAreas), { valor: 'sobrio', origen: 'dicho' });
  assert.deepEqual(resolverTono('la 2, cálida', conAreas), { valor: 'neutro', origen: 'dicho' });
  assert.deepEqual(resolverTono('3', conAreas), { valor: 'con_fuerza', origen: 'dicho' });
  assert.equal(resolverTono('no sé qué quiero', conAreas), null);
  assert.equal(resolverTono('', conAreas), null);
});

test('«decide tú» aplica el tono del arquetipo y lo deja dicho', () => {
  const floristeria = resolverTono('decide tú', conAreas);
  assert.equal(floristeria.origen, 'inferido');
  assert.equal(floristeria.decidido_por_el_estudio, true);
  assert.equal(floristeria.valor, tonoDeArquetipo(conAreas));

  // Un despacho pide orden; un bar, fuerza.
  assert.equal(tonoDeArquetipo({ negocio: { tipo: 'despacho de abogados' }, arquetipo: 'boutique especializada' }), 'sobrio');
  assert.equal(tonoDeArquetipo({ negocio: { tipo: 'barbería' } }), 'con_fuerza');
  assert.equal(tonoDeArquetipo({ negocio: { tipo: 'panadería de barrio' } }), 'con_fuerza');
  assert.equal(tonoDeArquetipo({ negocio: { tipo: 'consultoría de procesos' } }), 'sobrio');
  assert.equal(tonoDeArquetipo({}), 'neutro');
});

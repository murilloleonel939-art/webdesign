// El tono inferido no es una respuesta del cliente.
//
// En la corrida real `taller-el-progreso-6` el cliente escribió un mensaje sin
// tono. El modelo dedujo "con_fuerza" del primer mensaje y, como el campo venía
// lleno, la comprobación de «si falta el tono, pregunta» no saltó: las tres
// propuestas salieron rojas con un tono que el cliente nunca pidió. El WhatsApp
// ya no se pregunta —se rellena de ejemplo y se cambia en el editor—, pero el
// tono inferido sigue sin ser una respuesta del cliente.
//
// La regla que fijan estos tests: se pregunta el tono siempre que no conste
// dicho por el cliente, aunque el modelo lo haya inferido. Un inferido no cuenta
// como respuesta; si el cliente contesta «no sé», se sigue con el inferido,
// marcado como tal, y no se vuelve a preguntar.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_PREGUNTAS,
  PREGUNTA_NEGOCIO,
  PREGUNTA_TONO,
  planificarTurno,
  preguntaDelTurno,
} from '../lib/conversacion.mjs';

const ENCARGO = {
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
  areas: [{ id: 'carro', titulo: 'carros' }],
  vende_a: 'personas',
  contacto: { telefono: '300 214 5566', whatsapp: '573002145566' },
};

const NEGOCIO_SIN_DATOS =
  'tengo un taller mecánico en Medellín, quiero una página para que la gente me escriba por WhatsApp y pida cita';

// El brief tal como lo deja el modelo tras el primer mensaje: el número venía
// en el segundo mensaje y el tono lo dedujo él, no lo dijo el cliente.
const encargoConTonoInferido = (valor = 'con_fuerza') => ({
  ...ENCARGO,
  tono: { valor, origen: 'inferido' },
});

const sesion = (mensajes, encargo) => ({ mensajes, encargo });

test('un tono inferido no calla la pregunta: se pregunta igual', () => {
  const s = sesion(
    [
      { rol: 'cliente', texto: NEGOCIO_SIN_DATOS },
      { rol: 'estudio', texto: 'Entendido, un taller en Medellín.', pregunta: PREGUNTA_NEGOCIO },
      { rol: 'cliente', texto: 'un taller de carros y motos, en Medellín' },
    ],
    encargoConTonoInferido()
  );

  assert.equal(planificarTurno(s).accion, 'preguntar');
  assert.equal(planificarTurno(s).pregunta, PREGUNTA_TONO);
  assert.equal(preguntaDelTurno(s).pregunta, PREGUNTA_TONO);
});

test('con el tono dicho por el cliente no se pregunta', () => {
  for (const valor of ['sobrio', 'con_fuerza', 'neutro']) {
    const s = sesion([], { ...ENCARGO, tono: { valor, origen: 'dicho' } });
    assert.notEqual(planificarTurno(s).pregunta, PREGUNTA_TONO, `no debería preguntar con tono ${valor} dicho`);
  }
});

test('«no sé» arranca con el tono inferido y no lo vuelve a preguntar', () => {
  const s = sesion(
    [
      { rol: 'cliente', texto: NEGOCIO_SIN_DATOS },
      { rol: 'estudio', texto: 'Entendido, un taller en Medellín.', pregunta: PREGUNTA_NEGOCIO },
      { rol: 'cliente', texto: 'un taller, en Medellín' },
      { rol: 'estudio', texto: '¿Cómo se siente la página?', pregunta: PREGUNTA_TONO },
      { rol: 'cliente', texto: 'no sé, lo que sea' },
    ],
    encargoConTonoInferido()
  );

  const plan = planificarTurno(s);
  assert.deepEqual(plan, { accion: 'cerrar' }, 'con las dos preguntas hechas se cierra, no se repite el tono');
  // Y el tono que se aplica sigue siendo el inferido, declarado como inferido.
  assert.deepEqual(s.encargo.tono, { valor: 'con_fuerza', origen: 'inferido' });
});

test('el presupuesto de dos preguntas se respeta: el tono no se pregunta dos veces', () => {
  const s = sesion(
    [
      { rol: 'cliente', texto: NEGOCIO_SIN_DATOS },
      { rol: 'estudio', texto: 'Entendido.', pregunta: PREGUNTA_NEGOCIO },
      { rol: 'cliente', texto: 'un taller, en Medellín' },
      { rol: 'estudio', texto: '¿Y el tono?', pregunta: PREGUNTA_TONO },
      { rol: 'cliente', texto: 'como quieras' },
    ],
    encargoConTonoInferido()
  );

  const plan = planificarTurno(s);
  assert.notEqual(plan.pregunta, PREGUNTA_TONO);
  assert.equal(plan.accion, 'cerrar');
  assert.ok(MAX_PREGUNTAS === 2, 'el presupuesto sigue siendo de dos preguntas');
});

test('el orden se mantiene: primero el negocio y después el tono', () => {
  const sinNegocio = sesion([{ rol: 'cliente', texto: NEGOCIO_SIN_DATOS }], { negocio: {}, tono: { valor: 'con_fuerza', origen: 'inferido' }, contacto: {} });
  const primero = planificarTurno(sinNegocio);
  assert.equal(primero.accion, 'preguntar');
  assert.match(primero.pregunta, /qu[eé] vende|ciudad/i);

  // Con el negocio dicho y el tono todavía inferido, el siguiente es el tono.
  const conNegocio = sesion(
    [
      { rol: 'cliente', texto: NEGOCIO_SIN_DATOS },
      { rol: 'estudio', texto: 'Entendido.', pregunta: PREGUNTA_NEGOCIO },
      { rol: 'cliente', texto: 'un taller, en Medellín' },
    ],
    encargoConTonoInferido()
  );
  assert.equal(planificarTurno(conNegocio).pregunta, PREGUNTA_TONO);
  // Y el WhatsApp no aparece en ninguna de las dos.
  assert.doesNotMatch(String(primero.pregunta), /whats/i);
  assert.doesNotMatch(String(planificarTurno(conNegocio).pregunta), /whats/i);
});

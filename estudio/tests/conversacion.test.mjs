import assert from 'node:assert/strict';
import test from 'node:test';

import {
  avanzar,
  debeCerrar,
  nombreEsProvisional,
  faltanEsenciales,
  MAX_PREGUNTAS,
  PREGUNTA_NEGOCIO,
  PREGUNTA_TONO,
  datoRepetido,
  ErrorDeTurno,
  idDe,
  normalizarBrief,
  planificarTurno,
  preguntaDeRespaldo,
  preguntaDelTurno,
  preguntaFaltante,
  validarTurno,
} from '../lib/conversacion.mjs';

const turnoValido = (extra = {}) => ({
  respuesta: 'Entendido: un buffet de abogados. Te propongo una familia y comercial.',
  pregunta: '¿Qué áreas atiende el buffet?',
  listo: false,
  brief: {
    negocio: { nombre: 'Buffet Legal', tipo: 'buffet de abogados' },
    areas: [],
    vende_a: null,
    procedencia: { 'negocio.tipo': { origen: 'dicho', confianza: 'alta' } },
  },
  ...extra,
});

test('idDe produce slugs sin acentos', () => {
  assert.equal(idDe('Derecho Comercial'), 'derecho-comercial');
  assert.equal(idDe('Divorcio y familia'), 'divorcio-y-familia');
  assert.equal(idDe('  '), '');
});

test('normalizarBrief no inventa: lo que falta queda en null', () => {
  const brief = normalizarBrief({ negocio: { nombre: 'X' } });
  assert.equal(brief.negocio.ciudad, null);
  assert.equal(brief.negocio.pais, null);
  assert.equal(brief.vende_a, null);
  assert.deepEqual(brief.areas, []);
});

test('las áreas se normalizan con id y se deduplican', () => {
  const brief = normalizarBrief({
    negocio: { nombre: 'X' },
    areas: [{ titulo: 'Divorcios' }, { titulo: 'Divorcios' }, 'Derecho Comercial'],
  });
  assert.deepEqual(
    brief.areas.map((a) => a.id),
    ['divorcios', 'derecho-comercial']
  );
  assert.equal(brief.areas[1].origen, 'dicho');
});

test('vende_a inválido no se cuela', () => {
  const brief = normalizarBrief({ negocio: { nombre: 'X' }, vende_a: 'todos' });
  assert.equal(brief.vende_a, null);
});

test('un turno válido pasa la revisión', () => {
  const r = validarTurno(turnoValido());
  assert.equal(r.ok, true);
  assert.equal(r.listo, false);
  assert.equal(r.pregunta, '¿Qué áreas atiende el buffet?');
});

test('pregunta y listo a la vez se rechaza', () => {
  const r = validarTurno(turnoValido({ listo: true }));
  assert.equal(r.ok, false);
  assert.match(r.errores.join(' '), /listo/);
});

test('no se puede cerrar sin áreas, ciudad y país', () => {
  const r = validarTurno({
    respuesta: 'Listo.',
    pregunta: null,
    listo: true,
    brief: { negocio: { nombre: 'X', ciudad: 'Bogotá' }, areas: [] },
  });
  assert.equal(r.ok, false);
  assert.ok(r.errores.some((e) => /áreas/.test(e)));
  assert.ok(r.errores.some((e) => /país/.test(e)));
});

test('sin brief no hay turno', () => {
  const r = validarTurno({ respuesta: 'Hola', pregunta: '¿Y?', listo: false });
  assert.equal(r.ok, false);
  assert.match(r.errores.join(' '), /brief/);
});

test('un brief sin nombre todavía es un turno válido: el nombre puede no estar dicho', () => {
  const r = validarTurno({
    respuesta: 'Entendido, un buffet de abogados.',
    pregunta: '¿De qué son la mayoría de tus casos?',
    listo: false,
    brief: { negocio: { tipo: 'buffet de abogados' }, areas: [] },
  });
  assert.equal(r.ok, true);
  assert.equal(r.brief.negocio.nombre, null);
});

test('se puede cerrar el encargo sin nombre: lo resuelve el contenido', () => {
  const r = validarTurno({
    respuesta: 'Con esto arranco.',
    pregunta: null,
    listo: true,
    brief: { negocio: { ciudad: 'Bogotá', pais: 'Colombia' }, areas: ['Divorcios'] },
  });
  assert.equal(r.ok, true);
});

test('respuesta vacía se rechaza', () => {
  const r = validarTurno({ respuesta: '   ', pregunta: null, listo: false, brief: { negocio: { nombre: 'X' } } });
  assert.equal(r.ok, false);
});

test('la pregunta que repite la ciudad ya dicha se detecta', () => {
  const brief = normalizarBrief({
    negocio: { nombre: 'X', ciudad: 'Bogotá' },
    procedencia: { 'negocio.ciudad': { origen: 'dicho' } },
  });
  assert.equal(datoRepetido(brief, '¿En qué ciudad está el despacho?'), 'negocio.ciudad');
});

test('preguntar por la ciudad inferida sí está permitido', () => {
  const brief = normalizarBrief({
    negocio: { nombre: 'X', ciudad: 'Bogotá' },
    procedencia: { 'negocio.ciudad': { origen: 'inferido', confianza: 'media' } },
  });
  assert.equal(datoRepetido(brief, '¿En qué ciudad está el despacho?'), null);
});

test('la pregunta que repite las áreas dichas se detecta', () => {
  const brief = normalizarBrief({
    negocio: { nombre: 'X' },
    areas: [{ titulo: 'Divorcios' }, { titulo: 'Derecho comercial' }],
  });
  assert.equal(datoRepetido(brief, '¿Qué servicios ofrece?'), 'areas');
});

test('una pregunta nueva no repite nada', () => {
  const brief = normalizarBrief({
    negocio: { nombre: 'X', tipo: 'buffet de abogados' },
    procedencia: { 'negocio.tipo': { origen: 'dicho' } },
  });
  assert.equal(datoRepetido(brief, '¿De tus últimos casos, cuántos fueron de familias?'), null);
});

test('el valor literal en la pregunta cuenta como repetido', () => {
  const brief = normalizarBrief({
    negocio: { nombre: 'Berrocal & Sierra', ciudad: 'Bogotá' },
    procedencia: { 'negocio.ciudad': { origen: 'dicho' } },
  });
  assert.equal(datoRepetido(brief, '¿Trabajas solo en Bogotá?'), 'negocio.ciudad');
});

test('la pregunta de respaldo sale de lo que falta', () => {
  assert.match(preguntaDeRespaldo({ negocio: {} }), /ciudad/);
  assert.match(preguntaDeRespaldo({ negocio: { ciudad: 'Cali' } }), /país/);
  assert.match(preguntaDeRespaldo({ negocio: { ciudad: 'Cali', pais: 'Colombia' } }), /servicios/);
  assert.match(
    preguntaDeRespaldo({ negocio: { ciudad: 'Cali', pais: 'Colombia' }, areas: [{ titulo: 'x' }] }),
    /personas/
  );
  assert.equal(
    preguntaDeRespaldo({ negocio: { ciudad: 'Cali', pais: 'Colombia' }, areas: [{ titulo: 'x' }], vende_a: 'ambas' }),
    null
  );
});

// --- el turno con modelo falso --------------------------------------------

const sesionBase = () => ({
  id: 'x',
  estado: 'conversando',
  mensajes: [{ rol: 'cliente', texto: 'tengo un buffet de abogados', en: '' }],
  encargo: null,
});

test('un turno válido a la primera no reintenta', async () => {
  let llamadas = 0;
  const llamar = async () => {
    llamadas += 1;
    return { texto: JSON.stringify(turnoValido()) };
  };
  const r = await avanzar({ sesion: sesionBase(), mensaje: 'tengo un buffet', sistema: 'sys', llamar });
  assert.equal(llamadas, 1);
  assert.equal(r.intentos, 1);
  assert.equal(r.pregunta, '¿Qué áreas atiende el buffet?');
  assert.equal(r.listo, false);
});

test('una pregunta que repite lo dicho se reintenta y luego pasa', async () => {
  const repetido = JSON.stringify({
    respuesta: 'Cuéntame más.',
    pregunta: '¿En qué ciudad está el buffet?',
    listo: false,
    brief: {
      negocio: { nombre: 'Buffet Legal', ciudad: 'Bogotá' },
      areas: [],
      procedencia: {
        'negocio.ciudad': { origen: 'dicho', confianza: 'alta' },
        'negocio.nombre': { origen: 'dicho', confianza: 'alta' },
      },
    },
  });
  const bueno = JSON.stringify({
    respuesta: 'Anotado, Bogotá.',
    pregunta: '¿Qué áreas atiende?',
    listo: false,
    brief: {
      negocio: { nombre: 'Buffet Legal', ciudad: 'Bogotá' },
      areas: [],
      procedencia: { 'negocio.ciudad': { origen: 'dicho', confianza: 'alta' } },
    },
  });

  const respuestas = [repetido, bueno];
  const llamar = async () => ({ texto: respuestas.shift() });
  const r = await avanzar({ sesion: sesionBase(), mensaje: 'estoy en Bogotá', sistema: 'sys', llamar });
  assert.equal(r.intentos, 2);
  assert.equal(r.pregunta, '¿Qué áreas atiende?');
});

test('si insiste en repetir, el turno falla y no se inventa pregunta', async () => {
  const repetido = JSON.stringify({
    respuesta: 'X',
    pregunta: '¿En qué ciudad estás?',
    listo: false,
    brief: {
      negocio: { nombre: 'B', ciudad: 'Bogotá' },
      areas: [],
      procedencia: { 'negocio.ciudad': { origen: 'dicho' } },
    },
  });
  const llamar = async () => ({ texto: repetido });
  await assert.rejects(
    () => avanzar({ sesion: sesionBase(), mensaje: 'x', sistema: 'sys', llamar }),
    ErrorDeTurno
  );
});

test('JSON dentro de un bloque de código se rescata', async () => {
  const llamar = async () => ({ texto: '```json\n' + JSON.stringify(turnoValido()) + '\n```' });
  const r = await avanzar({ sesion: sesionBase(), mensaje: 'x', sistema: 'sys', llamar });
  assert.equal(r.intentos, 1);
});

test('texto sin JSON falla con mensaje claro, no con traza', async () => {
  const llamar = async () => ({ texto: 'Claro, te preparo el encargo.' });
  let capturado = null;
  await assert.rejects(async () => {
    try {
      await avanzar({ sesion: sesionBase(), mensaje: 'x', sistema: 'sys', llamar });
    } catch (error) {
      capturado = error;
      throw error;
    }
  });
  assert.equal(capturado.name, 'ErrorDeTurno');
  assert.match(capturado.message, /JSON/);
});

test('el error del turno no expone el crudo del modelo', () => {
  const error = new ErrorDeTurno('La respuesta no traía un objeto JSON.');
  assert.equal(error.crudo, null);
});

// --- cierre forzado --------------------------------------------------------

const briefCompleto = {
  negocio: { nombre: 'Buffet Legal', ciudad: 'Bogotá', pais: 'Colombia' },
  areas: [{ titulo: 'Divorcios' }, { titulo: 'Derecho comercial' }],
  procedencia: {
    'negocio.ciudad': { origen: 'dicho' },
    'negocio.pais': { origen: 'dicho' },
    areas: { origen: 'dicho' },
  },
};

test('faltanEsenciales dice qué falta, sin contar el nombre', () => {
  assert.deepEqual(faltanEsenciales({}).filter((d) => d !== 'nombre'), ['áreas', 'ciudad', 'país']);
  assert.deepEqual(faltanEsenciales(briefCompleto), []);
  assert.deepEqual(faltanEsenciales({ ...briefCompleto, negocio: { ciudad: 'x', pais: 'y' } }), ['nombre']);
});

// Las dos preguntas se hacen una vez cada una (negocio y tono). Agotadas, se
// cierra aunque falte la ciudad: lo que falte queda en "faltantes" y se marca
// como ejemplo. El WhatsApp no se pregunta nunca: se rellena de ejemplo.
const conLasDosPreguntasHechas = (encargo) => ({
  mensajes: [
    { rol: 'cliente', texto: 'necesito una página' },
    { rol: 'estudio', texto: '', pregunta: PREGUNTA_NEGOCIO },
    { rol: 'cliente', texto: 'flores, en Bello' },
    { rol: 'estudio', texto: '', pregunta: PREGUNTA_TONO },
    { rol: 'cliente', texto: 'lo que sea' },
  ],
  encargo,
});

test('agotadas las dos preguntas se cierra aunque falte la ciudad', () => {
  assert.equal(debeCerrar(conLasDosPreguntasHechas({ negocio: {} })), true);
  const antes = { mensajes: [{ rol: 'cliente', texto: 'x' }], encargo: { negocio: {} } };
  assert.equal(debeCerrar(antes), false);
});

test('con áreas, ciudad y país y las dos preguntas hechas, se cierra', () => {
  assert.equal(debeCerrar(conLasDosPreguntasHechas(briefCompleto)), true);
});

test('con menos respuestas todavía se deja preguntar', () => {
  const sesion = { mensajes: [{ rol: 'cliente', texto: 'x' }], encargo: briefCompleto };
  assert.equal(debeCerrar(sesion), false);
});

test('el cierre forzado convierte una pregunta de más en cierre', async () => {
  const conPregunta = JSON.stringify({
    respuesta: 'Con esto me alcanza.',
    pregunta: '¿Prefieres azul o verde?',
    listo: false,
    brief: briefCompleto,
  });
  const r = await avanzar({
    sesion: { id: 'x', mensajes: [{ rol: 'cliente', texto: 'x' }], encargo: null },
    mensaje: 'listo',
    sistema: 'sys',
    llamar: async () => ({ texto: conPregunta }),
    forzarCierre: true,
  });
  assert.equal(r.listo, true);
  assert.equal(r.pregunta, null);
  assert.equal(r.cerrado_a_la_fuerza, true);
  assert.equal(r.intentos, 1);
});

test('sin cierre forzado la misma respuesta sigue preguntando', async () => {
  const conPregunta = JSON.stringify({
    respuesta: 'Una más.',
    pregunta: '¿Prefieres azul o verde?',
    listo: false,
    brief: briefCompleto,
  });
  const r = await avanzar({
    sesion: { id: 'x', mensajes: [{ rol: 'cliente', texto: 'x' }], encargo: null },
    mensaje: 'listo',
    sistema: 'sys',
    llamar: async () => ({ texto: conPregunta }),
  });
  assert.equal(r.listo, false);
  assert.equal(r.pregunta, '¿Prefieres azul o verde?');
});

// --- preguntar lo mínimo ---------------------------------------------------

test('el tope son dos respuestas del cliente', () => {
  assert.equal(MAX_PREGUNTAS, 2);
});

test('preguntaFaltante pregunta solo por lo que falta, en una frase', () => {
  assert.equal(preguntaFaltante({ negocio: {} }), '¿En qué ciudad y país está el negocio?');
  assert.equal(preguntaFaltante({ negocio: { pais: 'Colombia' } }), '¿En qué ciudad está el negocio?');
  assert.equal(preguntaFaltante({ negocio: { ciudad: 'Bogotá' } }), '¿En qué país?');
  assert.equal(preguntaFaltante({ negocio: { ciudad: 'Bogotá', pais: 'Colombia' } }), null);
});

test('planificarTurno decide cerrar, preguntar o dejar hablar', () => {
  const sinLugar = { mensajes: [], encargo: { negocio: {}, areas: [{ titulo: 'Divorcios' }] } };
  assert.deepEqual(planificarTurno(sinLugar), { accion: 'libre' });

  // Primer mensaje sin negocio cerrado: lo que el estudio pregunta es qué vende
  // y dónde está, aunque el modelo quiera hablar de otra cosa.
  const sinLugarDicho = {
    mensajes: [{ rol: 'cliente', texto: 'a' }],
    encargo: { negocio: { ciudad: 'Medellín', pais: 'Colombia' }, areas: [{ titulo: 'Mantenimiento' }] },
  };
  // Con áreas, ciudad y país ya dichos, lo que falta es el tono.
  const planSinLugar = planificarTurno(sinLugarDicho);
  assert.equal(planSinLugar.accion, 'preguntar');
  assert.equal(planSinLugar.pregunta, PREGUNTA_TONO);

  // Con el negocio dicho, la siguiente es el tono, con opciones cerradas.
  const conNegocio = {
    mensajes: [
      { rol: 'estudio', texto: '', pregunta: PREGUNTA_NEGOCIO },
      { rol: 'cliente', texto: 'un taller, en Medellín' },
    ],
    encargo: {
      negocio: { nombre: 'Taller', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
      areas: [{ titulo: 'Mantenimiento' }],
    },
  };
  const planConNegocio = planificarTurno(conNegocio);
  assert.equal(planConNegocio.accion, 'preguntar');
  assert.equal(planConNegocio.pregunta, PREGUNTA_TONO);
  assert.ok(Array.isArray(planConNegocio.opciones) && planConNegocio.opciones.length >= 3);

  // Con negocio y tono no queda nada que preguntar: el modelo sigue libre.
  const completo = {
    mensajes: [{ rol: 'cliente', texto: 'mi celular es 300 214 5566' }],
    encargo: { ...briefCompleto, tono: { valor: 'sobrio', origen: 'dicho' } },
  };
  assert.deepEqual(planificarTurno(completo), { accion: 'libre' });

  // Hechas las dos preguntas, se cierra con lo que haya.
  assert.deepEqual(planificarTurno(conLasDosPreguntasHechas({ negocio: {} })), { accion: 'cerrar' });
});

// El bug real: el estudio cerraba sin preguntar nada. Ahora, un mensaje sin
// negocio ni tono produce exactamente dos preguntas —el negocio y el tono— y el
// encargo se cierra en el tercer mensaje del cliente.
test('un primer mensaje sin negocio ni tono no llega a una tercera pregunta', async () => {
  // Modelo de prueba: siempre pregunta algo y nunca completa lo que falta.
  const llamar = async () => ({
    texto: JSON.stringify({
      respuesta: 'Entendido.',
      pregunta: '¿Cuál es tu público?',
      listo: false,
      brief: { negocio: { nombre: 'Negocio sin lugar', tipo: 'clínica dental' }, areas: [{ titulo: 'Ortodoncia' }] },
    }),
  });

  const sesion = { id: 'x', mensajes: [], encargo: null };
  const preguntas = [];
  const cierres = [];

  // Se replica el turno del servidor: planificar, avanzar, y anotar lo que ve el
  // cliente.
  for (const mensaje of ['necesito una página', 'atendemos ortodoncia', 'para familias']) {
    const plan = planificarTurno({ ...sesion, mensajes: [...sesion.mensajes, { rol: 'cliente', texto: mensaje }] });
    let turno = await avanzar({ sesion, mensaje, sistema: 'sys', llamar, forzarCierre: plan.accion === 'cerrar' });
    if (plan.accion === 'preguntar') {
      const falta = preguntaDelTurno({ ...sesion, encargo: turno.brief });
      if (falta) turno = { ...turno, pregunta: falta.pregunta, opciones: falta.opciones, listo: false };
    }
    sesion.encargo = turno.brief;
    sesion.mensajes.push({
      rol: 'estudio',
      texto: turno.respuesta || '',
      pregunta: turno.pregunta,
      opciones: turno.opciones,
    });
    if (turno.pregunta) preguntas.push(turno.pregunta);
    if (turno.listo) {
      cierres.push(mensaje);
      break;
    }
  }

  assert.ok(preguntas.length <= MAX_PREGUNTAS, `demasiadas preguntas: ${JSON.stringify(preguntas)}`);
  assert.equal(preguntas.length, 2, JSON.stringify(preguntas));
  // Las dos las escribe el estudio: primero el negocio, después el tono. El
  // WhatsApp no se pregunta: se rellena de ejemplo y se cambia en el editor.
  assert.match(preguntas[0], /qu[eé] vende|ciudad/i);
  assert.equal(preguntas[1], PREGUNTA_TONO);
  assert.ok(
    preguntas.every((p) => !/whats|wsp|celular|tel[eé]fono/i.test(p)),
    `alguna pregunta habla del contacto: ${JSON.stringify(preguntas)}`
  );
  // Y cierra en la tercera respuesta, sin volver a preguntar.
  assert.deepEqual(cierres, ['para familias']);
  assert.ok(sesion.encargo.faltantes.includes('ciudad'));
});

test('el nombre es provisional si el cliente no lo dijo', () => {
  assert.equal(nombreEsProvisional({ negocio: {} }), true);
  assert.equal(
    nombreEsProvisional({
      negocio: { nombre: 'Despacho de abogados en Bogotá' },
      procedencia: { 'negocio.nombre': { origen: 'inferido', confianza: 'baja' } },
    }),
    true
  );
  assert.equal(
    nombreEsProvisional({
      negocio: { nombre: 'Berrocal & Sierra' },
      procedencia: { 'negocio.nombre': { origen: 'dicho', confianza: 'alta' } },
    }),
    false
  );
  assert.equal(nombreEsProvisional({ negocio: { nombre: 'X' } }), true, 'sin procedencia declarada no se da por dicho');
});

// --- forma de negocio.tipo --------------------------------------------------
// El campo nombra el sector, no cuenta la vida del negocio. Un modelo devolvió
// "estudio de dos personas dedicado a la venta de páginas web; proyectos de 3 a 8
// millones de pesos, activo desde 2019" y esa frase se usó como consulta de
// búsqueda: no encontró nada. Se rechaza en el turno, así que el reintento lo
// corrige.
const TIPO_REAL_QUE_FALLO =
  'estudio de dos personas dedicado a la venta de páginas web; proyectos de 3 a 8 millones de pesos, activo desde 2019';

test('un tipo que nombra el sector es un turno válido', () => {
  for (const tipo of ['estudio de diseño web', 'clínica dental', 'despacho de abogados']) {
    const r = validarTurno({ ...turnoValido(), brief: { negocio: { tipo }, areas: [] } });
    assert.equal(r.ok, true, `rechazó un tipo válido: ${tipo}`);
    assert.equal(r.brief.negocio.tipo, tipo);
  }
});

test('la frase que se coló como tipo es un error de turno', () => {
  const r = validarTurno({ ...turnoValido(), brief: { negocio: { tipo: TIPO_REAL_QUE_FALLO }, areas: [] } });
  assert.equal(r.ok, false);
  const motivo = r.errores.join(' ');
  assert.match(motivo, /negocio\.tipo/);
  assert.match(motivo, /palabras/);
  assert.match(motivo, /cifras/);
});

test('el tipo se rechaza por cifras, por ";" o ":" y por pasar de 6 palabras', () => {
  const rechazado = (tipo) =>
    validarTurno({ ...turnoValido(), brief: { negocio: { tipo }, areas: [] } }).ok;
  assert.equal(rechazado('clínica dental 24 horas'), false, 'cifras');
  assert.equal(rechazado('estudio de diseño; también marketing'), false, 'punto y coma');
  assert.equal(rechazado('estudio: diseño web'), false, 'dos puntos');
  assert.equal(rechazado('estudio de diseño web y marketing digital para pymes'), false, 'más de 6 palabras');
  assert.equal(rechazado('estudio de diseño web y marketing digital ahora'), false, '7 palabras');
  assert.equal(rechazado('estudio de diseño web y marketing'), true, '6 palabras justas');
});

test('el reintento recibe el motivo del tipo rechazado', () => {
  const r = validarTurno({ ...turnoValido(), brief: { negocio: { tipo: TIPO_REAL_QUE_FALLO }, areas: [] } });
  // planificarTurno arma el mensaje de reintento con revision.errores.join(' ').
  assert.ok(r.errores.some((e) => /negocio\.tipo/.test(e) && /cifras/.test(e)));
});

test('una frase como "tipo" se reintenta y el reintento lleva el motivo', async () => {
  const malo = JSON.stringify({
    respuesta: 'Entendido, un estudio de dos personas.',
    pregunta: '¿Qué proyectos has hecho?',
    listo: false,
    brief: { negocio: { tipo: TIPO_REAL_QUE_FALLO }, areas: [] },
  });
  const bueno = JSON.stringify({
    respuesta: 'Entendido, un estudio de diseño web.',
    pregunta: '¿Qué servicios ofrece el estudio?',
    listo: false,
    brief: { negocio: { tipo: 'estudio de diseño web' }, areas: [] },
  });

  const respuestas = [malo, bueno];
  const vistos = [];
  const llamar = async ({ mensajes }) => {
    vistos.push(mensajes[mensajes.length - 1].content);
    return { texto: respuestas.shift() };
  };

  const r = await avanzar({ sesion: sesionBase(), mensaje: 'somos un estudio', sistema: 'sys', llamar });
  assert.equal(r.intentos, 2);
  assert.equal(r.brief.negocio.tipo, 'estudio de diseño web');
  assert.match(vistos[1], /negocio\.tipo/);
  assert.match(vistos[1], /palabras/);
  assert.match(vistos[1], /cifras/);
});

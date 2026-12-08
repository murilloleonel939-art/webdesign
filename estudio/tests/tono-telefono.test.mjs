// El turno pregunta dos cosas y solo dos.
//
// En la corrida real `taller-el-progreso-5` el cliente dijo que quería que la
// gente le escribiera por WhatsApp, el estudio cerró sin preguntar nada y la
// página salió con un teléfono inventado y una paleta roja y magenta. Estos
// tests fijan lo contrario: sin número se pregunta el número, sin tono se
// pregunta el tono —con opciones cerradas, no con una pregunta abierta—, cada
// dato se pregunta una vez, y un «no sé» no deja el encargo colgado.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  avanzar,
  MAX_PREGUNTAS,
  normalizarBrief,
  normalizarTono,
  planificarTurno,
  OPCIONES_TONO,
  PREGUNTA_NEGOCIO,
  PREGUNTA_TONO,
  preguntaDelTurno,
  TONOS,
} from '../lib/conversacion.mjs';
import { contraste, paletasDe, RATIO_AA, RATIO_BANDA, SATURACION_SOBRIA, saturacionDe, sonDistintas } from '../lib/paletas.mjs';
import { datosDeEjemplo } from '../lib/contacto.mjs';
import { paginaOpciones } from '../lib/propuestas.mjs';

// El kit de la corrida real: papel casi blanco, secundario azul, texto gris
// medio y el verde de WhatsApp como acento.
const KIT_REAL = {
  colores: { fondo: '#f8fafc', fondo_secundario: '#1d4ed8', acento: '#25d366', texto: '#737373' },
  tipografia: { titular: 'Inter, sans-serif', texto: 'Inter, sans-serif' },
  forma: { radio_mas_usado: '9999px' },
};

// Un kit mucho más chillón, que es lo que el tono sobrio tiene que domesticar.
const KIT_CHILLON = {
  colores: { fondo: '#fff6f6', fondo_secundario: '#d81b3c', acento: '#ff007a', texto: '#5a0d1e' },
  tipografia: { titular: 'Archivo, sans-serif', texto: 'Archivo, sans-serif' },
  forma: { radio_mas_usado: '0px' },
};

const ENCARGO = {
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
  areas: [
    { id: 'carro', titulo: 'carros' },
    { id: 'moto', titulo: 'motos' },
  ],
  vende_a: 'personas',
};

const NEGOCIO_DICHO =
  'tengo un taller mecánico en Medellín, quiero una página para que la gente me escriba por WhatsApp y pida cita';
const CON_NUMERO = 'mi celular es 300 214 5566, escríbanme por ahí';

const conNumero = (extra = {}) => ({
  mensajes: [{ rol: 'cliente', texto: CON_NUMERO }],
  encargo: { ...ENCARGO, contacto: { telefono: '300 214 5566', whatsapp: '573002145566' }, ...extra },
});

const conTono = (valor, extra = {}) => conNumero({ tono: { valor, origen: 'dicho' }, ...extra });

// --- A: las dos preguntas ---------------------------------------------------
//
// El WhatsApp no se pregunta nunca: se rellena con un número de ejemplo, marcado
// como tal, y el cliente lo cambia en el editor. Quedan el negocio y el tono.

test('sin teléfono en el brief, el turno no pregunta por el número', () => {
  const sesion = { mensajes: [{ rol: 'cliente', texto: NEGOCIO_DICHO }], encargo: { ...ENCARGO } };
  const plan = planificarTurno(sesion);
  assert.equal(plan.accion, 'preguntar');
  const texto = [plan.pregunta, ...(plan.opciones || [])].join(' ');
  assert.doesNotMatch(texto, /whats|wsp|celular|tel[eé]fono|n[uú]mero/i, texto);
});

test('con el negocio dicho, el turno pregunta el tono', () => {
  const plan = planificarTurno(conNumero());
  assert.equal(plan.accion, 'preguntar');
  assert.equal(plan.pregunta, PREGUNTA_TONO);
  assert.doesNotMatch(plan.pregunta, /whats/i);
});

test('sin tono, pregunta el tono con opciones cerradas y opuestas', () => {
  const plan = planificarTurno(conNumero());
  assert.equal(plan.pregunta, PREGUNTA_TONO);
  // No es una pregunta abierta: tres caminos numerados y una salida.
  const opciones = plan.opciones || [];
  assert.equal(opciones, OPCIONES_TONO);
  assert.match(opciones[0], /^1\./);
  assert.match(opciones[1], /^2\./);
  assert.match(opciones[2], /^3\./);
  assert.match(opciones[3], /decide t[uú]/i);
  assert.match(PREGUNTA_TONO, /^\¿Cómo quieres que se sienta la página/);
});

test('con tono dicho, el turno no vuelve a preguntarlo', () => {
  for (const valor of TONOS) {
    const plan = planificarTurno(conTono(valor));
    assert.deepEqual(plan, { accion: 'libre' }, `con tono ${valor} no debería preguntar`);
  }
});

test('las dos preguntas no se hacen a la vez', () => {
  const sesion = { mensajes: [{ rol: 'cliente', texto: NEGOCIO_DICHO }], encargo: { ...ENCARGO } };
  const plan = planificarTurno(sesion);
  const pendiente = preguntaDelTurno(sesion);
  assert.equal(plan.pregunta, pendiente.pregunta);
  assert.equal(pendiente.pregunta, PREGUNTA_TONO, 'la pregunta es una sola: el tono');
  assert.notEqual(pendiente.pregunta, PREGUNTA_NEGOCIO);
});

test('pedida la pregunta una vez, el turno siguiente no la vuelve a pedir', () => {
  const sesion = {
    mensajes: [
      { rol: 'cliente', texto: NEGOCIO_DICHO },
      { rol: 'estudio', texto: 'Entendido, un taller en Medellín.', pregunta: PREGUNTA_TONO },
      { rol: 'cliente', texto: 'no sé, lo que sea' },
    ],
    encargo: { ...ENCARGO },
  };
  // El tono contestado con «lo que sea» lo resuelve el servidor; aquí basta con
  // que, con la pregunta hecha, no se repita.
  const plan = planificarTurno(sesion);
  assert.equal(plan.accion, 'cerrar');
});

test('normalizarTono acepta los tres valores cerrados y descarta el texto libre', () => {
  assert.deepEqual(normalizarTono({ valor: 'sobrio', origen: 'dicho' }), { valor: 'sobrio', origen: 'dicho' });
  assert.deepEqual(normalizarTono({ valor: 'con fuerza', origen: 'dicho' }), { valor: 'con_fuerza', origen: 'dicho' });
  assert.deepEqual(normalizarTono('Neutro'), { valor: 'neutro', origen: 'inferido' });
  // Lo que no es un tono no se guarda: la paleta decide con valores cerrados.
  assert.equal(normalizarTono({ valor: 'elegante y minimalista' }), null);
  assert.equal(normalizarTono(null), null);

  const brief = normalizarBrief({ negocio: { nombre: 'X' }, tono: { valor: 'sobria', origen: 'dicho' } });
  assert.deepEqual(brief.tono, { valor: 'sobrio', origen: 'dicho' });
});

// --- A bis: ni bucle ni turno colgado --------------------------------------

// Se replica el turno del servidor: planificar con el mensaje que llega,
// avanzar, y que la pregunta la escriba el estudio cuando falte un dato.
async function conversar(mensajes, modelo) {
  const sesion = { id: 'x', mensajes: [], encargo: null };
  const preguntas = [];
  let cerrado = false;

  for (const mensaje of mensajes) {
    const plan = planificarTurno({ ...sesion, mensajes: [...sesion.mensajes, { rol: 'cliente', texto: mensaje }] });
    let turno = await avanzar({ sesion, mensaje, sistema: 'sys', llamar: modelo, forzarCierre: plan.accion === 'cerrar' });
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
      cerrado = true;
      break;
    }
  }

  return { sesion, preguntas, cerrado };
}

// El brief tal como lo devuelve el modelo: nunca trae número ni tono, porque el
// cliente no los dio.
const modeloQueNoSabe = async () => ({
  texto: JSON.stringify({
    respuesta: 'Entendido.',
    pregunta: '¿A quién le vendes?',
    listo: false,
    brief: { negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' }, areas: [{ titulo: 'Mantenimiento' }] },
  }),
});

test('un «no sé» no deja el turno colgado: arranca con el dato de ejemplo', async () => {
  const { sesion, preguntas, cerrado } = await conversar(
    [NEGOCIO_DICHO, 'no sé, cualquiera sirve', 'lo que sea'],
    modeloQueNoSabe
  );

  // El cliente ya dijo qué vende y dónde: la única pregunta es el tono.
  assert.deepEqual(preguntas, [PREGUNTA_TONO], `preguntas: ${JSON.stringify(preguntas)}`);
  assert.equal(cerrado, true, 'el encargo se cerró sin bucle');
  assert.ok(preguntas.length <= MAX_PREGUNTAS);
  // Lo que el cliente no dio no se guarda como si lo hubiera dicho: el brief se
  // cierra sin tono y sin número, y el contenido los marca como ejemplo.
  assert.equal(sesion.encargo.tono, null);
  assert.equal(sesion.encargo.contacto?.whatsapp || null, null);
});

test('con el número y el tono dichos se cierra en el primer mensaje', async () => {
  const modelo = async () => ({
    texto: JSON.stringify({
      respuesta: 'Con esto empiezo.',
      pregunta: null,
      listo: true,
      brief: {
        negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
        areas: [{ titulo: 'Mantenimiento' }],
        tono: { valor: 'sobrio', origen: 'dicho' },
        contacto: { telefono: '300 214 5566', whatsapp: '573002145566' },
      },
    }),
  });

  const { preguntas, cerrado } = await conversar([`${NEGOCIO_DICHO}. ${CON_NUMERO}. Que se vea sobria y de barrio`], modelo);
  assert.deepEqual(preguntas, [], 'no se pregunta lo que el cliente ya dijo');
  assert.equal(cerrado, true);
});

// --- B: el tono manda sobre la paleta --------------------------------------

const papeles = (paleta) => ({
  papel: paleta.tokens['--papel'],
  tinta: paleta.tokens['--tinta'],
  superficie: paleta.tokens['--superficie-oscura'],
});

test('tono sobrio: las tres paletas quedan apagadas, distintas y conformes', () => {
  for (const kit of [KIT_REAL, KIT_CHILLON]) {
    const paletas = paletasDe(kit, { tono: 'sobrio' });
    for (const rol of ['a', 'b', 'c']) {
      const paleta = paletas[rol];
      assert.equal(paleta.tono, 'sobrio', `la paleta ${rol} no declara el tono`);
      const { papel, tinta, superficie } = papeles(paleta);
      for (const [nombre, valor, maximo] of [
        ['papel', papel, SATURACION_SOBRIA.papel],
        ['tinta', tinta, SATURACION_SOBRIA.tinta],
        ['superficie', superficie, SATURACION_SOBRIA.superficie],
      ]) {
        const saturacion = saturacionDe(valor);
        assert.ok(
          saturacion !== null && saturacion <= maximo + 1e-9,
          `paleta ${rol}: ${nombre} ${valor} tiene saturación ${saturacion} y el tope sobrio es ${maximo}`
        );
      }

      // Sigue cumpliendo lo de siempre: AA en el texto y 3:1 en la banda.
      const texto = contraste(tinta, papel);
      assert.ok(texto >= RATIO_AA, `paleta ${rol}: tinta/papel da ${texto.toFixed(2)}:1`);
      const banda = contraste(papel, superficie);
      assert.ok(banda >= RATIO_BANDA, `paleta ${rol}: papel/superficie da ${banda.toFixed(2)}:1`);
    }

    // Y siguen siendo tres propuestas distintas, no la misma tres veces.
    assert.ok(sonDistintas(paletas.a, paletas.b), 'A y B son la misma con tono sobrio');
    assert.ok(sonDistintas(paletas.b, paletas.c), 'B y C son la misma con tono sobrio');
    assert.ok(sonDistintas(paletas.a, paletas.c), 'A y C son la misma con tono sobrio');
  }
});

test('tono sobrio: el acento del kit se conserva para botones y detalles', () => {
  const antes = paletasDe(KIT_CHILLON);
  const sobrias = paletasDe(KIT_CHILLON, { tono: 'sobrio' });
  for (const rol of ['a', 'b', 'c']) {
    assert.equal(
      sobrias[rol].tokens['--acento'],
      antes[rol].tokens['--acento'],
      `la paleta ${rol} perdió el acento del sitio en vez de apagarlo`
    );
  }
  assert.match(sobrias.a.notas.join(' '), /acento.*botones y detalles/i);
});

test('tono con_fuerza: se permite el color del kit, como hoy', () => {
  const sinTono = paletasDe(KIT_CHILLON);
  const conFuerza = paletasDe(KIT_CHILLON, { tono: 'con_fuerza' });
  for (const rol of ['a', 'b', 'c']) {
    assert.deepEqual(conFuerza[rol].tokens, sinTono[rol].tokens, `la paleta ${rol} cambió con "con_fuerza"`);
  }
});

test('sin tono o con tono neutro, la paleta es la de siempre', () => {
  assert.deepEqual(paletasDe(KIT_REAL, { tono: null }), paletasDe(KIT_REAL));
  assert.deepEqual(paletasDe(KIT_REAL, { tono: 'neutro' }), paletasDe(KIT_REAL));
});

// --- C: lo inventado se dice ----------------------------------------------

const BRIEF_CON_EJEMPLOS = {
  negocio: { nombre: 'Taller El Progreso' },
  contacto: {
    telefono: '+57 312 408 7651',
    whatsapp: '573124087651',
    email: 'contacto@tallerelprogreso.com.co',
    direccion: 'Carrera 78 # 34-12, Laureles',
    origen: { telefono: 'inventado', whatsapp: 'inventado', email: 'inventado', direccion: 'inventado', maps: 'inventado' },
    redes: [{ red: 'instagram', url: 'https://instagram.com/tallerelprogreso', origen: 'inventado' }],
  },
  testimonios: [
    { texto: 'Me explicaron antes de cobrar.', autor: 'Marcela R.', detalle: 'Mantenimiento', origen: 'ejemplo' },
    { texto: 'Rápido y claro.', autor: 'Jorge P.', detalle: 'Frenos', origen: 'ejemplo' },
  ],
};

test('datosDeEjemplo nombra teléfono, correo, dirección, redes y testimonios', () => {
  const { campos, frase } = datosDeEjemplo(BRIEF_CON_EJEMPLOS);
  assert.deepEqual(campos, ['teléfono', 'correo', 'dirección', 'redes', 'testimonios']);
  assert.match(frase, /reemplazar/i);
  for (const campo of campos) assert.ok(frase.includes(campo), `la frase no nombra ${campo}`);
});

test('lo que el cliente dictó no se lista como ejemplo', () => {
  const brief = {
    ...BRIEF_CON_EJEMPLOS,
    contacto: {
      ...BRIEF_CON_EJEMPLOS.contacto,
      origen: { telefono: 'dicho', whatsapp: 'dicho', email: 'dicho', direccion: 'dicho', maps: 'dicho' },
      redes: [{ red: 'instagram', url: 'https://instagram.com/taller', origen: 'dicho' }],
    },
    testimonios: [{ texto: 'Lo dictó el cliente.', autor: 'Ana M.', detalle: 'Frenos', origen: 'dicho' }],
  };
  assert.deepEqual(datosDeEjemplo(brief).campos, []);
  assert.match(datosDeEjemplo(brief).frase, /Ningún dato/i);
});

test('la página de opciones nombra el tono aplicado y los datos de ejemplo', () => {
  const html = paginaOpciones({
    slug: 'taller',
    nombre: 'Taller El Progreso',
    propuestas: [
      { id: 'a', letra: 'A', estructura: 'editorial-asimetrica', nombre_estructura: 'editorial asimétrica', frase_paleta: 'paleta A; tono sobrio' },
    ],
    tono: 'sobrio',
    datos: datosDeEjemplo(BRIEF_CON_EJEMPLOS),
  });

  assert.match(html, /Tono aplicado: <strong>sobrio<\/strong>/);
  assert.match(html, /Datos de ejemplo<\/strong>, para reemplazar/);
  assert.match(html, /teléfono, correo, dirección, redes, testimonios/);
  // Sin dramatismo: una línea al pie, no un cartel dentro de la página.
  assert.equal((html.match(/Datos de ejemplo/g) || []).length, 1);
});

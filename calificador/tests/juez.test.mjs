import test from 'node:test';
import assert from 'node:assert/strict';
import { juzgar, comparar, extraerJson, LADO_MAXIMO } from '../lib/juez.mjs';
import { escribirPng, leerPng } from '../lib/png.mjs';

// El juez habla con el modelo por HTTP. Aquí se inyecta `fetchImpl`, así que
// ninguna prueba sale a la red ni gasta tokens.

const ENV = {
  MODEL_BASE_URL: 'https://api.ejemplo.test/v1',
  MODEL_API_KEY: 'clave-de-prueba',
  MODEL_NAME: 'modelo-de-prueba',
};

const PNG_A = Buffer.from('89504e470d0a1a0a-aaaa', 'utf8');
const PNG_B = Buffer.from('89504e470d0a1a0a-bbbb', 'utf8');

const respuestaTexto = (texto) => ({
  ok: true,
  status: 200,
  json: async () => ({ content: [{ type: 'text', text: texto }] }),
});

function falsoFetch(texto) {
  const llamadas = [];
  const impl = async (url, opciones) => {
    llamadas.push({ url, opciones, cuerpo: JSON.parse(opciones.body) });
    return respuestaTexto(texto);
  };
  impl.llamadas = llamadas;
  return impl;
}

const jsonJuez = (extra = {}) =>
  JSON.stringify({
    impacto: 7,
    promesa: 6,
    confianza: 5,
    contacto: 4,
    veredicto: 'Parece un negocio de verdad, pero no empuja a escribir.',
    motivos: [
      'impacto: la foto del hero ocupa media pantalla',
      'promesa: el titular dice qué hace',
      'confianza: hay teléfono, pero ni una cara',
      'contacto: el botón se pierde en el fondo',
    ],
    ...extra,
  });

const jsonComparacion = (extra = {}) =>
  JSON.stringify({
    por_eje: {
      impacto: { a: 4, b: 7, mejor: 'B' },
      promesa: { a: 7, b: 5, mejor: 'A' },
      confianza: { a: 3, b: 6, mejor: 'B' },
      contacto: { a: 3, b: 6, mejor: 'B' },
    },
    mejor: 'B',
    veredicto: 'La segunda se ve como un negocio vivo; la primera, como una plantilla.',
    ...extra,
  });

// --- juzgar ---------------------------------------------------------------

test('juzgar: llama al endpoint del modelo con la forma probada', async () => {
  const fetchImpl = falsoFetch(jsonJuez());
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl });

  assert.equal(resultado.error, undefined);
  assert.equal(fetchImpl.llamadas.length, 1);
  const { url, opciones, cuerpo } = fetchImpl.llamadas[0];
  assert.equal(url, 'https://api.ejemplo.test/v1/messages');
  assert.equal(opciones.method, 'POST');
  assert.equal(opciones.headers.authorization, 'Bearer clave-de-prueba');
  assert.equal(opciones.headers['anthropic-version'], '2023-06-01');
  assert.equal(opciones.headers['content-type'], 'application/json');
  assert.equal(cuerpo.model, 'modelo-de-prueba');
  assert.equal(cuerpo.max_tokens, 1500);
  assert.equal(cuerpo.messages.length, 1);
  assert.equal(cuerpo.messages[0].role, 'user');
  const [texto, imagen] = cuerpo.messages[0].content;
  assert.equal(texto.type, 'text');
  assert.ok(texto.text.length > 100, 'el prompt debería explicar qué mirar');
  assert.equal(imagen.type, 'image');
  assert.equal(imagen.source.type, 'base64');
  assert.equal(imagen.source.media_type, 'image/png');
  assert.equal(imagen.source.data, PNG_A.toString('base64'));
});

test('juzgar: devuelve las cuatro notas, el veredicto y un motivo por eje', async () => {
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl: falsoFetch(jsonJuez()) });
  assert.deepEqual(
    { impacto: resultado.impacto, promesa: resultado.promesa, confianza: resultado.confianza, contacto: resultado.contacto },
    { impacto: 7, promesa: 6, confianza: 5, contacto: 4 }
  );
  assert.match(resultado.veredicto, /negocio/);
  assert.equal(resultado.motivos.length, 4);
  for (const motivo of resultado.motivos) assert.equal(typeof motivo, 'string');
});

test('juzgar: el prompt no nombra marcas ni dice qué página es la buena', async () => {
  const fetchImpl = falsoFetch(jsonJuez());
  await juzgar(PNG_A, { env: ENV, fetchImpl });
  const prompt = fetchImpl.llamadas[0].cuerpo.messages[0].content[0].text;
  assert.doesNotMatch(prompt, /nomada|nómada|imaginacolombia|imagina colombia/i);
  assert.doesNotMatch(prompt, /nuestra página|la referencia|la buena|la mala/i);
});

test('juzgar: tolera ```json alrededor y prosa antes y después', async () => {
  const conCerca = 'Claro, aquí va:\n```json\n' + jsonJuez() + '\n```\nEspero que sirva.';
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl: falsoFetch(conCerca) });
  assert.equal(resultado.error, undefined);
  assert.equal(resultado.impacto, 7);
});

test('juzgar: una respuesta cortada a la mitad se rescata y da nota', async () => {
  const cortado = jsonJuez().slice(0, jsonJuez().length - 40);
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl: falsoFetch(cortado) });
  assert.equal(resultado.error, undefined);
  assert.deepEqual(
    { impacto: resultado.impacto, promesa: resultado.promesa, confianza: resultado.confianza, contacto: resultado.contacto },
    { impacto: 7, promesa: 6, confianza: 5, contacto: 4 }
  );
  assert.match(resultado.veredicto, /negocio/);
});

test('juzgar: JSON válido sin las cuatro notas es un error, no un cero silencioso', async () => {
  const faltaConfianza = JSON.stringify({ impacto: 7, promesa: 6, contacto: 4 });
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl: falsoFetch(faltaConfianza) });
  assert.equal(typeof resultado.error, 'string');
});

test('juzgar: recorta notas fuera de rango a 0–10', async () => {
  const resultado = await juzgar(
    PNG_A,
    { env: ENV, fetchImpl: falsoFetch(jsonJuez({ impacto: 14, promesa: -3 })) }
  );
  assert.equal(resultado.impacto, 10);
  assert.equal(resultado.promesa, 0);
});

test('juzgar: sin credenciales devuelve error y no llama a nadie', async () => {
  const fetchImpl = falsoFetch(jsonJuez());
  const resultado = await juzgar(PNG_A, { env: { MODEL_NAME: 'x' }, fetchImpl });
  assert.equal(typeof resultado.error, 'string');
  assert.match(resultado.error, /MODEL_BASE_URL|MODEL_API_KEY/);
  assert.equal(fetchImpl.llamadas.length, 0);
});

test('juzgar: un 500 del modelo devuelve error sin lanzar', async () => {
  const fetchImpl = async () => ({ ok: false, status: 503, text: async () => 'caído' });
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl });
  assert.equal(typeof resultado.error, 'string');
  assert.match(resultado.error, /503|modelo/i);
});

test('juzgar: una caída de red devuelve error sin lanzar', async () => {
  const fetchImpl = async () => {
    throw new Error('ECONNRESET');
  };
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl });
  assert.equal(typeof resultado.error, 'string');
  assert.doesNotMatch(resultado.error, /clave-de-prueba/);
});

test('juzgar: una captura más alta que el límite del modelo se reduce antes de salir', async () => {
  // 10x20 no es alta de verdad, pero con ladoMaximo=5 la reducción es la misma.
  const ancho = 10;
  const alto = 20;
  const pixeles = new Uint8Array(ancho * alto * 4).fill(200);
  const png = escribirPng({ ancho, alto, pixeles });

  const fetchImpl = falsoFetch(jsonJuez());
  const resultado = await juzgar(png, { env: ENV, fetchImpl, ladoMaximo: 5 });
  assert.equal(resultado.error, undefined);

  const enviada = Buffer.from(
    fetchImpl.llamadas[0].cuerpo.messages[0].content[1].source.data,
    'base64'
  );
  const leida = leerPng(enviada);
  assert.ok(Math.max(leida.ancho, leida.alto) <= 5, `sigue midiendo ${leida.ancho}x${leida.alto}`);
});

test('juzgar: una captura que cabe se manda tal cual', async () => {
  const ancho = 4;
  const alto = 4;
  const pixeles = new Uint8Array(ancho * alto * 4).fill(120);
  const png = escribirPng({ ancho, alto, pixeles });
  const fetchImpl = falsoFetch(jsonJuez());
  await juzgar(png, { env: ENV, fetchImpl });
  assert.equal(fetchImpl.llamadas[0].cuerpo.messages[0].content[1].source.data, png.toString('base64'));
  assert.ok(LADO_MAXIMO < 8000);
});

// --- comparar -------------------------------------------------------------

test('comparar: manda las dos capturas, A primero y B después', async () => {
  const fetchImpl = falsoFetch(jsonComparacion());
  const resultado = await comparar(PNG_A, PNG_B, { env: ENV, fetchImpl });

  assert.equal(resultado.error, undefined);
  const content = fetchImpl.llamadas[0].cuerpo.messages[0].content;
  const imagenes = content.filter((bloque) => bloque.type === 'image');
  assert.equal(imagenes.length, 2);
  assert.equal(imagenes[0].source.data, PNG_A.toString('base64'));
  assert.equal(imagenes[1].source.data, PNG_B.toString('base64'));
  const prompt = content[0].text;
  assert.doesNotMatch(prompt, /nomada|nómada|imaginacolombia/i);
});

test('comparar: devuelve mejor, por_eje y veredicto', async () => {
  const resultado = await comparar(PNG_A, PNG_B, { env: ENV, fetchImpl: falsoFetch(jsonComparacion()) });
  assert.equal(resultado.mejor, 'B');
  assert.equal(resultado.por_eje.impacto.mejor, 'B');
  assert.deepEqual(
    { a: resultado.por_eje.promesa.a, b: resultado.por_eje.promesa.b },
    { a: 7, b: 5 }
  );
  assert.equal(resultado.por_eje.promesa.mejor, 'A');
  assert.match(resultado.veredicto, /negocio/);
});

test('comparar: sin ganador declarado se deduce por ejes ganados', async () => {
  const sinMejor = JSON.parse(jsonComparacion());
  delete sinMejor.mejor;
  const resultado = await comparar(PNG_A, PNG_B, {
    env: ENV,
    fetchImpl: falsoFetch(JSON.stringify(sinMejor)),
  });
  assert.equal(resultado.mejor, 'B');
});

test('comparar: un valor de mejor inválido no se da por bueno', async () => {
  const resultado = await comparar(PNG_A, PNG_B, {
    env: ENV,
    fetchImpl: falsoFetch(jsonComparacion({ mejor: 'C' })),
  });
  // Se reconstruye a partir de los ejes, nunca se devuelve 'C'.
  assert.ok(['A', 'B', 'empate'].includes(resultado.mejor));
  assert.equal(resultado.mejor, 'B');
});

test('comparar: si falta un eje, es error', async () => {
  const sinEje = JSON.parse(jsonComparacion());
  delete sinEje.por_eje.confianza;
  const resultado = await comparar(PNG_A, PNG_B, {
    env: ENV,
    fetchImpl: falsoFetch(JSON.stringify(sinEje)),
  });
  assert.equal(typeof resultado.error, 'string');
});

test('comparar: un fallo del modelo devuelve error', async () => {
  const resultado = await comparar(PNG_A, PNG_B, {
    env: ENV,
    fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'no autorizado' }),
  });
  assert.equal(typeof resultado.error, 'string');
});

// --- extraerJson ----------------------------------------------------------

test('extraerJson: recorta al primer { y al último }', () => {
  assert.deepEqual(extraerJson('antes {"a": 1} después'), { a: 1 });
  assert.deepEqual(extraerJson('```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(extraerJson('{"a": 1, "b": [1, 2],}'), { a: 1, b: [1, 2] });
  assert.equal(extraerJson('no hay nada'), null);
  assert.equal(extraerJson('{"a": 1'), null);
  assert.equal(extraerJson(''), null);
  assert.equal(extraerJson(null), null);
});

// --- D: el juez siempre devuelve algo ------------------------------------
//
// Tres fixtures reales de lo que contesta el modelo: JSON limpio, JSON envuelto
// en prosa y JSON truncado. En los tres casos tiene que salir una nota; si de
// verdad no hay forma, el error lleva el texto del modelo, nunca una frase
// genérica que no deja auditar nada.

test('D: JSON envuelto en prosa da nota sin reintentar', async () => {
  const envuelto = `Miré la captura. Esto es lo que veo:\n${jsonJuez()}\n¿Te sirve así?`;
  const fetchImpl = falsoFetch(envuelto);
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl });
  assert.equal(resultado.error, undefined);
  assert.equal(resultado.impacto, 7);
  assert.equal(fetchImpl.llamadas.length, 1, 'no hacía falta gastar un segundo intento');
});

test('D: si el primer intento no trae JSON, reintenta una vez con la orden explícita', async () => {
  let n = 0;
  const fetchImpl = async (url, opciones) => {
    n += 1;
    const cuerpo = JSON.parse(opciones.body);
    fetchImpl.llamadas.push({ url, opciones, cuerpo });
    // Primero una excusa en prosa, después el objeto.
    return respuestaTexto(n === 1 ? 'No puedo puntuar esto, lo siento.' : jsonJuez());
  };
  fetchImpl.llamadas = [];

  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl });
  assert.equal(fetchImpl.llamadas.length, 2);
  assert.equal(resultado.error, undefined);
  assert.equal(resultado.impacto, 7);

  const segundo = fetchImpl.llamadas[1].cuerpo.messages[0].content;
  const textos = segundo.filter((bloque) => bloque.type === 'text').map((bloque) => bloque.text);
  assert.ok(
    textos.some((texto) => /solo el objeto json/i.test(texto)),
    'el reintento tiene que pedir solo el objeto JSON'
  );
  const imagenes = segundo.filter((bloque) => bloque.type === 'image');
  assert.equal(imagenes.length, 1, 'el reintento vuelve a mandar la captura');
});

test('D: un reintento que tampoco trae JSON se rescata con el parser tolerante', async () => {
  const prosaConEjes =
    'Le pongo un 7 en impacto, 6 en promesa, 5 en confianza y 4 en contacto. ' +
    'El veredicto es que parece un negocio real, pero no empuja a escribir.';
  const fetchImpl = falsoFetch(prosaConEjes);
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl });
  assert.equal(resultado.error, undefined);
  assert.deepEqual(
    { impacto: resultado.impacto, promesa: resultado.promesa, confianza: resultado.confianza, contacto: resultado.contacto },
    { impacto: 7, promesa: 6, confianza: 5, contacto: 4 }
  );
  assert.match(resultado.veredicto, /negocio/);
  assert.equal(fetchImpl.llamadas.length, 2, 'un solo reintento, no más');
});

test('D: si nada se puede rescatar, el error lleva el texto del modelo recortado a 300', async () => {
  const largo = `No hay manera de puntuar esto. ${'x'.repeat(500)}`;
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl: falsoFetch(largo) });
  assert.equal(typeof resultado.error, 'string');
  assert.ok(resultado.error.includes('No hay manera de puntuar esto'), 'el error tiene que citar al modelo');
  assert.ok(
    resultado.error.length < 300 + 200,
    `el recorte se pasó: ${resultado.error.length} caracteres`
  );
  assert.ok(!resultado.error.includes('x'.repeat(400)), 'el texto va recortado, no entero');
});

test('D: un JSON al que le falta un eje tampoco se queda en un motivo genérico', async () => {
  const tresEjes = JSON.stringify({ impacto: 7, promesa: 6, contacto: 4, veredicto: 'flojo' });
  const resultado = await juzgar(PNG_A, { env: ENV, fetchImpl: falsoFetch(tresEjes) });
  assert.equal(typeof resultado.error, 'string');
  assert.ok(resultado.error.includes('confianza'), 'el error dice qué eje falta');
});

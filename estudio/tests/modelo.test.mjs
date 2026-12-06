import assert from 'node:assert/strict';
import test from 'node:test';

import { ErrorDeModelo, llamarModelo } from '../lib/modelo.mjs';

const cfg = { url: 'https://api.pateway.ai/v1/messages', clave: 'sk-secreta', nombre: 'claude-sonnet-5', timeoutMs: 1000 };

const respuestaOk = (texto = 'hola') => ({
  ok: true,
  status: 200,
  json: async () => ({ content: [{ type: 'text', text: texto }], usage: { input_tokens: 12, output_tokens: 3 }, stop_reason: 'end_turn' }),
});

test('llama al endpoint /messages con la cabecera de Anthropic', async () => {
  let visto = null;
  const fetchImpl = async (url, opciones) => {
    visto = { url, opciones };
    return respuestaOk();
  };
  const r = await llamarModelo(cfg, { sistema: 'SOS', mensajes: [{ role: 'user', content: 'hola' }], fetchImpl });

  assert.equal(visto.url, 'https://api.pateway.ai/v1/messages');
  assert.equal(visto.opciones.method, 'POST');
  assert.equal(visto.opciones.headers.authorization, 'Bearer sk-secreta');
  assert.equal(visto.opciones.headers['anthropic-version'], '2023-06-01');

  const cuerpo = JSON.parse(visto.opciones.body);
  assert.equal(cuerpo.model, 'claude-sonnet-5');
  assert.equal(cuerpo.system, 'SOS');
  assert.deepEqual(cuerpo.messages, [{ role: 'user', content: 'hola' }]);
  assert.equal(cuerpo.max_tokens, 8000);

  assert.equal(r.texto, 'hola');
  assert.deepEqual(r.uso, { entrada: 12, salida: 3 });
  assert.equal(r.parada, 'end_turn');
  assert.equal(r.truncado, false);
});

test('varios bloques de texto se unen en orden', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ content: [{ type: 'text', text: 'a' }, { type: 'thinking', thinking: 'x' }, { type: 'text', text: 'b' }] }),
  });
  const r = await llamarModelo(cfg, { mensajes: [{ role: 'user', content: 'x' }], fetchImpl });
  assert.equal(r.texto, 'ab');
});

test('max_tokens agotado se marca como truncado', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{' }], stop_reason: 'max_tokens' }) });
  const r = await llamarModelo(cfg, { mensajes: [{ role: 'user', content: 'x' }], fetchImpl });
  assert.equal(r.truncado, true);
});

test('401 se explica sin filtrar la clave', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, text: async () => 'invalid key sk-secreta' });
  let capturado = null;
  await assert.rejects(async () => {
    try {
      await llamarModelo(cfg, { mensajes: [], fetchImpl });
    } catch (error) {
      capturado = error;
      throw error;
    }
  });
  assert.ok(capturado instanceof ErrorDeModelo);
  assert.match(capturado.message, /credencial/);
  assert.ok(!capturado.message.includes('sk-secreta'));
});

test('429 es reintentable y 400 no', async () => {
  const hacer = (status) => async () => ({ ok: false, status, text: async () => '' });
  const a = await llamarModelo(cfg, { mensajes: [], fetchImpl: hacer(429) }).catch((e) => e);
  const b = await llamarModelo(cfg, { mensajes: [], fetchImpl: hacer(400) }).catch((e) => e);
  assert.equal(a.reintentable, true);
  assert.equal(b.reintentable, false);
});

test('un timeout se cuenta como timeout', async () => {
  const fetchImpl = async () => {
    const error = new Error('aborted');
    error.name = 'TimeoutError';
    throw error;
  };
  const error = await llamarModelo(cfg, { mensajes: [], fetchImpl }).catch((e) => e);
  assert.match(error.message, /90 s/);
});

test('una red caída no se convierte en traza', async () => {
  const fetchImpl = async () => {
    throw new Error('ECONNREFUSED 10.0.0.1:443');
  };
  const error = await llamarModelo(cfg, { mensajes: [], fetchImpl }).catch((e) => e);
  assert.match(error.message, /No se pudo hablar con el modelo/);
  assert.ok(!error.message.includes('ECONNREFUSED'));
});

test('sin URL o sin clave no se llama a nadie', async () => {
  let llamado = false;
  const fetchImpl = async () => {
    llamado = true;
  };
  await assert.rejects(() => llamarModelo({ ...cfg, url: null }, { mensajes: [], fetchImpl }), /MODEL_BASE_URL/);
  await assert.rejects(() => llamarModelo({ ...cfg, clave: null }, { mensajes: [], fetchImpl }), /MODEL_API_KEY/);
  assert.equal(llamado, false);
});

test('una respuesta vacía se rechaza en vez de devolver cadena vacía', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ content: [] }) });
  await assert.rejects(() => llamarModelo(cfg, { mensajes: [], fetchImpl }), /sin texto/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';

import { LIMITES, config, describir, exigirMinimos, ErrorDeConfig } from '../lib/config.mjs';

const base = {
  MODEL_BASE_URL: 'https://api.pateway.ai/v1',
  MODEL_API_KEY: 'sk-ptw-000000',
  MODEL_NAME: 'claude-sonnet-5',
  SERPER_API_KEY: 'clave-serper-xyz',
  BRAVE_API_KEY: 'clave-brave-xyz',
  UNSPLASH_ACCESS_KEY: 'clave-unsplash-xyz',
  PORT: '4500',
  DATA_DIR: path.join(os.tmpdir(), 'estudio-config'),
  GENERADOR_DIR: path.resolve('..', 'obras', 'generador'),
  CALIFICADOR_DIR: path.resolve('..', 'calificador'),
};

test('el endpoint del modelo es BASE/messages, sin duplicar /v1', () => {
  const cfg = config(base);
  assert.equal(cfg.modelo.url, 'https://api.pateway.ai/v1/messages');
});

test('una barra final en la base no produce //messages', () => {
  const cfg = config({ ...base, MODEL_BASE_URL: 'https://api.pateway.ai/v1/' });
  assert.equal(cfg.modelo.url, 'https://api.pateway.ai/v1/messages');
});

test('las rutas de trabajo cuelgan de DATA_DIR', () => {
  const cfg = config(base);
  assert.equal(cfg.sesiones, path.join(base.DATA_DIR, 'sesiones'));
  assert.equal(cfg.obras, path.join(base.DATA_DIR, 'obras'));
  assert.equal(cfg.biblioteca, path.join(base.DATA_DIR, 'biblioteca'));
});

test('los límites del contrato están donde se espera', () => {
  assert.equal(LIMITES.sitio_ms, 60_000);
  assert.equal(LIMITES.modelo_ms, 90_000);
  assert.equal(LIMITES.candidatos, 12);
  assert.equal(LIMITES.medidos, 6);
});

test('sin claves de búsqueda no se arranca', () => {
  const cfg = config({ ...base, SERPER_API_KEY: '', BRAVE_API_KEY: '' });
  assert.throws(() => exigirMinimos(cfg), ErrorDeConfig);
});

test('sin clave del modelo no se arranca', () => {
  const cfg = config({ ...base, MODEL_API_KEY: '' });
  assert.throws(() => exigirMinimos(cfg), /MODEL_API_KEY/);
});

test('describir no filtra ninguna clave', () => {
  const cfg = config(base);
  const texto = JSON.stringify(describir(cfg));
  assert.ok(!texto.includes('sk-ptw-000000'));
  assert.ok(!texto.includes(base.SERPER_API_KEY));
  assert.ok(!texto.includes(base.BRAVE_API_KEY));
  assert.ok(!texto.includes(base.UNSPLASH_ACCESS_KEY));
  assert.deepEqual(JSON.parse(texto).busqueda, ['serper', 'brave']);
  assert.ok(texto.includes('claude-sonnet-5'));
});

test('una ruta explícita inválida cae al generador del repo', () => {
  const cfg = config({ ...base, GENERADOR_DIR: '/no/existe' });
  assert.ok(cfg.generador.endsWith(path.join('obras', 'generador')));
});

test('si no hay generador en ningún sitio se dice cuál falta', () => {
  const cfg = { ...config(base), generador: null };
  assert.throws(() => exigirMinimos(cfg), /GENERADOR_DIR/);
});

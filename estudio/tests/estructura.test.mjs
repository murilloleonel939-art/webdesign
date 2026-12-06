import assert from 'node:assert/strict';
import test from 'node:test';

import { elegirEstructura, REGLA } from '../lib/estructura.mjs';

test('personas → editorial asimétrica', () => {
  const r = elegirEstructura({ vende_a: 'personas' });
  assert.equal(r.nombre, 'editorial-asimetrica');
  assert.match(r.razon, /personas/);
});

test('empresas → bloques duros', () => {
  const r = elegirEstructura({ vende_a: 'empresas' });
  assert.equal(r.nombre, 'bloques-duros');
  assert.match(r.razon, /empresas/);
});

test('ambas → banda fotográfica', () => {
  const r = elegirEstructura({ vende_a: 'ambas' });
  assert.equal(r.nombre, 'banda-fotografica');
  assert.match(r.razon, /personas y a empresas/);
});

test('sin dato de público se elige la que menos promete y se dice', () => {
  const r = elegirEstructura({});
  assert.equal(r.nombre, 'editorial-asimetrica');
  assert.match(r.nota, /no declara a quién vende/);
  assert.equal(r.base, null);
});

test('la regla queda escrita junto a la decisión', () => {
  const r = elegirEstructura({ vende_a: 'personas' });
  assert.equal(r.regla, REGLA.enunciado);
  assert.match(REGLA.enunciado, /personas.*empresas.*ambos/);
});

test('las tres estructuras son las que existen en el generador', () => {
  const nombres = ['personas', 'empresas', 'ambas'].map((v) => elegirEstructura({ vende_a: v }).nombre);
  assert.deepEqual(nombres, ['editorial-asimetrica', 'bloques-duros', 'banda-fotografica']);
});

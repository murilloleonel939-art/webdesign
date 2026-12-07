// El esquema de contenido y las reglas que ve el modelo.
//
// El cliente decidió que los testimonios se escriben aunque no los haya dado:
// van marcados `origen: "ejemplo"` y hablan de la experiencia, no de métricas.
// El esquema tiene que pedir exactamente tres, y la regla 1 tiene que dejar de
// prohibirlos para que el modelo no devuelva una página sin pruebas sociales.

import assert from 'node:assert/strict';
import test from 'node:test';

import { ESQUEMA_CONTENIDO, REGLAS_CONTENIDO } from '../lib/contenido.mjs';

test('el esquema pide tres testimonios con texto, autor, detalle y origen', () => {
  assert.match(ESQUEMA_CONTENIDO, /"testimonios"/);
  assert.match(ESQUEMA_CONTENIDO, /exactamente 3/i);
  for (const campo of ['texto', 'autor', 'detalle', 'origen']) {
    assert.match(ESQUEMA_CONTENIDO, new RegExp(`"${campo}"`), `falta ${campo}`);
  }
  assert.match(ESQUEMA_CONTENIDO, /"ejemplo"/);
});

test('el esquema pide dirección y correo del negocio para el pie', () => {
  assert.match(ESQUEMA_CONTENIDO, /"direccion"/);
  assert.match(ESQUEMA_CONTENIDO, /"email"/);
});

test('la regla 1 ya no prohíbe los testimonios: los pide marcados como ejemplo', () => {
  const regla1 = REGLAS_CONTENIDO.split('\n').find((linea) => /^1\. /.test(linea)) || '';
  assert.ok(regla1, 'no hay regla 1');
  assert.doesNotMatch(regla1, /testimonios? (?:no|están prohibidos)/i);
  assert.match(REGLAS_CONTENIDO, /ejemplo/i);
  assert.match(REGLAS_CONTENIDO, /cifras|cifra/i);
});

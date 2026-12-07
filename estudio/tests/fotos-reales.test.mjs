// La comprobación real, dentro de la suite y aparte de los fixtures.
//
// Se salta si no hay clave de Unsplash: la suite normal no toca la red. Con
// clave, corre el encargo que destapó el defecto (el taller mecánico) contra la
// API de verdad, que es lo único que prueba que esas palabras tengan inventario.
//
// Un encargo y no los tres: la clave gratuita permite 50 peticiones por hora y
// la suite no puede quedarse con la cuota. Los tres encargos, con su salida
// literal, los corre `node scripts/comprobar-fotos.mjs`.

import assert from 'node:assert/strict';
import test from 'node:test';

import { ENCARGOS, claveDeEntorno, comprobar } from '../scripts/comprobar-fotos.mjs';

const clave = claveDeEntorno();
const sinClave = { skip: clave ? false : 'sin UNSPLASH_ACCESS_KEY ni ~/.unsplash.env: no se comprueba contra la API real' };

test('contra la API real: el taller mecánico sale con las cinco secciones y alts del oficio', sinClave, async () => {
  const { ok, texto, fallos } = await comprobar({ encargos: [ENCARGOS[0]], clave });
  assert.ok(ok, `la comprobación real falló:\n${texto}`);
  assert.match(texto, /secciones con foto: 5\/5/);
  assert.deepEqual(fallos, []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cargarRubrica, validarRubrica, RUTA_RUBRICA, DIMENSIONES_ESPERADAS } from '../lib/rubrica.mjs';
import { puntuar } from '../lib/puntuar.mjs';

// La rúbrica es un archivo editable: peso mal sumado debe romper con un mensaje
// claro en vez de repartir notas en silencio.

const original = () => JSON.parse(fs.readFileSync(RUTA_RUBRICA, 'utf8'));

test('la rúbrica del proyecto es válida, tiene las 10 dimensiones y suma 100%', () => {
  const rubrica = cargarRubrica();
  const ids = rubrica.dimensiones.map((d) => d.id);
  assert.deepEqual(ids.sort(), [...DIMENSIONES_ESPERADAS].sort());
  const suma = rubrica.dimensiones.reduce((total, d) => total + d.peso, 0);
  assert.equal(suma, 100);
  for (const dimension of rubrica.dimensiones) {
    assert.equal(dimension.peso, 10);
    assert.ok(dimension.nombre && dimension.que_mide, `${dimension.id} sin nombre o sin qué mide`);
  }
});

test('pesos que no suman 100 lanzan un error claro', () => {
  const datos = original();
  datos.dimensiones[0].peso = 15; // 105% en total
  assert.throws(
    () => validarRubrica(datos),
    /los pesos suman 105% y deben sumar exactamente 100%/,
    'debería explicar por qué falla y cuánto suma'
  );
});

test('una rúbrica a la que le falta una dimensión lanza error', () => {
  const datos = original();
  datos.dimensiones = datos.dimensiones.filter((d) => d.id !== 'semantica');
  assert.throws(() => validarRubrica(datos), /faltan dimensiones: semantica/);
});

test('una dimensión repetida lanza error', () => {
  const datos = original();
  datos.dimensiones[1].id = 'claridad';
  assert.throws(() => validarRubrica(datos), /id repetido "claridad"/);
});

test('un peso cero o no numérico lanza error', () => {
  const datos = original();
  datos.dimensiones[2].peso = 0;
  assert.throws(() => validarRubrica(datos), /"peso" debe ser un número mayor que 0/);
});

test('cargarRubrica lee un archivo del disco y propaga el error si el JSON está roto', () => {
  const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'rubrica-'));
  const roto = path.join(temporal, 'rubrica.json');
  fs.writeFileSync(roto, '{ esto no es json');
  assert.throws(() => cargarRubrica(roto), /no es JSON válido/);

  const sesenta = path.join(temporal, 'rubrica-60.json');
  const datos = original();
  datos.dimensiones = datos.dimensiones.map((d) => ({ ...d, peso: 6 })); // 60%
  fs.writeFileSync(sesenta, JSON.stringify(datos));
  assert.throws(() => cargarRubrica(sesenta), /suman 60%/);
});

test('cambiar los pesos en el archivo cambia la nota final sin tocar código', () => {
  const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'rubrica-'));
  const ruta = path.join(temporal, 'rubrica.json');
  const datos = original();
  datos.dimensiones = datos.dimensiones.map((d) => ({ ...d, peso: d.id === 'claridad' ? 91 : 1 }));
  fs.writeFileSync(ruta, JSON.stringify(datos));

  const rubrica = cargarRubrica(ruta);
  const medidas = { h1_count: 0, palabras_primer_viewport: 5, title_palabras: 0 };
  const resultado = puntuar(medidas, { rubrica });
  assert.equal(resultado.pesos.claridad, 91);
  assert.ok(
    Math.abs(resultado.nota_final - resultado.dimensiones.claridad.nota) <= 0.5,
    `nota final ${resultado.nota_final} debería rondar claridad ${resultado.dimensiones.claridad.nota}`
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { puntuar } from '../lib/puntuar.mjs';

// umbrales.md es la auditoría de todos los umbrales. Si una regla cambia en
// puntuar.mjs y el documento no, este test falla: el documento no puede mentir.

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RUTA = path.join(AQUI, '..', 'umbrales.md');
const documento = fs.readFileSync(RUTA, 'utf8');

const todasLasReglas = () => {
  const resultado = puntuar({});
  const reglas = [];
  for (const dimension of Object.values(resultado.dimensiones)) reglas.push(...dimension.reglas);
  return reglas;
};

test('cada regla del código está documentada con su umbral exacto y su origen', () => {
  const reglas = todasLasReglas();
  assert.ok(reglas.length >= 50, `solo ${reglas.length} reglas: ¿falta alguna dimensión?`);
  for (const regla of reglas) {
    assert.ok(documento.includes(`\`${regla.id}\``), `falta la regla ${regla.id}`);
    assert.ok(documento.includes(regla.umbral), `el umbral de ${regla.id} no coincide con umbrales.md`);
  }
  // Una fila por regla en la tabla completa, más las cinco de la revisión.
  const filas = documento.split('\n').filter((l) => l.startsWith('| `') && l.includes(' | '));
  assert.ok(filas.length >= reglas.length, `filas (${filas.length}) < reglas (${reglas.length})`);
});

test('cada regla declara un origen válido', () => {
  const validos = ['`estandar`', '`criterio`', '`calibrado`'];
  const lineas = documento.split('\n').filter((l) => l.includes('| `') && l.includes('.') && l.trim().endsWith('|'));
  for (const linea of lineas) {
    if (!/`(CLR|JER|EST|CON|LEG|NAV|SEM|ADA|CFZ|CTA)\./.test(linea)) continue;
    assert.ok(
      validos.some((v) => linea.includes(v)),
      `la fila no declara origen válido: ${linea.slice(0, 120)}`
    );
  }
});

test('el documento deja escrita la regla de conducta y la revisión de las cinco reglas', () => {
  assert.match(documento, /Ningún umbral se afloja para que un sitio concreto puntúe mejor/);
  assert.match(documento, /Las cinco reglas revisadas/);
  for (const id of ['JER.competencia', 'JER.cta_dominante', 'EST.aire', 'CON.alineacion', 'ADA.fuera_viewport']) {
    assert.ok(documento.includes(id), `la revisión no menciona ${id}`);
  }
  // Las dos bandas restauradas están con su banda nueva en la tabla completa; la
  // vieja solo puede aparecer en la columna "Antes" de la revisión.
  const filaCompetencia = documento.split('\n').find((l) => l.startsWith('| `JER.competencia` | Elementos'));
  assert.ok(filaCompetencia, 'falta la fila de JER.competencia');
  assert.ok(filaCompetencia.includes('>20 → 3'), 'la fila sigue con la banda calibrada');
  assert.ok(!filaCompetencia.includes('21–30'), 'la fila sigue teniendo el tramo calibrado');
  const filaCta = documento.split('\n').find((l) => l.startsWith('| `JER.cta_dominante` | El CTA'));
  assert.ok(filaCta && filaCta.includes('sin control con texto en el primer viewport → 3'));
});

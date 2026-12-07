// La fachada de banco de imágenes ya no vale.
//
// Desde el alt no se sabe si el cartel del local está en otro idioma ni de qué
// país es la matrícula; la última página publicada enseñó un garaje de Ontario
// con «RUST CHECK» debajo de un titular que decía Laureles. La sección del
// lugar usa una foto de detalle del oficio —herramientas, banco de trabajo,
// motor, llantas—, que no delata país.
//
// Cuando el cliente aporte su propia foto de fachada se usará esa; hoy no hay
// carga de fotos del cliente, así que solo se deja el hueco previsto.

import assert from 'node:assert/strict';
import test from 'node:test';

import { construirPlan, oficioDe, planDeFotos } from '../lib/fotos.mjs';

const FACHADA = /exterior|storefront|shop front|front door|building|fachada|facade/i;

const ENCARGOS = [
  { tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
  { tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
  { tipo: 'clínica dental', ciudad: 'Cali', pais: 'Colombia' },
  { tipo: 'despacho de abogados', ciudad: 'Bogotá', pais: 'Colombia' },
  { tipo: 'panadería', ciudad: 'Pereira', pais: 'Colombia' },
  { tipo: 'servicios de jardinería', ciudad: 'Manizales', pais: 'Colombia' },
];

for (const negocio of ENCARGOS) {
  test(`${negocio.tipo}: la sección del lugar pide detalle del oficio y nunca una fachada`, () => {
    const plan = construirPlan({ sector: negocio.tipo, ciudad: negocio.ciudad, pais: negocio.pais });
    const ciudad = plan.find((paso) => paso.seccion === 'ciudad');
    assert.ok(ciudad, 'no hay sección de lugar');
    assert.ok(ciudad.cadena.length >= 1);
    for (const consulta of ciudad.cadena) {
      assert.doesNotMatch(consulta, FACHADA, `la consulta «${consulta}» pide una fachada`);
    }
    // Pide el detalle del oficio —herramientas, banco, instrumental—, que es lo
    // que la tabla declara para cada sector.
    const oficio = oficioDe(negocio.tipo);
    assert.equal(
      ciudad.cadena[0],
      oficio.detalle.toLowerCase(),
      `la cadena del lugar no arranca en el detalle del oficio: ${ciudad.cadena.join(' | ')}`
    );
  });
}

test('el plan del taller usa el detalle del oficio para el lugar', () => {
  const plan = planDeFotos({ negocio: { tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' } });
  const ciudad = plan.find((paso) => paso.seccion === 'ciudad');
  assert.ok(
    ciudad.cadena.some((consulta) => /tool|workbench/i.test(consulta)),
    `no pide herramientas: ${ciudad.cadena.join(' | ')}`
  );
});

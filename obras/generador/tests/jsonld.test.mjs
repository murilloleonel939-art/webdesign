// El tipo de schema.org sale del brief, no de una constante.
//
// Antes toda página se anunciaba como LegalService aunque el negocio fuera una
// clínica dental. Lo que se comprueba aquí es que el tipo lo decida lo que el
// cliente declaró —o `negocio.tipo_esquema`, si viene— y que sin pistas el
// resultado sea el genérico de servicios, nunca uno de un sector ajeno.

import test from 'node:test';
import assert from 'node:assert/strict';

import { construirJsonLd, tipoDeEsquema, TIPO_POR_DEFECTO } from '../lib/jsonld.mjs';

const brief = (negocio) => ({
  negocio: { nombre: 'Negocio de prueba', ...negocio },
  contacto: {},
  areas: [],
  seo: {},
});

test('un despacho de abogados sí es LegalService: lo pidió el brief', () => {
  assert.equal(tipoDeEsquema({ tipo: 'despacho de abogados' }), 'LegalService');
  assert.equal(construirJsonLd(brief({ tipo: 'despacho de abogados' }))['@type'], 'LegalService');
});

test('una clínica dental no se anuncia como despacho', () => {
  assert.equal(tipoDeEsquema({ tipo: 'clínica dental' }), 'Dentist');
  assert.equal(tipoDeEsquema({ tipo: 'odontología' }), 'Dentist');
});

test('una agencia de diseño cae en el tipo genérico de servicios', () => {
  assert.equal(tipoDeEsquema({ tipo: 'agencia de diseño web' }), TIPO_POR_DEFECTO);
  assert.equal(TIPO_POR_DEFECTO, 'ProfessionalService');
});

test('"despacho contable" no se confunde con un despacho de abogados', () => {
  assert.equal(tipoDeEsquema({ tipo: 'despacho contable' }), 'AccountingService');
  assert.equal(tipoDeEsquema({ tipo: 'contadores públicos' }), 'AccountingService');
});

test('negocio.tipo_esquema manda sobre lo que se deduce del tipo', () => {
  assert.equal(tipoDeEsquema({ tipo: 'clínica dental', tipo_esquema: 'Dentist' }), 'Dentist');
  assert.equal(tipoDeEsquema({ tipo: 'agencia', tipo_esquema: 'AdvertisingAgency' }), 'AdvertisingAgency');
  // Un valor que no parece un tipo de schema.org se ignora en vez de imprimirse.
  assert.equal(tipoDeEsquema({ tipo: 'clínica dental', tipo_esquema: '<script>' }), 'Dentist');
  assert.equal(tipoDeEsquema({ tipo: 'clínica dental', tipo_esquema: '' }), 'Dentist');
});

test('sin tipo declarado quedan el genérico de servicios, nunca uno ajeno', () => {
  assert.equal(tipoDeEsquema({}), TIPO_POR_DEFECTO);
  assert.equal(tipoDeEsquema({ nombre: 'Taller Mínimo' }), TIPO_POR_DEFECTO);
  assert.equal(construirJsonLd(brief({})).name, 'Negocio de prueba');
});

test('el tipo se decide por el nombre cuando no hay tipo', () => {
  assert.equal(tipoDeEsquema({ nombre: 'Clínica Dental del Norte' }), 'Dentist');
});

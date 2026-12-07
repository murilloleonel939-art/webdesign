// Auditoría de testimonios de ejemplo.
//
// La auditoría ya no rechaza un testimonio por serlo: acepta los que están
// marcados `origen: "ejemplo"` y hablan de la experiencia. Lo que sigue
// rechazando es la métrica disfrazada de reseña —«hace 3 años», «un 40 % más
// rápido»— y el testimonio que no declara de dónde sale.

import assert from 'node:assert/strict';
import test from 'node:test';

import { auditarContenido } from '../lib/auditoria.mjs';

const base = {
  propuesta: { titular: 'El carro hace un ruido y nadie te dice qué es.' },
  areas: [{ titulo: 'Mantenimiento', problema: 'Se revisa antes de cobrar.' }],
  seo: { titulo: 'Taller mecánico en Medellín', descripcion: 'Mantenimiento y diagnóstico.' },
};

const conTestimonios = (testimonios) => ({ ...base, testimonios });

const LIMPIO = [
  {
    texto: 'Me explicaron qué tenía el carro antes de cobrarme nada.',
    autor: 'Marcela R.',
    detalle: 'Mantenimiento, Laureles',
    origen: 'ejemplo',
  },
  {
    texto: 'Llamé porque no arrancaba y me dijeron qué hacer antes de mandar la grúa.',
    autor: 'Julián O.',
    detalle: 'Diagnóstico, Belén',
    origen: 'ejemplo',
  },
  {
    texto: 'Entregaron las piezas viejas y explicaron cuál se cambió y por qué.',
    autor: 'Sandra P.',
    detalle: 'Frenos, Envigado',
    origen: 'ejemplo',
  },
];

test('acepta tres testimonios de ejemplo que hablan de la experiencia', () => {
  const r = auditarContenido(conTestimonios(LIMPIO), { mensajesCliente: [] });
  assert.equal(r.ok, true, JSON.stringify(r.motivos));
});

test('rechaza un testimonio sin origen declarado', () => {
  const sinOrigen = LIMPIO.map((t, i) => (i === 1 ? { ...t, origen: null } : t));
  const r = auditarContenido(conTestimonios(sinOrigen), { mensajesCliente: [] });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.some((m) => m.ruta === 'testimonios[1]' && /origen/.test(m.motivo)), JSON.stringify(r.motivos));
});

test('rechaza un testimonio con años', () => {
  const conAnios = LIMPIO.map((t, i) => (i === 0 ? { ...t, texto: 'Llevo con ellos hace 3 años y nunca fallan.' } : t));
  const r = auditarContenido(conTestimonios(conAnios), { mensajesCliente: [] });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.some((m) => /cifra|año/i.test(m.motivo)), JSON.stringify(r.motivos));
});

test('rechaza un testimonio con porcentajes o superlativos', () => {
  const conPorcentaje = LIMPIO.map((t, i) =>
    i === 2 ? { ...t, texto: 'Quedó un 40 % más rápido y son los mejores del barrio.' } : t
  );
  const r = auditarContenido(conTestimonios(conPorcentaje), { mensajesCliente: [] });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.length >= 1, JSON.stringify(r.motivos));
});

test('un testimonio declarado "dicho" que el cliente no escribió se rechaza', () => {
  const inventadoComoDicho = LIMPIO.map((t, i) => (i === 0 ? { ...t, origen: 'dicho' } : t));
  const r = auditarContenido(conTestimonios(inventadoComoDicho), { mensajesCliente: ['tengo un taller'] });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.some((m) => /no escribió/.test(m.motivo)), JSON.stringify(r.motivos));
});

test('un testimonio dicho por el cliente, con su cifra, se acepta', () => {
  const texto = 'Llevo 4 años trayendo el carro y siempre me explican antes de cobrar.';
  const dictado = LIMPIO.map((t, i) => (i === 0 ? { ...t, texto, origen: 'dicho' } : t));
  const r = auditarContenido(conTestimonios(dictado), { mensajesCliente: [`Mi testimonio: ${texto}`] });
  assert.equal(r.ok, true, JSON.stringify(r.motivos));
});

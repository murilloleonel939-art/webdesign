// Una página de error de Chromium no es una página: medirla y puntuarla da una
// nota alta de una pantalla que no existe. El predicado es puro y se prueba con
// los valores reales que produce el navegador.

import test from 'node:test';
import assert from 'node:assert/strict';

import { esPaginaDeError } from '../lib/pagina-error.mjs';

test('chrome-error://chromewebdata/ es una página de error', () => {
  const r = esPaginaDeError({
    urlFinal: 'chrome-error://chromewebdata/',
    medidas: { palabras_primer_viewport: 0 },
  });
  assert.equal(r.esError, true);
  assert.match(r.motivo, /chrome-error/);
});

test('about:blank es una página de error', () => {
  const r = esPaginaDeError({
    urlFinal: 'about:blank',
    medidas: { palabras_primer_viewport: 0 },
  });
  assert.equal(r.esError, true);
  assert.match(r.motivo, /about/);
});

test('data: es una página de error', () => {
  const r = esPaginaDeError({
    urlFinal: 'data:text/html,<p>hola</p>',
    medidas: { palabras_primer_viewport: 1 },
  });
  assert.equal(r.esError, true);
  assert.match(r.motivo, /data/);
});

test('una URL normal con palabras no es una página de error', () => {
  const r = esPaginaDeError({
    urlFinal: 'https://ejemplo.com/',
    medidas: { palabras_primer_viewport: 72 },
  });
  assert.equal(r.esError, false);
  assert.equal(r.motivo, null);
});

test('una URL normal sin una sola palabra es una página de error', () => {
  const r = esPaginaDeError({
    urlFinal: 'https://ejemplo.com/',
    medidas: { palabras_primer_viewport: 0 },
  });
  assert.equal(r.esError, true);
  assert.match(r.motivo, /palabra/);
});

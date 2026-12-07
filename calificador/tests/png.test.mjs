import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { esPng, escribirPng, leerPng, reducirPng } from '../lib/png.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

// PNG mínimo generado a mano: 2x2, rojo / verde / azul / blanco.
function pngDeColores() {
  const ancho = 2;
  const alto = 2;
  const pixeles = new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 255, 255, 255, 255, 255, 255,
  ]);
  return { png: escribirPng({ ancho, alto, pixeles }), ancho, alto, pixeles };
}

test('esPng: distingue PNG de cualquier otro buffer', () => {
  const { png } = pngDeColores();
  assert.equal(esPng(png), true);
  assert.equal(esPng(Buffer.from('no soy un png')), false);
  assert.equal(esPng(null), false);
});

test('leerPng/escribirPng: ida y vuelta con los mismos píxeles', () => {
  const { png, ancho, alto, pixeles } = pngDeColores();
  const leido = leerPng(png);
  assert.equal(leido.ancho, ancho);
  assert.equal(leido.alto, alto);
  assert.deepEqual(Array.from(leido.pixeles), Array.from(pixeles));
});

test('leerPng: lee un PNG real de Chromium y devuelve los píxeles en RGBA', () => {
  const ruta = path.join(AQUI, 'fixtures', 'imagen-50x50.png');
  assert.ok(fs.existsSync(ruta), `falta ${ruta}`);
  const leido = leerPng(fs.readFileSync(ruta));
  assert.ok(leido, 'no pudo leer el PNG del fixture');
  assert.equal(leido.ancho, 50);
  assert.equal(leido.alto, 50);
  assert.equal(leido.pixeles.length, 50 * 50 * 4);
});

test('reducirPng: una imagen que cabe no se toca', () => {
  const { png } = pngDeColores();
  const resultado = reducirPng(png, 100);
  assert.equal(resultado.factor, 1);
  assert.equal(resultado.png, png);
});

test('reducirPng: reduce hasta caber y mantiene la proporción', () => {
  const { png } = pngDeColores();
  const resultado = reducirPng(png, 1);
  assert.ok(resultado.factor >= 2);
  assert.ok(resultado.ancho <= 1);
  assert.ok(resultado.alto <= 1);
  const leido = leerPng(resultado.png);
  assert.equal(leido.ancho, resultado.ancho);
  assert.equal(leido.alto, resultado.alto);
});

test('reducirPng: la imagen reducida conserva el color medio', () => {
  const ancho = 4;
  const alto = 4;
  const pixeles = new Uint8Array(ancho * alto * 4);
  for (let i = 0; i < ancho * alto; i += 1) {
    pixeles[i * 4] = 200;
    pixeles[i * 4 + 1] = 100;
    pixeles[i * 4 + 2] = 50;
    pixeles[i * 4 + 3] = 255;
  }
  const png = escribirPng({ ancho, alto, pixeles });
  const resultado = reducirPng(png, 2);
  const leido = leerPng(resultado.png);
  assert.equal(leido.ancho, 2);
  assert.equal(leido.alto, 2);
  assert.deepEqual(Array.from(leido.pixeles.slice(0, 4)), [200, 100, 50, 255]);
});

test('reducirPng: un buffer que no es PNG devuelve null, no revienta', () => {
  assert.equal(reducirPng(Buffer.from('hola')), null);
  assert.equal(reducirPng(null), null);
});

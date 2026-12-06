import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsearColor,
  mezclarSobre,
  luminancia,
  ratioContraste,
  nivelWCAG,
} from '../lib/color.mjs';

const blanco = parsearColor('#ffffff');
const negro = parsearColor('#000000');

test('blanco sobre negro da exactamente 21:1', () => {
  assert.equal(ratioContraste(blanco, negro), 21);
  assert.equal(ratioContraste(negro, blanco), 21);
});

test('#777777 sobre blanco da ≈ 4.48 (borde de AA)', () => {
  const gris = parsearColor('#777777');
  const ratio = ratioContraste(gris, blanco);
  assert.ok(Math.abs(ratio - 4.48) < 0.005, `ratio inesperado: ${ratio}`);
  assert.equal(Math.round(ratio * 100) / 100, 4.48);
  // 4.4776 es MENOS que 4.5: se muestra como 4.48 pero no alcanza AA.
  // El medidor clasifica con el ratio exacto, no con el redondeado.
  assert.equal(nivelWCAG(ratio), 'falla');
});

test('azul sobre azul oscuro bajo falla AA', () => {
  const azul = parsearColor('#1a1a6e');
  const fondo = parsearColor('#1e1e78');
  const ratio = ratioContraste(azul, fondo);
  assert.ok(ratio < 4.5, `esperaba ratio < 4.5, obtuve ${ratio}`);
  assert.equal(nivelWCAG(ratio), 'falla');
});

test('niveles en los umbrales exactos: 7 → AAA, 4.5 → AA, 4.49 → falla', () => {
  assert.equal(nivelWCAG(7), 'AAA');
  assert.equal(nivelWCAG(6.99), 'AA');
  assert.equal(nivelWCAG(4.5), 'AA');
  assert.equal(nivelWCAG(4.49), 'falla');
});

test('parsearColor entiende rgb, rgba, hex corto, hex con alfa y transparent', () => {
  assert.deepEqual(parsearColor('rgb(255, 255, 255)'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parsearColor('rgba(0, 0, 0, 0.5)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(parsearColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parsearColor('#00000080'), { r: 0, g: 0, b: 0, a: 128 / 255 });
  assert.equal(parsearColor('transparent').a, 0);
  assert.equal(parsearColor('nope'), null);
});

test('mezclarSobre compone alfa sobre el fondo (gris 50% sobre blanco)', () => {
  const medio = { r: 0, g: 0, b: 0, a: 0.5 };
  const resultado = mezclarSobre(medio, blanco);
  assert.equal(Math.round(resultado.r), 128);
  assert.equal(resultado.a, 1);
});

test('luminancia del blanco es 1 y la del negro es 0', () => {
  assert.equal(luminancia(blanco), 1);
  assert.equal(luminancia(negro), 0);
});

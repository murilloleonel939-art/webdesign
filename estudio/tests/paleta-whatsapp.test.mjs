// El kit de la corrida real que publicó `taller-el-progreso-4` traía el verde
// del botón flotante como *fondo* (`#25d366`) y el rojo de una banda como
// secundario: la página salió con fondo verde y bandas rojas. El juez lo dijo
// sin rodeos: «el contraste verde sobre rojo y las fotos de stock le restan
// credibilidad». Técnica 9.1, comercial 5.3, no apta.
//
// Un color de la marca del widget no puede pintar ni el papel, ni la banda, ni
// el acento. Si no queda un papel honesto, la estructura se queda con su paleta.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cssDelKit } from '../lib/obra.mjs';

const AQUI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const COLOR = path.join(AQUI, '..', 'calificador', 'lib', 'color.mjs');
const { parsearColor, luminancia } = await import(COLOR);

// Tal cual salió en la corrida 4 de grupopremium.com.co: sin acento, papel verde
// de WhatsApp y secundario rojo.
const KIT_CORRIDA_4 = {
  colores: {
    fondo: '#25d366',
    fondo_secundario: '#d4142a',
    acento: null,
    texto: '#454545',
  },
  tipografia: { titular: '"Inter", sans-serif', texto: '"Inter", sans-serif' },
  forma: { radio_mas_usado: '4px' },
};

// El mismo kit, pero con la prueba de área que lo haría legítimo.
const KIT_VERDE_DE_VERDAD = {
  colores: {
    fondo: '#25d366',
    fondo_area_px: 1_200_000,
    area_documento: 1_296_000,
    fondo_secundario: '#d4142a',
    acento: null,
    texto: '#0b3d18',
  },
};

const VERDES = ['#25d366', '#08b91e', '#128c7e', '#075e54', '#34b7f1', '#ece5dd'];

function tokens(css) {
  const bloque = css.slice(css.indexOf(':root'));
  const salida = {};
  for (const linea of bloque.split('\n')) {
    const m = linea.match(/^\s*(--[a-z0-9-]+):\s*([^;]+);/i);
    if (m) salida[m[1]] = m[2].trim();
  }
  return salida;
}

test('el kit de la corrida 4 ya no pinta la página de verde', () => {
  const css = cssDelKit(KIT_CORRIDA_4);
  const t = tokens(css);
  for (const [token, valor] of Object.entries(t)) {
    assert.ok(
      !VERDES.includes(String(valor).toLowerCase()),
      `${token} quedó con el verde de WhatsApp (${valor})`
    );
  }
});

test('el kit de la corrida 4 deja constancia del papel descartado', () => {
  const css = cssDelKit(KIT_CORRIDA_4);
  assert.match(css.slice(0, css.indexOf(':root')), /papel: #25d366 descartado/i);
});

test('sin papel honesto la estructura conserva su propio fondo', () => {
  const t = tokens(cssDelKit(KIT_CORRIDA_4));
  assert.equal(t['--papel'], undefined, `la estructura no debe recibir papel: ${t['--papel']}`);
  assert.equal(t['--papel-b'], undefined);
});

test('el rojo de la marca sigue siendo la banda, no se pierde', () => {
  const t = tokens(cssDelKit(KIT_CORRIDA_4));
  assert.equal((t['--superficie-oscura'] || '').toLowerCase(), '#d4142a');
  assert.ok(luminancia(parsearColor(t['--superficie-oscura'])) <= 0.25);
});

test('un sitio que de verdad es verde sí conserva su fondo, con área que lo pruebe', () => {
  const t = tokens(cssDelKit(KIT_VERDE_DE_VERDAD));
  assert.equal((t['--papel'] || '').toLowerCase(), '#25d366');
});

// A y B: la paleta del kit separa texto de superficie y no confunde el verde de
// WhatsApp con el color de marca.
//
// El kit de estos tests es el de la corrida real que publicó
// `taller-el-progreso-2`: fondo casi blanco, secundario azul, texto gris medio
// (#737373) y el verde de marca de WhatsApp como "acento".

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { acentoDePagina, cssDelKit } from '../lib/obra.mjs';

const AQUI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const COLOR = path.join(AQUI, '..', 'calificador', 'lib', 'color.mjs');
const { parsearColor, luminancia, ratioContraste } = await import(COLOR);

export const KIT_REAL = {
  colores: {
    fondo: '#f8fafc',
    fondo_secundario: '#1d4ed8',
    acento: '#25d366',
    texto: '#737373',
  },
  tipografia: { titular: '"Bricolage Grotesque", sans-serif', texto: '"Instrument Sans", sans-serif' },
  forma: { radio_mas_usado: '4px' },
};

// Los tokens del bloque `:root` que emite el kit, como objeto.
function tokens(css) {
  const bloque = css.slice(css.indexOf(':root'));
  const salida = {};
  for (const linea of bloque.split('\n')) {
    const m = linea.match(/^\s*(--[a-z0-9-]+):\s*([^;]+);/i);
    if (m) salida[m[1]] = m[2].trim();
  }
  return salida;
}

const lum = (hex) => luminancia(parsearColor(hex));
const ratio = (a, b) => ratioContraste(parsearColor(a), parsearColor(b));

// --- A: superficie oscura -----------------------------------------------

test('A: la superficie oscura existe y no es un gris intermedio', () => {
  const t = tokens(cssDelKit(KIT_REAL));
  assert.ok(t['--superficie-oscura'], 'falta el token de superficie oscura');
  const l = lum(t['--superficie-oscura']);
  assert.ok(l <= 0.25, `la superficie tiene luminancia ${l.toFixed(3)}, hace falta ≤ 0.25`);
});

test('A: el texto del cuerpo alcanza AA contra el papel', () => {
  const t = tokens(cssDelKit(KIT_REAL));
  const r = ratio(t['--tinta'], t['--papel']);
  assert.ok(r >= 4.5, `tinta/papel da ${r.toFixed(2)}:1, hace falta 4.5`);
});

test('A: el texto sobre la superficie oscura alcanza AA', () => {
  const t = tokens(cssDelKit(KIT_REAL));
  const r = ratio(t['--papel'], t['--superficie-oscura']);
  assert.ok(r >= 4.5, `papel/superficie da ${r.toFixed(2)}:1, hace falta 4.5`);
});

test('A: el gris del texto no se convierte en fondo de ninguna superficie', () => {
  const t = tokens(cssDelKit(KIT_REAL));
  const fondos = ['--papel', '--papel-b', '--superficie-oscura'].map((k) => (t[k] || '').toLowerCase());
  assert.ok(!fondos.includes('#737373'), `#737373 quedó como fondo: ${fondos.join(', ')}`);
});

test('A: con un secundario claro se oscurece el acento', () => {
  const t = tokens(
    cssDelKit({
      colores: { fondo: '#ffffff', fondo_secundario: '#e5e7eb', acento: '#c4471f', texto: '#222222' },
    })
  );
  const superficie = t['--superficie-oscura'];
  assert.notEqual(superficie.toLowerCase(), '#e5e7eb', 'un secundario claro no sirve de banda');
  assert.ok(lum(superficie) <= 0.25, `la superficie derivada da ${lum(superficie).toFixed(3)}`);
});

test('A: sin secundario ni acento la superficie es una tinta oscura, no el gris del texto', () => {
  const t = tokens(
    cssDelKit({ colores: { fondo: '#f8fafc', fondo_secundario: null, acento: null, texto: '#737373' } })
  );
  const superficie = t['--superficie-oscura'].toLowerCase();
  assert.notEqual(superficie, '#737373');
  assert.ok(lum(superficie) <= 0.25, `la tinta derivada da ${lum(superficie).toFixed(3)}`);
  assert.ok(ratio('#f8fafc', superficie) >= 4.5, 'el texto claro tiene que leerse sobre esa tinta');
});

// --- B: acento honesto ---------------------------------------------------

test('B: el verde de WhatsApp no se usa como acento de la página', () => {
  const t = tokens(cssDelKit(KIT_REAL));
  const acento = (t['--acento'] || '').toLowerCase();
  assert.notEqual(acento, '#25d366', 'el verde del botón flotante no puede pintar la página');
  assert.notEqual((t['--amarillo'] || '').toLowerCase(), '#25d366');
  assert.ok(t['--acento'], 'tiene que haber un acento de página');
});

test('B: con acento declarado de marca se respeta tal cual', () => {
  const t = tokens(
    cssDelKit({
      colores: { fondo: '#f8fafc', fondo_secundario: '#1d4ed8', acento: '#c4471f', texto: '#333333', acento_origen: 'marca' },
    })
  );
  assert.equal((t['--acento'] || '').toLowerCase(), '#c4471f');
});

test('B: un kit viejo sin acento_origen tampoco se traga el verde', () => {
  // Los informes ya generados no traen el campo: la comprobación por color es
  // la que manda cuando no hay declaración.
  const t = tokens(
    cssDelKit({ colores: { fondo: '#ffffff', fondo_secundario: '#111827', acento: '#08b91e', texto: '#333333' } })
  );
  assert.notEqual((t['--acento'] || '').toLowerCase(), '#08b91e');
});

test('B: las estructuras pintan las bandas con la superficie oscura, no con la tinta', () => {
  const GENERADOR = path.join(AQUI, '..', 'obras', 'generador');
  const estructuras = ['banda-fotografica', 'bloques-duros', 'editorial-asimetrica'];
  for (const estructura of estructuras) {
    const css = fs.readFileSync(path.join(GENERADOR, 'estructuras', estructura, 'estilos.css'), 'utf8');
    assert.match(
      css,
      /--superficie-oscura:/,
      `${estructura} no declara --superficie-oscura`
    );
    assert.doesNotMatch(
      css,
      /background:\s*var\(--tinta\)/,
      `${estructura} sigue pintando una banda con --tinta`
    );
  }
});

test('A: la franja de pruebas pinta con la superficie oscura y se lee', () => {
  const GENERADOR = path.join(AQUI, '..', 'obras', 'generador');
  const css = fs.readFileSync(
    path.join(GENERADOR, 'estructuras', 'banda-fotografica', 'estilos.css'),
    'utf8'
  );
  const regla = css.match(/\.pruebas-b\s*\{[^}]*\}/);
  assert.ok(regla, 'no encuentro la regla .pruebas-b');
  assert.match(regla[0], /background:\s*var\(--superficie-oscura\)/);
  assert.doesNotMatch(regla[0], /background:\s*var\(--tinta/);

  // El texto que va encima lo pone el kit en `--papel-b`: tiene que ser claro.
  const t = tokens(cssDelKit(KIT_REAL));
  const r = ratio(t['--papel-b'], t['--superficie-oscura']);
  assert.ok(r >= 4.5, `papel-b/superficie da ${r.toFixed(2)}:1`);
});

// --- C: el acento no se confunde con la banda -----------------------------
//
// Con el kit real el acento declarado se descarta por ser el verde de WhatsApp y
// cae al secundario... que es la misma superficie oscura. El botón de una banda
// quedaba del mismo azul que la banda. La marca no se toca si se puede oscurecer
// la banda; solo si la banda ya no puede bajar más se aclara el acento.

const KIT_MARCA_OSCURO = {
  colores: { fondo: '#f8fafc', fondo_secundario: '#e2e8f0', acento: '#0f766e', texto: '#334155' },
};

const KIT_SIN_ACENTO = {
  colores: { fondo: '#f8fafc', fondo_secundario: '#1d4ed8', acento: null, texto: '#737373' },
};

// Tono en grados, de la rueda HSL, calculado aquí y no con el módulo que se
// prueba: la comprobación tiene que ser independiente.
function tonoDe(hex) {
  const { r, g, b } = parsearColor(hex);
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  if (!d) return null;
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return h * 360;
}

const distanciaDeTono = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const CASOS = [
  ['kit real publicado', KIT_REAL],
  ['acento de marca oscuro', KIT_MARCA_OSCURO],
  ['sin acento', KIT_SIN_ACENTO],
];

test('C: acento y banda oscura no quedan con el mismo valor', () => {
  for (const [nombre, kit] of CASOS) {
    const t = tokens(cssDelKit(kit));
    const acento = (t['--acento'] || '').toLowerCase();
    const banda = (t['--superficie-oscura'] || '').toLowerCase();
    assert.ok(banda, `${nombre}: falta la banda`);
    if (!acento) continue; // sin acento de página no hay nada que separar
    assert.notEqual(acento, banda, `${nombre}: acento y banda son el mismo color (${banda})`);
  }
});

test('C: el acento se distingue de la banda con al menos 3:1', () => {
  for (const [nombre, kit] of CASOS) {
    const t = tokens(cssDelKit(kit));
    if (!t['--acento']) continue;
    const r = ratio(t['--acento'], t['--superficie-oscura']);
    assert.ok(r >= 3, `${nombre}: acento/banda da ${r.toFixed(2)}:1, hace falta 3`);
  }
});

test('C: con el kit real la banda sigue siendo oscura y el texto se lee', () => {
  const t = tokens(cssDelKit(KIT_REAL));
  const banda = t['--superficie-oscura'];
  assert.ok(lum(banda) <= 0.25, `la banda quedó con luminancia ${lum(banda).toFixed(3)}`);
  assert.ok(ratio(t['--papel-b'], banda) >= 4.5, `papel-b/banda da ${ratio(t['--papel-b'], banda).toFixed(2)}:1`);
  assert.ok(ratio(t['--papel'], banda) >= 4.5, `papel/banda da ${ratio(t['--papel'], banda).toFixed(2)}:1`);
});

test('C: el acento de marca no cambia de tono al separarlo de la banda', () => {
  for (const [nombre, kit] of CASOS) {
    const t = tokens(cssDelKit(kit));
    // El tono de partida es el del acento ya resuelto (el verde de WhatsApp se
    // descarta antes): la marca es la que pinta la página, no la declarada.
    const resuelto = acentoDePagina(kit.colores).acento;
    if (!t['--acento'] || !resuelto) continue;
    const antes = tonoDe(resuelto);
    const despues = tonoDe(t['--acento']);
    if (antes === null || despues === null) continue;
    assert.ok(
      distanciaDeTono(antes, despues) <= 4,
      `${nombre}: el tono pasó de ${antes.toFixed(1)}º a ${despues.toFixed(1)}º`
    );
  }
});

test('C: el comentario del CSS deja dicho qué se hizo y con qué ratio', () => {
  const css = cssDelKit(KIT_REAL);
  const cabecera = css.slice(0, css.indexOf(':root'));
  assert.match(cabecera, /acento\/banda/i, `la cabecera no habla de la separación: ${cabecera}`);
  assert.match(cabecera, /\d+(\.\d+)?:1/, `la cabecera no da el ratio: ${cabecera}`);
  assert.match(cabecera, /3:1/, `la cabecera no nombra el objetivo de 3:1: ${cabecera}`);
});

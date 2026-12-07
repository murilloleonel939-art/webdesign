// Contacto dicho por el cliente contra contacto de relleno.
//
// La página que se le enseña al cliente es un prototipo: los datos de contacto
// (botón flotante, redes, teléfono, correo, mapa) tienen que verse igual que en
// la página final, pero solo llevan a algún sitio cuando el cliente los dio de
// verdad. Lo que el sistema añadió para que la página no saliera vacía se
// imprime con la misma clase, el mismo icono y la misma posición, sin destino.
//
// Se prueban las tres estructuras: el defecto es del criterio, no de una.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ErrorDeBrief, validarBrief } from '../lib/brief.mjs';
import { dimensionesDeFotos } from '../lib/fotos.mjs';
import { documento } from '../generar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

// La clase que da el aspecto del icono de red en cada estructura.
const CLASE_RED = {
  'editorial-asimetrica': 'pie__red',
  'banda-fotografica': 'pie-b__red',
  'bloques-duros': 'pie-c__red',
};

const crudo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'briefs', 'abogados-bogota.json'), 'utf8'));

const DICHO = {
  telefono: 'dicho',
  whatsapp: 'dicho',
  email: 'dicho',
  maps: 'dicho',
  redes: 'dicho',
};
const INVENTADO = {
  telefono: 'inventado',
  whatsapp: 'inventado',
  email: 'inventado',
  maps: 'inventado',
  redes: 'inventado',
};

// Contacto del brief de ejemplo sin ninguna declaración de origen.
const sinOrigen = ({ origen: _ignorado, ...resto }) => resto;

const conContacto = (contacto) => validarBrief({ ...crudo, contacto }, 'prueba');

const validado = (origen, cambios = {}) =>
  conContacto({ ...sinOrigen(crudo.contacto), ...cambios, origen });

const renders = {};
for (const nombre of NOMBRES) {
  renders[nombre] = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
}

const dimensiones = dimensionesDeFotos(validarBrief(crudo), path.join(RAIZ, 'img'));

const htmlDe = (brief, nombre) => {
  const modulo = renders[nombre];
  const cuerpo = modulo.render(brief, { dimensiones, ancla: '#' }).cuerpo;
  return documento({ brief, estructura: modulo, cuerpo });
};

// Un elemento puede llevar los atributos en cualquier orden: se comprueba lo
// que importa (etiqueta, clase y aria-label), no el orden en que se escriben.
const tieneElemento = (html, etiqueta, clase, etiquetaAria) => {
  const patron = new RegExp(
    `<${etiqueta}\\b[^>]*class="${clase}"[^>]*aria-label="${etiquetaAria}"[^>]*>` +
      `|<${etiqueta}\\b[^>]*aria-label="${etiquetaAria}"[^>]*class="${clase}"[^>]*>`
  );
  return patron.test(html);
};

// ─── brief: el origen se declara, se valida y por defecto no enlaza ─────────

test('sin origen declarado cada dato de contacto se asume "inventado"', () => {
  const brief = conContacto(sinOrigen(crudo.contacto));
  assert.deepEqual(brief.contacto.origen, INVENTADO);
  for (const red of brief.contacto.redes) {
    assert.equal(red.origen, 'inventado', `la red ${red.red} quedó sin origen inventado`);
  }
});

test('el origen se declara por campo y por red social', () => {
  const brief = validado({ ...INVENTADO, whatsapp: 'dicho', redes: 'dicho' }, {
    redes: [
      { red: 'instagram', url: 'https://instagram.com/ejemplo', origen: 'dicho' },
      { red: 'facebook', url: 'https://facebook.com/ejemplo' },
    ],
  });
  assert.equal(brief.contacto.origen.whatsapp, 'dicho');
  assert.equal(brief.contacto.origen.email, 'inventado');
  assert.equal(brief.contacto.redes[0].origen, 'dicho');
  assert.equal(brief.contacto.redes[1].origen, 'dicho', 'la red hereda el origen general');
});

test('un origen que no es "dicho" ni "inventado" se rechaza al validar', () => {
  assert.throws(
    () => conContacto({ ...sinOrigen(crudo.contacto), origen: { whatsapp: 'probable' } }),
    (error) => {
      assert.ok(error instanceof ErrorDeBrief, `no es ErrorDeBrief: ${error}`);
      assert.match(error.message, /origen/);
      assert.match(error.message, /probable/);
      return true;
    }
  );
});

// El dueño del producto cambió la regla: lo inventado se imprime como se
// imprimiría el dato real, plausible y del país del negocio. Lo que sigue igual
// es que no enlaza a ningún sitio.
test('un número inventado es plausible y un correo inventado lleva el dominio del negocio', () => {
  const brief = validado(INVENTADO);
  assert.match(brief.contacto.whatsapp, /^57\d{10}$/, brief.contacto.whatsapp);
  assert.match(brief.contacto.telefono_visible, /^\+57 \d{3} \d{3} \d{4}$/, brief.contacto.telefono_visible);
  assert.match(brief.contacto.telefono_enlace, /^\+\d{11,13}$/, brief.contacto.telefono_enlace);
  assert.match(brief.contacto.email, /@/, brief.contacto.email);
  assert.doesNotMatch(brief.contacto.email, /ejemplo\.com/i);
});

test('un número dicho por el cliente se conserva tal cual', () => {
  const brief = validado(DICHO);
  assert.equal(brief.contacto.telefono, '+57 601 508 1120');
  assert.equal(brief.contacto.whatsapp, '573001234567');
  assert.equal(brief.contacto.email, 'hola@berrocalysierra.com');
});

// ─── render: las tres estructuras, inventado ────────────────────────────────

for (const nombre of NOMBRES) {
  test(`${nombre}: con contacto inventado el HTML no enlaza a ningún sitio`, () => {
    const html = htmlDe(validado(INVENTADO), nombre);

    assert.ok(!html.includes('wa.me/'), 'aparece un enlace de WhatsApp inventado');
    assert.ok(!html.includes('mailto:'), 'aparece un enlace de correo inventado');
    assert.ok(!html.includes('tel:'), 'aparece un enlace de teléfono inventado');
    assert.ok(!html.includes('instagram.com/ejemplo'), 'aparece el perfil inventado de una red');
    assert.ok(!html.includes('google.com/maps'), 'aparece el mapa inventado');

    // Nada de «un enlace que envuelve el número».
    assert.doesNotMatch(
      html,
      /<a\b[^>]*>[^<]*(300 000 0000|3000000000)/,
      'el número inventado quedó dentro de un enlace'
    );
  });

  test(`${nombre}: con contacto inventado el botón y los iconos se ven igual`, () => {
    const html = htmlDe(validado(INVENTADO), nombre);
    const red = CLASE_RED[nombre];

    assert.ok(
      tieneElemento(html, 'span', 'wa-flotante', 'Escribir por WhatsApp'),
      'falta el span del botón flotante con su clase y su aria-label'
    );
    assert.ok(
      tieneElemento(html, 'span', red, 'instagram'),
      `falta el span del icono de instagram con la clase ${red}`
    );
    assert.ok(
      tieneElemento(html, 'span', red, 'facebook'),
      `falta el span del icono de facebook con la clase ${red}`
    );
    // El mismo dibujo: el SVG del botón sigue ahí dentro.
    assert.match(
      html,
      /<span[^>]*class="wa-flotante"[^>]*>\s*<svg/,
      'el botón flotante perdió su icono'
    );
  });

  test(`${nombre}: el número inventado visible es plausible, no un relleno`, () => {
    const brief = validado(INVENTADO);
    const html = htmlDe(brief, nombre);
    assert.ok(html.includes(brief.contacto.telefono_visible), 'no aparece el teléfono inventado');
    assert.doesNotMatch(html, /000\s*000\s*0000/, 'el teléfono sigue en ceros de maqueta');
    assert.ok(!html.includes('573001234567'), 'aparece el whatsapp de relleno tal cual');
  });

  // ─── render: dicho ────────────────────────────────────────────────────────

  test(`${nombre}: con contacto dicho todo enlaza sin prefijos duplicados`, () => {
    const html = htmlDe(validado(DICHO), nombre);

    assert.ok(html.includes('href="https://wa.me/573001234567"'), 'falta el enlace de WhatsApp');
    assert.ok(html.includes('href="tel:+576015081120"'), 'falta el enlace de teléfono');
    assert.ok(
      html.includes('href="mailto:hola@berrocalysierra.com"'),
      'falta el enlace de correo'
    );
    assert.ok(html.includes('href="https://instagram.com/ejemplo"'), 'falta el enlace de instagram');
    assert.ok(!html.includes('wa.me/https'), 'el enlace de WhatsApp repite el prefijo');
    assert.ok(!html.includes('tel:tel:'), 'el enlace de teléfono repite el prefijo');
    assert.ok(!html.includes('mailto:mailto:'), 'el enlace de correo repite el prefijo');

    assert.ok(
      tieneElemento(html, 'a', 'wa-flotante', 'Escribir por WhatsApp'),
      'el botón flotante no es un enlace cuando el número lo dio el cliente'
    );
  });

  // ─── render: mixto ────────────────────────────────────────────────────────

  test(`${nombre}: con whatsapp dicho y correo inventado solo enlaza el whatsapp`, () => {
    const brief = validado({ ...INVENTADO, whatsapp: 'dicho' });
    const html = htmlDe(brief, nombre);

    assert.ok(html.includes('href="https://wa.me/573001234567"'), 'el whatsapp dicho no enlaza');
    assert.ok(!html.includes('mailto:'), 'el correo inventado se enlazó igual');
    assert.ok(!html.includes('tel:'), 'el teléfono inventado se enlazó igual');
    assert.ok(html.includes(brief.contacto.email), 'el correo inventado no se imprime como texto');
  });
}

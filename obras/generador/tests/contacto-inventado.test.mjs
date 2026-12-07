// Contacto inventado: plausible y sin destino.
//
// El dueño del producto decidió que la página es una propuesta visual: los
// datos que el cliente no dio se inventan para que la página se vea como
// quedaría de verdad. Lo que no cambió es la línea que queda en pie: un dato
// inventado se imprime igual que uno real, pero no enlaza a ningún sitio.
//
// Y lo inventado tiene que sonar a un negocio de verdad: nada de
// «+57 300 000 0000», «contacto@ejemplo.com» ni «Calle 123», que es justo lo
// que hizo que la página pareciera una maqueta.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validarBrief } from '../lib/brief.mjs';
import { dimensionesDeFotos } from '../lib/fotos.mjs';
import { documento } from '../generar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const crudo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'briefs', 'abogados-bogota.json'), 'utf8'));

const INVENTADO = { telefono: 'inventado', whatsapp: 'inventado', email: 'inventado', maps: 'inventado', redes: 'inventado' };
const DICHO = { telefono: 'dicho', whatsapp: 'dicho', email: 'dicho', maps: 'dicho', redes: 'dicho' };

// Lo que escribe el modelo cuando rellena el contacto: plausible, del país del
// negocio, con barrio de la ciudad.
const CONTACTO_PLAUSIBLE = {
  telefono: '310 548 7726',
  whatsapp: '3105487726',
  email: 'contacto@berrocalysierra.com',
  direccion: 'Carrera 7 # 72-15, Chapinero',
  ciudad: 'Bogotá',
  maps: 'https://www.google.com/maps/search/?api=1&query=Carrera%207%20%2372-15',
};

const RELLENO = [
  /000\s*000\s*0000/,
  /0000000000/,
  /contacto@ejemplo\.com/i,
  /ejemplo\.com/i,
  /example\.com/i,
  /calle\s+123\b/i,
];

const conContacto = (contacto, origen = INVENTADO) =>
  validarBrief({ ...crudo, contacto: { ...contacto, origen } }, 'prueba');

const renders = {};
for (const nombre of NOMBRES) {
  renders[nombre] = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
}

const htmlDe = (brief, nombre) => {
  const modulo = renders[nombre];
  const dimensiones = dimensionesDeFotos(brief, path.join(RAIZ, 'img'));
  return documento({ brief, estructura: modulo, cuerpo: modulo.render(brief, { dimensiones, ancla: '#' }).cuerpo });
};

const enlacesQue = (html, texto) =>
  [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]).filter((a) => a.includes(texto));

// ─── brief: lo inventado es plausible ───────────────────────────────────────

test('el teléfono inventado lleva el indicativo del país y se lee con espacios', () => {
  const brief = conContacto(CONTACTO_PLAUSIBLE);
  assert.match(brief.contacto.whatsapp, /^573\d{9}$/, `whatsapp poco plausible: ${brief.contacto.whatsapp}`);
  assert.match(brief.contacto.telefono_visible, /^\+57 3\d{2} \d{3} \d{4}$/, brief.contacto.telefono_visible);
  // Lo inventado se imprime como se leería el número real, con su indicativo.
  assert.equal(brief.contacto.telefono, brief.contacto.telefono_visible);
});

test('un número inventado sin indicativo lo recibe, y no se imprime un marcador de relleno', () => {
  const brief = conContacto(CONTACTO_PLAUSIBLE);
  for (const patron of RELLENO) assert.doesNotMatch(brief.contacto.telefono_visible, patron);
  assert.notEqual(brief.contacto.whatsapp, '573000000000');
});

test('el relleno de maqueta se sustituye por datos plausibles', () => {
  const brief = conContacto({
    telefono: '+57 300 000 0000',
    whatsapp: '3000000000',
    email: 'contacto@ejemplo.com',
    direccion: 'Calle 123',
    ciudad: 'Bogotá',
  });
  assert.match(brief.contacto.whatsapp, /^573\d{9}$/, brief.contacto.whatsapp);
  assert.doesNotMatch(brief.contacto.email, /ejemplo\.com/i, brief.contacto.email);
  assert.doesNotMatch(brief.contacto.direccion, /calle\s+123/i, brief.contacto.direccion);
  assert.match(brief.contacto.direccion, /\d+.*#.*\d+/, `la dirección no parece una dirección: ${brief.contacto.direccion}`);
});

test('el correo inventado es coherente con el dominio del negocio', () => {
  const brief = conContacto({ ...CONTACTO_PLAUSIBLE, email: null });
  assert.match(brief.contacto.email, /^contacto@[a-z0-9.-]+\.(com|co|com\.co)$/, brief.contacto.email);
});

// ─── render: se ve, no enlaza ───────────────────────────────────────────────

for (const nombre of NOMBRES) {
  const brief = conContacto(CONTACTO_PLAUSIBLE);

  test(`${nombre}: el teléfono inventado se imprime y no queda dentro de un enlace`, () => {
    const html = htmlDe(brief, nombre);
    const numero = brief.contacto.telefono_visible;
    assert.ok(html.includes(numero), `no se imprime el número: ${numero}`);
    assert.deepEqual(enlacesQue(html, numero), [], 'el número inventado quedó en un enlace');
    assert.ok(!html.includes('tel:'), 'aparece un enlace tel: con un número inventado');
  });

  test(`${nombre}: el whatsapp inventado se imprime y no lleva a wa.me`, () => {
    const html = htmlDe(brief, nombre);
    assert.ok(html.includes(brief.contacto.whatsapp_visible), 'no se imprime el whatsapp');
    assert.ok(!html.includes('wa.me/'), 'aparece un enlace de WhatsApp inventado');
  });

  test(`${nombre}: la dirección inventada se imprime y no abre el mapa`, () => {
    const html = htmlDe(brief, nombre);
    assert.ok(html.includes(brief.contacto.direccion), 'no se imprime la dirección');
    assert.ok(!/href="[^"]*(maps|goo\.gl)/.test(html), 'la dirección inventada abrió el mapa');
  });

  test(`${nombre}: el correo inventado se imprime como texto y sin mailto:`, () => {
    const html = htmlDe(brief, nombre);
    assert.ok(html.includes(brief.contacto.email), 'no se imprime el correo del negocio');
    assert.ok(!html.includes('mailto:'), 'aparece un mailto: con un correo inventado');
  });

  test(`${nombre}: ningún marcador de relleno vuelve a la página`, () => {
    const html = htmlDe(brief, nombre);
    for (const patron of RELLENO) {
      assert.doesNotMatch(html, patron, `vuelve el marcador de maqueta: ${patron}`);
    }
  });

  test(`${nombre}: el número se ve junto al botón de la consulta`, () => {
    const html = htmlDe(brief, nombre);
    const corte = html.indexOf('id="consulta"');
    assert.ok(corte > 0, 'no hay consulta');
    const seccion = html.slice(corte, html.indexOf('</section>', corte));
    assert.ok(
      seccion.includes(brief.contacto.telefono_visible) || seccion.includes(brief.contacto.whatsapp_visible),
      'la sección de consulta no muestra el número'
    );
  });

  test(`${nombre}: con el número dicho sí enlaza`, () => {
    const dicho = conContacto({ ...CONTACTO_PLAUSIBLE, telefono_enlace: '+573105487726' }, DICHO);
    const html = htmlDe(dicho, nombre);
    assert.ok(html.includes('https://wa.me/573105487726'), 'el whatsapp dicho no enlaza');
  });
}

// ─── formulario sin correo ──────────────────────────────────────────────────

for (const nombre of NOMBRES) {
  test(`${nombre}: el formulario no pide correo y sí pide teléfono`, () => {
    const html = htmlDe(conContacto(CONTACTO_PLAUSIBLE), nombre);
    assert.ok(!html.includes('type="email"'), 'sigue el campo de correo');
    assert.ok(!html.includes('name="email"'), 'sigue el campo name="email"');
    assert.ok(html.includes('type="tel"'), 'falta el campo de teléfono');
    assert.ok(html.includes('name="telefono"'), 'falta name="telefono"');
  });
}

test('las redes inventadas se ven y no enlazan', () => {
  const brief = conContacto({ ...CONTACTO_PLAUSIBLE, redes: [] });
  assert.ok(brief.contacto.redes.length >= 1, 'no se inventó ningún perfil');
  for (const red of brief.contacto.redes) {
    assert.equal(red.origen, 'inventado');
    assert.match(red.url, /^https:\/\/(instagram|facebook)\.com\//);
  }
  for (const nombre of NOMBRES) {
    const html = htmlDe(brief, nombre);
    assert.ok(!html.includes(brief.contacto.redes[0].url), `${nombre}: el perfil inventado se enlazó`);
  }
});

test('un correo inventado de un dominio ajeno se rehace con el nombre del negocio', () => {
  const brief = conContacto({ ...CONTACTO_PLAUSIBLE, email: 'ventas@gmail.com' });
  assert.match(brief.contacto.email, /^contacto@berrocalsierra\.com\.co$/i, brief.contacto.email);
  assert.equal(brief.contacto.origen.email, 'inventado');
});

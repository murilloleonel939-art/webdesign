// Enlaces de contacto: el modelo puede devolver un enlace donde se espera un
// valor (o un valor donde se espera un enlace) y el render vuelve a anteponer el
// prefijo, con lo que sale «https://wa.me/https://wa.me/…» o «tel:tel:…».
//
// Se comprueban las dos capas por separado: el brief normaliza al entrar y el
// render limpia otra vez antes de construir el href, para que un brief sucio no
// llegue nunca al HTML.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ErrorDeBrief, validarBrief } from '../lib/brief.mjs';
import { dimensionesDeFotos } from '../lib/fotos.mjs';
import { esc } from '../lib/html.mjs';
import { documento } from '../generar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const crudo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'briefs', 'abogados-bogota.json'), 'utf8'));

const conContacto = (cambios) =>
  validarBrief({ ...crudo, contacto: { ...crudo.contacto, ...cambios } }, 'prueba');

const dimensiones = dimensionesDeFotos(validarBrief(crudo), path.join(RAIZ, 'img'));

const renders = {};
for (const nombre of NOMBRES) {
  renders[nombre] = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
}

const htmlDe = (brief, nombre) => {
  const modulo = renders[nombre];
  const cuerpo = modulo.render(brief, { dimensiones, ancla: '#' }).cuerpo;
  return documento({ brief, estructura: modulo, cuerpo });
};

// ─── brief: normalización al entrar ─────────────────────────────────────────

const CASOS = [
  ['https://wa.me/573001234567', 'un enlace completo'],
  ['+57 300 123 4567', 'un número con + y espacios'],
  ['(57) 300-123-4567', 'un número con paréntesis y guiones'],
  ['573001234567', 'un número suelto'],
];

for (const [entrada, caso] of CASOS) {
  test(`whatsapp: ${caso} se guarda como solo dígitos`, () => {
    const brief = conContacto({ whatsapp: entrada });
    assert.equal(brief.contacto.whatsapp, '573001234567');
    assert.equal(brief.contacto.whatsapp_enlace, 'https://wa.me/573001234567');
  });
}

test('whatsapp: menos de 8 dígitos se rechaza diciendo cuántos quedaron', () => {
  assert.throws(
    () => conContacto({ whatsapp: '123' }),
    (error) => {
      assert.ok(error instanceof ErrorDeBrief, `no es ErrorDeBrief: ${error}`);
      assert.match(error.message, /whatsapp/);
      assert.match(error.message, /llegaron 3/);
      return true;
    }
  );
});

test('telefono_enlace: un valor con "tel:" se guarda sin el prefijo', () => {
  const brief = conContacto({ telefono_enlace: 'tel:+57 300 123 4567' });
  assert.equal(brief.contacto.telefono_enlace, '+573001234567');
});

test('email: un valor con "mailto:" se guarda sin el prefijo', () => {
  const brief = conContacto({ email: 'mailto:hola@berrocalysierra.com' });
  assert.equal(brief.contacto.email, 'hola@berrocalysierra.com');
});

// ─── render: defensa final, con un brief ya validado y luego ensuciado ───────

for (const nombre of NOMBRES) {
  test(`${nombre}: el enlace de WhatsApp no repite el prefijo`, () => {
    const limpio = conContacto({ whatsapp: '573001234567' });
    const html = htmlDe(limpio, nombre);
    assert.ok(
      html.includes('href="https://wa.me/573001234567"'),
      'falta el enlace de WhatsApp con los dígitos del brief'
    );
    assert.ok(!html.includes('wa.me/https'), 'el href repite el enlace dentro del enlace');
  });

  test(`${nombre}: un whatsapp con enlace que llegue sucio se limpia en el render`, () => {
    const limpio = conContacto({ whatsapp: '573001234567' });
    const sucio = {
      ...limpio,
      contacto: { ...limpio.contacto, whatsapp: 'https://wa.me/573001234567' },
    };
    const html = htmlDe(sucio, nombre);
    assert.ok(html.includes('href="https://wa.me/573001234567"'));
    assert.ok(!html.includes('wa.me/https'), 'el render no quitó el enlace del número');
  });

  test(`${nombre}: un telefono_enlace con "tel:" no acaba en tel:tel:`, () => {
    const limpio = conContacto({ telefono_enlace: '+573001234567' });
    const sucio = {
      ...limpio,
      contacto: { ...limpio.contacto, telefono_enlace: 'tel:+57 300 123 4567' },
    };
    const html = htmlDe(sucio, nombre);
    assert.ok(html.includes('href="tel:+573001234567"'), 'falta el href de teléfono limpio');
    assert.ok(!html.includes('tel:tel:'), 'el href repite el prefijo tel:');
  });

  test(`${nombre}: un email con "mailto:" no acaba en mailto:mailto:`, () => {
    const limpio = conContacto({ email: 'hola@berrocalysierra.com' });
    const sucio = {
      ...limpio,
      contacto: { ...limpio.contacto, email: 'mailto:hola@berrocalysierra.com' },
    };
    const html = htmlDe(sucio, nombre);
    assert.ok(html.includes('href="mailto:hola@berrocalysierra.com"'));
    assert.ok(!html.includes('mailto:mailto:'), 'el href repite el prefijo mailto:');
  });

  test(`${nombre}: maps ya era un enlace y se imprime una sola vez`, () => {
    const brief = conContacto({});
    const html = htmlDe(brief, nombre);
    // El render no antepone nada a maps: se comprueba que sigue así. El `&` de
    // la URL va escapado en el atributo, como cualquier otro valor.
    assert.ok(html.includes(`href="${esc(brief.contacto.maps)}"`), 'maps perdió su enlace tal cual');
  });
}

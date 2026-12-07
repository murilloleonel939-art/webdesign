// El horario del negocio se ve.
//
// `contacto.horario` se edita en la pantalla del estudio y se guarda en el brief,
// pero ninguna de las tres estructuras lo imprimía: el juez lo pidió tres veces
// («no hay teléfono, horario ni dirección») y el cliente escribía el horario en
// el editor sin ver ningún resultado. Peor: el JSON-LD lo excluía a propósito.
//
// Aquí se fija lo contrario. El horario se imprime en el bloque de contacto y en
// el pie, con el mismo tratamiento que la dirección; si el brief no lo trae, no
// queda ni un hueco ni un rótulo suelto; y en el JSON-LD solo entra cuando se
// puede declarar sin inventarlo.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validarBrief } from '../lib/brief.mjs';
import { dimensionesDeFotos } from '../lib/fotos.mjs';
import { construirJsonLd, horasDeApertura } from '../lib/jsonld.mjs';
import { documento } from '../generar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const crudo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'briefs', 'abogados-bogota.json'), 'utf8'));

const HORARIO = 'Lunes a viernes de 8:00 a 18:00';

const conHorario = (valor) =>
  validarBrief({ ...crudo, contacto: { ...crudo.contacto, horario: valor } }, 'prueba');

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

// ─── brief: el horario entra tal cual, sin inventarlo ───────────────────────

test('el brief conserva el horario del cliente, recortado, y null si no viene', () => {
  assert.equal(conHorario(`  ${HORARIO}  `).contacto.horario, HORARIO);
  assert.equal(conHorario('').contacto.horario, null);
  assert.equal(conHorario(null).contacto.horario, null);
  assert.equal(validarBrief(crudo, 'prueba').contacto.horario, null);
});

// ─── render: aparece en el bloque de contacto y en el pie ──────────────────

for (const nombre of NOMBRES) {
  test(`${nombre}: con horario, el texto se lee en el contacto y en el pie`, () => {
    const html = htmlDe(conHorario(HORARIO), nombre);
    assert.ok(html.includes(HORARIO), `el horario no aparece en ${nombre}`);

    const pie = html.slice(html.indexOf('<footer'));
    assert.ok(pie.includes(HORARIO), `el horario no aparece en el pie de ${nombre}`);

    // El bloque de contacto (la sección de consulta o la columna de canales)
    // también lo lleva: no basta con esconderlo al final de la página.
    const contacto = html.includes('id="consulta"')
      ? html.slice(html.indexOf('id="consulta"'), html.indexOf('</section>', html.indexOf('id="consulta"')))
      : '';
    const veces = html.split(HORARIO).length - 1;
    assert.ok(veces >= 2, `el horario aparece ${veces} vez/veces en ${nombre}, se esperaba también en el bloque de contacto`);
    if (contacto) assert.ok(contacto.includes(HORARIO), `el horario no aparece en la sección de consulta de ${nombre}`);
  });

  test(`${nombre}: sin horario no queda ni hueco ni rótulo suelto`, () => {
    const sinHorario = htmlDe(conHorario(null), nombre);
    const base = htmlDe(validarBrief(crudo, 'prueba'), nombre);
    assert.equal(sinHorario, base, `${nombre}: un horario vacío cambia el HTML`);
    assert.ok(!/Horario\s*:/i.test(sinHorario), `${nombre}: quedó el rótulo del horario sin valor`);
  });
}

// ─── JSON-LD: solo lo que se puede declarar ────────────────────────────────

test('openingHours en formato schema.org cuando el horario se puede leer', () => {
  assert.equal(horasDeApertura('Lunes a viernes de 8:00 a 18:00'), 'Mo-Fr 08:00-18:00');
  assert.equal(horasDeApertura('Sábados de 9:00 a 13:00'), 'Sa 09:00-13:00');
  assert.equal(horasDeApertura('Lunes a viernes de 8:00 a 18:00; sábados de 9:00 a 13:00'), 'Mo-Fr 08:00-18:00, Sa 09:00-13:00');

  // Lo que no se puede leer no se declara: mejor sin dato que con uno inventado.
  for (const raro of ['siempre abierto', 'con cita previa', 'de lunes a cuando se pueda', '24 horas', '', null]) {
    assert.equal(horasDeApertura(raro), null, `«${raro}» no debería declararse`);
  }
});

test('el JSON-LD lleva openingHours solo si el horario es declarable', () => {
  const conHoras = construirJsonLd(conHorario(HORARIO));
  assert.equal(conHoras.openingHours, 'Mo-Fr 08:00-18:00');

  const sinHoras = construirJsonLd(conHorario('con cita previa'));
  assert.ok(!('openingHours' in sinHoras), 'no se declara un horario que no se entiende');

  assert.ok(!('openingHours' in construirJsonLd(validarBrief(crudo, 'prueba'))), 'sin horario no hay openingHours');
});

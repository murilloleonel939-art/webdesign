// Una landing no lleva menú.
//
// El estudio le dijo al cliente «una sola página, no una web con menú y secciones
// sueltas», y las tres propuestas salían con barra de navegación. El brief gana
// `navegacion`: con `sin_menu` la cabecera mantiene la marca y el botón de
// contacto y no imprime la lista de enlaces.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { validarBrief } from '../lib/brief.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const BRUTO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'briefs', 'abogados-bogota.json'), 'utf8'));

const conNavegacion = (navegacion) =>
  validarBrief(
    { ...BRUTO, navegacion, accion: { ...(BRUTO.accion || {}), texto: 'Pedir cita' } },
    'brief de prueba'
  );

const base = conNavegacion('con_menu');

const renderDe = async (estructura, brief) => {
  const modulo = await import(path.join(RAIZ, 'estructuras', estructura, 'render.mjs'));
  return modulo.render(brief, { dimensiones: new Map(), ancla: '#' }).cuerpo;
};

// La cabecera es lo primero que se imprime: el menú tiene que estar ahí o no
// estar en ninguna parte.
const cabecera = (html) => (html.match(/<header[\s\S]*?<\/header>/) || [''])[0];

for (const estructura of NOMBRES) {
  test(`${estructura}: con sin_menu no hay menú, pero sí marca y botón de contacto`, async () => {
    const html = await renderDe(estructura, conNavegacion('sin_menu'));
    const cabeza = cabecera(html);

    assert.ok(cabeza, 'tiene que haber cabecera');
    assert.doesNotMatch(cabeza, /<nav/i, `la cabecera no puede llevar nav:\n${cabeza}`);
    assert.doesNotMatch(cabeza, /<ul/i, `la cabecera no puede llevar lista de enlaces:\n${cabeza}`);
    assert.doesNotMatch(cabeza, /aria-label="Secciones del sitio"/i, cabeza);

    // La marca sigue (el HTML la escapa: «&» sale como «&amp;»).
    const marca = base.negocio.nombre.replace(/&/g, '&amp;');
    assert.ok(cabeza.includes(marca), `la marca tiene que seguir en la cabecera:\n${cabeza}`);
    // Y el botón de contacto.
    assert.match(cabeza, /<a class="boton[^"]* barra__accion" href="#consulta">Pedir cita<\/a>/, cabeza);
  });

  test(`${estructura}: con con_menu todo sigue como hoy`, async () => {
    const html = await renderDe(estructura, conNavegacion('con_menu'));
    const cabeza = cabecera(html);

    assert.match(cabeza, /<nav/i, `la cabecera tiene que llevar su menú:\n${cabeza}`);
    assert.match(cabeza, /<ul>/i, cabeza);
    assert.match(cabeza, /aria-label="Secciones del sitio"/i, cabeza);
    assert.doesNotMatch(cabeza, /barra__accion/, 'con menú no se añade el botón suelto');
  });
}

test('sin el dato de navegación se comporta como siempre: con menú', async () => {
  const html = await renderDe('editorial-asimetrica', base);
  assert.match(cabecera(html), /<nav/i);
});

test('el validador acepta los dos valores y rechaza cualquier otro', () => {
  // Sin dato, el brief de siempre: con menú.
  assert.equal(validarBrief(BRUTO, 'brief de prueba').navegacion, 'con_menu');
  assert.equal(conNavegacion('sin_menu').navegacion, 'sin_menu');
  assert.equal(conNavegacion('con_menu').navegacion, 'con_menu');
  assert.throws(() => conNavegacion('con_esquinas'), /navegacion debe ser con_menu o sin_menu/);
});

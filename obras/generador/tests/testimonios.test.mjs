// Testimonios de ejemplo: tres voces, marcadas y sin métricas.
//
// El cliente no dejó reseñas, pero una página de taller sin una sola voz de
// cliente no se la cree nadie. Se escriben tres de ejemplo —marcadas
// `origen: "ejemplo"`— que hablan de cómo lo atendieron, nunca de resultados
// medibles: ni cifras, ni años, ni porcentajes, ni «el mejor».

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

const crudo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'briefs', 'abogados-bogota.json'), 'utf8'));

const TESTIMONIOS = [
  {
    texto: 'Me explicaron qué tenía el carro antes de cobrarme nada. Salí sabiendo qué estaba pagando.',
    autor: 'Marcela R.',
    detalle: 'Mantenimiento, Laureles',
    origen: 'ejemplo',
  },
  {
    texto: 'Llamé porque el carro no arrancaba y me dijeron qué hacer antes de mandar la grúa.',
    autor: 'Julián O.',
    detalle: 'Diagnóstico a domicilio, Belén',
    origen: 'ejemplo',
  },
  {
    texto: 'Entregaron las piezas viejas en una bolsa y explicaron cuál se cambió y por qué.',
    autor: 'Sandra P.',
    detalle: 'Frenos, Envigado',
    origen: 'ejemplo',
  },
];

const renders = {};
for (const nombre of NOMBRES) {
  renders[nombre] = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
}

const htmlDe = (brief, nombre) => {
  const modulo = renders[nombre];
  const dimensiones = dimensionesDeFotos(brief, path.join(RAIZ, 'img'));
  return documento({ brief, estructura: modulo, cuerpo: modulo.render(brief, { dimensiones, ancla: '#' }).cuerpo });
};

// ─── validación ─────────────────────────────────────────────────────────────

test('los testimonios son exactamente tres', () => {
  const conDos = { ...crudo, testimonios: TESTIMONIOS.slice(0, 2) };
  assert.throws(
    () => validarBrief(conDos, 'prueba'),
    (error) => error instanceof ErrorDeBrief && /testimonios/.test(error.message) && /tres|3/.test(error.message)
  );
  const conTres = validarBrief({ ...crudo, testimonios: TESTIMONIOS }, 'prueba');
  assert.equal(conTres.testimonios.length, 3);
});

test('cada testimonio lleva texto, autor, detalle y su origen', () => {
  for (const campo of ['texto', 'autor', 'detalle']) {
    const roto = TESTIMONIOS.map((t, i) => (i === 1 ? { ...t, [campo]: '' } : t));
    assert.throws(() => validarBrief({ ...crudo, testimonios: roto }, 'prueba'), ErrorDeBrief, `sin ${campo} pasó`);
  }
  const origenRaro = TESTIMONIOS.map((t, i) => (i === 0 ? { ...t, origen: 'verdadero' } : t));
  assert.throws(() => validarBrief({ ...crudo, testimonios: origenRaro }, 'prueba'), ErrorDeBrief);
});

test('sin testimonios en el brief no hay bloque (no se rellena solo)', () => {
  const brief = validarBrief(crudo, 'prueba');
  assert.deepEqual(brief.testimonios, []);
});

// ─── render: tres voces en las tres estructuras ─────────────────────────────

for (const nombre of NOMBRES) {
  test(`${nombre}: imprime los tres autores, sus textos y su detalle`, () => {
    const brief = validarBrief({ ...crudo, testimonios: TESTIMONIOS }, 'prueba');
    const html = htmlDe(brief, nombre);
    for (const testimonio of TESTIMONIOS) {
      assert.ok(html.includes(testimonio.autor), `falta el autor ${testimonio.autor}`);
      assert.ok(html.includes(testimonio.texto), `falta el texto de ${testimonio.autor}`);
      assert.ok(html.includes(testimonio.detalle), `falta el detalle de ${testimonio.autor}`);
    }
    // Se lee como una sección de pruebas sociales, no como una caja de relleno:
    // va dentro de su propio bloque con las tres voces juntas.
    const bloque = html.match(/<(section|div|aside)\b[^>]*class="[^"]*resenas[^"]*"[\s\S]*?<\/\1>/);
    assert.ok(bloque, 'no hay bloque de reseñas');
    assert.equal((bloque[0].match(/class="[^"]*resenas__autor/g) || []).length, 3);
  });
}

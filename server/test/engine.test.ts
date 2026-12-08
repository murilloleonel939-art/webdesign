import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { catalogo, materialDe, oficioDe, OFICIOS } from '../src/engine/catalogo.ts';
import type { TemaCatalogo } from '../src/engine/catalogo.ts';
import { briefDemo, renderPagina, stampDe } from '../src/engine/render.ts';
import { construirTema, seedDe } from '../src/engine/construir.ts';
import { titular, fraseHeroe, seccionesDe, aperturaDe, enlacesNav } from '../src/engine/contenido.ts';
import { scanPage } from '../src/manifest.ts';
import { draw } from '../src/hallmark.ts';
import type { Brief } from '../src/brief.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEMPLATES = path.join(ROOT, 'templates');

const temas = await catalogo();

/** Un brief cualquiera, para probar el renderizador sin depender de un tema concreto. */
const BRIEF: Brief = {
  negocio: 'Casa Verde',
  sector: 'vivero de barrio',
  ciudad: 'Córdoba',
  oferta: 'Plantas de interior que aguantan el verano',
  tono: 'soft',
  cta: 'Visitar',
  material: 'Fotos del vivero',
};

test('el catálogo se lee entero y en castellano, con el género y los keywords del tema', async () => {
  assert.equal(temas.length, 50, 'el catálogo del skill tiene 50 temas');
  for (const t of temas) {
    assert.match(t.slug, /^[a-z0-9-]+$/);
    assert.ok(t.nombre.length > 2, `${t.slug} sin nombre`);
    assert.ok(['editorial', 'modern-minimal', 'atmospheric', 'playful'].includes(t.genero), `${t.slug}: género «${t.genero}»`);
    assert.ok(Array.isArray(t.keywords) && t.keywords.length > 0, `${t.slug} sin keywords`);
    assert.ok(t.paper.band && t.display.class && t.accent.band, `${t.slug} sin ejes`);
  }
  const slugs = new Set(temas.map((t) => t.slug));
  assert.equal(slugs.size, temas.length, 'sin slugs repetidos');
});

test('cada tema recibe un oficio de los diez que reconoce draw, y su material', () => {
  for (const t of temas) {
    const oficio = oficioDe(t);
    assert.ok(OFICIOS.includes(oficio), `${t.slug}: oficio «${oficio}»`);
    assert.ok(['photo', 'product', 'words'].includes(materialDe(oficio)));
  }
  // el catálogo tiene que repartir oficios, no asignarlos todos al mismo
  const reparto = new Set(temas.map(oficioDe));
  assert.ok(reparto.size >= 6, `solo ${reparto.size} oficios distintos en 50 temas`);
});

test('el seed del sorteo es estable y distinto por tema', () => {
  assert.equal(seedDe('kiln'), seedDe('kiln'));
  assert.notEqual(seedDe('kiln'), seedDe('coral'));
  assert.match(seedDe('kiln'), /^[0-9a-f]{6}$/);
});

test('el renderizador es determinista: mismo tema, misma anatomía, mismo HTML', async () => {
  const tema = temas.find((t) => t.slug === 'kiln') as TemaCatalogo;
  const oficio = oficioDe(tema);
  const anatomía = await draw(materialDe(oficio), oficio, tema.slug, { seed: seedDe(tema.slug) });
  const uno = renderPagina({ tema, draw: anatomía, brief: BRIEF, oficio, notas: [] });
  const dos = renderPagina({ tema, draw: anatomía, brief: BRIEF, oficio, notas: [] });
  assert.equal(uno.html, dos.html);
  assert.equal(uno.css, dos.css);
});

test('la página lleva nav, hero, apertura, tres cuerpos, cierre y pie, en ese orden', async () => {
  const tema = temas.find((t) => t.slug === 'coral') as TemaCatalogo;
  const oficio = oficioDe(tema);
  const anatomía = await draw(materialDe(oficio), oficio, tema.slug, { seed: seedDe(tema.slug) });
  const { html } = renderPagina({ tema, draw: anatomía, brief: BRIEF, oficio, notas: [] });
  const orden = ['<header class="nav', 'class="hero', 'data-block-id="b2"', 'data-block-id="b3"', 'data-block-id="b4"', 'data-block-id="b5"', 'data-block-id="b6"', 'data-block-id="b7"'];
  let desde = 0;
  for (const marca of orden) {
    const at = html.indexOf(marca, desde);
    assert.ok(at >= 0, `falta ${marca}`);
    assert.ok(at >= desde, `${marca} está fuera de orden`);
    desde = at;
  }
  // seis secciones más el pie: la franja que pide layout.md (seis a nueve)
  const secciones = (html.match(/<section\b/g) ?? []).length;
  assert.equal(secciones, 6, `se esperaban 6 <section>, hay ${secciones}`);
});

test('todo dato inventado va marcado y entra en manifest.demo[]', async () => {
  const tema = temas.find((t) => t.slug === 'sticker') as TemaCatalogo;
  const oficio = oficioDe(tema);
  const anatomía = await draw(materialDe(oficio), oficio, tema.slug, { seed: seedDe(tema.slug) });
  const { html } = renderPagina({ tema, draw: anatomía, brief: BRIEF, oficio, notas: [] });
  const scan = scanPage(html);
  assert.ok(scan.demo.length >= 8, `solo ${scan.demo.length} datos marcados como ejemplo`);
  assert.ok(scan.bloques.length >= 6, 'la página tiene que declarar sus bloques');
  // los campos que el cliente debe completar existen y se listan como faltantes
  const campos = scan.faltantes.map((f) => f.campo).sort();
  assert.deepEqual(campos, ['address', 'email', 'phone']);
  // ningún texto visible queda fuera de un data-field o de un data-demo
  const camposEditables = scan.slots.map((s) => s.slot);
  assert.ok(camposEditables.includes('headline'));
  assert.ok(camposEditables.includes('cta_primary'));
});

test('la página no habla inglés: ni una etiqueta del catálogo en el HTML visible', async () => {
  const tema = temas.find((t) => t.slug === 'vellum') as TemaCatalogo;
  const oficio = oficioDe(tema);
  const anatomía = await draw(materialDe(oficio), oficio, tema.slug, { seed: seedDe(tema.slug) });
  const { html } = renderPagina({ tema, draw: anatomía, brief: BRIEF, oficio, notas: [] });
  const visible = html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/g, ' ');
  // cadenas que en español no existen: si alguna aparece, el motor filtró una etiqueta del catálogo
  for (const palabra of ['the ', 'Sign up', 'Learn more', 'Get started', 'Read more', 'Settings', 'Book now']) {
    assert.doesNotMatch(visible, new RegExp(palabra.replace(/ /g, '\\s+'), 'i'), `la página no puede decir «${palabra}»`);
  }
});

test('la página no repite ni una sección ni la frase del titular', async () => {
  for (const slug of ['kiln', 'coral', 'almanac', 'vellum', 'hum']) {
    const tema = temas.find((t) => t.slug === slug) as TemaCatalogo;
    const oficio = oficioDe(tema);
    const anatomía = await draw(materialDe(oficio), oficio, tema.slug, { seed: seedDe(tema.slug) });
    const { html } = renderPagina({ tema, draw: anatomía, brief: briefDemo(oficio), oficio, notas: [] });
    const titulos = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    assert.equal(new Set(titulos).size, titulos.length, `${slug} repite una sección: ${titulos.join(' · ')}`);
    const h1 = /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1] ?? '';
    const linea = /<p class="hero__line"[^>]*>([^<]*)<\/p>/.exec(html)?.[1] ?? '';
    assert.ok(linea.length > 0, `${slug} sin frase en el hero`);
    assert.notEqual(linea.replace(/\.$/, ''), h1.replace(/\.$/, ''), `${slug} repite el titular en la frase`);
  }
});

test('el titular no pasa de siete palabras ni de cincuenta caracteres', () => {
  const largo: Brief = { ...BRIEF, oferta: 'Divorcios, custodia, sucesiones y alimentos con audiencia en el Valle del Cauca y acompañamiento en cada etapa' };
  const t = titular(largo, 50);
  assert.ok(t.split(/\s+/).length <= 7, `«${t}» tiene ${t.split(/\s+/).length} palabras`);
  assert.ok(t.length <= 50, `«${t}» tiene ${t.length} caracteres`);
  const f = fraseHeroe(largo, 72);
  assert.ok(f.split(/\s+/).length <= 12, `«${f}» tiene ${f.split(/\s+/).length} palabras`);
});

test('el sorteo manda: las tres secciones son las que pidió su native, en su orden', () => {
  const { secciones, faltantes } = seccionesDe('hire', BRIEF, [
    'what the studio does, as a short list',
    'where it is',
    'one project opened as a case',
  ]);
  assert.deepEqual(faltantes, []);
  assert.deepEqual(secciones.map((s) => s.rol), ['oficio', 'donde', 'encargo-abierto']);
  assert.equal(secciones.length, 3);
});

test('si el sorteo pide una sección sin repertorio se anota y se completa, no se falla', () => {
  const { secciones, faltantes } = seccionesDe('hire', BRIEF, ['a section nobody wrote']);
  assert.equal(faltantes.length, 1);
  assert.equal(secciones.length, 3, 'se completa con el repertorio del oficio');
});

test('cada oficio tiene navegación propia y tres enlaces cortos', () => {
  for (const oficio of OFICIOS) {
    const enlaces = enlacesNav(oficio);
    assert.equal(enlaces.length, 3, `${oficio}: ${enlaces.join(', ')}`);
    for (const e of enlaces) assert.ok(e.length <= 12, `«${e}» es demasiado largo para la barra`);
  }
});

test('la apertura se monta en la familia que sorteó draw', () => {
  for (const [opener, comp] of [
    ['Index', 'index'],
    ['Rail', 'cards'],
    ['Schedule', 'schedule'],
    ['Table', 'table'],
    ['Statement', 'statement'],
    ['Split', 'split'],
    ['Steps', 'steps'],
    ['Rows', 'rows'],
  ] as const) {
    assert.equal(aperturaDe('hire', BRIEF, opener).comp, comp, `${opener} tiene que ser ${comp}`);
  }
});

test('el stamp nombra tema, hero, nav, footer, oficio, postura y los ejes', async () => {
  const tema = temas.find((t) => t.slug === 'lumen') as TemaCatalogo;
  const oficio = oficioDe(tema);
  const anatomía = await draw(materialDe(oficio), oficio, tema.slug, { seed: seedDe(tema.slug) });
  const stamp = stampDe({ tema, draw: anatomía, brief: BRIEF, oficio, notas: [] });
  assert.match(stamp, /^\/\* Hallmark · shape: .+ · genre: /);
  assert.match(stamp, new RegExp(`theme: ${tema.nombre} \\(by request`));
  assert.match(stamp, new RegExp(`job: ${oficio}`));
  assert.match(stamp, /hero: [^·]+ · nav: [^·]+ · footer: [^·]+ ·/);
  assert.match(stamp, /posture: (restrained|committed|full-palette|drenched)/);
});

test('una página hecha a mano no la reescribe el motor, ni con force', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-manual-'));
  try {
    await mkdir(path.join(dir, 'editorial'), { recursive: true });
    await writeFile(path.join(dir, 'editorial/page.html'), '<html><body><h1>a mano</h1></body></html>', 'utf8');
    await writeFile(path.join(dir, 'editorial/page.css'), '/* hallada a mano */', 'utf8');
    const r = await construirTema('editorial', { templatesDir: dir, force: true, render: false });
    assert.equal(r.estado, 'reusado');
    assert.match(r.notas.join(' '), /hecha a mano/);
    assert.match(await readFile(path.join(dir, 'editorial/page.html'), 'utf8'), /a mano/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('un tema del catálogo se construye y queda con su página, su CSS y su manifest', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-motor-'));
  try {
    const r = await construirTema('coral', { templatesDir: dir, force: true, render: false, n: 11, total: 50 });
    assert.equal(r.estado, 'construido');
    assert.equal(r.lint.fails, 0);
    for (const f of ['page.html', 'page.css', 'tokens.css', 'base.css', 'manifest.json']) {
      assert.ok(existsSync(path.join(dir, 'coral', f)), `falta ${f}`);
    }
    const manifest = JSON.parse(await readFile(path.join(dir, 'coral/manifest.json'), 'utf8')) as {
      slug: string;
      tema: { slug: string; oficio: string };
      demo: unknown[];
      faltantes: unknown[];
      lint: { fails: number };
      stamp: string;
    };
    assert.equal(manifest.slug, 'coral');
    assert.equal(manifest.tema.oficio, r.oficio);
    assert.equal(manifest.lint.fails, 0);
    assert.match(manifest.stamp, /Hallmark · shape:/);
    assert.ok(manifest.demo.length > 0);
    assert.equal(manifest.faltantes.length, 3);

    // la caché: la segunda vez no vuelve a construir
    const otra = await construirTema('coral', { templatesDir: dir, render: false });
    assert.equal(otra.estado, 'reusado');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('el motor no deja directorios de trabajo a medio hacer', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-limpio-'));
  try {
    await construirTema('coral', { templatesDir: dir, force: true, render: false });
    const sueltos = (await readdir(dir)).filter((f) => f.startsWith('.staging-'));
    assert.deepEqual(sueltos, [], `quedaron directorios de trabajo: ${sueltos.join(', ')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('los cincuenta temas del catálogo tienen su página construida', async () => {
  const sinPagina: string[] = [];
  for (const tema of temas) {
    if (!existsSync(path.join(TEMPLATES, tema.slug, 'page.html'))) sinPagina.push(tema.slug);
  }
  assert.deepEqual(sinPagina, [], `sin página: ${sinPagina.join(', ')}`);
});

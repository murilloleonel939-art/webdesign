import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { lint } from '../src/hallmark.ts';
import { scanPage } from '../src/manifest.ts';
import { TEMAS } from '../src/templates.ts';

const TEMPLATES_DIR = process.env.WEBDESIGN_TEMPLATES_DIR || path.resolve(import.meta.dirname, '../../templates');

/**
 * La puerta de calidad de F1: si un preview ancla deja de estar en 0 FAIL o
 * aparece un REFLEX sin corregir ni renunciar, este test falla.
 */
for (const tema of TEMAS) {
  test(`el preview ancla ${tema.slug} está en 0 FAIL y 0 REFLEX con --render`, async () => {
    const page = path.join(TEMPLATES_DIR, tema.slug, 'page.html');
    const report = await lint(page, { genre: tema.genero, render: true });

    const fallos = report.findings
      .filter((f) => f.grade === 'FAIL' || f.grade === 'REFLEX')
      .map((f) => `${f.grade} ${f.gate} :${f.line} ${f.evidence}`);
    assert.equal(report.fails, 0, `${tema.slug} tiene FAIL:\n${fallos.join('\n')}`);
    assert.equal(report.reflex, 0, `${tema.slug} tiene REFLEX sin corregir ni renunciar:\n${fallos.join('\n')}`);
    assert.ok(report.render, 'el tier --render tiene que haber corrido de verdad');
  });
}

test('cada preview pone el stamp en la primera línea del CSS', async () => {
  for (const tema of TEMAS) {
    const css = await readFile(path.join(TEMPLATES_DIR, tema.slug, 'page.css'), 'utf8');
    const primera = css.split('\n')[0] ?? '';
    assert.match(primera, /^\/\* Hallmark · shape: .+ · theme: .+/, `${tema.slug}: ${primera}`);
    assert.match(primera + (css.split('\n')[1] ?? ''), new RegExp(`theme: ${tema.nombre}`), `${tema.slug} no nombra su tema en el stamp`);
    assert.match(primera, /job: (hire|try|visit)/);
  }
});

test('cada preview marca el contenido de ejemplo y lo lista en su manifest', async () => {
  for (const tema of TEMAS) {
    const dir = path.join(TEMPLATES_DIR, tema.slug);
    const html = await readFile(path.join(dir, 'page.html'), 'utf8');
    const scan = scanPage(html);
    assert.ok(scan.demo.length > 0, `${tema.slug} no tiene datos de ejemplo: la política los exige marcados`);

    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as {
      tema: { slug: string };
      demo: { slot: string; bloque: string }[];
      faltantes: { campo: string }[];
      lint: { fails: number };
      stamp: string;
    };
    assert.equal(manifest.tema.slug, tema.slug);
    assert.equal(manifest.lint.fails, 0, `${tema.slug}: el manifest declara FAIL`);
    assert.equal(manifest.demo.length, scan.demo.length, `${tema.slug}: manifest.demo[] no coincide con el HTML`);
    assert.equal(manifest.faltantes.length, scan.faltantes.length, `${tema.slug}: manifest.faltantes[] no coincide con el HTML`);
    assert.match(manifest.stamp, /Hallmark · shape:/);
  }
});

test('los tres anclas no comparten papel, tipografía ni acento', async () => {
  const tokens = new Map<string, string>();
  for (const tema of TEMAS) {
    tokens.set(tema.slug, await readFile(path.join(TEMPLATES_DIR, tema.slug, 'tokens.css'), 'utf8'));
  }
  const valor = (slug: string, nombre: string) => {
    const m = new RegExp(`${nombre}:\\s*([^;]+);`).exec(tokens.get(slug) ?? '');
    return m && m[1] ? m[1].trim() : '';
  };
  const papeles = TEMAS.map((t) => valor(t.slug, '--color-paper'));
  const displays = TEMAS.map((t) => valor(t.slug, '--font-display'));
  const acentos = TEMAS.map((t) => valor(t.slug, '--color-accent'));
  for (const lista of [papeles, displays, acentos]) {
    assert.equal(new Set(lista).size, 3, `los tres temas tienen que diferir: ${lista.join(' | ')}`);
  }
});

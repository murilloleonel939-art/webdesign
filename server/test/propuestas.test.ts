import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { TEMAS } from '../src/templates.ts';
import { propuestasDe } from '../src/propuestas.ts';
import type { Deal } from '../src/hallmark.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEMPLATES = path.join(ROOT, 'templates');

const CERAMICA = {
  negocio: 'Barro Vivo',
  sector: 'taller de cerámica artesanal',
  ciudad: 'Medellín',
  oferta: 'clases semanales, venta de piezas hechas a mano',
  tono: 'soft' as const,
  cta: 'Reservar',
  material: 'Fotos del taller',
};

test('el brief de cerámica devuelve 4 propuestas y al menos una con hits de cerámica', async () => {
  const lote = await propuestasDe(CERAMICA, { templatesDir: TEMPLATES });
  assert.equal(lote.propuestas.length, 4, `deal tiene que devolver 4, devolvió ${lote.propuestas.length}`);
  assert.equal(lote.evaluados, 50, 'theme.mjs deal evalúa el catálogo completo');

  const conCeramica = lote.propuestas.filter((p) => p.hits.some((h) => /ceramic|pottery/i.test(h)));
  assert.ok(conCeramica.length >= 1, `ninguna propuesta trae hits de cerámica: ${JSON.stringify(lote.propuestas.map((p) => [p.slug, p.hits]))}`);
  assert.equal(lote.propuestas[0]?.slug, conCeramica[0]?.slug, 'la cerámica tiene que ganar el primer lugar');
});

test('cada propuesta trae slug, nombre, género, material, postura, motivo, miniatura y estado', async () => {
  const { propuestas } = await propuestasDe(CERAMICA, { templatesDir: TEMPLATES });
  for (const p of propuestas) {
    assert.match(p.slug, /^[a-z0-9][a-z0-9-]*$/);
    assert.ok(p.nombre.length > 1);
    assert.ok(p.genero.length > 1);
    assert.ok(p.material.length > 20, `material de ${p.slug} demasiado corto: ${p.material}`);
    assert.ok(p.postura.length > 1);
    assert.match(p.motivo, /^(encaja: .+|sin coincidencias: .+)$/);
    assert.equal(p.miniatura, `/referencias/${p.slug}.jpg`);
    assert.ok(['listo', 'por_construir'].includes(p.estado));
    assert.equal(typeof p.tiene_miniatura, 'boolean');
  }
});

test('el motivo nombra los hits que devolvió deal', async () => {
  const { propuestas } = await propuestasDe(CERAMICA, { templatesDir: TEMPLATES });
  for (const p of propuestas) {
    if (!p.hits.length) continue;
    assert.equal(p.motivo, `encaja: ${p.hits.join(', ')}`);
  }
  const sinHits = propuestas.filter((p) => !p.hits.length);
  for (const p of sinHits) {
    assert.match(p.motivo, /^sin coincidencias: /, 'sin hits no se puede fingir que encaja');
  }
});

test('estado sale de lo que hay en templates/, no de una suposición', async () => {
  const { propuestas } = await propuestasDe(CERAMICA, { templatesDir: TEMPLATES });
  for (const p of propuestas) {
    const esperado = existsSync(path.join(TEMPLATES, p.slug, 'page.html')) ? 'listo' : 'por_construir';
    assert.equal(p.estado, esperado, `${p.slug} dijo ${p.estado} y en disco es ${esperado}`);
  }
  const anclas = new Set(TEMAS.map((t) => t.slug));
  for (const p of propuestas.filter((x) => anclas.has(x.slug))) {
    assert.equal(p.estado, 'listo', 'un ancla preconstruido está listo');
  }
});

test('a deal se le pasa el prompt en inglés, nunca el brief en español', async () => {
  let visto: { genre: string; prompt: string; n?: number } | null = null;
  const falso = async (genre: string, prompt: string, opts: { n?: number } = {}): Promise<Deal> => {
    visto = { genre, prompt, ...(opts.n ? { n: opts.n } : {}) };
    return {
      seed: 'prueba',
      genre,
      avoided: [],
      deal: ['kiln', 'loom', 'riso', 'ware'].slice(0, opts.n ?? 3).map((slug) => ({
        name: slug,
        slug,
        genre,
        posture: 'committed',
        paper: { band: 'light', L: 92, hue: 80 },
        display: { class: 'roman-serif', face: 'Newsreader' },
        accent: { band: 'warm', hue: 40 },
        keywords: ['ceramics'],
        material: `material de ${slug}`,
        file: `references/themes/${slug}.md`,
        photo: 'mono',
        pictured: '',
        picture: `references/themes/${slug}.jpg`,
        fit: 8,
        hits: ['ceramics'],
      })),
    };
  };

  const lote = await propuestasDe(CERAMICA, { templatesDir: TEMPLATES, deal: falso });
  assert.ok(visto, 'deal tiene que llamarse');
  const { prompt, n } = visto as unknown as { prompt: string; n?: number };
  assert.equal(n, 4, 'se pide --n 4');
  assert.match(prompt, /ceramics/);
  assert.doesNotMatch(prompt, /cer[aá]mica|taller|clases|piezas/i, `a deal le llegó español: ${prompt}`);
  assert.equal(lote.propuestas.length, 4);
  assert.equal(lote.prompt, prompt);
});

test('si deal devuelve menos de 4 se reporta, no se rellena con inventos', async () => {
  const falso = async (genre: string): Promise<Deal> => ({
    seed: 'prueba',
    genre,
    avoided: [],
    deal: [
      {
        name: 'Kiln',
        slug: 'kiln',
        genre,
        posture: 'committed',
        paper: { band: 'light', L: 92, hue: 80 },
        display: { class: 'roman-serif', face: 'Newsreader' },
        accent: { band: 'warm', hue: 40 },
        keywords: ['ceramics'],
        material: 'barro cocido, esmalte y reglas finas',
        file: 'references/themes/kiln.md',
        photo: 'mono',
        pictured: '',
        picture: 'references/themes/kiln.jpg',
        fit: 8,
        hits: ['ceramics'],
      },
    ],
  });
  await assert.rejects(
    () => propuestasDe(CERAMICA, { templatesDir: TEMPLATES, deal: falso as never }),
    /4/,
    'menos de 4 propuestas es un fallo, no una lista corta silenciosa',
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

const BRIEF = {
  negocio: 'Piedrahíta Abogados',
  sector: 'despacho jurídico de familia',
  ciudad: 'Cali',
  oferta: 'Divorcios y custodia con audiencia en el Valle',
  tono: 'austere',
  cta: 'Pedir cita',
  material: 'Fotos del despacho',
};

const { buildServer } = await import('../src/index.ts');

async function conServidor<T>(fn: (app: import('fastify').FastifyInstance, dataDir: string) => Promise<T>): Promise<T> {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-api-'));
  const app = buildServer({ data: dataDir, templates: path.join(ROOT, 'templates') });
  try {
    return await fn(app, dataDir);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

test('GET /api/previews devuelve la tríada ancla con su arquetipo y para quién', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/api/previews' });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { trio: { slug: string; arquetipo: string; url: string; para_quien: string }[]; campos: unknown[] };
    assert.deepEqual(body.trio.map((t) => t.slug), ['editorial', 'dusk', 'pasteup']);
    assert.deepEqual(body.trio.map((t) => t.arquetipo), ['autoridad', 'producto', 'local']);
    for (const t of body.trio) {
      assert.match(t.url, /^\/previews\/[a-z]+\/page\.html$/);
      assert.ok(t.para_quien.length > 40, 'cada preview dice para quién es');
    }
    assert.equal(body.campos.length, 7);
  });
});

test('GET /previews/editorial/page.html sirve la página real', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/previews/editorial/page.html' });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /text\/html/);
    assert.match(res.body, /data-field="headline"/);
  });
});

test('un path traversal fuera de los templates no se sirve', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/previews/../../package.json' });
    assert.notEqual(res.statusCode, 200);
  });
});

test('GET /api/clientes/:slug devuelve 404 si no hay build', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/api/clientes/no-existe' });
    assert.equal(res.statusCode, 404);
  });
});

test('POST /api/build construye el cliente, pasa el lint y deja el manifest', async () => {
  await conServidor(async (app, dataDir) => {
    const res = await app.inject({ method: 'POST', url: '/api/build', payload: { brief: BRIEF, tema: 'editorial' } });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as {
      slug: string;
      ruta: string;
      lint: { fails: number; reflex: number };
      aplicados: string[];
      faltantes: { campo: string }[];
      demo: { slot: string }[];
      stamp: string;
    };
    assert.equal(body.slug, 'piedrahita-abogados');
    assert.equal(body.lint.fails, 0);
    assert.equal(body.lint.reflex, 0);
    assert.deepEqual(body.aplicados, ['headline', 'standfirst', 'cta_primary']);
    assert.ok(body.demo.length > 0, 'el resto de la página sigue marcado como ejemplo');
    assert.ok(body.faltantes.some((f) => f.campo === 'phone'), 'el teléfono sigue faltando');
    assert.match(body.stamp, /Hallmark · shape:/);

    const page = await readFile(path.join(dataDir, 'piedrahita-abogados', 'page.html'), 'utf8');
    assert.match(page, /Piedrahíta Abogados/);
    assert.doesNotMatch(page, /Cárdenas/, 'la marca del ejemplo no puede sobrevivir al build');
    assert.match(page, /Cali/);
    assert.match(page, /data-field="headline"[^>]*>Divorcios y custodia con audiencia en el Valle en Cali</);
    assert.ok(existsSync(path.join(dataDir, 'piedrahita-abogados', 'manifest.json')));
    assert.ok(existsSync(path.join(dataDir, 'piedrahita-abogados', 'tokens.css')));

    const leido = await app.inject({ method: 'GET', url: '/api/clientes/piedrahita-abogados' });
    assert.equal(leido.statusCode, 200);
    const manifest = leido.json() as { slug: string; ruta: string; tema: { slug: string } };
    assert.equal(manifest.tema.slug, 'editorial');
    assert.equal(manifest.ruta, '/clientes/piedrahita-abogados/page.html');
  });
});

test('POST /api/build con un tema que no existe se rechaza sin construir', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'POST', url: '/api/build', payload: { brief: BRIEF, tema: 'inventado' } });
    assert.equal(res.statusCode, 400);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

const { buildServer } = await import('../src/index.ts');

const INDEX = '<!doctype html><html lang="es"><body><div id="root"></div></body></html>';

/** Un `web/dist` de mentira: index.html + un asset con hash, como los emite Vite. */
async function conFrontend<T>(fn: (app: import('fastify').FastifyInstance) => Promise<T>): Promise<T> {
  const webDir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-web-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-data-'));
  await mkdir(path.join(webDir, 'assets'), { recursive: true });
  await writeFile(path.join(webDir, 'index.html'), INDEX);
  await writeFile(path.join(webDir, 'assets', 'app-abc123.js'), 'console.log("hola");\n');
  const app = buildServer({ data: dataDir, templates: path.join(ROOT, 'templates'), web: webDir });
  try {
    return await fn(app);
  } finally {
    await app.close();
    await rm(webDir, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
}

test('con frontend compilado, GET / sirve el index.html de React', async () => {
  await conFrontend(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/' });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /text\/html/);
    assert.match(res.body, /<div id="root"><\/div>/);
    assert.doesNotMatch(res.body, /webdesign · F1/, 'no debe caer en el HTML de cortesía');
  });
});

test('las rutas de la SPA caen en index.html y los assets se sirven con su MIME', async () => {
  await conFrontend(async (app) => {
    const ruta = await app.inject({ method: 'GET', url: '/estudio/nuevo' });
    assert.equal(ruta.statusCode, 200);
    assert.match(ruta.body, /<div id="root"><\/div>/);

    const asset = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    assert.equal(asset.statusCode, 200);
    assert.match(asset.headers['content-type'] as string, /text\/javascript/);
    assert.match(asset.body, /console\.log/);

   });
});

test('un archivo que no existe da 404, no index.html', async () => {
  await conFrontend(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/assets/no-existe.js' });
    assert.equal(res.statusCode, 404);
    assert.doesNotMatch(res.body, /<div id="root"><\/div>/);
  });
});

test('los prefijos de la API no caen en el SPA', async () => {
  await conFrontend(async (app) => {
    for (const url of ['/api/no-existe', '/previews/no-existe/page.html', '/clientes/no-existe/page.html', '/temas/x.jpg', '/health/nada']) {
      const res = await app.inject({ method: 'GET', url });
      assert.notEqual(res.statusCode, 200, `${url} no debe servir la SPA`);
      assert.doesNotMatch(res.body, /<div id="root"><\/div>/, `${url} no debe devolver index.html`);
    }
  });
});

test('sin frontend compilado, GET / mantiene el HTML de cortesía', async () => {
  const app = buildServer({
    data: path.join(ROOT, 'data/clientes'),
    templates: path.join(ROOT, 'templates'),
    web: path.join(ROOT, 'no-existe/otro-dist'),
  });
  try {
    const res = await app.inject({ method: 'GET', url: '/' });
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /webdesign · F1/);
    assert.doesNotMatch(res.body, /<div id="root"><\/div>/);

    const ruta = await app.inject({ method: 'GET', url: '/estudio/nuevo' });
    assert.equal(ruta.statusCode, 404);
  } finally {
    await app.close();
  }
});

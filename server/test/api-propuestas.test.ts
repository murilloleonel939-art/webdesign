import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

const CERAMICA = {
  negocio: 'Barro Vivo',
  sector: 'taller de cerámica artesanal',
  ciudad: 'Medellín',
  oferta: 'clases semanales, venta de piezas hechas a mano',
  tono: 'soft',
  cta: 'Reservar',
  material: 'Fotos del taller',
};

const { buildServer } = await import('../src/index.ts');

async function conServidor<T>(fn: (app: import('fastify').FastifyInstance) => Promise<T>): Promise<T> {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'webdesign-propuestas-'));
  const app = buildServer({ data: dataDir, templates: path.join(ROOT, 'templates') });
  try {
    return await fn(app);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

type Cuerpo = {
  arquetipo: string;
  genero: string;
  tema_ancla: string;
  para_quien: string;
  prompt: string;
  conceptos: { prompt: string; terminos: string[]; reconocido: boolean; aviso: string | null };
  evaluados: number;
  propuestas: {
    slug: string;
    nombre: string;
    genero: string;
    material: string;
    postura: string;
    motivo: string;
    miniatura: string;
    estado: string;
    hits: string[];
  }[];
};

test('POST /api/propuestas devuelve 4 propuestas con miniatura, motivo y estado', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'POST', url: '/api/propuestas', payload: CERAMICA });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as Cuerpo;

    assert.ok(body.propuestas.length >= 4, `se esperaban 4 propuestas, llegaron ${body.propuestas.length}`);
    assert.equal(body.propuestas.length, 4, 'son 4 y nada más');
    assert.equal(body.arquetipo, 'local');
    assert.equal(body.genero, 'playful');

    for (const p of body.propuestas) {
      assert.match(p.slug, /^[a-z0-9][a-z0-9-]*$/);
      assert.ok(p.nombre.length > 1);
      assert.ok(p.material.length > 0);
      assert.ok(p.postura.length > 0);
      assert.match(p.miniatura, /^\/referencias\/[a-z0-9-]+\.jpg$/);
      assert.ok(['listo', 'por_construir'].includes(p.estado), `estado inválido: ${p.estado}`);
      assert.ok(p.motivo.length > 0);
    }
    const conCeramica = body.propuestas.some((p) => p.hits.some((h) => /ceramic|pottery/i.test(h)));
    assert.ok(conCeramica, `ninguna propuesta trae hits de cerámica: ${JSON.stringify(body.propuestas.map((p) => [p.slug, p.hits]))}`);
  });
});

test('POST /api/propuestas no le pasa español a deal: el prompt va traducido', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'POST', url: '/api/propuestas', payload: CERAMICA });
    const body = res.json() as Cuerpo;
    assert.match(body.prompt, /ceramics/);
    assert.equal(body.prompt, body.conceptos.prompt);
    assert.doesNotMatch(body.prompt, /cer[aá]mica|taller|clases|piezas|artesanal/i);
    assert.equal(body.conceptos.reconocido, true);
  });
});

test('POST /api/propuestas rechaza un brief incompleto igual que /api/brief', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'POST', url: '/api/propuestas', payload: { negocio: 'X' } });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { errores: { campo: string }[] };
    assert.equal(body.errores.length, 6);
  });
});

test('POST /api/propuestas acepta el brief envuelto en { brief } como /api/build', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'POST', url: '/api/propuestas', payload: { brief: CERAMICA } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal((res.json() as Cuerpo).propuestas.length, 4);
  });
});

test('las miniaturas se sirven desde /referencias/<slug>.jpg', async () => {
  await conServidor(async (app) => {
    const res = await app.inject({ method: 'GET', url: '/referencias/kiln.jpg' });
    assert.equal(res.statusCode, 200, 'npm run referencias tiene que haber copiado las miniaturas');
    assert.match(res.headers['content-type'] as string, /image\/jpeg/);
  });
});

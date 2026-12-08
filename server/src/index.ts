import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { HALLMARK, deal } from './hallmark.ts';
import { buildCliente, BuildError } from './build.ts';
import type { Manifest } from './build.ts';
import { CAMPOS, escapeHtml, slugify, validarBrief } from './brief.ts';
import type { Brief } from './brief.ts';
import { TEMAS, temaPorArquetipo, temaPorSlug } from './templates.ts';
import { traducirBrief } from './conceptos.ts';
import { propuestasDe } from './propuestas.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Las rutas se resuelven por servidor, no al importar: los tests levantan varios con datos distintos. */
function rutas(dirs: { templates?: string; data?: string; web?: string } = {}) {
  return {
    templates: dirs.templates || process.env.WEBDESIGN_TEMPLATES_DIR || path.join(ROOT, 'templates'),
    data: dirs.data || process.env.WEBDESIGN_DATA_DIR || path.join(ROOT, 'data/clientes'),
    themes: path.join(HALLMARK.dir, 'references/themes'),
    public: process.env.WEBDESIGN_PUBLIC_DIR || path.join(ROOT, 'web/public'),
    web: dirs.web || process.env.WEBDESIGN_WEB_DIR || path.join(ROOT, 'web/dist'),
  };
}

/** Los prefijos que nunca caen en la SPA: son la API o sirven archivos de otro directorio. */
const API_PREFIXES = ['/api', '/previews', '/clientes', '/temas', '/referencias', '/health'];

function esDeApi(url: string): boolean {
  const ruta = url.split(/[?#]/)[0] || '/';
  return API_PREFIXES.some((prefix) => ruta === prefix || ruta.startsWith(`${prefix}/`));
}

function esArchivo(target: string): boolean {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** Sirve un archivo dentro de `base`, sin salirse de él. */
async function sendFile(reply: import('fastify').FastifyReply, base: string, rel: string) {
  const target = path.resolve(base, rel.replace(/^\/+/, ''));
  if (target !== base && !target.startsWith(base + path.sep)) {
    return reply.code(403).send({ error: 'ruta fuera del directorio servido' });
  }
  let info;
  try {
    info = await stat(target);
  } catch {
    return reply.code(404).send({ error: 'no encontrado' });
  }
  if (info.isDirectory()) return sendFile(reply, base, path.join(rel, 'page.html'));
  reply.header('content-type', MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream');
  reply.header('cache-control', 'no-cache');
  return reply.send(createReadStream(target));
}

async function leerManifest(dataDir: string, slug: string): Promise<Manifest | null> {
  try {
    const raw = await readFile(path.join(dataDir, slug, 'manifest.json'), 'utf8');
    return JSON.parse(raw) as Manifest;
  } catch {
    return null;
  }
}

function preview(temaSlug: string) {
  const tema = temaPorSlug(temaSlug);
  if (!tema) return null;
  return {
    slug: tema.slug,
    nombre: tema.nombre,
    arquetipo: tema.arquetipo,
    para_quien: tema.para_quien,
    genero: tema.genero,
    url: `/previews/${tema.slug}/page.html`,
  };
}

/**
 * Las alternativas del reparto (endpoint heredado de F1): salen de `theme.mjs deal`, nunca a mano.
 * El prompt pasa por el traductor de conceptos, igual que en `/api/propuestas`.
 */
async function alternativas(brief: Brief, genero: string) {
  const prompt = traducirBrief(brief).prompt;
  const dealt = await deal(genero, prompt, { n: 6 });
  const anclas = new Set(TEMAS.map((t) => t.slug));
  return {
    seed: dealt.seed,
    genero: dealt.genre,
    prompt,
    temas: dealt.deal
      .filter((t) => !anclas.has(t.slug))
      .map((t) => ({
        slug: t.slug,
        nombre: t.name,
        postura: t.posture,
        material: t.material,
        clase_display: t.display.class,
        familia: t.display.face,
        papel: t.paper.band,
        acento: t.accent.band,
        imagen: `/temas/${t.slug}.jpg`,
      })),
  };
}

export function buildServer(opts: { logger?: boolean; templates?: string; data?: string; web?: string } = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 256 * 1024 });
  const DIRS = rutas({ templates: opts.templates, data: opts.data, web: opts.web });
  /** El frontend compilado por Vite. En dev lo sirve :5173; en el contenedor lo sirve esta API. */
  const indexWeb = path.join(DIRS.web, 'index.html');
  const hayFrontend = existsSync(indexWeb);

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('access-control-allow-origin', '*');
    return payload;
  });
  app.options('/*', async (_req, reply) => reply.code(204).send());

  app.get('/api/previews', async () => ({
    trio: TEMAS.map((t) => preview(t.slug)),
    campos: CAMPOS,
  }));

  /**
   * F1.5: el brief traducido a conceptos, `theme.mjs deal --n 4` sobre los 50 y las 4 propuestas
   * con su motivo. Acepta el brief suelto o envuelto en { brief } (como /api/build).
   */
  app.post('/api/propuestas', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const validado = validarBrief(body.brief ?? body);
    if (!validado.ok) return reply.code(400).send({ errores: validado.errores });
    try {
      const lote = await propuestasDe(validado.brief, {
        arquetipo: validado.arquetipo,
        templatesDir: DIRS.templates,
        referenciasDir: path.join(DIRS.public, 'referencias'),
      });
      return {
        brief: validado.brief,
        tema_ancla: validado.tema_ancla,
        para_quien: validado.para_quien,
        cta_verbo: validado.cta_verbo,
        // lote trae arquetipo, genero, evaluados, seed, prompt, conceptos y propuestas
        ...lote,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return reply.code(502).send({ error: `no se pudo repartir las propuestas: ${message}` });
    }
  });

  app.post('/api/build', async (req, reply) => {
    const body = (req.body ?? {}) as { brief?: unknown; tema?: unknown };
    const validado = validarBrief(body.brief);
    if (!validado.ok) return reply.code(400).send({ errores: validado.errores });

    const temaSlug =
      typeof body.tema === 'string' && body.tema
        ? body.tema
        : temaPorArquetipo(validado.arquetipo).slug;
    const tema = temaPorSlug(temaSlug);
    if (!tema) return reply.code(400).send({ error: `tema desconocido: ${temaSlug}` });
    if (tema.arquetipo !== validado.arquetipo) {
      // el cliente puede cambiar el arquetipo en la tríada; queda registrado, no se bloquea
      req.log.info?.(`arquetipo cambiado a ${tema.arquetipo}`);
    }

    const slug = slugify(validado.brief.negocio);
    let otros: { trio: string[]; seed: string | null } = { trio: TEMAS.map((t) => t.slug), seed: null };
    try {
      const alt = await alternativas(validado.brief, tema.genero);
      if (typeof alt !== 'string') otros = { trio: [tema.slug, ...alt.temas.map((t) => t.slug)], seed: alt.seed };
    } catch {
      /* el build no depende del deal: se registra el ancla */
    }

    try {
      const out = await buildCliente({
        brief: validado.brief,
        arquetipo: validado.arquetipo,
        temaSlug: tema.slug,
        slug,
        templatesDir: DIRS.templates,
        dataDir: DIRS.data,
        deal: otros,
        render: true,
      });
      return {
        slug,
        tema: tema.slug,
        ruta: out.ruta,
        aplicados: out.aplicados,
        lint: out.manifest.lint,
        demo: out.manifest.demo,
        faltantes: out.manifest.faltantes,
        stamp: out.manifest.stamp,
        manifest: out.manifest,
      };
    } catch (error) {
      if (error instanceof BuildError) {
        return reply.code(422).send({ error: error.message, hallazgos: error.findings });
      }
      const message = error instanceof Error ? error.message : String(error);
      return reply.code(500).send({ error: `el build falló: ${message}` });
    }
  });

  app.get('/api/clientes/:slug', async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const manifest = await leerManifest(DIRS.data, slug);
    if (!manifest) return reply.code(404).send({ error: `no hay cliente construido: ${slug}` });
    return { ...manifest, ruta: `/clientes/${slug}/page.html` };
  });

  app.get('/api/temas', async () => ({
    catalogo: HALLMARK.dir,
    anclas: TEMAS.map((t) => ({ slug: t.slug, nombre: t.nombre, arquetipo: t.arquetipo, job: t.job })),
  }));

  app.get('/previews/*', async (req, reply) => {
    const rel = (req.params as Record<string, string>)['*'] ?? '';
    return sendFile(reply, DIRS.templates, rel);
  });

  app.get('/clientes/*', async (req, reply) => {
    const rel = (req.params as Record<string, string>)['*'] ?? '';
    return sendFile(reply, DIRS.data, rel);
  });

  app.get('/temas/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    if (!/^[a-z0-9-]+\.jpg$/.test(file)) return reply.code(400).send({ error: 'nombre de tema inválido' });
    return sendFile(reply, DIRS.themes, file);
  });

  /** Las miniaturas copiadas por `npm run referencias`; en dev las sirve Vite desde web/public. */
  app.get('/referencias/*', async (req, reply) => {
    const rel = (req.params as Record<string, string>)['*'] ?? '';
    return sendFile(reply, path.join(DIRS.public, 'referencias'), rel);
  });

  app.get('/health', async () => ({ ok: true, templates: DIRS.templates, data: DIRS.data }));

  app.get('/', async (_req, reply) => {
    if (hayFrontend) return sendFile(reply, DIRS.web, 'index.html');
    reply.header('content-type', 'text/html; charset=utf-8');
    return `<!doctype html><meta charset="utf-8"><title>webdesign</title>
<body style="font-family:system-ui;padding:2rem;line-height:1.5">
<h1>webdesign · F1</h1>
<p>API lista. Los 3 previews ancla: ${TEMAS.map((t) => `<a href="/previews/${t.slug}/page.html">${escapeHtml(t.slug)}</a>`).join(' · ')}</p>
<p>El estudio corre en la app web (Vite). Rutas: <code>POST /api/propuestas</code>, <code>POST /api/build</code>, <code>GET /api/previews</code>, <code>GET /api/clientes/:slug</code>.</p>
</body>`;
  });

  /**
   * SPA: en el contenedor el frontend compilado comparte origen con la API, así que cualquier GET
   * que no sea de la API devuelve index.html (React decide la vista). Los archivos reales que emite
   * Vite (/assets/*.js, *.css) se sirven tal cual; si no hay frontend compilado no se registra nada
   * y el 404 queda como antes.
   */
  if (hayFrontend) {
    app.setNotFoundHandler(async (req, reply) => {
      if (req.method !== 'GET' || esDeApi(req.url)) return reply.code(404).send({ error: 'no encontrado' });
      const ruta = req.url.split(/[?#]/)[0] || '/';
      // Un `..` en la URL no es una ruta de la SPA: se responde 404, nunca index.html.
      if (/%(2e|2E)|(^|\/)\.{1,2}(\/|$)/.test(ruta)) return reply.code(404).send({ error: 'no encontrado' });
      const rel = ruta.replace(/^\/+/, '');
      const candidato = path.resolve(DIRS.web, rel);
      if (rel && candidato.startsWith(DIRS.web + path.sep) && esArchivo(candidato)) {
        return sendFile(reply, DIRS.web, rel);
      }
      // Un archivo que no existe (con extensión) es un 404, no una ruta de la SPA.
      if (path.extname(rel)) return reply.code(404).send({ error: 'no encontrado' });
      return sendFile(reply, DIRS.web, 'index.html');
    });
  }

  return app;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.WEBDESIGN_PORT || 3000);
  const app = buildServer({ logger: true });
  app
    .listen({ port, host: '0.0.0.0' })
    .then((address) => console.log(`webdesign api en ${address}`))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

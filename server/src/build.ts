import { cp, mkdir, readFile, rename, rm, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { lint, readStamp, scaffold } from './hallmark.ts';
import type { LintReport } from './hallmark.ts';
import type { Arquetipo, Brief } from './brief.ts';
import { replaceText, scanPage, setSlot } from './manifest.ts';
import type { Scan } from './manifest.ts';
import { escapeHtml, temaPorSlug } from './templates.ts';
import type { Tema } from './templates.ts';

export type Manifest = {
  slug: string;
  tema: { slug: string; nombre: string; arquetipo: Arquetipo };
  deal: { modo: 'ancla' | 'deal'; trio: string[]; seed: string | null };
  stamp: string;
  demo: Scan['demo'];
  faltantes: Scan['faltantes'];
  bloques: Scan['bloques'];
  lint: { fails: number; reflex: number; warns: number; waived: number; dismissed: number; render: boolean };
  version: string;
};

export class BuildError extends Error {
  findings: LintReport['findings'];
  constructor(message: string, findings: LintReport['findings'] = []) {
    super(message);
    this.name = 'BuildError';
    this.findings = findings;
  }
}

const VERSION = '0.1.0';

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Un titular de más de 50 caracteres baja de `--text-display` a `--text-display-s`
 * (craft.md 1: «21 to 50, display; 51 to 90, --text-display-s»). Sin esto, la oferta
 * larga de un cliente empuja la acción por debajo del pliegue de 1280 x 800 (Floor 44b).
 */
export function marcarTitularLargo(html: string, slot: string): string {
  const re = new RegExp(`<([a-z][a-z0-9]*)\\b([^>]*\\bdata-field="${slot}"[^>]*)>`, 'i');
  const m = re.exec(html);
  if (!m) return html;
  const attrs = m[2] ?? '';
  if (/\bclass="/.test(attrs)) {
    const nuevos = attrs.replace(/\bclass="([^"]*)"/, (_todo, clases: string) => `class="${clases} hero__long"`);
    return html.replace(m[0], `<${m[1]}${nuevos}>`);
  }
  return html.replace(m[0], `<${m[1]}${attrs} class="hero__long">`);
}

/** Rellena la página ancla con las palabras del brief. Devuelve el HTML y lo que cambió. */
export function rellenarPagina(
  html: string,
  brief: Brief,
  tema: Tema,
): { html: string; aplicados: string[] } {
  let out = html;
  const aplicados: string[] = [];

  for (const [slot, texto] of Object.entries(tema.slots(brief))) {
    if (!texto) continue;
    const res = setSlot(out, slot, escapeHtml(texto));
    if (res.cambios) {
      out = res.html;
      aplicados.push(slot);
    }
  }

  const titular = tema.slots(brief).headline ?? tema.slots(brief).business_name ?? '';
  if (titular.length > 50) out = marcarTitularLargo(out, tema.slots(brief).headline ? 'headline' : 'business_name');

  for (const [from, to] of Object.entries(tema.textos(brief))) {
    out = replaceText(out, from, escapeHtml(to));
  }

  // el <title> y la descripción describen al cliente, no al ejemplo
  out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(brief.negocio)}: ${escapeHtml(brief.oferta)}</title>`);
  out = out.replace(
    /<meta name="description" content="[\s\S]*?">/,
    `<meta name="description" content="${escapeHtml(brief.oferta)}${brief.ciudad ? `. ${escapeHtml(brief.ciudad)}.` : ''}">`,
  );

  return { html: out, aplicados };
}

export type BuildInput = {
  brief: Brief;
  arquetipo: Arquetipo;
  temaSlug: string;
  slug: string;
  templatesDir: string;
  dataDir: string;
  deal?: { trio: string[]; seed: string | null };
  render?: boolean;
};

export type BuildOutput = {
  dir: string;
  ruta: string;
  manifest: Manifest;
  report: LintReport;
  aplicados: string[];
};

/**
 * Pipeline de build por cliente:
 * scaffold del tema → página rellenada → sloplint --render → 0 FAIL obligatorio → manifest.
 * Una página con FAIL no se guarda: se construye en un directorio de trabajo y solo se
 * publica en `data/clientes/<slug>/` cuando el lint pasa.
 */
export async function buildCliente(input: BuildInput): Promise<BuildOutput> {
  const tema = temaPorSlug(input.temaSlug);
  if (!tema) throw new BuildError(`tema desconocido: ${input.temaSlug}`);

  const origen = path.join(input.templatesDir, tema.slug);
  if (!(await exists(path.join(origen, 'page.html')))) {
    throw new BuildError(`el tema ${tema.slug} no tiene página ancla en ${origen}`);
  }

  const staging = path.join(input.dataDir, `.staging-${input.slug}-${randomBytes(3).toString('hex')}`);
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });

  try {
    await scaffold(tema.slug, staging);

    const htmlBase = await readFile(path.join(origen, 'page.html'), 'utf8');
    const cssBase = await readFile(path.join(origen, 'page.css'), 'utf8');
    const { html, aplicados } = rellenarPagina(htmlBase, input.brief, tema);

    await writeFile(path.join(staging, 'page.html'), html, 'utf8');
    await writeFile(path.join(staging, 'page.css'), cssBase, 'utf8');
    if (await exists(path.join(origen, 'assets'))) {
      await cp(path.join(origen, 'assets'), path.join(staging, 'assets'), { recursive: true });
    }

    const report = await lint(path.join(staging, 'page.html'), {
      genre: tema.genero,
      render: input.render !== false,
    });

    if (report.fails > 0) {
      throw new BuildError(
        `el build de ${tema.slug} tiene ${report.fails} FAIL: no se guarda una página con FAIL`,
        report.findings.filter((f) => f.grade === 'FAIL'),
      );
    }

    const scan = scanPage(html);
    const manifest: Manifest = {
      slug: input.slug,
      tema: { slug: tema.slug, nombre: tema.nombre, arquetipo: tema.arquetipo },
      deal: { modo: 'ancla', trio: input.deal?.trio ?? [tema.slug], seed: input.deal?.seed ?? null },
      stamp: await readStamp(path.join(staging, 'page.css')),
      demo: scan.demo,
      faltantes: scan.faltantes,
      bloques: scan.bloques,
      lint: {
        fails: report.fails,
        reflex: report.reflex,
        warns: report.warns,
        waived: report.waived,
        dismissed: report.dismissed,
        render: input.render !== false,
      },
      version: VERSION,
    };
    await writeFile(path.join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    const destino = path.join(input.dataDir, input.slug);
    await rm(destino, { recursive: true, force: true });
    await rename(staging, destino);

    return { dir: destino, ruta: `/clientes/${input.slug}/page.html`, manifest, report, aplicados };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

export type TemplateCheck = {
  slug: string;
  dir: string;
  report: LintReport;
  manifest: Manifest;
};

/**
 * Verifica un preview ancla: `sloplint --render` sobre la página completa y
 * escribe su `manifest.json`. Falla si queda un solo FAIL o un REFLEX sin renunciar.
 */
export async function verificarTemplate(
  templatesDir: string,
  slug: string,
  opts: { render?: boolean } = {},
): Promise<TemplateCheck> {
  const tema = temaPorSlug(slug);
  if (!tema) throw new BuildError(`tema desconocido: ${slug}`);
  const dir = path.join(templatesDir, slug);
  const page = path.join(dir, 'page.html');
  if (!(await exists(page))) throw new BuildError(`no existe ${page}`);

  const report = await lint(page, { genre: tema.genero, render: opts.render !== false });
  if (report.fails > 0) {
    throw new BuildError(`${slug}: ${report.fails} FAIL`, report.findings.filter((f) => f.grade === 'FAIL'));
  }
  if (report.reflex > 0) {
    throw new BuildError(`${slug}: ${report.reflex} REFLEX sin corregir ni renunciar`, report.findings.filter((f) => f.grade === 'REFLEX'));
  }

  const html = await readFile(page, 'utf8');
  const scan = scanPage(html);
  const manifest: Manifest = {
    slug,
    tema: { slug: tema.slug, nombre: tema.nombre, arquetipo: tema.arquetipo },
    deal: { modo: 'ancla', trio: ['editorial', 'dusk', 'pasteup'], seed: null },
    stamp: await readStamp(path.join(dir, 'page.css')),
    demo: scan.demo,
    faltantes: scan.faltantes,
    bloques: scan.bloques,
    lint: {
      fails: report.fails,
      reflex: report.reflex,
      warns: report.warns,
      waived: report.waived,
      dismissed: report.dismissed,
      render: opts.render !== false,
    },
    version: VERSION,
  };
  await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { slug, dir, report, manifest };
}

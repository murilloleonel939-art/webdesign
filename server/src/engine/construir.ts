/**
 * Construcción de un tema del catálogo, de principio a fin y sin modelo en tiempo de ejecución:
 *
 *   scaffold (tokens.css + base.css) → draw (anatomía) → render (page.html + page.css)
 *   → sloplint --render → 0 FAIL obligatorio → manifest.json
 *
 * Si `templates/<slug>/page.html` ya existe, se reutiliza y no se vuelve a construir (caché).
 * Una página con FAIL no se guarda: se construye en un directorio de trabajo y solo se publica
 * en `templates/<slug>/` cuando el lint pasa.
 */
import { cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { draw, lint, readStamp, scaffold } from '../hallmark.ts';
import type { LintReport } from '../hallmark.ts';
import { scanPage } from '../manifest.ts';
import { catalogo, materialDe, oficioDe, temaPorSlug } from './catalogo.ts';
import type { Oficio, TemaCatalogo } from './catalogo.ts';
import { briefDemo, renderPagina } from './render.ts';
import type { Brief } from '../brief.ts';

const VERSION = '0.1.0';

export type ResultadoTema = {
  slug: string;
  nombre: string;
  estado: 'reusado' | 'construido';
  oficio: Oficio;
  dir: string;
  /** Lo que devolvió `sloplint --render` sobre la página que quedó en disco. */
  lint: LintReport;
  /** Sustituciones y ausencias del sorteo, para el reporte. */
  notas: string[];
  ms: number;
  error?: string;
};

export type OpcionesConstruir = {
  templatesDir: string;
  /** Reconstruye aunque exista la página (nunca se usa para "arreglar" un FAIL). */
  force?: boolean;
  /** Brief con el que se escribe la página. Por defecto, el de ejemplo de su oficio. */
  brief?: Brief;
  /** Corre el tier `--render` (por defecto sí: es la puerta de calidad). */
  render?: boolean;
  /** Posición en el catálogo, para el stamp. */
  n?: number;
  total?: number;
};

async function existe(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Distingue una página del motor de una construida a mano. El motor firma su CSS con la línea
 * «motor determinista»; si no está, la página es de otro (los tres anclas de F1, con sus fotos
 * y su estructura) y **no se toca**, ni siquiera con `--force`.
 */
async function esDelMotor(dir: string): Promise<boolean> {
  try {
    const css = await readFile(path.join(dir, 'page.css'), 'utf8');
    return /motor determinista/.test(css);
  } catch {
    return false;
  }
}

/** El seed del sorteo: mismo tema, misma anatomía, en cualquier máquina. */
export function seedDe(slug: string): string {
  return createHash('sha1').update(`webdesign:${slug}`).digest('hex').slice(0, 6);
}

/** El lint de una página ya construida, con el género de su tema. */
export async function lintTema(tema: TemaCatalogo, dir: string, render = true): Promise<LintReport> {
  return lint(path.join(dir, 'page.html'), { genre: tema.genero, render });
}

export async function construirTema(slug: string, opts: OpcionesConstruir): Promise<ResultadoTema> {
  const arranque = Date.now();
  const temas = await catalogo();
  const tema = temaPorSlug(temas, slug);
  if (!tema) throw new Error(`tema desconocido: ${slug}`);
  const dir = path.join(opts.templatesDir, slug);
  const oficio = oficioDe(tema);

  // caché: la página ya existe y no se pidió reconstruir; y una página hecha a mano manda
  const yaHay = await existe(path.join(dir, 'page.html'));
  const propia = yaHay ? await esDelMotor(dir) : false;
  if (yaHay && (!opts.force || !propia)) {
    const report = await lintTema(tema, dir, opts.render !== false);
    return {
      slug,
      nombre: tema.nombre,
      estado: 'reusado',
      oficio,
      dir,
      lint: report,
      notas: yaHay && !propia ? ['página hecha a mano: el motor no la reescribe'] : [],
      ms: Date.now() - arranque,
    };
  }

  const staging = path.join(opts.templatesDir, `.staging-${slug}-${createHash('sha1').update(String(Date.now())).digest('hex').slice(0, 6)}`);
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });

  try {
    await scaffold(slug, staging);

    const anatomía = await draw(materialDe(oficio), oficio, slug, { seed: seedDe(slug) });
    const notas: string[] = [];
    const brief = opts.brief ?? briefDemo(oficio);

    // la anatomía manda, pero si pide una postura que aún no existe se usa el respaldo y se anota
    const POSTURAS = ['Poster', 'Stage', 'Ledge', 'Settled', 'Banner', 'Corridor', 'Counter', 'Index'];
    if (!POSTURAS.includes(anatomía.hero)) {
      notas.push(`postura ${anatomía.hero} sin implementación: se usa Ledge`);
      anatomía.hero = 'Ledge';
    }
    const NAVS = [
      'edge-aligned',
      'floating pill',
      'masthead',
      'slab',
      'search-led bar',
      'banner over a retracting bar',
    ];
    if (!NAVS.includes(anatomía.nav)) {
      notas.push(`nav ${anatomía.nav} sin implementación: se usa edge-aligned`);
      anatomía.nav = 'edge-aligned';
    }
    const FOOTERS = ['mast', 'statement', 'colophon block', 'newsletter-first', 'letter close', 'index columns'];
    if (!FOOTERS.includes(anatomía.footer)) {
      notas.push(`footer ${anatomía.footer} sin implementación: se usa mast`);
      anatomía.footer = 'mast';
    }

    const { html, css } = renderPagina({
      tema,
      draw: anatomía,
      brief,
      oficio,
      deal: { n: opts.n ?? 1, total: opts.total ?? temas.length, seed: anatomía.seed },
      notas,
    });

    await writeFile(path.join(staging, 'page.html'), html, 'utf8');
    await writeFile(path.join(staging, 'page.css'), css, 'utf8');

    let report = await lint(path.join(staging, 'page.html'), {
      genre: tema.genero,
      render: opts.render !== false,
    });

    // Un REFLEX que nace en `tokens.css` o `base.css` es del material del tema, que escribe el
    // scaffold del skill: el motor no lo edita. Se renuncia por escrito, con su motivo, y se
    // vuelve a medir; un FAIL nunca se renuncia.
    const ajenos = report.findings.filter(
      (f) => (f.grade === 'REFLEX' || f.grade === 'WARN') && /(tokens|base)\.css$/.test(f.file),
    );
    if (ajenos.length) {
      const motivos: Record<string, string> = {
        '22': 'el neutro sin croma lo escribe el scaffold del tema en sus tokens; el motor no edita el material del catálogo',
        '7b': 'el blanco puro viene del bloque de tokens del tema, no de la página que monta el motor',
        '1': 'la escala tipográfica del tema la fija el scaffold con dos familias declaradas en sus tokens',
        '23': 'la veladura de acento sobre un hueco de imagen la escribe el base.css del tema, no la página',
      };
      const vistos = new Set<string>();
      const lineas = ajenos
        .filter((f) => !vistos.has(f.gate) && vistos.add(f.gate))
        .map((f) => {
          const motivo = motivos[f.gate.replace(/[a-z]+$/, '')] ?? motivos[f.gate] ?? 'la regla apunta a los tokens del tema, que el motor recibe sin editar';
          return `/* Hallmark · waive ${f.gate} · ${f.evidence.replace(/\*\//g, '')} · ${motivo} */`;
        });
      const css = await readFile(path.join(staging, 'page.css'), 'utf8');
      const partes = css.split('\n');
      // el stamp ocupa las tres primeras líneas: las renuncias van justo detrás, dentro de las 40
      const conRenuncias = [...partes.slice(0, 3), ...lineas, ...partes.slice(3)].join('\n');
      await writeFile(path.join(staging, 'page.css'), conRenuncias, 'utf8');
      const puertas = [...new Set(ajenos.map((f) => f.gate))];
      for (const g of puertas) notas.push(`renuncia ${g} en tokens del tema`);
      report = await lint(path.join(staging, 'page.html'), {
        genre: tema.genero,
        render: opts.render !== false,
      });
    }

    if (report.fails > 0) {
      const detalle = report.findings
        .filter((f) => f.grade === 'FAIL')
        .map((f) => `  FAIL ${f.gate} :${f.line} ${f.evidence}`)
        .join('\n');
      throw new Error(`${slug}: ${report.fails} FAIL, no se guarda\n${detalle}`);
    }

    const scan = scanPage(html);
    const manifest = {
      slug,
      tema: { slug: tema.slug, nombre: tema.nombre, genero: tema.genero, oficio },
      deal: { modo: 'catalogo' as const, seed: anatomía.seed, total: opts.total ?? temas.length },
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
        render: opts.render !== false,
      },
      version: VERSION,
    };
    await writeFile(path.join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    await rm(dir, { recursive: true, force: true });
    await mkdir(path.dirname(dir), { recursive: true });
    await rename(staging, dir);

    return {
      slug,
      nombre: tema.nombre,
      estado: 'construido',
      oficio,
      dir,
      lint: report,
      notas,
      ms: Date.now() - arranque,
    };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Las 4 propuestas de F1.5.
 *
 * `theme.mjs deal` evalúa los 50 temas del catálogo y devuelve los mejores para el prompt
 * (traducido antes por `conceptos.ts`) y el género. Aquí se piden 4 en JSON y se enriquecen con
 * lo que la pantalla necesita: miniatura servible, motivo con los `hits` reales y si el tema ya
 * está construido. No se inventa ningún puntaje: `fit` y `hits` vienen del skill.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { HALLMARK, deal as dealReal } from './hallmark.ts';
import type { Deal, DealtTheme } from './hallmark.ts';
import { generoDe, inferirArquetipo } from './brief.ts';
import type { Arquetipo, Brief } from './brief.ts';
import { traducirBrief } from './conceptos.ts';
import type { Traduccion } from './conceptos.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

export type EstadoPropuesta = 'listo' | 'por_construir';

export type Propuesta = {
  slug: string;
  nombre: string;
  genero: string;
  material: string;
  postura: string;
  /** Los `hits` que devolvió `deal`, o la razón honesta de que no haya ninguno. */
  motivo: string;
  /** Ruta servible desde la app: `/referencias/<slug>.jpg`. */
  miniatura: string;
  /** Hay copia de la miniatura en `web/public/referencias/`. */
  tiene_miniatura: boolean;
  /** `listo` si `templates/<slug>/page.html` existe; `por_construir` si hay que construirlo. */
  estado: EstadoPropuesta;
  fit: number;
  hits: string[];
};

export type LotePropuestas = {
  arquetipo: Arquetipo;
  genero: string;
  /** Cuántos temas se puntuaron: el catálogo entero. */
  evaluados: number;
  seed: string;
  prompt: string;
  conceptos: Traduccion;
  propuestas: Propuesta[];
};

export type OpcionesPropuestas = {
  arquetipo?: Arquetipo;
  /** Raíz de los temas ya construidos. */
  templatesDir?: string;
  /** Dónde viven las miniaturas copiadas. */
  referenciasDir?: string;
  /** Cuántas propuestas: 4 por contrato de F1.5. */
  n?: number;
  /** Inyectable para pruebas: es la llamada a `theme.mjs deal`. */
  deal?: (genre: string, prompt: string, opts?: { n?: number }) => Promise<Deal>;
};

/** El catálogo completo, leído de su índice. Si no se puede leer, no se finge un número. */
async function contarCatalogo(): Promise<number> {
  try {
    const raw = await readFile(path.join(HALLMARK.dir, 'references/themes/index.json'), 'utf8');
    const data = JSON.parse(raw) as { themes?: unknown[] };
    return Array.isArray(data.themes) ? data.themes.length : 0;
  } catch {
    return 0;
  }
}

function motivoDe(tema: DealtTheme, genero: string): string {
  if (tema.hits.length) return `encaja: ${tema.hits.join(', ')}`;
  const porGenero = tema.genre === genero ? 'su género' : 'un género vecino';
  return `sin coincidencias: entra por ${porGenero} y rotación`;
}

/**
 * Pide las propuestas a `theme.mjs deal` y las enriquece.
 * Falla si el reparto no alcanza 4: una lista corta silenciosa sería mentir sobre el análisis.
 */
export async function propuestasDe(brief: Brief, opts: OpcionesPropuestas = {}): Promise<LotePropuestas> {
  const n = opts.n ?? 4;
  const arquetipo = opts.arquetipo ?? inferirArquetipo(brief.sector);
  const genero = generoDe(arquetipo);
  const templatesDir = opts.templatesDir ?? path.join(ROOT, 'templates');
  const referenciasDir = opts.referenciasDir ?? path.join(ROOT, 'web/public/referencias');
  const deal = opts.deal ?? dealReal;

  const conceptos = traducirBrief(brief);
  const reparto = await deal(genero, conceptos.prompt, { n });

  if (reparto.deal.length < n) {
    throw new Error(
      `theme.mjs deal devolvió ${reparto.deal.length} de ${n} propuestas para «${conceptos.prompt}»; ` +
        'no se rellena con temas inventados',
    );
  }

  const propuestas: Propuesta[] = reparto.deal.slice(0, n).map((tema) => {
    const construido = existsSync(path.join(templatesDir, tema.slug, 'page.html'));
    return {
      slug: tema.slug,
      nombre: tema.name,
      genero: tema.genre,
      material: tema.material,
      postura: tema.posture,
      motivo: motivoDe(tema, genero),
      miniatura: `/referencias/${tema.slug}.jpg`,
      tiene_miniatura: existsSync(path.join(referenciasDir, `${tema.slug}.jpg`)),
      estado: construido ? 'listo' : 'por_construir',
      fit: tema.fit,
      hits: tema.hits,
    };
  });

  return {
    arquetipo,
    genero,
    evaluados: await contarCatalogo(),
    seed: reparto.seed,
    prompt: conceptos.prompt,
    conceptos,
    propuestas,
  };
}

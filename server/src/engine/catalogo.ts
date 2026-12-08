/**
 * El catálogo de 50 temas, leído del skill (solo lectura) y el oficio de cada uno.
 *
 * El motor no llama a ningún modelo: el oficio (`job`) sale de los `keywords` reales del tema,
 * con el género como respaldo, y el material de la página sale del oficio. Es una tabla, no una
 * corazonada: si cambia, cambia el reparto y se puede leer aquí.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { HALLMARK } from '../hallmark.ts';

export type TemaCatalogo = {
  slug: string;
  nombre: string;
  genero: string;
  postura: string;
  material: string;
  keywords: string[];
  paper: { band: string; L: number; hue: number };
  display: { class: string; face: string };
  accent: { band: string; hue: number };
  photo?: string;
};

/**
 * La forma cruda del índice del skill: usa `genre`, `posture` y `name` en inglés.
 * Se normaliza una sola vez aquí para que el resto del motor hable en castellano.
 */
type TemaCrudo = {
  slug: string;
  name: string;
  genre: string;
  posture: string;
  material: string;
  keywords: string[];
  paper: { band: string; L: number; hue: number };
  display: { class: string; face: string };
  accent: { band: string; hue: number };
  photo?: string;
};

function normalizar(t: TemaCrudo): TemaCatalogo {
  if (!t.slug || !t.genre) throw new Error(`entrada de tema incompleta en el índice: ${JSON.stringify(t).slice(0, 120)}`);
  return {
    slug: t.slug,
    nombre: t.name,
    genero: t.genre,
    postura: t.posture,
    material: t.material,
    keywords: Array.isArray(t.keywords) ? t.keywords : [],
    paper: t.paper,
    display: t.display,
    accent: t.accent,
    ...(t.photo ? { photo: t.photo } : {}),
  };
}

/** Los diez oficios que reconoce `theme.mjs draw --job`. */
export const OFICIOS = [
  'subscribe',
  'book',
  'visit',
  'attend',
  'buy',
  'try',
  'sign up',
  'hire',
  'join',
  'listen',
] as const;

export type Oficio = (typeof OFICIOS)[number];

/**
 * Palabras del catálogo que apuntan a cada oficio. Se comparan con los `keywords` reales de
 * `references/themes/*.md` (50 temas), no con palabras inventadas: por eso una palabra que no
 * exista en el catálogo no puede ganar el desempate.
 */
const PALABRAS_DE_OFICIO: Record<Oficio, string[]> = {
  subscribe: ['newsletter', 'journal', 'essay', 'writing', 'publishing', 'magazine', 'newspaper', 'letter', 'dispatch', 'issue', 'archive', 'reading'],
  listen: ['music', 'record', 'album', 'artist', 'label', 'sound', 'song', 'playlist', 'concert', 'vinyl', 'audio'],
  attend: ['festival', 'conference', 'event', 'programme', 'lineup', 'ticket', 'talk', 'summit', 'exhibition', 'season', 'schedule'],
  book: ['restaurant', 'menu', 'kitchen', 'dinner', 'lunch', 'bar', 'cafe', 'coffee', 'hotel', 'stay', 'food', 'chef', 'wine', 'reservation'],
  buy: ['shop', 'product', 'goods', 'order', 'sale', 'store', 'boutique', 'craft', 'handmade', 'object', 'small-batch', 'retail', 'delivery'],
  join: ['gym', 'club', 'community', 'membership', 'training', 'fitness', 'course', 'class', 'workshop', 'school', 'practice'],
  visit: ['gallery', 'museum', 'bookshop', 'library', 'garden', 'visit', 'exhibition', 'shop', 'studio', 'opening', 'hours', 'room'],
  try: ['app', 'tool', 'software', 'device', 'product', 'hardware', 'dashboard', 'editor', 'browser', 'plugin', 'sensor', 'demo'],
  'sign up': ['saas', 'api', 'platform', 'developer', 'infra', 'b2b', 'enterprise', 'cloud', 'data', 'payment', 'finance', 'payroll', 'pricing'],
  hire: ['studio', 'agency', 'design', 'architecture', 'photographer', 'portfolio', 'client', 'case', 'brand', 'writer', 'lawyer', 'consult', 'firm', 'practice'],
};

const OFICIO_POR_GENERO: Record<string, Oficio> = {
  editorial: 'hire',
  'modern-minimal': 'sign up',
  atmospheric: 'visit',
  playful: 'visit',
};

/** El material de la página (lo que puede mostrar) según el oficio. */
const MATERIAL_POR_OFICIO: Record<Oficio, 'photo' | 'product' | 'words'> = {
  visit: 'photo',
  book: 'photo',
  buy: 'photo',
  attend: 'photo',
  listen: 'photo',
  join: 'photo',
  try: 'product',
  'sign up': 'product',
  hire: 'words',
  subscribe: 'words',
};

/** Todos los oficios, en el orden en que se prueban los empates: el primero gana. */
export function oficioDe(tema: TemaCatalogo): Oficio {
  const kws = new Set(tema.keywords.map((k) => k.toLowerCase()));
  let mejor: Oficio | null = null;
  let puntaje = 0;
  for (const oficio of OFICIOS) {
    const hits = PALABRAS_DE_OFICIO[oficio].filter((w) => kws.has(w)).length;
    if (hits > puntaje) {
      puntaje = hits;
      mejor = oficio;
    }
  }
  return mejor ?? OFICIO_POR_GENERO[tema.genero] ?? 'hire';
}

export function materialDe(oficio: Oficio): 'photo' | 'product' | 'words' {
  return MATERIAL_POR_OFICIO[oficio];
}

let cache: TemaCatalogo[] | null = null;

/** Lee el índice de los 50 temas que mantiene el skill. Nunca escribe en él. */
export async function catalogo(dir: string = HALLMARK.dir): Promise<TemaCatalogo[]> {
  if (cache) return cache;
  const raw = await readFile(path.join(dir, 'references/themes/index.json'), 'utf8');
  const data = JSON.parse(raw) as { themes?: TemaCrudo[] };
  if (!Array.isArray(data.themes) || !data.themes.length) {
    throw new Error(`el catálogo del skill no tiene temas: ${path.join(dir, 'references/themes/index.json')}`);
  }
  cache = data.themes.map(normalizar);
  return cache;
}

export function temaPorSlug(temas: TemaCatalogo[], slug: string): TemaCatalogo | undefined {
  return temas.find((t) => t.slug === slug);
}

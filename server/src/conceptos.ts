/**
 * Traductor de conceptos: brief en español → vocabulario del catálogo de Hallmark.
 *
 * `theme.mjs deal` puntúa con los `keywords` de `references/themes/*.md`, que están en inglés.
 * Con un brief en español el puntaje cae a `fit 2` y cero coincidencias, y el reparto acaba
 * eligiendo por género y rotación. Esta capa traduce antes de llamar a `deal`; no toca el skill
 * (es de solo lectura) ni llama a ningún modelo: es un diccionario editable más normalización.
 *
 * Decisión: el prompt que se manda a `deal` se arma **solo** con términos del catálogo, no con
 * el texto del cliente. Por construcción no puede volver a colarse una palabra en español, y el
 * nombre del negocio («Barro Vivo»), que no es vocabulario de diseño, no ensucia el puntaje.
 */
import type { Brief } from './brief.ts';

export type Coincidencia = { clave: string; terminos: string[] };

export type Traduccion = {
  /** Lo que se le pasa a `deal --prompt`. Vacío si no se reconoció nada. */
  prompt: string;
  /** Términos del catálogo, sin repetir y en orden de aparición. */
  terminos: string[];
  /** Qué se reconoció y con qué términos, para poder mostrar el motivo. */
  coincidencias: Coincidencia[];
  /** ≥1 coincidencia en el brief. */
  reconocido: boolean;
  /** Solo se reconoció el campo `sector`, no la oferta ni el negocio. */
  soloSector: boolean;
  /** Explicación en castellano cuando hace falta. `null` si la traducción fue completa. */
  aviso: string | null;
};

/**
 * Diccionario editable: clave en español (minúsculas, sin tildes, como mucho tres palabras) →
 * términos tal como aparecen en los `keywords` del catálogo. Los plurales y las mayúsculas los
 * resuelve `normalizar`, no hace falta escribir cada variante.
 *
 * Regla de oro: **cada término de la derecha tiene que existir en los `keywords` reales** de
 * `references/themes/*.md`. Un término inventado no puntúa nunca y hunde el reparto: por eso el
 * despacho jurídico dejó de pedir `hire` y `legal` —que ningún tema declara— y pide `family`,
 * `practice` y `trust`, que sí. Los términos gastronómicos (`menu`, `kitchen`, `visit`) se
 * cambiaron igual: el catálogo no tiene vocabulario de restaurante, tiene `food`, `wine` y `bar`.
 */
export const DICCIONARIO: Record<string, string[]> = {
  // ------------------------------------------------------------------ cerámica y oficios
  ceramica: ['ceramics', 'pottery', 'studio'],
  alfareria: ['ceramics', 'pottery', 'kiln'],
  ceramista: ['ceramics', 'pottery', 'maker'],
  barro: ['ceramics', 'pottery'],
  arcilla: ['ceramics', 'pottery', 'glaze'],
  esmalte: ['glaze', 'kiln', 'firing'],
  horno: ['kiln', 'firing', 'heat'],
  'pieza de ceramica': ['ceramics', 'object', 'small-batch'],
  taller: ['workshop', 'handmade'],
  clases: ['workshop', 'course', 'schedule'],
  curso: ['course', 'workshop', 'programme'],
  'clases semanales': ['workshop', 'course', 'weekly', 'timetable'],
  semanal: ['weekly', 'timetable'],
  aprender: ['learning', 'workshop', 'course'],
  artesania: ['handmade', 'craft', 'maker'],
  artesanal: ['handmade', 'craft'],
  artesano: ['maker', 'handmade', 'craft'],
  'hecho a mano': ['handmade'],
  'hecha a mano': ['handmade'],
  manualidades: ['craft', 'handmade', 'workshop'],
  costura: ['weaving', 'textile', 'cloth'],
  sastreria: ['atelier', 'couture', 'fabric'],
  tejido: ['weaving', 'textile', 'wool'],
  textil: ['textile', 'fabric', 'cloth', 'linen'],
  zapateria: ['repair', 'craft', 'handmade'],
  calzado: ['repair', 'craft', 'handmade'],
  cuero: ['craft', 'handmade', 'fabric'],
  carpinteria: ['furniture', 'timber', 'workshop'],
  muebles: ['furniture', 'timber', 'interiors'],
  joyeria: ['object', 'small-batch', 'gallery'],
  imprenta: ['print studio', 'riso', 'small press'],
  serigrafia: ['screen print', 'print studio', 'poster'],
  encuadernacion: ['bookshop', 'print', 'edition'],
  papeleria: ['bookshop', 'library', 'catalogue'],
  floristeria: ['botanical', 'nursery', 'plants'],
  vivero: ['nursery', 'plants', 'seed'],

  // --------------------------------------------------------------- alimentos y hostelería
  restaurante: ['food', 'wine', 'bar'],
  cocina: ['food', 'bakery', 'coffee'],
  comida: ['food', 'bakery', 'wine'],
  cafeteria: ['coffee', 'roastery', 'bakery'],
  cafe: ['coffee', 'roastery'],
  panaderia: ['bakery', 'coffee'],
  cerveceria: ['brewery', 'bar', 'craft drink'],
  cerveza: ['brewery', 'drinks', 'craft drink'],
  bar: ['bar', 'drinks', 'venue'],
  vinateria: ['wine', 'wine bar', 'cellar'],
  vinos: ['wine', 'vineyard', 'cellar'],
  destileria: ['distillery', 'gin', 'botanicals'],
  postres: ['food', 'treats', 'bakery'],
  heladeria: ['food', 'treats', 'fruit'],
  dulces: ['treats', 'food'],
  mercado: ['market', 'fair', 'stall'],
  feria: ['fair', 'market', 'festival', 'exhibitors'],
  tienda: ['shop', 'retail', 'small business'],
  venta: ['sale', 'shop', 'order'],
  hotel: ['hotel', 'hospitality', 'stay'],
  hostal: ['hotel', 'stay', 'resort'],
  alojamiento: ['stay', 'hospitality', 'resort'],
  turismo: ['travel', 'trip', 'itinerary'],
  viajes: ['travel', 'itinerary', 'booking'],

  // ------------------------------------------------------------------- servicios y oficios
  abogado: ['family', 'practice', 'trust'],
  juridico: ['family', 'trust', 'records'],
  despacho: ['practice', 'trust', 'studio'],
  derecho: ['records', 'rights', 'trust'],
  contador: ['accounting', 'bookkeeping', 'ledger'],
  contabilidad: ['accounting', 'bookkeeping', 'ledger', 'treasury'],
  consultoria: ['agency', 'practice', 'trust'],
  arquitectura: ['architecture', 'architect', 'planning'],
  arquitecto: ['architecture', 'architect', 'drawings'],
  construccion: ['construction', 'contractor', 'engineering'],
  obra: ['construction', 'contractor', 'site'],
  ingenieria: ['engineering', 'technical', 'structural'],
  clinica: ['clinic', 'health', 'patients'],
  medico: ['health', 'clinic', 'medicine'],
  odontologia: ['clinic', 'health', 'patients'],
  salud: ['health', 'care', 'wellness'],
  terapia: ['care', 'calm', 'breathing'],
  psicologia: ['care', 'calm', 'family'],
  farmacia: ['pharmacy', 'medicine', 'prescription'],
  veterinaria: ['care', 'clinic', 'family'],
  seguros: ['trust', 'compliance', 'records'],
  educacion: ['school', 'learning', 'programme'],
  escuela: ['school', 'programme', 'course'],
  academia: ['academy', 'school', 'course'],
  gimnasio: ['gym', 'training', 'fitness'],
  entrenamiento: ['training', 'fitness', 'performance'],
  yoga: ['wellness', 'breathing', 'calm'],
  pilates: ['wellness', 'training', 'calm'],
  deporte: ['sport', 'training', 'fitness'],
  natacion: ['swim', 'pool', 'wellness'],
  peluqueria: ['care', 'studio', 'showroom'],
  estetica: ['care', 'wellness', 'showroom'],
  fotografia: ['photographer', 'photography', 'photo studio'],
  fotografo: ['photographer', 'photography', 'portrait'],
  diseno: ['typography', 'portfolio', 'art direction'],
  agencia: ['agency', 'campaign', 'brand story'],
  marca: ['brand identity', 'branding', 'brand system'],
  marketing: ['campaign', 'brand story', 'agency'],
  inmobiliaria: ['listings', 'directory', 'places'],
  ferreteria: ['tools', 'hardware', 'supplier'],
  mecanico: ['repair', 'hardware', 'machinery'],
  energia: ['energy', 'sensor', 'infrastructure'],
  coworking: ['space', 'membership', 'community'],
  mascotas: ['care', 'family', 'clinic'],

  // --------------------------------------------------------------------------- tecnología
  software: ['saas', 'platform', 'product'],
  aplicacion: ['app', 'product', 'platform'],
  plataforma: ['platform', 'saas', 'infrastructure'],
  fintech: ['fintech', 'payments', 'treasury'],
  pagos: ['payments', 'settlement', 'payouts'],
  datos: ['data', 'analytics', 'dashboard'],
  'inteligencia artificial': ['ai tool', 'llm', 'model', 'agent'],
  automatizacion: ['automation', 'workflow', 'devops'],
  nube: ['serverless', 'infrastructure', 'runtime'],
  seguridad: ['audit', 'compliance', 'monitoring'],
  logistica: ['logistics', 'fleet', 'dispatch'],
  envios: ['delivery', 'dispatch', 'logistics'],

  // ------------------------------------------------------------- cultura, prensa, comunidad
  musica: ['music', 'record label', 'gig'],
  discos: ['record label', 'vinyl', 'label'],
  cine: ['film', 'video', 'vfx'],
  audiovisual: ['film', 'video', 'sound'],
  podcast: ['podcast', 'audio', 'sound'],
  editorial: ['publication', 'magazine', 'editorial'],
  revista: ['magazine', 'editorial', 'issue'],
  libro: ['bookshop', 'publication', 'catalogue'],
  periodico: ['newspaper', 'journalism', 'local news'],
  noticias: ['newsletter', 'journalism', 'press'],
  fundacion: ['mission', 'community', 'non-profit'],
  ong: ['activism', 'mission', 'community'],
  museo: ['museum', 'gallery', 'archive'],
  galeria: ['gallery', 'exhibition', 'curatorial'],
  teatro: ['venue', 'live show', 'festival'],
  finca: ['farm', 'harvest', 'rural'],
  agricola: ['farm', 'agriculture', 'harvest'],
  campo: ['farm', 'rural', 'field'],
  apicultura: ['apiary', 'honey', 'preserves'],
  moda: ['fashion', 'streetwear', 'lookbook'],
  ropa: ['fashion', 'streetwear', 'collection'],
  perfume: ['fragrance', 'atelier', 'luxury'],
  cosmetica: ['skincare', 'sunscreen', 'wellness'],
};

/** Minúsculas, sin tildes, solo letras y números; una palabra por token. */
export function normalizar(texto: string): string[] {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Formas en que se puede escribir una misma palabra: singular y plural conviven en el índice. */
function variantes(token: string): string[] {
  const out = new Set([token]);
  if (token.endsWith('es') && token.length > 4) out.add(token.slice(0, -2));
  if (token.endsWith('s') && token.length > 3) out.add(token.slice(0, -1));
  return [...out];
}

/** Todas las escrituras de una clave, para comparar contra las variantes del texto. */
function combinaciones(tokens: string[]): string[] {
  let out = [''];
  for (const token of tokens) {
    const formas = variantes(token);
    const next: string[] = [];
    for (const base of out) for (const forma of formas) next.push(base ? `${base} ${forma}` : forma);
    out = next;
  }
  return out;
}

const INDICE: Map<string, { clave: string; terminos: string[] }> = (() => {
  const index = new Map<string, { clave: string; terminos: string[] }>();
  for (const [clave, terminos] of Object.entries(DICCIONARIO)) {
    const tokens = normalizar(clave);
    if (!tokens.length) continue;
    const entrada = { clave: tokens.join(' '), terminos };
    for (const forma of combinaciones(tokens)) if (!index.has(forma)) index.set(forma, entrada);
  }
  return index;
})();

/** Cuántas palabras puede tener una clave del diccionario, para probar primero las frases. */
const MAX_CLAVE = Math.max(...Object.keys(DICCIONARIO).map((c) => normalizar(c).length));

/**
 * Busca en el texto las claves del diccionario, primero las frases largas y después las palabras
 * sueltas, sin reutilizar los tokens ya consumidos. Una palabra de una o dos letras («de», «a»)
 * solo puede entrar dentro de una frase, nunca sola.
 */
export function buscarCoincidencias(texto: string): Coincidencia[] {
  const tokens = normalizar(texto);
  const usados = new Array<boolean>(tokens.length).fill(false);
  const encontradas: Coincidencia[] = [];

  for (let largo = MAX_CLAVE; largo >= 1; largo--) {
    for (let i = 0; i + largo <= tokens.length; i++) {
      if (usados.slice(i, i + largo).some(Boolean)) continue;
      const ventana = tokens.slice(i, i + largo);
      if (largo === 1 && (ventana[0] ?? '').length < 3) continue;
      for (const forma of combinaciones(ventana)) {
        const entrada = INDICE.get(forma);
        if (!entrada) continue;
        encontradas.push({ clave: entrada.clave, terminos: [...entrada.terminos] });
        for (let k = i; k < i + largo; k++) usados[k] = true;
        i += largo - 1;
        break;
      }
    }
  }
  return encontradas;
}

export function promptDe(terminos: string[]): string {
  return [...new Set(terminos.map((t) => t.trim()).filter(Boolean))].join(' ');
}

/** Traduce un texto suelto: «cerámica» → ceramics, pottery, studio. */
export function traducirConceptos(texto: string): { terminos: string[]; coincidencias: Coincidencia[] } {
  const coincidencias = buscarCoincidencias(texto);
  return { terminos: [...new Set(coincidencias.flatMap((c) => c.terminos))], coincidencias };
}

/**
 * Traduce el brief completo. El contexto (negocio, oferta, material) manda; el sector es la red
 * de seguridad. Si solo se reconoce el sector se dice (`soloSector`), y si no se reconoce nada se
 * devuelve un prompt vacío con un aviso explícito: nunca un mapeo vacío y silencioso.
 */
export function traducirBrief(brief: Brief): Traduccion {
  const contexto = buscarCoincidencias(`${brief.oferta} ${brief.negocio} ${brief.material}`);
  const sector = buscarCoincidencias(brief.sector);
  // una misma clave puede aparecer en la oferta y en el sector: se declara una sola vez
  const vistos = new Set<string>();
  const coincidencias = [...contexto, ...sector].filter((c) => {
    const firma = `${c.clave}|${c.terminos.join(',')}`;
    if (vistos.has(firma)) return false;
    vistos.add(firma);
    return true;
  });

  const terminos = [...new Set(coincidencias.flatMap((c) => c.terminos))];
  const reconocido = terminos.length > 0;
  const soloSector = contexto.length === 0 && sector.length > 0;

  let aviso: string | null = null;
  if (!reconocido) {
    aviso =
      `no se reconoció ningún concepto ni en el contexto ni en el sector «${brief.sector}»: ` +
      'el reparto va por género y rotación, sin coincidencias de vocabulario';
  } else if (soloSector) {
    aviso =
      `la oferta y el material no dieron coincidencias; se usan solo los términos del sector ` +
      `«${brief.sector}» (${terminos.join(', ')})`;
  }

  return { prompt: promptDe(terminos), terminos, coincidencias, reconocido, soloSector, aviso };
}

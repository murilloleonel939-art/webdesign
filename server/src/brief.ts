/** Los 7 campos del brief. Es todo lo que el sistema sabe del cliente antes de diseñar. */
export type Brief = {
  negocio: string;
  sector: string;
  ciudad: string;
  oferta: string;
  tono: Tono;
  cta: string;
  material: string;
};

/** Tono es un extremo, nunca "limpio y moderno" (SKILL.md § 1). */
export const TONOS = [
  'editorial',
  'brutalist',
  'soft',
  'utilitarian',
  'luxury',
  'playful',
  'technical',
  'austere',
] as const;

export type Tono = (typeof TONOS)[number];

export type Arquetipo = 'autoridad' | 'producto' | 'local';

export type BriefError = { campo: keyof Brief | 'brief'; motivo: string };

export type BriefOk = {
  ok: true;
  brief: Brief;
  arquetipo: Arquetipo;
  genero: string;
  tema_ancla: string;
  para_quien: string;
  cta_verbo: string;
};

export type BriefFail = { ok: false; errores: BriefError[] };

export type BriefResult = BriefOk | BriefFail;

export const CAMPOS: { campo: keyof Brief; label: string; ayuda: string; max: number }[] = [
  { campo: 'negocio', label: 'Negocio', ayuda: 'El nombre tal como está en el letrero.', max: 60 },
  { campo: 'sector', label: 'Sector', ayuda: 'A qué se dedica, en dos o tres palabras.', max: 80 },
  { campo: 'ciudad', label: 'Ciudad', ayuda: 'Dónde atiende, con el barrio si importa.', max: 60 },
  { campo: 'oferta', label: 'Oferta', ayuda: 'Lo que vende o resuelve, sin adjetivos.', max: 160 },
  { campo: 'tono', label: 'Tono extremo', ayuda: 'Un extremo, no un término medio.', max: 20 },
  { campo: 'cta', label: 'Acción', ayuda: 'Lo que el visitante tiene que hacer.', max: 60 },
  { campo: 'material', label: 'Material disponible', ayuda: 'Fotos, cifras, reseñas: lo que el cliente puede entregar hoy.', max: 400 },
];

/* Arquetipo ← sector. El cliente puede cambiarlo después, en la tríada. */
const SECTOR_MAP: { arquetipo: Arquetipo; patron: RegExp }[] = [
  {
    arquetipo: 'producto',
    patron: /saas|software|app\b|aplicaci|plataforma|fintech|api\b|b2b|tecnolog|startup|datos|nube|inteligencia artificial|\bia\b|ecommerce|e-commerce|tienda en l|marketplace|agencia digital/i,
  },
  {
    arquetipo: 'local',
    patron: /restaurant|bar\b|caf[eé]|panader|taller|ferreter|gimnasio|peluquer|zapater|florister|tienda|mercado|feria|barrio|helader|pizzer|comida|sastrer|lavander|veterinar|cervecer|dulcer|papeler|droguer|bodega|artesan/i,
  },
  {
    arquetipo: 'autoridad',
    patron: /jur[ií]dic|legal|abogad|despacho|consultor|cl[ií]nica|m[eé]dic|salud|odontolog|arquitect|estudio|contador|auditor|notar|ingenier|finanzas personales|seguros|educaci|academia|escuela|fundaci|terapia|psicolog/i,
  },
];

const TEMA_ANCLA: Record<Arquetipo, string> = {
  autoridad: 'editorial',
  producto: 'dusk',
  local: 'pasteup',
};

const GENERO: Record<Arquetipo, string> = {
  autoridad: 'editorial',
  producto: 'modern-minimal',
  local: 'playful',
};

const PARA_QUIEN: Record<Arquetipo, string> = {
  autoridad:
    'Para quien necesita confiar antes de escribir: el criterio se ve en el orden de la página, no en una promesa.',
  producto:
    'Para quien ya entendió el problema y está comparando: la página muestra el producto funcionando, no lo describe.',
  local:
    'Para el vecino que decide en diez segundos: el precio, el horario y la dirección están por delante de todo.',
};

const CTA_VERBO: Record<string, string> = {
  'pedir cita': 'pedir cita',
  reservar: 'reservar',
  comprar: 'comprar',
  llamar: 'llamar',
  escribir: 'escribir',
  'pedir presupuesto': 'pedir presupuesto',
  cotizar: 'cotizar',
  suscribir: 'suscribirse',
  probar: 'probar',
  visitar: 'visitar',
  unirse: 'unirse',
};

export function inferirArquetipo(sector: string): Arquetipo {
  for (const row of SECTOR_MAP) if (row.patron.test(sector)) return row.arquetipo;
  return 'autoridad';
}

export function ctaVerbo(cta: string): string {
  const key = cta.trim().toLowerCase();
  if (CTA_VERBO[key]) return CTA_VERBO[key];
  const first = key.split(/\s+/)[0] ?? '';
  return CTA_VERBO[first] ?? key;
}

export function temaAncla(arquetipo: Arquetipo): string {
  return TEMA_ANCLA[arquetipo];
}

export function generoDe(arquetipo: Arquetipo): string {
  return GENERO[arquetipo];
}

export function paraQuien(arquetipo: Arquetipo): string {
  return PARA_QUIEN[arquetipo];
}

/** Valida los 7 campos y devuelve el arquetipo inferido. Sin campos faltantes no hay diseño. */
export function validarBrief(input: unknown): BriefResult {
  if (input === null || typeof input !== 'object') {
    return { ok: false, errores: [{ campo: 'brief', motivo: 'el brief tiene que ser un objeto con los 7 campos' }] };
  }
  const raw = input as Record<string, unknown>;
  const errores: BriefError[] = [];
  const out: Partial<Brief> = {};

  for (const { campo, max } of CAMPOS) {
    const value = raw[campo];
    if (typeof value !== 'string' || !value.trim()) {
      errores.push({ campo, motivo: 'falta' });
      continue;
    }
    const clean = value.trim().replace(/\s+/g, ' ');
    if (clean.length > max) {
      errores.push({ campo, motivo: `más de ${max} caracteres` });
      continue;
    }
    if (campo === 'tono') {
      const tono = clean.toLowerCase();
      if (!TONOS.includes(tono as Tono)) {
        errores.push({ campo, motivo: `tiene que ser uno de: ${TONOS.join(', ')}` });
        continue;
      }
      out.tono = tono as Tono;
      continue;
    }
    (out as Record<string, string>)[campo] = clean;
  }

  if (errores.length) return { ok: false, errores };

  const brief = out as Brief;
  const arquetipo = inferirArquetipo(brief.sector);
  return {
    ok: true,
    brief,
    arquetipo,
    genero: generoDe(arquetipo),
    tema_ancla: temaAncla(arquetipo),
    para_quien: paraQuien(arquetipo),
    cta_verbo: ctaVerbo(brief.cta),
  };
}

/** slug estable: minúsculas, sin acentos, guiones. */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'cliente';
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

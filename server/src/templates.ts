import type { Arquetipo, Brief } from './brief.ts';

/**
 * Los 3 temas ancla. El preview de cada arquetipo existe ya construido en
 * `templates/<slug>/`; el build del cliente lo rellena con las palabras del brief.
 * La página NO se reinventa por cliente en F1: se rellena. El diseño distinto por
 * cliente es `theme.mjs draw` en el build (ver docs/PENDIENTES-F1.md).
 */
export type Tema = {
  slug: string;
  nombre: string;
  arquetipo: Arquetipo;
  genero: string;
  job: string;
  postura: string;
  para_quien: string;
  /** Nombre de negocio y ciudad del contenido de ejemplo, para sustituirlos por los del brief. */
  marcaDemo: string;
  ciudadDemo: string;
  /** Campos del brief que entran en la página, por slot. */
  slots: (b: Brief) => Record<string, string>;
  /** Textos que no son slots pero llevan el negocio, la ciudad o la oferta. */
  textos: (b: Brief) => Record<string, string>;
};

const capitalizar = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

/**
 * El titular sale de la oferta del cliente, no de una plantilla, y se acorta por el sentido
 * antes que por el carácter: primero la cláusula, después el conector, nunca a mitad de palabra.
 * La ciudad solo entra cuando no está ya nombrada y el titular sigue corto.
 */
export function titularDe(b: Brief, max = 88): string {
  let base = capitalizar(b.oferta.replace(/\.$/, ''));

  // primero el conector («con audiencia…» cae), después la coma; ambos preservan el sentido
  if (base.length > max) {
    const corte = base.search(/\s(con|para|sin|que|desde|cuando)\s/i);
    if (corte > 20) base = base.slice(0, corte);
  }
  if (base.length > max && base.includes(', ')) base = base.split(', ')[0] ?? base;

  const yaNombraLugar = /\b(en|de|del)\s+[A-ZÁÉÍÓÚÑ]/.test(b.oferta);
  const conCiudad = `${base} en ${b.ciudad}`;
  const cabeCiudad = !yaNombraLugar && conCiudad.length <= Math.min(max, 62);
  const elegido = cabeCiudad ? conCiudad : base;
  return elegido.length <= max ? elegido : `${elegido.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Un texto del cliente recortado por el sentido: la frase, después la cláusula, y solo al
 * final por carácter. Nunca a mitad de palabra y con la elipsis marcada.
 */
export function fraseDe(texto: string, max: number): string {
  const limpio = capitalizar(texto.trim().replace(/\.$/, ''));
  if (limpio.length <= max) return `${limpio}.`;
  const frase = limpio.split(/(?<=\.)\s/)[0] ?? limpio;
  if (frase.length <= max) return frase.endsWith('.') ? frase : `${frase}.`;
  const clausula = frase.split(', ')[0] ?? frase;
  if (clausula.length <= max) return `${clausula}.`;
  return `${clausula.slice(0, max - 1).trimEnd()}…`;
}

const ctaLabel = (b: Brief) => capitalizar(b.cta);

export const TEMAS: Tema[] = [
  {
    slug: 'editorial',
    nombre: 'Editorial',
    arquetipo: 'autoridad',
    genero: 'editorial',
    job: 'hire',
    postura: 'restrained',
    para_quien:
      'Para quien necesita confiar antes de escribir: el criterio se ve en el orden de la página, no en una promesa.',
    marcaDemo: 'Cárdenas &amp; Piedrahíta',
    ciudadDemo: 'Medellín',
    slots: (b) => ({
      headline: titularDe(b, 70),
      standfirst: fraseDe(b.oferta, 90),
      cta_primary: ctaLabel(b),
    }),
    textos: (b) => ({
      'Cárdenas &amp; Piedrahíta': b.negocio.replace(/&/g, '&amp;'),
      'Cárdenas & Piedrahíta': b.negocio,
      'Cárdenas y Piedrahíta': b.negocio,
      Medellín: b.ciudad,
    }),
  },
  {
    slug: 'dusk',
    nombre: 'Dusk',
    arquetipo: 'producto',
    genero: 'modern-minimal',
    job: 'try',
    postura: 'committed',
    para_quien:
      'Para quien ya entendió el problema y está comparando: la página muestra el producto funcionando, no lo describe.',
    marcaDemo: 'Cuadra',
    ciudadDemo: 'Medellín',
    slots: (b) => ({
      headline: b.oferta.length <= 50 ? capitalizar(b.oferta) : `${capitalizar(b.oferta).slice(0, 49).trimEnd()}…`,
      sub: b.oferta.length <= 120 ? capitalizar(b.oferta) : `${capitalizar(b.oferta).slice(0, 119).trimEnd()}…`,
      cta_primary: ctaLabel(b),
    }),
    textos: (b) => ({
      Cuadra: b.negocio,
    }),
  },
  {
    slug: 'pasteup',
    nombre: 'Paste-up',
    arquetipo: 'local',
    genero: 'playful',
    job: 'visit',
    postura: 'committed',
    para_quien:
      'Para el vecino que decide en diez segundos: el precio, el horario y la dirección están por delante de todo.',
    marcaDemo: 'Remonta',
    ciudadDemo: 'Medellín',
    slots: (b) => ({
      business_name: b.negocio,
      claim: b.oferta.length <= 90 ? capitalizar(b.oferta) : `${capitalizar(b.oferta).slice(0, 89).trimEnd()}…`,
      cta_whatsapp: ctaLabel(b),
    }),
    textos: (b) => ({
      Remonta: b.negocio,
      Medellín: b.ciudad,
    }),
  },
];

export function temaPorSlug(slug: string): Tema | undefined {
  return TEMAS.find((t) => t.slug === slug);
}

export function temaPorArquetipo(a: Arquetipo): Tema {
  const found = TEMAS.find((t) => t.arquetipo === a);
  if (!found) throw new Error(`no hay tema ancla para el arquetipo ${a}`);
  return found;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

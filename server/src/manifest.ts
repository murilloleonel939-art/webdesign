/** Lectura del HTML construido: bloques, slots, contenido de ejemplo y datos que faltan. */

export type SlotInfo = {
  slot: string;
  tipo: string;
  max: number | null;
  demo: boolean;
  required: string | null;
  texto: string;
  linea: number;
  bloque: string;
};

export type BloqueInfo = {
  id: string;
  nombre: string;
  linea: number;
  slots: string[];
};

export type DemoEntry = {
  slot: string;
  bloque: string;
  valor: string;
  motivo: 'contenido de ejemplo';
};

export type Faltante = {
  campo: string;
  slot: string | null;
  bloque: string;
  linea: number;
};

export type Scan = {
  bloques: BloqueInfo[];
  slots: SlotInfo[];
  demo: DemoEntry[];
  faltantes: Faltante[];
};

const TAG = /<([a-z][a-z0-9]*)\b([^>]*)>/gi;
const ATTR = /([a-z-]+)(?:="([^"]*)")?/gi;

function attrsOf(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(ATTR)) {
    const clave = m[1];
    if (clave) out[clave.toLowerCase()] = m[2] ?? '';
  }
  return out;
}

function textOf(html: string, name: string, from: number): string {
  const close = html.toLowerCase().indexOf(`</${name}`, from);
  const inner = html.slice(from, close < 0 ? from + 400 : close);
  return decode(inner.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function decode(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function scanPage(html: string): Scan {
  const lineOf = (index: number) => html.slice(0, index).split('\n').length;
  const bloques: BloqueInfo[] = [];
  const slots: SlotInfo[] = [];
  const faltantes: Faltante[] = [];
  const demo: DemoEntry[] = [];

  let bloqueActual = '';
  for (const m of html.matchAll(TAG)) {
    const full = m[0];
    const name = (m[1] ?? 'div').toLowerCase();
    const attrs = attrsOf(m[2] ?? '');
    const index = m.index ?? 0;

    if (attrs['data-block']) {
      bloqueActual = attrs['data-block-id'] || attrs['data-block'];
      bloques.push({
        id: bloqueActual,
        nombre: attrs['data-block'],
        linea: lineOf(index),
        slots: [],
      });
    }

    // `data-field` es nuestro marcador de campo editable (texto, precio, cta, lista).
    // `data-slot` queda solo para huecos de imagen, como manda Hallmark: así el lint no
    // cuenta nuestros textos como imágenes vacías (deuda D1).
    const esCampo = Boolean(attrs['data-field']);
    if (esCampo || attrs['data-slot']) {
      const slot: SlotInfo = {
        slot: (esCampo ? attrs['data-field'] : attrs['data-slot']) ?? '',
        tipo: esCampo
          ? attrs['data-field-type'] || 'text'
          : attrs['data-slot-type'] || 'image',
        max: esCampo
          ? attrs['data-field-max']
            ? Number(attrs['data-field-max'])
            : null
          : attrs['data-slot-max']
            ? Number(attrs['data-slot-max'])
            : null,
        demo: attrs['data-demo'] === 'true',
        required: attrs['data-required'] || null,
        texto: '',
        linea: lineOf(index),
        bloque: bloqueActual,
      };
      // el texto se lee del contenido interno; en un slot de imagen viene del alt
      slot.texto = name === 'img' ? decode(attrs.alt ?? '') : textOf(html, name, index + full.length);
      if (!slot.texto) slot.texto = decode(attrs.alt ?? '');
      slots.push(slot);
      const bloque = bloques.find((b) => b.id === bloqueActual);
      if (bloque) bloque.slots.push(slot.slot);
      if (slot.demo) {
        demo.push({ slot: slot.slot, bloque: slot.bloque, valor: slot.texto, motivo: 'contenido de ejemplo' });
      }
      if (slot.required) {
        faltantes.push({ campo: slot.required, slot: slot.slot, bloque: slot.bloque, linea: slot.linea });
      }
      continue;
    }

    if (attrs['data-required']) {
      faltantes.push({
        campo: attrs['data-required'],
        slot: null,
        bloque: bloqueActual,
        linea: lineOf(index),
      });
    }
    if (attrs['data-demo'] === 'true' && !attrs['data-slot'] && !attrs['data-field']) {
      demo.push({
        slot: attrs['data-block'] || 'bloque',
        bloque: bloqueActual,
        valor: textOf(html, name, index + full.length).slice(0, 120),
        motivo: 'contenido de ejemplo',
      });
    }
  }

  // un campo faltante se declara una vez, el bloque donde aparece primero
  const vistos = new Set<string>();
  const faltantesUnicos = faltantes.filter((f) => {
    if (vistos.has(f.campo)) return false;
    vistos.add(f.campo);
    return true;
  });

  return { bloques, slots, demo, faltantes: faltantesUnicos };
}

/** Sustituye el contenido de un slot por el texto del cliente y le quita la marca de ejemplo. */
export function setSlot(html: string, slot: string, texto: string): { html: string; cambios: number } {
  const re = new RegExp(
    `<([a-z][a-z0-9]*)\\b([^>]*\\bdata-field="${slot}"[^>]*)>[\\s\\S]*?</\\1>`,
    'i',
  );
  const m = re.exec(html);
  if (!m) return { html, cambios: 0 };
  const openAttrs = (m[2] ?? '').replace(/\s*data-demo="true"/, '');
  const open = `<${m[1]}${openAttrs}>`;
  const close = `</${m[1]}>`;
  return { html: html.replace(m[0], `${open}${texto}${close}`), cambios: 1 };
}

/** Sustituye texto plano en toda la página (marca, ciudad) sin tocar el marcado. */
export function replaceText(html: string, from: string, to: string): string {
  if (!from || !to || from === to) return html;
  return html.split(from).join(to);
}

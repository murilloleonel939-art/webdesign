export type Tono =
  | 'editorial'
  | 'brutalist'
  | 'soft'
  | 'utilitarian'
  | 'luxury'
  | 'playful'
  | 'technical'
  | 'austere';

export type Brief = {
  negocio: string;
  sector: string;
  ciudad: string;
  oferta: string;
  tono: Tono;
  cta: string;
  material: string;
};

export type Campo = keyof Brief;

export const CAMPOS: { campo: Campo; label: string; ayuda: string; max: number }[] = [
  { campo: 'negocio', label: 'Negocio', ayuda: 'El nombre tal como está en el letrero.', max: 60 },
  { campo: 'sector', label: 'Sector', ayuda: 'A qué se dedica, en dos o tres palabras.', max: 80 },
  { campo: 'ciudad', label: 'Ciudad', ayuda: 'Dónde atiende, con el barrio si importa.', max: 60 },
  { campo: 'oferta', label: 'Oferta', ayuda: 'Lo que vende o resuelve, sin adjetivos.', max: 160 },
  { campo: 'tono', label: 'Tono extremo', ayuda: 'Un extremo, no un término medio.', max: 20 },
  { campo: 'cta', label: 'Acción', ayuda: 'Lo que el visitante tiene que hacer.', max: 60 },
  { campo: 'material', label: 'Material disponible', ayuda: 'Fotos, cifras, reseñas: lo que el cliente puede entregar hoy.', max: 400 },
];

export const TONOS: Tono[] = [
  'editorial',
  'brutalist',
  'soft',
  'utilitarian',
  'luxury',
  'playful',
  'technical',
  'austere',
];

export const BRIEF_VACIO: Brief = {
  negocio: '',
  sector: '',
  ciudad: '',
  oferta: '',
  tono: 'editorial',
  cta: '',
  material: '',
};

/** Un brief de ejemplo por arquetipo, para probar el estudio sin escribir siete campos. */
export const EJEMPLOS: { nombre: string; brief: Brief }[] = [
  {
    nombre: 'Despacho jurídico',
    brief: {
      negocio: 'Cárdenas & Piedrahíta',
      sector: 'despacho jurídico de familia',
      ciudad: 'Medellín',
      oferta: 'Divorcios, custodia y sucesiones con audiencia en el Área Metropolitana',
      tono: 'austere',
      cta: 'Pedir cita',
      material: 'Nada todavía: ni fotos, ni cifras, ni reseñas.',
    },
  },
  {
    nombre: 'Software de finanzas',
    brief: {
      negocio: 'Cuadra',
      sector: 'software de conciliación de pagos para equipos de finanzas',
      ciudad: 'Bogotá',
      oferta: 'Conciliación diaria de pagos, facturas y extractos para equipos pequeños',
      tono: 'technical',
      cta: 'Probar catorce días',
      material: 'Capturas del producto y el nombre de dos clientes que autorizaron.',
    },
  },
  {
    nombre: 'Taller de barrio',
    brief: {
      negocio: 'Remonta',
      sector: 'taller de calzado y reparaciones',
      ciudad: 'Medellín',
      oferta: 'Suelas, tacos y costuras en cuero, listos al día siguiente',
      tono: 'playful',
      cta: 'Escribir por WhatsApp',
      material: 'Fotos del taller hechas con el celular y la lista de precios.',
    },
  },
];

export function campoVacio(brief: Brief, campo: Campo): boolean {
  return brief[campo].trim().length === 0;
}

/** Qué falta para poder pedir la tríada. Sin los siete campos no hay diseño. */
export function faltantes(brief: Brief): { campo: Campo; label: string }[] {
  return CAMPOS.filter((c) => campoVacio(brief, c.campo)).map((c) => ({ campo: c.campo, label: c.label }));
}

const limpiar = (texto: string) => texto.trim().replace(/\s+/g, ' ');

export function aPayload(brief: Brief): Brief {
  return {
    negocio: limpiar(brief.negocio),
    sector: limpiar(brief.sector),
    ciudad: limpiar(brief.ciudad),
    oferta: limpiar(brief.oferta),
    tono: brief.tono,
    cta: limpiar(brief.cta),
    material: limpiar(brief.material),
  };
}

export const ETIQUETA_ARQUETIPO: Record<string, string> = {
  autoridad: 'Autoridad',
  producto: 'Producto',
  local: 'Negocio local',
};

export function etiquetaArquetipo(arquetipo: string): string {
  return ETIQUETA_ARQUETIPO[arquetipo] ?? arquetipo;
}

export function resumenDeBuild(manifest: { demo?: unknown[]; faltantes?: unknown[]; lint?: { fails?: number } } | null): string {
  if (!manifest) return '';
  const demo = manifest.demo?.length ?? 0;
  const missing = manifest.faltantes?.length ?? 0;
  const fails = manifest.lint?.fails ?? 0;
  const partes = [`${fails} FAIL`, `${demo} datos de ejemplo`, `${missing} datos por pedir al cliente`];
  return partes.join(' · ');
}

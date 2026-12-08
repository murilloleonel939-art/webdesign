import type { Brief } from './lib/brief.ts';

export type Preview = {
  slug: string;
  nombre: string;
  arquetipo: string;
  para_quien: string;
  genero: string;
  url: string;
  recomendado?: boolean;
};

export type Coincidencia = { clave: string; terminos: string[] };

/** Lo que devuelve `server/src/conceptos.ts`: el brief traducido al vocabulario del catálogo. */
export type Traduccion = {
  prompt: string;
  terminos: string[];
  coincidencias: Coincidencia[];
  reconocido: boolean;
  soloSector: boolean;
  aviso: string | null;
};

export type EstadoPropuesta = 'listo' | 'por_construir';

/** Una de las 4 propuestas: viene de `theme.mjs deal`, no se inventa en el cliente. */
export type Propuesta = {
  slug: string;
  nombre: string;
  genero: string;
  material: string;
  postura: string;
  motivo: string;
  miniatura: string;
  tiene_miniatura: boolean;
  estado: EstadoPropuesta;
  fit: number;
  hits: string[];
};

export type PropuestasResponse = {
  brief: Brief;
  arquetipo: string;
  genero: string;
  tema_ancla: string;
  para_quien: string;
  cta_verbo: string;
  evaluados: number;
  seed: string;
  prompt: string;
  conceptos: Traduccion;
  propuestas: Propuesta[];
};

export type BuildResponse = {
  slug: string;
  tema: string;
  ruta: string;
  aplicados: string[];
  lint: { fails: number; reflex: number; warns: number; waived: number; dismissed: number; render: boolean };
  demo: { slot: string; bloque: string; valor: string; motivo: string }[];
  faltantes: { campo: string; slot: string | null; bloque: string }[];
  stamp: string;
};

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string; errores?: unknown };
  if (!res.ok) {
    const detalle = data.error ?? (data.errores ? JSON.stringify(data.errores) : `HTTP ${res.status}`);
    throw new Error(detalle);
  }
  return data;
}

/** El análisis: 50 temas puntuados, 4 propuestas de vuelta. */
export const pedirPropuestas = (brief: Brief) => post<PropuestasResponse>('/api/propuestas', brief);

export const construir = (brief: Brief, tema: string) => post<BuildResponse>('/api/build', { brief, tema });

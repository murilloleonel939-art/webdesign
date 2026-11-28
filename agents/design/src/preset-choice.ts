// Elección del preset cuando el modelo no da uno con confianza (T-005).
//
// POR QUÉ EXISTE: el respaldo era `presets[0]`, siempre el primero. Con el mismo
// desenlace en todos los sitios, dos clientes distintos recibían idéntico
// diseño: «todos los sitios salen iguales». Aquí el respaldo es determinista y
// depende del sitio, así que dos sitios distintos no colisionan y el mismo sitio
// repite al regenerar.

import { createHash } from "node:crypto";
import type { Preset } from "./draft.js";

/**
 * Motivo por el que se usó el respaldo. Se registra junto al preset elegido:
 * sin esto, un diseño que salía siempre igual no dejaba rastro de por qué.
 */
export type FallbackReason = "model_unavailable" | "no_confident_match" | "unknown_preset" | "no_site";

/**
 * Elige por palabras clave: el criterio más honesto que hay sin modelo.
 *
 * CUENTA COINCIDENCIAS DE PALABRA COMPLETA, no subcadenas: `bar` no debe casar
 * dentro de `barbería`. Se comparan las `keywords` del preset con las palabras
 * del tipo de negocio del dueño, sin acentos y en minúsculas.
 *
 * Devuelve `undefined` si ningún candidato casa: entonces no hay nada que
 * decidir y se pasa al reparto por sitio. Un empate se resuelve por `id`, que es
 * estable, para que dos ejecuciones iguales den lo mismo.
 */
export function presetByKeywords(businessType: string, presets: readonly Preset[]): Preset | undefined {
  const palabras = palabrasDe(businessType);
  if (palabras.size === 0) return undefined;

  let mejor: { preset: Preset; hits: number } | undefined;
  for (const preset of presets) {
    const hits = (preset.keywords ?? []).filter((k) => palabras.has(normalizar(k))).length;
    if (hits === 0) continue;
    if (mejor === undefined || hits > mejor.hits || (hits === mejor.hits && preset.id < mejor.preset.id)) {
      mejor = { preset, hits };
    }
  }
  return mejor?.preset;
}

/**
 * Reparto determinista por sitio: hash del `siteId` sobre los presets ordenados.
 *
 * POR QUÉ UN HASH Y NO UN CONTADOR: el contador en memoria no sobrevive a un
 * reinicio y el orden de llegada no es el mismo entre procesos. El hash da
 * siempre lo mismo para el mismo sitio y reparte entre todos los presets.
 *
 * El orden se fija por `id` antes de elegir: si dependiera del orden en que
 * llegan los presets del catálogo, un cambio de orden cambiaría el diseño de
 * sitios ya publicados.
 *
 * `undefined` si no hay presets o no hay sitio: quien llama decide entonces.
 */
export function presetBySite(siteId: string | undefined, presets: readonly Preset[]): Preset | undefined {
  if (presets.length === 0) return undefined;
  if (siteId === undefined || siteId === "") return undefined;
  const ordenados = [...presets].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // sha256 del id: uniforme y estable. Se usan los primeros 8 hex como entero.
  const n = parseInt(createHash("sha256").update(siteId).digest("hex").slice(0, 8), 16);
  return ordenados[n % ordenados.length];
}

/** Minúsculas y sin acentos, para comparar palabras sin depender de la tilde. */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/** Palabras del tipo de negocio (sin acentos ni signos), como conjunto. */
function palabrasDe(texto: string): Set<string> {
  return new Set(
    normalizar(texto)
      .split(/[^a-z0-9ñ]+/)
      .filter((p) => p.length >= 3),
  );
}

// ELECCIÓN de plantilla al generar un sitio.
//
// POR QUÉ EXISTE: el catálogo de 24 plantillas no sirve de nada si siempre sale
// la misma. Aquí se decide cuál, con tres escalones y una regla que los ordena:
//
//   1. Si el modelo eligió una plantilla **compatible con el sector**, se usa la
//      suya. El modelo no puede salirse del catálogo ni proponer un tono que el
//      sector no admite: fuera de la lista, su respuesta se ignora.
//   2. Si no hay modelo (o respondió fuera), se mira el vocabulario del tipo de
//      negocio («carta de precios», «muestrario de trabajos»).
//   3. Si tampoco, reparto determinista por `siteId` entre las compatibles. Mismo
//      sitio → misma plantilla al regenerar; dos sitios distintos → dos
//      plantillas distintas con alta probabilidad.
//
// El escalón 3 es el mismo criterio que ya usa el respaldo de presets
// (`presetBySite`), con el mismo motivo: un contador en memoria no sobrevive a
// un reinicio y el orden de llegada no se repite entre procesos.
//
// Lo que se registra y lo que NO: se apunta qué plantilla se eligió, por qué,
// con qué sector y con qué `siteId`. Nunca el tipo de negocio, el nombre ni
// ningún dato del dueño.

import { createHash } from "node:crypto";

import { REGLAS_SECTOR, plantillasCompatibles, plantillaPorId, type Plantilla, type ReglasDeSector } from "./plantillas.js";
import type { Sector } from "./sector.js";

/** Por qué se eligió esta plantilla. Va al log de diseño. */
export type MotivoPlantilla =
  /** El modelo eligió una plantilla compatible con el sector. */
  | "modelo"
  /** El vocabulario del tipo de negocio apuntó a una base o un tono. */
  | "palabras_clave"
  /** Reparto estable por `siteId` entre las compatibles. */
  | "reparto_por_sitio"
  /** Sin sitio (o sin id): la primera compatible, que es la que mejor encaja. */
  | "encaje_por_sector";

/** Lo que devuelve la elección: la plantilla, por qué y qué avisar. */
export interface EleccionPlantilla {
  plantilla: Plantilla;
  motivo: MotivoPlantilla;
  /** Avisos para `warnings` del resultado (p. ej. el modelo propuso una incompatible). */
  warnings: string[];
}

/** Entrada de la elección. */
export interface EntradaEleccion {
  sector: Sector;
  siteId?: string | undefined;
  /** Id que propuso el modelo (`apply_preset`), si propuso alguno. */
  propuestaDelModelo?: string | undefined;
  /** Texto del dueño donde buscar palabras clave (tipo de negocio y servicio). */
  textoDelNegocio?: string | undefined;
  /**
   * Reglas del sector, si vienen del catálogo (BD). Sin ellas se usan las de
   * `REGLAS_SECTOR`, que es la misma política escrita en código.
   */
  reglasDeSector?: ReglasDeSector | undefined;
}

/** Minúsculas y sin acentos, para comparar palabras sin depender de la tilde. */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/** Palabras del texto del negocio (3+ letras), como conjunto. */
function palabrasDe(texto: string): Set<string> {
  return new Set(
    normalizar(texto)
      .split(/[^a-z0-9ñ]+/)
      .filter((p) => p.length >= 3),
  );
}

/**
 * La plantilla que mejor casa con el vocabulario del dueño, entre las
 * compatibles.
 *
 * Cuenta coincidencias de palabra COMPLETA: `carta` no casa dentro de
 * `cartabón`. Un empate se resuelve por `id`, que es estable, y el orden de las
 * compatibles (preferencia del sector) manda antes que el alfabeto.
 */
export function plantillaPorKeywords(texto: string, candidatas: readonly Plantilla[]): Plantilla | undefined {
  const palabras = palabrasDe(texto);
  if (palabras.size === 0) return undefined;
  let mejor: { plantilla: Plantilla; hits: number } | undefined;
  for (const plantilla of candidatas) {
    const hits = plantilla.keywords.filter((k) => palabras.has(normalizar(k))).length;
    if (hits === 0) continue;
    if (mejor === undefined || hits > mejor.hits) mejor = { plantilla, hits };
  }
  return mejor?.plantilla;
}

/**
 * Reparto determinista por sitio sobre una lista YA ordenada.
 *
 * `sha256(siteId)` en entero, módulo el número de candidatas. El orden de la
 * lista lo fija `plantillasCompatibles` (preferencia del sector), así que dos
 * sectores reparten distinto y el mismo sitio siempre acierta lo mismo.
 */
export function plantillaPorSitio(siteId: string | undefined, candidatas: readonly Plantilla[]): Plantilla | undefined {
  if (candidatas.length === 0) return undefined;
  if (siteId === undefined || siteId === "") return undefined;
  const n = parseInt(createHash("sha256").update(siteId).digest("hex").slice(0, 8), 16);
  return candidatas[n % candidatas.length];
}

/**
 * Elige la plantilla. Nunca devuelve `undefined`: todo sector tiene al menos una
 * compatible (lo comprueba la prueba del catálogo), así que el último recurso es
 * la primera de la lista.
 */
export function elegirPlantilla(entrada: EntradaEleccion): EleccionPlantilla {
  const { sector, siteId, propuestaDelModelo, textoDelNegocio, reglasDeSector } = entrada;
  const reglas = reglasDeSector ?? REGLAS_SECTOR[sector];
  const candidatas = plantillasCompatibles(sector, reglas);
  // El único caso en que el catálogo podría no dar nada: un sector sin reglas.
  // Se cae al catálogo entero en vez de romper la generación del sitio.
  const lista = candidatas.length > 0 ? candidatas : [];
  if (lista.length === 0) throw new Error(`no hay plantillas compatibles con el sector ${sector}`);

  const warnings: string[] = [];
  if (propuestaDelModelo !== undefined && propuestaDelModelo !== "") {
    const propuesta = plantillaPorId(propuestaDelModelo);
    if (propuesta !== undefined && lista.some((p) => p.id === propuesta.id)) {
      return { plantilla: propuesta, motivo: "modelo", warnings };
    }
    warnings.push(
      propuesta === undefined
        ? `plantilla propuesta por el modelo fuera del catalogo (${propuestaDelModelo}); se ignora`
        : `plantilla propuesta incompatible con el sector ${sector} (${propuesta.id}); se ignora`,
    );
  }

  const porKeywords = textoDelNegocio === undefined ? undefined : plantillaPorKeywords(textoDelNegocio, lista);
  if (porKeywords !== undefined) return { plantilla: porKeywords, motivo: "palabras_clave", warnings };

  const porSitio = plantillaPorSitio(siteId, lista);
  if (porSitio !== undefined) return { plantilla: porSitio, motivo: "reparto_por_sitio", warnings };

  return { plantilla: lista[0]!, motivo: "encaje_por_sector", warnings };
}

/**
 * Cuerpo de la traza `design_template_choice`.
 *
 * Campos exactos: `runId`, `templateId`, `base`, `tone` y `source` (`modelo`,
 * `palabras_clave`, `reparto_por_sitio` o `encaje_por_sector`). Ni un dato del
 * dueño: el log de diseño se guarda y se comparte, y el nombre del negocio, el
 * brief o las consultas de fotos no tienen por qué estar ahí.
 *
 * Vive aquí y no en el job porque es la elección la que sabe el motivo; el job
 * solo aporta el `runId` y escribe la línea.
 */
export interface TrazaPlantilla {
  runId: string;
  templateId: string;
  base: string;
  tone: string;
  source: MotivoPlantilla;
}

/** Construye la traza de la elección a partir del `runId` de la ejecución. */
export function trazaDePlantilla(eleccion: EleccionPlantilla, runId: string): TrazaPlantilla {
  return {
    runId,
    templateId: eleccion.plantilla.id,
    base: eleccion.plantilla.baseId,
    tone: eleccion.plantilla.tonoId,
    source: eleccion.motivo,
  };
}

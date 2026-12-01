// Agente de diseño en modo rápido (spec 9.1, Fase 4).
//
// Punto de entrada del paquete: brief, borrador, herramientas y ejecución.

export {
  BRIEF_FIELDS,
  FIELD_LABEL,
  PENDING_MARKER,
  briefSentence,
  normalizeBrief,
  quickBriefSchema,
  siteName,
  type BriefField,
  type QuickBrief,
  type QuickBriefInput,
} from "./brief.js";

export { describeFromText, type Described } from "./describe.js";

export { draftSite, heroHeadline, type PhotoRef, type Preset, type SitePhotos } from "./draft.js";

export { copyPrompt, guardCopy, readCopy, retryLine, siteCopySchema, type SiteCopy } from "./copy.js";

export { SECTOR_PHOTO_QUERIES, genericCopy } from "./generic-copy.js";

export {
  GALLERY_MIN,
  PRESUPUESTO_DE_PETICIONES,
  SECTION_ORDER,
  anchoDe,
  ajustarAnchos,
  ajustarRitmo,
  ajustarVariantes,
  claseDe,
  ordenarSecciones,
  type Ancho,
  completeCopy,
  inventory,
  planSections,
  plannedTypes,
  type CompletedCopy,
  type Inventory,
  type Known,
  type Missing,
  type Plan,
  type PlanAction,
  type PlannedPage,
  type PlannedSection,
} from "./plan.js";

export { classifyShape, type SiteShape } from "./classify.js";

export { SECTORS, esSector, sectorForBrief, type Sector } from "./sector.js";

export { presetByKeywords, presetBySite, type FallbackReason } from "./preset-choice.js";

export {
  BASES,
  PLANTILLAS,
  TIPOS_DE_SECCION,
  REGLAS_SECTOR,
  SECTORES,
  TONOS,
  basePorId,
  diferenciaEstructural,
  esBaseId,
  esCompatible,
  esTipoDeSeccion,
  esTonoId,
  plantillaPorId,
  keywordsDePlantilla,
  plantillasCompatibles,
  presetDePlantilla,
  reglasDeSector,
  tonoPorId,
  type Base,
  type BaseId,
  type Plantilla,
  type ReglasDeSector,
  type ReglasPorSector,
  type SeccionDeBase,
  type TipoDeSeccion,
  type Tono,
  type TonoId,
} from "./plantillas.js";

export {
  INVERTIBLES,
  POLITICA_ADAPTACION,
  RECORTE_MOTION,
  VARIANTE_INVERTIDA,
  adaptarPlantilla,
  incumplimientosDePolitica,
  type Adaptacion,
  type ClaveDeAjuste,
  type EntradaAdaptacion,
  type SeccionAdaptada,
} from "./adaptacion.js";

export {
  elegirPlantilla,
  plantillaPorKeywords,
  plantillaPorSitio,
  trazaDePlantilla,
  type EleccionPlantilla,
  type EntradaEleccion,
  type MotivoPlantilla,
  type TrazaPlantilla,
} from "./seleccion-plantilla.js";

export { productForBrief } from "./product.js";

// T-040a: la dirección de arte del sitio (tipografía, color, espaciado, forma,
// detalle y movimiento) como paquete tipado que consume `theme-css.ts`.
export {
  DIRECCIONES_ARTE,
  FAMILIAS_DE_TONO,
  construirPaleta,
  elegirDireccion,
  familiaPorPalabras,
  familiaPorSemilla,
  familiaPorSector,
  tramoDeMovimiento,
  trazaDeDireccion,
  type BaseDireccionArte,
  type DireccionArte,
  type EstrategiaColor,
  type FamiliaDeTono,
  type EntradaDireccion,
  type TrazaDireccion,
} from "./arte-del-sitio.js";

export { TYPOGRAPHY_DIRECTIONS } from "./theme.js";

export { themeForProduct, themeTrace, themeSummary, type SiteTheme, type ThemeTrace } from "./theme.js";

export {
  createStore,
  saveCheckpoint,
  applyMutation,
  findPage,
  nextId,
  type Checkpoint,
  type DesignStore,
  type MutationResult,
} from "./store.js";

export { makeDesignTools } from "./tools.js";

export {
  CopyUnavailableError,
  FAST_BUDGET,
  designAgent,
  runFastDesign,
  type FastDesignDeps,
  type FastDesignResult,
} from "./agent.js";

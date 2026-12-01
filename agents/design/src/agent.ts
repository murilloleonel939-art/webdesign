import { z } from "zod";
import { callTool, recommendDesignSystem, runAgent, type AgentDefinition, type RunContext } from "@webdesign/agent-sdk";
import type { BudgetTracker, LlmClient } from "@webdesign/llm";
import { lintSite, type LintFinding } from "@webdesign/linter";
import { lintHtml } from "@webdesign/lint-visual";
import { renderPage } from "@webdesign/renderer";
import { validateSiteDocument, type SiteDocument } from "@webdesign/site-schema";
import { FIELD_LABEL, PENDING_MARKER, briefDescriptionContext, containsMarker, hasBriefData, normalizeBrief, quickBriefSchema, type BriefField, type QuickBrief } from "./brief.js";
import { copyPrompt, guardCopy, readCopy, retryLine, type SiteCopy } from "./copy.js";
import { presetByKeywords, presetBySite, type FallbackReason } from "./preset-choice.js";
import { draftSite, type PhotoRef, type Preset, type SitePhotos } from "./draft.js";
import { SECTOR_PHOTO_QUERIES, genericCopy } from "./generic-copy.js";
import { inventory, planSections, type Inventory, type Plan } from "./plan.js";
import { sectorForBrief, type Sector } from "./sector.js";
import { GALLERY_MIN, PRESUPUESTO_DE_PETICIONES } from "./plan.js";
import { reglasDeSector as reglasDelSector, type Plantilla, type ReglasPorSector } from "./plantillas.js";
import { adaptarPlantilla } from "./adaptacion.js";
import { elegirPlantilla, trazaDePlantilla, type TrazaPlantilla } from "./seleccion-plantilla.js";
import { trazaDeDireccion, type TrazaDireccion } from "./arte-del-sitio.js";
import { createStore, saveCheckpoint } from "./store.js";
import { makeDesignTools } from "./tools.js";

// Agente de diseño en MODO RÁPIDO (spec 9.1, Fase 4; presupuesto en 14.1).
//
// Una sola ronda con los cinco campos mínimos. El diseño sale de DATOS (el
// preset del catálogo), no de la imaginación del modelo: el modelo solo escribe
// el resumen que el dueño lee. El agente no publica porque no existe ninguna
// herramienta de publicar en este paquete.

/** Presupuesto del modo rápido (14.1: 1 ronda y tope de tokens de la Fase 4). */
export const FAST_BUDGET = {
  // Antes 40 000 y 0,70: cabian DOS llamadas (copy y resumen) de 2 048 tokens de
  // salida. Ahora el copy puede ir dos veces (primer intento y reintento con
  // retryLine) a 4 096 tokens de salida cada una, asi que el tope sube en la
  // misma proporcion: 40 000 -> 60 000 tokens y 0,70 -> 1,05 USD, que es el 1,5
  // por tres llamadas frente a las dos de antes.
  maxTokens: 60_000,
  maxToolCalls: 8,
  maxCostUsd: 1.05,
  timeoutMs: 45_000,
} as const;

export const designAgent: AgentDefinition = {
  id: "design",
  description: "Diseña un sitio a partir del brief del dueño aplicando un preset del catálogo.",
  model: "design",
  systemPrompt: [
    "Eres el agente de diseño de la plataforma. Trabajas en modo rápido: una sola ronda.",
    "El diseño lo decide el catálogo de presets, no tú. No inventes clientes, cifras,",
    "testimonios, precios, citas ni certificaciones. Lo que no sepas no se escribe",
    "en el sitio: se le pide al dueño. No publicas: no existe herramienta para ello.",
    "Responde en español, en dos o tres frases, diciendo qué preset has aplicado y",
    "qué datos faltan por confirmar.",
  ].join(" "),
  skills: [],
  tools: [
    "get_site",
    "apply_preset",
    "set_theme",
    "add_section",
    "update_section",
    "move_section",
    "remove_section",
    "create_checkpoint",
    "revert_to_checkpoint",
  ],
  budget: { ...FAST_BUDGET },
};

export interface FastDesignDeps {
  brief: unknown;
  presets: Preset[];
  /**
   * Catálogo de plantillas (base × tono) para el camino nuevo.
   *
   * Opcional a propósito: sin él, la ejecución es exactamente la de antes
   * (presets de `design_styles`). Con él, la composición sale de la plantilla
   * elegida por sector, y los presets quedan como respaldo.
   */
  templates?: Plantilla[];
  /**
   * Reglas de sector del catálogo (tabla `design_sector_templates`).
   *
   * Opcional: sin ellas manda `REGLAS_SECTOR`, que es la misma política escrita
   * en código. `reglasDeSector` descarta una fila sin plantillas compatibles y
   * cae en la constante, para que una tabla a medias no rompa la generación.
   */
  sectores?: ReglasPorSector;
  client: LlmClient;
  tracker: BudgetTracker;
  ctx: RunContext;
  /** El dueño pidió el cambio a mano: un `error` de 6.5 se aplica y solo avisa. */
  ownerRequested?: boolean;
  /**
   * Presupuesto de peticiones de fotos para ESTA ejecucion.
   *
   * Por defecto `PRESUPUESTO_DE_PETICIONES` (5, el caso peor medido). Existe para
   * que una prueba pueda BAJARLO y comprobar que el guardian corta de verdad: sin
   * esta puerta, la unica forma de probar el tope seria esperar a que el codigo
   * llegara a el, y hoy el codigo se queda justo en 5, asi que el tope no
   * probaria nada. Nunca puede subir el maximo del modulo.
   */
  presupuestoDePeticiones?: number;
  /**
   * Busqueda de fotos, inyectada por el llamador: este paquete NO hace fetch ni
   * conoce ningun proveedor de imagenes. Sin ella, el sitio sale sin fotos.
   */
  fetchPhotos?: (req: {
    query: string;
    orientation: "landscape" | "square";
    count: number;
    /**
     * Sector del negocio segun `sectorForBrief`, para que el banco local sirva
     * fotos del sector correcto. Opcional: un llamador que no lo sepa sigue
     * funcionando y la ruta interna cae en `neutro`.
     */
    sector?: Sector;
  }) => Promise<PhotoRef[]>;
}

/**
 * Error historico del copy no disponible: desde P0-copy-no-aborta NO se lanza.
 *
 * Quedarse sin textos del modelo ya no aborta: se avisa con `copy_fallback` y el
 * sitio sale con `genericCopy`. La clase se mantiene exportada porque
 * `apps/workers` la importa; ahi la rama que la captura ya no se alcanza y se
 * conserva solo como red por si alguna version anterior la lanzara.
 *
 * `reason` es un motivo cerrado (`json_parse`, `truncated`, `schema:...`,
 * `empty_text`, `empty_services`, `transport_<kind>`): nunca lleva texto del dueño.
 */
export class CopyUnavailableError extends Error {
  constructor(readonly reason: string) {
    super(`copy no disponible: ${reason}`);
    this.name = "CopyUnavailableError";
  }
}

export interface FastDesignResult {
  doc: SiteDocument;
  presetId: string;
  /** Lo que el dueño afirmó y lo que falta: el panel lo enseña tal cual. */
  inventory: Inventory;
  /** Qué se escribió, qué se degradó y qué se omitió, con el motivo. */
  plan: Plan;
  pending: BriefField[];
  findings6_4: LintFinding[];
  findings6_5: LintFinding[];
  warnings: string[];
  checkpointId: string;
  /**
   * La plantilla elegida y por qué, lista para la traza `design_template_choice`.
   * Solo cuando el catálogo de plantillas llegó: sin él, el sitio sale del
   * preset viejo y no hay plantilla que registrar.
   */
  plantilla?: TrazaPlantilla;
  /**
   * La dirección de arte del sitio y su motivo, lista para la traza
   * `design_art_direction` (T-040a). Va siempre: todo documento lleva dirección.
   */
  direccion?: TrazaDireccion;
}

const hasError = (findings: LintFinding[]) => findings.some((f) => f.severity === "error");

/**
 * Ejecuta el modo rápido completo: brief → recomendación → checkpoint →
 * borrador → 6.4 → 6.5 → resumen del modelo.
 *
 * Un `error` de 6.4 es un fallo de la ejecución y no toca el sitio. Un `error`
 * de 6.5 solo se aplica cuando lo pidió el dueño; entonces se registra como
 * aviso y NO se revierte (6.5 no bloquea la publicación, pide confirmación).
 */
export async function runFastDesign(deps: FastDesignDeps): Promise<FastDesignResult> {
  const { presets, client, tracker, ctx, ownerRequested = false } = deps;

  // 1. Brief: se valida la forma y lo que falta queda como marcador visible.
  const parsed = quickBriefSchema.safeParse(deps.brief);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(`brief inválido: ${first?.path.join(".") ?? ""} ${first?.message ?? ""}`.trim());
  }
  const brief = normalizeBrief(parsed.data);
  // Un brief con solo `description` cuenta como "al menos un dato": el dueño
  // escribió algo. Lo que se rechaza es un brief sin nada, que no da ni para
  // rellenar un titular sin inventar.
  if (!hasBriefData(brief)) throw new Error("brief vacío: no hay ningún dato del negocio");
  if (presets.length === 0) throw new Error("no hay presets en el catálogo");

  const warnings: string[] = [];

  // 2. Textos del sitio (9.1, `generate_copy`): el modelo los redacta ANTES de la
  // recomendacion, porque el tipo de negocio que deduce el copy sirve para
  // recomendar el preset. La guardia `guardCopy` es determinista: aunque el
  // modelo desobedezca, no se publica un dato inventado.
  const copyOutcome = await generateCopy(brief, client, warnings);
  // Quedarse sin textos del modelo NUNCA aborta la ejecucion (P0-copy-no-aborta):
  // el sistema entrega la pagina terminada y el cliente decide que cambiar. Sin
  // copy, `draftSite` cae en `genericCopy`, que esta completo, sin marcador y sin
  // datos inventados; el motivo queda como aviso para el panel.
  if ("reason" in copyOutcome) warnings.push(`copy_fallback: ${copyOutcome.reason}`);
  const copy = "copy" in copyOutcome ? copyOutcome.copy : undefined;

  // 2b. Fotos del sitio: las pide el llamador con las busquedas del copy.
  const photos = await loadPhotos(brief, copy, deps.fetchPhotos, warnings, deps.presupuestoDePeticiones);

  // 2c. Recomendación: la elige la herramienta, no el modelo. El tipo de negocio
  // del dueño manda; si esta pendiente, vale el que dedujo el copy; si no hay ni
  // eso, "negocio", que es lo unico que se sabe sin inventar.
  //
  // Los candidatos incluyen las PLANTILLAS del catálogo nuevo delante de los
  // presets: así el modelo puede elegir una de las 24 composiciones conocidas, y
  // sigue pudiendo caer en un preset antiguo si el catálogo nuevo no llegó.
  const sector = sectorForBrief(brief);
  const templates = deps.templates ?? [];
  const recommended = await callTool(recommendDesignSystem, ctx, {
    businessType: brief.businessType !== PENDING_MARKER ? brief.businessType : copy?.businessType ?? "negocio",
    candidates: [
      ...templates.map((t) => ({ id: t.id, name: t.name, summary: t.summary, keywords: [...t.keywords] })),
      ...presets.map((p) => ({ id: p.id, name: p.name, summary: p.summary, keywords: p.keywords ?? [] })),
    ],
  });
  // RESPALDO DEL PRESET, determinista y por sitio.
  //
  // ANTES: `presets[0]` cuando el modelo fallaba o decía `noConfidentMatch`. Con
  // el mismo desenlace para todos, dos clientes distintos recibían el mismo
  // diseño. Ahora, por este orden:
  //   1. el preset que elige el modelo, si responde con confianza;
  //   2. `noConfidentMatch` NO es un fallo: se elige el mejor candidato por sus
  //      `keywords` comparadas con el tipo de negocio (palabra completa);
  //   3. si nada casa, reparto estable por `siteId` sobre los presets ordenados.
  // El motivo queda en `design_preset_fallback`, que antes no se registraba: un
  // sitio que salía siempre igual no dejaba rastro de por qué.
  let preset: Preset | undefined;
  let fallbackReason: FallbackReason | undefined;
  /** Id que propuso el modelo, sea plantilla o preset. */
  let idDelModelo: string | undefined;
  /** Traza de la plantilla elegida, si el catálogo nuevo llegó. La escribe el job. */
  let traza: TrazaPlantilla | undefined;
  if (recommended.ok) {
    const out = z
      .object({ recommendations: z.array(z.object({ id: z.string() })), noConfidentMatch: z.boolean() })
      .safeParse(recommended.data);
    if (out.success) {
      if (out.data.noConfidentMatch) {
        fallbackReason = "no_confident_match";
      } else {
        idDelModelo = out.data.recommendations[0]?.id;
        if (templates.length > 0) {
          // Con catálogo de plantillas no se busca un preset por id: la plantilla
          // se elige aparte, y solo se acepta la del modelo si es compatible con
          // el sector (eso lo decide `elegirPlantilla`).
          if (idDelModelo === undefined) fallbackReason = "unknown_preset";
        } else {
        preset = presets.find((p) => p.id === idDelModelo);
        // Un id que no está en el catálogo es tan poco fiable como no tener
        // respuesta: el modelo se lo ha inventado.
        if (preset === undefined) fallbackReason = "unknown_preset";
        }
      }
    } else {
      fallbackReason = "model_unavailable";
    }
  } else {
    fallbackReason = "model_unavailable";
  }

  // 2d. PLANTILLA (base × tono): composición conocida, adaptada al negocio.
  //
  // Sector → tonos válidos → base y tono dentro de los compatibles. El sector se
  // lee del brief con la misma tabla que el banco de fotos; la elección y su
  // motivo se registran sin un solo dato del dueño.
  if (templates.length > 0) {
    const reglas = reglasDelSector(sector, deps.sectores);
    const eleccion = elegirPlantilla({
      sector,
      siteId: ctx.siteId,
      propuestaDelModelo: idDelModelo,
      textoDelNegocio: [
        brief.businessType !== PENDING_MARKER ? brief.businessType : "",
        brief.service !== PENDING_MARKER ? brief.service : "",
      ].join(" "),
      reglasDeSector: reglas,
    });
    const adaptada = adaptarPlantilla({
      plantilla: eleccion.plantilla,
      sector,
      brief,
      hasGallery: (photos?.gallery.length ?? 0) >= GALLERY_MIN,
      hasHeroPhoto: photos?.hero !== undefined,
      reglasDeSector: reglas,
    });
    // La traza NO se escribe aquí: la escribe el job, que es el único que conoce
    // el `runId` de la ejecución. Aquí solo se devuelve lo que hay que registrar.
    traza = trazaDePlantilla(eleccion, ctx.runId);
    warnings.push(...eleccion.warnings, ...adaptada.warnings);
    warnings.push(`plantilla: ${eleccion.plantilla.id} (${eleccion.motivo})`);
    preset = adaptada.preset;
  }

  if (preset === undefined) {
    const tipo = brief.businessType !== PENDING_MARKER ? brief.businessType : copy?.businessType ?? "";
    preset = presetByKeywords(tipo, presets);
    if (preset === undefined) {
      preset = presetBySite(ctx.siteId, presets);
      if (preset === undefined) {
        // Sin sitio (o sin presets) no hay reparto posible: queda el primero,
        // que es lo único que se puede hacer sin inventar. Se registra igual.
        fallbackReason = fallbackReason === "no_confident_match" ? "no_site" : fallbackReason ?? "no_site";
      }
    }
    if (preset !== undefined && fallbackReason !== undefined) {
      console.warn("design_preset_fallback", { reason: fallbackReason, presetId: preset.id, siteId: ctx.siteId ?? "" });
      warnings.push("preset elegido sin el modelo: " + fallbackReason);
    }
  }
  // Garantía de que hay preset: `presets` no vacío ya se comprobó al entrar.
  preset = preset ?? presets[0]!;

  // 3. Borrador definitivo: `draftSite` ya valida contra `site-schema`.
  const doc = draftSite(brief, preset, copy, photos, { siteId: ctx.siteId });

  // 3b. Inventario y plan: decisiones en datos, antes de escribir nada.
  const inv = inventory(brief);
  const plan = planSections(brief, preset, copy, photos);
  // T-025: lo que el patrón pedía y no se escribió (sin tipo o sin datos del
  // dueño) se avisa aquí; el documento no lo lleva.
  warnings.push(...plan.warnings);

  // 4. Checkpoint antes de tocar nada (spec 9.1, paso 5).
  const store = createStore(doc);
  const checkpoint = saveCheckpoint(store, "chk_fast");

  // 5. Linter de contenido (6.4). Un `error` bloquea: no se aplica nada.
  // Las fotos de `photos` ya vienen licenciadas por `fetchPhotos` (la API interna
  // solo devuelve activos con `license` registrado); sin esto, 6.4 marcaba
  // IMAGE_LICENSE_MISSING en todo sitio con foto, aunque la licencia constara.
  const licensedAssetIds = photos !== undefined
    ? [photos.hero?.assetId, ...photos.gallery.map((p) => p.assetId)].filter((id): id is string => id !== undefined)
    : [];
  const findings6_4 = lintSite(doc, { licensedAssetIds });
  if (hasError(findings6_4)) {
    throw new Error(`lint 6.4: ${findings6_4.filter((f) => f.severity === "error").map((f) => f.code).join(", ")}`);
  }

  // 6. Linter visual (6.5) sobre el HTML ya renderizado de la home.
  //
  // 6.5 NO bloquea nunca (9.1): "el agente nunca se bloquea a si mismo ni bloquea
  // al dueno por una regla de estilo". Un `error` de 6.5 se entrega igual, con el
  // aviso puesto, tanto si lo pidio el dueno como si salio del propio borrador; la
  // diferencia es solo lo que se le cuenta. Lanzar aqui dejaria al dueno sin sitio
  // por un defecto de estilo, que es justo lo que la spec prohibe.
  const pageId = doc.pages[0]!.id;
  const findings6_5 = lintHtml(renderPage(doc, pageId), pageId);
  const visualErrors = findings6_5.filter((f) => f.severity === "error");
  if (visualErrors.length > 0) {
    const codes = visualErrors.map((f) => f.code).join(", ");
    warnings.push(
      ownerRequested
        ? `6.5 aplicado a petición del dueño: ${codes}`
        : `6.5 avisa en el borrador: ${codes}`,
    );
  }

  // 7. Una sola ronda: el modelo solo escribe el resumen que lee el dueño.
  const pendingText = brief.pending.map((f) => FIELD_LABEL[f]).join(", ");
  // El texto libre del dueño viaja solo aqui: es contexto para el resumen, no
  // una fuente de contenido. `undefined` deja el mensaje como estaba.
  const contextText = briefDescriptionContext(brief);
  // Instantánea del documento verificado: es lo único que se entrega (Fix B).
  const verified = structuredClone(store.doc);
  // El resumen es prosa: no toca el sitio. Solo herramientas que NO mutan
  // (T-002.7, Fix A). `maxRounds: 1` limita rondas, no llamadas: el bucle del
  // SDK ejecuta las herramientas de la ronda igualmente, así que pasar aquí las
  // mutables dejaba al modelo escribir texto que nunca vio la guardia.
  const readOnlyTools = makeDesignTools(store).filter((tool) => !tool.mutates);
  const run = await runAgent({
    agent: designAgent,
    client,
    tracker,
    tools: readOnlyTools as never,
    ctx,
    messages: [
      {
        role: "user",
        content:
          `Preset aplicado: ${preset.id} (${preset.name}). ` +
          `Datos que faltan por confirmar: ${pendingText || "ninguno"}. ` +
          `Hallazgos de 6.5: ${findings6_5.length}. ` +
          (contextText === undefined
            ? ""
            : `El dueño describió su negocio así: ${contextText} `) +
          "Usa esa descripción solo como contexto para el resumen: no la copies " +
          "al sitio, no la presentes como un dato confirmado y no inventes nada a partir de ella. " +
          "Resume en dos frases lo que se ha hecho.",
      },
    ],
    opts: {
      maxRounds: 1,
      // Checkpoint previo a cualquier mutación pedida por el modelo (9.1).
      beforeMutation: async () => {
        saveCheckpoint(store, "chk_pre");
      },
    },
  });
  if (!run.ok && run.stop.kind === "budget") {
    warnings.push(`presupuesto agotado en la ronda rapida: ${run.stop.limit}`);
  }

  // Defensa en profundidad (T-002.7, Fix B): el Fix A cierra el camino conocido,
  // esto cierra cualquier otro. Si la ronda de resumen cambió el documento, se
  // descarta: lo entregado es lo que pasó por la guardia, la completitud, la red
  // del marcador y los linters, no lo que quedó en el store después.
  if (JSON.stringify(store.doc) !== JSON.stringify(verified)) {
    warnings.push("resumen_intento_mutar: se descarta el cambio y se entrega el borrador verificado");
    store.doc = structuredClone(verified);
  }
  const delivered = assertDeliverable(store.doc);

  return {
    doc: delivered,
    presetId: preset.id,
    inventory: inv,
    plan,
    pending: brief.pending,
    findings6_4,
    findings6_5,
    warnings,
    checkpointId: checkpoint.id,
    ...(traza === undefined ? {} : { plantilla: traza }),
    // La dirección se registra con el `runId` de la ejecución, igual que la
    // plantilla: el agente sabe qué se eligió y por qué, el job sabe el `runId`.
    ...(doc.theme.direccion === undefined ? {} : { direccion: trazaDeDireccion(doc.theme.direccion, ctx.runId) }),
  };
}

/**
 * Última comprobación antes de entregar (T-002.7, Fix B.3).
 *
 * Las mismas que cierran `draftSite`: el esquema y la red del marcador. Si algo
 * no las pasa, se lanza un error claro en vez de entregar un documento que no
 * se ha verificado. No repara: si llega aquí roto, el fallo está antes.
 */
function assertDeliverable(doc: SiteDocument): SiteDocument {
  const check = validateSiteDocument(doc);
  if (!check.ok) throw new Error(`documento no entregable: ${check.errors.join("; ")}`);
  if (containsMarker(JSON.stringify(check.doc))) throw new Error("documento no entregable: contiene el marcador pendiente");
  return check.doc;
}

/** Lo que devuelve `generateCopy`: el copy listo o el motivo cerrado del fallo. */
type CopyOutcome = { copy: SiteCopy } | { reason: string };

/** Un fallo así puede salir bien a la segunda: red, 5xx, límite momentáneo. */
const RETRYABLE_TRANSPORT = new Set(["timeout", "rate_limit", "provider_error", "unknown"]);

/**
 * Una llamada al modelo para los textos del sitio (9.1, `generate_copy`).
 *
 * Usa el mismo `client` que el resumen: el `LlmClient` ya lleva el `tracker`
 * dentro, asi que el gasto del copy entra en el presupuesto de la ejecucion y se
 * para por las mismas reglas (tokens, coste, tiempo y cortacircuitos).
 *
 * La lectura la hace `readCopy`, que devuelve el motivo cerrado del fallo. Si el
 * fallo es de lectura (json, truncado o esquema) se reintenta UNA vez con el
 * mismo prompt mas la linea que lo explica; un fallo de transporte solo se
 * reintenta cuando puede salir bien a la segunda (timeout, rate limit, error del
 * proveedor, causa desconocida). Presupuesto agotado, peticion invalida y
 * rechazo del modelo no se reintentan: otra llamada no cambia el resultado y, sin
 * saldo, no se puede pagar. Los motivos nunca llevan texto del dueño.
 */
async function generateCopy(
  brief: QuickBrief,
  client: LlmClient,
  warnings: string[],
): Promise<CopyOutcome> {
  const prompt = copyPrompt(brief);
  const ask = (content: string) =>
    client.complete({
      model: designAgent.model,
      messages: [{ role: "user", content }],
      // El JSON completo del esquema ronda los 1 500 tokens; 4 096 deja sitio a
      // un copy detallado sin disparar el coste de una salida que no se usa.
      maxOutputTokens: 4_096,
      temperature: 0.4,
    });

  const read = (out: Awaited<ReturnType<typeof ask>>): CopyOutcome => {
    if (!out.ok) {
      // `stop.kind` solo dice "done" o "budget": NO distingue la causa. Un 502, un
      // timeout, un limite y un rechazo del modelo llegan los cuatro como "done",
      // y con `transport_done` el reintento no sabia si valia la pena. La causa
      // real vive en `error.code`; de ahi sale el sufijo, sin texto libre.
      const cause = out.stop.kind === "budget" ? "budget" : (out.error?.code ?? "unknown");
      return { reason: `transport_${cause}` };
    }
    const result = readCopy(out.result.text, out.result.finishReason);
    return result.ok ? { copy: result.copy } : { reason: result.reason };
  };

  // Lectura + guardia en un solo paso: si el copy se lee, pasa por `finishCopy`
  // y su `reason` (p. ej. `empty_services`) cuenta igual que un motivo de
  // lectura. Asi la poda de la guardia entra en el reintento (ADR 0002).
  //
  // Los avisos de la guardia son POR INTENTO: cada `settle` devuelve los suyos
  // y solo se publican los del intento que gana. Si el primero se descarta y el
  // segundo salva el copy, el panel no debe enseñar podas de un texto que nunca
  // llego al sitio (spec §10, deuda de T-001).
  const settle = (out: Awaited<ReturnType<typeof ask>>): Attempt => {
    const outcome = read(out);
    return "copy" in outcome ? finishCopy(outcome.copy, brief) : { outcome, warnings: [] };
  };
  const win = (attempt: Attempt): CopyOutcome => {
    // Un intento sin copy no publica sus podas: no hay texto suyo en el sitio,
    // y el motivo del fallo ya viaja en el `reason` (`copy_fallback` o el error).
    if ("copy" in attempt.outcome) warnings.push(...attempt.warnings);
    return attempt.outcome;
  };

  const first = settle(await ask(prompt));
  if ("copy" in first.outcome) return win(first);

  const transportCause = first.outcome.reason.startsWith("transport_")
    ? first.outcome.reason.slice("transport_".length)
    : undefined;
  // Un fallo de transporte SOLO se corta cuando reintentar no puede cambiar el
  // resultado: presupuesto agotado (no queda saldo para otra llamada), peticion
  // invalida y rechazo del modelo. Timeout, rate limit, error del proveedor y
  // motivo desconocido si se reintentan: antes cualquier `transport_*` cortaba y
  // un solo 502 con `maxRetries: 0` en el worker perdia el sitio entero.
  if (transportCause !== undefined && !RETRYABLE_TRANSPORT.has(transportCause)) return win(first);

  // Segundo y ultimo intento: lo que salga (copy, motivo de lectura, motivo de
  // la guardia o de transporte) es el final; un `reason` vuelve al llamador como
  // aviso `copy_fallback` (ya no aborta la ejecucion). Los avisos del primero se
  // descartan.
  return win(settle(await ask(`${prompt}\n\n${retryLine(first.outcome.reason)}`)));
}

/** Un intento de copy: su resultado y los avisos de guardia que produjo. */
interface Attempt {
  outcome: CopyOutcome;
  warnings: string[];
}

/** Guardia determinista + avisos: no se publica lo que parece inventado. */
function finishCopy(copy: SiteCopy, brief: QuickBrief): Attempt {
  const guarded = guardCopy(copy, brief);
  // Lo podado viaja al panel: el dueno ve que texto se descarto y por que, sin
  // que se le haya publicado nada inventado. Se devuelve, no se publica: quien
  // decide si este intento gana es `generateCopy`.
  const warnings = guarded.dropped.length > 0 ? [`copy_guard: ${guarded.dropped.join(", ")}`] : [];
  // Sin ningun servicio valido el copy no sirve: la seccion `features` se
  // omite y el sitio se quedaria sin lo que el dueno pidio. Se trata como copy
  // no disponible: entra en el reintento como motivo de lectura (`empty_services`
  // no empieza por `transport_`) y, si tampoco sale, el diseño continua con
  // `genericCopy` y el aviso `copy_fallback`.
  if (guarded.copy.services.length === 0) return { outcome: { reason: "empty_services" }, warnings };
  return { outcome: { copy: guarded.copy }, warnings };
}

/**
 * Fotos del sitio (B1): las busca el llamador con las consultas del copy.
 *
 * Este paquete no hace fetch ni conoce ningun proveedor: `fetchPhotos` llega
 * inyectado. Un fallo o una lista vacia NO rompe el diseño: se avisa y el sitio
 * sale con las fotos que haya.
 *
 * Las consultas NO salen solo del copy del modelo: si el modelo fallo (o no trajo
 * `photoQueries`) se usan las de `genericCopy`, que siempre las tiene. Antes, sin
 * copy del modelo, `queries === undefined` salia sin pedir nada y Pexels no se
 * llamaba nunca: el mismo fallo se cobraba dos veces, textos y fotos.
 *
 * REINTENTO (criterio 1 del 29-nov). Una portada publicada no puede salir con una
 * sola foto: lo que pasó en la cafetería es que la consulta del copy devolvió
 * menos de `GALLERY_MIN` fotos de galería y la sección se cayó en silencio. Pedir
 * fotos es responsabilidad del sistema, así que cuando no llegan:
 *
 *   1. se reintenta con la consulta de respaldo del SECTOR
 *      (`SECTOR_PHOTO_QUERIES`), que es la que sabe qué hay en el banco local
 *      —la ruta interna elige la carpeta del banco por `sector`, así que esta
 *      consulta es justo la que casa con esas fotos—;
 *   2. se sube el número de resultados pedidos (la ruta interna admite 6 como
 *      máximo, así que el reintento pide eso): con 4 a veces solo hay 2 que
 *      pasan el filtro de orientación;
 *   3. si aun así faltan, se AVISA con el número exacto (`fotos_insuficientes`),
 *      que viaja al informe del borrador. La galería se omite con su motivo, pero
 *      el hero que sí trajo foto no se tira.
 *
 * Cada llamada aporta: no se repite la misma búsqueda con el mismo tope.
 */
async function loadPhotos(
  brief: QuickBrief,
  copy: SiteCopy | undefined,
  fetchPhotos: FastDesignDeps["fetchPhotos"],
  warnings: string[],
  presupuestoPedido?: number,
): Promise<SitePhotos | undefined> {
  // Sin `fetchPhotos` el llamador no sabe buscar fotos: eso no es un fallo y no
  // se avisa. Es lo unico que deja el sitio sin fotos por decision.
  if (fetchPhotos === undefined) return undefined;
  const queries = copy?.photoQueries ?? genericCopy(brief).photoQueries;
  if (queries === undefined) return undefined;
  // El sector lo decide este paquete, no el llamador: sale del brief con la
  // misma tabla determinista que usa el banco para elegir carpeta.
  const sector = sectorForBrief(brief);
  const respaldo = SECTOR_PHOTO_QUERIES[sector];
  /** Lo máximo que admite la ruta interna de fotos. */
  const TOPE_DE_LA_RUTA = 6;
  const pedidas = new Set<string>();
  /**
   * PETICIONES REALES GASTADAS, contra el presupuesto de la ejecución.
   *
   * POR QUÉ EXISTE (T-035, 2.ª vuelta): con el reintento, una generación hacía
   * cinco llamadas a la ruta de fotos —y cada una es una búsqueda externa cuando
   * hay clave—, y nada lo acotaba. El tope estaba implícito en la forma del
   * código: tres intentos escritos a mano, uno de ellos con dos llamadas. El
   * caso peor real medido es 5 (ver `PRESUPUESTO_DE_PETICIONES`); con el
   * presupuesto, un reintento futuro no puede pasar de ahí aunque alguien añada
   * un cuarto intento, porque no quedan peticiones que gastar.
   */
  let gastadas = 0;
  // El llamador puede BAJAR el presupuesto (una prueba, un negocio que no quiera
  // gastar cuota) pero nunca subirlo por encima del maximo del modulo.
  const presupuesto = Math.max(1, Math.min(presupuestoPedido ?? PRESUPUESTO_DE_PETICIONES, PRESUPUESTO_DE_PETICIONES));

  /**
   * Pide fotos; nunca lanza. Devuelve `[]` si esa búsqueda ya se hizo igual.
   *
   * CUENTA CONTRA EL PRESUPUESTO **ANTES** DE PEDIR, también cuando la petición
   * va a fallar: el presupuesto se gasta igual en el camino de fallo, que es
   * justo donde el reintento encadenaba llamadas (404, TCP caído, respuesta
   * vacía). Un camino de error no puede hacer más peticiones que uno de éxito.
   * Agotar el presupuesto no es un fallo: se deja de pedir y lo que falte se
   * avisa con su número en `fotos_insuficientes`.
   */
  const pedir = async (query: string, orientation: "landscape" | "square", count: number): Promise<PhotoRef[]> => {
    const tope = Math.max(1, Math.min(count, TOPE_DE_LA_RUTA));
    const clave = `${orientation}|${query}|${tope}`;
    if (pedidas.has(clave)) return [];
    if (gastadas >= presupuesto) return [];
    pedidas.add(clave);
    gastadas += 1;
    try {
      return await fetchPhotos({ query, orientation, count: tope, sector });
    } catch {
      return [];
    }
  };

  /** Añade sin duplicar: la misma foto no puede salir dos veces en la página. */
  const sumar = (destino: PhotoRef[], fotos: readonly PhotoRef[]): void => {
    for (const foto of fotos) if (!destino.some((p) => p.assetId === foto.assetId)) destino.push(foto);
  };

  try {
    // 1. Hero y galería con las consultas del copy. La galería pide uno de más:
    //    el filtro de orientación puede descartar alguno por el camino.
    const galeria: PhotoRef[] = [];
    const [heroDelCopy, galeriaDelCopy] = await Promise.all([
      pedir(queries.hero, "landscape", 1),
      pedir(queries.gallery, "square", GALLERY_MIN + 1),
    ]);
    let heroe = heroDelCopy[0];
    sumar(galeria, galeriaDelCopy);

    // 2. Reintento con lo que el banco del sector sí tiene, y con más resultados.
    if (heroe === undefined) {
      const delSector = await pedir(respaldo.hero, "landscape", 2);
      heroe = delSector[0];
    }
    if (galeria.length < GALLERY_MIN) {
      // El reintento pide el máximo de la ruta: con cuatro resultados el filtro
      // de orientación puede dejar la galería en dos.
      sumar(galeria, await pedir(respaldo.gallery, "square", TOPE_DE_LA_RUTA));
    }
    if (galeria.length < GALLERY_MIN) {
      // Tercer intento: el tope de la ruta, por si la primera búsqueda tenía más
      // fotos de las que cabían en cuatro resultados. El presupuesto decide si
      // estas dos llegan a hacerse: en el caso peor real sí (5 en total), y por
      // eso el presupuesto es 5 y no 4.
      sumar(galeria, await pedir(queries.gallery, "square", TOPE_DE_LA_RUTA));
      sumar(galeria, await pedir(respaldo.gallery, "square", TOPE_DE_LA_RUTA));
    }
    // Si el presupuesto se agotó y aun así faltan, que quede dicho: no se oculta
    // el motivo de una portada con pocas fotos.
    const algunIntentoBloqueado = gastadas >= presupuesto && galeria.length < GALLERY_MIN;
    if (algunIntentoBloqueado) warnings.push("fotos_insuficientes: presupuesto_de_peticiones_agotado");

    // 3. Sin NADA que publicar sí es `photos_unavailable`: no hay foto de
    //    portada ni de galería. Con alguna foto, el sitio se publica con esa.
    if (heroe === undefined && galeria.length === 0) {
      warnings.push("photos_unavailable");
      return undefined;
    }
    // Lo que falta queda dicho con su número, y viaja al informe del borrador.
    if (heroe === undefined) warnings.push("fotos_insuficientes: portada=0/1");
    if (galeria.length < GALLERY_MIN) warnings.push(`fotos_insuficientes: galeria=${galeria.length}/${GALLERY_MIN}`);
    return heroe === undefined ? { gallery: galeria } : { hero: heroe, gallery: galeria };
  } catch {
    warnings.push("photos_unavailable");
    return undefined;
  }
}

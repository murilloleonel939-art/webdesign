import { budgetSchema, type BudgetTracker, type LlmClient } from "@webdesign/llm";
import {
  FAST_BUDGET,
  normalizeBrief,
  runFastDesign,
  sectorForBrief,
  type FastDesignDeps,
  type FastDesignResult,
  type Plantilla,
  type Preset,
  type ReglasPorSector,
  type Sector,
} from "@webdesign/agent-design";
import { mergeOwnerContent, type SiteDocument } from "@webdesign/site-schema";

// Job del agente de diseño (spec 9.1, Fase 4; punto C).
//
// Logica pura: no habla con Redis ni con Postgres. Todo lo que toca el mundo
// exterior entra por `deps`, y eso es lo que permite probarlo sin levantar nada.
//
// Lo que este job NO hace: publicar. El unico efecto sobre el sitio es
// `saveDraft`, y solo si el diseño es valido y el borrador no ha cambiado por
// debajo. El token del agente se revoca SIEMPRE, salga como salga el job.

/** Datos del job. El token NO viaja aqui: lo carga `makeClient` en el worker. */
export interface DesignJob {
  runId: string;
  siteId: string;
  userId: string;
  brief: unknown;
  /**
   * El dueño pidió un cambio explícito en el chat de esta ejecución (T-027).
   *
   * Su texto no basta para saberlo: `brief.description` lleva también la frase
   * con la que creó el sitio. Lo decide el panel, que es el único que ve si el
   * dueño escribió en el compositor, y viaja aquí como marca explícita. Con la
   * marca, sus textos escritos a mano no se conservan: si se conservaran, su
   * petición no se aplicaría nunca. Sus datos sí se conservan siempre.
   */
  changeRequest?: boolean;
}

/** Estado final que se escribe en `agent_runs.status` (0014 lo acota). */
export type DesignRunStatus = "ok" | "error" | "budget_exhausted";

export interface DesignJobResult {
  status: DesignRunStatus;
  /** Texto legible para el dueno. Nunca un codigo interno. */
  stopReason: string;
  /** Copia de trabajo ya guardada, si se llego a guardar. */
  rev?: number;
}

export type DesignSaveResult =
  | { ok: true; rev: number }
  | { ok: false; reason: "conflict"; currentRev?: number }
  | { ok: false; reason: "invalid"; errors?: string[] };

/** Cliente ya autenticado para esta ejecucion. */
export interface DesignClient {
  client: LlmClient;
  tracker: BudgetTracker;
  /** Token corto del run: el transporte lo envia al gateway en cada llamada. */
  token: string;
  /** Base de la API interna que viaja en el `RunContext`. */
  apiBaseUrl: string;
}

/** Foto devuelta por la ruta interna de fotos, ya mapeada para el agente. */
export interface DesignPhoto {
  assetId: string;
  alt: string;
}

/**
 * Catálogo de plantillas y reglas de sector, tal como sale de la base.
 *
 * `templates` vacío es el caso normal de una base sin la migración `0028`
 * aplicada: el job sigue con los presets de `design_styles`, que es el camino de
 * antes. `sectores` ausente para un sector cae en `REGLAS_SECTOR`.
 */
export interface CatalogoDePlantillas {
  templates: Plantilla[];
  sectores: ReglasPorSector;
}

/** Ejecutor del agente. Se inyecta para poder espiarlo en las pruebas. */
export type FastDesignRunner = typeof runFastDesign;

export interface DesignDeps {
  /** Borrador actual del sitio, o `undefined` si no hay ninguno. */
  loadDraft(userId: string, siteId: string): Promise<{ rev: number; doc: unknown } | undefined>;
  /** Presets del catalogo: el diseño sale de datos, no de la imaginacion. */
  loadPresets(): Promise<Preset[]>;
  /**
   * Plantillas (base × tono) y reglas de sector del catálogo nuevo.
   *
   * Sin filas (tablas vacías o base sin migrar) devuelve listas vacías y el job
   * diseña con el preset viejo: el catálogo nuevo es una mejora, no un requisito.
   */
  loadTemplates(): Promise<CatalogoDePlantillas>;
  /**
   * Guarda el checkpoint PREVIO en `draft_checkpoints` (spec 9.1).
   *
   * Se escribe antes de que el agente toque nada, con el borrador tal como
   * estaba: es lo que hace posible "deshacer todo" desde el panel. Sin el, el
   * agente podria cambiar el borrador sin vuelta atras. Si no se puede guardar,
   * el job no continua: se cerraria como `ok` un cambio sin retorno.
   */
  saveCheckpoint(input: {
    userId: string;
    siteId: string;
    runId: string;
    /** Revision del borrador que se esta fotografiando. */
    rev: number;
    doc: unknown;
    label: string;
  }): Promise<void>;
  /** Guarda con `expectedRev`: el job nunca pisa un cambio del dueno. */
  saveDraft(input: {
    userId: string;
    siteId: string;
    doc: unknown;
    expectedRev: number;
  }): Promise<DesignSaveResult>;
  /** Cierra la ejecucion con su estado y el motivo. */
  finishRun(runId: string, userId: string, status: DesignRunStatus, stopReason: string): Promise<void>;
  /** Revoca el token temporal. Se llama siempre, tambien al fallar. */
  revokeToken(runId: string, userId: string): Promise<void>;
  /** Arma el cliente del gateway y su presupuesto. `undefined` si no se puede. */
  makeClient(job: DesignJob): Promise<DesignClient | undefined>;
  /**
   * `fetch` para la ruta interna de fotos. Se inyecta para poder probar el job
   * sin red: sin el, se usa el global.
   */
  fetch?: typeof globalThis.fetch;
  /**
   * Ejecutor del agente. Por defecto, `runFastDesign`; se inyecta para poder
   * comprobar en las pruebas que el job le pasa las plantillas y las reglas de
   * sector, que es justo lo que faltaba cuando el catálogo no se usaba.
   */
  runDesign?: FastDesignRunner;
}

/** Etiqueta del checkpoint previo: el dueno la ve en el historial del editor. */
export const PRE_RUN_CHECKPOINT_LABEL = "Antes del diseño con IA";

/**
 * Presupuesto del modo rapido con todos los limites que exige 8.2.
 *
 * `FAST_BUDGET` no trae `maxContextTokens`; el schema lo completa con su valor
 * por defecto. Se aplana con el schema, no a mano, para que el limite no se
 * quede fuera si el catalogo cambia.
 */
export function fastBudget(): ReturnType<typeof budgetSchema.parse> {
  return budgetSchema.parse({ ...FAST_BUDGET });
}

/** Motivo legible de una parada por presupuesto, sin codigos internos. */
function budgetReason(limit: string, saved: DesignSaveResult): string {
  // Lo que de verdad le importa al dueno: si su borrador cambio o no. El motivo
  // del presupuesto se dice igual, pero nunca se da por guardado lo que no lo
  // esta.
  if (!saved.ok) {
    return saved.reason === "conflict"
      ? "Se agotó el presupuesto y además cambió el borrador mientras se generaba: no se ha sobrescrito nada"
      : "Se agotó el presupuesto y el diseño no se pudo guardar: contenido no válido";
  }
  switch (limit) {
    case "tokens":
      return "Se agotó el presupuesto de tokens de esta ejecución";
    case "cost":
      return "Se agotó el presupuesto de coste de esta ejecución";
    case "time":
      return "La ejecución superó el tiempo máximo";
    case "tool_calls":
      return "La ejecución hizo demasiadas llamadas a herramientas";
    case "context":
      return "El contexto era demasiado grande para el modelo";
    default:
      return "Se agotó el presupuesto de la ejecución";
  }
}

/** Extrae el limite de la advertencia que deja `runFastDesign` al agotarse. */
function budgetLimit(result: FastDesignResult): string | undefined {
  const found = result.warnings.find((w) => w.startsWith("presupuesto agotado"));
  if (!found) return undefined;
  const parts = found.split(":");
  return parts[1]?.trim();
}

/**
 * Ejecuta el modo rapido sobre el borrador del sitio y deja el resultado a la
 * vista del dueno.
 *
 * Orden: leer borrador y presets, ejecutar el agente, guardar con la revision
 * leida, cerrar la ejecucion. Un 6.4 con `error` o un brief invalido hacen que
 * `runFastDesign` lance: entonces no se guarda nada. Una revision que cambio
 * mientras el agente trabajaba tampoco se pisa: se cierra como `error`.
 */
export async function processDesignJob(deps: DesignDeps, job: DesignJob): Promise<DesignJobResult> {
  try {
    const current = await deps.loadDraft(job.userId, job.siteId);
    if (!current) {
      // Sin borrador no hay donde aplicar el diseño, y no es un fallo del dueno.
      return await finish(deps, job, "error", "El sitio no tiene borrador sobre el que diseñar");
    }

    let made: DesignClient | undefined;
    try {
      made = await deps.makeClient(job);
    } catch (e) {
      return await finish(deps, job, "error", `No se pudo preparar el modelo: ${message(e)}`);
    }
    if (!made) {
      return await finish(deps, job, "error", "El servicio de diseño no está disponible ahora mismo");
    }

    const presets = await deps.loadPresets();
    // Catálogo nuevo: plantillas y reglas de sector. Si llega vacío, `templates`
    // va vacío y `runFastDesign` hace exactamente lo de antes (preset viejo).
    const catalogo = await deps.loadTemplates();
    if (presets.length === 0) {
      // Sin catalogo el diseño saldria inventado. Se cierra antes de gastar.
      return await finish(deps, job, "error", "El catálogo de estilos no está disponible ahora mismo");
    }

    // Checkpoint PREVIO (9.1): el borrador tal como estaba, antes de que el
    // agente toque nada. Si no se puede guardar no se sigue: un cambio sin
    // vuelta atras es peor que no cambiar.
    try {
      await deps.saveCheckpoint({
        userId: job.userId,
        siteId: job.siteId,
        runId: job.runId,
        rev: current.rev,
        doc: current.doc,
        label: PRE_RUN_CHECKPOINT_LABEL,
      });
    } catch (e) {
      return await finish(deps, job, "error", `No se pudo guardar el punto de vuelta atras: ${message(e)}`);
    }

    let result: FastDesignResult;
    // Recuento de lo que devolvio la ruta de fotos: se registra despues, con el
    // run ya identificado, y nunca con la query ni URLs.
    const photosTally = { hero: false, gallery: 0 };
    // Sector de la biblioteca de fotos (T-020): se decide aqui, del mismo brief
    // que recibe el agente y con la misma tabla determinista. La ruta interna lo
    // usa para elegir carpeta del banco; si no llega o no se reconoce, `neutro`.
    const sector = sectorForBrief(normalizeBrief(job.brief));
    try {
      result = await (deps.runDesign ?? runFastDesign)({
        brief: job.brief,
        presets,
        templates: catalogo.templates,
        sectores: catalogo.sectores,
        client: made.client,
        tracker: made.tracker,
        ctx: {
          runId: job.runId,
          userId: job.userId,
          siteId: job.siteId,
          token: made.token,
          // El agente redacta para el dueno: siempre en castellano.
          locale: "es",
          apiBaseUrl: made.apiBaseUrl,
        },
        fetchPhotos: makeFetchPhotos(deps.fetch ?? globalThis.fetch, made.apiBaseUrl, made.token, job.siteId, photosTally, sector),
      });
    } catch (e) {
      // Un 6.4 con error, un brief invalido o un fallo del modelo: no se guarda
      // nada. El borrador del dueno queda como estaba.
      //
      // Quedarse sin textos del modelo NO pasa por aqui: no aborta el diseño
      // (P0-copy-no-aborta). El sitio se entrega con `genericCopy` y el motivo
      // llega en `warnings` como `copy_fallback`, que es lo que se registra abajo.
      return await finish(deps, job, "error", `No se pudo completar el diseño: ${message(e)}`);
    }

    const copyFallback = result.warnings.find((w) => w.startsWith("copy_fallback: "));
    if (copyFallback !== undefined) {
      console.warn("design_copy_fallback", { runId: job.runId, reason: copyFallback.slice("copy_fallback: ".length) });
    } else {
      console.info("design_copy_ok", { runId: job.runId, pages: result.plan.pages.length });
    }

    console.info("design_photos", { runId: job.runId, hero: photosTally.hero, gallery: photosTally.gallery });

    // Traza de la plantilla elegida. La construye el agente (sabe el motivo) con
    // el `runId` del contexto, que es el del job. Solo ids y el motivo: ni el
    // nombre del negocio, ni el brief, ni las consultas de fotos.
    if (result.plantilla !== undefined) {
      console.info("design_template_choice", result.plantilla);
    }

    // Traza de la dirección de arte (T-040a): id, nombre y motivo. Sirve para
    // responder «¿por qué este sitio se ve así?» sin abrir el documento, que sí
    // lleva los datos del dueño. Ni un dato suyo aquí.
    if (result.direccion !== undefined) {
      console.info("design_art_direction", result.direccion);
    }

    // Fusión con lo que ya estaba (T-027). `current` es el borrador tal como se
    // leyó ANTES de ejecutar, y es la referencia correcta: si el dueño guardó
    // mientras el agente trabajaba, el guardado de abajo falla por revisión y no
    // se escribe nada. El diseño aporta estructura, orden y estilo; el dueño
    // aporta sus datos y el texto que escribió a mano.
    const doc = mergedDocument(current.doc, result.doc, job.changeRequest === true);

    const limit = budgetLimit(result);
    if (limit !== undefined) {
      // Hubo borrador valido, pero la ejecucion se quedo sin presupuesto antes
      // de cerrar el resumen. Se guarda igualmente: es trabajo ya hecho. El
      // resultado del guardado NO se ignora: si el dueno cambio el borrador o
      // el documento no valida, el motivo se lo dice a el y no un falso "listo".
      const savedBudget = await deps.saveDraft({
        userId: job.userId, siteId: job.siteId, doc, expectedRev: current.rev,
      });
      return await finish(deps, job, "budget_exhausted", budgetReason(limit, savedBudget), savedBudget.ok ? savedBudget.rev : undefined);
    }

    const saved = await deps.saveDraft({
      userId: job.userId, siteId: job.siteId, doc, expectedRev: current.rev,
    });
    if (saved.ok) {
      return await finish(deps, job, "ok", summary(), saved.rev);
    }
    if (saved.reason === "conflict") {
      // El dueno guardo mientras el agente trabajaba. Reintentar pisaria su
      // trabajo, asi que el job se cierra sin reintento.
      return await finish(
        deps, job, "error",
        "Mientras se generaba el diseño cambió el borrador: no se ha sobrescrito nada",
      );
    }
    return await finish(deps, job, "error", `El diseño no se pudo guardar: ${saved.errors?.join(", ") ?? "contenido no válido"}`);
  } finally {
    // El token vive minutos, pero no debe sobrevivir a la ejecucion ni cuando
    // todo ha ido mal. Un fallo al revocar no cambia el resultado del job.
    await deps.revokeToken(job.runId, job.userId).catch(() => undefined);
  }
}

/**
 * Funde el rediseño con el borrador que ya había, justo antes de guardar (T-027).
 *
 * `runFastDesign` reconstruye el documento desde el preset: sin esta fusión, un
 * rediseño borraba los testimonios, los precios y las cifras que el dueño había
 * escrito en el panel, su titular corregido a mano y su teléfono. Es la clase de
 * pérdida que hace que un cliente se vaya, y el agente no puede evitarla solo:
 * no sabe qué escribió el dueño.
 *
 * La fusión no adivina: lee las marcas `ownerEdited` que dejó el guardado del
 * panel y conserva lo que ellas señalan. Lo demás (estructura, orden, estilo y
 * los textos que nadie tocó) sigue viniendo del rediseño.
 */
function mergedDocument(previous: unknown, next: SiteDocument, changeRequest: boolean): SiteDocument {
  const merged = mergeOwnerContent(previous, next, changeRequest ? { changeRequest: true } : {});
  // Se registra solo el hecho, nunca el texto del dueño.
  if (JSON.stringify(merged) !== JSON.stringify(next)) {
    console.info("design_owner_merge", { kept: true, changeRequest });
  }
  return merged;
}

/**
 * Texto corto para el dueño: la web está lista y qué queda por completar.
 *
 * Nunca menciona el preset: al dueño no le dice nada el id de un estilo del
 * catálogo, y el mensaje es la primera cosa que lee al terminar.
 */
function summary(): string {
  // Un solo texto, sin contar lo que falta: el panel ya le ensena al dueno las
  // marcas del borrador, y el cierre no le echa en cara cuantos datos son.
  return "Tu web está lista. Revísala cuando quieras y dime qué cambias.";
}

/**
 * Construye la busqueda de fotos del agente contra la ruta interna del sitio.
 *
 * La red vive aqui, no en `@webdesign/agent-design`: ese paquete solo pide y
 * recibe `{assetId, alt}`. El token del run viaja en la cabecera Authorization
 * y nunca se registra. Cualquier respuesta que no sea 2xx devuelve `[]`: sin
 * fotos el sitio sale igual, con las secciones de imagen omitidas.
 */
function makeFetchPhotos(
  fetchImpl: typeof globalThis.fetch,
  apiBaseUrl: string,
  token: string,
  siteId: string,
  tally: { hero: boolean; gallery: number },
  sector: Sector,
): NonNullable<FastDesignDeps["fetchPhotos"]> {
  // El sector viaja en la petición que arma `loadPhotos`; el que se calculó del
  // brief queda como respaldo para un agente que todavía no lo mande.
  return async ({ query, orientation, count, sector: fromRequest }) => {
    // La URL no lleva el token (va en la cabecera): se puede registrar tal cual.
    const url = `${apiBaseUrl}/api/internal/sites/${siteId}/photos`;
    const ctx = { siteId, url, orientation, count };
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ query, orientation, count, sector: fromRequest ?? sector }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        console.warn("design_photos_http_error", { ...ctx, status: res.status, body: await bodySnippet(res) });
        return [];
      }
      const raw = (await res.json()) as { photos?: unknown };
      if (!Array.isArray(raw.photos)) {
        console.warn("design_photos_bad_payload", { ...ctx, status: res.status });
        return [];
      }
      const photos: DesignPhoto[] = [];
      for (const item of raw.photos) {
        const p = item as { assetId?: unknown; alt?: unknown };
        if (typeof p.assetId !== "string") continue;
        photos.push({ assetId: p.assetId, alt: typeof p.alt === "string" ? p.alt : "" });
      }
      if (orientation === "landscape") tally.hero = photos.length > 0;
      else tally.gallery += photos.length;
      return photos;
    } catch (e) {
      // Corte de 20 s, DNS o JSON roto: el diseno sigue sin fotos, pero queda dicho.
      const err = e instanceof Error ? e : new Error(String(e));
      const cause = (err as { cause?: { code?: unknown; message?: unknown } }).cause;
      console.warn("design_photos_request_failed", {
        ...ctx,
        name: err.name,
        message: message(err),
        ...(cause && typeof cause === "object" ? { cause: String(cause.code ?? cause.message ?? "") } : {}),
      });
      return [];
    }
  };
}

/** Primeros 300 caracteres del cuerpo de un no-2xx. Nunca lanza. */
async function bodySnippet(res: Response): Promise<string> {
  try {
    const text = typeof res.text === "function" ? await res.text() : JSON.stringify(await res.json());
    return text.length > 300 ? `${text.slice(0, 300)}...` : text;
  } catch {
    return "<sin cuerpo>";
  }
}

function message(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.length > 300 ? `${raw.slice(0, 300)}...` : raw;
}

async function finish(
  deps: DesignDeps,
  job: DesignJob,
  status: DesignRunStatus,
  stopReason: string,
  rev?: number,
): Promise<DesignJobResult> {
  await deps.finishRun(job.runId, job.userId, status, stopReason);
  return rev === undefined ? { status, stopReason } : { status, stopReason, rev };
}

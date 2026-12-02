import { createHash } from "node:crypto";
import type { Tx } from "@webdesign/db";

// Puerta de la ruta de diseno con IA (T-038, hallazgo medio de Security).
//
// `POST /api/sites/:id/design-runs` creaba una ejecucion por peticion, sin
// limite y sin mirar si ya habia una en marcha. Con T-035 dentro (hasta 5
// busquedas de fotos por ejecucion) un cliente con sesion podia inundar la ruta
// y multiplicar el gasto. Aqui van las tres guardas, todas sobre el estado real
// de `agent_runs`: reiniciar el proceso no las borra.
//
//   1. Una ejecucion activa por sitio (spec 4.4). Activa es `status = 'running'`
//      sin `ended_at`, que es como la marca el INSERT de la ruta y como la cierra
//      `finishRun` (apps/workers/src/pg-store.ts) al terminar, fallar o agotar el
//      presupuesto. Se exige ademas que haya empezado hace menos de 20 minutos:
//      el token del run caduca a los 15 (`agent_tokens.expires_at`), asi que
//      ninguna ejecucion viva pasa de ahi; una fila `running` mas vieja es un
//      huerfano de un worker muerto y no debe bloquear el sitio para siempre.
//   2. Dedupe exacto: la misma peticion repetida sobre el mismo sitio no crea
//      otra ejecucion. Se identifica por el hash del brief ya validado (el que
//      de verdad viaja al agente), no por una ventana a ciegas: dos redisenos
//      distintos seguidos deben poder lanzarse. El hash va en `trace_id`, que
//      `agent_runs` ya tiene desde 0014 y nadie escribe; guardar el hash, y no
//      el texto, es lo que la spec 7.3 admite. Solo se reutiliza una ejecucion
//      `running` o `ok`: tras un fallo el dueno puede reintentar lo mismo.
//   3. Cuota por usuario: 10 ejecuciones por hora. Un modo rapido es una ronda
//      con hasta 5 busquedas, asi que esto acota el peor caso en 50 busquedas
//      por hora y usuario, y sigue dando sitio a una sesion de edicion real
//      (varios redisenos y arreglos seguidos). El consumo se cuenta con el
//      indice `agent_runs_user_idx` (0014:88), que ya existe.

/** Ejecuciones por usuario y ventana. */
export const DESIGN_RUN_QUOTA = { limit: 10, windowMinutes: 60 } as const;

/** Segundos en los que una peticion identica reutiliza la ejecucion anterior. */
export const DESIGN_RUN_DEDUPE_SECONDS = 60;

/** Minutos tras los que una fila `running` se considera huerfana. */
export const DESIGN_RUN_STALE_MINUTES = 20;

// Espacios de nombres de los locks (primer argumento de pg_advisory_xact_lock).
// Son distintos de 4711, que usa `publish` para su lock por usuario (T-037).
const DESIGN_RUN_USER_LOCK_NS = 4721;
const DESIGN_RUN_SITE_LOCK_NS = 4722;

export type DesignRunGuard =
  | { ok: true }
  /** Ya hay un diseno en marcha para este sitio: 409. */
  | { ok: false; reason: "active"; runId: string }
  /** Repeticion de una peticion recien atendida: se devuelve la misma. */
  | { ok: false; reason: "duplicate"; runId: string }
  /** Cuota agotada: 429 con lo que falta para poder reintentar. */
  | { ok: false; reason: "quota"; limit: number; windowMinutes: number; retryAfterSeconds: number };

/**
 * Clave de la peticion: hash del brief ya validado y de la marca de cambio.
 * Se ordenan las claves para que el orden del JSON no cuente, y se hashea en
 * hex (64 caracteres) en lugar de guardar el texto del dueno.
 */
export function designRequestKey(brief: Record<string, unknown>, changeRequest: boolean): string {
  const sorted = Object.keys(brief).sort()
    .map((k) => [k, brief[k]] as const)
    .filter(([, v]) => v !== undefined);
  return createHash("sha256")
    .update(JSON.stringify({ brief: sorted, changeRequest }))
    .digest("hex");
}

/**
 * Toma los locks de la puerta, siempre en el mismo orden: primero el del
 * usuario, despues el del sitio.
 *
 * Hacen falta los dos. El del sitio serializa la ejecucion activa y el dedupe,
 * que miran (sitio, usuario). El del usuario es lo que hace que dos peticiones
 * SUYAS a sitios distintos no evalúen la cuota a la vez: con solo el lock del
 * sitio, dos peticiones a sitios distintos no comparten clave, las dos ven 9
 * ejecuciones y las dos crean la suya, dejando 11 sobre un limite de 10.
 *
 * Orden fijo y por niveles: el del usuario siempre antes que el del sitio, y
 * ninguno se toma despues de haber soltado el otro. Dos transacciones nunca
 * esperan en sentido contrario (nadie pide un lock de usuario mientras tiene
 * uno de sitio), que es la unica forma de que se crucen dos claves y haya
 * interbloqueo. Los espacios de nombres son distintos, asi que una clave de
 * usuario no puede coincidir con una de sitio por el hash.
 */
export async function lockDesignRun(
  tx: Tx,
  { userId, siteId }: { userId: string; siteId: string },
): Promise<void> {
  await tx.query(
    `SELECT pg_advisory_xact_lock(${DESIGN_RUN_USER_LOCK_NS}, hashtext($1))`,
    [`design-run:user:${userId}`],
  );
  await tx.query(
    `SELECT pg_advisory_xact_lock(${DESIGN_RUN_SITE_LOCK_NS}, hashtext($1))`,
    [`design-run:site:${siteId}`],
  );
}

export async function checkDesignRun(
  tx: Tx,
  { userId, siteId, requestKey }: { userId: string; siteId: string; requestKey: string },
): Promise<DesignRunGuard> {
  const active = (await tx.query<{ id: string }>(
    `SELECT id FROM agent_runs
     WHERE site_id = $1 AND user_id = $2 AND status = 'running' AND ended_at IS NULL
       AND started_at > now() - make_interval(mins => $3)
     ORDER BY started_at DESC
     LIMIT 1`,
    [siteId, userId, DESIGN_RUN_STALE_MINUTES],
  )).rows[0];
  if (active) return { ok: false, reason: "active", runId: active.id };

  // `user_id` va en el WHERE aunque RLS ya lo limite: la politica no basta si
  // alguien reusa un id de otro dueno.
  const recent = (await tx.query<{ id: string }>(
    `SELECT id FROM agent_runs
     WHERE site_id = $1 AND user_id = $2 AND trace_id = $3
       AND status IN ('running', 'ok')
       AND started_at > now() - make_interval(secs => $4)
     ORDER BY started_at DESC
     LIMIT 1`,
    [siteId, userId, requestKey, DESIGN_RUN_DEDUPE_SECONDS],
  )).rows[0];
  if (recent) return { ok: false, reason: "duplicate", runId: recent.id };

  // Cuenta toda ejecucion del usuario en la ventana, sea cual sea su estado:
  // lo que se acota es el gasto de lanzarlas, no solo las que salen bien.
  const usage = (await tx.query<{ n: number | string; oldest: Date | string | null }>(
    `SELECT count(*)::int AS n, min(started_at) AS oldest FROM agent_runs
     WHERE user_id = $1 AND started_at > now() - make_interval(mins => $2)`,
    [userId, DESIGN_RUN_QUOTA.windowMinutes],
  )).rows[0];
  const used = Number(usage?.n ?? 0);
  if (used >= DESIGN_RUN_QUOTA.limit) {
    return {
      ok: false,
      reason: "quota",
      limit: DESIGN_RUN_QUOTA.limit,
      windowMinutes: DESIGN_RUN_QUOTA.windowMinutes,
      // La espera es hasta que el run mas viejo de la ventana sale de ella.
      retryAfterSeconds: retryAfterSeconds(usage?.oldest),
    };
  }

  return { ok: true };
}

/** Segundos hasta que la ventana vuelve a dejar hueco. */
function retryAfterSeconds(oldest: Date | string | null | undefined): number {
  const windowMs = DESIGN_RUN_QUOTA.windowMinutes * 60 * 1000;
  if (!oldest) return Math.round(windowMs / 1000);
  const started = new Date(oldest).getTime();
  if (!Number.isFinite(started)) return Math.round(windowMs / 1000);
  const left = started + windowMs - Date.now();
  return Math.max(1, Math.ceil(left / 1000));
}

// La parte pura de la attribution del sitio: nada de React, para poder
// probarla sin montar el componente (igual que `design-chat-flow.ts`).
//
// POR QUE EXISTE. El dueño ve su sitio, pero no de donde salio. @webdesign/publish
// ya lo usa para no atribuir al catalogo un sitio que nacio de un preset viejo,
// y la regla es la misma aqui: manda `doc.design.templateId`. Lo que NO se puede
// hacer es buscar por `design.presetId`: un preset no es una plantilla.

/** Una plantilla tal y como la devuelve `GET /api/templates` (los campos que se pintan). */
export interface TemplateEntry {
  id: string;
  name: string;
  summary: string;
}

/** Lo que se pinta bajo el chat, ya resuelto. */
export type OrigenResuelto =
  | { kind: "template"; name: string; summary: string }
  | { kind: "preset" }
  | { kind: "unknown" };

/** Los dos textos fijos, fuera del componente para que la prueba los lea. */
export const TEXTO_PRESET = "Empezaste desde un estilo del catálogo";
export const TEXTO_DESCONOCIDO = "Tu sitio ya tiene un diseño";

/**
 * Lee el catalogo de `GET /api/templates`. Cualquier fallo (red, 401, JSON
 * raro) devuelve `[]`: el panel no se rompe porque falle la attribution.
 */
export async function cargarTemplates(
  fetchImpl: typeof fetch = fetch,
): Promise<TemplateEntry[]> {
  try {
    const r = await fetchImpl("/api/templates", { credentials: "same-origin" });
    if (!r.ok) return [];
    const body = (await r.json()) as { templates?: unknown };
    if (!Array.isArray(body.templates)) return [];
    return body.templates.flatMap((t: unknown): TemplateEntry[] => {
      if (!t || typeof t !== "object") return [];
      const row = t as Record<string, unknown>;
      if (typeof row.id !== "string" || typeof row.name !== "string") return [];
      return [{ id: row.id, name: row.name, summary: typeof row.summary === "string" ? row.summary : "" }];
    });
  } catch {
    return [];
  }
}

/**
 * Las tres respuestas del panel:
 *
 *  - hay `templateId` y esta en el catalogo → «Base · Tono» con su resumen;
 *  - hay `templateId` pero el catalogo no lo trae (plantilla retirada, o la
 *    peticion fallo) → el texto neutro, sin romper el panel;
 *  - no hay `templateId` → el sitio nacio de un preset viejo.
 */
export function resolverOrigen(
  templateId: string | undefined,
  templates: TemplateEntry[],
): OrigenResuelto {
  const id = (templateId ?? "").trim();
  if (!id) return { kind: "preset" };
  const found = templates.find((t) => t.id === id);
  if (!found) return { kind: "unknown" };
  return { kind: "template", name: found.name, summary: found.summary };
}

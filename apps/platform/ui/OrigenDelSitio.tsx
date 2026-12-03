import { useEffect, useState } from "react";
import { cargarTemplates, resolverOrigen, TEXTO_DESCONOCIDO, TEXTO_PRESET } from "./origen-del-sitio";
import type { OrigenResuelto, TemplateEntry } from "./origen-del-sitio";

// La attribution del sitio: de donde salio el diseño que el dueño tiene delante.
//
// Una linea sobria bajo el chat, sin tarjeta ni iconos. Con `templateId`
// resuelve la plantilla contra `GET /api/templates` y muestra «Base · Tono»
// (el `name` del catalogo) con su `summary`. Sin `templateId`, el sitio es de
// un preset viejo. Si la carga falla NO se rompe el panel ni se ensena el
// error: queda el texto neutro. Que falle la attribution no puede impedir
// editar el sitio.

// El catalogo no cambia entre sitios en una misma pestana: se pide una vez.
let catalogo: Promise<TemplateEntry[]> | null = null;

function loadTemplates(): Promise<TemplateEntry[]> {
  catalogo ??= cargarTemplates();
  return catalogo;
}

export function OrigenDelSitio({ templateId }: { templateId?: string }) {
  const [templates, setTemplates] = useState<TemplateEntry[] | null>(null);

  useEffect(() => {
    if (!templateId) return;
    let cancelled = false;
    // Un fallo tampoco ensena el error: `cargarTemplates` devuelve `[]` y la
    // falta de coincidencia cae en el texto neutro.
    loadTemplates().then((list) => {
      if (!cancelled) setTemplates(list);
    });
    return () => {
      cancelled = true;
    };
  }, [templateId]);

  const origen: OrigenResuelto = !templateId
    ? { kind: "preset" }
    : templates
      ? resolverOrigen(templateId, templates)
      : { kind: "unknown" };

  if (origen.kind === "template") {
    return (
      <p className="muted small origen-sitio" role="status">
        <strong>{origen.name}</strong>
        {origen.summary ? ` · ${origen.summary}` : ""}
      </p>
    );
  }
  return (
    <p className="muted small origen-sitio" role="status">
      {origen.kind === "preset" ? TEXTO_PRESET : TEXTO_DESCONOCIDO}
    </p>
  );
}

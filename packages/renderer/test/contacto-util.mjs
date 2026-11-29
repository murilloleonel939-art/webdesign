import { renderPage, themeCss } from "../dist/index.js";
import { reglasDe, estilosDe } from "./cascada.mjs";
import { temas } from "./catalogo.mjs";

// Utilidades compartidas por las pruebas del contacto (T-035, 2.ª vuelta).
//
// POR QUÉ UN FICHERO APARTE: los seis casos de la tabla, la comprobación sin
// `:has` y la del documento ya publicado necesitan las MISMAS medidas —la clase
// que sale en el HTML y las columnas que resuelve la cascada—. Si cada prueba
// las midiera a su manera, dos pruebas podrían discrepar sobre el mismo HTML y
// ninguna sería la buena.

export const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

/**
 * El CSS de un tema del catálogo, sin pasar por `themeCss` en cada llamada.
 *
 * Se usa el tema `calido` de verdad —el de la portada que se midió— y no uno
 * inventado: un tema de mentira aprueba reglas que el real incumple.
 */
export function cssDeTema(id = "calido") {
  const tema = temas().get(id);
  if (tema === undefined) throw new Error(`tema desconocido: ${id}`);
  return themeCss(tema);
}

/** El CSS del tema de referencia, para las pruebas que no necesitan variarlo. */
export function temaDePrueba() {
  return cssDeTema("calido");
}

/** Un documento de una sola página con una sección de contacto. */
export function documento(props, variant, extra = []) {
  return {
    schemaVersion: 1,
    meta: { name: "Prueba", lang: "es" },
    design: { brief: "", idea: "Prueba", presetId: "editorial", dials: { variance: 4, motion: 2, density: 4 } },
    theme: TEMA,
    assets: [],
    pages: [
      {
        id: "p1",
        slug: "/",
        seo: { title: "Prueba", description: "Prueba del contacto.", noindex: false },
        sections: [
          { id: "s_contact", type: "contact", ...(variant === undefined ? {} : { variant }), props },
          ...extra,
        ],
      },
    ],
  };
}

/** El HTML de una página con una sola sección de contacto. */
export function htmlDeContacto(props, variant) {
  return renderPage(documento(props, variant), "p1");
}

/** La clase de la primera `<section>` del HTML. */
export function claseDelHtml(html) {
  const clases = [...html.matchAll(/<section class="([^"]*)"/g)].map((m) => m[1]);
  const contacto = clases.find((c) => c.split(/\s+/).includes("contact"));
  if (contacto === undefined) throw new Error("el HTML no tiene sección de contacto");
  return contacto;
}

/**
 * Columnas que pinta el layout de la primera sección, resueltas con la cascada.
 *
 * `1` = una columna (incluida la sección que no es rejilla: `display:block` con
 * `grid-template-columns:1fr` declarado, que es como la hoja dice «una» ahora).
 * `2` = dos columnas. Cualquier otra cosa se devuelve como número: si el tema
 * cambia a tres columnas, la prueba tiene que decirlo, no encajarlo.
 *
 * `css` permite pasar una hoja recortada: la prueba del punto 3 le quita las
 * reglas con `:has`, que es exactamente lo que hace un navegador que no lo
 * soporta (la regla no aplica, el resto de la hoja sigue).
 */
export function columnasDelHtml(html, variant, css) {
  const clases = claseDelHtml(html).split(/\s+/);
  const reglas = reglasDe(css ?? temaDePrueba());
  const estilos = estilosDe(reglas, { tag: "section", clases, atributos: ["data-section-id"] });
  const display = estilos.get("display");
  const columnas = estilos.get("grid-template-columns") ?? "1fr";
  // Sin rejilla no hay columnas que contar: es una, por definición.
  if (display !== "grid" && !clases.includes("contact--split")) return 1;
  if (/^1fr$/.test(columnas.trim())) return 1;
  // `minmax(0,1fr) minmax(0,1.4fr)` = dos pistas.
  const pistas = columnas.trim().split(/\s+(?![^(]*\))/).length;
  return pistas;
}

/** El nombre de la variante tal como la prueba lo imprime. */
export function etiqueta(variant) {
  return variant === undefined ? "sin variante" : variant;
}

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { validateSiteDocument, type MediosDireccion, type Page, type Section, type SiteDocument } from "@webdesign/site-schema";
import { renderSection } from "@webdesign/ui-components";
import { themeCss } from "./theme-css.js";
import { needsSiteScript } from "./site-js.js";

// Renderiza HTML estatico a partir de los mismos componentes que usa el editor
// (spec 6.3): una sola implementacion de cada seccion, sin hidratacion.

export { themeCss, fontsForTheme, FONTS_DIR } from "./theme-css.js";
// La clase visual de una sección, desde donde la pinta el componente. El agente
// de diseño la usa para no repetir dos variantes seguidas: si aquí y allí se
// decidiera por separado, el plan creería haber arreglado la racha y la página
// saldría repetida igual.
export { claseDeSeccion, type SeccionConClase } from "@webdesign/ui-components";
export { SITE_JS, needsSiteScript } from "./site-js.js";

// React 19 emite algunos atributos en camelCase (`maxLength`, `autoComplete`,
// `readOnly`...) y los booleanos como `required=""`. El navegador los acepta,
// pero html-validate los marca en CI. Se normaliza la salida una sola vez, en
// lugar de repetir el apaño en cada componente.
//
// Se recorre etiqueta por etiqueta y se saltan los valores entre comillas: un
// `alt="miVar=1"` no debe tocarse. React siempre entrecomilla con `"` y escapa
// `<`, `>` y `"` dentro de los valores, asi que este recorrido es exacto.
const TAG = /<[a-zA-Z][^>]*>/g;
const ATTR = /"[^"]*"|(\s)([a-zA-Z][a-zA-Z0-9-]*)(="")?/g;
// Booleanos de HTML que React serializa como `=""`.
const BOOLEAN = new Set(["required", "disabled", "checked", "readonly", "multiple", "selected", "autofocus", "novalidate", "hidden", "open", "async", "defer", "nomodule", "playsinline", "muted", "loop", "controls", "autoplay", "reversed", "itemscope", "formnovalidate", "allowfullscreen", "inert"]);

export function htmlAttributeCase(html: string): string {
  return html.replace(TAG, (tag) =>
    tag.replace(ATTR, (m: string, space: string | undefined, name: string | undefined, empty: string | undefined) => {
      if (space === undefined || name === undefined) return m; // valor entrecomillado
      const lower = name.toLowerCase();
      if (empty !== undefined) return BOOLEAN.has(lower) ? `${space}${lower}` : `${space}${lower}=""`;
      return `${space}${lower}`;
    }),
  );
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type AssetResolver = (assetId: string) => { src: string; alt: string } | undefined;

/**
 * LA SECCIÓN COMO LA QUIERE LA DIRECCIÓN DE ARTE (T-043a fase 4).
 *
 * POR QUÉ SE TRADUCE LA SECCIÓN Y NO SE ESCRIBE LA CLASE: la clase la sigue
 * decidiendo `claseDeSeccion` y la proporción `claseDeProporcion`, ambos en
 * `ui-components`, y el componente de galería es quien lee `proporciones` por
 * índice. Si el renderer escribiera clases por su cuenta habría dos listas
 * cerradas y dos formas de decir «mosaico». Aquí solo se ajusta la ENTRADA —la
 * variante y los props que el documento ya tiene— y las dos funciones de siempre
 * hacen el resto.
 *
 * QUÉ MANDA LA DIRECCIÓN Y QUÉ NO:
 *   - `imagen`: manda sobre la variante del documento y sobre su ausencia.
 *     `ninguna` es una decisión: quita la variante. Un bloque de medios vacío no
 *     toca nada.
 *   - `video: false`: la foto suelta pierde el vídeo y se queda como foto, que es
 *     el respaldo que ya existe. `true` no añade vídeo: la dirección no puede
 *     inventar assets.
 *   - `galeria`: manda sobre `modo` y sobre la variante del bloque.
 *   - `proporcion`: rellena SOLO los huecos de `proporciones`. Una proporción
 *     explícita es una decisión foto a foto y no se pisa.
 */
export function seccionConMedios(section: Section, medios: MediosDireccion | undefined): Section {
  if (medios === undefined) return section;
  const props = section.props;

  if (section.type === "image") {
    let next = section;
    // El veto de vídeo se lleva póster incluido: sin vídeo no hay nada que
    // sostener, y `poster` solo existe para él.
    if (medios.video === false && props["video"] !== undefined) {
      const { video: _video, poster: _poster, ...resto } = props;
      next = { ...next, props: resto };
    }
    if (medios.imagen === "ninguna") {
      const { variant: _variante, ...sinVariante } = next;
      next = sinVariante;
    } else if (medios.imagen !== undefined) {
      next = { ...next, variant: medios.imagen };
    }
    return next;
  }

  if (section.type === "gallery") {
    const ids = Array.isArray(props["assetIds"]) ? (props["assetIds"] as unknown[]) : [];
    const siguiente: Record<string, unknown> = { ...props };
    if (medios.galeria !== undefined) siguiente["modo"] = medios.galeria;
    if (medios.proporcion !== undefined && ids.length > 0) {
      const actuales = Array.isArray(props["proporciones"]) ? [...(props["proporciones"] as unknown[])] : [];
      for (let i = 0; i < ids.length; i += 1) {
        if (actuales[i] === undefined) actuales[i] = medios.proporcion;
      }
      siguiente["proporciones"] = actuales;
    }
    return { ...section, props: siguiente };
  }

  return section;
}

// La CSP no se escapa: es texto fijo del sistema, y escapar sus comillas la rompe.
//
// `script-src 'none'` es el valor por defecto y el que se queda en toda pagina
// que no lleve `site.js`. La unica pagina que lo cambia es la que tiene galeria
// o cifras, y para esa hay `cspFor(true)`: pasa a `script-src 'self'`, que solo
// admite ficheros del propio dominio y sigue prohibiendo inline, `eval` y
// terceros. `default-src`, `object-src` (via default-src), `base-uri` y
// `frame-ancestors` no se tocan, ni el `style-src`.
export const CSP =
  "default-src 'self'; img-src 'self' https:; style-src 'self' 'unsafe-inline'; script-src 'none'; frame-src https://www.youtube-nocookie.com";

/**
 * CSP de la pagina, segun lleve o no `site.js`.
 *
 * El HTML promete lo minimo que necesita: una pagina sin JavaScript NO anuncia
 * `script-src 'self'` «por si acaso», porque eso seria abrir la puerta sin
 * necesidad. El unico cambio es esa directiva; el resto es identico.
 */
export function cspFor(withScript: boolean): string {
  return withScript ? CSP.replace("script-src 'none'", "script-src 'self'") : CSP;
}

/**
 * Convierte un slug en etiqueta de navegación (T-003.1).
 *
 * Reglas: quita barras, toma el último segmento, cambia guiones por espacios,
 * pone en mayúscula la primera letra. Si el resultado queda vacío → "Inicio".
 */
function slugToLabel(slug: string): string {
  const segments = slug.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) return "Inicio";
  const last = segments[segments.length - 1] ?? "";
  if (last === "") return "Inicio";
  const text = last.replaceAll("-", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Banda de marquesina con el nombre del negocio.
 *
 * El grupo se repite dos veces dentro del carril: la animación recorre -50 %,
 * así que cuando el primer grupo sale por la izquierda el segundo ocupa su
 * sitio exacto y el bucle no se nota. El segundo va con aria-hidden: es una
 * copia para el ojo, no contenido nuevo.
 */
function bandaDeMarquesina(nombre: string): string {
  const texto = escapeHtml(nombre);
  const grupo = `<span class="marquee__group">${texto} · ${texto} · ${texto}</span>`;
  return (
    `<div class="marquee">` +
    `<div class="marquee__track">${grupo}<span class="marquee__group" aria-hidden="true">${texto} · ${texto} · ${texto}</span></div>` +
    `</div>`
  );
}

export function renderPage(input: unknown, pageId: string, resolveAsset: AssetResolver = () => undefined): string {
  const r = validateSiteDocument(input);
  if (!r.ok) throw new Error(`invalid site document: ${r.errors.join("; ")}`);
  const doc: SiteDocument = r.doc;
  const page: Page | undefined = doc.pages.find((p) => p.id === pageId);
  if (!page) throw new Error(`page not found: ${pageId}`);

  // La dirección de arte ajusta la composición de las imágenes (T-043a fase 4).
  // Se hace ANTES de pintar y también antes de decidir si hace falta `site.js`:
  // un vídeo vetado no debe cargar un script que ya no tiene nada que hacer.
  const medios = doc.theme.direccion?.medios;
  const pintada: Page =
    medios === undefined ? page : { ...page, sections: page.sections.map((section) => seccionConMedios(section, medios)) };

  const body = pintada.sections
    .map((section) => htmlAttributeCase(renderToStaticMarkup(renderSection(section, { resolveAsset }) as ReactElement)))
    .join("\n");

  // Barra de navegación entre páginas (T-003.1): solo cuando hay más de una.
  // El orden es el del array doc.pages. El slug se escapa aunque el esquema
  // solo admite minúsculas y barras: se escapa igual por consistencia.
  const nav =
    doc.pages.length > 1
      ? `<nav class="site-nav" aria-label="Secciones del sitio">\n` +
        doc.pages
          .map((p) => {
            const href = escapeHtml(p.slug);
            const label = escapeHtml(slugToLabel(p.slug));
            const current = p.id === pageId ? ` aria-current="page"` : "";
            return `  <a href="${href}"${current}>${label}</a>`;
          })
          .join("\n") +
        `\n</nav>`
      : "";

  const title = escapeHtml(page.seo.title || doc.meta.name);
  const year = new Date().getFullYear();
  const siteName = escapeHtml(doc.meta.name);
  // Pie oscuro y con columnas (B7): fuera de las secciones del documento, asi
  // que no depende de que el dueno anada una seccion "contact" para existir.
  // El enlace vuelve a `#contacto`, que es el ancla que usa esa seccion si
  // esta presente; si no lo esta, el navegador simplemente no desplaza nada.
  const footer =
    `<footer class="site-footer">` +
    `<div><p class="site-footer__brand">${siteName}</p><p>© ${year} ${siteName}. Todos los derechos reservados.</p></div>` +
    `<nav aria-label="Contacto"><a href="#contacto">Contacto</a></nav>` +
    `</footer>`;
  // Marquesina (T-035): solo con el dial alto. La banda es decorativa —el nombre
  // ya está en el titular y en el pie—, así que la copia va con aria-hidden para
  // que el lector de pantalla no lea la lista dos veces. Sin JavaScript: el
  // desplazamiento es una animación CSS sobre el carril, que lleva el contenido
  // duplicado para que el bucle de -50 % no tenga costura.
  const marquesina =
    doc.design.dials.motion >= 6 && doc.meta.name.trim() !== ""
      ? `\n${bandaDeMarquesina(doc.meta.name)}`
      : "";
  const bodyContent = (nav ? `${nav}\n${body}` : body) + marquesina;
  // `site.js` solo se carga donde hace algo (visor de la galeria o contadores de
  // las cifras) y siempre desde el propio sitio, con `defer`: no bloquea el
  // pintado y no lleva ni un byte escrito en el HTML.
  const conScript = needsSiteScript(pintada);
  return (
    `<!DOCTYPE html><html lang="${escapeHtml(doc.meta.lang)}"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${title}</title>` +
    (page.seo.description ? `<meta name="description" content="${escapeHtml(page.seo.description)}">` : "") +
    (page.seo.noindex ? '<meta name="robots" content="noindex">' : "") +
    `<meta http-equiv="Content-Security-Policy" content="${cspFor(conScript)}">` +
    // El CSS se genera del tema del documento: sin esto el sitio sale sin
    // estilos, porque no hay hoja compartida que servir.
    `<style>${themeCss(doc.theme, doc.design.dials.motion)}</style>` +
    `</head><body>\n${bodyContent}\n${footer}\n` +
    (conScript ? `<script defer src="/site.js"></script>\n` : "") +
    `</body></html>`
  );
}

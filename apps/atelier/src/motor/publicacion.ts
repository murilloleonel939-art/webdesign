// Documento publicado: un HTML autocontenido (CSS dentro, sin JavaScript externo).
// Función pura y testeable; el cuerpo viene del lienzo ya renderizado.

import { CARACTERES_NO_PUBLICABLES } from "./publicable.ts";
import type { Idioma } from "./tipos.ts";

/**
 * La clase de caracteres no publicables dentro del script de la publicada, sacada de
 * `publicable.ts` para no copiar rangos: `JSON.stringify` la devuelve escapada dos
 * veces (`"\\u0000…"`), que es lo que el navegador necesita para leerla como la clase
 * `[\u0000…]` de una expresión y no como bytes de control dentro de una cadena.
 */
const CLASE_NO_PUBLICABLE = JSON.stringify(CARACTERES_NO_PUBLICABLES);

export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type DocumentoPublicado = {
  titulo: string;
  descripcion: string;
  css: string;
  cuerpo: string;
  /** Slug del sitio: con él la publicada busca en el navegador sus ediciones. */
  id?: string;
  /**
   * El sitio también está publicado en inglés. Entonces el documento declara los
   * dos idiomas con sus `hreflang`; sin inglés no se declara ninguno que no exista.
   */
  en?: boolean;
  /**
   * El idioma en el que está escrito este documento. El español es el que se
   * sirve en `/p/<id>` y el inglés el de `/p/<id>/en`: el `lang` del documento
   * tiene que decir cuál es, o el navegador lee inglés con voz de español.
   */
  idioma?: Idioma;
};

/**
 * La URL con la que se sirve un sitio publicado en cada idioma. Es la fase 3 la
 * que sirve la ruta del inglés; aquí solo se nombra, en un sitio y no a mano en
 * cada `hreflang`, para que las dos no se separen nunca.
 */
export function urlPublicada(id: string, idioma: Idioma): string {
  const slug = encodeURIComponent(id);
  return idioma === "es" ? `/p/${slug}` : `/p/${slug}/en`;
}

/** El id viaja dentro de un `<script>`: se escapa para que no pueda cerrarlo. */
function idSeguro(id: string): string {
  return JSON.stringify(id)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Script mínimo de la publicada: lee las ediciones del navegador (las mismas que
 * el lienzo guardó) y repinta textos, medios, secciones retiradas y retícula.
 * Sin red y sin dependencias: es la página la que se sirve, no la app.
 */
function scriptEdiciones(id: string): string {
  return `<script>
(function () {
  var CLAVE = ${idSeguro(`atelier:ediciones:${id}`)};
  var crudo = null;
  try { crudo = window.localStorage.getItem(CLAVE); } catch (e) { return; }
  if (!crudo) return;
  var ediciones = null;
  try { ediciones = JSON.parse(crudo); } catch (e) { return; }
  if (!ediciones || typeof ediciones !== "object") return;

  /* Comprueba que una URL sea segura antes de ponerla en src/poster/href. */
  function urlSegura(src) {
    if (typeof src !== "string" || src === "") return false;
    if (src.startsWith("/fotos/")) return /^\\/fotos\\/[a-z0-9][a-z0-9.-]*$/i.test(src);
    if (/^data:(image|video)\\//i.test(src)) return /^data:(image|video)\\/[a-z0-9+/-]+;base64,[a-z0-9+/=]+$/i.test(src);
    try { var u = new URL(src); return u.protocol === "https:" || u.protocol === "http:"; } catch (e) { return false; }
  }

  /* alt sin invisibles, ≤ 160 caracteres. La clase es la de publicable.ts. */
  var NO_ALT = new RegExp("[" + ${CLASE_NO_PUBLICABLE} + "]", "g");
  function altDe(medio) {
    if (!medio || typeof medio.alt !== "string") return "";
    return medio.alt.replace(NO_ALT, "").trim().slice(0, 160);
  }

  try {
    var parches = ediciones.parches || {};
    document.querySelectorAll("[data-ed]").forEach(function (nodo) {
      try {
        var campo = nodo.getAttribute("data-ed");
        if (!campo || !Object.prototype.hasOwnProperty.call(parches, campo)) return;
        if (typeof parches[campo] === "string") nodo.textContent = parches[campo];
      } catch (e) {}
    });
  } catch (e) {}

  try {
    var medios = ediciones.medios || {};
    document.querySelectorAll("[data-ed-medio]").forEach(function (nodo) {
      try {
        var uso = nodo.getAttribute("data-ed-medio");
        if (!uso || !Object.prototype.hasOwnProperty.call(medios, uso)) return;
        var medio = medios[uso];
        if (medio === null) { nodo.remove(); return; }
        if (!medio || typeof medio.src !== "string") return;
        if (!urlSegura(medio.src)) return;
        var alt = altDe(medio);
        var video = nodo.querySelector("video");
        var imagen = nodo.querySelector("img");
        if (medio.tipo === "video") {
          var reproductor = video || document.createElement("video");
          reproductor.autoplay = true;
          reproductor.muted = true;
          reproductor.loop = true;
          reproductor.playsInline = true;
          reproductor.setAttribute("src", medio.src);
          reproductor.setAttribute("aria-label", alt);
          if (medio.poster && urlSegura(medio.poster)) reproductor.setAttribute("poster", medio.poster);
          if (!video && imagen) imagen.replaceWith(reproductor);
          else if (!video) nodo.appendChild(reproductor);
        } else if (imagen) {
          imagen.setAttribute("src", medio.src);
          imagen.setAttribute("alt", alt);
        }
      } catch (e) {}
    });
  } catch (e) {}

  try {
    var retiradas = Array.isArray(ediciones.retiradas) ? ediciones.retiradas : [];
    retiradas.forEach(function (seccion) {
      try {
        if (typeof seccion !== "string" || !/^[a-z][a-z0-9-]*$/.test(seccion)) return;
        document.querySelectorAll("[data-seccion]").forEach(function (nodo) {
          try { if (nodo.getAttribute("data-seccion") === seccion) nodo.remove(); } catch (e) {}
        });
      } catch (e) {}
    });
  } catch (e) {}

  try {
    if (typeof ediciones.columnas === "number" && ediciones.columnas > 0) {
      document.querySelectorAll("[data-reticula]").forEach(function (nodo) {
        try { nodo.style.setProperty("--columnas", String(ediciones.columnas)); } catch (e) {}
      });
    }
  } catch (e) {}
})();
</script>`;
}

/**
 * Arma el HTML que se sirve en `/p/<id>`. El CSS se incrusta tal cual: la página
 * no pide nada a la red salvo las fotos, que son del propio servidor.
 */
export function documentoPublicado({
  titulo,
  descripcion,
  css,
  cuerpo,
  id,
  en = false,
  idioma = "es",
}: DocumentoPublicado): string {
  const cssSeguro = css.replace(/<\/style/gi, "<\\/style");
  const script = id === undefined ? "" : `\n${scriptEdiciones(id)}\n`;
  // Los alternos solo cuando hay dos idiomas de verdad y se sabe en qué URL vive
  // cada uno: un `hreflang` que no apunta a nada es peor que ninguno. La canónica
  // es la de la propia página —cada idioma la suya, y los dos `hreflang` los
  // emparejan—, o el inglés se declara copia del español y el buscador consolida
  // todo en la versión española.
  const alternos =
    id === undefined || !en
      ? ""
      : `<link rel="canonical" href="${escaparHtml(urlPublicada(id, idioma))}">
<link rel="alternate" hreflang="es" href="${escaparHtml(urlPublicada(id, "es"))}">
<link rel="alternate" hreflang="en" href="${escaparHtml(urlPublicada(id, "en"))}">
`;
  return `<!doctype html>
<html lang="${idioma}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaparHtml(titulo)}</title>
<meta name="description" content="${escaparHtml(descripcion)}">
${alternos}<style>
${cssSeguro}
</style>
</head>
<body>
${cuerpo}${script}
</body>
</html>
`;
}

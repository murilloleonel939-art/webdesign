// Documento publicado: un HTML autocontenido (CSS dentro, sin JavaScript externo).
// Función pura y testeable; el cuerpo viene del lienzo ya renderizado.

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
};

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
  try { crudo = window.localStorage.getItem(CLAVE); } catch (error) { return; }
  if (!crudo) return;
  var ediciones = null;
  try { ediciones = JSON.parse(crudo); } catch (error) { return; }
  if (!ediciones || typeof ediciones !== "object") return;

  var parches = ediciones.parches || {};
  document.querySelectorAll("[data-ed]").forEach(function (nodo) {
    var campo = nodo.getAttribute("data-ed");
    if (!campo || !Object.prototype.hasOwnProperty.call(parches, campo)) return;
    if (typeof parches[campo] === "string") nodo.textContent = parches[campo];
  });

  var medios = ediciones.medios || {};
  document.querySelectorAll("[data-ed-medio]").forEach(function (nodo) {
    var uso = nodo.getAttribute("data-ed-medio");
    if (!uso || !Object.prototype.hasOwnProperty.call(medios, uso)) return;
    var medio = medios[uso];
    if (medio === null) { nodo.remove(); return; }
    if (!medio || typeof medio.src !== "string") return;
    var video = nodo.querySelector("video");
    var imagen = nodo.querySelector("img");
    if (medio.tipo === "video") {
      var reproductor = video || document.createElement("video");
      reproductor.autoplay = true;
      reproductor.muted = true;
      reproductor.loop = true;
      reproductor.playsInline = true;
      reproductor.setAttribute("src", medio.src);
      if (medio.poster) reproductor.setAttribute("poster", medio.poster);
      if (!video && imagen) imagen.replaceWith(reproductor);
      else if (!video) nodo.appendChild(reproductor);
    } else if (imagen) {
      imagen.setAttribute("src", medio.src);
    }
  });

  var retiradas = Array.isArray(ediciones.retiradas) ? ediciones.retiradas : [];
  retiradas.forEach(function (seccion) {
    if (typeof seccion !== "string") return;
    document.querySelectorAll('[data-seccion="' + seccion + '"]').forEach(function (nodo) {
      nodo.remove();
    });
  });

  if (typeof ediciones.columnas === "number" && ediciones.columnas > 0) {
    document.querySelectorAll("[data-reticula]").forEach(function (nodo) {
      nodo.style.setProperty("--columnas", String(ediciones.columnas));
    });
  }
})();
</script>`;
}

/**
 * Arma el HTML que se sirve en `/p/<id>`. El CSS se incrusta tal cual: la página
 * no pide nada a la red salvo las fotos, que son del propio servidor.
 */
export function documentoPublicado({ titulo, descripcion, css, cuerpo, id }: DocumentoPublicado): string {
  const cssSeguro = css.replace(/<\/style/gi, "<\\/style");
  const script = id === undefined ? "" : `\n${scriptEdiciones(id)}\n`;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaparHtml(titulo)}</title>
<meta name="description" content="${escaparHtml(descripcion)}">
<style>
${cssSeguro}
</style>
</head>
<body>
${cuerpo}${script}
</body>
</html>
`;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPage, needsSiteScript, cspFor, CSP, SITE_JS } from "../dist/index.js";

// T-037: el sitio publicado lleva un unico JavaScript, servido desde su propio
// dominio, y la CSP solo se abre (`script-src 'self'`) en la pagina que lo usa.
// Todo lo de aqui es el contrato de seguridad de ese fichero.

const TEMA = {
  colors: { ground: "#F4EFE6", ink: "#1B1B1B", accent: "#B3422B" },
  typography: { family: "Inter", scale: "s" },
  spacing: { margin: 24, sectionGap: 96 },
  radius: "square",
};

const docCon = (sections) => ({
  schemaVersion: 1,
  meta: { name: "Café", lang: "es" },
  design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 0, density: 5 } },
  theme: TEMA,
  pages: [{ id: "p_home", slug: "/", seo: { title: "Inicio", description: "desc", noindex: false }, sections }],
  assets: [],
});

const resolver = (id) => ({ src: `/a/${id}.webp`, alt: id });

test("site.js pesa menos de 3 KB sin minificar", () => {
  const bytes = Buffer.byteLength(SITE_JS, "utf8");
  assert.ok(bytes < 3 * 1024, `site.js pesa ${bytes} bytes y el limite son 3072`);
  // Y esta comentado: se puede auditar de una sentada sin desminificarlo.
  assert.ok(SITE_JS.includes("// site.js"), "lleva cabecera con lo que hace");
});

test("site.js no lleva eval, ni llamadas a funcion dinamica, ni red", () => {
  assert.doesNotMatch(SITE_JS, /eval\s*\(/, "nada de eval");
  assert.doesNotMatch(SITE_JS, /new\s+Function/, "nada de Function()");
  assert.doesNotMatch(SITE_JS, /\bimport\s*\(|\brequire\s*\(/, "sin cargadores");
  assert.doesNotMatch(SITE_JS, /https?:\/\//, "sin terceros");
  assert.doesNotMatch(SITE_JS, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/, "sin red");
});

test("site.js cumple lo pedido: galeria y cifras, con movimiento reducido", () => {
  assert.match(SITE_JS, /prefers-reduced-motion: reduce/, "respeta la preferencia de movimiento");
  assert.match(SITE_JS, /matches/, "y la consulta de verdad, no un comentario");
  assert.match(SITE_JS, /role", "dialog"|role","dialog"/, "el visor es un dialogo");
  assert.match(SITE_JS, /aria-modal/, "y modal, como pide el encargo");
  assert.match(SITE_JS, /Escape/, "cierra con Escape");
  assert.match(SITE_JS, /ArrowLeft/, "navega con flechas");
  assert.match(SITE_JS, /focus\(\)/, "devuelve el foco al cerrar");
  assert.match(SITE_JS, /\.metrics__item dd/, "cuenta las cifras de la seccion metrics");
});

test("la CSP solo abre script-src en la pagina que lleva site.js", () => {
  // Sin galeria ni cifras: sigue cerrada, como hasta ahora.
  const sinJs = renderPage(docCon([{ id: "s1", type: "hero", props: { headline: "Hola", cta: { label: "Ir", href: "#x" } } }]), "p_home");
  assert.match(sinJs, /script-src 'none'/);
  assert.equal(sinJs.includes("<script"), false, "ni se anuncia script ni se carga");

  // Con galeria: se abre a 'self' y solo cambia esa directiva.
  const conGaleria = renderPage(
    docCon([{ id: "s1", type: "gallery", props: { assetIds: ["a1"] } }]),
    "p_home",
    resolver,
  );
  assert.match(conGaleria, /script-src 'self'/);
  assert.equal(/script-src 'none'/.test(conGaleria), false);
  // El resto de la CSP es exactamente el de siempre.
  assert.equal(cspFor(true), CSP.replace("script-src 'none'", "script-src 'self'"));
  for (const directiva of ["default-src 'self'", "img-src 'self' https:", "style-src 'self' 'unsafe-inline'", "frame-src https://www.youtube-nocookie.com"]) {
    assert.ok(cspFor(true).includes(directiva), `falta ${directiva}`);
  }
  assert.equal(cspFor(false), CSP);
});

test("la pagina con cifras tambien lleva el script; el valor final va en el HTML", () => {
  const doc = docCon([{ id: "s1", type: "metrics", props: { items: [{ value: "4,9 de 5", label: "en Google" }] } }]);
  const html = renderPage(doc, "p_home");
  assert.match(html, /script-src 'self'/);
  // Sin JS se lee el valor final: el contador no es la fuente del dato.
  assert.match(html, /<dd>4,9 de 5<\/dd>/);
  assert.equal(needsSiteScript({ sections: [{ type: "metrics" }] }), true);
  assert.equal(needsSiteScript({ sections: [{ type: "hero" }, { type: "text" }] }), false);
});

test("el script se carga al final, con defer y desde el propio sitio", () => {
  const html = renderPage(docCon([{ id: "s1", type: "gallery", props: { assetIds: ["a1"] } }]), "p_home", resolver);
  const etiqueta = html.match(/<script[^>]*><\/script>/)?.[0];
  assert.equal(etiqueta, '<script defer src="/site.js"></script>');
  // Va despues del pie: no frena el primer pintado.
  assert.ok(html.indexOf(etiqueta) > html.indexOf("</footer>"), "el script va al final del body");
  // Sin script inline: ni una linea de codigo escrita en el HTML.
  assert.equal((html.match(/<script/g) ?? []).length, 1);
  assert.equal(/<script(?![^>]*\bsrc=)/.test(html), false, "nada de codigo dentro del HTML");
});

test("el texto del dueno no acaba dentro del script", () => {
  const raro = "Ana's <script>alert(1)</script> €";
  const doc = docCon([
    { id: "s1", type: "gallery", props: { assetIds: ["a1"] } },
    { id: "s2", type: "team", props: { people: [{ name: raro, role: "Rol", bio: "Bio" }] } },
  ]);
  const html = renderPage(doc, "p_home", () => ({ src: "/a/1.webp", alt: raro }));
  const etiqueta = html.match(/<script[^>]*><\/script>/)?.[0] ?? "";
  assert.equal(etiqueta, '<script defer src="/site.js"></script>', "el script no lleva datos dentro");
  assert.equal(html.includes("<script>alert(1)"), false, "el texto se escapa en el HTML");
  // Y los datos viajan en el DOM (alt del asset), no en el fichero.
  assert.ok(html.includes("alert(1)"), "el texto sigue estando, pero escapado");
});

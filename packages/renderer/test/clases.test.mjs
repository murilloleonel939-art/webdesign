import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPage, claseDeSeccion } from "../dist/index.js";

// LA CLASE QUE DICE `claseDeSeccion` ES LA QUE SALE EN EL HTML.
//
// POR QUÉ EXISTE: el planificador decide con `claseDeSeccion` si dos secciones
// seguidas se pintan igual, y los componentes pintan el HTML. Si las dos reglas
// se separan, el plan cree haber roto la racha y la página sale repetida: es
// exactamente el fallo que dejó dos `features--steps` seguidas en la portada de
// la cafetería (el proceso hereda `steps` de su id, no de su variante).
//
// Se renderiza cada clase de sección y se compara la clase del HTML con la que
// declara la función, sin `hero--photo` (esa la decide la foto, no la variante).

const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

function documento(sections) {
  return {
    schemaVersion: 1,
    meta: { name: "Prueba", lang: "es" },
    design: { brief: "", idea: "Prueba", presetId: "editorial", dials: { variance: 4, motion: 2, density: 4 } },
    theme: TEMA,
    assets: [],
    pages: [{ id: "p1", slug: "/", seo: { title: "Prueba", description: "Prueba de clases.", noindex: false }, sections }],
  };
}

/** Clases de las secciones del HTML, en orden, sin `hero--photo`. */
function clasesDelHtml(html) {
  return [...html.matchAll(/<section class="([^"]*)"/g)].map((m) =>
    m[1].split(/\s+/).filter((c) => c !== "hero--photo").join(" "),
  );
}

const CASOS = [
  { type: "hero", props: { headline: "Titular", cta: { label: "Ir", href: "#contacto" } }, variantes: [undefined, "band", "image", "offset", "full", "graphic", "center"] },
  { type: "features", id: "s_features", props: { heading: "Qué hacemos", items: [{ title: "Uno", body: "a" }, { title: "Dos", body: "b" }, { title: "Tres", body: "c" }] }, variantes: [undefined, "steps", "cards", "default"] },
  { type: "features", id: "s_process", props: { heading: "Cómo funciona", items: [{ title: "Uno", body: "a" }, { title: "Dos", body: "b" }, { title: "Tres", body: "c" }] }, variantes: [undefined, "steps", "cards", "default"] },
  { type: "text", props: { heading: "Quiénes somos", body: "Texto." }, variantes: [undefined, "wide", "narrow"] },
  { type: "gallery", props: { assetIds: ["a"] }, variantes: [undefined, "grid", "mosaic", "wide", "masonry"] },
  // T-043a: la imagen suelta también responde por su variante.
  { type: "image", props: { assetId: "a" }, variantes: [undefined, "sangre", "mascara"] },
  { type: "pricing", props: { heading: "Precios", plans: [{ name: "Base", price: "20 €", features: ["a"] }] }, variantes: [undefined] },
  { type: "hours", props: { heading: "Horario", items: [{ label: "Lunes", value: "9-18" }] }, variantes: [undefined] },
  { type: "faq", props: { items: [{ q: "¿?", a: "Sí" }, { q: "¿Y?", a: "No" }] }, variantes: [undefined] },
  { type: "contact", props: { cta: { label: "Escribir", href: "#contacto" } }, variantes: [undefined, "split", "split-invertido"] },
  { type: "contact", props: { email: "ana@ejemplo.com" }, variantes: [undefined, "split", "split-invertido"] },
  { type: "cta", props: { headline: "Empezamos", cta: { label: "Escribir", href: "#contacto" } }, variantes: [undefined, "block"] },
];

for (const caso of CASOS) {
  for (const variant of caso.variantes) {
    const etiqueta = `${caso.type}${caso.id ? `(${caso.id})` : ""} ${variant ?? "sin variante"}`;
    test(`la clase declarada es la pintada: ${etiqueta}`, () => {
      const section = {
        id: caso.id ?? `s_${caso.type}`,
        type: caso.type === "features" && caso.id === "s_process" ? "features" : caso.type,
        ...(variant === undefined ? {} : { variant }),
        props: caso.props,
      };
      // El proceso es `features` en el documento y lleva su id propio: es la
      // misma sección que escribe `draft.ts`.
      const esperada = claseDeSeccion(section);
      const html = renderPage(documento([section]), "p1", (id) => ({ src: `/a/${id}.png`, alt: "Foto" }));
      assert.deepEqual(clasesDelHtml(html), [esperada], `${etiqueta}: el HTML no pinta la clase declarada`);
    });
  }
}

test("la carta de precios añade su modificador por el DATO, no por la variante", () => {
  const carta = { id: "s_pricing", type: "pricing", props: { heading: "Precios", items: [{ name: "Corte", price: "20 €" }] } };
  const html = renderPage(documento([carta]), "p1");
  assert.deepEqual(clasesDelHtml(html), ["pricing pricing--carta"]);
  // Y la clase que declara la función para el plan sigue siendo `pricing`: el
  // planificador no puede saber si habrá filas.
  assert.equal(claseDeSeccion(carta), "pricing");
});

test("un proceso con variante explícita deja de ser `steps` (lo que permite romper la racha)", () => {
  const proceso = { id: "s_process", type: "features", variant: "cards", props: { heading: "Cómo funciona", items: [{ title: "Uno", body: "a" }] } };
  const html = renderPage(documento([proceso]), "p1");
  assert.match(html, /class="features features--cards"/);
});

test("el proceso sin variante sigue siendo `steps` (comportamiento de siempre)", () => {
  const proceso = { id: "s_process", type: "features", props: { heading: "Cómo funciona", items: [{ title: "Uno", body: "a" }] } };
  assert.match(renderPage(documento([proceso]), "p1"), /class="features features--steps"/);
  // Y una sección de servicios sin variante sigue siendo el mosaico.
  const servicios = { id: "s_features", type: "features", props: { heading: "Servicios", items: [{ title: "Uno", body: "a" }] } };
  assert.match(renderPage(documento([servicios]), "p1"), /class="features" data-section-id/);
});

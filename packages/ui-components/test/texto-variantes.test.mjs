import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { sectionSchema, validateSiteDocument } from "@webdesign/site-schema";
import { claseDeSeccion, renderSection } from "../dist/index.js";

// T-043a FASE 5: LA VARIANTE DEL TEXTO, LISTA CERRADA.
//
// POR QUÉ EXISTE ESTA PRUEBA: `text` era la última sección que escribía el valor
// del documento LITERAL dentro del `class` (`text text--${variant}`), con la
// variante declarada en el esquema como texto libre (`z.string().max(40)`). Eso
// son los mismos dos defectos que ya se cerraron en la foto suelta (fase 1) y en
// la galería (fase 3): el documento nombra una clase, y una variante sin regla
// detrás deja un HTML que promete una composición que la hoja no pinta.
//
// La hoja solo tiene `.text--wide` y `.text--narrow` (`theme-css.ts`), y es
// exactamente lo que emiten el catálogo (`plantillas.ts`: cuatro plantillas con
// `wide` o `narrow`) y la política de anchos (`plan.ts`: `["wide","narrow"]`).
// Esos son los valores que se cierran: ni uno más.
//
// DÓNDE SE CIERRA (decisión del Arquitecto): en el componente, NO en el esquema.
// El campo `variant` sigue siendo texto libre porque es común a los catorce tipos
// y cerrarlo invalidaría documentos guardados sin poder mirar la base de datos: un
// `text` con una variante antigua dejaría de validar al guardarse o al publicarse.
// La seguridad no la necesita el esquema; el sumidero era la concatenación en el
// componente, y es ahí donde una variante desconocida cae al texto sin variante.
//
// Se fija aquí lo que la sección DEBE decir (dos variantes), que el esquema
// admite cualquier otra pero que NO llega a la clase ni al HTML, y que un
// documento anterior a esta fase pinta byte a byte lo mismo que antes.

const html = (section, opts) => renderToStaticMarkup(renderSection(section, opts));

const TEXTO = { heading: "Quiénes somos", body: "Texto." };

const seccion = (variant) => ({
  id: "s1",
  type: "text",
  ...(variant === undefined ? {} : { variant }),
  props: TEXTO,
});

/** Valores que el documento NO puede usar como variante de texto. */
const SUCIOS = [
  "ancho", // plausible y falso: no hay regla detrás
  "grid", // variante de galería, no de texto
  "wide extra", // dos tokens no son una clase
  " wide", // espacio delante: no es `wide`
  "WIDE", // otra caja
  "text--wide", // el documento no nombra clases
  'wide" onclick="alert(1)', // intento de atributo inyectado
  "__proto__",
];

// ---------------------------------------------------------------------------
// 1. El esquema: el campo sigue siendo texto libre
// ---------------------------------------------------------------------------

test("el esquema admite las dos variantes de texto que el diseño emite de verdad", () => {
  const valida = (variant) => sectionSchema.safeParse(seccion(variant)).success;
  assert.equal(valida("wide"), true);
  assert.equal(valida("narrow"), true);
  assert.equal(valida(undefined), true, "sin variante sigue valiendo: es el texto de siempre");
});

test("el esquema NO cierra la variante del texto: cualquier valor sigue validando", () => {
  // Cerrarlo aquí invalidaría documentos guardados que no se pueden revisar.
  const valida = (variant) => sectionSchema.safeParse(seccion(variant)).success;
  for (const variant of SUCIOS) assert.equal(valida(variant), true, `sigue siendo texto libre: ${JSON.stringify(variant)}`);
});

test("un documento entero con una variante rara valida, pero no llega a la clase ni al HTML", () => {
  const documento = (variant) => ({
    schemaVersion: 1,
    meta: { name: "Café", lang: "es" },
    design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 5, density: 5 } },
    theme: {
      colors: { ground: "#F4EFE6", ink: "#1B1B1B", accent: "#B3422B" },
      typography: { family: "Inter", scale: "s" },
      spacing: { margin: 24, sectionGap: 160 },
      radius: "square",
    },
    pages: [{ id: "p_home", slug: "/", seo: { title: "t", description: "d", noindex: false }, sections: [seccion(variant)] }],
    assets: [],
  });
  const r = validateSiteDocument(documento("ancho"));
  assert.equal(r.ok, true, `el esquema no invalida el documento: ${r.ok ? "" : r.errors.join("; ")}`);
  // Y el filtro está donde importa: en lo que se pinta.
  assert.equal(claseDeSeccion(seccion("ancho")), "text", "la clase no inventa variante");
  const out = html(seccion("ancho"));
  assert.match(out, /<section class="text" data-section-id="s1">/);
  assert.equal(out.includes("ancho"), false, "el valor raro no aparece en el marcado");
  assert.equal(validateSiteDocument(documento("wide")).ok, true, "y la válida sigue pasando");
});

test("el esquema no cierra la variante de ningún tipo: el filtro es del componente", () => {
  // El campo `variant` es común a los catorce tipos y cada uno tiene su
  // vocabulario (`hero--band`, `features--cards`, `contact--split`,
  // `image--sangre`…). Ninguno se cierra en el esquema: esto lo deja comprobado
  // para que nadie convierta el campo entero en un enum y rompa documentos.
  const otros = [
    { id: "s1", type: "hero", variant: "graphic", props: { headline: "h" } },
    { id: "s2", type: "features", variant: "default", props: { heading: "h", items: [{ title: "t", body: "b" }] } },
    { id: "s3", type: "image", variant: "sangre", props: { assetId: "a" } },
    { id: "s4", type: "gallery", variant: "masonry", props: { assetIds: ["a"] } },
    { id: "s5", type: "contact", variant: "split-invertido", props: { email: "a@b.co" } },
    { id: "s6", type: "cta", variant: "block", props: { headline: "h", cta: { label: "l", href: "#x" } } },
  ];
  for (const s of otros) assert.equal(sectionSchema.safeParse(s).success, true, `${s.type} ${s.variant}`);
});

// ---------------------------------------------------------------------------
// 2. La clase: lista cerrada en el componente
// ---------------------------------------------------------------------------

test("la variante válida produce su clase", () => {
  assert.equal(claseDeSeccion(seccion("wide")), "text text--wide");
  assert.equal(claseDeSeccion(seccion("narrow")), "text text--narrow");
});

test("sin variante la clase es la de siempre, sin guiones de más", () => {
  assert.equal(claseDeSeccion(seccion(undefined)), "text");
});

test("una variante que no está en la lista no inventa clase", () => {
  for (const variant of SUCIOS) assert.equal(claseDeSeccion(seccion(variant)), "text", `no debe inventar clase: ${JSON.stringify(variant)}`);
});

// ---------------------------------------------------------------------------
// 3. El HTML: lo sucio no llega al marcado
// ---------------------------------------------------------------------------

test("el HTML lleva solo la clase de la variante válida", () => {
  assert.match(html(seccion("wide")), /<section class="text text--wide"/);
  assert.match(html(seccion("narrow")), /<section class="text text--narrow"/);
});

test("un valor sucio no llega al HTML ni como clase ni como atributo", () => {
  for (const variant of SUCIOS) {
    const out = html(seccion(variant));
    assert.match(out, /<section class="text" data-section-id="s1">/, `${JSON.stringify(variant)}: la clase debe ser solo «text»`);
    assert.equal(out.includes(variant), false, `${JSON.stringify(variant)} no debe aparecer en el marcado`);
    assert.doesNotMatch(out, /onclick|onerror|onmouseover/, `${JSON.stringify(variant)}: no debe abrir atributos`);
  }
});

// ---------------------------------------------------------------------------
// 4. Compatibilidad: un documento anterior pinta lo mismo
// ---------------------------------------------------------------------------

test("un documento anterior a la fase se pinta byte a byte igual", () => {
  // Texto sin variante: es lo que guardaron todas las plantillas que no pedían
  // ancho, y su HTML no puede moverse.
  assert.equal(html(seccion(undefined)), '<section class="text" data-section-id="s1"><h2>Quiénes somos</h2><p>Texto.</p></section>');
  // Texto con `wide`: la plantilla ya lo declaraba y su HTML no cambia.
  assert.equal(html(seccion("wide")), '<section class="text text--wide" data-section-id="s1"><h2>Quiénes somos</h2><p>Texto.</p></section>');
  // Y con `narrow`.
  assert.equal(html(seccion("narrow")), '<section class="text text--narrow" data-section-id="s1"><h2>Quiénes somos</h2><p>Texto.</p></section>');
});

test("el párrafo sigue partiéndose igual con la variante cerrada", () => {
  const out = html({ id: "s1", type: "text", variant: "wide", props: { body: "uno\n\ndos" } });
  assert.equal(out, '<section class="text text--wide" data-section-id="s1"><p>uno</p><p>dos</p></section>');
});

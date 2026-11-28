import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createRequire } from "node:module";
import { HtmlValidate } from "html-validate";
import { renderPage } from "@webdesign/renderer";

const require = createRequire(import.meta.url);
const axeSource = require("axe-core").source;

// Mismo documento de muestra, pero con el dial de movimiento ALTO: el estado que
// enciende revelado, marquesina y carrusel. Las pruebas de calidad existentes
// usan motion 5 (tramo medio), así que el tramo nuevo no estaba cubierto.
const doc = {
  schemaVersion: 1,
  meta: { name: "English Now", lang: "es" },
  design: { brief: "", idea: "i", presetId: "nocturno", dials: { variance: 7, motion: 8, density: 4 } },
  theme: {
    colors: { ground: "#0b0b0f", ink: "#f2f2f6", accent: "#22d3a6" },
    typography: { family: "rotunda", scale: "xlarge" },
    spacing: { margin: 56, sectionGap: 80 },
    radius: "square",
  },
  assets: [],
  pages: [{
    id: "p1", slug: "/", seo: { title: "English Now", description: "Clases de conversación en Getafe.", noindex: false },
    sections: [
      { id: "s_hero", type: "hero", variant: "offset", props: { headline: "Aprende a hablar, no a rellenar huecos", cta: { label: "Empezar", href: "#contacto" } } },
      { id: "s_text", type: "text", props: { heading: "Quiénes somos", body: "Damos clase en grupos pequeños." } },
      { id: "s_cta", type: "cta", variant: "block", props: { headline: "Ven a probar", cta: { label: "Escribir", href: "#contacto" } } },
    ],
  }],
};

const html = renderPage(doc, "p1");

test("con motion alto el HTML sigue siendo válido", async () => {
  const v = new HtmlValidate({ extends: ["html-validate:recommended"], rules: { "no-inline-style": "off", "prefer-native-element": "off", "void-style": "off" } });
  const rep = await v.validateString(html);
  assert.ok(rep.valid, rep.results.flatMap((r) => r.messages.map((m) => m.message)).join("; "));
});

test("con motion alto no hay violaciones críticas de accesibilidad", async () => {
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true });
  dom.window.eval(axeSource);
  const results = await Promise.resolve(dom.window.eval(`axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] })`));
  const crit = Array.from(results.violations).filter((v) => v.impact === "critical").map((v) => v.id);
  assert.deepEqual(crit, [], `violaciones críticas: ${crit.join(",")}`);
});

test("el tramo alto emite marquesina, revelado y carrusel", () => {
  assert.match(html, /class="marquee"/);
  assert.match(html, /marquee__group" aria-hidden="true"/);
  assert.match(html, /@keyframes/);
  assert.match(html, /scroll-snap-type:x mandatory/);
});

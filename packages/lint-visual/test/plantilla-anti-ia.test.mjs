import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPage } from "@webdesign/renderer";
import { SAMPLE } from "@webdesign/quality/test/fixtures.mjs";
import { lintHtml } from "../dist/index.js";

// LAS REGLAS ANTI-IA SOLO EN LOS SITIOS NACIDOS DE UNA PLANTILLA.
//
// POR QUÉ HAY UN INTERRUPTOR: las diez reglas se probaron primero contra las 24
// plantillas (`agents/design/test/plantillas-anti-ia.test.mjs`), pero las que
// entraron en `RULES` valían para todo sitio publicado. Los presets antiguos
// (`design_styles`: `minimal`, `editorial`, …) tienen hero centrado y tres
// tarjetas POR CATÁLOGO: pasárselas sería avisar de una decisión legítima ya
// publicada. La señal la da quien tiene el documento (`desdePlantilla`), y estos
// tres casos son el contrato: la misma hoja, con la señal y sin ella.

/** Las diez que solo se exigen a un sitio de plantilla. */
const ANTI_IA = [
  "SLOP_GENERIC_TYPE",
  "SLOP_AI_ACCENT",
  "SLOP_TEXT_GRADIENT",
  "SLOP_EMOJI_ICON",
  "SLOP_HERO_CARDS_CTA",
  "SLOP_MULTIPLE_ACCENTS",
  "SLOP_SECTION_RHYTHM",
  "SLOP_UNPROMPTED_GLOW",
  "SLOP_FILLER_KICKER",
  "SLOP_FLAT_RADIUS",
];

const codes = (html, opts) => lintHtml(html, "p_home", opts).map((f) => f.code);
const sinAntiIa = (html, opts) => lintHtml(html, "p_home", opts).filter((f) => !ANTI_IA.includes(f.code));

// Hoja escrita a mano con el acento violeta de Tailwind (`violet-500`, 258° de
// tono) dentro de la banda prohibida 235–295°. Lleva además un salto de nivel
// h1→h3 y un contraste bajo: son reglas VIEJAS, y tienen que salir igual con la
// señal y sin ella.
function hoja(accent) {
  return `<!DOCTYPE html><html lang="es"><head><style>
:root{--ground:#ffffff;--ink:#111111;--accent:${accent};--radius:8px;--margin:16px;--gap:48px}
body{margin:0;background:var(--ground);color:var(--ink);font-family:Inter,sans-serif;font-size:16px}
h1{font-size:2.6rem}h2{font-size:1.8rem}p{color:#cccccc}
</style></head><body>
<section class="hero hero--default" data-section-id="s1"><h1>Hola</h1><h3>Salto</h3></section>
</body></html>`;
}

test("(a) documento de plantilla con acento violeta: sale SLOP_AI_ACCENT", () => {
  const found = codes(hoja("#8b5cf6"), { desdePlantilla: true });
  assert.ok(found.includes("SLOP_AI_ACCENT"), found.join(","));
});

test("(b) la misma hoja sin la señal: no sale ninguna regla anti-ia", () => {
  const sinSenal = codes(hoja("#8b5cf6"), {});
  const senalFalsa = codes(hoja("#8b5cf6"), { desdePlantilla: false });
  for (const code of ANTI_IA) {
    assert.ok(!sinSenal.includes(code), `sin opciones, ${code} no debe salir: ${sinSenal.join(",")}`);
    assert.ok(!senalFalsa.includes(code), `con desdePlantilla:false, ${code} no debe salir: ${senalFalsa.join(",")}`);
  }
});

test("(c) las reglas viejas salen igual con la señal y sin ella", () => {
  const con = lintHtml(hoja("#8b5cf6"), "p_home", { desdePlantilla: true });
  const sin = lintHtml(hoja("#8b5cf6"), "p_home", {});
  // Un defecto viejo está en los dos: la señal no cambia lo que ya se miraba.
  assert.ok(sin.some((f) => f.code === "SLOP_HEADING_SKIP"), sin.map((f) => f.code).join(","));
  // Y el resto de hallazgos viejos es IDÉNTICO, incluida la severidad.
  assert.deepEqual(sinAntiIa(hoja("#8b5cf6"), { desdePlantilla: true }), sin);
  assert.ok(con.length > sin.length, "la señal solo AÑADE hallazgos, nunca quita");
});

test("un sitio real de plantilla: el acento se lee de la hoja renderizada", () => {
  // El HTML del release declara `--accent` en `:root` (`theme-css.ts`). Se pinta
  // el sitio de muestra con un acento violeta para probar el camino real y no
  // solo la hoja escrita a mano de arriba.
  const violeta = structuredClone(SAMPLE);
  violeta.theme.colors.accent = "#8b5cf6";
  const html = renderPage(violeta, "p_home");
  assert.ok(codes(html, { desdePlantilla: true }).includes("SLOP_AI_ACCENT"));
  assert.ok(!codes(html, {}).includes("SLOP_AI_ACCENT"));
});

test("un sitio de plantilla con el acento del catálogo no inventa hallazgos de acento", () => {
  const html = renderPage(SAMPLE, "p_home");
  const found = codes(html, { desdePlantilla: true });
  assert.ok(!found.includes("SLOP_AI_ACCENT"), found.join(","));
});

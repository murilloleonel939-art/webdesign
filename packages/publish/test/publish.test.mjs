import { test } from "node:test";
import assert from "node:assert/strict";
import { slugToFile, scriptFiles } from "../dist/index.js";
import { renderPage, SITE_JS } from "@webdesign/renderer";

test("slug maps to a file name", () => {
  assert.equal(slugToFile("/"), "index.html");
  assert.equal(slugToFile("/precios"), "precios/index.html");
  assert.equal(slugToFile("/a/b/"), "a/b/index.html");
});

// T-037: la release lleva `site.js` solo cuando alguna pagina lo carga.
const docCon = (sections) => ({
  schemaVersion: 1,
  meta: { name: "Café", lang: "es" },
  design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 5, density: 5 } },
  theme: {
    colors: { ground: "#F4EFE6", ink: "#1B1B1B", accent: "#B3422B" },
    typography: { family: "Inter", scale: "s" },
    spacing: { margin: 24, sectionGap: 160 },
    radius: "square",
  },
  pages: [{ id: "p_home", slug: "/", seo: { title: "Inicio", description: "d", noindex: false }, sections }],
  assets: [],
});

test("site.js entra en la release solo si la pagina lo carga", () => {
  const sinJs = docCon([{ id: "s1", type: "hero", props: { headline: "Hola", cta: { label: "Ir", href: "#x" } } }]);
  assert.deepEqual(scriptFiles(sinJs), {});
  assert.equal(renderPage(sinJs, "p_home").includes("<script"), false);

  const conGaleria = docCon([{ id: "s1", type: "gallery", props: { assetIds: ["a1"] } }]);
  const files = scriptFiles(conGaleria);
  assert.deepEqual(Object.keys(files), ["site.js"], "se emite en la raiz del release");
  assert.equal(files["site.js"], SITE_JS, "es el mismo fichero auditado del renderer");
  assert.ok(
    Buffer.byteLength(files["site.js"], "utf8") < 3.5 * 1024,
    "el tope es el mismo que el de renderer: 3584 bytes",
  );
});

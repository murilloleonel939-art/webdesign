import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";

// EL COMPONENTE, PINTADO DE VERDAD EN UN DOM.
//
// POR QUE ESTA SUITE EXISTE. `origen-del-sitio.test.mjs` compila solo la parte
// pura (`ui/origen-del-sitio.ts`) y comprueba la logica que decide que texto
// sale, pero NUNCA monta `ui/OrigenDelSitio.tsx`: cambiar los textos en el
// `.tsx` y quitar el montaje del panel dejaba la suite en verde. Esta suite
// cierra ese hueco: empaqueta el `.tsx` REAL (el mismo fichero que el panel
// monta), lo MONTA en un DOM de jsdom con `createRoot` y espera a que corra el
// `useEffect` que pide `GET /api/templates`. Despues lee el HTML que el dueño
// tiene delante. Si el componente deja de pintar el texto, cae.
//
// jsdom llega por `@webdesign/quality`, que ya es devDependency del paquete:
// no se anade nada nuevo al arbol de dependencias.

// --- El bundle del componente -------------------------------------------
//
// React y react-dom van EXTERNOS y el bundle se escribe DENTRO del paquete
// (`node_modules/.cache` es de esta prueba y se borra al terminar). Asi el
// `import "react"` del bundle resuelve a la MISMA copia que la prueba usa para
// `createRoot`. Si se empaquetara React dentro, habria dos copias y `useState`
// saldria "Cannot read properties of null".
const bundleDir = new URL("../node_modules/.cache/origen-render/", import.meta.url).pathname;
mkdirSync(bundleDir, { recursive: true });
const outfile = join(bundleDir, "OrigenDelSitio.mjs");
await build({
  entryPoints: [new URL("../ui/OrigenDelSitio.tsx", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  jsx: "automatic",
  target: "es2022",
  external: ["react", "react/jsx-runtime"],
  outfile,
  logLevel: "warning",
});

// --- El DOM antes de importar el componente ------------------------------
//
// React consulta el entorno al cargarse; el DOM tiene que existir antes.
const { JSDOM } = await import(
  new URL("../../../packages/quality/node_modules/jsdom/lib/api.js", import.meta.url).href
);
const dom = new JSDOM("<!doctype html><html><body><div id=\"raiz\"></div></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.navigator ??= dom.window.navigator;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { OrigenDelSitio } = await import(pathToFileURL(outfile).href);

// --- El catalogo que responde el fetch falso ----------------------------
//
// El catalogo real de `GET /api/templates`. Se sirve desde un `fetch` falso
// para que la prueba sea determinista y no dependa de red ni de base: lo que
// se comprueba es lo que PINTA el componente, no el catálogo.
const CATALOGO = [
  { id: "clinica-clara-sereno", name: "Clínica clara · Sereno", summary: "Luz y aire." },
  { id: "taller-sombra", name: "Taller sombra", summary: "" },
];
let peticiones = 0;
globalThis.fetch = async (url) => {
  peticiones += 1;
  assert.equal(String(url), "/api/templates", "el componente pide el catalogo a la ruta del panel");
  return { ok: true, json: async () => ({ templates: CATALOGO }) };
};

// Monta el componente con esas props, deja correr los efectos y devuelve el
// HTML tal cual, sin normalizar. Sin texto del componente: HTML vacio.
async function montar(props) {
  const contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  await act(async () => {
    raiz.render(createElement(OrigenDelSitio, props));
  });
  // El fetch del catalogo es una promesa: se le da un turno y se vuelve a
  // pintar para que el estado entre antes de leer.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const html = contenedor.innerHTML;
  await act(async () => raiz.unmount());
  contenedor.remove();
  return html;
}

test("sin templateId pinta el texto del preset, no el neutro", async () => {
  peticiones = 0;
  const html = await montar({});
  assert.match(html, /class="muted small origen-sitio"/);
  assert.match(html, /Empezaste desde un estilo del catálogo/);
  assert.ok(!html.includes("Tu sitio ya tiene un diseño"));
  assert.equal(peticiones, 0, "sin templateId no se pide el catalogo");
});

test("con un templateId del catalogo pinta nombre y resumen", async () => {
  const html = await montar({ templateId: "clinica-clara-sereno" });
  assert.match(html, /<strong>Clínica clara · Sereno<\/strong>/);
  assert.match(html, /· Luz y aire\./);
  assert.ok(!html.includes("Empezaste desde un estilo"));
  assert.equal(peticiones, 1, "con templateId si se pide el catalogo");
});

test("con un templateId retirado pinta el texto neutro", async () => {
  const html = await montar({ templateId: "plantilla-retirada" });
  assert.match(html, /Tu sitio ya tiene un diseño/);
  assert.ok(!html.includes("Empezaste desde un estilo"));
});

test("una plantilla sin resumen pinta solo el nombre, sin el punto colgando", async () => {
  const html = await montar({ templateId: "taller-sombra" });
  assert.match(html, /<strong>Taller sombra<\/strong>/);
  assert.ok(!html.includes("· "), `no queda un separador suelto: ${html}`);
});

// --- Que la prueba no sea cosmetica --------------------------------------
test("los textos pintados salen del componente, no de una copia en la prueba", () => {
  // Se lee el `.tsx` para atar el HTML de arriba al fichero que el panel monta.
  const tsx = readFileSync(new URL("../ui/OrigenDelSitio.tsx", import.meta.url), "utf8");
  assert.match(tsx, /className="muted small origen-sitio"/);
  assert.match(tsx, /<strong>\{origen\.name\}<\/strong>/, "el nombre se pinta desde el estado resuelto");
  assert.match(tsx, /TEXTO_PRESET : TEXTO_DESCONOCIDO/, "los textos salen del modulo puro, no literales sueltos");
  const panel = readFileSync(new URL("../ui/panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /<OrigenDelSitio templateId=/, "el panel sigue montando el componente");
});

process.on("exit", () => rmSync(bundleDir, { recursive: true, force: true }));

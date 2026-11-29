import { test } from "node:test";
import assert from "node:assert/strict";
import { themeCss } from "../dist/index.js";
import { reglasDe, estilosDe, valor } from "./cascada.mjs";
import { temas } from "./catalogo.mjs";

// CRITERIO 5: EL FILETE DECORATIVO DEL CIERRE SE ALINEA CON SU TITULAR.
//
// QUÉ SE MIDIÓ (28-nov, Chrome, viewport 1440): en el `cta-block` el filete de
// acento quedaba en x≈266 y el titular centrado empezaba en x≈316 — 50 px de
// desalineación que se lee como un descuido.
//
// LA CAUSA ERA DE CASCADA, no de valores: la hoja pide `margin-inline:auto` para
// el filete del cierre, pero la regla base `section[data-section-id]>h2::before`
// es MÁS ESPECÍFICA (tiene un elemento más), así que su `margin:0 0 1.1rem` gana
// y el filete se queda pegado al borde izquierdo de la caja del titular —
// mientras el TEXTO del titular va centrado dentro de esa caja. Aquí se resuelve
// la cascada de verdad, con especificidad y orden, sobre la hoja que se publica.

/** El elemento que se mide: el `::before` del titular de un cierre. */
const FILETE = (extraClases = []) => ({
  tag: "h2",
  pseudo: "before",
  ancestro: { tag: "section", clases: ["cta-block", ...extraClases], atributos: ["data-section-id"] },
});

test("el filete del cierre queda centrado en los doce temas del catálogo", () => {
  const lineas = [];
  for (const [id, tema] of temas()) {
    const reglas = reglasDe(themeCss(tema));
    const estilos = estilosDe(reglas, FILETE());
    const izquierda = estilos.get("margin-left");
    const derecha = estilos.get("margin-right");
    lineas.push(`${id}: display=${estilos.get("display")} ancho=${estilos.get("width")} margen=${izquierda}/${derecha}`);
    // Un bloque con ancho fijo y márgenes automáticos a los dos lados está
    // centrado; con `0` se queda a la izquierda de la caja y no casa con un
    // titular centrado.
    assert.equal(izquierda, "auto", `${id}: el filete no se centra (margin-left: ${izquierda})`);
    assert.equal(derecha, "auto", `${id}: el filete no se centra (margin-right: ${derecha})`);
    assert.equal(estilos.get("display"), "block", `${id}: el filete no es un bloque`);
    // Y sigue habiendo filete: ancho y altura, no un cero silencioso.
    assert.match(String(estilos.get("width")), /clamp\(/, `${id}: el filete perdió su ancho`);
    assert.match(String(estilos.get("height")), /\.22rem|3\.5px|4px/, `${id}: el filete perdió su altura`);
  }
  console.log("filete del cierre\n" + lineas.join("\n"));
});

test("la regla del cierre GANA a la regla base (era el defecto)", () => {
  const reglas = reglasDe(themeCss(temas().get("editorial")));
  // Las dos reglas que se pelean por el filete de un titular con `data-section-id`.
  const base = reglas.find((r) => r.selector === "section[data-section-id]>h2::before");
  const cierre = reglas.find((r) => /^section\.cta-block/.test(r.selector) && /::before$/.test(r.selector));
  assert.ok(base !== undefined, "falta la regla base del filete");
  assert.ok(cierre !== undefined, "falta la regla del filete del cierre con especificidad suficiente");
  // La del cierre tiene que ser MÁS específica: si empatan, gana el orden y el
  // siguiente que toque la hoja lo rompe sin que nadie lo note.
  const cuenta = (sel) => ({
    clases: (sel.match(/\.[\w-]+/g) ?? []).length + (sel.match(/\[[^\]]*\]/g) ?? []).length,
    elementos: (sel.replace(/\.[\w-]+/g, " ").replace(/\[[^\]]*\]/g, " ").match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length,
  });
  const a = cuenta(base.selector);
  const b = cuenta(cierre.selector);
  assert.ok(
    b.clases > a.clases || (b.clases === a.clases && b.elementos > a.elementos),
    `la regla del cierre (${cierre.selector}) no gana a la base (${base.selector})`,
  );
});

test("con el titular centrado, el filete y el texto comparten centro", () => {
  const reglas = reglasDe(themeCss(temas().get("editorial")));
  const titular = estilosDe(reglas, { tag: "h2", ancestro: { tag: "section", clases: ["cta-block"], atributos: ["data-section-id"] } });
  // `text-align` no se declara en el h2: se HEREDA de la sección del cierre, así
  // que se mide donde está escrito.
  const seccion = estilosDe(reglas, { tag: "section", clases: ["cta-block"], atributos: ["data-section-id"] });
  const filete = estilosDe(reglas, FILETE());
  // El titular se centra (text-align:center en el cierre) y su caja se centra
  // (`margin-inline:auto` con `max-width`): el centro del texto y el del filete
  // coinciden si el filete también se centra en la misma caja.
  assert.match(String(seccion.get("text-align")), /center/, "el titular del cierre va centrado");
  assert.equal(titular.get("margin-left"), "auto", "la caja del titular se centra");
  assert.equal(titular.get("margin-right"), "auto");
  assert.equal(filete.get("margin-left"), "auto");
  assert.equal(filete.get("margin-right"), "auto");
  // Y el filete no invade el ancho de la caja del titular: es una raya corta.
  assert.match(String(filete.get("width")), /clamp\(/, "el filete mide lo que mide la raya, no el titular");
  assert.equal(valor(reglas.find((r) => r.selector === "section[data-section-id]>h2::before").decls, "margin"), "0 0 1.1rem");
});

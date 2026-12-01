import { test } from "node:test";
import assert from "node:assert/strict";

import { themeCss } from "../dist/index.js";
import { temas } from "./catalogo.mjs";
import { estilosDe, reglasDe } from "./cascada.mjs";

// LA VARIANTE TIENE QUE GANAR EN LA CASCADA, NO SOLO ESTAR ESCRITA.
//
// POR QUÉ ESTA PRUEBA EXISTE: con un tema que lleve `direccion`, `themeCss`
// emite `direccionCss(theme)` AL FINAL, y dentro hay
// `.gallery img,.image img,.team img,.hero img{border-radius:var(--radio-foto)}`.
// Esa regla empata en especificidad (0,1,1) con `.image--sangre img` y
// `.image--mascara img` y gana por orden, así que la foto a sangre recuperaba el
// radio y la máscara también: la variante prometía algo que no pintaba.
//
// Se mide sobre las reglas emitidas y resolviendo la CASCADA (especificidad
// primero, orden después). Comprobar «la primera regla que case» pasaría con el
// defecto puesto, que es justo lo que hay que atrapar.

/** La dirección editorial del test de dirección de arte, para no inventar una. */
const EDITORIAL = {
  nombre: "Editorial medida",
  id: "editorial-medida",
  motivo: "palabras_clave",
  tipografia: {
    familia: "editorial",
    basePx: 18,
    razon: 1.25,
    clamp: { minRem: 2.2, vw: 4.2, maxRem: 3.3 },
    pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 },
    tracking: { h1: -0.02, h2: -0.015, h3: -0.005 },
    medidaCh: 62,
    interlineado: 1.62,
  },
  color: {
    familia: "Verde salvia",
    tonoGrado: 138,
    estrategia: "sobria",
    colores: { ground: "#f2f5f2", ink: "#16211a", accent: "#2f6b47", superficie: "#e7ece8" },
    mezclas: { superficie: 3, filete: 14, fileteFuerte: 55, textoSuave: 82 },
  },
  espaciado: { densidad: "normal", escala: [4, 8, 16, 24, 40, 64], margen: 64, ritmo: 80 },
  forma: { radio: "rounded", radioTarjetaPx: 10, radioFotoPx: 8, sombra: "ninguna", filete: "fino" },
  detalle: { eyebrow: "versalitas", hero: "band" },
  movimiento: { nivel: 1 },
};

/** El tema real del catálogo, CON dirección: es el caso que destapaba el defecto. */
const temaConDireccion = () => ({ ...temas().get("calido"), direccion: EDITORIAL });

/** Variables del `:root` emitido. */
function variablesDe(css) {
  const out = {};
  for (const m of css.matchAll(/(--[\w-]+):\s*([^;}]+)/g)) out[m[1]] = m[2].trim();
  return out;
}

/** Sustituye `var(--x)` en cadena; `undefined` si algún token no existe. */
function resolver(texto, tokens) {
  if (texto === undefined) return undefined;
  let valor = texto;
  for (let i = 0; i < 6 && valor.includes("var("); i += 1) {
    let falta = false;
    valor = valor.replace(/var\((--[\w-]+)(?:\s*,\s*([^)]*))?\)/g, (_m, nombre, respaldo) => {
      const v = tokens[nombre] ?? respaldo;
      if (v === undefined) falta = true;
      return v ?? "0";
    });
    if (falta) return undefined;
  }
  return valor;
}

/**
 * `border-radius` efectivo de la foto de una variante, resuelto con la cascada.
 *
 * El sujeto es el `img`; el ancestro es `.image` con las clases de la variante,
 * que es como el navegador empareja `.image img` y `.image.image--sangre img`.
 */
function radioDeLaFoto(css, clasesDelAncestro) {
  const reglas = reglasDe(css);
  const estilos = estilosDe(reglas, {
    tag: "img",
    ancestro: { tag: "div", clases: ["image", ...clasesDelAncestro] },
  });
  return resolver(estilos.get("border-radius"), variablesDe(css));
}

test("con dirección: la foto a sangre no tiene radio y la máscara tampoco", () => {
  const css = themeCss(temaConDireccion());

  // Control: sin resolver no se prueba nada. La dirección tiene que estar
  // emitiendo el `--radio-foto` que redondea las fotos.
  const variable = resolver("var(--radio-foto)", variablesDe(css));
  assert.ok(variable !== undefined && variable !== "0px", `--radio-foto no se resolvió: ${variable}`);

  assert.equal(radioDeLaFoto(css, ["image--sangre"]), "0", "la foto a sangre recupera el radio por orden de la hoja (sangre)");
  assert.equal(radioDeLaFoto(css, ["image--mascara"]), "0", "la máscara recupera el radio por orden de la hoja (máscara)");
});

test("con dirección: la imagen por defecto sigue redondeada", () => {
  const css = themeCss(temaConDireccion());
  // La variante no puede ganarle a la imagen normal: ahí el radio del tema vale,
  // resuelto a píxeles (con `.image img` de la dirección y su `--radio-foto`).
  const esperado = resolver("var(--radio-foto)", variablesDe(css));
  assert.equal(radioDeLaFoto(css, []), esperado, "la imagen por defecto pierde su radio");
  assert.notEqual(esperado, "0", "el control no vale si el tema redondea con 0");
  // Y sigue siendo la regla de la dirección la que gana: nadie más la pisa.
  const efectiva = reglasDe(css)
    .filter((r) => r.selector === ".image img" && r.decls.some((d) => d.prop === "border-radius"))
    .at(-1);
  assert.ok(efectiva !== undefined, "la dirección ya no redondea la foto por defecto");
});

test("con dirección: la especificidad de las variantes supera a la de la dirección", () => {
  const reglas = reglasDe(themeCss(temaConDireccion())).filter((r) => /border-radius/.test(r.decls.map((d) => d.prop).join(",")));
  // La regla que emite la dirección para la foto: es la que hay que superar.
  const direccion = reglas.filter((r) => r.selector === ".image img");
  assert.ok(direccion.length > 0, "la dirección ya no emite `.image img`: revisa la prueba");
  for (const variante of [".image.image--sangre img", ".image.image--mascara img"]) {
    const regla = reglas.filter((r) => r.selector === variante).at(-1);
    assert.ok(regla !== undefined, `falta la regla ${variante}`);
    // (0,2,1) frente a (0,1,1): gana sin depender del orden.
    assert.ok(
      regla.orden < direccion.at(-1).orden,
      `${variante} tendría que ganar por especificidad aunque la dirección vaya después`,
    );
    assert.match(regla.decls.map((d) => `${d.prop}:${d.valor}`).join(";"), /border-radius:0/, `${variante} no anula el radio`);
  }
});

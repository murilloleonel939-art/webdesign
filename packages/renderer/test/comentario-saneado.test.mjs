import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { themeCss } from "../dist/theme-css.js";
import { temas } from "./catalogo.mjs";

// HALLAZGO DE SEGURIDAD (medio): el comentario de la dirección de arte se
// escribe dentro del `<style>` que se publica, y el `<style>` se emite sin
// escapar (ver `src/index.ts`). Un `*/}` o un `</style>` en un campo de texto
// libre rompe el comentario y mete CSS —o markup— en la hoja del sitio.
//
// POR QUÉ SE PRUEBA EN EL SUMIDERO: el esquema seguirá aceptando nombres
// legibles con acentos y signos; lo que no puede pasar es que una cadena libre
// cierre un comentario o una etiqueta. Se comprueba sobre el CSS emitido, que es
// lo que llega al navegador.

/** Una dirección válida cuyo único problema son los textos libres. */
const conTextos = (nombre, familiaTipografia, familiaColor) => ({
  nombre,
  id: "saneado",
  motivo: "palabras_clave",
  tipografia: {
    familia: familiaTipografia,
    basePx: 18,
    razon: 1.25,
    clamp: { minRem: 2.2, vw: 4.2, maxRem: 3.3 },
    pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 },
    tracking: { h1: -0.02, h2: -0.015, h3: -0.005 },
    medidaCh: 62,
    interlineado: 1.62,
  },
  color: {
    familia: familiaColor,
    tonoGrado: 138,
    estrategia: "sobria",
    colores: { ground: "#f2f5f2", ink: "#16211a", accent: "#2f6b47", superficie: "#e7ece8" },
    mezclas: { superficie: 3, filete: 14, fileteFuerte: 55, textoSuave: 82 },
  },
  espaciado: { densidad: "normal", escala: [4, 8, 16, 24, 40, 64], margen: 64, ritmo: 80 },
  forma: { radio: "rounded", radioTarjetaPx: 10, radioFotoPx: 8, sombra: "ninguna", filete: "fino" },
  detalle: { eyebrow: "versalitas", hero: "band" },
  movimiento: { nivel: 1 },
});

const CARGA = ["*/}body{display:none}/*", "</style><script>alert(1)</script>", "*/", "\\", "\u0000\u0007;:*"];

// El comentario de cabecera de la dirección: desde la apertura hasta su PRIMER
// cierre. Se busca con `indexOf` y no con una expresión regular para no tener
// que escribir los delimitadores en el propio fichero de la prueba.
function comentarioDeDireccion(css) {
  const inicio = css.indexOf("/* --- Dirección de arte:");
  assert.notEqual(inicio, -1, "la hoja ya no emite el comentario de la dirección");
  const fin = css.indexOf("*/", inicio);
  assert.notEqual(fin, -1, "el comentario de la dirección no se cierra");
  return { cuerpo: css.slice(inicio + 2, fin), resto: css.slice(fin + 2) };
}

test("el comentario de la dirección no se puede cerrar desde un campo de texto libre", () => {
  for (const carga of CARGA) {
    const css = themeCss({ ...temas().get("calido"), direccion: conTextos(carga, carga, carga) }, 3);
    const { cuerpo, resto } = comentarioDeDireccion(css);

    // (1) nada de cierre de comentario inyectado: el CUERPO no lleva `*/`, y
    // por tanto el primer `*/` de la hoja es el que cierra el comentario.
    assert.equal(cuerpo.includes("*/"), false, `cierre de comentario inyectado con ${JSON.stringify(carga)}`);

    // (2) nada de markup: el `<style>` se emite sin escapar.
    assert.equal(/<\/?style/i.test(css), false, `etiqueta <style> inyectada con ${JSON.stringify(carga)}`);
    assert.equal(/<script/i.test(css), false, `script inyectado con ${JSON.stringify(carga)}`);

    // (3) nada de estructura CSS venida de esos campos: ni llaves, ni `;`, ni
    // barra invertida, ni `*`, ni `<`/`>` en las líneas que llevan los textos
    // libres (el resto del comentario es prosa fija con su propio punto y coma).
    const lineas = cuerpo
      .split("\n")
      .filter((l) => /^--- Dirección de arte:|^\s+(Color|Tipografía|Etiqueta):/.test(l));
    assert.equal(lineas.length, 3, "la prueba dejó de encontrar las líneas interpoladas");
    for (const linea of lineas) {
      assert.equal(/[{}<>\\*;]/.test(linea), false, `estructura CSS inyectada en el comentario con ${JSON.stringify(carga)}: ${linea}`);
    }

    // (4) el comentario legítimo sigue cerrándose y la hoja sigue empezando igual.
    assert.equal(resto.startsWith("\n:root{"), true, `el comentario no cierra donde debe con ${JSON.stringify(carga)}`);
    assert.equal(resto.includes("body{font-size:"), true, "la hoja perdió reglas tras el comentario");
  }
});

test("el saneado deja el texto limpio intacto: acentos, dígitos, espacio y .,-_%()/°", () => {
  const limpio = "Suizo denso, cálido (90 %)-v2 / gris 40°";
  const css = themeCss({ ...temas().get("sobrio"), direccion: conTextos(limpio, "Antique Olive", limpio) }, 3);
  assert.equal(css.includes(limpio), true, "el saneado se comió caracteres legítimos");
  assert.equal(css.includes("Antique Olive"), true);
});

test("con los valores limpios del catálogo el CSS no cambia ni un byte", () => {
  // Fixture generado con la hoja ANTERIOR al saneado: si el helper reescribe
  // aunque sea un carácter de un valor limpio, el sha deja de cuadrar.
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/css-direccion-limpia.json", import.meta.url), "utf8"));
  const editorial = {
    nombre: "Editorial medida", id: "editorial-medida", motivo: "palabras_clave",
    tipografia: { familia: "editorial", basePx: 18, razon: 1.25, clamp: { minRem: 2.2, vw: 4.2, maxRem: 3.3 },
      pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 }, tracking: { h1: -0.02, h2: -0.015, h3: -0.005 }, medidaCh: 62, interlineado: 1.62 },
    color: { familia: "Verde salvia", tonoGrado: 138, estrategia: "sobria",
      colores: { ground: "#f2f5f2", ink: "#16211a", accent: "#2f6b47", superficie: "#e7ece8" },
      mezclas: { superficie: 3, filete: 14, fileteFuerte: 55, textoSuave: 82 } },
    espaciado: { densidad: "normal", escala: [4, 8, 16, 24, 40, 64], margen: 64, ritmo: 80 },
    forma: { radio: "rounded", radioTarjetaPx: 10, radioFotoPx: 8, sombra: "ninguna", filete: "fino" },
    detalle: { eyebrow: "versalitas", hero: "band" }, movimiento: { nivel: 1 },
  };
  const rotunda = {
    nombre: "Rotunda de cartel", id: "rotunda-cartel", motivo: "reparto_por_sitio",
    tipografia: { familia: "rotunda", basePx: 19, razon: 1.34, clamp: { minRem: 3, vw: 7, maxRem: 5.6 },
      pesos: { h1: 800, h2: 750, h3: 700, cuerpo: 450 }, tracking: { h1: -0.04, h2: -0.03, h3: -0.015 }, medidaCh: 46, interlineado: 1.5 },
    color: { familia: "Teja tostada", tonoGrado: 16, estrategia: "viva",
      colores: { ground: "#fdf3ee", ink: "#231512", accent: "#a8320f", superficie: "#f6e5dd" },
      mezclas: { superficie: 6, filete: 20, fileteFuerte: 60, textoSuave: 76 } },
    espaciado: { densidad: "compacta", escala: [4, 8, 12, 20, 32, 52], margen: 48, ritmo: 56 },
    forma: { radio: "pill", radioTarjetaPx: 12, radioFotoPx: 4, sombra: "marcada", filete: "grueso" },
    detalle: { eyebrow: "mayusculas", hero: "full" }, movimiento: { nivel: 2 },
  };
  const acentos = {
    ...editorial,
    nombre: "Suizo denso, cálido (90 %)-v2",
    color: { ...editorial.color, familia: "Gris cálido / salvia-verde 40°" },
    tipografia: { ...editorial.tipografia, familia: "Antique Olive 2" },
  };
  const direcciones = { editorial, rotunda, acentos };
  const fallos = [];
  for (const [clave, esperado] of Object.entries(fixture)) {
    const [dir, resto] = clave.split("|");
    const [id, motion] = resto.split("@");
    const css = themeCss({ ...temas().get(id), direccion: direcciones[dir] }, Number(motion));
    const sha = createHash("sha256").update(css).digest("hex");
    if (sha !== esperado.sha256 || css.length !== esperado.len) fallos.push(`${clave}: ${sha.slice(0, 12)} (${css.length}) ≠ ${esperado.sha256.slice(0, 12)} (${esperado.len})`);
  }
  assert.deepEqual(fallos, [], `la hoja con dirección limpia cambió:\n${fallos.join("\n")}`);
  assert.equal(Object.keys(fixture).length, 108, "el fixture no cubre los tres juegos limpios por los doce temas y tres diales");
});

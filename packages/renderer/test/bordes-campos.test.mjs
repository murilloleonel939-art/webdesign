import { test } from "node:test";
import assert from "node:assert/strict";
import { themeCss } from "../dist/index.js";
import { reglasDe, valor } from "./cascada.mjs";
import { hexDe, ratio, rgb, temas } from "./catalogo.mjs";

// CRITERIO 4: LOS BORDES DE LOS CAMPOS DEL FORMULARIO LLEGAN A 3:1.
//
// QUÉ SE MIDIÓ (28-nov): el borde de los inputs era
// `color(srgb 0.94902 0.92549 0.882353 / 0.22)` —tinta del tema al 22 % de
// opacidad— sobre un fondo `rgb(20,18,16)`, es decir 1.87:1. Un campo sin borde
// visible no se reconoce como campo (WCAG 2.1, 1.4.11 «contraste no textual»:
// 3:1 para el límite de un control).
//
// La prueba no mide «a ojo»: lee la declaración REAL del borde en la hoja
// publicada, compone el color sobre el fondo del tema igual que el navegador y
// calcula la razón WCAG. Se hace sobre los ocho presets y los cuatro tonos,
// porque una página de plantilla se pinta con el TONO, no con el preset.

/** Regla del borde de los campos, tal como la emite el tema. */
function bordeDeLosCampos(tema) {
  const reglas = reglasDe(themeCss(tema));
  const regla = reglas.find((r) => r.selector.includes(".lead-form input"));
  assert.ok(regla !== undefined, "no hay regla para los campos del formulario");
  const borde = valor(regla.decls, "border");
  assert.ok(borde !== undefined, `${regla.selector}: el campo no declara borde`);
  return { regla, borde };
}

/**
 * Color efectivo de un borde `1px solid color-mix(in srgb, var(--ink) N%, transparent)`.
 *
 * `color-mix` con `transparent` deja la tinta con alfa N/100; sobre el fondo del
 * tema el navegador la compone: `a*tinta + (1-a)*fondo`. Se hace aquí igual.
 */
function colorEfectivo(borde, tema) {
  const m = /color-mix\(in srgb,\s*var\(--(ink|accent|ground)\)\s+([\d.]+)%,\s*transparent\)/.exec(borde);
  const solido = /(?:^|\s)(#[0-9a-f]{3,8})\b/i.exec(borde);
  if (m === null) {
    // Un color sólido también es un borde válido: se mide tal cual.
    if (solido !== null) return solido[1];
    return undefined;
  }
  const token = tema.colors[m[1]];
  const alfa = Number(m[2]) / 100;
  const [fondo, tinta] = [rgb(tema.colors.ground), rgb(token)];
  return hexDe(fondo.map((c, i) => alfa * tinta[i] + (1 - alfa) * c));
}

test("el borde de los campos llega a 3:1 en los ocho presets y los cuatro tonos", () => {
  const lineas = [];
  const fallos = [];
  for (const [id, tema] of temas()) {
    const { regla, borde } = bordeDeLosCampos(tema);
    const efectivo = colorEfectivo(borde, tema);
    assert.ok(efectivo !== undefined, `${id}: no se pudo calcular el color del borde (${borde})`);
    const r = ratio(efectivo, tema.colors.ground);
    lineas.push(`${id.padEnd(10)} borde ${efectivo} sobre ${tema.colors.ground} = ${r.toFixed(2)}:1 (${borde})`);
    if (r < 3) fallos.push(`${id}: ${r.toFixed(2)}:1 — ${borde}`);
    // Y el foco sigue cambiando el borde al acento: el estado no se pierde.
    const foco = regla.decls.some((d) => d.prop === "border");
    assert.ok(foco, `${id}: la regla del campo perdió su borde`);
  }
  console.log("contraste de los bordes de campo (mínimo 3:1)\n" + lineas.join("\n"));
  assert.deepEqual(fallos, [], `campos por debajo de 3:1:\n${fallos.join("\n")}`);
});

test("el foco de un campo sigue marcándose con el acento", () => {
  for (const [id, tema] of temas()) {
    const reglas = reglasDe(themeCss(tema));
    const foco = reglas.filter((r) => /\.lead-form (input|textarea)[^,]*:focus/.test(r.selector));
    assert.ok(foco.length > 0, `${id}: el campo no tiene estado de foco`);
    const color = foco.map((r) => valor(r.decls, "border-color")).find((v) => v !== undefined);
    assert.match(String(color), /var\(--accent\)/, `${id}: el foco no usa el acento del tema`);
  }
});

test("el borde sigue siendo un filete: menos de la mitad que el texto", () => {
  // 3:1 es el suelo de WCAG para el límite de un control, no un objetivo. Un
  // borde tan contrastado como la mitad del texto convertiría cada campo en una
  // caja que compite con el titular. Se fija el techo para que el arreglo no
  // rompa la jerarquía (en `bold`, que es el tema más duro, el borde queda en
  // 6.02:1 frente a 17.95:1 del texto).
  const fuera = [];
  for (const [id, tema] of temas()) {
    const { borde } = bordeDeLosCampos(tema);
    const rb = ratio(colorEfectivo(borde, tema), tema.colors.ground);
    const rt = ratio(tema.colors.ink, tema.colors.ground);
    if (rb * 2 >= rt) fuera.push(`${id}: borde ${rb.toFixed(2)}:1 frente a texto ${rt.toFixed(2)}:1`);
  }
  assert.deepEqual(fuera, [], `bordes demasiado duros:\n${fuera.join("\n")}`);
});

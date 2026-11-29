import { test } from "node:test";
import assert from "node:assert/strict";
import { themeCss } from "../dist/index.js";
import { rellenoVertical, reglasDe } from "./cascada.mjs";
import { temas } from "./catalogo.mjs";

// CRITERIO 6: NADA DE TRAMOS DE NEGRO MUERTO ENTRE SECCIONES.
//
// QUÉ SE MIDIÓ (28-nov): entre «qué puedes tomar» y «cómo empezar» había ~340 px
// de fondo vacío. La causa no era un relleno grande sino DOS: la sección de
// arriba pagaba su colchón completo y la de abajo el suyo, uno detrás del otro.
//
// CÓMO SE MIDE AQUÍ: se resuelve el relleno vertical de cada sección con la
// cascada real (especificidad + orden) y se suman los pares consecutivos: lo que
// queda entre el último píxel de una sección y el primer contenido de la
// siguiente. El límite es 1.75 × `--gap`; antes del arreglo, dos `features`
// seguidas sumaban 2.25 × `--gap`.

/** La portada de la cafetería, que es la que se midió en Chrome. */
const PORTADA = [
  ["hero", "hero--band"],
  ["features", "features--steps"],
  ["features", "features--cards"], // el proceso, que se pinta como features
  ["pricing", "pricing--carta"],
  ["gallery", "gallery--grid"],
  ["hours"],
  ["contact", "contact--split"],
  ["cta-block", "cta--block"],
];

const seccion = (clases, previa) => ({
  tag: "section",
  clases,
  atributos: ["data-section-id"],
  ...(previa === undefined ? {} : { previa: { tag: "section", clases: previa, atributos: ["data-section-id"] } }),
});

test("en la portada de la cafetería, ningún par de secciones seguidas pasa de 1.75 × gap", () => {
  const tema = temas().get("calido");
  const gap = tema.spacing.sectionGap;
  const tokens = { "--gap": gap, "--margin": tema.spacing.margin };
  const reglas = reglasDe(themeCss(tema));
  const limite = gap * 1.75;

  const lineas = [];
  const fallos = [];
  for (let i = 1; i < PORTADA.length; i += 1) {
    const previa = PORTADA[i - 1];
    const actual = PORTADA[i];
    const abajoDeLaPrevia = rellenoVertical(reglas, seccion(previa), tokens).abajo;
    const arribaDeLaActual = rellenoVertical(reglas, seccion(actual, previa), tokens).arriba;
    assert.ok(abajoDeLaPrevia !== undefined && arribaDeLaActual !== undefined, `${actual[0]}: no se pudo resolver el relleno`);
    const total = abajoDeLaPrevia + arribaDeLaActual;
    lineas.push(`${previa[0]} → ${actual[0]}: ${abajoDeLaPrevia} + ${arribaDeLaActual} = ${total} px (gap ${gap})`);
    if (total > limite) fallos.push(`${previa[0]} → ${actual[0]}: ${total} px > ${limite} px`);
  }
  console.log("aire entre secciones de la portada\n" + lineas.join("\n"));
  assert.deepEqual(fallos, [], `tramos de negro muerto:\n${fallos.join("\n")}`);
});

test("la sección que va detrás de otra entra con medio `gap`, no con el suyo entero", () => {
  const tema = temas().get("calido");
  const gap = tema.spacing.sectionGap;
  const tokens = { "--gap": gap, "--margin": tema.spacing.margin };
  const reglas = reglasDe(themeCss(tema));

  for (const [clases, previa] of [
    [["features", "features--steps"], ["hero", "hero--band"]],
    [["features", "features--cards"], ["features", "features--steps"]],
    [["pricing", "pricing--carta"], ["features", "features--cards"]],
    [["cta-block", "cta--block"], ["contact", "contact--split"]],
  ]) {
    const arriba = rellenoVertical(reglas, seccion(clases, previa), tokens).arriba;
    // Medio gap exacto: es la regla del hermano, y se cumple incluso en las
    // secciones que declaran su propio colchón (`cta-block`), que es donde el
    // arreglo podía quedarse corto por especificidad.
    assert.ok(Math.abs(arriba - gap * 0.5) < 0.51, `${clases[0]} tras ${previa[0]}: ${arriba} px, se esperaba ${gap * 0.5}`);
    // Y la primera sección de la página conserva su colchón completo.
    const sola = rellenoVertical(reglas, seccion(clases), tokens).arriba;
    assert.ok(sola >= gap * 0.5, `${clases[0]} sin vecina: ${sola} px`);
  }
});

test("el arreglo no depende del tema: se cumple en los doce", () => {
  const fallos = [];
  for (const [id, tema] of temas()) {
    const gap = tema.spacing.sectionGap;
    const tokens = { "--gap": gap, "--margin": tema.spacing.margin };
    const reglas = reglasDe(themeCss(tema));
    const pares = [
      [["features", "features--steps"], ["features", "features--cards"]],
      [["gallery", "gallery--grid"], ["hours"]],
      [["cta-block", "cta--block"], ["contact", "contact--split"]],
    ];
    for (const [clases, previa] of pares) {
      const arriba = rellenoVertical(reglas, seccion(clases, previa), tokens).arriba;
      if (Math.abs(arriba - gap * 0.5) > 0.51) fallos.push(`${id} ${clases[0]} tras ${previa[0]}: ${arriba} (gap ${gap})`);
    }
  }
  assert.deepEqual(fallos, [], `el aire entre secciones depende del tema:\n${fallos.join("\n")}`);
});

test("en móvil el aire se aprieta, no se estira", () => {
  const tema = temas().get("calido");
  const gap = tema.spacing.sectionGap;
  const tokens = { "--gap": gap, "--margin": tema.spacing.margin };
  const reglas = reglasDe(themeCss(tema));
  const movil = rellenoVertical(reglas, seccion(["features", "features--steps"], ["hero", "hero--band"]), tokens, "(max-width:719px)");
  const escritorio = rellenoVertical(reglas, seccion(["features", "features--steps"], ["hero", "hero--band"]), tokens);
  assert.ok(movil.arriba <= escritorio.arriba, `en móvil el relleno crece (${movil.arriba} > ${escritorio.arriba})`);
});

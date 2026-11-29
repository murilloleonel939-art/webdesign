import { test } from "node:test";
import assert from "node:assert/strict";
import { themeCss } from "../dist/index.js";
import { rellenoVertical, reglasDe } from "./cascada.mjs";
import { temas } from "./catalogo.mjs";

// CRITERIO 6, PUNTO 6 (T-035, 2.ª vuelta): EL AIRE SE MIDE EN LA PÁGINA ENTERA,
// NO SOLO EN LA PORTADA, Y EN LOS DOCE TEMAS.
//
// QUÉ FALTABA: la medición de Testing cubrió la portada de la cafetería y un
// único tema para el peor caso. El defecto del 28-nov —tramos de fondo vacío de
// media pantalla entre secciones— podía seguir vivo en una página interior
// (servicios, sobre nosotros, contacto) o en otro tema sin que nadie lo viera.
//
// CÓMO SE MIDE: con la cascada real (especificidad + orden, la misma que aplica
// el navegador) se resuelve el relleno de abajo de cada sección y el de arriba de
// la siguiente, y se suman: eso es exactamente el hueco que se ve entre el último
// píxel de una sección y el primer contenido de la siguiente.
//
// EL LÍMITE ES ABSOLUTO Y EN PÍXELES, no relativo al `gap` del tema: «media
// pantalla de negro muerto» se juzga contra la pantalla, no contra la escala del
// tema. Un tema con `gap` 96 que dejara 400 px de aire pasaría un límite
// relativo (1.75 × 96 = 168… y no lo pasaría, pero uno con `gap` 200 sí) y sigue
// siendo media pantalla vacía. Se comprueban las DOS pantallas del encargo:
// escritorio 1440×900 y móvil 390×844.

/** Media pantalla de escritorio: 450 px. Es el techo que no puede pasar ningún tema. */
const MEDIA_PANTALLA_ESCRITORIO = 450;
/** Media pantalla de móvil (844 px de alto): 422 px. */
const MEDIA_PANTALLA_MOVIL = 422;

/**
 * LAS CUATRO PÁGINAS QUE EL SISTEMA PUEDE PRODUCIR, con sus secciones reales.
 *
 * Salen del fixture de la cafetería (`carta × calido`) y de las páginas
 * interiores del contrato T-003.3. No son inventadas: cada lista es el orden que
 * escribe el planificador (`planSections`), con la clase que pinta
 * `claseDeSeccion`. La portada es la que se midió en Chrome el 28-nov.
 */
const PAGINAS = {
  portada: [
    ["hero", "hero--band"],
    ["features", "features--steps"],
    ["features", "features--cards"], // el proceso, que se pinta como features
    ["pricing", "pricing--carta"],
    ["gallery", "gallery--grid"],
    ["hours"],
    ["contact", "contact--split"],
    ["cta-block", "cta--block"],
  ],
  servicios: [
    ["hero", "hero--graphic"],
    ["features", "features--cards"],
    ["pricing"],
    ["features", "features--steps"],
    ["team"],
    ["gallery", "gallery--grid"],
    ["cta-block", "cta--block"],
  ],
  "sobre-nosotros": [
    ["hero", "hero--graphic"],
    ["text", "text--wide"],
    ["faq"],
    ["cta-block", "cta--block"],
  ],
  contacto: [
    ["hero", "hero--graphic"],
    ["hours"],
    ["contact", "contact--split"],
  ],
};

const seccion = (clases, previa) => ({
  tag: "section",
  clases,
  atributos: ["data-section-id"],
  ...(previa === undefined ? {} : { previa: { tag: "section", clases: previa, atributos: ["data-section-id"] } }),
});

/**
 * Los huecos de todas las páginas de un tema, en px.
 *
 * `media` permite medir con el `@media` de móvil aplicado (`(max-width:719px)`),
 * que es donde el tema aprieta el aire.
 */
function huecosDelTema(tema, media = "") {
  const tokens = { "--gap": tema.spacing.sectionGap, "--margin": tema.spacing.margin };
  const reglas = reglasDe(themeCss(tema));
  const filas = [];
  for (const [pagina, secciones] of Object.entries(PAGINAS)) {
    for (let i = 1; i < secciones.length; i += 1) {
      const previa = secciones[i - 1];
      const actual = secciones[i];
      const abajo = rellenoVertical(reglas, seccion(previa), tokens, media).abajo;
      const arriba = rellenoVertical(reglas, seccion(actual, previa), tokens, media).arriba;
      assert.ok(
        abajo !== undefined && arriba !== undefined,
        `${pagina}: no se pudo resolver el relleno de ${previa[0]} → ${actual[0]}`,
      );
      filas.push({ pagina, par: `${previa[0]} → ${actual[0]}`, total: abajo + arriba });
    }
  }
  return filas;
}

test("PUNTO 6: en los doce temas y en las cuatro páginas, ningún hueco llega a media pantalla", () => {
  const lineas = [];
  const fallos = [];
  let peor = { total: 0, quien: "" };
  for (const [id, tema] of temas()) {
    const filas = huecosDelTema(tema);
    const maximo = filas.reduce((a, b) => (b.total > a.total ? b : a));
    lineas.push(
      `${id.padEnd(9)} gap ${String(tema.spacing.sectionGap).padEnd(3)} · peor hueco ${maximo.total.toFixed(1).padStart(6)} px ` +
        `(${((maximo.total / 900) * 100).toFixed(0)} % de 900) · ${maximo.pagina}: ${maximo.par}`,
    );
    if (maximo.total > peor.total) peor = { total: maximo.total, quien: `${id} · ${maximo.pagina} · ${maximo.par}` };
    for (const f of filas) {
      if (f.total > MEDIA_PANTALLA_ESCRITORIO) {
        fallos.push(`${id} · ${f.pagina} · ${f.par}: ${f.total.toFixed(1)} px > ${MEDIA_PANTALLA_ESCRITORIO} px`);
      }
    }
  }
  console.log(
    `\naire entre secciones, página completa, escritorio 900 px\n${lineas.join("\n")}\n` +
      `peor de los doce: ${peor.total.toFixed(1)} px (${peor.quien})\n`,
  );
  assert.deepEqual(fallos, [], `tramos de media pantalla:\n${fallos.join("\n")}`);
  // Control de que la medición no se quedó en nada: si el peor caso fuese 0,
  // esta prueba no estaría midiendo relleno de verdad.
  assert.ok(peor.total > 0, "la medición devolvió cero en todos los temas: no está leyendo la hoja");
});

test("PUNTO 6: tampoco en móvil (390×844), donde el tema aprieta el aire", () => {
  const fallos = [];
  const lineas = [];
  for (const [id, tema] of temas()) {
    const filas = huecosDelTema(tema, "(max-width:719px)");
    const maximo = filas.reduce((a, b) => (b.total > a.total ? b : a));
    lineas.push(`${id.padEnd(9)} ${maximo.total.toFixed(1).padStart(6)} px · ${maximo.pagina}: ${maximo.par}`);
    for (const f of filas) {
      if (f.total > MEDIA_PANTALLA_MOVIL) fallos.push(`${id} · ${f.pagina} · ${f.par}: ${f.total.toFixed(1)} px`);
    }
  }
  console.log(`\naire entre secciones, móvil 719 px\n${lineas.join("\n")}`);
  assert.deepEqual(fallos, [], `tramos de media pantalla en móvil:\n${fallos.join("\n")}`);
});

test("ningún par repite el colchón completo dos veces: el aire de arriba lo reparte el hermano", () => {
  // La causa del defecto original era la SUMA de dos colchones completos. Con la
  // regla del hermano, el de arriba es medio `gap`; lo que se comprueba aquí es
  // que ningún par suma más de 1,75 × gap en ningún tema NI en ninguna página,
  // que es el criterio relativo con el que se midió el 28-nov.
  const fallos = [];
  for (const [id, tema] of temas()) {
    const limite = tema.spacing.sectionGap * 1.75;
    for (const f of huecosDelTema(tema)) {
      if (f.total > limite) fallos.push(`${id} · ${f.pagina} · ${f.par}: ${f.total.toFixed(1)} px > ${limite.toFixed(1)} px`);
    }
  }
  assert.deepEqual(fallos, [], `dos colchones completos sumados:\n${fallos.join("\n")}`);
});

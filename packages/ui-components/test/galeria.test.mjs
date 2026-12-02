import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { sectionSchema } from "@webdesign/site-schema";
import { claseDeSeccion, renderSection } from "../dist/index.js";

// T-043a FASE 3: PROPORCIÓN POR FOTO Y MODO DE REJILLA EN LA GALERÍA.
//
// POR QUÉ ESTA PRUEBA EXISTE: la galería era la única sección que escribía el
// valor del documento LITERAL dentro del `class` (`gallery--${variant ?? "grid"}`).
// Eso son dos defectos en una línea: el documento decide un nombre de clase y una
// variante sin regla detrás deja un HTML que promete una composición inexistente.
// Aquí se fija lo que la sección puede decir —tres proporciones y dos modos, los
// dos cerrados— y lo que NO puede decir: nada que no esté en las listas entra en
// la clase.
//
// El CSS de las proporciones y del mosaico lo mide
// `packages/renderer/test/galeria-proporciones.test.mjs` sobre la hoja emitida;
// lo que se comprueba AQUÍ es qué clases salen en el marcado y con qué índice.

const html = (section, opts) => renderToStaticMarkup(renderSection(section, opts));

const ASSETS = {
  a1: { src: "/a/1.webp", alt: "Uno" },
  a2: { src: "/a/2.webp", alt: "Dos" },
  a3: { src: "/a/3.webp", alt: "Tres" },
};
const resolver = (id) => ASSETS[id];

/** Etiquetas `<img ...>` del marcado, en orden. */
const imagenes = (out) => out.match(/<img[^>]*>/g) ?? [];
/** Valor de un atributo de una etiqueta, o `undefined` si no está. */
const atributo = (tag, nombre) => {
  const m = new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag);
  return m === null ? undefined : m[1];
};

/** La clase de la `<section>` que pinta la galería. */
const claseDeLaGaleria = (out) => /<section class="([^"]*)"/.exec(out)?.[1];

// ---------------------------------------------------------------------------
// 1. El esquema: dos listas cerradas
// ---------------------------------------------------------------------------

test("el esquema admite proporciones y modo, y los dos son listas cerradas", () => {
  const valida = (props) => sectionSchema.safeParse({ id: "s1", type: "gallery", props }).success;

  assert.equal(valida({ assetIds: ["a1"], proporciones: ["apaisada"], modo: "mosaico" }), true);
  assert.equal(valida({ assetIds: ["a1"] }), true, "sin proporciones ni modo sigue valiendo");
  assert.equal(valida({ assetIds: ["a1"], proporciones: ["cuadrada", "retrato"], modo: "regular" }), true);

  // Ni una proporción ni un modo fuera de la lista: el documento no escribe CSS.
  assert.equal(valida({ assetIds: ["a1"], proporciones: ["panoramica"] }), false);
  assert.equal(valida({ assetIds: ["a1"], proporciones: ["APAIXADA"] }), false);
  assert.equal(valida({ assetIds: ["a1"], proporciones: [1] }), false);
  assert.equal(valida({ assetIds: ["a1"], modo: "masonry" }), false);
  assert.equal(valida({ assetIds: ["a1"], modo: "" }), false);
});

test("las proporciones llevan el mismo tope que las fotos: 24", () => {
  const veinticuatro = Array.from({ length: 24 }, () => "cuadrada");
  const valida = (proporciones) =>
    sectionSchema.safeParse({ id: "s1", type: "gallery", props: { assetIds: veinticuatro, proporciones } }).success;

  assert.equal(valida(veinticuatro), true, "24 proporciones son válidas");
  assert.equal(valida([...veinticuatro, "retrato"]), false, "25 no: no hay foto 25");
});

// ---------------------------------------------------------------------------
// 2. La proporción va por índice de la foto
// ---------------------------------------------------------------------------

test("cada foto lleva su proporción, en el orden de assetIds", () => {
  const out = html(
    { id: "s1", type: "gallery", props: { assetIds: ["a1", "a2", "a3"], proporciones: ["apaisada", "retrato", "cuadrada"] } },
    { resolveAsset: resolver },
  );
  assert.deepEqual(
    imagenes(out).map((tag) => atributo(tag, "class")),
    ["gallery__img--apaisada", "gallery__img--retrato", "gallery__img--cuadrada"],
  );
});

test("lo que no está en la lista no pone clase: la foto se queda con la de la variante", () => {
  const out = html(
    { id: "s1", type: "gallery", props: { assetIds: ["a1", "a2", "a3"], proporciones: ["apaisada", "panoramica", 42] } },
    { resolveAsset: resolver },
  );
  const clases = imagenes(out).map((tag) => atributo(tag, "class"));
  assert.equal(clases[0], "gallery__img--apaisada");
  assert.equal(clases[1], undefined, "un valor fuera de la lista no inventa clase");
  assert.equal(clases[2], undefined, "ni un valor que no es cadena");
});

test("menos proporciones que fotos: las que faltan se quedan sin clase", () => {
  const out = html(
    { id: "s1", type: "gallery", props: { assetIds: ["a1", "a2", "a3"], proporciones: ["retrato"] } },
    { resolveAsset: resolver },
  );
  const clases = imagenes(out).map((tag) => atributo(tag, "class"));
  assert.equal(clases[0], "gallery__img--retrato");
  assert.deepEqual(clases.slice(1), [undefined, undefined]);
});

test("un id huérfano no desplaza las proporciones de las siguientes fotos", () => {
  // `proporciones` está alineado con `assetIds`, no con las fotos que resuelven:
  // si el índice se tomara de la lista ya filtrada, la tercera foto saldría
  // «apaisada» cuando se pidió «cuadrada».
  const out = html(
    { id: "s1", type: "gallery", props: { assetIds: ["a1", "fantasma", "a3"], proporciones: ["retrato", "apaisada", "cuadrada"] } },
    { resolveAsset: resolver },
  );
  const clases = imagenes(out).map((tag) => atributo(tag, "class"));
  assert.deepEqual(clases, ["gallery__img--retrato", "gallery__img--cuadrada"]);
});

// ---------------------------------------------------------------------------
// 3. El modo del bloque, y por qué manda sobre la variante
// ---------------------------------------------------------------------------

test("el modo del bloque decide la rejilla: mosaico y regular", () => {
  const con = (modo, variant) =>
    claseDeLaGaleria(html({ id: "s1", type: "gallery", variant, props: { assetIds: ["a1"], modo } }, { resolveAsset: resolver }));
  assert.equal(con("mosaico", undefined), "gallery gallery--mosaic");
  assert.equal(con("regular", undefined), "gallery gallery--grid");
  // El modo manda: pedir mosaico y variante `wide` a la vez son dos decisiones
  // sobre lo mismo, y la explícita gana. Nunca salen las dos clases juntas.
  assert.equal(con("mosaico", "wide"), "gallery gallery--mosaic");
  assert.equal(con("regular", "wide"), "gallery gallery--grid");
});

test("sin modo, la variante sigue decidiendo", () => {
  const con = (variant) => claseDeLaGaleria(html({ id: "s1", type: "gallery", variant, props: { assetIds: ["a1"] } }, { resolveAsset: resolver }));
  assert.equal(con(undefined), "gallery gallery--grid");
  assert.equal(con("mosaic"), "gallery gallery--mosaic");
  assert.equal(con("masonry"), "gallery gallery--masonry");
  assert.equal(con("wide"), "gallery gallery--wide");
});

test("ni la variante ni el modo del documento entran literales en el class", () => {
  // El defecto que cierra esta prueba: antes la clase era
  // `gallery--${variant}` y un valor suelto se convertía en atributos del HTML.
  const sucio = 'mosaic" onmouseover="alert(1)';
  const out = html({ id: "s1", type: "gallery", variant: sucio, props: { assetIds: ["a1"], modo: sucio } }, { resolveAsset: resolver });
  assert.equal(claseDeLaGaleria(out), "gallery gallery--grid", "un valor fuera de las dos listas cae a la rejilla uniforme");
  assert.equal(out.includes("onmouseover"), false);
});

// ---------------------------------------------------------------------------
// 4. La clase que dice `claseDeSeccion` es la que sale en el HTML
// ---------------------------------------------------------------------------

test("la clase declarada es la pintada, con modo y sin él", () => {
  const casos = [
    { variant: undefined, modo: undefined },
    { variant: "grid", modo: undefined },
    { variant: "mosaic", modo: undefined },
    { variant: "masonry", modo: undefined },
    { variant: "wide", modo: undefined },
    { variant: undefined, modo: "mosaico" },
    { variant: undefined, modo: "regular" },
    { variant: "wide", modo: "mosaico" },
    { variant: "inventada", modo: undefined },
    { variant: undefined, modo: "inventado" },
  ];
  for (const caso of casos) {
    const props = { assetIds: ["a1"], ...(caso.modo === undefined ? {} : { modo: caso.modo }) };
    const section = { id: "s1", type: "gallery", ...(caso.variant === undefined ? {} : { variant: caso.variant }), props };
    const etiqueta = `variant=${caso.variant ?? "—"} modo=${caso.modo ?? "—"}`;
    assert.equal(claseDeLaGaleria(html(section, { resolveAsset: resolver })), claseDeSeccion(section), `el plan y el HTML discrepan en ${etiqueta}`);
  }
});

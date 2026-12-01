import { test } from "node:test";
import assert from "node:assert/strict";

import { themeCss } from "../dist/index.js";
import { especificidad, estilosDe, reglasDe } from "./cascada.mjs";

// T-043a FASE 2: EL VÍDEO EN LA HOJA, Y «REDUCIR MOVIMIENTO».
//
// POR QUÉ ESTA PRUEBA EXISTE: aquí se mide la hoja que `themeCss` emite de
// verdad, no una copia. Lo que hay que defender es doble:
//   1) el vídeo se encuadra como la foto (misma caja, mismo radio), para que la
//      sección no cambie de forma según lleve vídeo o foto;
//   2) con «reducir movimiento» NO queda movimiento: el vídeo se detiene y manda
//      una imagen de respaldo visible. Y si esa imagen no existe, el vídeo NO se
//      esconde, porque esconderlo dejaría la sección en blanco.
//
// La cascada se resuelve con `estilosDe` (especificidad primero, orden después):
// comprobar «la última regla que case» pasaría con un defecto de especificidad
// puesto, que es justo lo que se escapó en la fase 1 con el radio de la foto.

const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

const REDUCIDO = "(prefers-reduced-motion:reduce)";
const REGLAS = reglasDe(themeCss(TEMA, 0));
const VIDEO = { tag: "video", ancestro: { tag: "section", clases: ["image"] } };
const RESPALDO = { tag: "img", clases: ["image__respaldo"], ancestro: { tag: "section", clases: ["image"] } };

// ---------------------------------------------------------------------------
// 1. El vídeo se encuadra como la foto
// ---------------------------------------------------------------------------

test("el vídeo de la foto suelta se mide como la foto, sin desbordar", () => {
  const e = estilosDe(REGLAS, VIDEO, "");
  assert.equal(e.get("width"), "100%");
  assert.equal(e.get("display"), "block");
  assert.equal(e.get("height"), "auto");
  assert.equal(e.get("max-height"), "70vh");
  assert.ok(e.get("border-radius") !== undefined, "mismo radio que la foto");
});

// ---------------------------------------------------------------------------
// 2. Sin «reducir movimiento»: vídeo a la vista, respaldo guardado
// ---------------------------------------------------------------------------

test("sin «reducir movimiento» se ve el vídeo y no el respaldo", () => {
  assert.equal(estilosDe(REGLAS, VIDEO, "").get("display"), "block");
  // `.image img` da display:block a cualquier img de la sección; el respaldo
  // tiene que ganarle por especificidad, no por orden.
  assert.equal(estilosDe(REGLAS, RESPALDO, "").get("display"), "none");
});

// ---------------------------------------------------------------------------
// 3. Con «reducir movimiento»: ni animación ni movimiento
// ---------------------------------------------------------------------------

test("con «reducir movimiento» el vídeo se detiene", () => {
  const e = estilosDe(REGLAS, VIDEO, REDUCIDO);
  assert.equal(e.get("animation"), "none");
  assert.equal(e.get("transition"), "none");
});

test("con «reducir movimiento» y respaldo, manda la imagen quieta", () => {
  // El respaldo se destapa: es la imagen de respaldo visible que pide la orden.
  assert.equal(estilosDe(REGLAS, RESPALDO, REDUCIDO).get("display"), "block");
  // El vídeo se esconde EN LA MISMA condición: la regla que lo esconde tiene que
  // depender de que exista el respaldo. Se mira el selector, no la cascada,
  // porque la mini-cascada de `cascada.mjs` no evalúa `:has()` —que el respaldo
  // esté debajo es un hecho del marcado, y eso lo fija
  // `packages/ui-components/test/video.test.mjs`—.
  const esconden = REGLAS.filter(
    (r) => r.media === REDUCIDO && /(^|[\s,])video/.test(r.selector) && r.decls.some((d) => d.prop === "display" && d.valor === "none"),
  );
  assert.equal(esconden.length, 1, "una sola regla esconde el vídeo");
  assert.match(esconden[0].selector, /:has\(>\s*\.image__respaldo\)/, "y solo cuando hay imagen de respaldo");
});

test("la imagen de respaldo no se anima ni se mueve con el vídeo parado", () => {
  const e = estilosDe(REGLAS, RESPALDO, REDUCIDO);
  assert.equal(e.get("animation"), "none");
});

// El vídeo lleva `autoplay`: se mueve solo desde el primer fotograma. El CSS no
// puede oír ese atributo, así que lo único que lo para con «reducir movimiento»
// es la regla que lo esconde. Dos guardas para que siga siendo verdad:
//   a) nada lo esconde FUERA de `prefers-reduced-motion` (un fondo que
//      desaparece es una sección en blanco);
//   b) la regla que lo para no se condiciona a atributos —si dependiera de
//      `[controls]` o de un `autoplay` que ahora siempre está, la condición se
//      cumpliría siempre y el vídeo seguiría corriendo.
test("con autoplay, nada esconde el vídeo fuera de «reducir movimiento»", () => {
  const esconden = REGLAS.filter(
    (r) => r.media !== REDUCIDO && /(^|[\s,>])video(?![\w-])/.test(r.selector) && r.decls.some((d) => d.prop === "display" && d.valor === "none"),
  );
  assert.deepEqual(esconden.map((r) => r.selector), [], "el fondo tiene que verse sin preferencia de movimiento");
});

test("la regla que para el autoplay no depende de atributos del <video>", () => {
  const esconden = REGLAS.filter(
    (r) => r.media === REDUCIDO && /(^|[\s,>])video(?![\w-])/.test(r.selector) && r.decls.some((d) => d.prop === "display" && d.valor === "none"),
  );
  assert.equal(esconden.length, 1);
  assert.doesNotMatch(esconden[0].selector, /\[/, "nada de [autoplay] ni [controls]: la condición es la preferencia, no el atributo");
  // `animation:none` no detiene un vídeo que se reproduce; lo que lo detiene de
  // verdad es sacarlo del render. El respaldo es quien ocupa su hueco.
  assert.equal(estilosDe(REGLAS, RESPALDO, REDUCIDO).get("display"), "block");
});

// ---------------------------------------------------------------------------
// 4. La fase 1 sigue intacta
// ---------------------------------------------------------------------------

test("las reglas nuevas no tocan las variantes ni la cascada de la fase 1", () => {
  const nuevas = REGLAS.filter((r) => /video|image__respaldo/.test(r.selector));
  assert.ok(nuevas.length >= 4, "hay reglas de vídeo y de respaldo");
  for (const r of nuevas) {
    assert.doesNotMatch(r.selector, /sangre|mascara/, r.selector);
  }
});

// ---------------------------------------------------------------------------
// 5. La variante de la fase 1 NO destapa el respaldo
// ---------------------------------------------------------------------------
//
// EL DEFECTO: `.image .image__respaldo{display:none}` es (0,2,0) y
// `.image.image--sangre img{...display:block}` es (0,2,1). Con `sangre` + vídeo
// ganaba la variante por especificidad, así que el respaldo se veía SIEMPRE y la
// sección apilaba vídeo y foto. La fase 1 está aprobada y no se toca: sube la
// regla del respaldo, no baja la de la variante.

/** El respaldo cuando la sección lleva la variante `clase`. */
const conVariante = (clase) => ({
  tag: "img",
  clases: ["image__respaldo"],
  ancestro: { tag: "section", clases: ["image", ...(clase === "" ? [] : [clase])] },
});

/** El vídeo de la misma sección. */
const videoConVariante = (clase) => ({
  tag: "video",
  ancestro: { tag: "section", clases: ["image", ...(clase === "" ? [] : [clase])] },
});

test("sangre con vídeo, sin «reducir movimiento»: el respaldo queda OCULTO", () => {
  const e = estilosDe(REGLAS, conVariante("image--sangre"), "");
  assert.equal(e.get("display"), "none", "vídeo y foto apilados: el respaldo no puede verse");
  // Y no por orden: la regla que lo esconde gana a la variante en especificidad.
  const oculta = REGLAS.filter(
    (r) => r.media === "" && r.decls.some((d) => d.prop === "display" && d.valor === "none") && /image__respaldo/.test(r.selector),
  ).at(-1);
  assert.ok(oculta !== undefined, "ya no hay regla que esconda el respaldo");
  // (0,3,0) frente a (0,2,1) de `.image.image--sangre img`.
  assert.deepEqual(especificidad(oculta.selector), [0, 3, 0], oculta.selector);
  assert.ok(especificidad(oculta.selector)[1] > especificidad(".image.image--sangre img")[1], "la variante gana otra vez");
  // La variante no se ha tocado: sigue siendo (0,2,1) y con su display.
  assert.deepEqual(especificidad(".image.image--sangre img"), [0, 2, 1]);
  assert.equal(estilosDe(REGLAS, videoConVariante("image--sangre"), "").get("display"), "block");
});

test("sangre con «reducir movimiento»: el respaldo se destapa", () => {
  const e = estilosDe(REGLAS, conVariante("image--sangre"), REDUCIDO);
  assert.equal(e.get("display"), "block", "el respaldo tiene que ganar con la preferencia puesta");
  // La regla del guardián gana a la de ocultar: misma especificidad o más, y
  // más abajo en la hoja. Se miran las dos reglas, no solo el resultado.
  const destapa = REGLAS.filter(
    (r) => r.media === REDUCIDO && r.decls.some((d) => d.prop === "display" && d.valor === "block") && /image__respaldo/.test(r.selector),
  ).at(-1);
  const oculta = REGLAS.filter(
    (r) => r.media === "" && r.decls.some((d) => d.prop === "display" && d.valor === "none") && /image__respaldo/.test(r.selector),
  ).at(-1);
  assert.ok(destapa !== undefined && oculta !== undefined, "faltan las dos reglas del respaldo");
  assert.ok(destapa.orden > oculta.orden, "la del guardián tiene que ir después");
  assert.ok(
    especificidad(destapa.selector)[1] >= especificidad(oculta.selector)[1],
    `el guardián (${destapa.selector}) no puede ser más débil que la ocultación (${oculta.selector})`,
  );
  assert.equal(estilosDe(REGLAS, conVariante("image--sangre"), REDUCIDO).get("animation"), "none");
});

test("mascara se comporta igual que sangre: respaldo oculto y, con la preferencia, visible", () => {
  assert.equal(estilosDe(REGLAS, conVariante("image--mascara"), "").get("display"), "none", "la máscara no puede destapar el respaldo");
  assert.equal(estilosDe(REGLAS, conVariante("image--mascara"), REDUCIDO).get("display"), "block", "con la preferencia se destapa");
  // La máscara sigue con su disolución y el sujeto sigue siendo (0,2,1).
  const mascara = REGLAS.filter((r) => r.selector === ".image.image--mascara img").at(-1);
  assert.ok(mascara !== undefined, "la fase 1 se ha tocado");
  assert.match(mascara.decls.map((d) => `${d.prop}:${d.valor}`).join(";"), /mask-image:linear-gradient/, "la máscara pierde su degradado");
});

test("la imagen sin vídeo sigue intacta: la foto de siempre, sin respaldo de por medio", () => {
  const foto = { tag: "img", ancestro: { tag: "section", clases: ["image"] } };
  const e = estilosDe(REGLAS, foto, "");
  assert.equal(e.get("display"), "block", "la foto suelta se sigue viendo");
  assert.equal(e.get("width"), "100%");
  assert.equal(e.get("max-height"), "70vh");
  // Sin vídeo ni respaldo, la regla del respaldo no cambia nada: la foto se ve.
  assert.equal(estilosDe(REGLAS, conVariante(""), "").get("display"), "none", "el respaldo del marcado sigue oculto");
});

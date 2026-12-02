import { test } from "node:test";
import assert from "node:assert/strict";

import { renderPage, themeCss } from "../dist/index.js";
import { especificidad, estilosDe, reglasDe } from "./cascada.mjs";

// T-043a FASE 3: PROPORCIONES Y MOSAICO EN LA HOJA, MEDIDOS CON LA CASCADA.
//
// POR QUÉ ESTA PRUEBA EXISTE: las clases de proporción (`gallery__img--retrato` y
// compañía) tienen que GANAR en la cascada, no solo estar escritas. La galería ya
// reparte la primera foto con dos reglas de (0,2,1) dentro de la media query de
// 720 px —`.gallery img:first-child` y `.gallery--mosaic img:first-child`—, así
// que una proporción escrita a (0,1,1) se quedaría sin pintar justo en la foto
// que más se ve. Se resuelve la cascada de verdad (especificidad primero, orden
// después), como en `video-css.test.mjs`; comprobar «la primera regla que case»
// pasaría con el defecto puesto.
//
// LA SEGUNDA MITAD es la que ordena el Arquitecto: galería, dirección de arte y
// una sección `image` con vídeo en la MISMA hoja. La fase 1 dejó
// `.image.image--sangre img` en (0,2,1) y el respaldo del vídeo en (0,3,0); la
// fase 2 dejó el marco del vídeo. Nada de eso puede moverse al añadir la galería.

/** Tema del catálogo, sin dirección: lo que hay publicado. */
const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

/** Dirección completa y válida para el esquema (misma que usa la fase 1). */
const DIRECCION = {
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

const TEMA_CON_DIRECCION = { ...TEMA, direccion: DIRECCION };

/** La hoja que se publica, con y sin dirección. */
const CSS = themeCss(TEMA_CON_DIRECCION);
const CSS_SIN = themeCss(TEMA);
const REGLAS = reglasDe(CSS);
const REGLAS_SIN = reglasDe(CSS_SIN);

const GALERIA = (clases) => ({ tag: "section", clases: ["gallery", ...clases] });

/** Variables del `:root` emitido (`--gap`, `--radio-foto`...). */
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

// ---------------------------------------------------------------------------
// 1. Cada proporción tiene su caja y no deforma la foto
// ---------------------------------------------------------------------------

const PROPORCIONES = [
  ["gallery__img--apaisada", "3/2"],
  ["gallery__img--cuadrada", "1"],
  ["gallery__img--retrato", "3/4"],
];

test("las tres proporciones están en la hoja y cada una fija su aspect-ratio", () => {
  for (const [clase, ratio] of PROPORCIONES) {
    const e = estilosDe(REGLAS, { tag: "img", clases: [clase], ancestro: GALERIA(["gallery--grid"]) });
    assert.equal(e.get("aspect-ratio"), ratio, `${clase} no fija ${ratio}`);
    // El recorte lo hace `cover`: sin él, aspect-ratio estira la foto y la
    // proporción pedida se convierte en una deformación.
    assert.equal(e.get("object-fit"), "cover", `${clase} se queda sin object-fit:cover`);
    assert.equal(e.get("width"), "100%");
    assert.equal(e.get("height"), "100%");
  }
});

test("sin clase de proporción manda la variante, como antes de esta fase", () => {
  // Control: la prueba mide algo. La foto sin clase conserva la proporción que
  // ya pedía la variante (`masonry` 3/4, `wide` 21/9) y la de la rejilla, 1.
  const con = (clasesDeLaGaleria) => {
    const e = estilosDe(REGLAS_SIN, { tag: "img", ancestro: GALERIA(clasesDeLaGaleria) });
    return e.get("aspect-ratio");
  };
  assert.equal(con(["gallery--masonry"]), "3/4");
  assert.equal(con(["gallery--wide"]), "21/9");
  assert.equal(con([]), "1");
});

// ---------------------------------------------------------------------------
// 2. La proporción pedida gana a la pieza grande del mosaico
// ---------------------------------------------------------------------------

test("con «retrato» pedido, la pieza grande del mosaico sigue siendo retrato", () => {
  // La media query de escritorio reparte la primera foto con dos reglas de
  // (0,2,1): `.gallery--mosaic img:first-child` (aspect-ratio 1) y
  // `.gallery img:first-child` (2/1). Las dos casan con esta foto.
  const sujeto = { tag: "img", clases: ["gallery__img--retrato"], ancestro: GALERIA(["gallery--mosaic"]) };
  const e = estilosDe(REGLAS, sujeto, "(min-width:720px)");
  assert.equal(e.get("aspect-ratio"), "3/4", "la proporción del documento pierde contra la pieza grande");
  // Y el sitio de la pieza grande se respeta: se le cambia el alto, no la rejilla.
  assert.equal(e.get("grid-column"), "span 2");
  assert.equal(e.get("grid-row"), "span 2");
});

test("control: sin proporción, esa misma pieza grande mide lo que mide hoy", () => {
  const e = estilosDe(REGLAS_SIN, { tag: "img", ancestro: GALERIA(["gallery--mosaic"]) }, "(min-width:720px)");
  assert.equal(e.get("aspect-ratio"), "2/1", "la prueba no está midiendo la cascada real de la galería");
});

test("la especificidad de la proporción supera a la de la pieza grande", () => {
  const regla = REGLAS.filter((r) => r.selector === ".gallery img.gallery__img--retrato.gallery__img--retrato").at(-1);
  assert.ok(regla !== undefined, "falta la regla de la proporción retrato");
  const primera = REGLAS.filter((r) => r.selector === ".gallery img:first-child").at(-1);
  assert.ok(primera !== undefined, "falta la regla de la pieza grande");
  // (0,3,1) frente a (0,2,1): gana sin depender del orden de la hoja.
  assert.deepEqual(especificidad(regla.selector), [0, 3, 1]);
  assert.deepEqual(especificidad(primera.selector), [0, 2, 1]);
});

// ---------------------------------------------------------------------------
// 3. El mosaico tiene sus huecos y sus tamaños
// ---------------------------------------------------------------------------

test("el mosaico declara huecos y tamaños propios, distintos de la rejilla uniforme", () => {
  const mosaico = estilosDe(REGLAS_SIN, GALERIA(["gallery--mosaic"]));
  const uniforme = estilosDe(REGLAS_SIN, GALERIA(["gallery--grid"]));

  assert.match(mosaico.get("grid-template-columns"), /repeat\(auto-fill,minmax\(min\(200px,100%\),1fr\)\)/);
  assert.equal(mosaico.get("grid-auto-rows"), "minmax(140px,auto)", "el mosaico necesita un suelo de fila");

  // Multiplo de `--gap` escrito como `calc(<n>px * <factor>)`, ya con el token
  // del tema sustituido. Si el hueco cambiara de forma, esto se rompe en vez de
  // dar un número inventado.
  const hueco = (e) => {
    const m = /^calc\(([\d.]+)px \* ([\d.]+)\)$/.exec(e.get("gap") ?? "");
    return m === null ? undefined : Number(m[1]) * Number(m[2]);
  };
  const huecoMosaico = hueco(mosaico);
  const huecoUniforme = hueco(uniforme);
  assert.ok(huecoMosaico !== undefined && huecoUniforme !== undefined, "no se pudo leer el hueco");
  assert.ok(huecoMosaico > huecoUniforme, `el mosaico hereda el hueco apretado de la rejilla: ${huecoMosaico} vs ${huecoUniforme}`);
});

test("en móvil el mosaico sigue en una columna y sin span de dos", () => {
  const seccion = estilosDe(REGLAS_SIN, GALERIA(["gallery--mosaic"]), "(max-width:719px)");
  assert.equal(seccion.get("grid-template-columns"), "1fr");
  const foto = estilosDe(REGLAS_SIN, { tag: "img", ancestro: GALERIA(["gallery--mosaic"]) }, "(max-width:719px)");
  assert.equal(foto.get("grid-column"), "span 1");
});

// ---------------------------------------------------------------------------
// 4. La cascada real: galería + dirección de arte + foto con vídeo
// ---------------------------------------------------------------------------

const ASSETS = {
  a1: { src: "/a/1.webp", alt: "Uno" },
  a2: { src: "/a/2.webp", alt: "Dos" },
  a3: { src: "/a/3.webp", alt: "Tres" },
  v1: { src: "/v/1.mp4", alt: "Vídeo" },
  p1: { src: "/p/1.webp", alt: "Póster" },
};
const resolverAsset = (id) => ASSETS[id];

const DOC = {
  schemaVersion: 1,
  meta: { name: "Galería", lang: "es" },
  design: { brief: "", idea: "Prueba de galería", presetId: "editorial", planVersion: 2, dials: { variance: 4, motion: 2, density: 4 } },
  theme: TEMA_CON_DIRECCION,
  assets: [{ id: "a1" }, { id: "a2" }, { id: "a3" }, { id: "v1" }, { id: "p1" }],
  pages: [
    {
      id: "p1",
      slug: "/",
      seo: { title: "Galería", description: "Prueba de proporciones y mosaico.", noindex: true },
      sections: [
        {
          id: "s_gal",
          type: "gallery",
          props: { assetIds: ["a1", "a2", "a3"], proporciones: ["apaisada", "retrato", "cuadrada"], modo: "mosaico" },
        },
        { id: "s_img", type: "image", variant: "sangre", props: { assetId: "p1", video: "v1", poster: "p1" } },
      ],
    },
  ],
};

const HTML = renderPage(DOC, "p1", resolverAsset);
/** La hoja que viaja dentro de la página, no una copia: es la que se publica. */
const CSS_DE_LA_PAGINA = /<style>([\s\S]*?)<\/style>/.exec(HTML)?.[1] ?? "";
const REGLAS_DE_LA_PAGINA = reglasDe(CSS_DE_LA_PAGINA);

test("el documento pinta la galería y la foto con vídeo en la misma página", () => {
  // Control de la prueba entera: sin estas tres cosas el resto no mide nada.
  assert.match(HTML, /<section class="gallery gallery--mosaic"/, "la galería no sale en mosaico");
  assert.match(HTML, /<section class="image image--sangre"/, "la foto con vídeo no sale a sangre");
  assert.match(HTML, /<video[^>]*src="\/v\/1\.mp4"/, "no hay vídeo");
  assert.match(HTML, /class="image__respaldo"/, "no hay respaldo del vídeo");
  const clasesDeFoto = (HTML.match(/<img class="gallery__img[^"]*"/g) ?? []).map((t) => /class="([^"]*)"/.exec(t)[1]);
  assert.deepEqual(clasesDeFoto, ["gallery__img--apaisada", "gallery__img--retrato", "gallery__img--cuadrada"]);
});

test("cada clase que pide el HTML tiene regla en la hoja que se publica", () => {
  // Una clase sin regla detrás es un HTML que miente: el mismo defecto que dejó
  // las variantes de la fase 1 declaradas y sin CSS.
  for (const clase of ["gallery--mosaic", "gallery__img--apaisada", "gallery__img--retrato", "gallery__img--cuadrada"]) {
    assert.ok(
      REGLAS_DE_LA_PAGINA.some((r) => r.selector.includes(`.${clase}`)),
      `la clase ${clase} no tiene regla en la hoja emitida`,
    );
  }
});

test("con dirección de arte: la proporción y el radio del tema conviven", () => {
  const sujeto = { tag: "img", clases: ["gallery__img--retrato"], ancestro: GALERIA(["gallery--mosaic"]) };
  const e = estilosDe(REGLAS_DE_LA_PAGINA, sujeto, "(min-width:720px)");
  assert.equal(e.get("aspect-ratio"), "3/4", "la dirección no puede pisar la proporción pedida");
  assert.equal(e.get("object-fit"), "cover");
  // El radio lo sigue poniendo la dirección, y aquí se resuelve a píxeles.
  const radio = resolver(e.get("border-radius"), variablesDe(CSS_DE_LA_PAGINA));
  assert.ok(radio !== undefined && !/^0(px)?$/.test(radio), `la foto perdió el radio de la dirección: ${radio}`);
});

test("con dirección de arte: la foto a sangre y su respaldo siguen ganando", () => {
  // Fase 1, sin tocar: la variante sangra a 3/2, sin radio.
  const sangre = estilosDe(REGLAS_DE_LA_PAGINA, { tag: "img", ancestro: { tag: "section", clases: ["image", "image--sangre"] } });
  assert.equal(sangre.get("aspect-ratio"), "3/2");
  assert.equal(sangre.get("border-radius"), "0");
  // El respaldo del vídeo sigue escondido: (0,3,0) frente a (0,2,1) y (0,1,1).
  const respaldo = estilosDe(REGLAS_DE_LA_PAGINA, {
    tag: "img",
    clases: ["image__respaldo"],
    ancestro: { tag: "section", clases: ["image", "image--sangre"] },
  });
  assert.equal(respaldo.get("display"), "none", "el respaldo se ve sin reducir movimiento");
});

test("con dirección de arte: el vídeo se sigue encuadrando como la foto", () => {
  const video = estilosDe(REGLAS_DE_LA_PAGINA, { tag: "video", ancestro: { tag: "section", clases: ["image", "image--sangre"] } });
  assert.equal(video.get("width"), "100%");
  assert.equal(video.get("object-fit"), "cover");
  assert.equal(video.get("max-height"), "70vh");
});

test("los números de la cascada que dejaron las fases 1 y 2 no se mueven", () => {
  // Se congelan aquí porque son el motivo de que la proporción se escriba con la
  // clase repetida: si alguien las baja «para limpiar», esta prueba lo dice.
  assert.deepEqual(especificidad(".image.image--sangre img"), [0, 2, 1]);
  assert.deepEqual(especificidad(".image.image--mascara img"), [0, 2, 1]);
  assert.deepEqual(especificidad(".image .image__respaldo.image__respaldo"), [0, 3, 0]);
  assert.deepEqual(especificidad(".gallery img.gallery__img--retrato.gallery__img--retrato"), [0, 3, 1]);
});

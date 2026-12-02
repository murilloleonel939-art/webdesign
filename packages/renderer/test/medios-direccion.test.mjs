import { test } from "node:test";
import assert from "node:assert/strict";

import { renderPage } from "../dist/index.js";

// T-043a FASE 4 (T-043d): LA DIRECCIÓN DE ARTE MANDA EN LOS MEDIOS.
//
// POR QUÉ ESTA PRUEBA EXISTE: hasta hoy la variante de la foto suelta, el modo de
// la galería y la proporción de cada foto los decidía la plantilla o el
// documento. La dirección de arte ya describe la tipografía, el color y la
// forma, pero no decía nada de los medios, así que la composición de las fotos
// quedaba fuera de la decisión que sí gobierna todo lo demás.
//
// QUÉ SE EXIGE, Y POR QUÉ:
//   1. SIN BLOQUE DE MEDIOS NADA CAMBIA. Es la condición para poder desplegar
//      esto sin repintar los sitios ya publicados: el HTML tiene que ser el
//      mismo, byte a byte, que sin dirección.
//   2. LA DIRECCIÓN MANDA sobre la variante del documento (lo que el dueño o la
//      plantilla dejaron escrito) y sobre la ausencia de variante.
//   3. `ninguna` QUITA la variante: es una decisión, no un hueco.
//   4. LA GALERÍA respeta el modo y rellena las proporciones que faltan, pero no
//      pisa una proporción explícita (esa sí es del documento: foto a foto).
//   5. EL VETO DE VÍDEO no deja un `<video>` ni carga `site.js` para nada.

/** Tema del catálogo, sin dirección: lo que hay publicado. */
const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

/** Dirección mínima y válida para el esquema (la misma de la fase 3). */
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

const ASSETS = {
  a1: { src: "/a/1.webp", alt: "Uno" },
  a2: { src: "/a/2.webp", alt: "Dos" },
  a3: { src: "/a/3.webp", alt: "Tres" },
  v1: { src: "/v/1.mp4", alt: "Vídeo" },
  p1: { src: "/p/1.webp", alt: "Póster" },
};
const resolverAsset = (id) => ASSETS[id];

/**
 * Documento de prueba. `medios` es el bloque de la dirección; sin él, el
 * documento es el de la fase 3.
 */
function documento({ medios, imagenVariant, galeriaProps } = {}) {
  const direccion = medios === undefined ? DIRECCION : { ...DIRECCION, medios };
  const imagen = { id: "s_img", type: "image", props: { assetId: "p1", video: "v1", poster: "p1" } };
  if (imagenVariant !== undefined) imagen.variant = imagenVariant;
  return {
    schemaVersion: 1,
    meta: { name: "Medios", lang: "es" },
    design: { brief: "", idea: "Prueba de medios", presetId: "editorial", planVersion: 2, dials: { variance: 4, motion: 2, density: 4 } },
    theme: { ...TEMA, direccion },
    assets: [{ id: "a1" }, { id: "a2" }, { id: "a3" }, { id: "v1" }, { id: "p1" }],
    pages: [
      {
        id: "p1",
        slug: "/",
        seo: { title: "Medios", description: "Prueba de medios de la dirección.", noindex: true },
        sections: [
          { id: "s_gal", type: "gallery", props: galeriaProps ?? { assetIds: ["a1", "a2", "a3"], modo: "regular" } },
          imagen,
        ],
      },
    ],
  };
}

const HTML = (opciones) => renderPage(documento(opciones), "p1", resolverAsset);

/** La clase de la sección `image` tal como sale en el HTML. */
function claseDeImagen(html) {
  const m = /<section class="(image[^"]*)"/.exec(html);
  return m?.[1];
}

/** La clase de la sección `gallery` tal como sale en el HTML. */
function claseDeGaleria(html) {
  const m = /<section class="(gallery[^"]*)"/.exec(html);
  return m?.[1];
}

/** Las clases de las fotos de la galería, en orden. */
function clasesDeFotos(html) {
  const galeria = /<section class="gallery[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  return [...galeria.matchAll(/<img([^>]*)>/g)].map((m) => /class="([^"]*)"/.exec(m[1])?.[1]);
}

/** El cuerpo de la página, sin la hoja: el CSS sí cambia con la dirección. */
function cuerpo(html) {
  return /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
}

// ---------------------------------------------------------------------------
// 1. Sin bloque de medios, nada cambia
// ---------------------------------------------------------------------------

test("sin bloque de medios el HTML es el mismo que antes de esta fase", () => {
  // La condición para desplegar sin repintar lo publicado: ni una clase distinta.
  const conDireccion = HTML({});
  const sinDireccion = renderPage(
    { ...documento({}), theme: { ...TEMA } },
    "p1",
    resolverAsset,
  );
  // Se compara el CUERPO, no la hoja: el CSS sí cambia con la dirección, y eso
  // es de la fase 1. Lo que no puede cambiar es la composición de las secciones.
  assert.equal(cuerpo(conDireccion), cuerpo(sinDireccion));
  assert.equal(claseDeImagen(conDireccion), "image");
  assert.equal(claseDeGaleria(conDireccion), "gallery gallery--grid");
});

test("un bloque de medios vacío tampoco cambia nada", () => {
  assert.equal(HTML({ medios: {} }), HTML({}));
});

// ---------------------------------------------------------------------------
// 2. La variante de imagen de la dirección manda
// ---------------------------------------------------------------------------

test("la dirección manda sobre la variante del documento", () => {
  // El documento dice `mascara` (lo que dejó la plantilla) y la dirección pide
  // `sangre`: gana la dirección, sin que la sección pierda su vídeo.
  const html = HTML({ medios: { imagen: "sangre" }, imagenVariant: "mascara" });
  assert.equal(claseDeImagen(html), "image image--sangre");
  assert.match(html, /<video[^>]*src="\/v\/1\.mp4"/, "el veto de medios no era sobre el vídeo");
});

test("la dirección manda cuando el documento no trae variante", () => {
  // El caso de la plantilla: la sección sale sin variante y la dirección decide.
  assert.equal(claseDeImagen(HTML({ medios: { imagen: "mascara" } })), "image image--mascara");
});

test("`ninguna` es una decisión: quita la variante del documento", () => {
  const html = HTML({ medios: { imagen: "ninguna" }, imagenVariant: "sangre" });
  assert.equal(claseDeImagen(html), "image");
});

test("una variante de imagen fuera del enum del esquema no se puede guardar", () => {
  // La lista es cerrada: lo que no está en ella no llega al HTML. Aquí se
  // comprueba que `renderPage` rechaza el documento en vez de escribir la clase.
  const malo = documento({ medios: { imagen: "portada" } });
  assert.throws(() => renderPage(malo, "p1", resolverAsset), /invalid site document/);
});

// ---------------------------------------------------------------------------
// 3. Galería: modo y proporción dominante
// ---------------------------------------------------------------------------

test("el modo de la dirección manda sobre el del documento", () => {
  const html = HTML({ medios: { galeria: "mosaico" }, galeriaProps: { assetIds: ["a1", "a2", "a3"], modo: "regular" } });
  assert.equal(claseDeGaleria(html), "gallery gallery--mosaic");
});

test("el modo de la dirección manda también sobre la variante del documento", () => {
  const html = HTML({ medios: { galeria: "regular" }, galeriaProps: { assetIds: ["a1", "a2"], variant: "masonry" } });
  assert.equal(claseDeGaleria(html), "gallery gallery--grid");
});

test("la proporción dominante rellena los huecos y no pisa lo explícito", () => {
  // El documento dio la primera foto y dejó las otras dos sin proporción.
  const html = HTML({
    medios: { galeria: "regular", proporcion: "retrato" },
    galeriaProps: { assetIds: ["a1", "a2", "a3"], proporciones: ["cuadrada"], modo: "regular" },
  });
  assert.deepEqual(clasesDeFotos(html), ["gallery__img--cuadrada", "gallery__img--retrato", "gallery__img--retrato"]);
});

test("sin proporción en la dirección los huecos siguen como hoy", () => {
  const html = HTML({
    medios: { galeria: "regular" },
    galeriaProps: { assetIds: ["a1", "a2"], proporciones: ["cuadrada"], modo: "regular" },
  });
  assert.deepEqual(clasesDeFotos(html), ["gallery__img--cuadrada", undefined]);
});

// ---------------------------------------------------------------------------
// 4. Veto de vídeo
// ---------------------------------------------------------------------------

test("sin vídeo en la dirección el vídeo se cae y no se carga site.js para nada", () => {
  const html = HTML({ medios: { video: false } });
  assert.doesNotMatch(html, /<video[^>]*src=/, "sigue habiendo vídeo con el veto puesto");
  // El respaldo sin vídeo es la foto de siempre: la sección no se queda vacía.
  assert.match(html, /<img[^>]*src="\/p\/1\.webp"/);
  // `site.js` se carga por el vídeo de la foto suelta y por la galería; aquí la
  // galería no lleva visor, así que sin vídeo no queda nada que cargar.
  const soloFoto = documento({ medios: { video: false } });
  soloFoto.pages[0].sections = soloFoto.pages[0].sections.filter((s) => s.type === "image");
  const limpio = renderPage(soloFoto, "p1", resolverAsset);
  assert.doesNotMatch(limpio, /<script defer src="\/site\.js">/, "se carga site.js sin nada que hacer");
  assert.doesNotMatch(limpio, /script-src 'self'/, "la CSP abre el script sin necesidad");
});

test("con vídeo permitido la foto sigue llevando su vídeo y su respaldo", () => {
  const html = HTML({ medios: { video: true } });
  assert.match(html, /<video[^>]*src="\/v\/1\.mp4"/);
  assert.match(html, /class="image__respaldo"/);
});

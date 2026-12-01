import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { sectionSchema } from "@webdesign/site-schema";
import { renderSection } from "../dist/index.js";

// T-043a FASE 2: VÍDEO EN LA FOTO SUELTA.
//
// POR QUÉ ESTA PRUEBA EXISTE: la sección `image` solo sabía pintar una foto, y
// una sección nueva sin pruebas se queda a medias —ya pasó con las variantes de
// la fase 1, declaradas en el preset y sin regla detrás—. Aquí se fijan las
// cuatro situaciones que puede pedir un documento: vídeo con póster, vídeo sin
// póster (el póster se hereda de la foto), sin vídeo (el `<img>` de siempre) y
// el respaldo que enseña «reducir movimiento». El CSS de esa cuarta la mide
// `packages/renderer/test/video-css.test.mjs`; lo que se comprueba AQUÍ es que
// el respaldo existe en el marcado, porque una regla sin imagen detrás no
// enseña nada.
//
// El vídeo es FONDO DECORATIVO (decisión del Arquitecto): se reproduce solo,
// en silencio, en bucle, sin controles, no se enfoca y no se anuncia. Un
// `<video>` sin `autoplay` y sin `controls` no se mueve nunca.

const html = (section, opts) => renderToStaticMarkup(renderSection(section, opts));

const ASSETS = {
  a1: { src: "/a/1.webp", alt: "Foto" },
  v1: { src: "/v/1.mp4", alt: "Vídeo" },
  p1: { src: "/p/1.webp", alt: "Póster" },
};
const resolver = (id) => ASSETS[id];

const etiquetas = (out, tag) => out.match(new RegExp(`<${tag}[^>]*>`, "g")) ?? [];
const atributo = (tag, nombre) => {
  const m = new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag);
  return m === null ? undefined : m[1];
};

// ---------------------------------------------------------------------------
// 1. Vídeo con póster
// ---------------------------------------------------------------------------

test("vídeo con póster: fondo decorativo que se mueve solo, mudo, en bucle y sin controles", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v1", poster: "p1" } }, { resolveAsset: resolver });
  const [video] = etiquetas(out, "video");
  assert.ok(video !== undefined, "tiene que haber un <video>");
  assert.equal(atributo(video, "src"), "/v/1.mp4");
  assert.equal(atributo(video, "poster"), "/p/1.webp");
  assert.equal(atributo(video, "preload"), "metadata");
  // `autoplay`, `muted` y `loop` se escriben como atributo booleano vacío en el
  // HTML estático. El vídeo se reproduce solo porque es un FONDO: sin
  // `autoplay` y sin `controls` no se reproduciría nunca.
  assert.ok(/\sautoplay(=""|\s|>)/i.test(video), "autoplay: es un fondo, no un reproductor");
  assert.ok(/\smuted(=""|\s|>)/i.test(video), "muted: el autoplay solo vale en silencio");
  assert.ok(/\sloop(=""|\s|>)/i.test(video), "loop");
  assert.ok(/\splaysinline/i.test(video), "playsinline: en iOS no se abre a pantalla completa");
  // Adorno: ni reproductor ni parada de tabulación ni ruido para el lector.
  assert.equal(atributo(video, "controls"), undefined, "sin controls: no es un reproductor");
  assert.equal(atributo(video, "tabindex"), "-1", "no focusable");
  assert.equal(atributo(video, "aria-hidden"), "true", "fuera del árbol accesible");
});

test("autoplay y controls nunca coinciden: un vídeo con controles se quedaría sin el silencio", () => {
  for (const props of [
    { assetId: "a1", video: "v1", poster: "p1" },
    { assetId: "a1", video: "v1" },
    { video: "v1" },
  ]) {
    const [video] = etiquetas(html({ id: "s1", type: "image", props }, { resolveAsset: resolver }), "video");
    assert.ok(video !== undefined);
    assert.equal(atributo(video, "controls"), undefined, JSON.stringify(props));
    assert.ok(/\smuted(=""|\s|>)/i.test(video), "siempre mudo");
  }
});


test("el respaldo que «reducir movimiento» enseña es el póster", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v1", poster: "p1" } }, { resolveAsset: resolver });
  const imgs = etiquetas(out, "img");
  assert.equal(imgs.length, 1, "con vídeo no se pinta además la foto suelta");
  assert.equal(atributo(imgs[0], "class"), "image__respaldo");
  assert.equal(atributo(imgs[0], "src"), "/p/1.webp");
  // Sin `alt` en la sección, el respaldo usa el del póster: es la imagen que se
  // está viendo. Con `alt`, manda el de la sección, igual que en la foto suelta.
  assert.equal(atributo(imgs[0], "alt"), "Póster");
  assert.equal(atributo(imgs[0], "loading"), "lazy");
  const conAlt = html({ id: "s1", type: "image", props: { assetId: "a1", alt: "Fachada del local", video: "v1", poster: "p1" } }, { resolveAsset: resolver });
  assert.equal(atributo(etiquetas(conAlt, "img")[0], "alt"), "Fachada del local");
});

// ---------------------------------------------------------------------------
// 2. Vídeo sin póster
// ---------------------------------------------------------------------------

test("vídeo sin póster: el póster se hereda de la foto de la sección", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v1" } }, { resolveAsset: resolver });
  const [video] = etiquetas(out, "video");
  assert.ok(video !== undefined);
  // Sin póster propio, el primer fotograma es la foto que ya se veía ahí: un
  // rectángulo negro antes de arrancar no es aceptable.
  assert.equal(atributo(video, "poster"), "/a/1.webp");
  const imgs = etiquetas(out, "img");
  assert.equal(imgs.length, 1);
  assert.equal(atributo(imgs[0], "class"), "image__respaldo");
  assert.equal(atributo(imgs[0], "src"), "/a/1.webp");
});

test("el póster propio manda sobre la foto: no se hereda si ya hay uno que resuelve", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v1", poster: "p1" } }, { resolveAsset: resolver });
  assert.equal(atributo(etiquetas(out, "video")[0], "poster"), "/p/1.webp");
  assert.equal(atributo(etiquetas(out, "img")[0], "src"), "/p/1.webp");
});

test("vídeo sin póster ni foto: no hay `poster` ni respaldo, pero el vídeo se pinta igual", () => {
  const out = html({ id: "s1", type: "image", props: { video: "v1" } }, { resolveAsset: resolver });
  const [video] = etiquetas(out, "video");
  assert.equal(etiquetas(out, "video").length, 1);
  assert.equal(atributo(video, "poster"), undefined, "sin nada que heredar, el navegador pone el fotograma");
  // Sin nada que enseñar, no se inventa una imagen vacía: el respaldo no existe
  // y el CSS no esconde el vídeo.
  assert.equal(etiquetas(out, "img").length, 0);
});

// ---------------------------------------------------------------------------
// 3. Sin vídeo: el <img> de siempre
// ---------------------------------------------------------------------------

test("sin vídeo la sección sigue siendo la foto de siempre, sin respaldo", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1" } }, { resolveAsset: resolver });
  assert.equal(etiquetas(out, "video").length, 0);
  const imgs = etiquetas(out, "img");
  assert.equal(imgs.length, 1);
  assert.equal(atributo(imgs[0], "class"), undefined, "la foto de siempre no lleva clase");
  assert.equal(atributo(imgs[0], "src"), "/a/1.webp");
  assert.match(out, /class="image" data-section-id="s1"/);
});

test("sin vídeo y sin asset resuelto, la sección queda vacía como hoy", () => {
  assert.equal(etiquetas(html({ id: "s1", type: "image", props: { assetId: "a9" } }, { resolveAsset: resolver }), "img").length, 0);
  assert.equal(etiquetas(html({ id: "s1", type: "image", props: {} }, { resolveAsset: resolver }), "video").length, 0);
});

test("un vídeo sin resolver cae al <img> de siempre: nunca se inventa una ruta", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v9" } }, { resolveAsset: resolver });
  assert.equal(etiquetas(out, "video").length, 0);
  assert.equal(atributo(etiquetas(out, "img")[0], "src"), "/a/1.webp");
});

// ---------------------------------------------------------------------------
// 4. La clase de la sección no se construye a mano
// ---------------------------------------------------------------------------

test("la clase sigue saliendo de claseDeSeccion también con vídeo", () => {
  const out = html({ id: "s1", type: "image", variant: "sangre", props: { assetId: "a1", video: "v1" } }, { resolveAsset: resolver });
  assert.match(out, /^<section class="image image--sangre" data-section-id="s1">/);
  const raro = html({ id: "s1", type: "image", variant: "raro", props: { video: "v1" } }, { resolveAsset: resolver });
  assert.match(raro, /<section class="image" data-section-id="s1">/);
});

// ---------------------------------------------------------------------------
// 5. El esquema acepta los dos campos y no cualquier cosa
// ---------------------------------------------------------------------------

test("el esquema admite vídeo y póster opcionales con la forma de un assetId", () => {
  const base = { id: "s1", type: "image", props: { assetId: "a1", alt: "Foto" } };
  assert.equal(sectionSchema.safeParse(base).success, true);
  assert.equal(sectionSchema.safeParse({ ...base, props: { ...base.props, video: "v1", poster: "p1" } }).success, true);
  // Tipos: son cadenas, y un número no vale.
  assert.equal(sectionSchema.safeParse({ ...base, props: { assetId: "a1", video: 3 } }).success, false);
  assert.equal(sectionSchema.safeParse({ ...base, props: { assetId: "a1", poster: null } }).success, false);
  // El `alt` mantiene su longitud: el vídeo no relaja lo que ya había.
  assert.equal(sectionSchema.safeParse({ ...base, props: { assetId: "a1", alt: "x".repeat(201) } }).success, false);
  // Y el vídeo tampoco abre la puerta a claves que no existen.
  assert.equal(sectionSchema.safeParse({ ...base, props: { assetId: "a1", videoSrc: "/v.mp4" } }).success, true, "las claves desconocidas se descartan, como hoy");
});

// ---------------------------------------------------------------------------
// 6. Casos raros: nada de esto puede romper la sección
// ---------------------------------------------------------------------------

test("vídeo y póster vacíos o en blanco cuentan como ausentes", () => {
  for (const video of ["", "   "]) {
    const out = html({ id: "s1", type: "image", props: { assetId: "a1", video } }, { resolveAsset: resolver });
    assert.equal(etiquetas(out, "video").length, 0, `video=${JSON.stringify(video)}`);
    assert.equal(atributo(etiquetas(out, "img")[0], "src"), "/a/1.webp");
  }
  // Un póster vacío es «sin póster», así que se hereda la foto de la sección; lo
  // que no puede pasar es que el atributo salga con la cadena vacía.
  const conPosterVacio = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v1", poster: "" } }, { resolveAsset: resolver });
  assert.equal(atributo(etiquetas(conPosterVacio, "video")[0], "poster"), "/a/1.webp");
  // Y un póster huérfano (id que no resuelve) tampoco deja el atributo en blanco:
  // cae a la foto. Que ese id se denuncie es cosa del lint, no del render.
  const huerfano = html({ id: "s1", type: "image", props: { assetId: "a1", video: "v1", poster: "p9" } }, { resolveAsset: resolver });
  assert.equal(atributo(etiquetas(huerfano, "video")[0], "poster"), "/a/1.webp");
});

test("un vídeo con la forma equivocada no se pinta ni rompe el render", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1", video: 42, poster: {} } }, { resolveAsset: resolver });
  assert.equal(etiquetas(out, "video").length, 0);
  assert.equal(atributo(etiquetas(out, "img")[0], "src"), "/a/1.webp");
});

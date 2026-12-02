import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPage } from "../dist/index.js";

// T-043a — EL VÍDEO EN UNA PÁGINA COMPLETA, NO SUELTO.
//
// POR QUÉ ESTE TEST EXISTE. El vídeo de una sección `image` ya se probaba a
// nivel de `renderSection()` y de hoja de estilos, y las dos cosas pasaban.
// Ninguna prueba miraba el paso de página entera: `renderPage()` pinta cada
// sección y pasa el marcado por `htmlAttributeCase()`. Aquí se comprueba el
// HTML FINAL, el que se publica, y no el que devuelve el componente.
//
// CUIDADO AL BUSCAR EL TAG. El `<style>` del tema lleva comentarios que
// mencionan `<video autoplay>` y `<video>` como texto (theme-css.ts). Un
// `/<video\b[^>]*>/` sobre el HTML entero engancha ese comentario antes que el
// elemento real y hace creer que el vídeo sale recortado. Por eso se busca
// SOLO dentro del `<body>`: el comentario vive en el `<head>`.

const doc = () => ({
  schemaVersion: 1,
  meta: { name: "Taller Viñes", lang: "es" },
  design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 5, density: 5 } },
  theme: {
    colors: { ground: "#F4EFE6", ink: "#1B1B1B", accent: "#B3422B" },
    typography: { family: "Inter", scale: "s" },
    spacing: { margin: 24, sectionGap: 160 },
    radius: "square",
  },
  pages: [{
    id: "p_home", slug: "/", seo: { title: "Inicio", description: "desc", noindex: false },
    sections: [
      { id: "s_img", type: "image", props: { assetId: "a1", alt: "Fachada", video: "v1", poster: "p1" } },
    ],
  }],
  assets: [{ id: "a1", alt: "Fachada" }, { id: "v1", alt: "" }, { id: "p1", alt: "" }],
});

// Rutas fijas: aquí no se resuelve nada de verdad, solo se comprueba el marcado.
const RUTAS = {
  a1: { src: "/assets/site/foto/fachada.webp", alt: "Fachada" },
  v1: { src: "/assets/site/video/fachada.mp4", alt: "" },
  p1: { src: "/assets/site/poster/fachada.webp", alt: "" },
};
const resolveAsset = (id) => RUTAS[id];

test("renderPage pinta el <video> completo, con src, póster y booleanos sin =\"\"", () => {
  const html = renderPage(doc(), "p_home", resolveAsset);

  // Solo el cuerpo: el <head> tiene el <style> con comentarios que dicen
  // `<video autoplay>` y no son marcado.
  const bodyStart = html.indexOf("<body>");
  assert.notEqual(bodyStart, -1, "el documento tiene que traer <body>");
  const body = html.slice(bodyStart);

  const tags = [...body.matchAll(/<video\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(tags.length, 1, `la página lleva un solo <video>; veo ${JSON.stringify(tags)}`);
  const tag = tags[0];

  // El origen: sin `src` el vídeo no se carga.
  assert.match(tag, /\ssrc="\/assets\/site\/video\/fachada\.mp4"/, `video: veo "${tag}"`);
  // El póster: el primer fotograma no puede ser un rectángulo negro.
  assert.match(tag, /\sposter="\/assets\/site\/poster\/fachada\.webp"/, `poster: veo "${tag}"`);

  // Booleanos de verdad: `autoplay`, no `autoplay=""`.
  assert.match(tag, /\sautoplay(?=[\s>])/, `autoplay: veo "${tag}"`);
  assert.match(tag, /\smuted(?=[\s>])/, `muted: veo "${tag}"`);
  assert.match(tag, /\sloop(?=[\s>])/, `loop: veo "${tag}"`);
  assert.match(tag, /\splaysinline(?=[\s>])/, `playsinline: veo "${tag}"`);

  // Y los atributos con valor, tal cual.
  assert.match(tag, /\spreload="metadata"/, `preload: veo "${tag}"`);
  assert.match(tag, /\stabindex="-1"/, `tabindex: veo "${tag}"`);
  assert.match(tag, /\saria-hidden="true"/, `aria-hidden: veo "${tag}"`);

  // Es un fondo decorativo: no es un reproductor.
  assert.doesNotMatch(tag, /\scontrols(?=[\s>=])/, `controls: veo "${tag}"`);
});

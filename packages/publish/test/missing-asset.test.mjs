import { test } from "node:test";
import assert from "node:assert/strict";
import { publish } from "../dist/index.js";

// Un asset que no resuelve se publicaba como seccion vacia: el sitio salia con
// un hueco y nadie se enteraba. Ahora corta y dice cual falta.
const doc = {
  schemaVersion: 1,
  meta: { name: "Sitio", lang: "es" },
  design: { brief: "", idea: "", presetId: "p", dials: { variance: 3, motion: 2, density: 5 } },
  theme: {
    colors: { ground: "#ffffff", ink: "#111111", accent: "#0b5fff" },
    typography: { family: "Inter", scale: "normal" },
    spacing: { margin: 64, sectionGap: 72 }, radius: "rounded",
  },
  pages: [{
    id: "p_home", slug: "/", seo: { title: "Inicio", description: "d", noindex: true },
    sections: [{ id: "img-1", type: "image", props: { assetId: "A-1", alt: "foto" } }],
  }],
  assets: [{ id: "A-1", alt: "foto" }],
  // `own`: el dueño subio la imagen, asi que la licencia esta en regla y el
  // unico hallazgo que se prueba es el asset ausente.
};

test("no se publica un bloque de imagen cuyo fichero no existe", async () => {
  const r = await publish({}, { sitesRoot: "/tmp/nada", userId: "11111111-1111-4111-8111-111111111111", siteId: "33333333-3333-4333-8333-333333333333", doc, licensedAssetIds: ["A-1"] });
  assert.equal(r.ok, false);
  assert.equal(r.blocked, true);
  assert.ok(r.findings.some((f) => f.code === "MISSING_ASSET"), "debe decir que falta el asset");
});

// Con el asset resuelto ya no corta, asi que llega a la base: se le da un pool
// falso que no hace nada, porque lo unico que se comprueba es el hallazgo.
const poolFalso = {
  connect: async () => ({ query: async () => ({ rows: [] }), release() {} }),
};

test("con el asset resuelto no se queja", async () => {
  const r = await publish(poolFalso, {
    sitesRoot: "/tmp/nada", userId: "11111111-1111-4111-8111-111111111111", siteId: "33333333-3333-4333-8333-333333333333", doc,
    licensedAssetIds: ["A-1"],
    resolveAssetPath: (id) => (id === "A-1" ? "/assets/33333333-3333-4333-8333-333333333333/image/f.jpg" : undefined),
  });
  assert.equal(r.findings.some((f) => f.code === "MISSING_ASSET"), false);
});

// T-043a fase 2: el vídeo y el póster también son assets. Antes solo se miraban
// `assetId` y `assetIds`, así que una sección cuyo vídeo ya no estaba en el
// release se publicaba con la foto y nadie se enteraba: el reproductor caía en
// silencio al `<img>`. Que un `video` o un `poster` huérfano SÍ genere hallazgo
// es lo que se fija aquí, con el campo que lo referencia.
const docConVideo = {
  ...doc,
  pages: [{
    id: "p_home", slug: "/", seo: { title: "Inicio", description: "d", noindex: true },
    sections: [{ id: "img-1", type: "image", props: { assetId: "A-1", video: "V-9", poster: "P-9" } }],
  }],
  assets: [{ id: "A-1", alt: "foto" }, { id: "V-9", alt: "video" }, { id: "P-9", alt: "poster" }],
};

const publica = (resolveAssetPath, pool = {}) => publish(pool, {
  sitesRoot: "/tmp/nada", userId: "11111111-1111-4111-8111-111111111111", siteId: "33333333-3333-4333-8333-333333333333",
  doc: docConVideo, licensedAssetIds: ["A-1", "V-9", "P-9"], resolveAssetPath,
});

test("un vídeo huérfano genera MISSING_ASSET: no se cae en silencio a la foto", async () => {
  const r = await publica((id) => (id === "A-1" || id === "P-9" ? `/assets/33333333-3333-4333-8333-333333333333/image/${id}.webp` : undefined));
  assert.equal(r.ok, false);
  const video = r.findings.filter((f) => f.code === "MISSING_ASSET" && f.field === "video");
  assert.equal(video.length, 1, "el hallazgo tiene que decir que falta el vídeo");
  assert.equal(video[0].fixHint, "V-9", "y cuál es el asset que falta");
  assert.equal(r.findings.some((f) => f.field === "poster"), false, "el póster sí está: no se inventa un hallazgo");
});

test("un póster huérfano también genera MISSING_ASSET, con su propio campo", async () => {
  const r = await publica((id) => (id === "A-1" || id === "V-9" ? `/assets/33333333-3333-4333-8333-333333333333/image/${id}.webp` : undefined));
  const poster = r.findings.filter((f) => f.code === "MISSING_ASSET" && f.field === "poster");
  assert.equal(poster.length, 1);
  assert.equal(poster[0].fixHint, "P-9");
});

test("con el vídeo y el póster resueltos no hay hallazgo de asset", async () => {
  // Sin hallazgos no corta y llega a la base: pool falso, como en el caso de arriba.
  const r = await publica((id) => `/assets/33333333-3333-4333-8333-333333333333/image/${id}.webp`, poolFalso);
  assert.equal(r.findings.some((f) => f.code === "MISSING_ASSET"), false);
});

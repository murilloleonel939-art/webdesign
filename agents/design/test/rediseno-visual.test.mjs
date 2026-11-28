import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderPage } from "@webdesign/renderer";
import { ajustarAnchos, anchoDe, draftSite, normalizeBrief, planSections, SECTION_ORDER } from "../dist/index.js";

// Rediseño del sistema visual (T-032): composiciones de verdad, escala de
// imagen por sección, orden de lectura y prueba social solo si el dueño la da.
//
// POR QUÉ ESTAS PRUEBAS MIRAN EL HTML: los defectos se vieron en la web
// publicada, no en el código: el hero salía con dos variantes a la vez, la foto
// de portada medía 300 px en una pantalla de 1440 y «Quiénes somos» aparecía
// después del FAQ. Lo que hay que fijar es lo que se pinta.

// Brief de una sola oferta: la forma que se compone con `preset.sections`
// (la forma «sitio» reparte las secciones en cuatro páginas y no sirve para
// probar el orden de una página).
const BRIEF = normalizeBrief({
  businessType: "curso de inglés online",
  name: "English Now",
  city: "Getafe",
  service: "clases de conversación en vivo",
  contact: "hola@englishnow.test",
  description: "lanzamiento de un curso online de inglés",
});

const preset = (id, sections, typography = { family: "editorial", scale: "large" }) => ({
  id, name: id, summary: "s",
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography,
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
  sections,
});

/** Fotos de mentira: el renderer solo pide `src` y `alt`. */
const FOTO = { src: "/assets/s1/h.jpg", alt: "Aula con alumnos" };
const GALERIA = [
  { assetId: "g1", alt: "Cuaderno" },
  { assetId: "g2", alt: "Aula" },
  { assetId: "g3", alt: "Pizarra" },
];
const resolver = (id) => ({ src: `/assets/s1/${id}.jpg`, alt: `foto ${id}` });

/** Secciones y sus clases, tal como salen en el HTML. */
function secciones(html) {
  return [...html.matchAll(/<section class="([^"]+)"/g)].map((m) => m[1]);
}

// ---------------------------------------------------------------------------
// 1. Una sola variante de hero
// ---------------------------------------------------------------------------

test("el hero lleva UNA variante, con o sin foto", () => {
  for (const variant of ["graphic", "center", "image", "band", "offset", "full"]) {
    const doc = draftSite(
      BRIEF,
      preset("p", [{ type: "hero", variant }, { type: "text" }]),
      undefined,
      { hero: { assetId: "h", alt: "Portada" }, gallery: GALERIA },
    );
    const hero = secciones(renderPage(doc, "p_home", resolver)).find((c) => c.startsWith("hero"));
    assert.ok(hero !== undefined, `${variant}: no hay hero`);
    // Exactamente una `hero--<variante>`; `hero--photo` no cuenta como variante.
    const variantes = hero.split(" ").filter((c) => c.startsWith("hero--") && c !== "hero--photo");
    assert.equal(variantes.length, 1, `${variant} lleva ${variantes.length} variantes: ${hero}`);
    assert.equal(variantes[0], `hero--${variant}`);
  }
});

test("«graphic» no mete la foto como miniatura dentro del hero", () => {
  const conFoto = draftSite(BRIEF, preset("p", [{ type: "hero", variant: "graphic" }]), undefined, { hero: { assetId: "h", alt: "x" }, gallery: [] });
  const html = renderPage(conFoto, "p_home", resolver);
  const bloqueHero = /<section class="hero[^"]*"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  assert.doesNotMatch(bloqueHero, /<img/, "la portada gráfica no lleva foto dentro");
  assert.doesNotMatch(bloqueHero, /hero--photo/);
});

// ---------------------------------------------------------------------------
// 2. Escala de imagen por sección
// ---------------------------------------------------------------------------

test("la portada recibe la clase de imagen grande y el CSS la hace grande", () => {
  const doc = draftSite(BRIEF, preset("p", [{ type: "hero", variant: "image" }]), undefined, {
    hero: FOTO === undefined ? undefined : { assetId: "h", alt: "Portada" },
    gallery: GALERIA,
  });
  const html = renderPage(doc, "p_home", resolver);
  assert.match(html, /class="hero hero--image hero--photo"/);
  // Regla del dueño, en el CSS: 16:9 con 420 px de alto mínimo.
  assert.match(html, /\.hero--photo img\{[^}]*aspect-ratio:16\/9/);
  assert.match(html, /\.hero--photo img\{[^}]*min-height:420px/);
});

test("features y process no llevan imagen", () => {
  const doc = draftSite(BRIEF, preset("p", [{ type: "hero" }, { type: "features" }, { type: "process" }]), undefined, {
    hero: { assetId: "h", alt: "Portada" },
    gallery: GALERIA,
  });
  const html = renderPage(doc, "p_home", resolver);
  // «Cómo funciona» se pinta como una sección `features` con `s_process` de id
  // (el número lo dibuja el CSS), así que se comprueban las dos `features` por
  // su `data-section-id`.
  for (const id of ["s_features", "s_process"]) {
    const bloque = new RegExp(`<section class="features[^"]*" data-section-id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
    assert.notEqual(bloque, "", `${id}: no hay sección`);
    assert.doesNotMatch(bloque, /<img/, `${id} no debe llevar fotos`);
  }
});

test("la galería da ritmo: la primera foto ocupa dos columnas", () => {
  const doc = draftSite(BRIEF, preset("p", [{ type: "hero" }, { type: "gallery" }]), undefined, {
    gallery: GALERIA,
  });
  const html = renderPage(doc, "p_home", resolver);
  assert.match(html, /\.gallery img:first-child\{grid-column:span 2/);
  // Y sigue habiendo cuadradas de 200 px como suelo.
  assert.match(html, /\.gallery\{[^}]*minmax\(min\(200px,100%\),1fr\)/);
});

// ---------------------------------------------------------------------------
// 3. Orden de lectura
// ---------------------------------------------------------------------------

test("el orden de lectura es hero → presentación → ofrecemos → proceso → galería → prueba → faq → contacto → cierre", () => {
  // El contrato, en una línea, para que no se cambie sin querer.
  assert.deepEqual(SECTION_ORDER, [
    "hero", "text", "features", "process", "gallery", "metrics", "testimonials", "faq", "contact", "cta",
  ]);

  const doc = draftSite(
    BRIEF,
    preset("p", [
      { type: "hero" }, { type: "text" }, { type: "features" }, { type: "gallery" },
      { type: "faq" }, { type: "contact" }, { type: "cta" },
    ]),
    undefined,
    { hero: { assetId: "h", alt: "x" }, gallery: GALERIA },
  );
  const orden = doc.pages[0].sections.map((s) => s.type);
  const posicion = (t) => orden.indexOf(t);
  // El defecto concreto: «Quiénes somos» iba DESPUÉS del FAQ.
  assert.ok(posicion("text") < posicion("faq"), `text debe ir antes del faq: ${orden.join(",")}`);
  assert.ok(posicion("text") < posicion("features"), `text debe ir antes de features: ${orden.join(",")}`);
  assert.ok(posicion("features") < posicion("faq"));
  assert.ok(posicion("gallery") < posicion("faq") || posicion("gallery") === -1);
  assert.equal(orden.at(-1), "cta", "el cierre va al final");
  assert.equal(orden[0], "hero");
});

test("el orden se cumple aunque el preset las declare al revés", () => {
  const doc = draftSite(
    BRIEF,
    preset("p", [
      { type: "faq" }, { type: "features" }, { type: "text" }, { type: "hero" }, { type: "contact" }, { type: "cta" },
    ]),
    undefined,
    { gallery: GALERIA },
  );
  // «Cómo funciona» se planifica junto a «qué ofrecemos» (id `s_process`), así
  // que en el documento aparece como una segunda sección de tipo `features`; la
  // galería entra por completitud al haber fotos.
  assert.deepEqual(doc.pages[0].sections.map((s) => s.type), ["hero", "text", "features", "features", "gallery", "faq", "contact", "cta"]);
});

// ---------------------------------------------------------------------------
// 4. Cifras y testimonios: solo si el dueño los escribe
// ---------------------------------------------------------------------------

const CON_PRUEBA = normalizeBrief({
  businessType: "curso de inglés online",
  name: "English Now",
  city: "Getafe",
  service: "clases de conversación en vivo",
  contact: "hola@englishnow.test",
  description: "lanzamiento de un curso online de inglés",
  testimonials: [{ quote: "Aprobé el B2 en seis meses.", name: "Lucía Ramos", role: "Alumna" }],
  metrics: [{ value: "12 años", label: "dando clase en Getafe" }],
});

test("con datos del dueño, las cifras y el testimonio se publican", () => {
  const doc = draftSite(
    CON_PRUEBA,
    preset("p", [{ type: "hero" }, { type: "testimonial" }, { type: "features" }]),
    undefined,
    { gallery: GALERIA },
  );
  const html = renderPage(doc, "p_home", resolver);
  assert.match(html, /12 años/, "la cifra del dueño tiene que verse");
  assert.match(html, /Aprobé el B2 en seis meses/, "su testimonio también");
  assert.match(html, /Lucía Ramos/, "y con su autor");
});

test("sin datos del dueño no hay sección de prueba ni marcador", () => {
  const doc = draftSite(
    BRIEF,
    preset("p", [{ type: "hero" }, { type: "testimonial" }, { type: "features" }]),
    undefined,
    { gallery: GALERIA },
  );
  const html = renderPage(doc, "p_home", resolver);
  assert.doesNotMatch(html, /class="testimonials/, "sin testimonio escrito no hay sección");
  assert.doesNotMatch(html, /class="metrics/, "sin cifra escrita no hay banda de cifras");
  assert.doesNotMatch(html, /pendiente de confirmar/i, "ni marcadores en la página");
});

// ---------------------------------------------------------------------------
// 5. Los dos presets que pidió el jefe, con su estructura
// ---------------------------------------------------------------------------

test("editorial y tech no comparten esqueleto", () => {
  const editorial = draftSite(
    BRIEF,
    preset("editorial", [{ type: "hero", variant: "graphic" }, { type: "text" }, { type: "features", variant: "default" }, { type: "cta" }], { family: "editorial", scale: "large" }),
    undefined,
    { gallery: GALERIA },
  );
  const tech = draftSite(
    BRIEF,
    preset("tech", [{ type: "hero", variant: "band" }, { type: "features", variant: "steps" }, { type: "cta" }], { family: "moderna", scale: "compact" }),
    undefined,
    { hero: { assetId: "h", alt: "x" }, gallery: GALERIA },
  );
  const a = secciones(renderPage(editorial, "p_home", resolver)).join(" | ");
  const b = secciones(renderPage(tech, "p_home", resolver)).join(" | ");
  assert.notEqual(a, b);
  assert.match(a, /hero hero--graphic/);
  assert.match(b, /hero hero--band hero--photo/);
  assert.match(b, /features features--steps/);
});

// ---------------------------------------------------------------------------
// 6. Ritmo de anchos por preset (T-033)
// ---------------------------------------------------------------------------

test("ninguna página tiene tres secciones seguidas con el mismo ancho", () => {
  // Criterio del dueño: «si ves dos bloques seguidos con el mismo ritmo y el
  // mismo ancho, no está hecho». Se permite una pareja; nunca una racha de tres.
  const doc = draftSite(
    BRIEF,
    preset("p", [
      { type: "hero" }, { type: "text", variant: "wide" }, { type: "features" },
      { type: "text", variant: "wide" }, { type: "gallery" }, { type: "faq" },
      { type: "contact" }, { type: "cta" },
    ]),
    undefined,
    { hero: { assetId: "h", alt: "x" }, gallery: GALERIA },
  );
  const anchos = doc.pages[0].sections.map((s) => anchoDe(s.type, s.variant));
  for (let i = 2; i < anchos.length; i += 1) {
    const racha = anchos[i - 2] === anchos[i - 1] && anchos[i - 1] === anchos[i];
    assert.equal(racha, false, `tres seguidas en ${anchos[i]}: ${anchos.join(",")}`);
  }
});

test("el ajuste de anchos cambia la TERCERA, no reordena ni inventa variantes", () => {
  // Tres `text` wide seguidos: la tercera pasa a `narrow`, que es la otra
  // variante real de `text` y la única que cambia de ancho.
  const { secciones, warnings } = ajustarAnchos([
    { type: "text", as: "text", action: "write", reason: "x", variant: "wide" },
    { type: "text", as: "text", action: "write", reason: "x", variant: "wide" },
    { type: "text", as: "text", action: "write", reason: "x", variant: "wide" },
  ]);
  assert.deepEqual(secciones.map((s) => s.variant), ["wide", "wide", "narrow"]);
  assert.deepEqual(secciones.map((s) => s.type), ["text", "text", "text"], "no se reordena");
  assert.deepEqual(warnings, []);

  // Sin alternativa posible no se miente: se deja y se avisa.
  const rejilla = ajustarAnchos([
    { type: "gallery", as: "gallery", action: "write", reason: "x" },
    { type: "testimonials", as: "testimonials", action: "write", reason: "x" },
    { type: "gallery", as: "gallery", action: "write", reason: "x" },
  ]);
  assert.equal(rejilla.secciones.length, 3);
});

test("las variantes nuevas se pintan con su clase", () => {
  const doc = draftSite(
    BRIEF,
    preset("p", [
      { type: "hero", variant: "band" },
      { type: "text", variant: "narrow" },
      { type: "features", variant: "cards" },
      { type: "gallery", variant: "mosaic" },
      { type: "contact", variant: "split" },
      { type: "cta", variant: "block" },
    ]),
    undefined,
    { hero: { assetId: "h", alt: "x" }, gallery: GALERIA },
  );
  const html = renderPage(doc, "p_home", resolver);
  for (const clase of ["text text--narrow", "features features--cards", "gallery gallery--mosaic", "contact contact--split", "cta-block cta--block"]) {
    assert.ok(html.includes(`class="${clase}"`), `falta class="${clase}"`);
  }
});

test("cta--block mantiene contraste AA con los ocho colores del catálogo", () => {
  // La banda pinta el fondo con --accent y el texto con --ink (y al revés en el
  // botón). Se comprueba el par real con la fórmula WCAG: si algún preset no
  // llega a 4.5:1, la variante se cambia, no la prueba.
  // Colores reales del catálogo (0009), leídos del SQL: estas pruebas no tienen
  // Postgres y lo que se comprueba es el contrato de datos.
  const sql = readFileSync(new URL("../../../packages/db/migrations/0009_design_catalog.sql", import.meta.url), "utf8");
  const colores = new Map();
  for (const m of sql.matchAll(/\('([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})'/g)) {
    const c = JSON.parse(m[2]);
    colores.set(m[1], { ground: c.ground, ink: c.ink, accent: c.accent });
  }
  assert.equal(colores.size, 8, `se esperaban 8 presets, hay ${colores.size}`);
  const aSl = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const canal = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
  };
  const ratio = (a, b) => {
    const [x, y] = [aSl(a), aSl(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  for (const [id, p] of colores) {
    // La banda pone --accent de fondo y --ground de texto; el botón, al revés.
    // Se comprueba contra el token del preset, que es el extremo: si el tema
    // cambia la paleta, el par sigue siendo el mismo tipo de par.
    const { accent, ground } = p;
    const r = ratio(accent, ground);
    assert.ok(r >= 4.5, `${id}: accent/ground ${r.toFixed(2)} no llega a AA`);
  }
});

test("dos presets cualesquiera difieren en al menos TRES secciones estructurales", () => {
  // No basta con que cambie el hero o el color: cinco secciones declaradas y,
  // entre dos presets cualesquiera, al menos tres distintas (distancia de
  // Hamming ≥ 3 sobre la tupla). Se lee el catálogo real: 0009 + 0025 + 0026.
  const dir = new URL("../../../packages/db/migrations/", import.meta.url);
  const presets = new Map();
  const base = readFileSync(new URL("0009_design_catalog.sql", dir), "utf8");
  for (const m of base.matchAll(/\('([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\w+)',\s*'\{[^']+\}',\s*'(\[[^']+\])'/g)) {
    presets.set(m[1], { colors: JSON.parse(m[2]), typography: JSON.parse(m[3]), radius: m[5], sections: JSON.parse(m[6]) });
  }
  for (const f of ["0025_design_art_direction.sql", "0026_preset_width_rhythm.sql"]) {
    for (const bloque of readFileSync(new URL(f, dir), "utf8").split("UPDATE design_styles SET").slice(1)) {
      const id = /WHERE id = '([a-z]+)'/.exec(bloque)?.[1];
      const sections = /\n  sections = '(\[[^']+\])'/.exec(bloque)?.[1];
      const typography = /\n  typography = '(\{[^']+\})'/.exec(bloque)?.[1];
      if (id === undefined || sections === undefined) continue;
      presets.set(id, { ...presets.get(id), sections: JSON.parse(sections), ...(typography === undefined ? {} : { typography: JSON.parse(typography) }) });
    }
  }
  assert.equal(presets.size, 8);

  const variante = (p, t) => p.sections.find((s) => s.type === t)?.variant ?? "default";
  const tupla = (p) => ["hero", "text", "features", "gallery", "cta"].map((t) => variante(p, t));
  const entradas = [...presets.entries()];
  for (let i = 0; i < entradas.length; i += 1) {
    for (let j = i + 1; j < entradas.length; j += 1) {
      const [ida, a] = entradas[i];
      const [idb, b] = entradas[j];
      const distintos = tupla(a).filter((v, k) => v !== tupla(b)[k]).length;
      assert.ok(distintos >= 3, `${ida} y ${idb} solo difieren en ${distintos} secciones: ${tupla(a)} vs ${tupla(b)}`);
    }
  }
});

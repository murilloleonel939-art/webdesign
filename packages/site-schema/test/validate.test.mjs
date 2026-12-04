import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSiteDocument, isSafeUrl } from "../dist/index.js";

const doc = () => ({
  schemaVersion: 1,
  meta: { name: "Café", lang: "es" },
  design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 5, density: 5 } },
  theme: {
    colors: { ground: "#F4EFE6", ink: "#1B1B1B", accent: "#B3422B" },
    typography: { family: "Inter", scale: "s" },
    spacing: { margin: 24, sectionGap: 160 },
    radius: "square",
  },
  pages: [{ id: "p_home", slug: "/", seo: { title: "t", description: "d", noindex: false },
    sections: [{ id: "s1", type: "hero", props: { headline: "h" } }] }],
  assets: [],
});

test("valid document passes", () => {
  const r = validateSiteDocument(doc());
  assert.equal(r.ok, true, r.ok ? "" : r.errors.join("; "));
});

test("unknown section type is rejected", () => {
  const d = doc();
  d.pages[0].sections[0].type = "raw_html";
  assert.equal(validateSiteDocument(d).ok, false);
});

test("unsafe URL is rejected", () => {
  const d = doc();
  d.pages[0].sections[0].props = { headline: "h", cta: { label: "x", href: "javascript:alert(1)" } };
  assert.equal(validateSiteDocument(d).ok, false);
});

test("bad slug is rejected", () => {
  for (const slug of ["/Mayus", "/..", "//x", "a"]) {
    const d = doc();
    d.pages[0].slug = slug;
    assert.equal(validateSiteDocument(d).ok, false, slug);
  }
});

test("invalid color is rejected", () => {
  const d = doc();
  d.theme.colors.ink = "negro";
  assert.equal(validateSiteDocument(d).ok, false);
});

test("safe url helper", () => {
  assert.equal(isSafeUrl("#ancla"), true);
  assert.equal(isSafeUrl("https://x.com"), true);
  assert.equal(isSafeUrl("mailto:a@b.co"), true);
  assert.equal(isSafeUrl("data:text/html,x"), false);
});

// T-003.2: rutas internas aceptadas
test("isSafeUrl: rutas internas válidas se aceptan", () => {
  assert.equal(isSafeUrl("/"), true, "/");
  assert.equal(isSafeUrl("/servicios"), true, "/servicios");
  assert.equal(isSafeUrl("/servicios/talleres"), true, "/servicios/talleres");
  assert.equal(isSafeUrl("/servicios/"), true, "/servicios/ (barra final)");
});

// T-003.2: rutas internas rechazadas
test("isSafeUrl: rutas internas peligrosas se rechazan", () => {
  assert.equal(isSafeUrl("//evil.com"), false, "relativa al protocolo");
  assert.equal(isSafeUrl("/\\evil.com"), false, "barra invertida");
  assert.equal(isSafeUrl("/.."), false, "travesía raíz");
  assert.equal(isSafeUrl("/../etc/passwd"), false, "travesía etc");
  assert.equal(isSafeUrl("/a/../b"), false, "travesía intermedia");
  assert.equal(isSafeUrl("/a/../../b"), false, "travesía doble");
  assert.equal(isSafeUrl("/./x"), false, "punto simple");
  assert.equal(isSafeUrl("/%2e%2e/x"), false, "travesía codificada %2e%2e");
  assert.equal(isSafeUrl("/..%2f"), false, "travesía codificada %2f");
  assert.equal(isSafeUrl("/a b"), false, "espacio");
  assert.equal(isSafeUrl('/a"b'), false, "comilla doble");
  assert.equal(isSafeUrl("/a'b"), false, "comilla simple");
  assert.equal(isSafeUrl("/a<b"), false, "menor que");
  assert.equal(isSafeUrl("/a>b"), false, "mayor que");
  assert.equal(isSafeUrl("/a`b"), false, "backtick");
  assert.equal(isSafeUrl("/" + "a".repeat(201)), false, "más de 200 chars");
});

// T-003.4 (Fix 2): solo se admite UN segmento vacío y solo al final.
test("isSafeUrl: un vacío en medio de la ruta se rechaza", () => {
  assert.equal(isSafeUrl("/a//b"), false, "vacío en medio");
});

test("isSafeUrl: varios vacíos en medio se rechazan", () => {
  assert.equal(isSafeUrl("/a///b"), false, "dos vacíos en medio");
});

test("isSafeUrl: dos vacíos al final se rechazan", () => {
  assert.equal(isSafeUrl("/a//"), false, "dos barras finales");
});

test("isSafeUrl: un vacío al final sigue valiendo", () => {
  assert.equal(isSafeUrl("/servicios/"), true, "una barra final");
});

test("isSafeUrl: '//' se rechaza por la guarda de ruta relativa al protocolo", () => {
  assert.equal(isSafeUrl("//"), false, "//");
});

// T-003.4 (Fix 3): la frontera es 199, no 200.
test("isSafeUrl: 199 caracteres se aceptan y 200 se rechazan", () => {
  assert.equal(isSafeUrl("/" + "a".repeat(198)), true, "199 chars");
  assert.equal(isSafeUrl("/" + "a".repeat(199)), false, "200 chars");
});

// T-003.4 (Fix 1): la validación es lineal, sin retroceso cuadrático.
test("isSafeUrl: 1000 rutas de 199 caracteres se validan en menos de 100 ms", () => {
  const value = "/" + "a-".repeat(99);
  assert.equal(value.length, 199);
  const start = performance.now();
  for (let i = 0; i < 1000; i++) isSafeUrl(value);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 100, `1000 llamadas tardaron ${elapsed.toFixed(1)} ms`);
});

// T-003.4 (Fix 1): el recorte no relajó nada de lo que ya se rechazaba.
test("isSafeUrl: sigue rechazando mayúsculas, '_', '.', 'ñ' y demás", () => {
  assert.equal(isSafeUrl("/Mayusculas"), false, "mayúsculas");
  assert.equal(isSafeUrl("/a_b"), false, "guion bajo");
  assert.equal(isSafeUrl("/a.b"), false, "punto");
  assert.equal(isSafeUrl("/año"), false, "eñe");
  assert.equal(isSafeUrl("/a b"), false, "espacio");
  assert.equal(isSafeUrl("/a<b"), false, "menor que");
  assert.equal(isSafeUrl("/a>b"), false, "mayor que");
  assert.equal(isSafeUrl("/a`b"), false, "backtick");
  assert.equal(isSafeUrl('/a"b'), false, "comilla");
  assert.equal(isSafeUrl("javascript:alert(1)"), false, "javascript:");
  assert.equal(isSafeUrl("data:text/html,x"), false, "data:");
  assert.equal(isSafeUrl("//evil.com"), false, "//evil.com");
  assert.equal(isSafeUrl("/\\evil.com"), false, "/\\evil.com");
  assert.equal(isSafeUrl("/../x"), false, "/../x");
  assert.equal(isSafeUrl("/%2e%2e/x"), false, "/%2e%2e/x");
});

test("isSafeUrl: javascript y data siguen rechazándose", () => {
  assert.equal(isSafeUrl("javascript:alert(1)"), false);
  assert.equal(isSafeUrl("data:text/html,x"), false);
  assert.equal(isSafeUrl("vbscript:x"), false);
  assert.equal(isSafeUrl("file:///etc/passwd"), false);
});

test("T-003.2: documento con cta href='/servicios' valida", () => {
  const d = doc();
  d.pages[0].sections[0].props = { headline: "h", cta: { label: "Ver", href: "/servicios" } };
  const r = validateSiteDocument(d);
  assert.equal(r.ok, true, r.ok ? "" : r.errors.join("; "));
});

test("T-003.2: documento con cta href='//evil.com' no valida", () => {
  const d = doc();
  d.pages[0].sections[0].props = { headline: "h", cta: { label: "x", href: "//evil.com" } };
  assert.equal(validateSiteDocument(d).ok, false);
});

// Campo nuevo y opcional: los documentos ya guardados (sin el) tienen que
// seguir validando, y el que lo trae lo conserva en vez de perderlo.
test("design.ownerPrompt es opcional y se conserva", () => {
  const sin = doc();
  const r1 = validateSiteDocument(sin);
  assert.equal(r1.ok, true, r1.ok ? "" : r1.errors.join("; "));
  assert.equal(r1.doc.design.ownerPrompt, undefined);

  const con = doc();
  con.design.ownerPrompt = "quiero una pagina web para un buffet de abogados";
  const r2 = validateSiteDocument(con);
  assert.equal(r2.ok, true, r2.ok ? "" : r2.errors.join("; "));
  assert.equal(r2.doc.design.ownerPrompt, "quiero una pagina web para un buffet de abogados");
});

test("design.ownerPrompt no admite mas de 500 caracteres", () => {
  const d = doc();
  d.design.ownerPrompt = "a".repeat(501);
  assert.equal(validateSiteDocument(d).ok, false);
});

// T-025: testimonios, cifras y plan destacado.
test("testimonials, metrics y pricing destacado validan con la forma esperada", () => {
  const d = doc();
  d.pages[0].sections.push(
    { id: "s_t", type: "testimonials", props: { heading: "Opiniones", items: [{ quote: "Muy bien", name: "Ana", role: "Paciente" }, { quote: "Genial", name: "Luis" }], ownerProvided: true } },
    { id: "s_m", type: "metrics", props: { items: [{ value: "15 años", label: "abiertos" }, { value: "4,9 de 5", label: "en Google" }] } },
    { id: "s_p", type: "pricing", props: { plans: [{ name: "Básico", price: "40 €", features: ["a"] }, { name: "Pro", price: "90 €", features: ["b"], highlighted: true }] } },
  );
  const r = validateSiteDocument(d);
  assert.equal(r.ok, true, r.ok ? "" : r.errors.join("; "));
});

test("testimonials sin nombre o metrics sin etiqueta se rechazan", () => {
  const a = doc();
  a.pages[0].sections.push({ id: "s_t", type: "testimonials", props: { items: [{ quote: "q" }] } });
  assert.equal(validateSiteDocument(a).ok, false);
  const b = doc();
  b.pages[0].sections.push({ id: "s_m", type: "metrics", props: { items: [{ value: "15" }] } });
  assert.equal(validateSiteDocument(b).ok, false);
});

// `design.templateId`: el origen escrito en el documento. Opcional a proposito:
// los documentos guardados sin el campo son presets viejos y siguen validando.
test("design.templateId es opcional y se conserva cuando esta", () => {
  const sin = doc();
  assert.equal(validateSiteDocument(sin).ok, true);

  const con = doc();
  con.design.templateId = "editorial-calido";
  const r = validateSiteDocument(con);
  assert.equal(r.ok, true, r.ok ? "" : r.errors.join("; "));
  assert.equal(r.doc.design.templateId, "editorial-calido");
});

test("design.templateId no admite mas de 60 caracteres", () => {
  const d = doc();
  d.design.templateId = "a".repeat(61);
  assert.equal(validateSiteDocument(d).ok, false);
});

// `design.planVersion`: la lista de versiones es CERRADA a proposito. Un valor
// que ningun planificador ha emitido se rechaza, para que no entre en la base
// un documento con una marca que nadie sabe interpretar. Ausente sigue valiendo
// (es «plan viejo», ver el comentario del campo en `src/index.ts`).
test("design.planVersion: 1 y 2 se aceptan y se conservan", () => {
  for (const v of [1, 2]) {
    const d = doc();
    d.design.planVersion = v;
    const r = validateSiteDocument(d);
    assert.equal(r.ok, true, `planVersion ${v}: ${r.ok ? "" : r.errors.join("; ")}`);
    assert.equal(r.doc.design.planVersion, v);
  }
});

test("design.planVersion: ausente se acepta (documento de antes de la marca)", () => {
  const d = doc();
  const r = validateSiteDocument(d);
  assert.equal(r.ok, true, r.ok ? "" : r.errors.join("; "));
  assert.equal(r.doc.design.planVersion, undefined);
});

test("design.planVersion: 3 se rechaza (la lista es cerrada)", () => {
  for (const v of [3, 0, -1, 1.5]) {
    const d = doc();
    d.design.planVersion = v;
    assert.equal(validateSiteDocument(d).ok, false, `planVersion ${v} deberia rechazarse`);
  }
});

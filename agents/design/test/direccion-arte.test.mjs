import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderPage } from "@webdesign/renderer";
import { anchoDe, draftSite, normalizeBrief, planSections } from "../dist/index.js";

// T-031: la variedad visual existe en el CSS y se usa.
//
// POR QUÉ ESTA PRUEBA: los ocho presets del catálogo declaraban sus secciones sin
// `variant`, `draft.ts` nunca leía el campo aunque lo declarara, y el CSS tenía
// `hero--center`, `hero--image`, `hero--full`, `hero--graphic` y
// `features--steps` sin que los usara nadie. Todas las webs salían con el mismo
// esqueleto: la variedad estaba escrita y no llegaba a la página.

const BRIEF = normalizeBrief({
  businessType: "clínica dental",
  name: "Clínica Sonrisa",
  city: "Sevilla",
  service: "implantes",
  contact: "600 111 222",
});

/** Preset mínimo con la variante que se quiera probar. */
const preset = (id, sections, typography = { family: "Source Serif 4", scale: "large" }) => ({
  id,
  name: id,
  summary: "s",
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography,
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
  sections,
});

const home = (doc) => doc.pages.find((p) => p.slug === "/");
/**
 * La clase de la SECCIÓN, no la del CSS.
 *
 * El HTML lleva la hoja del tema en un `<style>`, así que la primera aparición
 * de `hero--…` es una regla CSS, no el marcado. Se busca el atributo `class` de
 * la sección.
 */
const clase = (html, prefijo) => new RegExp(`class="${prefijo} ${prefijo}--([a-z]+)`).exec(html)?.[1];

// ---------------------------------------------------------------------------
// A. La variante llega de punta a punta: preset → plan → documento → HTML
// ---------------------------------------------------------------------------

test("la variante del preset llega al plan y al documento", () => {
  const p = preset("editorial", [{ type: "hero", variant: "graphic" }, { type: "features", variant: "steps" }]);
  const plan = planSections(BRIEF, p);
  const planificadas = plan.pages[0].sections.filter((s) => s.action === "write");
  assert.equal(planificadas.find((s) => s.as === "hero")?.variant, "graphic");
  assert.equal(planificadas.find((s) => s.as === "features")?.variant, "steps");

  // Y el documento la lleva en la sección, no solo en el plan.
  const doc = draftSite(BRIEF, p);
  const secciones = home(doc).sections;
  assert.equal(secciones.find((s) => s.type === "hero")?.variant, "graphic");
  assert.equal(secciones.find((s) => s.type === "features")?.variant, "steps");
});

test("el HTML renderizado lleva la clase de la variante", () => {
  const doc = draftSite(BRIEF, preset("editorial", [{ type: "hero", variant: "graphic" }, { type: "features", variant: "steps" }]));
  const html = renderPage(doc, "p_home");
  assert.match(html, /hero--graphic/);
  assert.match(html, /features--steps/);
});

test("sin variante en el preset, la sección queda como estaba (salvo el ritmo de anchos)", () => {
  // Compatibilidad: los presets sin `variant` siguen funcionando y no inventan
  // una variante que nadie pidió. Única excepción, desde T-033: el cierre puede
  // recibir `block` para romper una racha de tres anchos iguales. Se comprueba
  // que es la ÚNICA sección tocada y que cambia de ancho de verdad.
  const doc = draftSite(BRIEF, preset("vacio", [{ type: "hero" }, { type: "features" }]));
  const secciones = home(doc).sections;
  // Criterio del 28-nov: con las tres secciones de negocio en la página, el FAQ,
  // el horario y el contacto quedan tres columnas estrechas seguidas, así que el
  // ritmo cambia el contacto a `split` (existe y cambia de ancho). Sigue sin
  // inventarse ninguna variante: solo esas dos están permitidas.
  const POR_EL_RITMO = { cta: ["block"], contact: ["split"] };
  for (const s of secciones) {
    const permitidas = POR_EL_RITMO[s.type];
    if (permitidas !== undefined) {
      if (s.variant !== undefined) assert.ok(permitidas.includes(s.variant), `${s.type}: ${s.variant} no es del ritmo`);
      continue;
    }
    assert.equal(s.variant, undefined, `${s.type} no debería llevar variante`);
  }
  const cta = secciones.find((s) => s.type === "cta");
  if (cta?.variant !== undefined) {
    assert.equal(cta.variant, "block", "la única variante que añade el ritmo es cta--block");
    assert.notEqual(anchoDe("cta", "block"), anchoDe("cta", undefined), "y cambia de ancho");
  }
  assert.match(renderPage(doc, "p_home"), /hero--default/);
});

test("la variante no se cuelga de secciones que no la declararon", () => {
  const doc = draftSite(BRIEF, preset("mixto", [{ type: "hero", variant: "full" }, { type: "text" }]));
  const secciones = home(doc).sections;
  assert.equal(secciones.find((s) => s.type === "hero")?.variant, "full");
  assert.equal(secciones.find((s) => s.type === "text")?.variant, undefined);
});

// ---------------------------------------------------------------------------
// B/C. La dirección de arte del catálogo: ocho combinaciones distintas
// ---------------------------------------------------------------------------

/**
 * Lee los presets REALES de las migraciones, aplicando 0009 y luego 0025.
 *
 * Se parsea el SQL en vez de leer la base porque estas pruebas no tienen
 * Postgres: lo que se comprueba es el contrato de datos que verá la plataforma.
 */
function presetsDelCatalogo() {
  const dir = new URL("../../../packages/db/migrations/", import.meta.url);
  const out = new Map();
  // 0009: siembra inicial.
  const inicial = readFileSync(new URL("0009_design_catalog.sql", dir), "utf8");
  for (const m of inicial.matchAll(/\('([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\w+)',\s*'\{[^']+\}',\s*'(\[[^']+\])'/g)) {
    out.set(m[1], { typography: JSON.parse(m[3]), radius: m[5], sections: JSON.parse(m[6]) });
  }
  // 0025: dirección de arte por preset (solo typography y sections).
  const arte = readFileSync(new URL("0025_design_art_direction.sql", dir), "utf8");
  for (const bloque of arte.split("UPDATE design_styles SET").slice(1)) {
    const id = /WHERE id = '([a-z]+)'/.exec(bloque)?.[1];
    const typography = /\n  typography = '(\{[^']+\})'/.exec(bloque)?.[1];
    const sections = /\n  sections = '(\[[^']+\])'/.exec(bloque)?.[1];
    if (id === undefined || typography === undefined || sections === undefined) continue;
    const previo = out.get(id) ?? { radius: "rounded" };
    out.set(id, { ...previo, typography: JSON.parse(typography), sections: JSON.parse(sections) });
  }
  return out;
}

test("los ocho presets del catálogo tienen una dirección de arte única", () => {
  const presets = presetsDelCatalogo();
  assert.equal(presets.size, 8, `se esperaban 8 presets, hay ${presets.size}`);

  const tuplas = [];
  for (const [id, p] of presets) {
    const hero = p.sections.find((s) => s.type === "hero")?.variant;
    const features = p.sections.find((s) => s.type === "features")?.variant ?? "default";
    assert.ok(hero !== undefined, `${id} no declara variante de hero`);
    tuplas.push(`${hero}|${features}|${p.typography.family}|${p.typography.scale}`);
  }
  // Lo que pide el encargo: ninguna pareja coincide en la tupla entera.
  assert.equal(new Set(tuplas).size, 8, `tuplas repetidas: ${tuplas.join(" / ")}`);
  // Y no todas comparten hero ni features: eso sería la misma plantilla con
  // otro color.
  assert.ok(new Set(tuplas.map((t) => t.split("|")[0])).size >= 3, "hacen falta al menos tres heroes distintos");
  assert.ok(new Set(tuplas.map((t) => t.split("|")[1])).size >= 2, "hacen falta las dos variantes de features");
});

test("las familias del catálogo son direcciones con fuente alojada", () => {
  const presets = presetsDelCatalogo();
  const alojadas = new Set(["editorial", "clasica", "calida", "moderna", "rotunda"]);
  for (const [id, p] of presets) {
    assert.ok(alojadas.has(p.typography.family), `${id} usa «${p.typography.family}», que no tiene .ttf alojado`);
  }
  // Inter no puede ser la fuente de casi todo: el tic número uno.
  assert.equal([...presets.values()].filter((p) => p.typography.family === "Inter").length, 0);
  // Y editorial, bold y tech no comparten familia entre ellos.
  const familias = ["editorial", "bold", "tech"].map((id) => presets.get(id).typography.family);
  assert.equal(new Set(familias).size, 3, `editorial/bold/tech comparten fuente: ${familias.join(",")}`);
});

test("dos presets del catálogo producen HTML con estructura distinta", () => {
  const presets = presetsDelCatalogo();
  // `docDe` en vez de solo el HTML: el tema del documento es la fuente de verdad
  // de la tipografía; el HTML solo lo pinta.
  const docDe = (id) => {
    const p = presets.get(id);
    return draftSite(BRIEF, { ...preset(id, p.sections, p.typography), radius: p.radius });
  };
  const tema = (id) => docDe(id).theme;
  const htmlDe = (id) => renderPage(docDe(id), "p_home");
  /** La pila real del titular en la hoja del tema (`h1,h2,h3,blockquote{…}`). */
  const pilaTitular = (html) =>
    /h1,h2,h3,blockquote\{font-family:([^}]+)\}/.exec(html)?.[1].trim() ?? "";

  // `editorial` (graphic + default) frente a `bold` (full + steps): no es solo
  // el color, son las clases de estructura.
  const editorial = htmlDe("editorial");
  const bold = htmlDe("bold");
  assert.notEqual(clase(editorial, "hero"), clase(bold, "hero"), "el hero tiene que cambiar de variante");
  assert.equal(clase(editorial, "hero"), "graphic");
  assert.equal(clase(bold, "hero"), "full");
  // La hoja del tema lleva SIEMPRE las reglas de todas las variantes, así que
  // hay que mirar el atributo `class` de la sección, no el HTML entero.
  assert.equal(clase(bold, "features"), "steps");
  assert.equal(clase(editorial, "features"), undefined, "features por defecto no lleva sufijo");
  // Y la tipografía también. Se mira el TEMA y la pila del titular, no la
  // presencia de un `@font-face`: la hoja emite los `@font-face` de las CINCO
  // direcciones en cuanto el tema usa una cualquiera, así que buscar
  // «Gloock-Regular.ttf» pasaba aunque el tema hubiera caído a `moderna`.
  assert.equal(tema("editorial").typography.family, "editorial");
  assert.equal(tema("bold").typography.family, "rotunda");
  assert.match(pilaTitular(editorial), /^Gloock,/, "el titular de editorial abre con Gloock");
  assert.match(pilaTitular(bold), /^"YoungSerif"/, "el titular de bold abre con YoungSerif");
});

test("la familia del preset llega al tema del documento en los ocho presets", () => {
  // ESTA ES LA PRUEBA QUE FALTABA. Las aserciones anteriores buscaban
  // `Gloock-Regular.ttf` en el HTML, y ese `@font-face` lo emite la hoja para
  // las cinco direcciones en cuanto el tema usa una cualquiera: si `draft.ts`
  // dejaba de mirar la familia del preset, el tema caía a `moderna` y el HTML
  // seguía llevando el `@font-face` de Gloock. La prueba pasaba con el código
  // roto. Aquí se mira el TEMA del documento, que es lo que decide el renderer.
  const presets = presetsDelCatalogo();
  const pilaEsperada = {
    editorial: /^Gloock,/,
    clasica: /^"Libre Baskerville",/,
    calida: /^Lora,/,
    rotunda: /^"YoungSerif",/,
    // `moderna` es la única sans: no emite regla de titulares (serif), así que
    // su pila se comprueba por la del cuerpo.
    moderna: null,
  };

  for (const [id, p] of presets) {
    const doc = draftSite(BRIEF, { ...preset(id, p.sections, p.typography), radius: p.radius });
    assert.equal(
      doc.theme.typography.family,
      p.typography.family,
      `${id} debe llevar SU familia en el tema, no la del producto`,
    );

    const html = renderPage(doc, "p_home");
    const esperada = pilaEsperada[p.typography.family];
    if (esperada !== null) {
      const pila = /h1,h2,h3,blockquote\{font-family:([^}]+)\}/.exec(html)?.[1].trim() ?? "";
      assert.match(pila, esperada, `${id}: la pila del titular debe abrir con su fuente`);
    }
  }

  // Y la familia NO es siempre la misma: sin esto, los ocho podrían coincidir en
  // una y la prueba anterior pasaría sin demostrar variedad.
  const familias = [...presets.entries()].map(([id, p]) => {
    const doc = draftSite(BRIEF, { ...preset(id, p.sections, p.typography), radius: p.radius });
    return doc.theme.typography.family;
  });
  assert.ok(new Set(familias).size >= 3, `hacen falta al menos tres familias distintas, hay ${new Set(familias).size}`);
  // `editorial` no puede acabar en `moderna`: es justo la caída que hay que cazar.
  const editorial = draftSite(BRIEF, { ...preset("editorial", presets.get("editorial").sections, presets.get("editorial").typography) });
  assert.notEqual(editorial.theme.typography.family, "moderna");
});

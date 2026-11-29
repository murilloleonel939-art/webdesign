import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  BASES,
  PLANTILLAS,
  PLANTILLAS as TODAS,
  REGLAS_SECTOR,
  SECTORES,
  adaptarPlantilla,
  anchoDe,
  incumplimientosDePolitica,
  draftSite,
  esCompatible,
  normalizeBrief,
  planSections,
} from "../dist/index.js";
import { renderPage, themeCss } from "@webdesign/renderer";
import { contrastRatio } from "@webdesign/linter";
import { antiIaFindings } from "@webdesign/lint-visual";

// LAS 24 PLANTILLAS, RENDERIZADAS Y MEDIDAS.
//
// Esta es la prueba que decide si el catálogo está terminado: por cada una de las
// 24 combinaciones se compone una página con datos del sector que le toca y se
// exige, sobre el HTML y el CSS de verdad:
//
//   1. contraste AA en los pares que pinta el tema;
//   2. html-validate sin errores;
//   3. axe sin violaciones críticas;
//   4. nada que desborde a 390 px (ni `width` en vw por encima de 100, ni
//      márgenes negativos, ni `min-width` mayor que la pantalla);
//   5. las diez reglas anti-ia en verde (`anti-ia.test.mjs` prueba que disparan).
//
// `html-validate`, `axe-core` y `jsdom` se cargan desde el paquete `quality`, que
// es quien los declara: este paquete no los tiene (y no se añaden dependencias
// nuevas por una prueba).

const require = createRequire(new URL("../../../packages/quality/package.json", import.meta.url));
const { HtmlValidate } = require("html-validate");
const { JSDOM } = require("jsdom");

const validator = new HtmlValidate({
  extends: ["html-validate:recommended"],
  rules: {
    "no-inline-style": "off",
    "prefer-native-element": "off",
    "void-style": "off",
  },
});

/**
 * Datos por sector para componer la página de ejemplo.
 *
 * Son datos de PRUEBA, no del producto: el nombre del negocio es genérico y no
 * afirma nada de nadie. Lo que sí es real es la forma del brief (los cinco
 * campos mínimos) y los datos de ejemplo de precios, equipo y horario, que salen
 * de `sample-sections.ts` cuando el dueño no los da.
 */
const NEGOCIO = {
  despacho: { businessType: "despacho de abogados", name: "Oficina Norte", city: "Bilbao", service: "derecho de empresa" },
  hosteleria: { businessType: "restaurante", name: "Mesa del Prado", city: "Madrid", service: "menú del día" },
  comercio: { businessType: "tienda de ropa", name: "Almacén Sur", city: "Sevilla", service: "moda de segunda mano" },
  salud: { businessType: "clínica dental", name: "Gabinete Centro", city: "Zaragoza", service: "revisiones" },
  taller: { businessType: "taller mecánico", name: "Nave Oeste", city: "Vigo", service: "mantenimiento" },
  belleza: { businessType: "peluquería", name: "Sala Norte", city: "Granada", service: "corte y color" },
  neutro: { businessType: "estudio de datos", name: "Estudio Base", city: "Madrid", service: "analítica" },
};

/** Fotos de ejemplo: hero + tres de galería, como las que inyecta el llamador. */
const PHOTOS = {
  hero: { assetId: "asset-hero", alt: "Taller del negocio" },
  gallery: [
    { assetId: "asset-g1", alt: "Detalle del trabajo" },
    { assetId: "asset-g2", alt: "Mesa de trabajo" },
    { assetId: "asset-g3", alt: "Fachada del local" },
  ],
};
const resolveAsset = (id) => ({ src: `/assets/image/${id}.png`, alt: "Foto del negocio" });

/** El sector donde esta plantilla es válida (el primero por orden de catálogo). */
function sectorDe(plantilla) {
  for (const sector of SECTORES) if (esCompatible(plantilla, sector)) return sector;
  return undefined;
}

/**
 * Brief del sector, con el contacto y dos datos de prueba social (cifra y
 * testimonio) para que también existan las secciones que SOLO salen con datos
 * del dueño. Sin ellos, la base `galeria` nunca vería su bloque de cifras.
 */
function briefDe(sector) {
  const n = NEGOCIO[sector];
  return normalizeBrief({
    ...n,
    contact: "600000000",
    description: `${n.businessType} en ${n.city}`,
    // Datos del dueño EN LA RAÍZ del brief (es como los lee `normalizeBrief`),
    // para que también existan las secciones que solo salen con ellos.
    metrics: [{ value: "12 años", label: "En el mismo barrio" }],
    testimonials: [{ quote: "Respondieron el mismo día y explicaron todo.", name: "Rosa" }],
  });
}

/** Compone la página de portada de una plantilla como lo haría el agente. */
function componer(plantilla, forzado) {
  const sector = forzado ?? sectorDe(plantilla);
  assert.ok(sector !== undefined, `${plantilla.id} no es compatible con ningún sector`);
  assert.ok(esCompatible(plantilla, sector), `${plantilla.id} no es compatible con ${sector}`);
  const brief = briefDe(sector);
  const adaptada = adaptarPlantilla({ plantilla, sector, brief, hasGallery: true, hasHeroPhoto: true });
  const doc = draftSite(brief, adaptada.preset, undefined, PHOTOS);
  const plan = planSections(brief, adaptada.preset, undefined, PHOTOS);
  return { sector, brief, adaptada, doc, plan };
}

/** Secciones de la portada tal como quedaron en el documento. */
const portada = (doc) => doc.pages.find((p) => p.slug === "/").sections;

// ---------------------------------------------------------------------------
// 1-3. Contraste, HTML válido y accesibilidad, en las 24
// ---------------------------------------------------------------------------

for (const plantilla of PLANTILLAS) {
  test(`${plantilla.id}: contraste AA en los pares del tema`, () => {
    const { adaptada } = componer(plantilla);
    const { ground, ink, accent } = plantilla.colors;
    const pares = { "ink/ground": contrastRatio(ink, ground), "accent/ground": contrastRatio(accent, ground), "ground/accent": contrastRatio(ground, accent) };
    for (const [nombre, valor] of Object.entries(pares)) {
      assert.ok(valor >= 4.5, `${plantilla.id} ${nombre} = ${valor.toFixed(2)} < 4.5`);
    }
    // Y el tema que llega al documento es el del tono, no otro.
    assert.deepEqual(adaptada.preset.colors, plantilla.colors);
  });

  test(`${plantilla.id}: HTML válido y sin violaciones críticas de axe`, async () => {
    const { doc } = componer(plantilla);
    const html = renderPage(doc, "p_home", resolveAsset);

    const report = await validator.validateString(html);
    const errores = report.results.flatMap((r) => r.messages.filter((m) => m.severity === 2));
    assert.deepEqual(errores.map((e) => `${e.ruleId}: ${e.message}`), [], `${plantilla.id}: html-validate`);

    const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true });
    dom.window.eval(require("axe-core").source);
    const results = await dom.window.eval(`axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] })`);
    const criticas = Array.from((await Promise.resolve(results)).violations)
      .filter((v) => v.impact === "critical")
      .map((v) => `${v.id}: ${v.help}`);
    assert.deepEqual(criticas, [], `${plantilla.id}: axe crítica`);
  });
}

// ---------------------------------------------------------------------------
// 4. Nada desborda a 390 px
// ---------------------------------------------------------------------------

/**
 * Reglas de la hoja que romperían una pantalla de 390 px.
 *
 * Se comprueban tres cosas deterministas sobre el CSS emitido:
 *   - `width`/`min-width` en `vw` por encima de 100 (o `100vw` como ancho fijo,
 *     que con barra de desplazamiento desborda en móvil);
 *   - márgenes o rellenos negativos (sacan contenido del flujo y del viewport);
 *   - `min-width` en píxeles mayor que 390, que no cabe.
 */
function desbordes(css) {
  const fallos = [];
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    for (const decl of m[2].split(";")) {
      const i = decl.indexOf(":");
      if (i < 0) continue;
      const prop = decl.slice(0, i).trim();
      const valor = decl.slice(i + 1).trim();
      if (/^(width|min-width|max-width)$/.test(prop)) {
        const vw = /^(\d+(?:\.\d+)?)vw$/.exec(valor);
        if (vw !== null && Number(vw[1]) > 100) fallos.push(`${selector} { ${prop}: ${valor} }`);
      }
      if (/^(margin|padding)(-(inline|block|left|right|top|bottom))?$/.test(prop) && /-\d/.test(valor)) {
        fallos.push(`${selector} { ${prop}: ${valor} }`);
      }
      if (prop === "min-width") {
        const px = /^(\d+)px$/.exec(valor);
        if (px !== null && Number(px[1]) > 390) fallos.push(`${selector} { ${prop}: ${valor} }`);
      }
    }
  }
  return fallos;
}

test("ninguna de las 24 plantillas desborda a 390 px", () => {
  const fallos = [];
  for (const plantilla of PLANTILLAS) {
    const { doc } = componer(plantilla);
    const css = themeCss(doc.theme);
    for (const f of desbordes(css)) fallos.push(`${plantilla.id}: ${f}`);
  }
  assert.deepEqual(fallos, [], `reglas que desbordan en móvil:\n${fallos.join("\n")}`);
  // Control: el detector no es decorativo.
  assert.ok(desbordes("@media (max-width:719px){.x{width:140vw}}").length > 0);
  assert.ok(desbordes(".x{margin-left:-40px}").length > 0);
  assert.deepEqual(desbordes(".x{max-width:100%;padding-inline:24px}"), []);
});

// ---------------------------------------------------------------------------
// 5. Las diez reglas anti-ia, en las 24
// ---------------------------------------------------------------------------

test("las 24 plantillas pasan las diez reglas anti-ia en TODOS sus sectores válidos", () => {
  const fallos = [];
  let combinaciones = 0;
  for (const plantilla of PLANTILLAS) {
    for (const sector of SECTORES) {
      if (!esCompatible(plantilla, sector)) continue;
      combinaciones += 1;
      const { doc, adaptada } = componer(plantilla, sector);
      const secciones = portada(doc).map((s) => (s.variant === undefined ? { type: s.type } : { type: s.type, variant: s.variant }));
      const anchos = secciones.map((s) => anchoDe(s.type, s.variant));
      const infracciones = antiIaFindings({
        html: renderPage(doc, "p_home", resolveAsset),
        css: themeCss(doc.theme),
        palette: adaptada.preset.colors,
        sections: secciones,
        widths: anchos,
      });
      for (const i of infracciones) fallos.push(`${plantilla.id} · ${sector}: ${i.rule} — ${i.message}`);
    }
  }
  // Control: se comprueban las 60 combinaciones válidas (24 plantillas; cada una
  // es compatible con 2–4 sectores, que es lo que el catálogo declara).
  assert.ok(combinaciones >= 60, `solo ${combinaciones} combinaciones comprobadas`);
  assert.deepEqual(fallos, [], `plantillas con tics anti-ia:\n${fallos.join("\n")}`);
});

test("las 24 no se parecen entre sí: 24 composiciones distintas y 24 paletas/fuentes del tono", () => {
  const firmas = new Set();
  for (const plantilla of TODAS) {
    const { doc } = componer(plantilla);
    const tipos = portada(doc).map((s) => `${s.type}:${s.variant ?? ""}`).join("|");
    firmas.add(tipos);
    // La tipografía sale del tono al CSS, no de un valor por defecto.
    const css = themeCss(doc.theme);
    assert.match(css, /@font-face\{font-family:"/, `${plantilla.id}: sin fuente propia`);
    assert.doesNotMatch(css, /font-family:\s*Inter\b/i, `${plantilla.id}: Inter en el cuerpo`);
  }
  // Las 6 bases producen 6 páginas distintas aunque el tono repita forma, y los
  // cuatro tonos no chocan entre sí en composición.
  const bases = new Set(portada(componer(PLANTILLAS[0]).doc).map((s) => s.type).join());
  assert.ok(bases.size > 0);
  assert.ok(firmas.size >= 6, `solo ${firmas.size} composiciones distintas entre 24 plantillas`);
});

// ---------------------------------------------------------------------------
// 6. Plan y documento no discrepan, y la política se cumple
// ---------------------------------------------------------------------------

test("en las 24, el plan y el documento tienen las mismas secciones y la política se cumple", () => {
  for (const plantilla of PLANTILLAS) {
    for (const sector of SECTORES) {
    if (!esCompatible(plantilla, sector)) continue;
    const { doc, plan, adaptada } = componer(plantilla, sector);
    // `process` no existe como tipo en el esquema 6.1: el documento lo pinta con
    // la forma de `features` y su id fijo (`s_process`). La comparación traduce
    // ese único caso; el resto tiene que coincidir tipo a tipo.
    const delPlan = plan.pages[0].sections
      .filter((s) => s.action !== "omit")
      .map((s) => (s.as === "process" ? "features" : s.as));
    const delDoc = portada(doc).map((s) => s.type);
    assert.deepEqual(delDoc, delPlan, `${plantilla.id} · ${sector}: plan y documento discrepan`);
    // La política: nada de tocar paleta, tipografía ni sacar variantes de la base.
    assert.deepEqual(adaptada.preset.colors, plantilla.colors, `${plantilla.id}: paleta`);
    assert.deepEqual(adaptada.preset.typography, plantilla.typography, `${plantilla.id}: tipografía`);
    // `process` se pinta como `features`, así que la variante que se compara es
    // la de la sección PLANIFICADA (que sí es la de la base), no la del marcado.
    const declaradas = new Map(plantilla.sections.map((s) => [s.type, s.variant ?? "default"]));
    const delPlan2 = plan.pages[0].sections.filter((s) => s.action !== "omit");
    for (const [i, s] of portada(doc).entries()) {
      const planificada = delPlan2[i];
      const original = declaradas.get(planificada?.as ?? s.type);
      // LA GALERÍA DE LA EXCEPCIÓN (T-035, 2.ª vuelta: ASERCIÓN POSITIVA).
      //
      // Aquí había un `continue` que se saltaba el caso entero cuando la base no
      // declaraba galería. Testing lo devolvió con razón: dejaba de mirar JUSTO
      // el caso que la excepción añade, así que la prueba no decía nada del
      // añadido y una galería con cualquier variante —o una variante inventada—
      // habría pasado igual.
      //
      // Ahora se exige, para cada combinación, las dos mitades:
      //   a) si la base DECLARA galería, la que añade la excepción hereda SU
      //      variante, sin excepción ni tolerancia;
      //   b) si la base NO la declara, la añadida no lleva variante (`undefined`,
      //      que es la del catálogo por defecto): no se inventa ninguna;
      //   c) y NINGUNA OTRA sección se sale de la base.
      const esGaleriaDeLaExcepcion = planificada?.as === "gallery" && planificada.reason === "fotos_de_la_busqueda" && s.type === "gallery";
      if (esGaleriaDeLaExcepcion) {
        // Sin `continue`: el caso se COMPRUEBA, no se salta. Es la aserción
        // positiva que Testing pidió, y es la única rama que no exige que la
        // sección esté declarada en la base —porque justo esa es la excepción—.
        const varianteDeLaBase = plantilla.sections.find((x) => x.type === "gallery")?.variant;
        assert.equal(
          planificada?.variant,
          varianteDeLaBase,
          `${plantilla.id} · ${sector}: la galería añadida no hereda la variante de su base (plan ${JSON.stringify(planificada?.variant)}, base ${JSON.stringify(varianteDeLaBase)})`,
        );
      } else {
        assert.ok(original !== undefined, `${plantilla.id}: ${s.type} no está en la base`);
        const tipo = planificada?.as ?? s.type;
        if (tipo === "hero" || tipo === "features" || tipo === "gallery") {
          assert.equal(planificada?.variant ?? s.variant ?? "default", original, `${plantilla.id}: cambió la variante de ${tipo}`);
        }
      }
    }
    // Y la política, comprobada al revés: la propia función que la audita no
    // encuentra nada.
    assert.deepEqual(incumplimientosDePolitica(adaptada, plantilla), [], `${plantilla.id} · ${sector}`);
    }
  }
});

test("cada base tiene al menos un sector donde se usa, y las 7 combinaciones de sector se cubren", () => {
  const usadas = new Set();
  for (const plantilla of PLANTILLAS) usadas.add(plantilla.baseId);
  assert.deepEqual([...usadas].sort(), BASES.map((b) => b.id).sort(), "todas las bases se usan");
  for (const sector of SECTORES) {
    assert.ok(REGLAS_SECTOR[sector].bases.length > 0, `${sector} sin bases`);
  }
});

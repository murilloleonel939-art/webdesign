import { test } from "node:test";
import assert from "node:assert/strict";

import { BudgetTracker, LlmClient } from "@webdesign/llm";
import { validateSiteDocument } from "@webdesign/site-schema";
import {
  BASES,
  PLANTILLAS,
  TONOS,
  draftSite,
  normalizeBrief,
  plantillasCompatibles,
} from "@webdesign/agent-design";

import { loadTemplates, processDesignJob, fastBudget } from "../dist/index.js";

// EL CABLEADO DEL CATÁLOGO DE PLANTILLAS AL JOB REAL.
//
// POR QUÉ ESTAS PRUEBAS: el catálogo de 24 plantillas existía en código y en la
// migración `0028`, pero el job llamaba a `runFastDesign` SIN `templates`, así
// que la rama de plantillas nunca se activaba y todo sitio real salía del preset
// viejo de `design_styles`. Aquí se fija lo que faltaba:
//
//   1. `loadTemplates` lee la base y mapea las 24 filas (paleta y `motion` del
//      tono incluidos), sin RLS y solo con lectura;
//   2. el job PASA `templates` y las reglas de sector al agente;
//   3. con un brief de clínica y las 24 disponibles, la plantilla es de `salud`
//      y nunca un tono lúdico, y el `presetId` del documento sale de ella;
//   4. sin plantillas, el respaldo es el preset viejo y el diseño sigue saliendo;
//   5. la traza `design_template_choice` lleva `source` y ni un dato del dueño.
//
// Sin red y sin Postgres: el pool y el cliente del modelo son dobles.

const RUN = "77777777-7777-4777-8777-777777777777";
const SITE = "88888888-8888-4888-8888-888888888888";
const USER = "99999999-9999-4999-8999-999999999999";

const PRESET = {
  id: "editorial",
  name: "Editorial",
  summary: "Clásico con serif y mucho aire",
  keywords: ["cafeteria"],
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "Source Serif 4", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
  sections: [{ type: "hero" }, { type: "text" }, { type: "features" }, { type: "cta" }],
  dials: { variance: 5, motion: 4, density: 5 },
};

/**
 * Las 24 filas tal como las devuelve la consulta de `loadTemplates`: la tupla de
 * secciones de la BASE y la paleta, tipografía, radio y `dials` del TONO. Se
 * construyen desde el catálogo de código para que sean las 24 de verdad, pero las
 * comprobaciones van contra valores literales (paleta y `motion` del lúdico), no
 * contra el catálogo.
 */
const TEMPLATE_ROWS = PLANTILLAS.map((p) => {
  const base = BASES.find((b) => b.id === p.baseId);
  const tono = TONOS.find((t) => t.id === p.tonoId);
  return {
    id: p.id,
    base_id: p.baseId,
    tone_id: p.tonoId,
    name: p.name,
    summary: p.summary,
    sections: base.sections,
    colors: tono.colors,
    typography: tono.typography,
    spacing: tono.spacing,
    radius: tono.radius,
    dials: tono.dials,
  };
});

/**
 * Las siete reglas de sector de `design_sector_templates`, con sus arrays.
 *
 * Copia literal de las filas de la migración `0028` (T-036: `gallery` está en
 * los siete `business_sections`, y `carta`/`ficha`/`manifiesto` declaran la
 * galería en su base). Se mantienen escritas a mano a propósito: son lo que la
 * BD devuelve, no lo que el módulo calcula.
 */
const SECTOR_ROWS = [
  { sector: "despacho", bases: ["editorial", "ficha", "carta"], tones: ["sobrio", "lujo", "calido"], business_sections: ["pricing", "faq", "metrics", "gallery"] },
  { sector: "hosteleria", bases: ["galeria", "carta", "retrato"], tones: ["calido", "ludico", "lujo"], business_sections: ["pricing", "hours", "gallery", "metrics"] },
  { sector: "comercio", bases: ["galeria", "retrato", "editorial"], tones: ["calido", "ludico", "sobrio"], business_sections: ["pricing", "gallery", "team", "metrics"] },
  { sector: "salud", bases: ["ficha", "retrato", "editorial"], tones: ["sobrio", "calido"], business_sections: ["hours", "team", "pricing", "gallery"] },
  { sector: "taller", bases: ["ficha", "carta", "manifiesto"], tones: ["sobrio", "calido"], business_sections: ["pricing", "hours", "team", "gallery"] },
  { sector: "belleza", bases: ["retrato", "galeria", "carta"], tones: ["calido", "lujo", "ludico"], business_sections: ["pricing", "team", "hours", "metrics", "gallery"] },
  { sector: "neutro", bases: ["editorial", "manifiesto", "ficha"], tones: ["sobrio", "calido", "ludico", "lujo"], business_sections: ["hours", "team", "gallery"] },
];

/** Pool falso: contesta por forma de la consulta y cuenta lo que se le pide. */
function fakePool(over = {}) {
  const consultas = [];
  return {
    consultas,
    async query(sql) {
      consultas.push(sql);
      if (/FROM design_templates/.test(sql)) return { rows: over.templates ?? TEMPLATE_ROWS };
      if (/FROM design_sector_templates/.test(sql)) return { rows: over.sectores ?? SECTOR_ROWS };
      throw new Error(`consulta inesperada: ${sql}`);
    },
  };
}

/** Transporte falso: sin red. El copy no parsea y se usa el genérico. */
function fakeClient() {
  const tracker = new BudgetTracker({ maxTokens: 500000, maxCostUsd: 5, maxRounds: 2 });
  const transport = {
    provider: "fake",
    calls: 0,
    async complete() {
      this.calls += 1;
      return {
        text: "Resumen para el dueño.",
        toolCalls: [],
        finishReason: "stop",
        usage: { tokensIn: 10, tokensOut: 5, costUsd: 0 },
        model: "fake",
        latencyMs: 1,
      };
    },
  };
  return { client: new LlmClient(transport, tracker, { sleep: async () => {} }), tracker };
}

/** `fetch` falso de la ruta interna de fotos: sin red y sin fotos. */
const fakeFetch = async () => new Response(JSON.stringify({ photos: [] }), { status: 200 });

/**
 * Dependencias dobles del job.
 *
 * `runDesign` se puede sustituir por un espía; sin él entra el `runFastDesign`
 * real, que es lo que se quiere en las pruebas de extremo a extremo.
 */
function fakeDeps(pool, over = {}) {
  const calls = { saved: [], finished: [], revoked: [], checked: [] };
  const { client, tracker } = fakeClient();
  const deps = {
    async loadDraft() {
      // Sin documento previo válido: la fusión devuelve el diseño tal cual.
      return { rev: 7, doc: {} };
    },
    async loadPresets() {
      return [PRESET];
    },
    loadTemplates: () => loadTemplates(pool),
    async saveCheckpoint(input) {
      calls.checked.push(input);
    },
    async saveDraft(input) {
      calls.saved.push(input);
      return { ok: true, rev: 8 };
    },
    async finishRun(runId, userId, status, stopReason) {
      calls.finished.push({ runId, userId, status, stopReason });
    },
    async revokeToken(runId, userId) {
      calls.revoked.push({ runId, userId });
    },
    async makeClient() {
      return { client, tracker, token: "jti", apiBaseUrl: "http://interno.test" };
    },
    fetch: fakeFetch,
  };
  if (over.runDesign !== undefined) deps.runDesign = over.runDesign;
  return { deps, calls };
}

const CLINICA = {
  businessType: "clínica dental",
  name: "Gabinete Centro",
  city: "Zaragoza",
  service: "revisiones y limpiezas",
  contact: "600000000",
};

const JOB = { runId: RUN, siteId: SITE, userId: USER, brief: CLINICA };

/** Captura lo que se escribe por `console.info` durante una ejecución. */
async function conInfo(fn) {
  const original = console.info;
  const lineas = [];
  console.info = (...args) => {
    lineas.push(args);
  };
  try {
    const out = await fn();
    return { out, lineas };
  } finally {
    console.info = original;
  }
}

// ---------------------------------------------------------------------------
// 1. Lectura del catálogo
// ---------------------------------------------------------------------------

test("loadTemplates lee las 24 plantillas y mapea paleta y motion del tono", async () => {
  const pool = fakePool();
  const { templates, sectores } = await loadTemplates(pool);

  assert.equal(templates.length, 24, "6 bases × 4 tonos");
  assert.deepEqual(
    [...new Set(templates.map((t) => t.baseId))].sort(),
    ["carta", "editorial", "ficha", "galeria", "manifiesto", "retrato"],
  );
  assert.deepEqual([...new Set(templates.map((t) => t.tonoId))].sort(), ["calido", "ludico", "lujo", "sobrio"]);

  // Cada fila queda con la forma que espera `agents/design`.
  const ludico = templates.find((t) => t.id === "ficha-ludico");
  assert.ok(ludico !== undefined, "falta ficha-ludico");
  assert.equal(ludico.baseId, "ficha");
  assert.equal(ludico.tonoId, "ludico");
  assert.equal(ludico.name, "Ficha · Lúdico");
  // Paleta y tipografía del TONO, no de la plantilla materializada.
  assert.deepEqual(ludico.colors, { ground: "#fdf7e3", ink: "#1f2a1c", accent: "#00695c" });
  assert.equal(ludico.typography.family, "rotunda");
  assert.equal(ludico.typography.scale, "large");
  assert.equal(ludico.radius, "pill");
  // `motion` es parte del tono: el lúdico es el que se mueve.
  assert.equal(ludico.dials.motion, 7);
  // Tupla de secciones/variantes de la base `ficha` (hero offset, sin faq, con
  // la galería que declara desde T-036 y con el bloque de servicios que declara
  // desde la fase 2b, delante del proceso).
  assert.deepEqual(
    ludico.sections.map((s) => s.type),
    ["hero", "text", "features", "process", "pricing", "gallery", "hours", "contact", "cta"],
  );
  assert.equal(ludico.sections[0].variant, "offset");
  // Keywords: la tabla no las guarda, salen del catálogo de código.
  assert.ok(ludico.keywords.includes("horario"));

  // El sobrio no se mueve.
  assert.equal(templates.find((t) => t.id === "editorial-sobrio").dials.motion, 0);

  // Reglas de sector: base/tono preferentes y secciones de negocio.
  assert.deepEqual(sectores.salud, {
    bases: ["ficha", "retrato", "editorial"],
    tonos: ["sobrio", "calido"],
    secciones: ["hours", "team", "pricing", "gallery"],
  });
  assert.equal(Object.keys(sectores).length, 7);
  // Las dos consultas son de solo lectura.
  assert.ok(pool.consultas.every((sql) => /^\s*SELECT/i.test(sql)), "alguna consulta no es SELECT");
});

test("loadTemplates omite filas con base o tono desconocidos y tolera tablas vacías", async () => {
  const rotas = {
    templates: [
      ...TEMPLATE_ROWS.slice(0, 2),
      { ...TEMPLATE_ROWS[0], id: "inventada-ludico", base_id: "inventada" },
      { ...TEMPLATE_ROWS[0], id: "ficha-inventado", tone_id: "inventado" },
    ],
    sectores: [{ sector: "hosteleria", bases: ["editorial"], tones: [], business_sections: [] }, { sector: "inventado", bases: ["editorial"], tones: ["sobrio"], business_sections: [] }],
  };
  const { templates, sectores } = await loadTemplates(fakePool(rotas));
  assert.equal(templates.length, 2, "solo las que tienen base y tono del catálogo");
  assert.equal(sectores.hosteleria.tonos.length, 0);
  assert.equal(sectores.inventado, undefined);

  const vacio = await loadTemplates(fakePool({ templates: [], sectores: [] }));
  assert.deepEqual(vacio, { templates: [], sectores: {} });
});

test("loadTemplates con la tabla sin migrar devuelve catálogo vacío en vez de romper", async () => {
  const pool = {
    async query() {
      const e = new Error("relation \"design_templates\" does not exist");
      e.code = "42P01";
      throw e;
    },
  };
  const original = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await loadTemplates(pool), { templates: [], sectores: {} });
  } finally {
    console.warn = original;
  }
});

// ---------------------------------------------------------------------------
// 2. El job pasa el catálogo al agente (la prueba que faltaba)
// ---------------------------------------------------------------------------

test("el job pasa templates y las reglas de sector a runFastDesign", async () => {
  const visto = [];
  const { deps, calls } = fakeDeps(fakePool(), {
    runDesign: async (entrada) => {
      visto.push(entrada);
      // El ejecutor de verdad (`runFastDesign`) normaliza el brief antes de
      // dibujar; el doble tiene que hacer lo mismo o le pasa a `draftSite` una
      // forma que ese no acepta (sin teléfono, sin `propuestos`).
      const doc = draftSite(normalizeBrief(entrada.brief), entrada.presets[0]);
      return {
        doc,
        presetId: entrada.presets[0].id,
        inventory: {},
        plan: { pages: [{ id: "p", sections: [] }] },
        pending: [],
        findings6_4: [],
        findings6_5: [],
        warnings: [],
        checkpointId: "chk",
      };
    },
  });

  const r = await processDesignJob(deps, JOB);

  assert.equal(r.status, "ok");
  assert.equal(visto.length, 1, "el ejecutor se llamó una vez");
  const entrada = visto[0];
  // Lo que hoy falta y aquí se fija: las 24 plantillas viajan al agente.
  assert.equal(entrada.templates.length, 24);
  assert.ok(entrada.templates.some((t) => t.id === "ficha-calido"));
  // Y las reglas de sector de la base, no solo los ids.
  assert.deepEqual(entrada.sectores.salud.tonos, ["sobrio", "calido"]);
  assert.ok(!entrada.sectores.salud.tonos.includes("ludico"));
  assert.equal(calls.saved.length, 1);
});

// ---------------------------------------------------------------------------
// 3. Extremo a extremo: clínica con las 24 disponibles
// ---------------------------------------------------------------------------

test("brief de clínica con las 24: plantilla de salud, sin lúdico y en el documento", async () => {
  const pool = fakePool();
  const { templates } = await loadTemplates(pool);
  const { deps, calls } = fakeDeps(pool);

  // Varios `siteId`: el reparto por sitio no puede sacar un tono fuera de salud.
  for (let i = 0; i < 6; i += 1) {
    const r = await processDesignJob(deps, { ...JOB, runId: `run-${i}`, siteId: `sitio-${i}` });
    assert.equal(r.status, "ok");
    const doc = calls.saved.at(-1).doc;
    const elegida = templates.find((t) => t.id === doc.design.presetId);
    assert.ok(elegida !== undefined, `${doc.design.presetId} no es una plantilla del catálogo`);
    // El `presetId` del documento sale de la plantilla, no del preset viejo.
    assert.notEqual(doc.design.presetId, PRESET.id);
    assert.ok(["ficha", "retrato", "editorial"].includes(elegida.baseId), `${elegida.baseId} no es base de salud`);
    assert.ok(["sobrio", "calido"].includes(elegida.tonoId), `${elegida.tonoId} no es tono de salud`);
    assert.notEqual(elegida.tonoId, "ludico");
    // T-040a (enmienda): la tipografía sigue siendo la del tono elegido, pero la
    // PALETA la construye la dirección de arte — el catálogo no tiene negocios
    // locales y su paleta dejaba siete colores para todo el mercado. El tono
    // queda como semilla y traza.
    assert.equal(doc.theme.typography.family, elegida.typography.family);
    const direccion = doc.theme.direccion;
    assert.ok(direccion !== undefined, "el documento lleva dirección de arte");
    assert.deepEqual(doc.theme.colors, {
      ground: direccion.color.colores.ground,
      ink: direccion.color.colores.ink,
      accent: direccion.color.colores.accent,
    });
    // Sigue siendo un documento entregable.
    assert.equal(validateSiteDocument(doc).ok, true);
  }
});

// ---------------------------------------------------------------------------
// 4. Sin plantillas: el respaldo del preset viejo
// ---------------------------------------------------------------------------

test("sin plantillas, el respaldo es el preset viejo y el diseño sale válido", async () => {
  const { deps, calls } = fakeDeps(fakePool({ templates: [], sectores: [] }));
  const { out, lineas } = await conInfo(() => processDesignJob(deps, JOB));

  assert.equal(out.status, "ok");
  const doc = calls.saved[0].doc;
  assert.equal(doc.design.presetId, PRESET.id, "sin catálogo nuevo manda el preset de design_styles");
  // El tema lo calcula el camino de presets (`themeForProduct`), no la plantilla.
  assert.equal(typeof doc.theme.colors.accent, "string");
  assert.equal(validateSiteDocument(doc).ok, true);
  // Y no se inventa una traza de plantilla que no hubo.
  assert.ok(!lineas.some(([evento]) => evento === "design_template_choice"));
});

// ---------------------------------------------------------------------------
// 5. Traza: qué se registra y qué no
// ---------------------------------------------------------------------------

test("la traza design_template_choice lleva runId y source, y ningún dato del dueño", async () => {
  const { deps } = fakeDeps(fakePool());
  const { out, lineas } = await conInfo(() => processDesignJob(deps, JOB));

  assert.equal(out.status, "ok");
  const traza = lineas.find(([evento]) => evento === "design_template_choice");
  assert.ok(traza !== undefined, "no se registró la elección de plantilla");

  const cuerpo = traza[1];
  assert.deepEqual(Object.keys(cuerpo).sort(), ["base", "runId", "source", "templateId", "tone"]);
  assert.equal(cuerpo.runId, RUN);
  assert.ok(["modelo", "palabras_clave", "reparto_por_sitio", "encaje_por_sector"].includes(cuerpo.source));
  assert.equal(typeof cuerpo.base, "string");
  assert.equal(typeof cuerpo.tone, "string");
  assert.equal(cuerpo.templateId, `${cuerpo.base}-${cuerpo.tone}`);

  // Ni el nombre del negocio, ni el tipo, ni el brief, ni la ciudad: el log se
  // guarda y se comparte.
  const serializada = JSON.stringify(cuerpo);
  assert.doesNotMatch(serializada, /Gabinete|dental|clínica|Zaragoza|revisiones|600000000/i);
});

test("con plantillas, el presetId de la plantilla es el que llega al documento", async () => {
  const pool = fakePool();
  const { templates } = await loadTemplates(pool);
  const { deps, calls } = fakeDeps(pool);
  const { out } = await conInfo(() => processDesignJob(deps, JOB));

  assert.equal(out.status, "ok");
  const doc = calls.saved[0].doc;
  // La plantilla elegida es compatible con el sector y está en el documento.
  const compatibles = plantillasCompatibles("salud").map((p) => p.id);
  assert.ok(compatibles.includes(doc.design.presetId), `${doc.design.presetId} no es compatible con salud`);
  assert.ok(templates.some((t) => t.id === doc.design.presetId));
});

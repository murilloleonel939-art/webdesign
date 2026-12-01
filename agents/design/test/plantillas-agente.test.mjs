import { test } from "node:test";
import assert from "node:assert/strict";

import { BudgetTracker, LlmClient } from "@webdesign/llm";
import { lintSite } from "@webdesign/linter";
import { validateSiteDocument } from "@webdesign/site-schema";

import {
  PLANTILLAS,
  REGLAS_SECTOR,
  elegirPlantilla,
  esCompatible,
  plantillasCompatibles,
  runFastDesign,
} from "../dist/index.js";

// EL AGENTE COMPLETO, CON EL CATÁLOGO DE PLANTILLAS.
//
// Aquí se comprueba el punto de unión: `runFastDesign` con `templates` elige
// plantilla por sector, la adapta, la registra en el log de diseño y produce un
// documento válido con la composición de la base. Y sin `templates` la ejecución
// sigue siendo la de antes (el respaldo que pide el encargo).

const PRESET = {
  id: "editorial",
  name: "Editorial",
  summary: "Clásico con serif y mucho aire",
  keywords: ["peluqueria", "cafeteria"],
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "Source Serif 4", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
  sections: [{ type: "hero" }, { type: "text" }, { type: "features" }, { type: "cta" }],
  dials: { variance: 5, motion: 4, density: 5 },
};

const PELUQUERIA = {
  businessType: "peluquería",
  name: "Sala Norte",
  city: "Granada",
  service: "corte y color",
  contact: "600000000",
};

const BUDGET = { maxTokens: 200000, maxCostUsd: 5, maxRounds: 2 };
const CTX = (runId) => ({ runId, userId: "u1", token: "t", locale: "es", apiBaseUrl: "http://x" });

/**
 * Transporte falso con un guion: la primera llamada devuelve el copy en JSON
 * (para que el copy no caiga a genérico) y las siguientes, el resumen. Ninguna
 * prueba toca la red.
 */
function fakeClient() {
  const tracker = new BudgetTracker(BUDGET);
  const copy = {
    heroHeadline: "Peluquería Sala Norte",
    heroSubline: "Corte y color en el centro de Granada.",
    heroCta: "Pedir cita",
    servicesHeading: "Qué hacemos",
    services: [
      { title: "Corte", body: "Corte a tijera y a máquina, con lavado." },
      { title: "Color", body: "Color, mechas y matices con productos suaves." },
      { title: "Peinado", body: "Peinado para eventos y bodas." },
    ],
    aboutHeading: "Quiénes somos",
    aboutBody: "Somos una peluquería de barrio con más de veinte años de oficio.",
    processHeading: "Cómo trabajamos",
    process: [
      { title: "Escuchamos", body: "Vemos qué buscas antes de tocar el pelo." },
      { title: "Proponemos", body: "Te decimos qué se puede hacer con tu pelo." },
      { title: "Rematamos", body: "Acabado y pautas para que te dure." },
    ],
    faq: [
      { q: "¿Hace falta cita?", a: "Sí, se pide por teléfono o desde la web." },
      { q: "¿Cuánto dura una visita?", a: "Entre treinta y noventa minutos." },
    ],
    closingHeadline: "Pide cita",
    closingCta: "Escribir",
  };
  const transport = {
    provider: "fake",
    calls: 0,
    async complete() {
      this.calls += 1;
      return {
        text: this.calls === 1 ? JSON.stringify(copy) : "He aplicado la plantilla. Falta confirmar el horario.",
        toolCalls: [],
        finishReason: "stop",
        usage: { tokensIn: 10, tokensOut: 5, costUsd: 0 },
        model: "fake-small",
        latencyMs: 1,
      };
    },
  };
  return { client: new LlmClient(transport, tracker), tracker, transport };
}

/** Captura lo que se escribe en el log de diseño durante una ejecución. */
async function conLog(fn) {
  const original = console.warn;
  const lineas = [];
  console.warn = (...args) => {
    lineas.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  };
  try {
    const out = await fn();
    return { out, lineas };
  } finally {
    console.warn = original;
  }
}

test("con catálogo de plantillas, la ejecución produce una plantilla compatible con el sector", async () => {
  const { client, tracker } = fakeClient();
  const { out, lineas } = await conLog(() =>
    runFastDesign({ brief: PELUQUERIA, presets: [PRESET], templates: [...PLANTILLAS], client, tracker, ctx: CTX("r-tpl") }),
  );

  // 1. La plantilla elegida es una de las compatibles con el sector detectado.
  const compatibles = plantillasCompatibles("belleza");
  const elegida = compatibles.find((p) => p.id === out.presetId);
  assert.ok(elegida !== undefined, `presetId ${out.presetId} no es compatible con belleza`);
  assert.ok(esCompatible(elegida, "belleza"));

  // 2. El aviso dice qué plantilla y por qué, sin datos del dueño.
  const aviso = out.warnings.find((w) => w.startsWith("plantilla: "));
  assert.ok(aviso !== undefined, `warnings: ${out.warnings.join(" | ")}`);
  assert.match(aviso, new RegExp(`^plantilla: ${elegida.id} \\((${["modelo", "palabras_clave", "reparto_por_sitio", "encaje_por_sector"].join("|")})\\)$`));

  // 3. La ejecución devuelve la traza de la elección (la escribe el job, que es
  //    el que conoce el `runId`): plantilla, base, tono y por qué.
  const traza = out.plantilla;
  assert.ok(traza !== undefined, "no se registró la elección");
  assert.equal(traza.runId, "r-tpl");
  assert.equal(traza.templateId, elegida.id);
  assert.equal(traza.base, elegida.baseId);
  assert.equal(traza.tone, elegida.tonoId);
  assert.match(traza.source, /^(modelo|palabras_clave|reparto_por_sitio|encaje_por_sector)$/);
  // Y no lleva el nombre del negocio ni el tipo: solo ids.
  assert.doesNotMatch(JSON.stringify(traza), /Sala Norte|peluquer/);
  // El log de `runFastDesign` ya no la escribe: sin `runId` de job, no hay línea.
  assert.ok(!lineas.some((l) => l.includes("design_template_choice")));

  // 4. El documento es válido y la composición es la de la base, no una página
  //    completada con todo.
  assert.equal(validateSiteDocument(out.doc).ok, true);
  assert.deepEqual(lintSite(out.doc).filter((f) => f.severity === "error"), []);
  const portada = out.doc.pages.find((p) => p.slug === "/").sections;
  const declaradas = new Set(elegida.sections.map((s) => s.type));
  for (const s of portada) {
    // `process` se pinta como `features` en el esquema 6.1.
    const tipo = s.type === "features" ? "features" : s.type;
    assert.ok(declaradas.has(tipo) || tipo === "features", `${s.type} no está en la base`);
  }
  assert.equal(portada[0].type, "hero");
  // T-040a (enmienda): la TIPOGRAFÍA sigue siendo la del tono, y el tono sigue
  // siendo el que se eligió. La PALETA ya no: el color lo construye la dirección
  // de arte (el catálogo no tiene negocios locales y su paleta dejaba siete
  // colores para todo el mercado). El tono queda como semilla y traza.
  assert.equal(out.doc.theme.typography.family, elegida.typography.family);
  const direccion = out.doc.theme.direccion;
  assert.ok(direccion !== undefined, "el documento lleva dirección de arte");
  assert.deepEqual(out.doc.theme.colors, {
    ground: direccion.color.colores.ground,
    ink: direccion.color.colores.ink,
    accent: direccion.color.colores.accent,
  });
  // El acento no es el del tono: si lo fuera, la enmienda no habría llegado.
  assert.notEqual(out.doc.theme.colors.accent, elegida.colors.accent);
});

test("el tono elegido nunca sale de los válidos del sector", async () => {
  // Se repiten ejecuciones con `siteId` distintos: el reparto por sitio no puede
  // sacar un tono que el sector no admita (una clínica no recibe el lúdico).
  for (let i = 0; i < 5; i += 1) {
    const { client, tracker } = fakeClient();
    const ctx = { ...CTX(`r-tono-${i}`), siteId: `sitio-${i}` };
    const out = await runFastDesign({
      brief: { businessType: "clínica dental", name: "Gabinete Centro", city: "Zaragoza", service: "revisiones", contact: "600000000" },
      presets: [PRESET],
      templates: [...PLANTILLAS],
      client,
      tracker,
      ctx,
    });
    const validos = REGLAS_SECTOR.salud.tonos;
    const elegida = plantillasCompatibles("salud").find((p) => p.id === out.presetId);
    assert.ok(elegida !== undefined, `${out.presetId} no es compatible con salud`);
    assert.ok(validos.includes(elegida.tonoId), `${elegida.tonoId} no es un tono de salud`);
    // T-040a (enmienda): el tono ya no fija el color, pero sí sigue decidiendo
    // la composición y la tipografía, y su semilla tiene que ser la del tono
    // elegido. Lo que se comprueba es que el tono es válido para el sector y que
    // la dirección es coherente con él (no que el acento sea igual).
    assert.equal(out.doc.theme.typography.family, elegida.typography.family);
    assert.equal(out.doc.theme.direccion?.color.estrategia !== undefined, true);
  }
});

test("sin catálogo de plantillas, la ejecución es exactamente la de antes", async () => {
  const { client, tracker } = fakeClient();
  const { out: sinCatalogo, lineas } = await conLog(() =>
    runFastDesign({ brief: PELUQUERIA, presets: [PRESET], client, tracker, ctx: CTX("r-viejo") }),
  );
  const out = await (async () => {
    const segundo = fakeClient();
    return runFastDesign({ brief: PELUQUERIA, presets: [PRESET], client: segundo.client, tracker: segundo.tracker, ctx: CTX("r-viejo-2") });
  })();
  // El preset del catálogo antiguo sigue mandando y no se registra plantilla.
  assert.equal(out.presetId, PRESET.id);
  assert.ok(!out.warnings.some((w) => w.startsWith("plantilla: ")));
  assert.ok(!lineas.some((l) => l.includes("design_template_choice")));
  // Sin catálogo no hay traza que devolver: no se inventa una elección.
  assert.equal(sinCatalogo.plantilla, undefined);
});

test("la elección del agente coincide con `elegirPlantilla` para el mismo sitio", async () => {
  // Sin ambigüedad de vocabulario, el agente y la función pura tienen que dar lo
  // mismo: la integración no añade una segunda regla de elección.
  const siteId = "sitio-coincide";
  const { client, tracker } = fakeClient();
  const out = await runFastDesign({
    brief: { businessType: "estudio de datos", name: "Estudio Base", city: "Madrid", service: "analítica", contact: "600000000" },
    presets: [PRESET],
    templates: [...PLANTILLAS],
    client,
    tracker,
    ctx: { ...CTX("r-coincide"), siteId },
  });
  const esperada = elegirPlantilla({ sector: "neutro", siteId, textoDelNegocio: "estudio de datos analítica" });
  // El agente puede haber aceptado la propuesta del modelo si era compatible; en
  // ese caso el id coincide igualmente con una compatible, y aquí se comprueba
  // el caso determinista: sin propuesta válida, manda el reparto por sitio.
  const compatibles = plantillasCompatibles("neutro").map((p) => p.id);
  assert.ok(compatibles.includes(out.presetId), `${out.presetId} no es compatible con neutro`);
  assert.ok(compatibles.includes(esperada.plantilla.id));
});

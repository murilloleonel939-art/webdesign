import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  entryPoints: [new URL("../ui/design-chat-flow.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  write: false,
  platform: "node",
});
const mod = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { QUESTIONS, buildPayload, isSendKey, undoMessage, resumeFrom, pollDecision, pollDelay, shouldAutoStart, ownerPrompt, isRunId } = mod;

test("QUESTIONS tiene solo 2 preguntas y sin keys city/service", () => {
  assert.equal(QUESTIONS.length, 2);
  for (const q of QUESTIONS) {
    assert.notEqual(q.key, "city");
    assert.notEqual(q.key, "service");
  }
});

test("buildPayload sin datos y sin prompt devuelve null", () => {
  assert.equal(buildPayload({}, undefined, ""), null);
});

test("buildPayload con solo nombre envia brief.name y sin prompt", () => {
  const r = buildPayload({ name: "Café Aurora" }, undefined, "");
  assert.deepEqual(r.brief, { name: "Café Aurora" });
  assert.equal(r.prompt, "");
});

test("buildPayload une initialPrompt y composerText con '. ' y recorta a 500", () => {
  const r = buildPayload({}, "hola", "mundo");
  assert.equal(r.prompt, "hola. mundo");

  const largo = "a".repeat(600);
  const r2 = buildPayload({}, largo, "");
  assert.equal(r2.prompt.length, 500);
});

test("buildPayload marca cambio explícito solo si el dueño escribió en el compositor", () => {
  // T-027: la marca decide si el rediseño conserva los textos del dueño. Tiene
  // que salir de dónde escribió, no de comparar textos: la frase de creación del
  // sitio también viaja en `prompt` y no es una petición de cambio.
  assert.equal(buildPayload({}, "quiero una web para mi café", "").changeRequest, false);
  assert.equal(buildPayload({}, undefined, "cambia el titular a Café Aurora").changeRequest, true);
  assert.equal(buildPayload({ name: "Café" }, undefined, "  ").changeRequest, false);
});

test("isSendKey", () => {
  assert.equal(isSendKey({ key: "Enter", shiftKey: false, isComposing: false }), true);
  assert.equal(isSendKey({ key: "Enter", shiftKey: true, isComposing: false }), false);
  assert.equal(isSendKey({ key: "Enter", shiftKey: false, isComposing: true }), false);
});

test("undoMessage traduce estados HTTP", () => {
  assert.equal(undoMessage(200, {}).kind, "ok");
  assert.equal(undoMessage(409, { error: "edited_after" }).kind, "confirm");
  assert.equal(undoMessage(401, {}).kind, "gone");
  assert.equal(undoMessage(404, {}).kind, "gone");
  assert.equal(undoMessage(500, {}).kind, "retry");
});

test("ningun text incluye codigos HTTP", () => {
  const codigos = ["200", "409", "401", "404", "500"];
  const casos = [
    undoMessage(200, {}),
    undoMessage(409, { error: "edited_after" }),
    undoMessage(401, {}),
    undoMessage(404, {}),
    undoMessage(500, {}),
  ];
  for (const c of casos) {
    for (const cod of codigos) {
      assert.equal(c.text.includes(cod), false);
    }
  }
});

test("resumeFrom(null) devuelve asking", () => {
  assert.deepEqual(resumeFrom(null, 1000), { phase: "asking" });
});

// Los runId de prueba tienen la forma que valida el servidor (`[0-9a-f-]{36}`):
// resumeFrom ya no reanuda el sondeo con una cadena de otra forma (ver mas abajo).
const RUN_A = "11111111-1111-1111-1111-111111111111";
const RUN_B = "22222222-2222-2222-2222-222222222222";

test("resumeFrom con status running devuelve running con runId", () => {
  const r = resumeFrom({ runId: RUN_A, status: "running", startedAt: "2024-01-01T00:00:00.000Z" }, 999);
  assert.equal(r.phase, "running");
  assert.equal(r.runId, RUN_A);
  assert.equal(r.startedAt, Date.parse("2024-01-01T00:00:00.000Z"));

  const sinFecha = resumeFrom({ runId: RUN_B, status: "running" }, 999);
  assert.equal(sinFecha.startedAt, 999);
});

test("resumeFrom con status ok devuelve done ok true y elapsed correcto", () => {
  const r = resumeFrom({
    runId: "r3",
    status: "ok",
    stopReason: "listo",
    startedAt: "2024-01-01T00:00:00.000Z",
    endedAt: "2024-01-01T00:00:10.000Z",
  }, 0);
  assert.deepEqual(r, { phase: "done", runId: "r3", ok: true, status: "ok", stopReason: "listo", elapsed: 10 });
});

test("resumeFrom con status failed devuelve done ok false", () => {
  const r = resumeFrom({ runId: "r4", status: "failed", stopReason: null }, 0);
  assert.equal(r.phase, "done");
  assert.equal(r.ok, false);
  assert.equal(r.elapsed, 0);
});

test("pollDecision: running y menos de 10 min sigue sondeando", () => {
  assert.equal(pollDecision("running", 0), "keep");
  assert.equal(pollDecision("running", 90000), "keep");
  assert.equal(pollDecision("running", 599999), "keep");
});

test("pollDecision: running y 10 min o mas pasa a stalled", () => {
  assert.equal(pollDecision("running", 600000), "stalled");
  assert.equal(pollDecision("running", 700000), "stalled");
});

test("pollDecision: un estado definido distinto de running es done", () => {
  assert.equal(pollDecision("ok", 100), "done");
  assert.equal(pollDecision("failed", 700000), "done");
  assert.equal(pollDecision("budget_exhausted", 0), "done");
});

test("pollDecision: sin estado todavia (undefined) sigue sondeando", () => {
  assert.equal(pollDecision(undefined, 0), "keep");
  assert.equal(pollDecision(undefined, 700000), "keep");
});

test("pollDelay: 2s antes de 90s, 4s desde los 90s", () => {
  assert.equal(pollDelay(0), 2000);
  assert.equal(pollDelay(89999), 2000);
  assert.equal(pollDelay(90000), 4000);
  assert.equal(pollDelay(600000), 4000);
});

test("shouldAutoStart: true solo con prompt no vacio y sin ejecucion previa", () => {
  assert.equal(shouldAutoStart("Una cafetería", false), true);
});

test("shouldAutoStart: false si ya hubo una ejecucion previa", () => {
  assert.equal(shouldAutoStart("Una cafetería", true), false);
});

test("shouldAutoStart: false sin prompt", () => {
  assert.equal(shouldAutoStart("", false), false);
  assert.equal(shouldAutoStart("   ", false), false);
});

// Bug: el chat pintaba la idea del diseno (doc.design.idea) como si fuera el
// mensaje del cliente. El texto del cliente esta en doc.design.brief.
test("ownerPrompt: usa design.brief, no la idea del diseno", () => {
  const doc = {
    design: { brief: "buffet de abogados en barranquilla", idea: "Terracota y crema: cercano, artesanal, sin estridencias." },
  };
  assert.equal(ownerPrompt(doc), "buffet de abogados en barranquilla");
});

test("ownerPrompt: un sitio recien creado trae el texto del dueno en idea y brief vacio", () => {
  // initialDoc (apps/platform/src/api.ts): design: { brief: "", idea, ... }
  const doc = { design: { brief: "", idea: "quiero una pagina web para un buffet de abogados" } };
  assert.equal(ownerPrompt(doc), "quiero una pagina web para un buffet de abogados");
});

test("ownerPrompt: recorta espacios de los dos campos", () => {
  assert.equal(ownerPrompt({ design: { brief: "  con brief  ", idea: "idea" } }), "con brief");
  assert.equal(ownerPrompt({ design: { brief: "   ", idea: "  con idea  " } }), "con idea");
});

test("ownerPrompt: sin datos devuelve cadena vacia (el chat no pinta burbuja)", () => {
  assert.equal(ownerPrompt({ design: { brief: "", idea: "" } }), "");
  assert.equal(ownerPrompt({ design: {} }), "");
  assert.equal(ownerPrompt(null), "");
  assert.equal(ownerPrompt(undefined), "");
  assert.equal(ownerPrompt({}), "");
});

// El agente compone `design.brief` con los campos, asi que la burbuja mostraba
// "buffet de abogados en barranquilla" y no la frase que escribio el dueno. La
// frase literal vive ahora en `design.ownerPrompt`.
test("ownerPrompt: prefiere la frase literal guardada por el agente", () => {
  const doc = {
    design: {
      ownerPrompt: "quiero una pagina web para un buffet de abogados en barranquilla",
      brief: "buffet de abogados en barranquilla",
      idea: "Terracota y crema: cercano, artesanal, sin estridencias.",
    },
  };
  assert.equal(ownerPrompt(doc), "quiero una pagina web para un buffet de abogados en barranquilla");
});

test("ownerPrompt: documento disenado antes del campo, cae al brief compuesto", () => {
  assert.equal(ownerPrompt({ design: { brief: "buffet de abogados en barranquilla", idea: "idea" } }),
    "buffet de abogados en barranquilla");
});

test("ownerPrompt: documento sin disenar usa idea (brief vacio) y arranca solo", () => {
  const frase = "quiero una pagina web para un buffet de abogados";
  const doc = { design: { ownerPrompt: "", brief: "", idea: frase } };
  assert.equal(ownerPrompt(doc), frase);
  assert.equal(shouldAutoStart(ownerPrompt(doc), false), true);
});

// El producto no promete marcas ni pide confirmar datos que ya no existen: el
// agente rechaza cualquier documento con el marcador
// (agents/design/src/draft.ts: "borrador invalido: contiene el marcador
// pendiente"), asi que no hay nada que anunciar ni que revisar por su nombre.
// Si alguien vuelve a copiar esa frase en la interfaz, esto falla.
const uiSrc = (f) => readFileSync(new URL(`../ui/${f}`, import.meta.url).pathname, "utf8");

test("la interfaz no habla de datos pendientes ni de confirmar marcas", () => {
  for (const f of ["panel.tsx", "DesignChat.tsx", "design-chat-flow.ts", "StyleStart.tsx"]) {
    const src = uiSrc(f);
    assert.doesNotMatch(src, /pendiente de confirmar/i, `${f} nombra el marcador`);
    assert.doesNotMatch(src, /datos? por confirmar/i, `${f} pide confirmar datos`);
  }
});

test("el cierre del chat invita a pedir cambios, sin contar nada", () => {
  assert.match(uiSrc("DesignChat.tsx"), /Listo\. Si quieres cambiar algo, dímelo con tus palabras\./);
});

test("el sondeo del 409 termina cuando el run ya no existe, no gira para siempre", () => {
  // No hay prueba de DOM: se fija el contrato del componente. El servidor
  // responde 404 a un run que ya no se ve (design-runs.test.mjs P08), y con
  // eso pollOnce debe cerrar en «El diseño no pudo completarse» devolviendo
  // "stop": waitFor solo sigue mientras pollOnce diga "continue".
  const src = uiSrc("DesignChat.tsx");
  const cierre = src.match(/if \(!r\.ok\) \{\s*setPhase\("done"\);\s*setRunOk\(false\);\s*setMessage\("El diseño no pudo completarse[^"]*"\);\s*return "stop";\s*\}/);
  assert.ok(cierre, "pollOnce debe cerrar con «El diseño no pudo completarse» y devolver \"stop\" cuando el run ya no se ve");
  // Ese corte va antes de leer el cuerpo del run: si cayera a pollDecision
  // con status undefined, el sondeo seguiría para siempre.
  assert.ok(src.indexOf("if (!r.ok) {") < src.indexOf("run = await r.json()"), "el corte por !r.ok debe preceder a la lectura del run");
  // El bucle solo continúa con "continue": cualquier "stop" lo acaba.
  assert.match(src, /const polled = await pollOnce\(runId, startedAtMs\);\s*if \(polled === "stop"\) return;/);
  // La rama 409 conecta el runId que trae el cuerpo con ese mismo sondeo.
  assert.match(src, /if \(res\.status === 409 \|\| body\.error === "run_in_progress"\) \{[\s\S]*?await waitFor\(body\.runId, startedAtMs\);/);
});

// Deuda de Security (BAJO): el `runId` que llega en un cuerpo de respuesta no es
// de fiar. Se usa para construir la URL de sondeo y la de deshacer, asi que el
// cliente comprueba su forma con la misma expresion que el servidor
// (apps/platform/src/server.ts: `[0-9a-f-]{36}`) antes de interpolarlo.
const RUN_OK = "0f8fad5b-d9cb-469f-a165-70867728950e";

test("isRunId acepta solo la forma que valida el servidor", () => {
  assert.equal(isRunId(RUN_OK), true);
  assert.equal(isRunId("------------------------------------"), true); // la expresion del servidor lo admite
  for (const malo of ["../../etc/passwd", "no-es-uuid", "", "0f8fad5b-d9cb-469f-a165-70867728950", RUN_OK + "x", "0f8fad5b-d9cb-469f-a165-70867728950g"]) {
    assert.equal(isRunId(malo), false, `${JSON.stringify(malo)} no deberia pasar`);
  }
  assert.equal(isRunId(undefined), false);
  assert.equal(isRunId(null), false);
  assert.equal(isRunId(42), false);
});

test("resumeFrom no reanuda el sondeo con un runId sin forma valida", () => {
  for (const malo of ["../../etc/passwd", "no-es-uuid"]) {
    const r = resumeFrom({ runId: malo, status: "running" }, 1000);
    assert.deepEqual(r, { phase: "asking" }, `un runId ${JSON.stringify(malo)} no debe reanudar nada`);
  }
  assert.equal(resumeFrom({ runId: RUN_OK, status: "running" }, 1000).phase, "running");
});

test("un 409 con runId sin forma valida no pide /design-runs/… y muestra el aviso de espera", () => {
  // No hay prueba de DOM: se fija el contrato del componente sobre su fuente.
  const src = uiSrc("DesignChat.tsx");

  // Un solo helper construye la URL como unica interpolacion del runId.
  const url = src.match(/function runUrl\(siteId: string, runId: string\): string \| null \{\s*if \(!isRunId\(runId\)\) return null;\s*return `\/api\/sites\/\$\{encodeURIComponent\(siteId\)\}\/design-runs\/\$\{encodeURIComponent\(runId\)\}`;\s*\}/);
  assert.ok(url, "runUrl debe validar la forma y codificar siteId y runId");
  const interpolaciones = src.match(/design-runs\/\$\{[^`]*\}/g) ?? [];
  assert.deepEqual(interpolaciones, ["design-runs/${encodeURIComponent(runId)}"],
    "el runId solo puede interpolarse dentro de runUrl");

  // El 409 solo sigue el run si tiene forma valida; si no, aviso de espera.
  assert.match(src, /if \(res\.status === 409 \|\| body\.error === "run_in_progress"\) \{\s*if \(isRunId\(body\.runId\)\) \{[\s\S]*?await waitFor\(body\.runId, startedAtMs\);[\s\S]*?setError\(BUSY_TEXT\);/);
  assert.match(src, /const BUSY_TEXT = "Ya hay un diseño en marcha para este sitio\. Espera a que termine/);

  // Los otros dos sitios donde un runId llega de una respuesta: 202 y reanudacion.
  assert.match(src, /if \(!res\.ok \|\| !isRunId\(body\.runId\)\)/);
  assert.match(src, /if \(resumed\.phase === "running"\) \{\s*setRunId\(resumed\.runId\);/);

  // Sondeo y deshacer pasan por el helper y no por una URL armada a mano.
  assert.match(src, /const url = runUrl\(siteId, runId\);\s*if \(!url\) return "stop";/);
  assert.match(src, /const url = runUrl\(siteId, runId\);\s*if \(!url\) return;/);
  assert.match(src, /await api\(`\$\{url\}\/undo`/);
});

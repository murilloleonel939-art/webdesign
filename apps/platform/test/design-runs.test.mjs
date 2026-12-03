import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { createApp } from "../dist/server.js";
import { FAST_BUDGET, designAgent } from "@webdesign/agent-design";
import { cerrarServidor } from "./server-close-util.mjs";

// Ruta de diseño con IA (spec 9.1, punto A del encargo).
//
// Sin Postgres ni Redis: lo que se fija aqui es la PUERTA, no el agente.
//   1. sin sesion no se encola nada (401);
//   2. un sitio ajeno no se distingue de uno inexistente (404, no 403);
//   3. un brief que no vale se rechaza antes de crear la ejecucion (400);
//   4. sin Redis la respuesta es 503 controlada, no un proceso muerto;
//   5. el tope de tokens del run es el del agente rapido, no un numero suelto.
//
// `createApp` con un pool falso permite llegar hasta el INSERT y comprobar que
// lo que se escribe es lo que dice la especificacion (9.1 y 14.1).

const SITE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";
const COOKIE = "sid=token-de-prueba";

/**
 * Pool falso: `resolveSession` consulta `auth_lookup_session` con el pool
 * directo y el resto va por `withUser`. Se contestan las dos cosas y se anota
 * cada sentencia para poder afirmar sobre el INSERT.
 */
function fakePool({
  owns = true, run = undefined, session = true, draftRev = 0, draftDoc = undefined,
  checkpoint = undefined, latest = undefined,
  // Guardas de T-038: lo que devolveria la base si hubiera una ejecucion
  // activa, una recien creada (dedupe) o cuota consumida.
  activeRun = undefined, recentRun = undefined, quotaUsed = 0, quotaOldest = undefined,
} = {}) {
  const seen = [];
  const client = {
    async query(sql, params) {
      seen.push({ sql, params });
      if (/FROM sites WHERE id = \$1/.test(sql)) return { rows: owns ? [{ "?column?": 1 }] : [] };
      // Guardas de T-038. Van antes que `latest` porque comparten tabla y
      // prefijo de WHERE; se distinguen por lo propio de cada consulta.
      if (/status = 'running' AND ended_at IS NULL/.test(sql)) return { rows: activeRun ? [{ id: activeRun }] : [] };
  if (/make_interval\(secs =>/.test(sql)) return { rows: recentRun ? [{ id: recentRun }] : [] };
      if (/count\(\*\)::int AS n/.test(sql)) return { rows: [{ n: quotaUsed, oldest: quotaOldest ?? null }] };
      // `latest` va antes: su WHERE no lleva `id = $1`, pero se comprueba por
      // el texto completo para no depender del orden de las reglas.
      if (/FROM agent_runs\s+WHERE site_id = \$1 AND user_id = \$2/.test(sql)) return { rows: latest ? [latest] : [] };
      if (/FROM agent_runs WHERE id = \$1/.test(sql)) return { rows: run ? [run] : [] };
      if (/FROM draft_checkpoints/.test(sql)) return { rows: checkpoint ? [checkpoint] : [] };
      // `saveDraft` lee la revision actual con candado de fila.
      if (/SELECT rev FROM site_drafts/.test(sql)) return { rows: draftRev > 0 ? [{ rev: draftRev }] : [] };
      // `loadDraft` trae revision y documento.
      if (/SELECT rev, doc FROM site_drafts/.test(sql)) {
        return { rows: draftRev > 0 ? [{ rev: draftRev, doc: draftDoc ?? { schemaVersion: 1 } }] : [] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = {
    async query(sql, params) {
      seen.push({ sql, params });
      if (/auth_lookup_session/.test(sql)) return { rows: session ? [{ id: "s1", user_id: USER }] : [] };
      return { rows: [] };
    },
    async connect() { return client; },
  };
  return { pool, seen, sql: () => seen.map((q) => q.sql).join("\n"), find: (re) => seen.find((q) => re.test(q.sql)) };
}

/** Servidor real sobre un pool falso: se prueba la puerta HTTP de verdad. */
function start(pool) {
  return new Promise((resolve) => {
    const server = createApp({ pool }).listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function call(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1", port, path, method,
        headers: {
          host: "panel.example.com",
          ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
          cookie: COOKIE,
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, json: text ? JSON.parse(text) : undefined }));
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const withServer = async (poolOpts, fn) => {
  const fake = fakePool(poolOpts);
  const { server, port } = await start(fake.pool);
  try {
    await fn({ port, fake });
  } finally {
    await cerrarServidor(server);
  }
};

test("P01 sin sesion no se encola nada: 401 y ni un INSERT", async () => {
  await withServer({ session: false }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { error: "unauthorized" });
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
  });
});

test("P02 un sitio ajeno responde 404, igual que uno que no existe", async () => {
  // Sin fila en `sites` para este usuario, RLS no la devuelve. Un 403 diria
  // "existe pero no es tuyo", que es justo lo que no hay que contar.
  await withServer({ owns: false }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, { error: "not_found" });
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
  });
});

test("P03 un brief vacio no vale: 400 antes de crear la ejecucion", async () => {
  // `quickBriefSchema` admite los cinco campos opcionales, pero el agente no
  // puede escribir nada sin un solo dato: el brief con todo vacio se rechaza
  // aqui y no llega a gastar una ejecucion.
  await withServer({}, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, {});
    assert.equal(r.status, 400);
    assert.deepEqual(r.json, { error: "invalid_brief" });
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
  });
});

test("P04 un dato demasiado largo tampoco pasa", async () => {
  await withServer({}, async ({ port }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "x".repeat(200) });
    assert.equal(r.status, 400);
  });
});

test("P05 sin Redis: 503 controlado, ejecucion cerrada y token revocado", async () => {
  const saved = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  try {
    await withServer({}, async ({ port, fake }) => {
      const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
      // Lo que importa: hay respuesta y el proceso sigue vivo. Un rechazo sin
      // capturar aqui tumbaba el servidor y el proxy devolvia 502.
      assert.equal(r.status, 503);
      assert.deepEqual(r.json, { error: "agent_unavailable" });
      assert.match(fake.sql(), /UPDATE agent_runs SET status = 'error'/);
      assert.match(fake.sql(), /UPDATE agent_tokens SET revoked_at = now\(\)/);
    });
  } finally {
    if (saved !== undefined) process.env.REDIS_URL = saved;
  }
});

test("P06 el run se crea con el agente y el tope de tokens reales", async () => {
  delete process.env.REDIS_URL;
  try {
    await withServer({}, async ({ port, fake }) => {
      await call(port, "POST", `/api/sites/${SITE}/design-runs`, {
        businessType: "cafetería", name: "Café Aurora", city: "Valencia",
      });
      const insert = fake.find(/INSERT INTO agent_runs/);
      assert.ok(insert, "no se creo la ejecucion");
      // 9.1: el `agent_id` es el del agente que corre, no un alias suelto.
      assert.equal(insert.params[1], designAgent.id);
      // 14.1: el tope queda fijado al arrancar y sale del presupuesto rapido.
      assert.equal(insert.params[5], FAST_BUDGET.maxTokens);
      assert.equal(insert.params[2], USER);
      assert.equal(insert.params[3], SITE);
      // El token se emite con el scope del gateway y el de escritura del sitio:
      // la ruta de fotos registra los assets con `site:write`. Acotado a este sitio.
      const token = fake.find(/INSERT INTO agent_tokens/);
      assert.ok(token);
      assert.deepEqual(token.params[2], ["llm:complete", "site:write"]);
      assert.equal(token.params[3], SITE);
    });
  } finally {
    if (process.env.REDIS_URL !== undefined) delete process.env.REDIS_URL;
  }
});

test("P07 el estado solo se devuelve a su dueno, y solo estado y motivo", async () => {
  await withServer({ run: { status: "ok", stop_reason: "Diseno aplicado" } }, async ({ port, fake }) => {
    const r = await call(port, "GET", `/api/sites/${SITE}/design-runs/${RUN}`);
    assert.equal(r.status, 200);
    // Nada de tokens, ids internos ni el documento: el panel solo necesita esto.
    assert.deepEqual(r.json, { status: "ok", stopReason: "Diseno aplicado" });
    const q = fake.find(/FROM agent_runs WHERE id = \$1/);
    assert.ok(q);
    // El filtro por dueno va en el SQL: RLS sola no basta si alguien reusa id.
    assert.match(q.sql, /user_id = \$3/);
    assert.deepEqual(q.params, [RUN, SITE, USER]);
  });
});

test("P08 una ejecucion ajena o inexistente responde 404", async () => {
  await withServer({ run: undefined }, async ({ port }) => {
    const r = await call(port, "GET", `/api/sites/${SITE}/design-runs/${RUN}`);
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, { error: "not_found" });
  });
});

test("P09 los metodos que no tocan responden 405, no 404", async () => {
  await withServer({}, async ({ port }) => {
    assert.equal((await call(port, "DELETE", `/api/sites/${SITE}/design-runs`)).status, 405);
    assert.equal((await call(port, "POST", `/api/sites/${SITE}/design-runs/${RUN}`)).status, 405);
  });
});

test("P10 el id del sitio se valida antes de tocar la base", async () => {
  await withServer({}, async ({ port, fake }) => {
    // Ni siquiera coincide el patron: la ruta no es esta.
    const r = await call(port, "POST", "/api/sites/no-es-uuid/design-runs", { name: "x" });
    assert.equal(r.status, 404);
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
  });
});

// --- Deshacer y reanudar (punto A del encargo) ------------------------------

test("P11 deshacer sin sesion responde 401 y no escribe nada", async () => {
  await withServer({ session: false }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs/${RUN}/undo`, {});
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { error: "unauthorized" });
    assert.equal(/INSERT INTO audit_log|UPDATE site_drafts|INSERT INTO site_drafts/.test(fake.sql()), false);
  });
});

test("P12 deshacer sobre un sitio ajeno responde 404", async () => {
  // Mismo criterio que el resto: un sitio que no es del dueno no se distingue
  // de uno inexistente, y no se toca ni el borrador ni la auditoria.
  await withServer({ owns: false }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs/${RUN}/undo`, {});
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, { error: "not_found" });
    assert.equal(/INSERT INTO audit_log/.test(fake.sql()), false);
  });
});

test("P13 pedir la ultima ejecucion sin ninguna responde 404", async () => {
  // El panel usa esto para reanudar el chat; sin ejecuciones no hay nada que
  // reanudar, y no se inventa una respuesta vacia.
  await withServer({ latest: undefined }, async ({ port, fake }) => {
    const r = await call(port, "GET", `/api/sites/${SITE}/design-runs/latest`);
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, { error: "not_found" });
    const q = fake.find(/FROM agent_runs\s+WHERE site_id = \$1 AND user_id = \$2/);
    assert.ok(q, "la consulta de la ultima ejecucion no se hizo");
    // Filtra por dueno en el SQL: RLS sola no basta.
    assert.deepEqual(q.params, [SITE, USER]);
  });
});

// --- Herencia del brief en un rediseño (T-028) -------------------------------

test("P14 con borrador, un cuerpo vacío hereda el brief y no se rechaza", async () => {
  // El dueño pide un rediseño desde el chat sin volver a dar sus datos: el panel
  // manda el cuerpo vacío. Antes eso era un 400 y, más tarde, un sitio encogido a
  // landing. Ahora el brief se completa con lo que ya sabe el borrador.
  const doc = {
    meta: { name: "Clínica Dental Sonrisa" },
    design: { brief: "clínica dental en Medellín", ownerPrompt: "" },
    pages: [{ id: "p", slug: "/", seo: {}, sections: [{ id: "s_c", type: "contact", props: { email: "hola@sonrisadental.co" } }] }],
  };
  const saved = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  try {
    await withServer({ draftRev: 3, draftDoc: doc }, async ({ port, fake }) => {
      const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, {});
      // Llega hasta la cola: sin Redis la respuesta es 503, no un brief inválido.
      assert.equal(r.status, 503);
      assert.deepEqual(r.json, { error: "agent_unavailable" });
      // Se leyó el borrador antes de decidir, y la ejecución se creó.
      const leido = fake.find(/SELECT rev, doc FROM site_drafts WHERE site_id = \$1$/);
      assert.ok(leido, "no se leyó el borrador del sitio");
      assert.deepEqual(leido.params, [SITE]);
      assert.match(fake.sql(), /INSERT INTO agent_runs/);
    });
  } finally {
    if (saved !== undefined) process.env.REDIS_URL = saved;
  }
});

test("P15 sin borrador el cuerpo vacío sigue siendo 400", async () => {
  // Sin documento del que heredar no hay nada que completar: se mantiene el
  // corte de P03 y no se gasta una ejecución en un brief sin un solo dato.
  await withServer({ draftRev: 0 }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, {});
    assert.equal(r.status, 400);
    assert.deepEqual(r.json, { error: "invalid_brief" });
    assert.deepEqual(fake.find(/SELECT rev, doc FROM site_drafts WHERE site_id = \$1$/)?.params, [SITE]);
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
  });
});

// --- Guardas de la puerta (T-038, hallazgo medio de Security) ----------------
//
// El panel puede pulsar dos veces, y un cliente hostil puede inundar la ruta:
// cada ejecucion gasta hasta 5 busquedas de fotos (T-035). Las tres guardas se
// apoyan en el estado real de `agent_runs`, no en memoria del proceso.

const ACTIVE_SQL = /status = 'running' AND ended_at IS NULL/;
const DEDUPE_SQL = /make_interval\(secs =>/;
const QUOTA_SQL = /count\(\*\)::int AS n/;

test("P16 con una ejecucion en marcha el sitio responde 409 y no crea otra", async () => {
  await withServer({ activeRun: RUN }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    assert.equal(r.status, 409);
    assert.deepEqual(r.json.error, "run_in_progress");
    // El cuerpo dice cual es la ejecucion viva y algo legible para el panel.
    assert.equal(r.json.runId, RUN);
    assert.equal(typeof r.json.message, "string");
    assert.ok(r.json.message.length > 0);
    // Ni ejecucion ni token nuevos: no se gasta una sola busqueda.
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
    assert.equal(/INSERT INTO agent_tokens/.test(fake.sql()), false);
    // El estado que se consulta es el de la tabla: `running` sin cerrar, y con
    // ventana de frescura para que una ejecucion huerfana no bloquee el sitio.
    const q = fake.find(ACTIVE_SQL);
    assert.ok(q, "no se consulto la ejecucion activa");
    assert.match(q.sql, /FROM agent_runs/);
    assert.deepEqual(q.params, [SITE, USER, 20]);
  });
});

test("P17 agotada la cuota por usuario: 429, con limite y espera, sin crear run", async () => {
  const oldest = new Date(Date.now() - 10 * 60 * 1000);
  await withServer({ quotaUsed: 10, quotaOldest: oldest }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    assert.equal(r.status, 429);
    assert.equal(r.json.error, "quota_exceeded");
    assert.equal(r.json.limit, 10);
    assert.equal(r.json.windowMinutes, 60);
    // La espera sale del run mas viejo de la ventana: no es un numero inventado.
    assert.ok(r.json.retryAfterSeconds > 0 && r.json.retryAfterSeconds <= 50 * 60,
      `espera fuera de rango: ${r.json.retryAfterSeconds}`);
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
    const q = fake.find(QUOTA_SQL);
    assert.ok(q, "no se conto el consumo del usuario");
    assert.match(q.sql, /FROM agent_runs/);
    assert.deepEqual(q.params, [USER, 60]);
  });
});

test("P18 una peticion igual recien atendida devuelve el mismo run y no crea otro", async () => {
  await withServer({ recentRun: RUN }, async ({ port, fake }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    // 202 igual que un run nuevo: el panel sigue con el mismo `runId` y no ve
    // un error por haber pulsado dos veces.
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { runId: RUN });
    assert.equal(/INSERT INTO agent_runs/.test(fake.sql()), false);
    assert.equal(/INSERT INTO agent_tokens/.test(fake.sql()), false);
    const q = fake.find(DEDUPE_SQL);
    assert.ok(q, "no se miro la ultima ejecucion del sitio");
    // La clave es el hash del brief, no una ventana a ciegas: dos redisenos
    // distintos seguidos tienen que poder lanzarse.
    assert.equal(q.params[0], SITE);
    assert.equal(q.params[1], USER);
    assert.match(q.params[2], /^[0-9a-f]{64}$/);
    assert.equal(q.params[3], 60);
    // Y solo se reutiliza una ejecucion viva o terminada bien: tras un fallo el
    // dueno puede reintentar lo mismo sin esperar.
    assert.match(q.sql, /status IN \('running', 'ok'\)/);
  });
});

test("P19 una ejecucion terminada deja lanzar otra, aunque cuente para la cuota", async () => {
  // El run anterior termino (no esta 'running') y esta fuera de la ventana de
  // dedupe, pero dentro de la hora: la cuota lo cuenta y aun asi se permite.
  delete process.env.REDIS_URL;
  try {
    await withServer({ quotaUsed: 9 }, async ({ port, fake }) => {
      const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
      // Sin Redis la respuesta es 503, pero la ejecucion SI se creo: la puerta
      // no bloqueo. Es lo que demuestra que el estado terminal no cierra la via.
      assert.equal(r.status, 503);
      assert.match(fake.sql(), /INSERT INTO agent_runs/);
      // Y la guarda no mira el estado terminal: solo `running` sin cerrar.
      assert.match(fake.find(ACTIVE_SQL).sql, /AND ended_at IS NULL/);
    });
  } finally {
    if (process.env.REDIS_URL !== undefined) delete process.env.REDIS_URL;
  }
});

test("P20 el orden de las guardas: activo manda, y el dedupe manda sobre la cuota", async () => {
  // Con run activo y cuota agotada, lo que se cuenta es el 409: es la causa
  // inmediata y la que el panel puede resolver.
  await withServer({ activeRun: RUN, quotaUsed: 10 }, async ({ port }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "run_in_progress");
  });
  // Una repeticion no crea run: no debe gastar cuota ni devolver 429.
  await withServer({ recentRun: RUN, quotaUsed: 10 }, async ({ port }) => {
    const r = await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { runId: RUN });
  });
});

test("P21 la clave del dedupe sale del brief validado, y se guarda como hash", async () => {
  // Sin Redis la peticion acaba en 503, pero la clave ya se calculo y viaja en
  // la consulta: es lo unico que hace falta mirar.
  delete process.env.REDIS_URL;
  const keyOf = async (body) => {
    let key;
    await withServer({}, async ({ port, fake }) => {
      await call(port, "POST", `/api/sites/${SITE}/design-runs`, body);
      key = fake.find(DEDUPE_SQL)?.params[2];
      const insert = fake.find(/INSERT INTO agent_runs/);
      // La misma clave se escribe en `trace_id`: sin eso el dedupe no veria
      // nunca su propio rastro.
      assert.equal(insert.params[6], key, "trace_id no lleva la clave de la peticion");
      assert.match(insert.sql, /trace_id/);
    });
    return key;
  };
  try {
    const base = await keyOf({ name: "Café Aurora", businessType: "cafetería" });
    // Un campo que el esquema no admite no cambia la peticion: la clave se
    // calcula sobre el brief validado, no sobre el cuerpo crudo.
    assert.equal(await keyOf({ name: "Café Aurora", businessType: "cafetería", inventado: "x" }), base);
    // El orden de las claves tampoco: es el mismo brief.
    assert.equal(await keyOf({ businessType: "cafetería", name: "Café Aurora" }), base);
    // Un prompt SI cambia lo que se le pide al agente (viaja como descripción).
    assert.notEqual(await keyOf({ name: "Café Aurora", businessType: "cafetería", prompt: "cambia el titular" }), base);
    // Y pedir un cambio explicito tampoco es la misma peticion que un rediseno.
    assert.notEqual(await keyOf({ name: "Café Aurora", businessType: "cafetería", changeRequest: true }), base);
  } finally {
    if (process.env.REDIS_URL !== undefined) delete process.env.REDIS_URL;
  }
});

test("P22 las guardas y el INSERT van bajo dos locks, usuario y sitio, en ese orden", async () => {
  // Dos peticiones a la vez podrian pasar las guardas antes de que ninguna
  // escriba. Los dos locks van ANTES de mirar nada: si se tomaran despues, la
  // segunda ya habria leido el estado viejo. El del usuario tiene que ir antes
  // que el del sitio, siempre, para que dos transacciones no se esperen en
  // sentidos opuestos (ver P24).
  delete process.env.REDIS_URL;
  try {
    await withServer({}, async ({ port, fake }) => {
      await call(port, "POST", `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" });
      const locks = fake.seen.filter((q) => /pg_advisory_xact_lock/.test(q.sql));
      assert.equal(locks.length, 2, "hacen falta los dos locks: usuario y sitio");
      assert.deepEqual(locks[0].params, [`design-run:user:${USER}`]);
      assert.deepEqual(locks[1].params, [`design-run:site:${SITE}`]);
      // Espacios de nombres distintos: uno por nivel, para que el hash de un
      // usuario no pueda caer sobre el de un sitio.
      assert.match(locks[0].sql, /pg_advisory_xact_lock\(4721,/);
      assert.match(locks[1].sql, /pg_advisory_xact_lock\(4722,/);
      const guardIdx = fake.seen.findIndex((q) => ACTIVE_SQL.test(q.sql));
      const insertIdx = fake.seen.findIndex((q) => /INSERT INTO agent_runs/.test(q.sql));
      const lastLockIdx = fake.seen.indexOf(locks[1]);
      assert.ok(lastLockIdx < guardIdx, "se tomo el lock despues de mirar la ejecucion activa");
      assert.ok(guardIdx < insertIdx, "se inserto antes de pasar las guardas");
    });
  } finally {
    if (process.env.REDIS_URL !== undefined) delete process.env.REDIS_URL;
  }
});

// --- Concurrencia real (T-038, hallazgo de Testing) -------------------------
//
// `fakePool` contesta siempre lo mismo, asi que no puede demostrar que dos
// peticiones simultaneas se serialicen: con el, las dos pasarian. Aqui va un
// pool falso CON ESTADO que modela lo unico que importa:
//   - una fila insertada no existe hasta el COMMIT (como en Postgres);
//   - `pg_advisory_xact_lock` encola a quien pide la misma clave y libera al
//     COMMIT o al ROLLBACK.
// Ademas la cuenta de cuota espera a que llegue otra cuenta (o 60 ms, lo que
// antes pase): si el codigo no serializa al usuario, las dos cuentan a la vez.
// Se prefiere el rendez-vous a un `sleep` fijo para que el test no dependa de
// donde caiga el planificador.
function racingPool({ userIds, seed = [] }) {
  const rows = seed.map((r, i) => ({ id: `seed-${i}`, ended_at: null, trace_id: null, ...r }));
  const locks = new Map();
  const stats = { counting: 0, maxCounting: 0, lockKeys: [] };
  const tokenOf = new Map(userIds.map((u, i) => [createHash("sha256").update(`tok-${i}`).digest("hex"), u]));

  // Primera barrera: la abre la segunda cuenta que llega. Si no llega ninguna
  // (el codigo si serializa), se cierra sola a los 60 ms.
  const turnaround = { waiters: [], open: false };
  const awaitOtherCount = () => new Promise((resolve) => {
    if (turnaround.open) { resolve(); return; }
    turnaround.waiters.push(resolve);
    if (turnaround.waiters.length >= 2) {
      turnaround.open = true;
      turnaround.waiters.forEach((wake) => wake());
    }
    setTimeout(resolve, 60);
  });

  // Cola por clave: el siguiente en la misma clave no entra hasta que el
  // anterior suelta.
  const acquire = async (key) => {
    const prev = locks.get(key) ?? Promise.resolve();
    let release;
    const mine = new Promise((r) => { release = r; });
    locks.set(key, prev.then(() => mine));
    await prev;
    return release;
  };
  const inWindow = (row, minutes) =>
    new Date(row.started_at).getTime() > Date.now() - minutes * 60 * 1000;

  const client = () => {
    const tx = { pending: [], held: [] };
    const demux = async (sql, params) => {
      if (/^BEGIN/.test(sql)) return { rows: [] };
      if (/^COMMIT/.test(sql)) {
        rows.push(...tx.pending);
        tx.pending = [];
        tx.held.reverse().forEach((release) => release());
        return { rows: [] };
      }
      if (/^ROLLBACK/.test(sql)) {
        tx.pending = [];
        tx.held.forEach((release) => release());
        tx.held = [];
        return { rows: [] };
      }
      if (/pg_advisory_xact_lock/.test(sql)) {
        stats.lockKeys.push(params[0]);
        tx.held.push(await acquire(params[0]));
        return { rows: [] };
      }
      // Pertenencia del sitio: en estas pruebas los sitios son del usuario.
      if (/FROM sites WHERE id = \$1/.test(sql)) return { rows: [{ "?column?": 1 }] };
      if (ACTIVE_SQL.test(sql)) {
        const [siteId, userId, minutes] = params;
        const hit = rows.filter((r) => r.site_id === siteId && r.user_id === userId
          && r.status === "running" && r.ended_at === null && inWindow(r, minutes));
        return { rows: hit.length ? [{ id: hit[hit.length - 1].id }] : [] };
      }
      if (DEDUPE_SQL.test(sql)) {
        const [siteId, userId, key, seconds] = params;
        const hit = rows.filter((r) => r.site_id === siteId && r.user_id === userId
          && r.trace_id === key && ["running", "ok"].includes(r.status) && inWindow(r, seconds / 60));
        return { rows: hit.length ? [{ id: hit[hit.length - 1].id }] : [] };
      }
      if (QUOTA_SQL.test(sql)) {
        const [userId, minutes] = params;
        stats.counting += 1;
        stats.maxCounting = Math.max(stats.maxCounting, stats.counting);
        await awaitOtherCount();
        const mine = rows.filter((r) => r.user_id === userId && inWindow(r, minutes));
        stats.counting -= 1;
        const oldest = mine.map((r) => new Date(r.started_at).getTime()).sort((a, b) => a - b)[0];
        return { rows: [{ n: mine.length, oldest: oldest === undefined ? null : new Date(oldest) }] };
      }
      if (/INSERT INTO agent_runs/.test(sql)) {
        tx.pending.push({
          id: params[0], user_id: params[2], site_id: params[3], status: "running",
          started_at: new Date(), ended_at: null, trace_id: params[6],
        });
        return { rows: [] };
      }
      if (/UPDATE agent_runs SET status/.test(sql)) {
        const row = rows.find((r) => r.id === params[0]);
        if (row) { row.status = "error"; row.ended_at = new Date(); }
        return { rows: [] };
      }
      return { rows: [] };
    };
    return {
      async query(sql, params = []) {
        // Un respiro por sentencia: sin esto las dos peticiones no se cruzarian
        // y el test no probaria nada.
        await new Promise((r) => setImmediate(r));
        return demux(sql, params);
      },
      release() {},
    };
  };

  const pool = {
    async query(sql, params = []) {
      if (/auth_lookup_session/.test(sql)) {
        const userId = tokenOf.get(params[0]);
        return { rows: userId ? [{ id: `s-${userId}`, user_id: userId }] : [] };
      }
      return { rows: [] };
    },
    async connect() { return client(); },
  };
  return { pool, rows, stats };
}

/** `call` con cookie propia, para hablar como dos usuarios distintos. */
function callAs(port, path, body, cookie) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1", port, path, method: "POST",
        headers: {
          host: "panel.example.com",
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          cookie,
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, json: text ? JSON.parse(text) : undefined }));
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}

/** N ejecuciones del usuario, ya cerradas y dentro de la hora. */
function usedRuns(userId, n, siteId) {
  return Array.from({ length: n }, (_, i) => ({
    user_id: userId,
    site_id: siteId ?? SITE,
    status: "ok",
    started_at: new Date(Date.now() - (30 - i) * 60 * 1000),
  }));
}

test("P23 mismo usuario en sitios distintos: la cuota se evalua de una en una", async () => {
  // Con 9 hechas, dos peticiones a la vez a sitios DISTINTOS pasaban las dos el
  // limite y dejaban 11. El lock por sitio no las veia: no compartian clave.
  delete process.env.REDIS_URL;
  try {
    const sites = [SITE, OTHER];
    const fake = racingPool({ userIds: [USER], seed: usedRuns(USER, 9) });
    const { server, port } = await start(fake.pool);
    try {
      const [a, b] = await Promise.all([
        callAs(port, `/api/sites/${sites[0]}/design-runs`, { name: "Café Aurora" }, "sid=tok-0"),
        callAs(port, `/api/sites/${sites[1]}/design-runs`, { name: "Bar Central" }, "sid=tok-0"),
      ]);
      const codes = [a.status, b.status].sort();
      // Sin Redis, la que pasa la puerta cierra la ejecucion con 503: lo que se
      // mira es que UNA la pasa (llega al INSERT) y la otra se queda en 429.
      assert.deepEqual(codes, [429, 503], `respuestas inesperadas: ${codes.join(", ")}`);
      // El limite no se rebasa: 9 de antes mas una sola nueva.
      assert.equal(fake.rows.length, 10, `quedaron ${fake.rows.length} ejecuciones`);
      // Y la serializacion es del usuario: la cuota nunca se miro dos veces a la vez.
      assert.equal(fake.stats.maxCounting, 1, "dos cuentas de cuota simultaneas del mismo usuario");
      // La clave del lock es la del usuario, no la del sitio.
      assert.ok(fake.stats.lockKeys.includes(`design-run:user:${USER}`));
      assert.equal(fake.stats.lockKeys.filter((k) => k.startsWith("design-run:user:")).length, 2);
    } finally {
      await cerrarServidor(server);
    }
  } finally {
    if (process.env.REDIS_URL !== undefined) delete process.env.REDIS_URL;
  }
});

test("P24 dos usuarios distintos no se bloquean entre si", async () => {
  // El lock por usuario no puede convertirse en un cuello de botella global: si
  // dos duenos piden a la vez, los dos pasan (cada uno con su cuota) y sus
  // cuentas se solapan.
  delete process.env.REDIS_URL;
  try {
    const A = "55555555-5555-4555-8555-555555555555";
    const B = "66666666-6666-4666-8666-666666666666";
    const fake = racingPool({ userIds: [A, B], seed: [...usedRuns(A, 9), ...usedRuns(B, 9, OTHER)] });
    const { server, port } = await start(fake.pool);
    try {
      const [a, b] = await Promise.all([
        callAs(port, `/api/sites/${SITE}/design-runs`, { name: "Café Aurora" }, "sid=tok-0"),
        callAs(port, `/api/sites/${OTHER}/design-runs`, { name: "Bar Central" }, "sid=tok-1"),
      ]);
      // Los dos pasan la puerta (503 es el entorno sin Redis) y ninguno ve 429.
      assert.deepEqual([a.status, b.status], [503, 503], "un usuario bloqueo al otro");
      assert.equal(fake.rows.length, 20);
      // Se solaparon en la cuenta: cada uno con su lock, sin esperar al otro.
      assert.equal(fake.stats.maxCounting, 2, "las cuentas no se solaparon: estan serializadas de mas");
      assert.ok(fake.stats.lockKeys.includes(`design-run:user:${A}`));
      assert.ok(fake.stats.lockKeys.includes(`design-run:user:${B}`));
    } finally {
      await cerrarServidor(server);
    }
  } finally {
    if (process.env.REDIS_URL !== undefined) delete process.env.REDIS_URL;
  }
});

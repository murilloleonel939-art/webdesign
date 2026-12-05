import { test } from "node:test";
import assert from "node:assert/strict";

// `GET /healthz`: no debe mentir. Comprueba las variables imprescindibles sin
// llamar al proveedor (eso gastaria dinero y colgaria el chequeo) y sin tocar
// la base de datos (el pool se crea al importar, pero esta ruta no consulta).
//
// Variables antes de importar: `providerModelId`/`designPricing` y el propio
// `pg.Pool` leen el entorno al cargar el modulo o al usarse; se fijan antes del
// import dinamico para que el modulo arranque en un estado conocido.
process.env["LLM_PROVIDER_API_KEY"] = "sk-prueba-no-real";
process.env["DATABASE_URL"] = "postgres://prueba/prueba";

const { server } = await import("../dist/server.js");

/** Hace una peticion HTTP real contra el servidor en un puerto efimero. */
async function withServer(fn) {
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const { port } = server.address();
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Pone/quita variables de entorno durante la prueba y las restaura al salir. */
async function withEnv(vars, fn) {
  const before = {};
  for (const k of Object.keys(vars)) {
    before[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("/healthz sin LLM_PROVIDER_API_KEY responde 503 y lista la variable que falta", async () => {
  await withEnv({ LLM_PROVIDER_API_KEY: undefined }, async () => {
    await withServer(async (base) => {
      const res = await fetch(`${base}/healthz`);
      const body = await res.json();
      assert.equal(res.status, 503);
      assert.equal(body.ok, false);
      assert.ok(body.missing.includes("LLM_PROVIDER_API_KEY"));
    });
  });
});

test("/healthz sin DATABASE_URL responde 503 y lista la variable que falta", async () => {
  await withEnv({ DATABASE_URL: undefined }, async () => {
    await withServer(async (base) => {
      const res = await fetch(`${base}/healthz`);
      const body = await res.json();
      assert.equal(res.status, 503);
      assert.ok(body.missing.includes("DATABASE_URL"));
    });
  });
});

test("/healthz con las dos variables definidas responde 200 { ok: true }", async () => {
  await withEnv({ LLM_PROVIDER_API_KEY: "sk-prueba-no-real", DATABASE_URL: "postgres://prueba/prueba" }, async () => {
    await withServer(async (base) => {
      const res = await fetch(`${base}/healthz`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.deepEqual(body, { ok: true });
    });
  });
});

test("la respuesta de /healthz nunca contiene el valor de la clave", async () => {
  await withEnv({ LLM_PROVIDER_API_KEY: "sk-prueba-no-real", DATABASE_URL: "postgres://prueba/prueba" }, async () => {
    await withServer(async (base) => {
      const res = await fetch(`${base}/healthz`);
      const text = await res.text();
      assert.ok(!text.includes("sk-prueba-no-real"));
    });
  });
  // Tambien en el caso 503: el nombre de la variable se expone, su valor nunca.
  await withEnv({ LLM_PROVIDER_API_KEY: undefined, DATABASE_URL: "postgres://prueba/prueba" }, async () => {
    await withServer(async (base) => {
      const res = await fetch(`${base}/healthz`);
      const text = await res.text();
      assert.ok(!text.includes("sk-prueba-no-real"));
    });
  });
});

// --- Esquema de `/v1/complete`: el campo opcional `sinRazonamiento` ---------
//
// El esquema se comprueba ANTES de autorizar, así que un cuerpo inválido se
// rechaza con 400 sin base de datos de verdad: la petición válida sigue su
// camino y muere en `authorize` (503 con la DATABASE_URL falsa de arriba).
// Esa diferencia (400 vs 503) es la que dice si el campo se validó o se ignoró.

/** Cuerpo mínimo válido; `runId` es un UUID porque el esquema lo exige. */
function cuerpoValido(extra = {}) {
  return {
    runId: "8f1f0a9e-3f5a-4a1e-9d1d-1f0a5b7c9d11",
    model: "design",
    messages: [{ role: "user", content: "hola" }],
    maxOutputTokens: 2000,
    ...extra,
  };
}

/** POST a `/v1/complete` con la cabecera de token que la ruta exige. */
async function completa(base, cuerpo) {
  const res = await fetch(`${base}/v1/complete`, {
    method: "POST",
    headers: { authorization: "Bearer token-de-prueba", "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  return { status: res.status, body: await res.json() };
}

test("sin token /v1/complete responde 401 antes de mirar el cuerpo", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/v1/complete`, { method: "POST", body: "{}" });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "missing_token" });
  });
});

test("sinRazonamiento con un valor que no es booleano es 400 invalid_request", async () => {
  await withServer(async (base) => {
    const { status, body } = await completa(base, cuerpoValido({ sinRazonamiento: "si" }));
    assert.equal(status, 400);
    assert.equal(body.error, "invalid_request");
  });
});

test("sinRazonamiento es opcional: el cuerpo viejo pasa la validación", async () => {
  await withServer(async (base) => {
    const { status } = await completa(base, cuerpoValido());
    // No es 400: el esquema lo acepta y el fallo llega después, en la base.
    assert.notEqual(status, 400);
    assert.equal(status, 503);
  });
});

test("sinRazonamiento true y false también pasan la validación", async () => {
  for (const valor of [true, false]) {
    await withServer(async (base) => {
      const { status, body } = await completa(base, cuerpoValido({ sinRazonamiento: valor }));
      assert.notEqual(status, 400, `sinRazonamiento=${valor}: ${JSON.stringify(body)}`);
      assert.equal(status, 503);
    });
  }
});

// --- Log del 502: motivo visible en stderr, sin secretos --------------------
//
// No se prueba aqui end-to-end contra `/v1/complete` porque esa ruta exige
// `DATABASE_URL` real (autorizacion y presupuesto viven en Postgres) antes de
// llegar siquiera al transporte: montar esa cadena solo para este test seria
// una prueba fragil que depende de infraestructura, no del log en si. Se deja
// dicho en vez de inventar un test debil: la forma exacta del log (reason,
// code, message recortado/sin saltos, run, model) se revisa en el diff de
// `logProviderFailure` en `src/server.ts`.
test("aviso: el log del 502 end-to-end no se prueba aqui (requiere DATABASE_URL real); ver nota en el archivo", () => {
  assert.ok(true);
});

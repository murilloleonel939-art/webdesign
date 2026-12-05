// El transporte del Director contra `llm-gateway`: sin red y sin base.
// Se inyectan `pg` (un pool de mentira) y `fetch`: la prueba mira el orden de las
// consultas, el `jti` de la cabecera y qué pasa cuando algo falla.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_LLAMADAS_EN_VUELO,
  TOKENS_MAX,
  TIMEOUT_MS,
  USUARIO_POR_DEFECTO,
  crearSemaforo,
  crearTransporteDirector,
  poolCompartido,
  transporteDesdeEntorno,
} from "../src/gateway/transporte.ts";
import type { ClienteBase, PoolBase } from "../src/gateway/transporte.ts";

const GATEWAY = "http://llm-gateway:3001";
const BASE = "postgres://postgres:local-only@postgres:5432/webdesign";
const USUARIO = "d5432d64-4323-4ade-a14e-d05af932dd48";

type Consulta = { texto: string; valores: unknown[] };

/** Pool de mentira: apunta cada consulta y devuelve lo que se le diga. */
function poolFalso(opciones: { fallarEn?: string } = {}): {
  pool: PoolBase;
  consultas: Consulta[];
} {
  const consultas: Consulta[] = [];
  const cliente: ClienteBase = {
    query: (texto: string, valores: unknown[] = []) => {
      if (opciones.fallarEn !== undefined && texto.includes(opciones.fallarEn)) {
        return Promise.reject(new Error("la base dijo que no"));
      }
      consultas.push({ texto, valores });
      return Promise.resolve({ rows: [], rowCount: 1 });
    },
    release: () => undefined,
  };
  return { consultas, pool: { connect: () => Promise.resolve(cliente) } };
}

/** `fetch` de mentira: guarda la petición y contesta lo que se le pida. */
function fetchFalso(respuesta: () => Promise<Response>): {
  fetch: typeof fetch;
  peticiones: { url: string; init: RequestInit }[];
} {
  const peticiones: { url: string; init: RequestInit }[] = [];
  const falso = ((url: string, init: RequestInit) => {
    peticiones.push({ url, init });
    return respuesta();
  }) as unknown as typeof fetch;
  return { fetch: falso, peticiones };
}

function respuestaJson(cuerpo: unknown, estado = 200): Response {
  return {
    ok: estado >= 200 && estado < 300,
    status: estado,
    json: () => Promise.resolve(cuerpo),
  } as unknown as Response;
}

/** Toma lo que se escribe en stderr y devuelve el original para soltarlo. */
function capturarStderr(): { escrituras: string[]; restaurar: () => void } {
  const escrituras: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((trozo: string | Uint8Array) => {
    escrituras.push(String(trozo));
    return true;
  }) as typeof process.stderr.write;
  return {
    escrituras,
    restaurar: () => {
      process.stderr.write = original;
    },
  };
}

/** Un transporte listo para una sola llamada, con todo inyectado. */
function montar(opciones: {
  respuesta?: () => Promise<Response>;
  fallarEn?: string;
  timeoutMs?: number;
  sinBase?: boolean;
  ahora?: () => Date;
}) {
  const { pool, consultas } = poolFalso(
    opciones.fallarEn === undefined ? {} : { fallarEn: opciones.fallarEn },
  );
  const { fetch, peticiones } = fetchFalso(
    opciones.respuesta ?? (() => Promise.resolve(respuestaJson({ text: "HOLA" }))),
  );
  let poolsCreados = 0;
  const transporte = crearTransporteDirector({
    gatewayUrl: GATEWAY,
    databaseUrl: BASE,
    userId: USUARIO,
    fetchImpl: fetch,
    crearPool: () => {
      poolsCreados += 1;
      return opciones.sinBase === true ? { connect: () => Promise.reject(new Error("sin base")) } : pool;
    },
    ...(opciones.timeoutMs === undefined ? {} : { timeoutMs: opciones.timeoutMs }),
    ...(opciones.ahora === undefined ? {} : { ahora: opciones.ahora }),
  });
  return { transporte, consultas, peticiones, poolsCreados: () => poolsCreados };
}

const LLAMADA = { sistema: "SISTEMA", usuario: "MATERIAL DEL CLIENTE", maxSalida: 3000 };

test("la ejecución y el token se insertan antes de llamar al gateway", async () => {
  const { transporte, consultas, peticiones } = montar({});
  await transporte.completo(LLAMADA);

  const textos = consultas.map((consulta) => consulta.texto.trim());
  const run = textos.findIndex((texto) => texto.startsWith("INSERT INTO agent_runs"));
  const token = textos.findIndex((texto) => texto.startsWith("INSERT INTO agent_tokens"));
  assert.ok(run >= 0, "falta el INSERT de agent_runs");
  assert.ok(token > run, "el token va después de la ejecución");
  assert.equal(peticiones.length, 1);
  const cierre = textos.findIndex((texto) => texto.startsWith("UPDATE agent_runs"));
  assert.ok(cierre > token, "el cierre va después de la llamada");
});

test("la ejecución se abre 'running' con agent_id, modelo 'design' y tope 20000", async () => {
  const { transporte, consultas } = montar({});
  await transporte.completo(LLAMADA);

  const insert = consultas.find((consulta) => consulta.texto.includes("INSERT INTO agent_runs"));
  assert.ok(insert !== undefined);
  assert.match(insert.texto, /'atelier'/);
  assert.match(insert.texto, /'running'/);
  assert.match(insert.texto, /'design'/);
  assert.ok(insert.valores.includes(TOKENS_MAX), "falta el tope de tokens");
  assert.equal(TOKENS_MAX, 20000);
  assert.ok(insert.valores.includes(USUARIO), "falta el user_id");
  assert.match(insert.texto, /site_id[\s\S]*NULL/, "site_id va nulo");
});

test("el trace_id es el hash del material, nunca el texto del cliente", async () => {
  const { transporte, consultas } = montar({});
  await transporte.completo(LLAMADA);

  const insert = consultas.find((consulta) => consulta.texto.includes("INSERT INTO agent_runs"));
  assert.ok(insert !== undefined);
  const trace = insert.valores.find(
    (valor) => typeof valor === "string" && /^[0-9a-f]{64}$/.test(valor),
  );
  assert.ok(trace !== undefined, "el trace_id no es un sha256 en hexadecimal");
  assert.ok(
    !insert.valores.some((valor) => valor === LLAMADA.usuario || valor === LLAMADA.sistema),
    "el material del cliente se ha guardado tal cual",
  );
});

test("el jti viaja en la cabecera y en el cuerpo van el runId y las dos partes", async () => {
  const { transporte, consultas, peticiones } = montar({});
  await transporte.completo(LLAMADA);

  const token = consultas.find((consulta) => consulta.texto.includes("INSERT INTO agent_tokens"));
  const run = consultas.find((consulta) => consulta.texto.includes("INSERT INTO agent_runs"));
  assert.ok(token !== undefined && run !== undefined);

  const jti = token.valores[0];
  const runId = run.valores[0];
  assert.equal(typeof jti, "string");
  assert.match(token.texto, /llm:complete/);
  assert.ok(token.valores.includes(runId as string), "el token apunta a su ejecución");

  const peticion = peticiones[0];
  assert.ok(peticion !== undefined);
  assert.equal(peticion.url, `${GATEWAY}/v1/complete`);
  const cabeceras = new Headers(peticion.init.headers);
  assert.equal(cabeceras.get("authorization"), `Bearer ${String(jti)}`);
  const cuerpo = JSON.parse(String(peticion.init.body));
  assert.equal(cuerpo.runId, runId);
  assert.equal(cuerpo.model, "design");
  assert.equal(cuerpo.maxOutputTokens, LLAMADA.maxSalida);
  assert.equal(cuerpo.maxOutputTokens, 3000, "el tope del Director son 3000 tokens");
  assert.deepEqual(cuerpo.messages, [
    { role: "system", content: LLAMADA.sistema },
    { role: "user", content: LLAMADA.usuario },
  ]);
});

test("cada petición pide sin razonamiento", async () => {
  // El razonamiento del proveedor gastaba 2.400–3.100 tokens de salida antes de
  // escribir el JSON. Se pide desactivado en TODAS las peticiones, no solo en
  // las del reintento: el tope de salida es el mismo para todas.
  const { transporte, peticiones } = montar({});
  await transporte.completo(LLAMADA);
  assert.equal(peticiones.length, 1);
  const cuerpo = JSON.parse(String(peticiones[0]?.init.body));
  assert.equal(cuerpo.sinRazonamiento, true);
});

test("el token dura quince minutos desde la marca de arranque", async () => {
  const { transporte, consultas } = montar({ ahora: () => new Date("2026-12-05T12:00:00.000Z") });
  await transporte.completo(LLAMADA);
  const token = consultas.find((consulta) => consulta.texto.includes("INSERT INTO agent_tokens"));
  assert.ok(token !== undefined);
  const expira = token.valores.find((valor) => typeof valor === "string" && String(valor) !== "");
  assert.equal(new Date(String(token.valores[2])).toISOString(), "2026-12-05T12:15:00.000Z");
  assert.ok(expira !== undefined);
});

test("SET LOCAL app.user_id va dentro de la transacción, en las dos", async () => {
  const { transporte, consultas } = montar({});
  await transporte.completo(LLAMADA);

  const marcas = consultas
    .map((consulta, indice) => ({ texto: consulta.texto.trim(), indice }))
    .filter((consulta) => consulta.texto.startsWith("SET LOCAL app.user_id"));
  assert.equal(marcas.length, 2, "una marca por transacción (alta y cierre)");
  for (const marca of marcas) {
    assert.ok(
      consultas[marca.indice - 1]?.texto.trim().startsWith("BEGIN"),
      "la marca va dentro de una transacción abierta",
    );
    assert.match(marca.texto, /app\.user_id\s*=\s*'[0-9a-f-]{36}'/i);
  }
});

test("con texto la ejecución cierra en 'ok' y el texto se devuelve", async () => {
  const { transporte, consultas } = montar({
    respuesta: () => Promise.resolve(respuestaJson({ text: "{\"direccion\":\"tostado\"}" })),
  });
  const texto = await transporte.completo(LLAMADA);
  assert.equal(texto, "{\"direccion\":\"tostado\"}");

  const cierre = consultas.find((consulta) => consulta.texto.includes("UPDATE agent_runs"));
  assert.ok(cierre !== undefined);
  assert.match(cierre.texto, /ended_at/);
  assert.equal(cierre.valores[0], "ok");
});

test("sin texto la ejecución cierra en 'error' y se devuelve cadena vacía", async () => {
  const { transporte, consultas } = montar({
    respuesta: () => Promise.resolve(respuestaJson({ text: "   " })),
  });
  assert.equal(await transporte.completo(LLAMADA), "");

  const cierre = consultas.find((consulta) => consulta.texto.includes("UPDATE agent_runs"));
  assert.ok(cierre !== undefined);
  assert.equal(cierre.valores[0], "error");
});

test("401, 502, red caída y respuesta ilegible devuelven '' sin lanzar", async () => {
  const casos: ((() => Promise<Response>) | Error)[] = [
    () => Promise.resolve(respuestaJson({ error: "token" }, 401)),
    () => Promise.resolve(respuestaJson({ error: "arriba" }, 502)),
    new Error("sin red"),
    () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error("x")) } as unknown as Response),
    // Un `text` que no es cadena tampoco es texto: se trata como vacío.
    () => Promise.resolve(respuestaJson({ text: 42 })),
  ];
  for (const caso of casos) {
    const { transporte, consultas } = montar({
      respuesta: caso instanceof Error ? () => Promise.reject(caso) : caso,
    });
    assert.equal(await transporte.completo(LLAMADA), "");
    const cierre = consultas.find((consulta) => consulta.texto.includes("UPDATE agent_runs"));
    assert.ok(cierre !== undefined, "un fallo también cierra la ejecución");
    assert.equal(cierre.valores[0], "error");
  }
});

test("sin respuesta en el plazo devuelve '' y cierra en error", async () => {
  const { transporte, consultas } = montar({
    respuesta: () => new Promise<Response>(() => undefined),
    timeoutMs: 20,
  });
  assert.equal(await transporte.completo(LLAMADA), "");
  const cierre = consultas.find((consulta) => consulta.texto.includes("UPDATE agent_runs"));
  assert.ok(cierre !== undefined);
  assert.equal(cierre.valores[0], "error");
});

test("si la base no responde al abrir, no se llama al gateway", async () => {
  const { transporte, peticiones } = montar({ fallarEn: "INSERT INTO agent_runs" });
  assert.equal(await transporte.completo(LLAMADA), "");
  assert.equal(peticiones.length, 0);
});

test("sin variables no toca ni la red ni la base", async () => {
  const { fetch, peticiones } = fetchFalso(() => Promise.resolve(respuestaJson({ text: "NO" })));
  const transporte = crearTransporteDirector({ fetchImpl: fetch, crearPool: () => {
    throw new Error("no debería abrirse un pool");
  } });
  assert.equal(await transporte.completo(LLAMADA), "");
  assert.equal(peticiones.length, 0);

  assert.equal(transporteDesdeEntorno({}), null);
  assert.equal(transporteDesdeEntorno({ LLM_GATEWAY_URL: GATEWAY }), null);
  assert.equal(
    transporteDesdeEntorno({ LLM_GATEWAY_URL: GATEWAY, DATABASE_URL: BASE }),
    null,
    "falta ATELIER_USER_ID",
  );
});

test("con las tres variables el servidor usa el Director y el usuario por defecto", () => {
  const transporte = transporteDesdeEntorno({
    LLM_GATEWAY_URL: GATEWAY,
    DATABASE_URL: BASE,
    ATELIER_USER_ID: USUARIO,
  });
  assert.notEqual(transporte, null);
  assert.equal(USUARIO_POR_DEFECTO, USUARIO);
});

test("un user_id que no es un UUID no llega a la base", async () => {
  const consultas: Consulta[] = [];
  const { fetch, peticiones } = fetchFalso(() => Promise.resolve(respuestaJson({ text: "NO" })));
  const transporte = crearTransporteDirector({
    gatewayUrl: GATEWAY,
    databaseUrl: BASE,
    userId: "no-es-uuid'; DROP TABLE agent_runs; --",
    fetchImpl: fetch,
    crearPool: () => ({
      connect: () =>
        Promise.resolve({
          query: (texto: string, valores: unknown[] = []) => {
            consultas.push({ texto, valores });
            return Promise.resolve({});
          },
          release: () => undefined,
        }),
    }),
  });
  assert.equal(await transporte.completo(LLAMADA), "");
  assert.equal(consultas.length, 0);
  assert.equal(peticiones.length, 0);
});

test("el plazo por defecto es 150 s y ATELIER_DIRECTOR_TIMEOUT_MS lo cambia", async () => {
  // El default: 150_000, por encima de los 140 s del Director.
  assert.equal(TIMEOUT_MS, 150_000);

  // Con ATELIER_DIRECTOR_TIMEOUT_MS=20: una respuesta que tarda 200 ms se corta.
  // Con el plazo por defecto: la misma respuesta llega.
  // En ambos casos se inyecta un pool de mentira para que el INSERT no falle.
  const { pool } = poolFalso();
  const { fetch: fetchLento } = fetchFalso(
    () => new Promise<Response>((resolver) => setTimeout(() => resolver(respuestaJson({ text: "TARDE" })), 200)),
  );

  const conVariable = crearTransporteDirector({
    gatewayUrl: GATEWAY,
    databaseUrl: BASE,
    userId: USUARIO,
    fetchImpl: fetchLento,
    crearPool: () => pool,
    entorno: { ATELIER_DIRECTOR_TIMEOUT_MS: "20" },
  });
  assert.equal(await conVariable.completo(LLAMADA), "", "ATELIER_DIRECTOR_TIMEOUT_MS no se respeta");

  // Con el pool nuevo (el anterior ya usó sus conexiones) y plazo largo:
  const { pool: pool2 } = poolFalso();
  const { fetch: fetchLento2 } = fetchFalso(
    () => new Promise<Response>((resolver) => setTimeout(() => resolver(respuestaJson({ text: "TARDE" })), 50)),
  );
  const sinVariable = crearTransporteDirector({
    gatewayUrl: GATEWAY,
    databaseUrl: BASE,
    userId: USUARIO,
    fetchImpl: fetchLento2,
    crearPool: () => pool2,
    // Sin ATELIER_DIRECTOR_TIMEOUT_MS: el plazo sale de TIMEOUT_MS (150 s).
    // La respuesta llega a los 50 ms: tiene que pasar.
  });
  assert.equal(await sinVariable.completo(LLAMADA), "TARDE", "el plazo por defecto corta una respuesta normal");
});

test("al fallar se escribe una línea en stderr con estado=error, milisegundos y runId", async () => {
  const escrituras: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((trozo: string | Uint8Array) => {
    escrituras.push(String(trozo));
    return true;
  }) as typeof process.stderr.write;
  try {
    // La red cae: fetch rechaza con error. La base tiene que funcionar para
    // llegar a la llamada; se inyecta un pool de mentira que acepta los INSERTs.
    const { pool } = poolFalso();
    const { fetch } = fetchFalso(() => Promise.reject(new Error("red caída")));
    const transporte = crearTransporteDirector({
      gatewayUrl: GATEWAY,
      databaseUrl: BASE,
      userId: USUARIO,
      fetchImpl: fetch,
      crearPool: () => pool,
    });
    assert.equal(await transporte.completo(LLAMADA), "");
  } finally {
    process.stderr.write = original;
  }
  // `llamar` ya no se traga el motivo: una red caída se registra como tal.
  const linea = escrituras.find((e) => e.includes("atelier-director error"));
  assert.ok(linea !== undefined, "no se escribió línea en stderr al fallar");
  assert.match(linea, /motivo=red/, "una red caída no puede parecer otra cosa");
  assert.match(linea, /runId=/);
  assert.match(linea, /ms=/);
  // Ni el material del cliente ni la clave viajan a stderr.
  for (const escritura of escrituras) {
    assert.ok(!escritura.includes(LLAMADA.usuario), "el material del cliente se registró");
    assert.ok(!escritura.includes(LLAMADA.sistema), "el sistema se registró");
  }
});

test("un plazo agotado se registra como motivo=tiempo con sus milisegundos", async () => {
  // Dos formas de agotarse el plazo: el `fetch` real, que rechaza con
  // `AbortError` al abortar, y uno que ni siquiera mira la señal.
  const respuestas: ((url: string, init: RequestInit) => Promise<Response>)[] = [
    (_url, init) =>
      new Promise<Response>((_, rechazar) => {
        init.signal?.addEventListener("abort", () => {
          const abortado = new Error("This operation was aborted");
          abortado.name = "AbortError";
          rechazar(abortado);
        });
      }),
    () => new Promise<Response>(() => undefined),
  ];

  for (const respuesta of respuestas) {
    const captura = capturarStderr();
    let texto = "algo";
    try {
      const { pool } = poolFalso();
      const transporte = crearTransporteDirector({
        gatewayUrl: GATEWAY,
        databaseUrl: BASE,
        userId: USUARIO,
        fetchImpl: ((url: string, init: RequestInit) => respuesta(url, init)) as unknown as typeof fetch,
        crearPool: () => pool,
        timeoutMs: 20,
      });
      texto = await transporte.completo(LLAMADA);
    } finally {
      captura.restaurar();
    }

    assert.equal(texto, "", "sin respuesta no hay texto");
    const linea = captura.escrituras.find((e) => e.includes("atelier-director error"));
    assert.ok(linea !== undefined, "un plazo agotado no se registró");
    assert.match(linea, /motivo=tiempo/, "el plazo no se distingue de otro fallo");
    assert.match(linea, /ms=\d+/, "falta el tiempo que se esperó");
    assert.match(linea, /runId=/);
    assert.ok(
      !/motivo=(red|proveedor)/.test(linea),
      "un plazo agotado no puede parecer un fallo de red ni un invalid_token",
    );
  }
});

test("un 429 del gateway se registra como motivo=proveedor con su código", async () => {
  const captura = capturarStderr();
  let texto = "algo";
  try {
    const { transporte } = montar({
      respuesta: () => Promise.resolve(respuestaJson({ error: "cola llena" }, 429)),
    });
    texto = await transporte.completo(LLAMADA);
  } finally {
    captura.restaurar();
  }

  assert.equal(texto, "");
  const linea = captura.escrituras.find((e) => e.includes("atelier-director error"));
  assert.ok(linea !== undefined, "un 429 no se registró");
  assert.match(linea, /motivo=proveedor/, "un 429 no es un plazo agotado");
  assert.match(linea, /status=429/, "falta el código HTTP");
  assert.ok(!linea.includes("motivo=tiempo"), "un 429 no puede parecer un timeout");
});

test("si el UPDATE de cierre falla, la respuesta sale igual y queda cierre-fallido", async () => {
  const captura = capturarStderr();
  let texto = "";
  try {
    // El rol `app_platform` no tiene UPDATE: la base rechaza el cierre.
    const { transporte } = montar({ fallarEn: "UPDATE agent_runs" });
    texto = await transporte.completo(LLAMADA);
  } finally {
    captura.restaurar();
  }

  assert.equal(texto, "HOLA", "un cierre que falla no puede comerse el texto");
  const linea = captura.escrituras.find((e) => e.includes("atelier-director cierre-fallido"));
  assert.ok(linea !== undefined, "un cierre fallido no dejó rastro");
  assert.match(linea, /motivo=base/);
  assert.match(linea, /detalle="la base dijo que no"/);
  assert.match(linea, /runId=/);
});

test("finishReason 'length' devuelve '', avisa en stderr y cierra en error", async () => {
  const escrituras: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((trozo: string | Uint8Array) => {
    escrituras.push(String(trozo));
    return true;
  }) as typeof process.stderr.write;
  let texto = "algo";
  let consultas: Consulta[] = [];
  try {
    const montaje = montar({
      respuesta: () =>
        Promise.resolve(
          respuestaJson({
            // El JSON llega a medias: el modelo se paró en el tope.
            text: '{"direccion":"tostado","paleta":{"papel":"#F6F1E8"',
            finishReason: "length",
            usage: { tokensIn: 2553, tokensOut: 3000 },
          }),
        ),
    });
    consultas = montaje.consultas;
    texto = await montaje.transporte.completo(LLAMADA);
  } finally {
    process.stderr.write = original;
  }

  assert.equal(texto, "", "un texto cortado en el tope no se devuelve");
  const cierre = consultas.find((consulta) => consulta.texto.includes("UPDATE agent_runs"));
  assert.ok(cierre !== undefined, "la ejecución se cierra igual");
  assert.equal(cierre.valores[0], "error");

  const aviso = escrituras.find((linea) => linea.includes("truncado"));
  assert.ok(aviso !== undefined, "no se avisó del corte en stderr");
  assert.match(aviso, /finishReason=length/);
  assert.match(aviso, /maxSalida=3000/, "falta el tope usado");
  assert.match(aviso, /tokensSalida=3000/, "faltan los tokens de salida");
  assert.match(aviso, /runId=/);
  for (const escritura of escrituras) {
    assert.ok(!escritura.includes(LLAMADA.usuario), "el material del cliente se registró");
  }
});

test("el aviso de truncado trae los primeros 200 caracteres de lo que escribió el modelo", async () => {
  // 252 caracteres con saltos de línea: el aviso recorta a 200 y aplana el texto
  // para que quepa en una sola línea de log.
  const cortado = `${"a".repeat(100)}\n${"b".repeat(100)}\n${"c".repeat(50)}`;
  const escrituras: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((trozo: string | Uint8Array) => {
    escrituras.push(String(trozo));
    return true;
  }) as typeof process.stderr.write;
  try {
    const { transporte } = montar({
      respuesta: () =>
        Promise.resolve(
          respuestaJson({ text: cortado, finishReason: "length", usage: { tokensIn: 2525, tokensOut: 3000 } }),
        ),
    });
    await transporte.completo(LLAMADA);
  } finally {
    process.stderr.write = original;
  }

  const aviso = escrituras.find((linea) => linea.includes("truncado"));
  assert.ok(aviso !== undefined, "no se avisó del corte en stderr");
  assert.match(aviso, /caracteres=252/, "falta el largo de lo que llegó a escribir");
  assert.match(aviso, /muestra="a{100} b{99}"/, "la muestra no son los primeros 200 caracteres aplanados");
  assert.ok(!aviso.trimEnd().includes("\n"), "la muestra rompe la línea de log con un salto");
});

test("una respuesta completa con finishReason 'stop' entra tal cual", async () => {
  const completa = '{"direccion":"tostado","titular":"Tostado de barrio"}';
  const { transporte, consultas } = montar({
    respuesta: () =>
      Promise.resolve(
        respuestaJson({
          text: completa,
          finishReason: "stop",
          usage: { tokensIn: 2553, tokensOut: 420 },
        }),
      ),
  });
  assert.equal(await transporte.completo(LLAMADA), completa);
  const cierre = consultas.find((consulta) => consulta.texto.includes("UPDATE agent_runs"));
  assert.ok(cierre !== undefined);
  assert.equal(cierre.valores[0], "ok");
});

test("poolCompartido construye un solo Pool y todas las llamadas lo comparten", async () => {
  // El fallo de la auditoría: un `new Pool` dentro de `connect` abría un pool por
  // llamada y el `max` no acotaba nada. Ahora el Pool nace una vez.
  let construcciones = 0;
  const conexiones: string[] = [];
  const pool = poolCompartido(BASE, () => {
    return Promise.resolve(
      class {
        constructor(opciones: { connectionString: string; max: number }) {
          construcciones += 1;
          assert.equal(opciones.connectionString, BASE);
          assert.equal(opciones.max, 2, "el Pool no limita sus conexiones");
        }
        connect() {
          conexiones.push("conectado");
          return Promise.resolve({ query: () => Promise.resolve({}), release: () => undefined });
        }
      } as unknown as new (opciones: { connectionString: string; max: number }) => {
        connect: () => Promise<{ query: () => Promise<unknown>; release: () => void }>;
      },
    );
  });

  await pool.connect();
  await pool.connect();
  assert.equal(construcciones, 1, "se abrió más de un Pool para la misma cadena");
  assert.equal(conexiones.length, 2, "las conexiones no salen del Pool compartido");
});

test("dos tandas seguidas usan la misma fábrica de pool, no una por llamada", async () => {
  const { transporte, poolsCreados } = montar({});
  await transporte.completo(LLAMADA);
  await transporte.completo(LLAMADA);
  assert.equal(poolsCreados(), 1, "cada tanda abrió su propio pool");
});

test("cuatro llamadas al Director en vuelo como máximo: la quinta espera su turno", async () => {
  assert.equal(MAX_LLAMADAS_EN_VUELO, 4);

  // Cada llamada se queda colgada hasta que la prueba la libera a mano.
  const liberar: (() => void)[] = [];
  let enVuelo = 0;
  let maximoVisto = 0;
  const { pool } = poolFalso();
  const transporte = crearTransporteDirector({
    gatewayUrl: GATEWAY,
    databaseUrl: BASE,
    userId: USUARIO,
    crearPool: () => pool,
    fetchImpl: (() => {
      enVuelo += 1;
      maximoVisto = Math.max(maximoVisto, enVuelo);
      return new Promise<Response>((resolver) => {
        liberar.push(() => {
          enVuelo -= 1;
          resolver(respuestaJson({ text: "HOLA" }));
        });
      });
    }) as unknown as typeof fetch,
  });

  const vuelos = Array.from({ length: 5 }, () => transporte.completo(LLAMADA));
  const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

  await esperar(50);
  assert.equal(liberar.length, 4, "se lanzaron más de cuatro llamadas a la vez");
  assert.equal(maximoVisto, 4, "el tope de llamadas en vuelo no se respeta");

  // Sale una: la quinta, que estaba esperando, arranca.
  liberar[0]?.();
  await esperar(50);
  assert.equal(liberar.length, 5, "la quinta no arrancó al quedar un hueco libre");
  assert.equal(maximoVisto, 4, "la quinta se coló antes de tiempo");

  for (let indice = 1; indice < liberar.length; indice += 1) liberar[indice]?.();
  const textos = await Promise.all(vuelos);
  assert.deepEqual(textos, ["HOLA", "HOLA", "HOLA", "HOLA", "HOLA"], "alguna llamada esperó de más");
  assert.equal(enVuelo, 0, "quedaron llamadas sin cerrar");
});

test("una llamada que falla suelta su turno del semáforo", async () => {
  const turno = crearSemaforo(1);
  await assert.rejects(turno(() => Promise.reject(new Error("falla"))), /falla/);
  assert.equal(await turno(() => Promise.resolve("sigue")), "sigue", "el semáforo se quedó cerrado");
});

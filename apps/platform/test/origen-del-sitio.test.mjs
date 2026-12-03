import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { build } from "esbuild";
import { migrate, ensureTestDatabase } from "@webdesign/db";
import { createApp } from "../dist/server.js";
import { cerrarServidor } from "./server-close-util.mjs";

// `ui/` no lo emite `tsc` (su `rootDir` es `src`): el panel se construye con
// esbuild (`build-ui.mjs`). Se compila el mismo módulo puro con esbuild a un
// temporal para poder importarlo aquí, sin tocar el `dist` del servidor.
const bundleDir = mkdtempSync(join(tmpdir(), "origen-ui-"));
const bundlePath = join(bundleDir, "origen-del-sitio.mjs");
await build({
  entryPoints: [new URL("../ui/origen-del-sitio.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: bundlePath,
  logLevel: "warning",
});
const { cargarTemplates, resolverOrigen, TEXTO_DESCONOCIDO, TEXTO_PRESET } = await import(
  pathToFileURL(bundlePath).href
);

// EL ORIGEN DEL SITIO QUE VE EL DUEÑO.
//
// POR QUÉ ESTA SUITE EXISTE. `doc.design.templateId` ya se escribe (lo lee
// `@webdesign/publish` para no atribuir al catálogo un sitio que nació de un
// preset viejo), pero el dueño no veía de dónde salió su sitio. El panel pinta
// `OrigenDelSitio` con ese id; esta prueba comprueba que el id que guarda el
// documento RESUELVE contra el catálogo real de `GET /api/templates`.
//
// DOS CAPAS, en orden:
//   1. La parte pura (`resolverOrigen`): con id de plantilla existente devuelve
//      su `name` y `summary`; sin id, el texto del preset; con id que el
//      catálogo no trae (o con la carga caída), el texto neutro y sin excepción.
//      `cargarTemplates` nunca lanza: red rota, 401 o JSON raro dan `[]`.
//   2. Contra la base real: se crea un sitio, se le escribe en el borrador un
//      `doc.design.templateId` de una plantilla del catálogo, se lee el
//      borrador por HTTP y el id leído resuelve a ESA entrada, con su nombre.
//      Si `design.templateId` dejara de sobrevivir a la ida y vuelta del
//      borrador, el componente se quedaría mudo y esta prueba se cae.
//
// QUÉ NO PRUEBA: no pinta React (el panel no tiene pruebas de componentes).
// La prueba del componente es la de la lógica que decide qué texto sale.
//
// Necesita base real, como `design-templates.test.mjs`:
//   DB_TEST_URL=postgres://webdesign:webdesign@127.0.0.1:5432/postgres \
//   DB_TEST_CONFIRM=destroy-test-db pnpm --filter @webdesign/platform test

if (process.env.DB_TEST_CONFIRM !== "destroy-test-db" || !process.env.DB_TEST_URL) {
  test("pruebas del origen del sitio omitidas: falta DB de pruebas", { skip: true }, () => {});
} else {
  let pool, appPool, server, port, sitesRoot, cookie, savedRedisUrl, hadRedisUrl, hostsRoot;

  const call = (method, path, body) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            host: "panel.example.com",
            ...(payload
              ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }
              : {}),
            ...(cookie ? { cookie } : {}),
          },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (text += c));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              json: text.startsWith("{") ? JSON.parse(text) : undefined,
              text,
            }),
          );
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  // --- Capa 1: la parte pura, sin base ni navegador ------------------------

  test("sin templateId, el sitio viene de un preset del catálogo", () => {
    assert.deepEqual(resolverOrigen(undefined, []), { kind: "preset" });
    assert.deepEqual(resolverOrigen("", [{ id: "x", name: "X", summary: "s" }]), { kind: "preset" });
    assert.equal(TEXTO_PRESET, "Empezaste desde un estilo del catálogo");
  });

  test("con templateId del catálogo sale su nombre y su resumen", () => {
    const catálogo = [{ id: "clinica-clara-sereno", name: "Clínica clara · Sereno", summary: "Luz y aire." }];
    assert.deepEqual(resolverOrigen("clinica-clara-sereno", catálogo), {
      kind: "template",
      name: "Clínica clara · Sereno",
      summary: "Luz y aire.",
    });
  });

  test("un templateId que el catálogo no trae no rompe: texto neutro", () => {
    // Plantilla retirada, borrada o de otra instalación: el panel no adivina.
    assert.deepEqual(resolverOrigen("plantilla-retirada", []), { kind: "unknown" });
    assert.deepEqual(resolverOrigen("plantilla-retirada", [{ id: "otra", name: "Otra", summary: "" }]), {
      kind: "unknown",
    });
    assert.equal(TEXTO_DESCONOCIDO, "Tu sitio ya tiene un diseño");
  });

  test("cargarTemplates no lanza aunque la petición falle", async () => {
    const falla = async () => {
      throw new Error("sin red");
    };
    assert.deepEqual(await cargarTemplates(falla), []);

    const cuatro01 = async () => ({ ok: false, json: async () => ({ error: "unauthorized" }) });
    assert.deepEqual(await cargarTemplates(cuatro01), []);

    const raro = async () => ({ ok: true, json: async () => ({ templates: "no soy una lista" }) });
    assert.deepEqual(await cargarTemplates(raro), []);
  });

  test("cargarTemplates descarta filas sin id o sin name", async () => {
    const fake = async () => ({
      ok: true,
      json: async () => ({ templates: [{ id: "a", name: "A" }, { id: "b" }, null, "x"] }),
    });
    assert.deepEqual(await cargarTemplates(fake), [{ id: "a", name: "A", summary: "" }]);
  });

  // --- Capa 2: el id del borrador resuelve contra el catálogo real ---------

  before(async () => {
    sitesRoot = mkdtempSync(join(tmpdir(), "sites-origen-"));
    hostsRoot = mkdtempSync(join(tmpdir(), "hosts-origen-"));
    process.env.HOSTS_ROOT = hostsRoot;
    hadRedisUrl = Object.prototype.hasOwnProperty.call(process.env, "REDIS_URL");
    savedRedisUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;

    const admin = new pg.Pool({ connectionString: process.env.DB_TEST_URL });
    // Base PROPIA (`origen`): esta suite migra y borra tablas; compartir base
    // con otras suites deja la ejecución colgada en un lock.
    const url = await ensureTestDatabase(admin, process.env.DB_TEST_URL, "origen");
    await admin.end();
    pool = new pg.Pool({ connectionString: url });
    // El pool vive en otra tabla que este `DROP` no toca: `migrate` solo aplica
    // las migraciones de `schema_migrations`, asi que 0010 no vuelve a correr y
    // `used` sigue sumando corrida tras corrida hasta vaciar la zona (180) y
    // publicar se queda sin hostname. `domains` tampoco se dropea aqui y sus
    // filas `kind='pool'` se acumulaban corrida tras corrida: tambien son una
    // bomba de reloj para `used < capacity` (hosting.ts). Se borran primero y
    // despues se recalcula `used` desde lo que queda, asi que `used` vuelve a 0.
    await pool.query("DELETE FROM domains WHERE kind = 'pool'");
    await pool.query("UPDATE site_domain_pool SET used = (SELECT count(*) FROM domains WHERE kind = 'pool' AND status <> 'removed')");
    // `design_templates` va en la lista: 0031 le quita `sections` y 0028, al
    // reejecutarse tras el reset de `schema_migrations`, la volveria a pedir.
    for (const t of [
      "sites",
      "site_members",
      "site_drafts",
      "site_versions",
      "audit_log",
      "users",
      "user_sessions",
      "schema_migrations",
      "design_templates",
    ]) {
      await pool.query(`DROP TABLE IF EXISTS ${t} CASCADE`);
    }
    await migrate(pool);
    await pool.query(
      "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_platform') THEN CREATE ROLE app_platform LOGIN; END IF; END $$",
    );
    await pool.query("ALTER ROLE app_platform LOGIN PASSWORD 'test'");
    appPool = new pg.Pool({ connectionString: url.replace(/\/\/[^@]*@/, "//app_platform:test@") });
    server = createApp({ pool: appPool, sitesRoot });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;

    const { createUser, startSession } = await import("../dist/api.js");
    const userId = await createUser(pool, "origen@example.com", "Origen", "contrasena-larga");
    cookie = `sid=${await startSession(pool, userId)}`;
  });

  after(async () => {
    if (server) {
      await cerrarServidor(server);
    }
    await appPool?.end();
    try {
      await pool?.query("ALTER ROLE app_platform PASSWORD NULL");
    } catch (error) {
      process.stderr.write(
        `origen-del-sitio.test: no se pudo limpiar la contraseña de app_platform: ${String(error?.message ?? error)}\n`,
      );
    }
    await pool?.end();
    if (sitesRoot) rmSync(sitesRoot, { recursive: true, force: true });
    if (hostsRoot) rmSync(hostsRoot, { recursive: true, force: true });
    if (hadRedisUrl) process.env.REDIS_URL = savedRedisUrl;
    else delete process.env.REDIS_URL;
  });

  test("un templateId guardado en el borrador resuelve a una plantilla del catálogo", async () => {
    const catálogo = await call("GET", "/api/templates");
    assert.equal(catálogo.status, 200, catálogo.text?.slice(0, 200));
    const templates = catálogo.json?.templates;
    assert.ok(Array.isArray(templates) && templates.length > 0, "el catálogo trae plantillas");
    const template = templates[0];

    // Se crea con el endpoint de verdad (`{ name, prompt }` → `{ id }`) y se
    // escribe el `doc` por el PUT del borrador, que es el camino del panel; no
    // se toca `site_drafts` a mano.
    const created = await call("POST", "/api/sites", { name: "Sitio de origen", prompt: "una clínica" });
    assert.equal(created.status, 201, created.text?.slice(0, 200));
    const siteId = created.json?.id;
    assert.ok(typeof siteId === "string" && siteId.length > 0, "el sitio se creó con id");

    const draft = await call("GET", `/api/sites/${siteId}/draft`);
    assert.equal(draft.status, 200, draft.text?.slice(0, 200));
    const doc = draft.json.doc;
    doc.design = { ...(doc.design ?? {}), templateId: template.id };
    const put = await call("PUT", `/api/sites/${siteId}/draft`, { doc, expectedRev: draft.json.rev });
    assert.equal(put.status, 200, put.text?.slice(0, 200));

    const vuelta = await call("GET", `/api/sites/${siteId}/draft`);
    assert.equal(vuelta.status, 200, vuelta.text?.slice(0, 200));
    assert.equal(vuelta.json.doc?.design?.templateId, template.id, "el id sobrevive a la ida y vuelta del borrador");

    // Y ese id, con el catálogo real, resuelve a ESA entrada.
    const origen = resolverOrigen(vuelta.json.doc.design.templateId, templates.map((t) => ({ id: t.id, name: t.name, summary: t.summary })));
    assert.equal(origen.kind, "template");
    assert.equal(origen.name, template.name);
    assert.equal(origen.summary, template.summary);

    // Sin `templateId` (sitio de un preset viejo) no se le atribuye plantilla.
    const sinId = { ...vuelta.json.doc };
    delete sinId.design;
    assert.deepEqual(resolverOrigen(sinId.design?.templateId, templates), { kind: "preset" });
  });
}

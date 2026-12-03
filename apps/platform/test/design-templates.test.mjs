import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { migrate, ensureTestDatabase } from "@webdesign/db";
import { createApp } from "../dist/server.js";
import { cerrarServidor } from "./server-close-util.mjs";

// `GET /api/templates` — EL CATÁLOGO DE PLANTILLAS POR HTTP.
//
// POR QUÉ ESTA SUITE EXISTE. Las 24 plantillas (6 bases × 4 tonos) llevan en la
// base desde `0028_design_templates.sql`, pero ninguna ruta las exponía: el
// panel solo podía pedir `/api/design-styles`, que devuelve los 8 presets
// viejos. Una tabla llena que nadie puede leer es la misma deuda que no tenerla.
//
// QUÉ PRUEBA, EN ORDEN:
//   1. Sin sesión no hay catálogo (401), igual que `/api/design-styles`; con
//      cookie inválida tampoco.
//   2. Con sesión salen las 24, y cada una apunta a una base y un tono que
//      EXISTEN en el catálogo: una plantilla huérfana no se puede componer.
//   3. La terna `(id, baseId, toneId)` es la fila real de `design_templates` y
//      el `id` es `baseId + "-" + toneId`, que es como lo genera `0028`.
//   4. El tema de cada plantilla es EXACTAMENTE el de su tono, y el tono no
//      ha derivado de lo que materializó `0028`: una paleta cambiada a mano
//      en la base pone esta prueba roja.
//   5. Ningún `id` repetido. El orden (`base_id, tone_id`) es lo que permite
//      al panel agrupar por base sin reordenar en cliente.
//
// QUÉ NO PRUEBA: no pinta nada ni aplica la plantilla. Aquí se comprueba el
// contrato de la ruta, no el diseño.
//
// Necesita base real, como `video-publicado.test.mjs`:
//   DB_TEST_URL=postgres://webdesign:webdesign@127.0.0.1:5432/postgres \
//   DB_TEST_CONFIRM=destroy-test-db pnpm --filter @webdesign/platform test

if (process.env.DB_TEST_CONFIRM !== "destroy-test-db" || !process.env.DB_TEST_URL) {
  test("pruebas del catálogo de plantillas omitidas: falta DB de pruebas", { skip: true }, () => {});
} else {
  let pool, appPool, server, port, sitesRoot, cookie, savedRedisUrl, hadRedisUrl;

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

  before(async () => {
    sitesRoot = mkdtempSync(join(tmpdir(), "sites-templates-"));
    // Sin Redis: esta suite no toca design-runs, y dejarlo puesto arriesga que
    // el servidor hable con un Redis real ajeno a la prueba.
    hadRedisUrl = Object.prototype.hasOwnProperty.call(process.env, "REDIS_URL");
    savedRedisUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;

    const admin = new pg.Pool({ connectionString: process.env.DB_TEST_URL });
    // Base PROPIA (`wd_test_templates`), no la `platform` que comparten
    // `cycle.test.mjs` y compañía: esta suite hace `DROP TABLE` y `migrate`, y
    // con la base compartida esos `DROP` dejan a los otros ficheros esperando
    // un lock que no llega (la suite se queda colgada en `ep_poll`, sin CPU).
    // Un fichero por base es lo único que hace la suite segura en paralelo.
    const url = await ensureTestDatabase(admin, process.env.DB_TEST_URL, "templates");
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
    // RLS no aplica al superusuario: se prueba con el rol de la aplicación.
    await pool.query(
      "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_platform') THEN CREATE ROLE app_platform LOGIN; END IF; END $$",
    );
    await pool.query("ALTER ROLE app_platform LOGIN PASSWORD 'test'");
    appPool = new pg.Pool({ connectionString: url.replace(/\/\/[^@]*@/, "//app_platform:test@") });
    server = createApp({ pool: appPool, sitesRoot });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;

    const { createUser, startSession } = await import("../dist/api.js");
    const userId = await createUser(pool, "templates@example.com", "Plantillas", "contrasena-larga");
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
        `design-templates.test: no se pudo limpiar la contraseña de app_platform: ${String(error?.message ?? error)}\n`,
      );
    }
    await pool?.end();
    if (sitesRoot) rmSync(sitesRoot, { recursive: true, force: true });
    if (hadRedisUrl) process.env.REDIS_URL = savedRedisUrl;
    else delete process.env.REDIS_URL;
  });

  test("sin sesión, el catálogo de plantillas no se publica", async () => {
    const saved = cookie;
    cookie = undefined;
    const res = await call("GET", "/api/templates");
    cookie = saved;
    assert.equal(res.status, 401);
    assert.equal(res.json?.error, "unauthorized");
    assert.equal(res.json?.templates, undefined, "un 401 no lleva catálogo dentro");
  });

  test("con cookie inválida, el catálogo de plantillas tampoco se publica", async () => {
    // Una cookie que existe pero no vale es el caso real: sesión caducada o
    // falsificada. Debe caer en el mismo 401 y no en un 500 ni en un 200.
    const saved = cookie;
    cookie = "sid=token-que-no-existe";
    const res = await call("GET", "/api/templates");
    cookie = saved;
    assert.equal(res.status, 401);
    assert.equal(res.json?.error, "unauthorized");
    assert.equal(res.json?.templates, undefined, "un 401 no lleva catálogo dentro");
  });

  test("con sesión salen las 24 plantillas, sin huérfanas ni ids repetidos", async () => {
    const res = await call("GET", "/api/templates");
    assert.equal(res.status, 200, res.text?.slice(0, 200));
    const templates = res.json?.templates;
    assert.ok(Array.isArray(templates), "la respuesta lleva `templates`");
    assert.equal(templates.length, 24, "6 bases × 4 tonos");

    // El catálogo de verdad, leído de la base: si el endpoint inventara bases o
    // tonos, aquí se cae.
    const bases = new Set(
      (await pool.query("SELECT id FROM design_template_bases WHERE status = 'active'")).rows.map((r) => r.id),
    );
    const tones = new Set((await pool.query("SELECT id FROM design_template_tones")).rows.map((r) => r.id));
    // Filas reales: la terna de cada plantilla y el tema de cada tono. Sin esto
    // la prueba solo mira la forma de la respuesta y un valor desviado pasa.
    const toneRows = new Map(
      (
        await pool.query("SELECT id, colors, typography, spacing, radius, dials FROM design_template_tones")
      ).rows.map((r) => [r.id, r]),
    );
    // El tema materializado en `design_templates` es la copia que dejó el
    // CROSS JOIN de `0028`. Comparar contra él (y no solo contra el tono) es
    // lo que detecta una paleta de tono cambiada a mano: la ruta lee el tono
    // en vivo, así que si el tono derivó, la respuesta trae lo nuevo y esta
    // copia sigue trayendo lo que había — y la igualdad se rompe.
    const templateRows = new Map(
      (await pool.query("SELECT id, base_id, tone_id, colors, typography, spacing, radius, dials FROM design_templates")).rows.map(
        (r) => [r.id, r],
      ),
    );

    const ids = new Set();
    for (const t of templates) {
      assert.equal(typeof t.id, "string");
      assert.ok(t.id.length > 0, "toda plantilla tiene id");
      assert.ok(!ids.has(t.id), `id repetido: ${t.id}`);
      ids.add(t.id);

      assert.ok(bases.has(t.baseId), `baseId fuera del catálogo: ${t.baseId}`);
      assert.ok(tones.has(t.toneId), `toneId fuera del catálogo: ${t.toneId}`);
      assert.ok(t.name?.length > 0, "la plantilla tiene nombre comercial");

      // La terna contra la fila real de `design_templates`, y el `id` con la
      // forma que le da el CROSS JOIN de `0028` (`b.id || '-' || t.id`).
      const row = templateRows.get(t.id);
      assert.ok(row, `la plantilla ${t.id} no existe en design_templates`);
      assert.equal(row.base_id, t.baseId, `baseId no es el de la fila: ${t.id}`);
      assert.equal(row.tone_id, t.toneId, `toneId no es el de la fila: ${t.id}`);
      assert.equal(t.id, `${t.baseId}-${t.toneId}`, `el id no es base-tono: ${t.id}`);

      // El tema sale DEL TONO, no de la plantilla: tiene que ser idéntico al de
      // `design_template_tones`. Si el endpoint (o la tabla) mezcla la paleta
      // de otro tono, esto se cae con el valor esperado a la vista.
      const tone = toneRows.get(t.toneId);
      assert.ok(tone, `el tono ${t.toneId} no existe`);
      assert.deepEqual(t.colors, tone.colors, `colors no coinciden con el tono ${t.toneId}`);
      assert.deepEqual(t.typography, tone.typography, `typography no coincide con el tono ${t.toneId}`);
      assert.deepEqual(t.spacing, tone.spacing, `spacing no coincide con el tono ${t.toneId}`);
      assert.equal(t.radius, tone.radius, `radius no coincide con el tono ${t.toneId}`);
      assert.deepEqual(t.dials, tone.dials, `dials no coinciden con el tono ${t.toneId}`);
      // Y la copia materializada de la propia plantilla tiene que seguir
      // siendo la misma: tono y plantilla no pueden contar cosas distintas.
      assert.deepEqual(t.colors, row.colors, `colors no coinciden con la fila materializada: ${t.id}`);
      assert.deepEqual(t.typography, row.typography, `typography no coincide con la fila materializada: ${t.id}`);
      assert.deepEqual(t.spacing, row.spacing, `spacing no coincide con la fila materializada: ${t.id}`);
      assert.equal(t.radius, row.radius, `radius no coincide con la fila materializada: ${t.id}`);
      assert.deepEqual(t.dials, row.dials, `dials no coinciden con la fila materializada: ${t.id}`);

      // Fuera de alcance por ahora: el panel todavía no pinta secciones.
      assert.equal(t.sections, undefined, "la ruta no devuelve `sections`");
    }

    // Orden `base_id, tone_id`: el panel agrupa por base sin reordenar. Se
    // compara contra el orden que da la propia base, no contra un `sort()` de
    // JavaScript: el collation del servidor es el que manda, y comparar con
    // `localeCompare` mediría otra cosa.
    const esperado = await pool.query(
      `SELECT t.id
       FROM design_templates AS t
       JOIN design_template_bases AS b ON b.id = t.base_id
       WHERE t.status = 'active' AND b.status = 'active'
       ORDER BY t.base_id, t.tone_id`,
    );
    assert.deepEqual(
      templates.map((t) => t.id),
      esperado.rows.map((r) => r.id),
      "el orden es `base_id, tone_id`, como la consulta de workers",
    );
  });
}

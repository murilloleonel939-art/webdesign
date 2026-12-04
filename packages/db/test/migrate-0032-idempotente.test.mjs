import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrate, ensureTestDatabase } from "../dist/index.js";

// 0032 EJECUTADA DOS VECES SEGUIDAS SOBRE LA MISMA BASE.
//
// POR QUÉ ESTA SUITE. El encabezado de 0032 promete idempotencia («cada UPDATE
// lleva guarda»), pero `migrate()` salta por nombre los ficheros ya aplicados:
// ninguna prueba volvía a ejecutar el SQL sobre una base ya migrada, así que la
// promesa no estaba medida. En producción sí pasará: `platform` corre las
// migraciones al arrancar, y un relanzamiento (o una reparación a mano) vuelve a
// pasar el fichero por una base que ya lo tiene.
//
// QUÉ SE PRUEBA, EN ORDEN:
//   1. la base se migra desde cero con TODAS las migraciones (0032 incluida,
//      una vez, como en un despliegue nuevo);
//   2. el SQL de 0032 se ejecuta DOS veces más seguidas sobre esa misma base,
//      con `pool.query` directo (lo mismo que haría una reparación a mano) y
//      SIN error: el bloque DO de comprobaciones tiene que pasar otra vez;
//   3. las filas de `design_template_bases` (todas las columnas, ordenadas por
//      id) y las de `schema_migrations` no cambian entre la primera y la última
//      pasada: nada se reescribió, ningún contador ni marca se movió.
//
// Necesita base real, como `migrate.test.mjs`:
//   DB_TEST_URL=postgres://webdesign:webdesign@127.0.0.1:5432/postgres \
//   DB_TEST_CONFIRM=destroy-test-db pnpm --filter @webdesign/db test

if (process.env.DB_TEST_CONFIRM !== "destroy-test-db" || !process.env.DB_TEST_URL) {
  test("pruebas de base omitidas: falta DB_TEST_URL o DB_TEST_CONFIRM", { skip: true }, () => {});
} else {
  const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
  const SQL_0032 = readFileSync(join(MIGRATIONS_DIR, "0032_servicios_y_hero_foto.sql"), "utf8");

  /** Las filas que 0032 toca, contadas, no supuestas: todas las columnas. */
  const volcado = async (pool) =>
    (await pool.query("SELECT * FROM design_template_bases ORDER BY id")).rows;
  const volcadoMigraciones = async (pool) =>
    (await pool.query("SELECT name, applied_at FROM schema_migrations ORDER BY name")).rows;

  let pool;

  before(async () => {
    // Base propia, como `rls.test.mjs`: migrar y borrar tablas a la vez se pisaría.
    const bootstrap = new pg.Pool({ connectionString: process.env.DB_TEST_URL });
    const DB_URL = await ensureTestDatabase(bootstrap, process.env.DB_TEST_URL, "idem0032");
    await bootstrap.end();
    pool = new pg.Pool({ connectionString: DB_URL });
    // El reset de siempre: sin `design_templates` vieja, 0028 no puede repetir.
    await pool.query("DROP TABLE IF EXISTS sites, site_members, site_drafts, site_versions, assets, audit_log, users, user_sessions, schema_migrations, design_templates CASCADE");
    await pool.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_platform') THEN CREATE ROLE app_platform LOGIN; END IF; END $$");
    const aplicadas = await migrate(pool);
    // La base nueva arranca con 0032 aplicada UNA vez, como un despliegue real.
    assert.equal(aplicadas.at(-1), "0032_servicios_y_hero_foto.sql", "0032 no fue la última en aplicarse");
  });
  after(async () => { await pool?.end(); });

  test("0032 se ejecuta dos veces seguidas sin error y sin cambiar filas", async () => {
    assert.ok(pool, "la base de pruebas no se arrancó");
    const basesAntes = await volcado(pool);
    const migracionesAntes = await volcadoMigraciones(pool);
    assert.equal(basesAntes.length, 6, "se esperaban 6 bases tras migrar");

    // DOS veces seguidas, tal cual, sobre la misma base. Si el bloque DO de
    // 0032 o cualquier UPDATE rompe en la segunda pasada, esto lanza y la
    // prueba falla por el motivo que la producción vería.
    await pool.query(SQL_0032);
    const basesIntermedio = await volcado(pool);
    await pool.query(SQL_0032);

    const basesDespues = await volcado(pool);
    const migracionesDespues = await volcadoMigraciones(pool);
    assert.deepEqual(basesIntermedio, basesAntes, "la primera reejecución ya cambió filas");
    assert.deepEqual(basesDespues, basesAntes, "la segunda reejecución cambió filas");
    assert.deepEqual(migracionesDespues, migracionesAntes, "schema_migrations se movió al reejecutar");
  });
}

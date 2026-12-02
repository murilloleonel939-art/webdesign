# Entorno de pruebas con PostgreSQL real

Cinco suites se saltan sin motor; con esto dejan de saltarse.
## Levantar el motor (Debian 12 → PG 15)

```bash
apt-get install -y postgresql postgresql-client
pg_ctlcluster 15 main start   # no hay systemd en este contenedor
su postgres -c "psql -v ON_ERROR_STOP=1 -c \"CREATE ROLE webdesign LOGIN SUPERUSER PASSWORD 'webdesign';\""
psql 'postgres://webdesign:webdesign@127.0.0.1:5432/postgres' -c 'select version()'
```
El rol va como `SUPERUSER` porque las suites crean bases (`wd_test_db`, `wd_test_platform`), crean
el rol `app_platform` y tocan `FORCE ROW LEVEL SECURITY`.

## Variables
```bash
export DB_TEST_URL='postgres://webdesign:webdesign@127.0.0.1:5432/postgres'
export DB_TEST_CONFIRM=destroy-test-db      # sin esto las suites solo hacen skip
```
`DB_TEST_URL` es una base de mantenimiento (`postgres`): `ensureTestDatabase()` deriva una base por
paquete y **la vacía** en cada `before()`. Nunca apuntarla a nada que importe.

## Ejecutar
```bash
for f in packages/db/test/{migrate,rls}.test.mjs \
         apps/platform/test/{cycle,preview-assets,another-active}.test.mjs; do node --test "$f"; done
```
Hace falta `dist/` construido (`pnpm -r build`) y un proceso por fichero: comparten motor y tablas.

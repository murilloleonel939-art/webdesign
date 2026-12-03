-- Recuentos de la galería (T-036, cierre de 0029).
--
-- LO QUE ESTA MIGRACIÓN TAPA: la comprobación final de `0029` busca filas que
-- incumplen una condición y junta sus ids con `string_agg`. Sobre una tabla
-- VACÍA no hay filas que incumplan, `string_agg` devuelve NULL y el `IF ... IS
-- NOT NULL` no dispara: la migración pasa en falso. Y no mira cuántas filas hay,
-- así que 5 bases o 6 sectores también pasaban. Aquí se cuenta con `count(*)`,
-- que sobre una tabla vacía devuelve 0 —un valor que la comprobación SÍ ve— y se
-- exige el total exacto.
--
-- QUÉ COMPRUEBA:
--   1. `design_template_bases` tiene exactamente 6 filas y
--      `design_sector_templates` exactamente 7.
--   2. Las 6 bases declaran `gallery` en `sections`.
--   3. Los 7 sectores lo llevan en `business_sections`.
-- Cada fallo nombra el número real y las filas culpables.
--
-- NO TOCA NADA: ni `INSERT`, ni `UPDATE`, ni `DELETE`, ni `GRANT`, ni `CREATE`.
-- Solo lee y, si algo no cuadra, lanza. Idempotente por construcción: ejecutarla
-- dos veces da el mismo resultado porque no escribe.
--
-- POR QUÉ ES UN FICHERO NUEVO Y NO UNA EDICIÓN DE 0029: las migraciones son
-- forward-only. `migrate()` salta por nombre lo que ya está en
-- `schema_migrations`, así que retocar 0029 no llegaría a ninguna base que ya la
-- tuviera aplicada.

-- `count(*)` en vez de `string_agg`: sobre una tabla vacía devuelve 0, no NULL.
DO $$
DECLARE
  filas_bases       bigint;
  filas_sectores    bigint;
  bases_sin_galeria  text;
  sectores_sin_galeria text;
  total_bases_sin_galeria    bigint;
  total_sectores_sin_galeria bigint;
BEGIN
  -- 1. Recuentos exactos.
  SELECT count(*) INTO filas_bases FROM design_template_bases;
  SELECT count(*) INTO filas_sectores FROM design_sector_templates;

  IF filas_bases <> 6 THEN
    RAISE EXCEPTION 'design_template_bases tiene % filas, se esperaban 6', filas_bases;
  END IF;

  IF filas_sectores <> 7 THEN
    RAISE EXCEPTION 'design_sector_templates tiene % filas, se esperaban 7', filas_sectores;
  END IF;

  -- 2. Las seis bases declaran `gallery`.
  SELECT count(*), string_agg(id, ', ' ORDER BY id)
    INTO total_bases_sin_galeria, bases_sin_galeria
  FROM design_template_bases
  WHERE NOT (sections @> '[{"type":"gallery"}]'::jsonb);

  IF total_bases_sin_galeria > 0 THEN
    RAISE EXCEPTION 'bases sin galería: % de 6 (%). Faltan: %',
      total_bases_sin_galeria, filas_bases, bases_sin_galeria;
  END IF;

  -- 3. Los siete sectores la llevan en `business_sections`.
  SELECT count(*), string_agg(sector, ', ' ORDER BY sector)
    INTO total_sectores_sin_galeria, sectores_sin_galeria
  FROM design_sector_templates
  WHERE NOT ('gallery' = ANY (business_sections));

  IF total_sectores_sin_galeria > 0 THEN
    RAISE EXCEPTION 'sectores sin galería en business_sections: % de 7 (%). Faltan: %',
      total_sectores_sin_galeria, filas_sectores, sectores_sin_galeria;
  END IF;
END $$;

-- Sin GRANT ni CREATE: esta migración no crea objetos ni cambia permisos.

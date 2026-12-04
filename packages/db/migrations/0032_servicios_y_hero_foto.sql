-- Servicios con nombre en las 24 y foto en el hero de `editorial` (fase 2b).
--
-- POR QUÉ ES UN FICHERO NUEVO Y NO UNA EDICIÓN DE 0028: `migrate()` salta por
-- nombre los ficheros que ya están en `schema_migrations`, así que retocar el
-- `INSERT` de 0028 no llegaría a ninguna base que ya lo tenga aplicado; y sus
-- filas cierran con `ON CONFLICT DO NOTHING`, que tampoco reescribe. Es la misma
-- razón por la que 0029 y 0031 son ficheros propios.
--
-- QUÉ CAMBIA (`design_template_bases`), exactamente lo que ya dice
-- `agents/design/src/plantillas.ts`:
--   1. `editorial`: el hero de portada pasa de `graphic` (sin foto) a `band`
--      (titular grande y foto a sangre debajo). `graphic` se queda para las
--      páginas interiores, que es donde el producto lo usa. Sin esto, 28 de las
--      168 combinaciones salían con el hero vacío de imagen.
--   2. `ficha` y `manifiesto` declaran `features` (los servicios): detrás de
--      `text` y delante de `process` en `ficha`, y detrás de `text` y delante de
--      `gallery` en `manifiesto`, que es el sitio que manda `SECTION_ORDER`.
--      Eran las dos únicas bases sin bloque de servicios, o sea 8 de las 24
--      plantillas que no decían qué ofrece el negocio.
--   3. `manifiesto`: `image_role` deja de decir «sin foto de portada». El titular
--      sigue grande y centrado, pero ahora va SOBRE la foto a sangre; el dato
--      que lee el agente no puede describir un hero que ya no existe.
--
-- IDEMPOTENTE, y no por suerte: cada `UPDATE` lleva guarda, así que ejecutarla
-- dos veces no cambia el resultado.
--   · `editorial`: `sections @> '[{"type":"hero","variant":"graphic"}]'`. Una vez
--     cambiado el hero a `band`, la fila no cumple el `WHERE` y no se toca.
--   · `ficha` y `manifiesto`: `NOT (sections @> '[{"type":"features"}]')`. Si la
--     sección ya está, con la variante que sea, no se reescribe.
--   · `image_role`: `IS DISTINCT FROM`, para que la segunda pasada no escriba.
-- No hay ningún `INSERT`: esta migración no crea filas, solo corrige las de 0028.

UPDATE design_template_bases SET
  sections = '[{"type":"hero","variant":"band"},{"type":"text","variant":"wide"},{"type":"features","variant":"default"},{"type":"pricing"},{"type":"gallery","variant":"mosaic"},{"type":"faq"},{"type":"contact"},{"type":"cta"}]'
WHERE id = 'editorial' AND sections @> '[{"type":"hero","variant":"graphic"}]'::jsonb;

UPDATE design_template_bases SET
  sections = '[{"type":"hero","variant":"offset"},{"type":"text","variant":"wide"},{"type":"features","variant":"default"},{"type":"process"},{"type":"pricing"},{"type":"gallery"},{"type":"hours"},{"type":"contact","variant":"split"},{"type":"cta"}]'
WHERE id = 'ficha' AND NOT (sections @> '[{"type":"features"}]'::jsonb);

UPDATE design_template_bases SET
  sections = '[{"type":"hero","variant":"center"},{"type":"text","variant":"wide"},{"type":"features","variant":"default"},{"type":"gallery"},{"type":"faq"},{"type":"contact"},{"type":"cta","variant":"block"}]'
WHERE id = 'manifiesto' AND NOT (sections @> '[{"type":"features"}]'::jsonb);

UPDATE design_template_bases SET
  image_role = 'Titular grande y centrado sobre una foto a sangre'
WHERE id = 'manifiesto' AND image_role IS DISTINCT FROM 'Titular grande y centrado sobre una foto a sangre';

-- Comprobación final: lo que la fase 2b pide, contado, no supuesto.
-- Se cuenta con `count(*)` (no con `string_agg`) porque sobre una tabla vacía
-- `count` devuelve 0, un valor que la comprobación sí ve.
DO $$
DECLARE
  n_bases    int;
  n_servicios int;
  sin_servicios text;
BEGIN
  SELECT count(*) INTO n_bases FROM design_template_bases;
  IF n_bases <> 6 THEN
    RAISE EXCEPTION '0032: se esperaban 6 bases en design_template_bases, hay %', n_bases;
  END IF;

  SELECT count(*) INTO n_servicios
  FROM design_template_bases WHERE sections @> '[{"type":"features"}]'::jsonb;
  IF n_servicios <> 6 THEN
    SELECT string_agg(id, ', ') INTO sin_servicios
    FROM design_template_bases WHERE NOT (sections @> '[{"type":"features"}]'::jsonb);
    RAISE EXCEPTION '0032: % bases sin bloque de servicios: %', 6 - n_servicios, sin_servicios;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM design_template_bases
    WHERE id = 'editorial' AND sections @> '[{"type":"hero","variant":"band"}]'::jsonb
  ) THEN
    RAISE EXCEPTION '0032: editorial no quedó con el hero en banda (foto en la portada)';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM design_template_bases
    WHERE id = 'manifiesto' AND image_role = 'Titular grande y centrado sobre una foto a sangre'
  ) THEN
    RAISE EXCEPTION '0032: manifiesto no quedó con el papel de la foto al día';
  END IF;
END $$;

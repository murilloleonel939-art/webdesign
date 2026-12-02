-- La galería, declarada por cada base y cada sector (T-036).
--
-- POR QUÉ ES UNA MIGRACIÓN NUEVA Y NO UNA EDICIÓN DE 0028: `0028` viaja en
-- `origin/main` desde `aad734b`, y `migrate()` salta los ficheros que ya están
-- en `schema_migrations` por nombre. Sus `INSERT`, además, cierran con
-- `ON CONFLICT DO NOTHING`, que no reescribe filas existentes: editarla habría
-- dejado `carta`, `ficha` y `manifiesto` sin galería en toda base que ya la
-- tuviera aplicada, y con galería en las que se crearan de cero. Un fichero que
-- da resultados distintos según cuándo se aplicó no es una migración.
--
-- QUÉ CAMBIA: exactamente lo que ya dice `agents/design/src/plantillas.ts`.
--   1. `carta`, `ficha` y `manifiesto` declaran `gallery` en `sections`, en el
--      sitio que manda `SECTION_ORDER`: detrás de precios, delante de horario y
--      de las preguntas. Las otras tres bases (`editorial`, `retrato`,
--      `galeria`) ya la declaraban en 0028 y no se tocan.
--   2. `gallery` entra en `business_sections` de `despacho`, `salud`, `taller`,
--      `belleza` y `neutro`, que son los cinco sectores que no la pedían.
--      `hosteleria` y `comercio` ya la llevaban: su array no se reescribe.
--
-- POR QUÉ HACÍA FALTA: la política metía la galería siempre que hubiera fotos,
-- porque `incluir_galeria_minimo_fotos` la devolvía aunque el sector no la
-- pidiera. Al retirar esa excepción, el dato tiene que decir la verdad de lo que
-- el producto hace; sin estas filas, cinco sectores se quedan sin galería con
-- fotos disponibles y tres bases vuelven a la portada de una sola foto.
--
-- IDEMPOTENTE, y no por suerte: cada UPDATE lleva guarda, así que ejecutarla dos
-- veces no cambia el resultado ni duplica nada.
--   · Bases: `NOT (sections @> '[{"type":"gallery"}]'::jsonb)`. Si la base ya
--     tiene una galería —con la variante que sea— la fila no cumple el `WHERE` y
--     no se toca; al ser un literal completo tampoco puede repetir la sección.
--   · Sectores: `NOT ('gallery' = ANY (business_sections))`. Es la guarda que
--     impide que `array_append` meta una segunda `gallery`: la segunda pasada
--     actualiza cero filas y el array no crece.
-- No hay ningún `INSERT`: esta migración no crea filas, solo corrige las de 0028.

UPDATE design_template_bases SET
  sections = '[{"type":"hero","variant":"band"},{"type":"features","variant":"steps"},{"type":"process"},{"type":"pricing"},{"type":"gallery"},{"type":"hours"},{"type":"contact","variant":"split"},{"type":"cta"}]'
WHERE id = 'carta' AND NOT (sections @> '[{"type":"gallery"}]'::jsonb);

UPDATE design_template_bases SET
  sections = '[{"type":"hero","variant":"offset"},{"type":"text","variant":"wide"},{"type":"process"},{"type":"pricing"},{"type":"gallery"},{"type":"hours"},{"type":"contact","variant":"split"},{"type":"cta"}]'
WHERE id = 'ficha' AND NOT (sections @> '[{"type":"gallery"}]'::jsonb);

UPDATE design_template_bases SET
  sections = '[{"type":"hero","variant":"center"},{"type":"text","variant":"wide"},{"type":"gallery"},{"type":"faq"},{"type":"contact"},{"type":"cta","variant":"block"}]'
WHERE id = 'manifiesto' AND NOT (sections @> '[{"type":"gallery"}]'::jsonb);

-- El orden del array se respeta: `gallery` se añade AL FINAL de la lista
-- existente, igual que en el módulo (despacho: pricing, faq, metrics, gallery).
UPDATE design_sector_templates
SET business_sections = array_append(business_sections, 'gallery')
WHERE sector = 'despacho' AND NOT ('gallery' = ANY (business_sections));

UPDATE design_sector_templates
SET business_sections = array_append(business_sections, 'gallery')
WHERE sector = 'salud' AND NOT ('gallery' = ANY (business_sections));

UPDATE design_sector_templates
SET business_sections = array_append(business_sections, 'gallery')
WHERE sector = 'taller' AND NOT ('gallery' = ANY (business_sections));

UPDATE design_sector_templates
SET business_sections = array_append(business_sections, 'gallery')
WHERE sector = 'belleza' AND NOT ('gallery' = ANY (business_sections));

UPDATE design_sector_templates
SET business_sections = array_append(business_sections, 'gallery')
WHERE sector = 'neutro' AND NOT ('gallery' = ANY (business_sections));

-- ---------------------------------------------------------------------------
-- Comprobación: la galería tiene que estar en las seis bases y en los siete
-- sectores. Si falta en alguno, se falla aquí y no en una portada sin fotos.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  faltan_bases   text;
  faltan_sectores text;
BEGIN
  SELECT string_agg(id, ', ' ORDER BY id) INTO faltan_bases
  FROM design_template_bases
  WHERE NOT (sections @> '[{"type":"gallery"}]'::jsonb);

  IF faltan_bases IS NOT NULL THEN
    RAISE EXCEPTION 'bases sin galería tras 0029: %', faltan_bases;
  END IF;

  SELECT string_agg(sector, ', ' ORDER BY sector) INTO faltan_sectores
  FROM design_sector_templates
  WHERE NOT ('gallery' = ANY (business_sections));

  IF faltan_sectores IS NOT NULL THEN
    RAISE EXCEPTION 'sectores sin galería en business_sections tras 0029: %', faltan_sectores;
  END IF;
END $$;

-- Sin GRANT: 0028 ya dio SELECT a `app_platform` sobre estas tablas y un UPDATE
-- de filas no cambia el permiso. `app_llm_gateway` sigue sin verlas.

-- Ritmo de anchos por preset (T-033): la mitad que faltaba del criterio visual.
--
-- QUÉ PASABA: 0025 dio a cada preset su hero, su variante de features y su
-- fuente, y con eso los ocho dejaron de ser el mismo color. Pero todas las demás
-- secciones seguían al mismo ancho, así que una página se leía como una pila de
-- bloques iguales: exactamente el criterio 6 del encargo («si ves dos bloques
-- seguidos con el mismo ritmo y el mismo ancho, no está hecho»).
--
-- QUÉ HACE ESTA MIGRACIÓN: cada preset declara ahora CINCO variantes de
-- sección —hero, text, features, gallery y cta— y la tupla completa es distinta
-- en cada uno, con al menos TRES secciones distintas entre dos presets
-- cualesquiera (distancia de Hamming ≥ 3 sobre 5). No se toca 0025: esta
-- migración solo reescribe `sections`, y conserva el `typography` que puso 0025.
--
-- LAS OCHO TUPLAS (hero, text, features, gallery, cta) y su distancia mínima:
--   editorial  graphic  wide    default  grid    default
--   tech       graphic  wide    steps    mosaic  block
--   minimal    center   wide    cards    grid    block
--   trust      center   narrow  default  mosaic  default
--   warm       band     wide    cards    mosaic  default
--   studio     band     narrow  default  grid    block
--   fresh      full     narrow  steps    grid    default
--   bold       full     narrow  cards    mosaic  block
--
-- Comprobación de la distancia mínima (todas las parejas ≥ 3): editorial frente
-- a trust cambia text, features y gallery (3); tech frente a bold cambia hero,
-- text y features (3); minimal frente a warm cambia hero, text y features (3).
-- Las parejas que comparten hero nunca se quedan cortas por eso:
--   editorial/tech (graphic): features, gallery y cta distintos.
--   minimal/trust  (center):  text, features, gallery y cta distintos.
--   warm/studio    (band):    text, features, gallery y cta distintos.
--   fresh/bold     (full):    features, gallery y cta distintos.
--
-- NO se toca `colors`: los contrastes WCAG de 0009 (>4.5:1 ground/ink y
-- ground/accent) siguen siendo los mismos, y `cta--block` pinta con --accent y
-- --ink del tema, no con colores nuevos.
-- Las secciones que ya no existen en un preset (pricing, faq, testimonial…) se
-- conservan tal como las dejó 0025: aquí solo se reescribe la lista completa
-- con las cinco variantes declaradas y el resto de secciones del preset.

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"graphic"},{"type":"text","variant":"wide"},{"type":"features","variant":"default"},{"type":"testimonial"},{"type":"gallery","variant":"grid"},{"type":"cta","variant":"default"}]'
WHERE id = 'editorial';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"graphic"},{"type":"text","variant":"wide"},{"type":"features","variant":"steps"},{"type":"pricing"},{"type":"faq"},{"type":"gallery","variant":"mosaic"},{"type":"cta","variant":"block"}]'
WHERE id = 'tech';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"center"},{"type":"text","variant":"wide"},{"type":"features","variant":"cards"},{"type":"gallery","variant":"grid"},{"type":"contact","variant":"split"},{"type":"cta","variant":"block"}]'
WHERE id = 'minimal';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"center"},{"type":"text","variant":"narrow"},{"type":"features","variant":"default"},{"type":"testimonial"},{"type":"gallery","variant":"mosaic"},{"type":"contact","variant":"split"},{"type":"cta","variant":"default"}]'
WHERE id = 'trust';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"band"},{"type":"text","variant":"wide"},{"type":"features","variant":"cards"},{"type":"gallery","variant":"mosaic"},{"type":"testimonial"},{"type":"contact","variant":"split"},{"type":"cta","variant":"default"}]'
WHERE id = 'warm';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"band"},{"type":"text","variant":"narrow"},{"type":"features","variant":"default"},{"type":"gallery","variant":"grid"},{"type":"testimonial"},{"type":"contact","variant":"split"},{"type":"cta","variant":"block"}]'
WHERE id = 'studio';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"full"},{"type":"text","variant":"narrow"},{"type":"features","variant":"steps"},{"type":"gallery","variant":"grid"},{"type":"pricing"},{"type":"contact","variant":"split"},{"type":"cta","variant":"default"}]'
WHERE id = 'fresh';

UPDATE design_styles SET
  sections = '[{"type":"hero","variant":"full"},{"type":"text","variant":"narrow"},{"type":"features","variant":"cards"},{"type":"gallery","variant":"mosaic"},{"type":"cta","variant":"block"}]'
WHERE id = 'bold';

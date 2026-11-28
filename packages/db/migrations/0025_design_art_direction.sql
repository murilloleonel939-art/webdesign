-- Dirección de arte por preset (T-031): deja de haber ocho webs iguales.
--
-- QUÉ PASABA: los ocho presets de 0009 declaraban sus secciones sin `variant`
-- (`[{"type":"hero"},{"type":"text"},…]`), así que todos caían en el layout por
-- defecto. Y aunque la declararan, se perdía: `draft.ts` tipaba `variant` pero
-- nunca lo leía. El CSS ya tenía `hero--center`, `hero--image`, `hero--full`,
-- `hero--graphic` y `features--steps` sin que nadie los usara. Resultado: los
-- ocho presets solo cambiaban colores, fuente y márgenes.
--
-- QUÉ HACE ESTA MIGRACIÓN: asigna a cada preset una combinación ÚNICA de
-- variante de hero, variante de features, familia tipográfica (una de las cinco
-- direcciones con .ttf propio en `packages/renderer/fonts`) y escala. Ningún par
-- de presets coincide en la tupla `(hero, features, family, scale)`.
--
-- POR QUÉ CAMBIA TAMBIÉN LA FUENTE: `family` pasa a ser una DIRECCIÓN alojada
-- (`editorial`, `clasica`, `calida`, `moderna`, `rotunda`), no el nombre de una
-- familia suelta ("Inter", "Source Serif 4"…). Con Inter repartida por medio
-- catálogo, todas las webs se veían igual aunque el CSS fuese distinto. Los
-- valores antiguos no se pintaban distinto porque `themeCss` solo conoce las
-- cinco direcciones.
--
-- NO se tocan aquí los COLORES: 0009 los calculó con contraste WCAG (>4.5:1
-- ground/ink y ground/accent) y hay pruebas que lo comprueban. Esta migración no
-- reintroduce ningún color, así que no puede romper ese contraste.
-- Hero: graphic (titular sobre trama) / center / full (a sangre) / image.
-- Features: default (mosaico asimétrico con la primera tarjeta 2×2) o steps.
UPDATE design_styles SET
  typography = '{"family":"editorial","scale":"large"}',
  sections = '[{"type":"hero","variant":"graphic"},{"type":"text"},{"type":"features","variant":"default"},{"type":"testimonial"},{"type":"cta"}]'
WHERE id = 'editorial';

UPDATE design_styles SET
  typography = '{"family":"moderna","scale":"normal"}',
  sections = '[{"type":"hero","variant":"center"},{"type":"text"},{"type":"features","variant":"default"},{"type":"contact"}]'
WHERE id = 'minimal';

UPDATE design_styles SET
  typography = '{"family":"calida","scale":"large"}',
  sections = '[{"type":"hero","variant":"image"},{"type":"text"},{"type":"gallery"},{"type":"features","variant":"default"},{"type":"testimonial"},{"type":"contact"}]'
WHERE id = 'warm';

UPDATE design_styles SET
  typography = '{"family":"moderna","scale":"compact"}',
  sections = '[{"type":"hero","variant":"graphic"},{"type":"features","variant":"steps"},{"type":"pricing"},{"type":"faq"},{"type":"cta"}]'
WHERE id = 'tech';

UPDATE design_styles SET
  typography = '{"family":"clasica","scale":"large"}',
  sections = '[{"type":"hero","variant":"image"},{"type":"gallery"},{"type":"text"},{"type":"features","variant":"steps"},{"type":"testimonial"},{"type":"contact"}]'
WHERE id = 'studio';

UPDATE design_styles SET
  typography = '{"family":"clasica","scale":"comfortable"}',
  sections = '[{"type":"hero","variant":"center"},{"type":"features","variant":"steps"},{"type":"testimonial"},{"type":"pricing"},{"type":"contact"}]'
WHERE id = 'trust';

UPDATE design_styles SET
  typography = '{"family":"rotunda","scale":"normal"}',
  sections = '[{"type":"hero","variant":"full"},{"type":"text"},{"type":"gallery"},{"type":"features","variant":"default"},{"type":"pricing"},{"type":"contact"}]'
WHERE id = 'fresh';

UPDATE design_styles SET
  typography = '{"family":"rotunda","scale":"xlarge"}',
  sections = '[{"type":"hero","variant":"full"},{"type":"features","variant":"steps"},{"type":"gallery"},{"type":"cta"},{"type":"contact"}]'
WHERE id = 'bold';


-- Tuplas resultantes (hero, features, familia, escala): las ocho distintas.
--   editorial → graphic, default, editorial, large
--   minimal   → center,  default, moderna,   normal
--   warm      → image,   default, calida,    large
--   tech      → graphic, steps,   moderna,   compact
--   studio    → image,   steps,   clasica,   large
--   trust     → center,  steps,   clasica,   comfortable
--   fresh     → full,    default, rotunda,   normal
--   bold      → full,    steps,   rotunda,   xlarge

-- Preset `nocturno` (T-035): el que sí se mueve.
--
-- POR QUÉ: los ocho presets del catálogo comparten un registro claro y
-- contenido (fondos casi blancos, acentos saturados pero amables) y ninguno
-- declara un `motion` alto. El dial `motion` existía en el esquema y no lo leía
-- nadie, así que ninguna página se movía. Este preset existe para tener un
-- registro OPUESTO: fondo casi negro, una sola tinta clara, un acento vivo y
-- `motion: 8`, que es el tramo que enciende revelado, marquesina y carrusel.
--
-- CONTRASTE (fórmula WCAG 2.1, no «a ojo») sobre ground #0b0b0f:
--   ink    #f2f2f6 sobre ground → 17.59:1  (texto normal, AAA)
--   accent #22d3a6 sobre ground → 10.23:1  (acento como texto y como filete)
--   ground #0b0b0f sobre accent → 10.23:1  (lo que pinta `cta--block` y el
--                                           botón de la banda, que van al
--                                           revés: acento de fondo)
-- El par que NO se usa es accent sobre ink (1.72:1): por eso ninguna regla del
-- tema pone texto de acento sobre la tinta clara.
--
-- DIRECCIÓN DE ARTE (hero, text, features, gallery, cta), sin repetir la tupla
-- de ningún preset: hero `offset` (el titular arranca desplazado sobre la foto),
-- text `default`, features `default` (mosaico con la primera pieza 2x2), gallery
-- `mosaic`, cta `block`.
-- Distancia mínima con los ocho anteriores: 3 secciones (frente a `editorial` y
-- `trust`), que es el mínimo que exige 0026. `offset` no lo usaba ningún preset
-- hasta ahora: era la única variante del CSS sin catálogo que la pidiera.
-- Tipografía `rotunda` (Young Serif en el titular, Outfit en el cuerpo) a escala
-- `xlarge`: el registro oscuro pide titular de cartel. `bold` comparte familia y
-- escala, pero su hero, su features y su cta son otros.
--
-- NO se toca ningún preset existente ni las migraciones 0025/0026: solo se
-- inserta una fila nueva. `ON CONFLICT DO NOTHING` la hace idempotente.

INSERT INTO design_styles (id, name, summary, colors, typography, spacing, radius, dials, sections, verified_at, status)
VALUES (
  'nocturno',
  'Nocturno',
  'Noche y luz: fondo casi negro, un solo acento vivo, titular de cartel y movimiento alto.',
  '{"ground":"#0b0b0f","ink":"#f2f2f6","accent":"#22d3a6"}',
  '{"family":"rotunda","scale":"xlarge"}',
  '{"margin":56,"sectionGap":80}',
  'square',
  -- `motion: 8` es lo que enciende el tramo alto del tema. Sin este número, el
  -- preset se vería como los demás.
  '{"variance":7,"motion":8,"density":4}',
  '[{"type":"hero","variant":"offset"},{"type":"features","variant":"default"},{"type":"gallery","variant":"mosaic"},{"type":"testimonial"},{"type":"cta","variant":"block"}]',
  now(),
  'active'
)
ON CONFLICT (id) DO NOTHING;

-- El rol de lectura de la plataforma ya tiene SELECT sobre `design_styles`
-- (0009); una fila nueva no necesita permisos nuevos.

-- PLANTILLAS: base × tono, más las reglas de sector (fase 2b del rediseño).
--
-- QUÉ RESUELVE: hasta ahora un sitio salía de un preset de `design_styles`, que
-- describe ESTILO (colores, fuente, márgenes, secciones sueltas). El modelo
-- escribía el copy libre, así que dos negocios distintos acababan con la misma
-- página con otros colores. El producto pasa a lo que hace Wix: hay pocas
-- COMPOSICIONES que el sistema ya sabe cómo son, elige una y la ADAPTA.
--
-- POR QUÉ TABLAS NUEVAS Y NO COLUMNAS EN `design_styles`:
--
--   1. `design_styles` es un catálogo plano: una fila = un preset con su paleta,
--      su tipografía y sus secciones. Una plantilla es el CRUCE de dos cosas que
--      se prueban por separado: la composición (base) y el registro (tono). Con
--      columnas habría que repetir la paleta en 6 filas y la composición en 4, y
--      cualquier corrección de contraste habría que hacerla seis veces y podría
--      quedar desparejada.
--   2. Los presets existentes NO se tocan: hay sitios publicados que guardan su
--      `presetId` y su tema. Una tabla nueva deja el camino viejo exactamente
--      como estaba (el respaldo que pide el encargo).
--   3. `design_styles.id` es el `presetId` del documento (máx. 60 caracteres) y
--      los presets se eligen con `apply_preset`. Una plantilla se elige con su
--      propio criterio (sector → compatibles → modelo / palabras / reparto) y se
--      registra aparte; mezclarlo en la misma tabla obligaría a que todo el
--      código preguntara «¿esto es un preset o una plantilla?».
--
-- LAS CUATRO TABLAS:
--
--   design_template_bases   6 composiciones. `sections` es la tupla declarada:
--                           qué entra, en qué orden y con qué variante. Su CSS
--                           ya existe en `packages/renderer/src/theme-css.ts`, y
--                           la prueba `variantes-css.test.mjs` lo exige (esta
--                           migración está en su lista de ficheros).
--   design_template_tones   4 registros. `dials.motion` es parte del tono: el
--                           sobrio no se mueve (0) y el lúdico sí (7).
--   design_templates        las 24 = bases × tonos, materializadas con un CROSS
--                           JOIN. Materializar y no calcular al vuelo es
--                           deliberado: el panel de la fase siguiente listará
--                           plantillas, y un producto que se calcula no se puede
--                           marcar inactivo ni corregir una fila concreta.
--   design_sector_templates por sector: bases y tonos válidos (ordenados por
--                           preferencia) y secciones de negocio que entran. La
--                           política de adaptación lee de aquí.
--
-- CONTRASTE de los cuatro tonos (WCAG 2.1, calculado; `plantillas.test.mjs` lo
-- vuelve a exigir): ink/ground 16.47 · 15.13 · 13.93 · 15.89; accent/ground
-- 9.62 · 6.83 · 6.17 · 7.72. Todos por encima de 4.5:1, que es el mínimo AA para
-- texto normal.
--
-- NINGÚN acento cae en la banda violeta/índigo 235–295° (los cuatro: 214, 20,
-- 173, 46). Es una regla del producto (`anti-ia.ts`), no una preferencia.
--
-- Forward-only e idempotente: no modifica ninguna fila existente y todo lleva
-- `ON CONFLICT DO NOTHING`.

-- ---------------------------------------------------------------------------
-- 1. Las seis bases
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS design_template_bases (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  summary     text NOT NULL,
  -- Papel de la foto en la composición: lo que hace que dos bases con las
  -- mismas secciones no se lean igual.
  image_role  text NOT NULL,
  sections    jsonb NOT NULL,
  verified_at timestamptz,
  status      text NOT NULL DEFAULT 'active'
);

INSERT INTO design_template_bases (id, name, summary, image_role, sections, verified_at, status) VALUES
  ('editorial', 'Editorial',
   'Titular grande y foto a sangre: la página se lee como un reportaje.',
   'Foto a sangre en el hero (mosaico en la galería)',
   '[{"type":"hero","variant":"graphic"},{"type":"text","variant":"wide"},{"type":"features","variant":"default"},{"type":"pricing"},{"type":"gallery","variant":"mosaic"},{"type":"faq"},{"type":"contact"},{"type":"cta"}]',
   now(), 'active'),
  ('retrato', 'Retrato',
   'La foto manda a un lado y el texto la acompaña: quien atiende es el argumento.',
   'Retrato en el hero, a un lado del titular',
   '[{"type":"hero","variant":"image"},{"type":"text","variant":"narrow"},{"type":"features","variant":"cards"},{"type":"team"},{"type":"gallery","variant":"grid"},{"type":"contact","variant":"split"},{"type":"cta"}]',
   now(), 'active'),
  ('carta', 'Carta',
   'La lista de precios es el eje: servicios con su importe, paso a paso.',
   'Banda ancha bajo el titular (sin foto protagonista)',
   '[{"type":"hero","variant":"band"},{"type":"features","variant":"steps"},{"type":"process"},{"type":"pricing"},{"type":"hours"},{"type":"contact","variant":"split"},{"type":"cta"}]',
   now(), 'active'),
  ('galeria', 'Galería',
   'El trabajo habla: mosaico de fotos, cifras y un cierre a banda completa.',
   'Foto de fondo a sangre en el hero y mosaico en la galería',
   '[{"type":"hero","variant":"full"},{"type":"features"},{"type":"gallery","variant":"mosaic"},{"type":"metrics"},{"type":"contact","variant":"split"},{"type":"cta","variant":"block"}]',
   now(), 'active'),
  ('ficha', 'Ficha',
   'Datos prácticos: cuándo, dónde, cuánto y qué traer, antes que nada.',
   'Foto desplazada junto al titular (offset)',
   '[{"type":"hero","variant":"offset"},{"type":"text","variant":"wide"},{"type":"process"},{"type":"pricing"},{"type":"hours"},{"type":"contact","variant":"split"},{"type":"cta"}]',
   now(), 'active'),
  ('manifiesto', 'Manifiesto',
   'Texto grande y pocas fotos: la página explica una idea y cierra con una banda.',
   'Sin foto de portada: el texto ocupa el hero',
   '[{"type":"hero","variant":"center"},{"type":"text","variant":"wide"},{"type":"faq"},{"type":"contact"},{"type":"cta","variant":"block"}]',
   now(), 'active')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Los cuatro tonos
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS design_template_tones (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  summary    text NOT NULL,
  colors     jsonb NOT NULL,
  typography jsonb NOT NULL,
  spacing    jsonb NOT NULL,
  radius     text NOT NULL,
  dials      jsonb NOT NULL,
  CHECK (radius IN ('square', 'rounded', 'pill'))
);

INSERT INTO design_template_tones (id, name, summary, colors, typography, spacing, radius, dials) VALUES
  -- `motion: 0` es el tono que NO se mueve: ni revelado ni hover animado.
  ('sobrio', 'Sobrio',
   'Papel cálido, tinta casi negra y un azul de tinta. Sin movimiento.',
   '{"ground":"#f5f4f1","ink":"#14161a","accent":"#1c3f6e"}',
   '{"family":"moderna","scale":"normal"}',
   '{"margin":56,"sectionGap":72}',
   'square',
   '{"variance":3,"motion":0,"density":5}'),
  ('calido', 'Cálido',
   'Fondo marfil, teja tostada y serif de lectura. Movimiento mínimo: revelado y hover.',
   '{"ground":"#faf1e6","ink":"#241b14","accent":"#8c3b12"}',
   '{"family":"calida","scale":"large"}',
   '{"margin":60,"sectionGap":76}',
   'rounded',
   '{"variance":4,"motion":3,"density":5}'),
  -- `motion: 7` es el tramo alto del tema (>= 6): marquesina y carrusel.
  ('ludico', 'Lúdico',
   'Amarillo de papel, verde azulado y titular redondo. Sí se mueve: marquesina y carrusel.',
   '{"ground":"#fdf7e3","ink":"#1f2a1c","accent":"#00695c"}',
   '{"family":"rotunda","scale":"large"}',
   '{"margin":48,"sectionGap":64}',
   'pill',
   '{"variance":8,"motion":7,"density":4}'),
  -- Se mueve por debajo del tramo de marquesina: revelado y hover, no carrusel.
  ('lujo', 'Lujo',
   'Casi negro, marfil y oro viejo; serif editorial y aire. Se mueve poco y despacio.',
   '{"ground":"#141210","ink":"#f2ece1","accent":"#c9a227"}',
   '{"family":"editorial","scale":"large"}',
   '{"margin":72,"sectionGap":96}',
   'square',
   '{"variance":5,"motion":4,"density":6}')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Las 24 plantillas: base × tono
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS design_templates (
  id         text PRIMARY KEY,
  base_id    text NOT NULL REFERENCES design_template_bases (id),
  tone_id    text NOT NULL REFERENCES design_template_tones (id),
  -- Nombre comercial («Carta · Cálido»): sale del cruce, se guarda porque es lo
  -- que ve el cliente en la fase siguiente.
  name       text NOT NULL,
  summary    text NOT NULL,
  sections   jsonb NOT NULL,
  colors     jsonb NOT NULL,
  typography jsonb NOT NULL,
  spacing    jsonb NOT NULL,
  radius     text NOT NULL,
  dials      jsonb NOT NULL,
  verified_at timestamptz,
  status     text NOT NULL DEFAULT 'active',
  UNIQUE (base_id, tone_id)
);

-- El CROSS JOIN no es un atajo de escritura: las 24 combinaciones tienen que
-- existir TODAS y ninguna es un caso especial. Escribirlas a mano invita a que
-- falte una y a que su paleta discrepe de la del tono.
INSERT INTO design_templates (
  id, base_id, tone_id, name, summary, sections, colors, typography, spacing, radius, dials, verified_at, status
)
SELECT
  b.id || '-' || t.id,
  b.id,
  t.id,
  b.name || ' · ' || t.name,
  b.summary || ' Registro ' || lower(t.name) || '.',
  b.sections,
  t.colors,
  t.typography,
  t.spacing,
  t.radius,
  t.dials,
  now(),
  'active'
FROM design_template_bases AS b
CROSS JOIN design_template_tones AS t
WHERE b.status = 'active' AND t.id IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Reglas de sector
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS design_sector_templates (
  sector            text PRIMARY KEY,
  -- Bases que encajan, EN ORDEN de preferencia: el reparto determinista
  -- respeta el orden de la lista.
  bases             text[] NOT NULL,
  -- Tonos razonables para el sector. Una clínica no recibe el lúdico.
  tones             text[] NOT NULL,
  -- Secciones de negocio que entran en este sector (pricing, team, hours,
  -- gallery, metrics). La política de adaptación quita las demás.
  business_sections text[] NOT NULL,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

INSERT INTO design_sector_templates (sector, bases, tones, business_sections) VALUES
  ('despacho',   ARRAY['editorial','ficha','carta'],          ARRAY['sobrio','lujo','calido'],          ARRAY['pricing','faq','metrics']),
  ('hosteleria', ARRAY['galeria','carta','retrato'],          ARRAY['calido','ludico','lujo'],          ARRAY['pricing','hours','gallery','metrics']),
  ('comercio',   ARRAY['galeria','retrato','editorial'],      ARRAY['calido','ludico','sobrio'],        ARRAY['pricing','gallery','team','metrics']),
  ('salud',      ARRAY['ficha','retrato','editorial'],        ARRAY['sobrio','calido'],                 ARRAY['hours','team','pricing']),
  ('taller',     ARRAY['ficha','carta','manifiesto'],         ARRAY['sobrio','calido'],                 ARRAY['pricing','hours','team']),
  ('belleza',    ARRAY['retrato','galeria','carta'],          ARRAY['calido','lujo','ludico'],          ARRAY['pricing','team','hours','metrics']),
  ('neutro',     ARRAY['editorial','manifiesto','ficha'],     ARRAY['sobrio','calido','ludico','lujo'], ARRAY['hours','team'])
ON CONFLICT (sector) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Permisos y comprobación
-- ---------------------------------------------------------------------------

-- Mismo patrón que 0021: si el rol no existe, se falla en voz alta en vez de
-- dejar el permiso sin conceder en silencio. Solo lectura: el catálogo lo edita
-- una migración, no la aplicación.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_platform') THEN
    RAISE EXCEPTION 'falta el rol app_platform: aplica 0002 antes';
  END IF;
END $$;

GRANT SELECT ON design_template_bases, design_template_tones, design_templates, design_sector_templates TO app_platform;

-- `app_llm_gateway` no pinta el panel: no necesita estas tablas. Si algún día
-- las necesita, se le concede en su propia migración, no aquí por descuido.

DO $$
DECLARE
  n_templates int;
  n_sectores  int;
  n_bases     int;
  n_tonos     int;
BEGIN
  SELECT count(*) INTO n_bases FROM design_template_bases;
  SELECT count(*) INTO n_tonos FROM design_template_tones;
  SELECT count(*) INTO n_templates FROM design_templates;
  SELECT count(*) INTO n_sectores FROM design_sector_templates;
  IF n_bases <> 6 THEN
    RAISE EXCEPTION 'se esperaban 6 bases de plantilla, hay %', n_bases;
  END IF;
  IF n_tonos <> 4 THEN
    RAISE EXCEPTION 'se esperaban 4 tonos, hay %', n_tonos;
  END IF;
  -- 6 × 4: si esto falla, una base o un tono se quedó fuera del cruce.
  IF n_templates <> 24 THEN
    RAISE EXCEPTION 'se esperaban 24 plantillas (6 bases x 4 tonos), hay %', n_templates;
  END IF;
  IF n_sectores <> 7 THEN
    RAISE EXCEPTION 'se esperaban 7 reglas de sector, hay %', n_sectores;
  END IF;
END $$;

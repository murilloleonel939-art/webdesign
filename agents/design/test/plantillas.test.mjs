import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BASES,
  PLANTILLAS,
  REGLAS_SECTOR,
  SECTION_ORDER,
  SECTORES,
  TONOS,
  basePorId,
  diferenciaEstructural,
  esCompatible,
  plantillaPorId,
  plantillasCompatibles,
  presetDePlantilla,
  sectorForBrief,
} from "../dist/index.js";
import { contrastRatio } from "@webdesign/linter";
import { BANDA_VIOLETA, esCromatico, hslDe } from "@webdesign/lint-visual";

// EL CATÁLOGO DE PLANTILLAS, comprobado como datos.
//
// Cuatro cosas tienen que ser verdad por construcción, no por suerte:
//   1. Dos bases cualesquiera difieren en al menos TRES secciones (si no, son
//      la misma página con otro nombre).
//   2. Los cuatro tonos pasan AA en los pares que el tema pinta, tienen UN solo
//      color cromático y ningún acento cae en el violeta de los generadores.
//   3. Cada sector tiene plantillas compatibles, y las reglas no admiten lo que
//      el producto prohíbe (una clínica con el tono lúdico).
//   4. Las migraciones dicen EXACTAMENTE lo mismo que este módulo: si alguien
//      cambia un color en el SQL y no aquí, la prueba falla.

const MIGRACIONES = new URL("../../../packages/db/migrations/", import.meta.url);
const SQL = readFileSync(new URL("0028_design_templates.sql", MIGRACIONES), "utf8");
// 0029 (T-036) corrige filas que 0028 ya insertó, con `UPDATE` y no con una
// edición del fichero publicado: `migrate()` salta por nombre los ficheros que
// ya están en `schema_migrations`, así que lo que la base tiene al terminar es
// 0028 con estos `UPDATE` encima. Comparar contra 0028 a secas es comparar
// contra una foto vieja.
const SQL_GALERIA = readFileSync(new URL("0029_gallery_sections.sql", MIGRACIONES), "utf8");

/** Minúsculas y sin acentos, para comparar nombres que en SQL van con tilde. */
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Lo que 0029 cambia sobre 0028, leído del propio SQL.
 *
 * `bases`: id → secciones completas que deja el `UPDATE`.
 * `sectores`: sector → sección que `array_append` añade al final.
 */
function cambiosDe0029(sql) {
  const bases = new Map();
  for (const m of sql.matchAll(/sections = '(\[\{"type"[\s\S]*?\])'\s+WHERE id = '([a-z]+)'/gu)) {
    bases.set(m[2], JSON.parse(m[1]));
  }
  const sectores = new Map();
  for (const m of sql.matchAll(/business_sections = array_append\(business_sections, '([a-z]+)'\)\s+WHERE sector = '([a-z]+)'/gu)) {
    sectores.set(m[2], m[1]);
  }
  return { bases, sectores };
}

const CAMBIOS = cambiosDe0029(SQL_GALERIA);

// 0032 (fase 2b) es otra corrección de filas de 0028 con la misma forma de
// `UPDATE`: hero de `editorial` a banda, `features` en `ficha` y `manifiesto`, y
// el papel de la foto de `manifiesto` al día. Se lee con el mismo patrón —lo que
// la base tiene al terminar es 0028 + 0029 + 0032— y se suma a `CAMBIOS`, para
// que la comparación siga siendo contra el estado real y no contra una foto fija.
const SQL_SERVICIOS = readFileSync(new URL("0032_servicios_y_hero_foto.sql", MIGRACIONES), "utf8");
const CAMBIOS_32 = cambiosDe0029(SQL_SERVICIOS);
for (const [id, secciones] of CAMBIOS_32.bases) CAMBIOS.bases.set(id, secciones);

/** `image_role` que deja 0032, por base (lo demás lo sigue diciendo 0028). */
const PAPEL_32 = new Map(
  [...SQL_SERVICIOS.matchAll(/image_role = '([^']*)'\s+WHERE id = '([a-z]+)'/gu)].map((m) => [m[2], m[1]]),
);

// ---------------------------------------------------------------------------
// 1. Forma del catálogo
// ---------------------------------------------------------------------------

test("6 bases × 4 tonos = 24 plantillas, con id y nombre comercial", () => {
  assert.equal(BASES.length, 6, "seis bases");
  assert.equal(TONOS.length, 4, "cuatro tonos");
  assert.equal(PLANTILLAS.length, 24, "24 plantillas");
  assert.equal(new Set(PLANTILLAS.map((p) => p.id)).size, 24, "ids únicos");
  for (const p of PLANTILLAS) {
    assert.equal(p.id, `${p.baseId}-${p.tonoId}`, `id = base-tono en ${p.id}`);
    assert.match(p.name, /^\S.* · \S.*$/, `nombre comercial en ${p.id}: ${p.name}`);
    assert.ok(p.summary.length > 20, `descripción corta en ${p.id}`);
    assert.ok(plantillaPorId(p.id) === p, `${p.id} se encuentra por id`);
  }
  // Las 24 combinaciones existen, sin repeticiones de (base, tono).
  const pares = new Set(PLANTILLAS.map((p) => `${p.baseId}|${p.tonoId}`));
  assert.equal(pares.size, 24);
});

test("toda base declara hero primero y cierre al final, en el orden de lectura", () => {
  for (const base of BASES) {
    const tipos = base.sections.map((s) => s.type);
    assert.equal(tipos[0], "hero", `${base.id}: el hero va primero`);
    const ultimo = tipos[tipos.length - 1];
    assert.ok(ultimo === "cta" || ultimo === "contact", `${base.id}: cierra con contacto o CTA`);
    // El orden declarado tiene que ser coherente con SECTION_ORDER: si no, la
    // página se leería de una forma y el plan de otra.
    const posiciones = tipos.map((t) => SECTION_ORDER.indexOf(t));
    assert.ok(posiciones.every((i) => i >= 0), `${base.id}: todos los tipos están en SECTION_ORDER`);
    for (let i = 1; i < posiciones.length; i += 1) {
      assert.ok(posiciones[i] >= posiciones[i - 1], `${base.id}: ${tipos[i]} va antes de ${tipos[i - 1]} y SECTION_ORDER dice lo contrario`);
    }
    assert.equal(new Set(tipos).size, tipos.length, `${base.id}: ninguna sección repetida`);
    assert.ok(base.imageRole.length > 10, `${base.id}: el papel de la foto está declarado`);
  }
});

test("dos bases cualesquiera difieren en al menos TRES secciones estructuralmente", () => {
  const fallos = [];
  for (let i = 0; i < BASES.length; i += 1) {
    for (let j = i + 1; j < BASES.length; j += 1) {
      const a = BASES[i];
      const b = BASES[j];
      const n = diferenciaEstructural(a.sections, b.sections);
      if (n < 3) fallos.push(`${a.id} vs ${b.id}: solo ${n} sección(es) de diferencia`);
    }
  }
  assert.deepEqual(fallos, [], `bases demasiado parecidas:\n${fallos.join("\n")}`);
  // Control positivo: la misma tupla NO difiere, y quitar una sección cuenta.
  assert.equal(diferenciaEstructural(BASES[0].sections, BASES[0].sections), 0);
  assert.ok(diferenciaEstructural(BASES[0].sections, BASES[0].sections.slice(0, -1)) >= 1);
});

// ---------------------------------------------------------------------------
// 2. Los tonos: contraste, un solo acento, banda prohibida, movimiento
// ---------------------------------------------------------------------------

test("cada tono supera AA 4.5 en todos los pares que pinta el tema", () => {
  const fallos = [];
  for (const tono of TONOS) {
    const { ground, ink, accent } = tono.colors;
    const pares = [
      ["ink/ground", contrastRatio(ink, ground)],
      ["accent/ground", contrastRatio(accent, ground)],
      // Los botones y la banda del CTA van al revés: ground sobre accent.
      ["ground/accent", contrastRatio(ground, accent)],
    ];
    for (const [nombre, valor] of pares) {
      if (valor < 4.5) fallos.push(`${tono.id} ${nombre} = ${valor.toFixed(2)} < 4.5`);
    }
  }
  assert.deepEqual(fallos, [], `tonos por debajo de AA:\n${fallos.join("\n")}`);
});

test("cada tono tiene UN solo color cromático y el acento fuera del violeta", () => {
  const fallos = [];
  for (const tono of TONOS) {
    const cromaticos = ["ground", "ink", "accent"].filter((k) => esCromatico(tono.colors[k]));
    if (cromaticos.length !== 1) fallos.push(`${tono.id}: ${cromaticos.length} cromáticos (${cromaticos.join(", ")})`);
    if (cromaticos.length === 1 && cromaticos[0] !== "accent") fallos.push(`${tono.id}: el cromático debería ser el acento, es ${cromaticos[0]}`);
    const h = hslDe(tono.colors.accent);
    const [min, max] = BANDA_VIOLETA;
    if (h === undefined || (h.h >= min && h.h <= max)) fallos.push(`${tono.id}: acento en la banda prohibida (${h?.h.toFixed(0)}°)`);
  }
  assert.deepEqual(fallos, [], `tonos fuera de la política de color:\n${fallos.join("\n")}`);
});

test("la banda prohibida cubre el violeta/índigo por defecto y deja fuera el azul", () => {
  // Los cuatro colores que el catálogo de unslop-ui nombra como «AI purple».
  for (const hex of ["#6366f1", "#8b5cf6", "#a855f7", "#d946ef"]) {
    const h = hslDe(hex);
    assert.ok(h.h >= BANDA_VIOLETA[0] && h.h <= BANDA_VIOLETA[1], `${hex} (${h.h.toFixed(0)}°) debería estar dentro`);
  }
  // Y el azul franco de Tailwind no: un azul de marca no es el tic.
  const azul = hslDe("#3b82f6");
  assert.ok(azul.h < BANDA_VIOLETA[0], `#3b82f6 (${azul.h.toFixed(0)}°) no debería estar dentro`);
});

test("la familia tipográfica del tono es una de las cinco direcciones alojadas", () => {
  const direcciones = new Set(["editorial", "clasica", "calida", "moderna", "rotunda"]);
  for (const tono of TONOS) {
    assert.ok(direcciones.has(tono.typography.family), `${tono.id}: familia ${tono.typography.family}`);
    assert.notEqual(tono.typography.family, "Inter");
  }
  // Y no todos los tonos comparten familia: si no, el tono no cambia la letra.
  assert.ok(new Set(TONOS.map((t) => t.typography.family)).size >= 3, "los tonos no comparten todos la misma familia");
});

test("el movimiento es parte del tono: sobrio no se mueve, lúdico y lujo sí, de forma distinta", () => {
  const motion = Object.fromEntries(TONOS.map((t) => [t.id, t.dials.motion]));
  assert.ok(motion.sobrio <= 1, `sobrio no se mueve (motion ${motion.sobrio})`);
  // El tema enciende revelado y hover desde 2 y marquesina/carrusel desde 6.
  assert.ok(motion.ludico >= 6, `lúdico tiene el tramo alto (motion ${motion.ludico})`);
  assert.ok(motion.lujo >= 2 && motion.lujo < 6, `lujo se mueve pero sin marquesina (motion ${motion.lujo})`);
  assert.ok(motion.calido >= 2 && motion.calido < 6, `cálido se mueve poco (motion ${motion.calido})`);
  assert.notEqual(motion.ludico, motion.lujo, "lúdico y lujo no se mueven igual");
});

// ---------------------------------------------------------------------------
// 3. Reglas de sector
// ---------------------------------------------------------------------------

test("cada sector tiene bases y tonos válidos, y al menos una plantilla compatible", () => {
  assert.equal(SECTORES.length, 7);
  assert.deepEqual(Object.keys(REGLAS_SECTOR).sort(), [...SECTORES].sort());
  for (const sector of SECTORES) {
    const reglas = REGLAS_SECTOR[sector];
    assert.ok(reglas.bases.length >= 1, `${sector} sin bases`);
    assert.ok(reglas.tonos.length >= 1, `${sector} sin tonos`);
    for (const baseId of reglas.bases) assert.ok(basePorId(baseId) !== undefined, `${sector}: base ${baseId} no existe`);
    for (const tonoId of reglas.tonos) assert.ok(TONOS.some((t) => t.id === tonoId), `${sector}: tono ${tonoId} no existe`);
    const compatibles = plantillasCompatibles(sector);
    assert.ok(compatibles.length >= 1, `${sector} sin plantillas compatibles`);
    // El orden de `plantillasCompatibles` es el de preferencia del sector.
    assert.equal(compatibles[0].baseId, reglas.bases[0], `${sector}: la primera compatible es la base preferida`);
    for (const p of compatibles) assert.ok(esCompatible(p, sector), `${p.id} no debería ser compatible con ${sector}`);
  }
});

test("una clínica no recibe el tono lúdico y una guardería/tienda sí puede", () => {
  assert.ok(!REGLAS_SECTOR.salud.tonos.includes("ludico"), "salud no admite lúdico");
  assert.ok(!REGLAS_SECTOR.despacho.tonos.includes("ludico"), "despacho no admite lúdico");
  assert.ok(REGLAS_SECTOR.comercio.tonos.includes("ludico"), "comercio sí admite lúdico");
  assert.ok(REGLAS_SECTOR.belleza.tonos.includes("ludico"), "belleza sí admite lúdico");
  // Y la compatibilidad se comprueba de verdad, no solo mirando la lista.
  const ludicoEditorial = plantillaPorId("editorial-ludico");
  assert.ok(ludicoEditorial !== undefined);
  assert.equal(esCompatible(ludicoEditorial, "salud"), false);
});

test("el sector del brief y el catálogo hablan el mismo idioma", () => {
  // El sector sale de `sectorForBrief`; aquí se comprueba que un brief real de
  // cada sector encuentra plantillas compatibles sin tocar nada más.
  const casos = [
    ["clínica dental", "salud"],
    ["peluquería", "belleza"],
    ["restaurante", "hosteleria"],
    ["taller mecánico", "taller"],
    ["tienda de ropa", "comercio"],
    ["despacho de abogados", "despacho"],
    ["consultoría de datos", "despacho"],
  ];
  for (const [tipo, esperado] of casos) {
    const sector = sectorForBrief({ businessType: tipo, name: "Negocio", city: "Madrid", service: "servicio", contact: "600000000" });
    assert.equal(sector, esperado, `${tipo} → ${sector}`);
    assert.ok(plantillasCompatibles(sector).length >= 1, `${sector} sin plantillas`);
  }
});

// ---------------------------------------------------------------------------
// 4. El preset que sale de una plantilla
// ---------------------------------------------------------------------------

test("presetDePlantilla cierra las secciones y no toca el tono", () => {
  for (const p of PLANTILLAS) {
    const preset = presetDePlantilla(p);
    assert.equal(preset.final, true, `${p.id}: secciones finales`);
    assert.deepEqual(preset.plantilla, { baseId: p.baseId, tonoId: p.tonoId });
    assert.deepEqual(preset.colors, p.colors);
    assert.deepEqual(preset.typography, p.typography);
    assert.equal(preset.radius, p.radius);
    assert.deepEqual(preset.dials, p.dials);
    assert.equal(preset.sections.length, p.sections.length);
    assert.equal(preset.sections[0].type, "hero");
  }
});

// ---------------------------------------------------------------------------
// 5. La migración dice lo mismo que el módulo
// ---------------------------------------------------------------------------

test("0028, 0029 y 0032 dejan las 6 bases con las mismas secciones que el módulo", () => {
  for (const base of BASES) {
    // ('id', 'Nombre', 'resumen', 'papel de la foto', '[{...}]', now(), 'active')
    const re = new RegExp(`\\('${base.id}',\\s*'([^']*)',\\s*'([^']*)',\\s*'([^']*)',\\s*'(\\[\\{"type"[\\s\\S]*?\\])'`, "u");
    const m = re.exec(SQL);
    assert.ok(m !== null, `${base.id} no está en 0028`);
    assert.equal(m[1], base.name, `${base.id}: nombre`);
    assert.equal(norm(m[2]), norm(base.summary), `${base.id}: resumen`);
    assert.equal(norm(PAPEL_32.get(base.id) ?? m[3]), norm(base.imageRole), `${base.id}: papel de la foto`);
    // Lo que ve la base: el literal de 0028, o el que reescriben 0029 y 0032.
    const efectivas = CAMBIOS.bases.get(base.id) ?? JSON.parse(m[4]);
    assert.deepEqual(efectivas, JSON.parse(JSON.stringify(base.sections)), `${base.id}: secciones distintas de las del módulo`);
  }
});

test("0028 persiste los 4 tonos con su paleta, familia, radio y dials", () => {
  for (const tono of TONOS) {
    const re = new RegExp(
      `\\('${tono.id}',\\s*'[^']*',\\s*'[^']*',\\s*'(\\{[^']*\\})',\\s*'(\\{[^']*\\})',\\s*'(\\{[^']*\\})',\\s*'(square|rounded|pill)',\\s*'(\\{[^']*\\})'\\)`,
      "u",
    );
    const m = re.exec(SQL);
    assert.ok(m !== null, `${tono.id} no está en 0028`);
    assert.deepEqual(JSON.parse(m[1]), tono.colors, `${tono.id}: colores`);
    assert.deepEqual(JSON.parse(m[2]), tono.typography, `${tono.id}: tipografía`);
    assert.deepEqual(JSON.parse(m[3]), tono.spacing, `${tono.id}: espaciado`);
    assert.equal(m[4], tono.radius, `${tono.id}: radio`);
    assert.deepEqual(JSON.parse(m[5]), tono.dials, `${tono.id}: dials`);
  }
});

test("0028 declara las 24 plantillas con un cruce y las reglas de los 7 sectores", () => {
  // El cruce tiene que existir en el SQL (base × tono) y su comprobación final
  // tiene que exigir 24 filas: si falta una, la migración falla en voz alta.
  assert.match(SQL, /CROSS JOIN design_template_tones/, "las 24 salen de un cruce, no de 24 INSERT a mano");
  assert.match(SQL, /n_templates <> 24/, "la migración comprueba que hay 24");
  assert.match(SQL, /n_bases <> 6/);
  assert.match(SQL, /n_tonos <> 4/);
  assert.match(SQL, /n_sectores <> 7/);

  for (const sector of SECTORES) {
    const re = new RegExp(`\\('${sector}',\\s*ARRAY\\[([^\\]]*)\\],\\s*ARRAY\\[([^\\]]*)\\],\\s*ARRAY\\[([^\\]]*)\\]\\)`, "u");
    const m = re.exec(SQL);
    assert.ok(m !== null, `${sector} no está en 0028`);
    const items = (s) => [...s.matchAll(/'([^']+)'/g)].map((x) => x[1]);
    const reglas = REGLAS_SECTOR[sector];
    assert.deepEqual(items(m[1]), [...reglas.bases], `${sector}: bases (y su orden)`);
    assert.deepEqual(items(m[2]), [...reglas.tonos], `${sector}: tonos`);
    // 0029 añade al final lo que falte; el orden del array de 0028 se conserva.
    const anadida = CAMBIOS.sectores.get(sector);
    const efectivas = anadida === undefined ? items(m[3]) : [...items(m[3]), anadida];
    assert.deepEqual(efectivas, [...reglas.secciones], `${sector}: secciones de negocio`);
  }
});

// ---------------------------------------------------------------------------
// 6. 0029 corrige filas de 0028 sin duplicar nada
// ---------------------------------------------------------------------------

test("0029 solo reescribe carta, ficha y manifiesto y añade gallery a cinco sectores", () => {
  // Una base de más aquí es una página que cambia sin que nadie lo haya pedido.
  const bases = [...SQL_GALERIA.matchAll(/WHERE id = '([a-z]+)'/gu)].map((m) => m[1]);
  assert.deepEqual(bases, ["carta", "ficha", "manifiesto"], "bases reescritas por 0029");

  const sectores = [...SQL_GALERIA.matchAll(/WHERE sector = '([a-z]+)'/gu)].map((m) => m[1]);
  assert.deepEqual(sectores, ["despacho", "salud", "taller", "belleza", "neutro"], "sectores tocados por 0029");

  // No crea filas: si alguien mete un INSERT aquí, la migración deja de ser un
  // arreglo de lo publicado y pasa a inventarse catálogo.
  assert.equal(/^\s*INSERT\s+INTO/im.test(SQL_GALERIA), false, "0029 no inserta filas");
});

test("0029 ejecutada dos veces no cambia el resultado ni duplica la galería", () => {
  // Simulación de las dos pasadas, con las guardas del propio SQL: las
  // expresiones regulares de abajo incluyen la guarda, así que un `UPDATE` sin
  // ella no se aplica aquí y la prueba se cae por número de filas.
  const bases = new Map();
  for (const id of ["carta", "ficha", "manifiesto"]) {
    const re = new RegExp(`\\('${id}',\\s*'[^']*',\\s*'[^']*',\\s*'[^']*',\\s*'(\\[\\{"type"[\\s\\S]*?\\])'`, "u");
    bases.set(id, JSON.parse(re.exec(SQL)[1]));
  }
  const sectores = new Map();
  for (const m of SQL.matchAll(/\('([a-z]+)',\s*ARRAY\[[^\]]*\],\s*ARRAY\[[^\]]*\],\s*ARRAY\[([^\]]*)\]\)/gu)) {
    sectores.set(m[1], [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]));
  }

  const unaPasada = () => {
    let filas = 0;
    for (const m of SQL_GALERIA.matchAll(/UPDATE design_template_bases SET\s+sections = '(\[\{"type"[\s\S]*?\])'\s+WHERE id = '([a-z]+)' AND NOT \(sections @> '\[\{"type":"gallery"\}\]'::jsonb\)/gu)) {
      const secciones = JSON.parse(m[1]);
      if (bases.get(m[2]).some((s) => s.type === "gallery")) continue;
      bases.set(m[2], secciones);
      filas += 1;
    }
    for (const m of SQL_GALERIA.matchAll(/SET business_sections = array_append\(business_sections, '([a-z]+)'\)\s+WHERE sector = '([a-z]+)' AND NOT \('\1' = ANY \(business_sections\)\)/gu)) {
      const [, seccion, sector] = m;
      if (sectores.get(sector).includes(seccion)) continue;
      sectores.set(sector, [...sectores.get(sector), seccion]);
      filas += 1;
    }
    return filas;
  };

  assert.equal(unaPasada(), 8, "la primera pasada toca 3 bases y 5 sectores");
  const trasPrimera = { bases: structuredClone([...bases]), sectores: structuredClone([...sectores]) };
  assert.equal(unaPasada(), 0, "la segunda pasada no actualiza ninguna fila");
  assert.deepEqual([...bases], trasPrimera.bases, "las bases no cambian en la segunda pasada");
  assert.deepEqual([...sectores], trasPrimera.sectores, "los sectores no cambian en la segunda pasada");

  for (const [id, secciones] of bases) {
    assert.equal(secciones.filter((s) => s.type === "gallery").length, 1, `${id}: una sola galería`);
  }
  for (const [sector, secciones] of sectores) {
    assert.equal(secciones.filter((s) => s === "gallery").length, 1, `${sector}: una sola galería`);
  }
});

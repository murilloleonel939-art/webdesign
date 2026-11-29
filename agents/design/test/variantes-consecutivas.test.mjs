import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BASES,
  PLANTILLAS,
  REGLAS_SECTOR,
  SECTORES,
  adaptarPlantilla,
  draftSite,
  esCompatible,
  normalizeBrief,
  planSections,
} from "../dist/index.js";
import { claseDeSeccion } from "@webdesign/renderer";

// CRITERIO 2: NINGUNA PÁGINA REPITE LA MISMA VARIANTE VISUAL EN DOS SECCIONES
// SEGUIDAS.
//
// POR QUÉ EXISTE: la portada de la cafetería salió con dos `features--steps`
// seguidos («Qué puedes tomar» y «Cómo empezar»). El comentario del planificador
// decía que la variante `steps` del proceso existía «para romper la racha con
// qué ofrecemos», y no la rompía: el proceso hereda `steps` de su id y la base
// `carta` ya declara `features` en `steps`, así que la intención no se cumplía.
//
// Se mide sobre la CLASE que pinta el componente (la misma función que usa el
// planificador), no sobre la variante declarada: una sección puede cambiar de
// clase sin que cambie su `variant` (el proceso) y eso es justo lo que hay que
// cazar.

const MIGRACIONES = new URL("../../../packages/db/migrations/", import.meta.url);

/** Las ocho + nocturno, leídas de las migraciones (lo que el catálogo promete). */
function presetsDelCatalogo() {
  const out = [];
  // Los ocho presets de 0009. `nocturno` (0027) inserta con otro orden de
  // columnas y no lo lee este patrón; su composición ya la cubren las 24
  // plantillas, que son el catálogo que se publica.
  for (const fichero of ["0009_design_catalog.sql"]) {
    const sql = readFileSync(new URL(fichero, MIGRACIONES), "utf8");
    const re = /'([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\w+)',\s*'\{[^']+\}',\s*'(\[\{"type"[\s\S]*?\])'/g;
    for (const m of sql.matchAll(re)) {
      const colors = JSON.parse(m[2]);
      out.push({
        id: m[1],
        name: m[1],
        summary: m[1],
        colors: { ground: colors.ground, ink: colors.ink, accent: colors.accent },
        typography: JSON.parse(m[3]),
        spacing: JSON.parse(m[4]),
        radius: m[5],
        sections: JSON.parse(m[6]),
      });
    }
  }
  return out;
}

/** El negocio de la cafetería, que es el que salió mal. */
const CAFETERIA = normalizeBrief({
  businessType: "cafetería",
  name: "Café Aurora",
  city: "Madrid",
  service: "café de especialidad y repostería",
  contact: "600000000",
});

/** Fotos de prueba: hero + tres de galería, como las que trae el buscador. */
const PHOTOS = {
  hero: { assetId: "asset-hero", alt: "Barra de la cafetería" },
  gallery: [
    { assetId: "asset-g1", alt: "Taza de café" },
    { assetId: "asset-g2", alt: "Mesa junto a la ventana" },
    { assetId: "asset-g3", alt: "Vitrina de repostería" },
  ],
};

/** Clases de las secciones de la portada, tal como las pinta el componente. */
function clasesDePortada(doc) {
  const portada = doc.pages.find((p) => p.slug === "/");
  assert.ok(portada !== undefined, "el documento no tiene portada");
  return portada.sections.map((s) => claseDeSeccion(s).split(/\s+/).filter((c) => c !== "hero--photo").join(" "));
}

/** Pares de clases seguidas que se repiten. */
function repeticiones(clases) {
  const out = [];
  for (let i = 1; i < clases.length; i += 1) if (clases[i] === clases[i - 1]) out.push(`${i}: ${clases[i]}`);
  return out;
}

// ---------------------------------------------------------------------------
// 1. El caso medido: la portada de la cafetería
// ---------------------------------------------------------------------------

test("cafetería (carta × lujo): las dos listas no salen con la misma variante", () => {
  const plantilla = PLANTILLAS.find((p) => p.id === "carta-lujo");
  assert.ok(plantilla !== undefined, "falta la plantilla carta-lujo");
  const sector = "hosteleria";
  assert.ok(esCompatible(plantilla, sector));
  const adaptada = adaptarPlantilla({ plantilla, sector, brief: CAFETERIA, hasGallery: true, hasHeroPhoto: true });
  const doc = draftSite(CAFETERIA, adaptada.preset, undefined, PHOTOS);
  const clases = clasesDePortada(doc);

  assert.deepEqual(repeticiones(clases), [], `la portada repite clase seguida:\n${clases.join("\n")}`);
  // Y las dos secciones de lista siguen existiendo: no se arregla quitando.
  const listas = clases.filter((c) => c.startsWith("features"));
  assert.equal(listas.length, 2, `se esperaban dos secciones de lista, hay ${listas.length}: ${listas.join(", ")}`);
  assert.notEqual(listas[0], listas[1], `las dos listas se pintan igual (${listas[0]})`);
  // El plan lo dice igual que el documento: no hay dos verdades.
  const plan = planSections(CAFETERIA, adaptada.preset, undefined, PHOTOS);
  const clasesPlan = plan.pages[0].sections
    .filter((s) => s.action !== "omit")
    .map((s) => claseDeSeccion({ type: s.as, variant: s.variant }).split(" ").join(" "));
  assert.deepEqual(clasesPlan, clases, "el plan y la portada no coinciden");
});

// ---------------------------------------------------------------------------
// 2. Las 24 plantillas y los nueve presets del catálogo
// ---------------------------------------------------------------------------

const BRIEF_POR_SECTOR = {
  despacho: { businessType: "despacho de abogados", name: "Oficina Norte", city: "Bilbao", service: "derecho de empresa" },
  hosteleria: { businessType: "restaurante", name: "Mesa del Prado", city: "Madrid", service: "menú del día" },
  comercio: { businessType: "tienda de ropa", name: "Almacén Sur", city: "Sevilla", service: "moda de segunda mano" },
  salud: { businessType: "clínica dental", name: "Gabinete Centro", city: "Zaragoza", service: "revisiones" },
  taller: { businessType: "taller mecánico", name: "Nave Oeste", city: "Vigo", service: "mantenimiento" },
  belleza: { businessType: "peluquería", name: "Sala Norte", city: "Granada", service: "corte y color" },
  neutro: { businessType: "estudio de datos", name: "Estudio Base", city: "Madrid", service: "analítica" },
};

function briefDe(sector) {
  const n = BRIEF_POR_SECTOR[sector];
  return normalizeBrief({
    ...n,
    contact: "600000000",
    metrics: [{ value: "12 años", label: "En el mismo barrio" }],
    testimonials: [{ quote: "Respondieron el mismo día.", name: "Rosa" }],
  });
}

function sectorDe(plantilla) {
  for (const sector of SECTORES) if (esCompatible(plantilla, sector)) return sector;
  return undefined;
}

test("ninguna de las 24 plantillas repite la clase de una sección en la siguiente", () => {
  const fallos = [];
  for (const plantilla of PLANTILLAS) {
    const sector = sectorDe(plantilla);
    assert.ok(sector !== undefined, `${plantilla.id} no es compatible con ningún sector`);
    const brief = briefDe(sector);
    const adaptada = adaptarPlantilla({ plantilla, sector, brief, hasGallery: true, hasHeroPhoto: true });
    const doc = draftSite(brief, adaptada.preset, undefined, PHOTOS);
    const clases = clasesDePortada(doc);
    const reps = repeticiones(clases);
    if (reps.length > 0) fallos.push(`${plantilla.id}: ${reps.join(" | ")} — ${clases.join(" › ")}`);
  }
  assert.deepEqual(fallos, [], `plantillas con la misma clase dos veces seguidas:\n${fallos.join("\n")}`);
});

test("ninguno de los presets del catálogo repite la clase de una sección en la siguiente", () => {
  const presets = presetsDelCatalogo();
  assert.equal(presets.length, 8, `se leyeron ${presets.length} presets, se esperaban 8`);
  const fallos = [];
  for (const preset of presets) {
    for (const sector of ["hosteleria", "despacho", "neutro"]) {
      const brief = briefDe(sector);
      const doc = draftSite(brief, preset, undefined, PHOTOS);
      const clases = clasesDePortada(doc);
      const reps = repeticiones(clases);
      if (reps.length > 0) fallos.push(`${preset.id} (${sector}): ${reps.join(" | ")} — ${clases.join(" › ")}`);
    }
  }
  assert.deepEqual(fallos, [], `presets con la misma clase dos veces seguidas:\n${fallos.join("\n")}`);
});

test("las páginas interiores del sitio tampoco repiten clase seguida", () => {
  const presets = presetsDelCatalogo();
  const fallos = [];
  for (const preset of presets) {
    const brief = normalizeBrief({ businessType: "clínica dental", name: "Sonrisa Clara", city: "Medellín", contact: "600000000" });
    const doc = draftSite(brief, preset, undefined, PHOTOS);
    for (const page of doc.pages) {
      const clases = page.sections.map((s) => claseDeSeccion(s).split(/\s+/).filter((c) => c !== "hero--photo").join(" "));
      for (const rep of repeticiones(clases)) fallos.push(`${preset.id} ${page.slug}: ${rep} — ${clases.join(" › ")}`);
    }
  }
  assert.deepEqual(fallos, [], `páginas interiores con la misma clase seguida:\n${fallos.join("\n")}`);
});

// ---------------------------------------------------------------------------
// 3. El arreglo no se hace quitando secciones ni variantes inventadas
// ---------------------------------------------------------------------------

test("la racha se rompe con una variante que existe y respeta la base", () => {
  const plantilla = PLANTILLAS.find((p) => p.id === "carta-lujo");
  const sector = "hosteleria";
  const adaptada = adaptarPlantilla({ plantilla, sector, brief: CAFETERIA, hasGallery: true, hasHeroPhoto: true });
  const plan = planSections(CAFETERIA, adaptada.preset, undefined, PHOTOS);
  const listas = plan.pages[0].sections.filter((s) => s.as === "features" || s.as === "process");
  assert.equal(listas.length, 2);
  // La primera es la de servicios y conserva la variante que la base declara
  // (`steps`, protegida por la política de adaptación); la que se mueve es el
  // proceso, que no está en la lista protegida.
  assert.equal(listas[0].variant, "steps", "la variante de la base no se toca");
  assert.equal(listas[1].variant, "cards", `el proceso tenía que moverse, quedó en ${String(listas[1].variant)}`);
  assert.ok(REGLAS_SECTOR[sector].secciones.includes("pricing"));
  assert.ok(BASES.some((b) => b.id === "carta"));
});

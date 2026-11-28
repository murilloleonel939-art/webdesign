import { test } from "node:test";
import assert from "node:assert/strict";
import { draftSite, normalizeBrief } from "../dist/index.js";
import { SECTORS } from "../dist/sector.js";
import { sampleSectionsFor } from "../dist/sample-sections.js";

// Criterio del 28-nov: `pricing`, `team` y `hours` se emiten siempre. Sin datos
// del dueño llevan filas de EJEMPLO (tabla fija por sector) y el documento las
// marca `sample: true`; con datos suyos, los suyos y `sample: false`. Esta
// prueba fija las dos mitades y lo que el ejemplo no puede decir nunca.

const PRESET = {
  id: "editorial", name: "Editorial", summary: "Clásico",
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "Source Serif 4", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 }, radius: "rounded",
  sections: [{ type: "hero" }],
};

const SIN_DATOS = { businessType: "clínica dental", name: "Clínica Sonrisa", city: "Sevilla", service: "implantes", contact: "600 111 222" };

const CON_DATOS = {
  ...SIN_DATOS,
  plans: [{ name: "Revisión", price: "40 €", features: [], description: "Exploración completa.", duration: "30 min" }],
  team: [{ name: "Marta Ruiz", role: "Dirección", bio: "Lleva la agenda del centro." }],
  hours: [{ label: "Cuándo", value: "Lunes y miércoles, de 16:00 a 20:00" }],
};

const home = (doc) => doc.pages.find((p) => p.slug === "/");
const secciones = (doc, type) => home(doc).sections.filter((s) => s.type === type);

test("sin datos del dueño, las tres secciones se emiten y van marcadas como ejemplo", () => {
  const doc = draftSite(normalizeBrief(SIN_DATOS), PRESET);
  for (const type of ["pricing", "team", "hours"]) {
    const [section] = secciones(doc, type);
    assert.ok(section, `falta ${type}: ${home(doc).sections.map((s) => s.type).join(",")}`);
    assert.equal(section.sample, true, `${type} debe ir marcada sample: true`);
  }
  // Y llevan filas de verdad, no un hueco: es lo que hace que la página se vea
  // terminada, que es el motivo del criterio.
  assert.ok(secciones(doc, "pricing")[0].props.items.length >= 3, "la carta lleva filas");
  assert.ok(secciones(doc, "team")[0].props.people.length >= 3, "el equipo lleva fichas");
  assert.ok(secciones(doc, "hours")[0].props.items.length >= 3, "el horario lleva pares");
});

test("con datos del dueño manda su texto y la sección deja de ser de ejemplo", () => {
  const doc = draftSite(normalizeBrief(CON_DATOS), PRESET);

  const pricing = secciones(doc, "pricing")[0];
  assert.equal(pricing.sample, false);
  assert.deepEqual(pricing.props.items, CON_DATOS.plans.map((p) => ({ name: p.name, price: p.price, description: p.description, duration: p.duration })));

  const team = secciones(doc, "team")[0];
  assert.equal(team.sample, false);
  assert.deepEqual(team.props.people, CON_DATOS.team);

  const hours = secciones(doc, "hours")[0];
  assert.equal(hours.sample, false);
  assert.deepEqual(hours.props.items, CON_DATOS.hours);
});

test("no se mezcla: si el dueño da precios pero no equipo, el equipo sigue siendo ejemplo", () => {
  const doc = draftSite(normalizeBrief({ ...SIN_DATOS, plans: CON_DATOS.plans }), PRESET);
  assert.equal(secciones(doc, "pricing")[0].sample, false, "los precios son suyos");
  assert.equal(secciones(doc, "team")[0].sample, true, "el equipo no, y va marcado");
  assert.equal(secciones(doc, "hours")[0].sample, true, "el horario tampoco");
});

test("los ejemplos no llevan marcas, titulaciones, teléfonos ni reclamos", () => {
  const PROHIBIDO = [
    // titulaciones y credenciales
    /doctor|dra\.|licenciad|graduad|colegiad|m[áa]ster|certificad|premiad|garantiz|homologad/i,
    // reclamos y cifras de clientes
    /años de experiencia|clientes satisfechos|n[ºo°]\s*1|l[íi]der/i,
    // terceros y contactos reales
    /https?:|@|\bwww\./i,
    /\b\d{3}\s?\d{3}\s?\d{3}\b/,
    // marcas conocidas (lista corta y explícita: el ejemplo no vende nada)
    /zara|nike|adidas|coca[- ]?cola|mcdonald|apple|amazon|ikea|mercadona|repsol|santander/i,
  ];
  for (const sector of SECTORS) {
    const sample = sampleSectionsFor(sector);
    const textos = [
      sample.pricing.heading,
      ...sample.pricing.items.flatMap((i) => [i.name, i.description, i.price, i.duration]),
      sample.team.heading,
      ...sample.team.people.flatMap((p) => [p.name, p.role, p.bio]),
      sample.hours.heading,
      ...sample.hours.items.flatMap((h) => [h.label, h.value]),
    ];
    for (const texto of textos) {
      assert.ok(typeof texto === "string" && texto.trim() !== "", `${sector}: texto vacio`);
      for (const regla of PROHIBIDO) {
        assert.doesNotMatch(texto, regla, `${sector}: "${texto}" incumple ${regla}`);
      }
    }
    // Los precios son importes plausibles o «Gratis», nunca una promesa.
    for (const item of sample.pricing.items) {
      assert.match(item.price, /^(\d+([.,]\d+)?\s?€|Gratis)$/, `${sector}: precio raro "${item.price}"`);
    }
  }
});

test("los ejemplos son deterministas y no dependen del modelo", () => {
  const a = sampleSectionsFor("hosteleria");
  const b = sampleSectionsFor("hosteleria");
  assert.deepEqual(a, b);
  // Dos borradores del mismo brief salen idénticos: nada de azar.
  const uno = JSON.stringify(draftSite(normalizeBrief(SIN_DATOS), PRESET));
  const dos = JSON.stringify(draftSite(normalizeBrief(SIN_DATOS), PRESET));
  assert.equal(uno, dos);
  // Y dos sectores distintos no comparten la carta.
  assert.notDeepEqual(sampleSectionsFor("hosteleria").pricing, sampleSectionsFor("taller").pricing);
});

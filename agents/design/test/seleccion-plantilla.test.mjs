import { test } from "node:test";
import assert from "node:assert/strict";

import {
  REGLAS_SECTOR,
  SECTORES,
  elegirPlantilla,
  esCompatible,
  plantillaPorKeywords,
  plantillaPorSitio,
  plantillasCompatibles,
  trazaDePlantilla,
} from "../dist/index.js";

// LA ELECCIÓN DE PLANTILLA: tres escalones y ninguna sorpresa.
//
//   1. El modelo, pero solo dentro de las compatibles con el sector.
//   2. El vocabulario del negocio (palabras completas, no subcadenas).
//   3. Reparto estable por `siteId`.
//
// Lo que se comprueba aquí es que el orden se respeta, que el modelo no puede
// sacar una plantilla del catálogo ni un tono que el sector no admite, que el
// reparto es estable para el mismo sitio y reparte entre sitios distintos, y que
// el log no lleva ni un dato del dueño.

// ---------------------------------------------------------------------------
// 1. El modelo manda, dentro de lo compatible
// ---------------------------------------------------------------------------

test("si el modelo elige una plantilla compatible, se usa esa", () => {
  const eleccion = elegirPlantilla({ sector: "belleza", siteId: "site-1", propuestaDelModelo: "peluqueria-no-existe" });
  assert.ok(eleccion.plantilla !== undefined, "nunca se queda sin plantilla");

  const compatible = plantillasCompatibles("belleza")[1];
  const conModelo = elegirPlantilla({ sector: "belleza", siteId: "site-1", propuestaDelModelo: compatible.id });
  assert.equal(conModelo.plantilla.id, compatible.id);
  assert.equal(conModelo.motivo, "modelo");
  assert.deepEqual(conModelo.warnings, []);
});

test("si el modelo propone algo fuera del catálogo o incompatible, se ignora y se avisa", () => {
  // Fuera del catálogo: el modelo se lo inventó.
  const inventada = elegirPlantilla({ sector: "salud", siteId: "site-2", propuestaDelModelo: "clinica-futurista" });
  assert.notEqual(inventada.motivo, "modelo");
  assert.equal(inventada.warnings.length, 1);
  assert.match(inventada.warnings[0], /fuera del catalogo/);

  // Del catálogo, pero incompatible con el sector: una clínica con tono lúdico.
  const incompatible = elegirPlantilla({ sector: "salud", siteId: "site-2", propuestaDelModelo: "galeria-ludico" });
  assert.notEqual(incompatible.motivo, "modelo");
  assert.equal(incompatible.warnings.length, 1);
  assert.match(incompatible.warnings[0], /incompatible con el sector salud/);
  assert.ok(esCompatible(incompatible.plantilla, "salud"), "la que se acaba usando sí es compatible");
});

// ---------------------------------------------------------------------------
// 2. Vocabulario
// ---------------------------------------------------------------------------

test("las palabras clave eligen la plantilla por palabra completa, no por subcadena", () => {
  const candidatas = plantillasCompatibles("hosteleria");
  // `carta` y `precios` son palabras de la base `carta`.
  const porCarta = plantillaPorKeywords("carta de precios del menú", candidatas);
  assert.equal(porCarta.baseId, "carta");

  // «cartabón» no casa con «carta»: se compara la palabra entera.
  assert.equal(plantillaPorKeywords("cartabon", candidatas), undefined);
  // Y una palabra que no está en ningún diccionario del catálogo, tampoco.
  assert.equal(plantillaPorKeywords("zapateria", candidatas), undefined);
});

test("sin modelo y con vocabulario, el motivo es `palabras_clave`", () => {
  const eleccion = elegirPlantilla({ sector: "hosteleria", siteId: "site-3", textoDelNegocio: "carta de precios" });
  assert.equal(eleccion.motivo, "palabras_clave");
  assert.equal(eleccion.plantilla.baseId, "carta");
});

// ---------------------------------------------------------------------------
// 3. Reparto determinista por sitio
// ---------------------------------------------------------------------------

test("el reparto por sitio es estable: el mismo sitio, la misma plantilla", () => {
  for (const siteId of ["site-a", "site-b", "site-c", "0f0e0d0c"]) {
    const primera = elegirPlantilla({ sector: "comercio", siteId });
    const segunda = elegirPlantilla({ sector: "comercio", siteId });
    assert.equal(primera.plantilla.id, segunda.plantilla.id, `${siteId} no es estable`);
    assert.equal(primera.motivo, "reparto_por_sitio");
  }
});

test("sitios distintos no caen todos en la misma plantilla", () => {
  const reparto = new Map();
  for (let i = 0; i < 40; i += 1) {
    const { plantilla } = elegirPlantilla({ sector: "comercio", siteId: `sitio-${i}` });
    reparto.set(plantilla.id, (reparto.get(plantilla.id) ?? 0) + 1);
  }
  // Comercio tiene 3 bases × 3 tonos = 9 compatibles: con 40 sitios, al menos
  // cinco plantillas distintas y ninguna por encima de la mitad.
  assert.ok(reparto.size >= 5, `solo ${reparto.size} plantillas distintas en 40 sitios`);
  const maximo = Math.max(...reparto.values());
  assert.ok(maximo <= 20, `una plantilla se lleva ${maximo} de 40 sitios`);
});

test("todo lo que reparte es compatible con su sector", () => {
  for (const sector of SECTORES) {
    const validas = new Set(plantillasCompatibles(sector).map((p) => p.id));
    assert.ok(validas.size >= 1, `${sector} sin compatibles`);
    for (let i = 0; i < 12; i += 1) {
      const { plantilla } = elegirPlantilla({ sector, siteId: `s-${i}`, textoDelNegocio: "" });
      assert.ok(validas.has(plantilla.id), `${sector}: ${plantilla.id} no es compatible`);
    }
  }
});

test("sin sitio, la primera compatible (el mejor encaje del sector)", () => {
  for (const sector of SECTORES) {
    const eleccion = elegirPlantilla({ sector });
    assert.equal(eleccion.motivo, "encaje_por_sector");
    assert.equal(eleccion.plantilla.baseId, REGLAS_SECTOR[sector].bases[0]);
    assert.equal(eleccion.plantilla.tonoId, REGLAS_SECTOR[sector].tonos[0]);
  }
});

test("plantillaPorSitio respeta el orden recibido y devuelve undefined sin sitio", () => {
  const lista = plantillasCompatibles("taller");
  assert.equal(plantillaPorSitio(undefined, lista), undefined);
  assert.equal(plantillaPorSitio("", lista), undefined);
  // Orden fijo: los índices que salen son siempre los mismos para el mismo id.
  const elegidas = new Set();
  for (let i = 0; i < 30; i += 1) elegidas.add(plantillaPorSitio(`x-${i}`, lista).id);
  assert.deepEqual([...elegidas].every((id) => lista.some((p) => p.id === id)), true);
});

// ---------------------------------------------------------------------------
// 4. Traza: qué se registra y qué no
// ---------------------------------------------------------------------------

test("la traza de la elección no lleva ni un dato del dueño", () => {
  const eleccion = elegirPlantilla({ sector: "salud", siteId: "site-9", textoDelNegocio: "clínica dental Sonrisa Clara" });
  const traza = trazaDePlantilla(eleccion, "run-9");
  // Los cinco campos de `design_template_choice`, y ninguno más.
  assert.deepEqual(Object.keys(traza).sort(), ["base", "runId", "source", "templateId", "tone"].sort());
  assert.equal(traza.runId, "run-9");
  assert.equal(traza.templateId, eleccion.plantilla.id);
  assert.equal(traza.base, eleccion.plantilla.baseId);
  assert.equal(traza.tone, eleccion.plantilla.tonoId);
  // Ni el nombre del negocio ni el tipo: el log se guarda y se comparte.
  const serializada = JSON.stringify(traza);
  assert.doesNotMatch(serializada, /Sonrisa|dental|clínica/i);
  // Y el motivo es uno de los cuatro previstos.
  assert.ok(["modelo", "palabras_clave", "reparto_por_sitio", "encaje_por_sector"].includes(traza.source));
});

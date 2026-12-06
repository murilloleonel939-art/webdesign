// Pruebas de los oficios que antes caían al cajón genérico: cada uno detecta el suyo,
// y ninguno hereda las fotos de otro negocio. Se prefiere la página en tipos a la foto
// de una tienda de canastos en la portada de un despacho de abogados.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  candidatasPorUso,
  crearPlan,
  detectarSector,
  direccionPara,
  elegirFotos,
  entradaVacia,
  fotoPorUso,
  fotosElegidas,
  oficioDeFrase,
  tieneBanco,
} from "../src/motor/index.ts";
import type { SectorId } from "../src/motor/index.ts";

/** Frase del cliente → oficio que se pinta. La frase es la que manda, sin tildes. */
const CASOS: { frase: string; sector: SectorId; oficio: string }[] = [
  { frase: "estudio de abogados en Barranquilla", sector: "despacho", oficio: "despacho de abogados" },
  { frase: "contador para pymes", sector: "contaduria", oficio: "contaduría" },
  { frase: "inmobiliaria en el norte", sector: "inmobiliaria", oficio: "inmobiliaria" },
  { frase: "colegio bilingüe", sector: "educacion", oficio: "colegio" },
  { frase: "veterinaria en Sincelejo", sector: "veterinaria", oficio: "veterinaria" },
  { frase: "hotel boutique en Cartagena", sector: "hoteleria", oficio: "hotel" },
  { frase: "agencia de software", sector: "tecnologia", oficio: "agencia de software" },
  { frase: "psicólogo para adultos", sector: "salud-mental", oficio: "psicología" },
];

test("cada oficio nuevo detecta el suyo y no cae en negocio-local", () => {
  for (const { frase, sector, oficio } of CASOS) {
    assert.equal(detectarSector(frase), sector, `«${frase}» no llega a ${sector}`);
    assert.equal(oficioDeFrase(frase), oficio, `«${frase}» no se pinta como ${oficio}`);
  }
});

test("ninguno de los oficios nuevos tiene banco: las tres listas salen vacías", () => {
  for (const { sector } of CASOS) {
    assert.equal(tieneBanco(sector), false, `${sector} no debería tener banco todavía`);
    assert.deepEqual(candidatasPorUso(sector), { portada: [], local: [], detalle: [] }, sector);
    assert.deepEqual(elegirFotos(sector, direccionPara(sector)), [], sector);
  }
});

test("un oficio sin banco no hereda las fotos del genérico aunque el Director las pida", () => {
  const prestadas = {
    portada: "negocio-local-portada.jpg",
    local: "negocio-local-local.jpg",
    detalle: "negocio-local-detalle.jpg",
  };
  for (const { sector } of CASOS) {
    assert.deepEqual(fotosElegidas(sector, direccionPara(sector), prestadas), [], sector);
  }
});

test("el plan de un despacho se pinta sin fotos y con la portada tipográfica", () => {
  const plan = crearPlan(entradaVacia("estudio de abogados en Barranquilla"));
  assert.equal(plan.sector, "despacho");
  assert.equal(plan.oficio, "despacho de abogados");
  assert.equal(plan.fotos.length, 0, "el despacho no lleva ninguna foto");
  assert.deepEqual(plan.candidatas, { portada: [], local: [], detalle: [] });
  assert.equal(fotoPorUso(plan.fotos, "portada"), null);
  assert.equal(fotoPorUso(plan.fotos, "local"), null);
  assert.equal(fotoPorUso(plan.fotos, "detalle"), null);
  assert.equal(plan.gesto, "tipografica", "sin foto, la portada es tipográfica");
});

test("los oficios nuevos de verdad con puerta no se quedan sin carta ni sin dirección", () => {
  for (const { sector } of CASOS) {
    assert.ok(direccionPara(sector).id.length > 0, `${sector} sin dirección de arte`);
    const plan = crearPlan(entradaVacia(`${sector} de barrio`));
    assert.equal(plan.arquetipo, "local", `${sector} se está tratando como oferta`);
    assert.ok(plan.copy.titular.length > 0, `${sector} sin titular`);
    assert.ok(plan.defensa.length > 0, `${sector} sin defensa`);
  }
});

test("una cafetería y una panadería siguen recibiendo sus fotos de siempre, idénticas", () => {
  const cafeteria = elegirFotos("cafeteria", direccionPara("cafeteria"));
  assert.deepEqual(
    cafeteria.map((foto) => foto.src),
    ["/fotos/hero-01.jpg", "/fotos/gallery-02.jpg", "/fotos/hero-03.jpg"],
  );
  assert.deepEqual(
    cafeteria.map((foto) => foto.alt),
    [
      "Interior de un café con suelo ajedrezado, barra y taburetes",
      "Café luminoso con mesas, sillas y cuadros en la pared",
      "Sala de restaurante con techo de paneles y mesas de madera",
    ],
  );

  const panaderia = elegirFotos("panaderia", direccionPara("panaderia"));
  assert.deepEqual(
    panaderia.map((foto) => foto.src),
    ["/fotos/panaderia-portada.jpg", "/fotos/panaderia-local.jpg", "/fotos/panaderia-detalle.jpg"],
  );

  for (const sector of ["cafeteria", "panaderia"] as const) {
    const plan = crearPlan(entradaVacia(`una ${sector} en Barranquilla`));
    assert.equal(plan.sector, sector);
    assert.equal(plan.fotos.length, 3, `${sector}: sigue con sus tres fotos`);
    assert.equal(plan.gesto, "foto-completa", `${sector}: sigue abriendo con foto`);
  }
});

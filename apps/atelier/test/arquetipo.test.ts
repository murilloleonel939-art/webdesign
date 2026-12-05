// Pruebas del arquetipo: la frase dice si la página es de un negocio con puerta
// (`local`) o de una oferta que se vende sin local (`oferta`). El arquetipo manda
// en la anatomía, en las fotos y en el gesto; no en el oficio ni en la ciudad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ASIGNACIONES,
  ORDEN_ANATOMIA,
  ORDEN_OFERTA,
  aplicarSalida,
  crearPlan,
  detectarArquetipo,
  entradaVacia,
  imponerAsignacion,
  seccionPresente,
  textoNoPublicable,
} from "../src/motor/index.ts";
import type { EntradaNegocio, Plan, SalidaDirector } from "../src/motor/index.ts";

const LANDING = "quiero una landing page para vender páginas web";

function barberia(): EntradaNegocio {
  return {
    ...entradaVacia("una barbería en Manizales"),
    nombre: "Barbería El Cóndor",
    telefono: "300 214 7788",
    direccion: "Carrera 23 #45-12",
    horario: [{ dia: "Lunes a sábado", horas: "9:00 — 19:00" }],
    apertura: 2015,
    testimonio: { texto: "Corte impecable.", autor: "Andrés" },
  };
}

/** El plan sin el campo nuevo, para compararlo con lo que el motor devolvía antes. */
function sinArquetipo(plan: Plan): Record<string, unknown> {
  const { arquetipo: _omitido, ...resto } = plan;
  return resto as unknown as Record<string, unknown>;
}

test("la intención de vender decide el arquetipo, no el oficio", () => {
  assert.equal(detectarArquetipo(LANDING), "oferta");
  assert.equal(detectarArquetipo("una agencia de marketing digital"), "oferta");
  assert.equal(detectarArquetipo("hago diseño web y app a medida"), "oferta");
  assert.equal(detectarArquetipo("vendo un curso de fotografía online"), "oferta");
  assert.equal(detectarArquetipo("consultoría para saas"), "oferta");
});

test("un negocio con puerta sigue siendo local aunque venda", () => {
  assert.equal(detectarArquetipo("una barbería en Manizales"), "local");
  assert.equal(detectarArquetipo("una cafetería en Barranquilla"), "local");
  assert.equal(detectarArquetipo("una panadería que vende pan de masa madre"), "local");
  assert.equal(detectarArquetipo("un servicio técnico de aires acondicionados"), "local");
  assert.equal(detectarArquetipo("un taller de motos en Cali"), "local");
  assert.equal(detectarArquetipo(""), "local");
});

test("una landing para vender páginas web sale con arquetipo oferta", () => {
  const plan = crearPlan(entradaVacia(LANDING));
  assert.equal(plan.arquetipo, "oferta");
});

test("el arquetipo oferta tiene anatomía propia: nada de barra, local ni horario", () => {
  const plan = crearPlan(entradaVacia(LANDING));
  const ids = plan.secciones.map((seccion) => seccion.id);

  assert.deepEqual(
    ids,
    ["cabecera", "portada", "incluye", "precio", "objeciones", "cierre"],
    `secciones: ${ids.join(", ")}`,
  );
  for (const fuera of ["barra", "local", "horario"] as const) {
    assert.equal(seccionPresente(plan, fuera), false, `«${fuera}» no debería estar`);
  }
  // La anatomía local no se toca: sigue exactamente como estaba.
  assert.deepEqual(ORDEN_ANATOMIA, [
    "cabecera",
    "portada",
    "barra",
    "local",
    "horario",
    "frase",
    "cierre",
  ]);
  assert.notDeepEqual(ORDEN_OFERTA, ORDEN_ANATOMIA);
  assert.equal(plan.carta.familias.length, 0, "una oferta no tiene carta");
});

test("el arquetipo oferta no usa el banco de fotos y la portada es tipográfica", () => {
  const plan = crearPlan(entradaVacia(LANDING));
  assert.deepEqual(plan.fotos, []);
  assert.deepEqual(plan.candidatas, { portada: [], local: [], detalle: [] });
  assert.equal(plan.gesto, "tipografica");
});

test("la prueba solo se pinta si hay algo que probar", () => {
  const sinPrueba = crearPlan(entradaVacia(LANDING));
  assert.equal(seccionPresente(sinPrueba, "prueba"), false);
  assert.ok(
    sinPrueba.omitidas.some((omitida) => omitida.id === "prueba"),
    "la omisión queda escrita y con motivo",
  );

  const conPrueba = crearPlan({
    ...entradaVacia(LANDING),
    testimonio: { texto: "La página vendió sola.", autor: "Marta G." },
  });
  assert.equal(seccionPresente(conPrueba, "prueba"), true);
});

test("el arquetipo local sale exactamente como antes de existir el arquetipo", () => {
  const antes = JSON.parse(
    readFileSync(new URL("./fixtures/plan-local-antes.json", import.meta.url), "utf8"),
  ) as Record<string, Record<string, unknown>>;

  const casos = {
    barberia: crearPlan(barberia()),
    simple: crearPlan(entradaVacia("una barbería en Manizales")),
    cafeteria: crearPlan(entradaVacia("una cafetería en Barranquilla")),
  };
  for (const [nombre, plan] of Object.entries(casos)) {
    assert.equal(plan.arquetipo, "local", `«${nombre}» sigue siendo local`);
    assert.deepEqual(sinArquetipo(plan), antes[nombre], `«${nombre}» cambió`);
  }
});

test("el plan de una oferta se publica: todos sus textos tienen tope y lo cumplen", () => {
  const plan = crearPlan(entradaVacia(LANDING));
  const crudo = JSON.parse(JSON.stringify(plan)) as Record<string, unknown>;
  assert.equal(textoNoPublicable(crudo), null);
});

/** Una salida del Director válida en la forma, para probar qué hace el motor con ella. */
function salidaDelModelo(): SalidaDirector {
  return {
    direccion: "sala",
    paleta: { papel: "#FFFFFF", tinta: "#111111", acento: "#8B4513" },
    titular: "Una página que vende sin decir mentiras",
    entradilla:
      "Qué es, qué incluye y cuánto cuesta, escrito antes de que lo preguntes tú.",
    parrafos: ["Qué entra en el precio y qué no, cerrado antes de empezar."],
    // El modelo pide portada con foto: es justo lo que el motor no le concede aquí.
    gesto: "foto-completa",
    fotos: { portada: "portada.jpg", local: "local.jpg", detalle: "detalle.jpg" },
    columnas: 2,
    secciones: ["portada", "incluye", "precio", "cierre"],
    defensa: "Lo que entra en el precio y lo que pasa después, escrito antes de cobrar.",
  };
}

test("en la oferta el gesto y las fotos los decide el motor, no el modelo", () => {
  const base = crearPlan(entradaVacia(LANDING));
  const plan = aplicarSalida(base, salidaDelModelo());

  assert.equal(plan.arquetipo, "oferta");
  assert.equal(plan.gesto, "tipografica");
  assert.deepEqual(plan.fotos, []);
  // Lo que sí escribe el modelo llega a la página.
  assert.deepEqual(plan.copy.localParrafos, salidaDelModelo().parrafos);

  // Y en el arquetipo local el modelo sigue decidiendo, como siempre.
  const local = crearPlan(barberia());
  const conModelo = aplicarSalida(local, salidaDelModelo());
  assert.equal(conModelo.gesto, "foto-completa");
  assert.equal(plan.arquetipo, "oferta");
});

test("las tres propuestas de una oferta no cambian la promesa ni piden fotos", () => {
  const base = crearPlan(entradaVacia(LANDING));
  for (const asignacion of ASIGNACIONES) {
    const plan = imponerAsignacion(base, asignacion);
    assert.equal(plan.gesto, "tipografica", asignacion.etiqueta);
    assert.deepEqual(plan.fotos, [], asignacion.etiqueta);
    assert.equal(plan.copy.titular, base.copy.titular, asignacion.etiqueta);
  }
});

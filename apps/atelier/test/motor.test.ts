// Pruebas del motor: sector, dirección, datos, carta y plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import {
  DIRECCIONES,
  crearPlan,
  crearSlug,
  detectarSector,
  direccionPara,
  ciudadDe,
  elegirFotos,
  enlaceMapa,
  enlaceWhatsApp,
  entradaVacia,
  formatearPrecio,
  mostrarTelefono,
  normalizarTelefono,
  oficioDe,
  oficioDeFrase,
  seccionPresente,
} from "../src/motor/index.ts";
import type { EntradaNegocio } from "../src/motor/index.ts";

const FRASE = "una cafetería en Barranquilla";

function entradaCompleta(): EntradaNegocio {
  return {
    ...entradaVacia(FRASE),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [
      { dia: "Lunes a jueves", horas: "6:30 — 20:00" },
      { dia: "Sábado", horas: "7:00 — 22:00" },
    ],
    mesas: 12,
    apertura: 2018,
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  };
}

test("la frase decide el sector, sin tildes y sin mayúsculas", () => {
  assert.equal(detectarSector(FRASE), "cafeteria");
  assert.equal(detectarSector("CAFETERÍA en el centro"), "cafeteria");
  assert.equal(detectarSector("un taller de motos en Cali"), "taller");
  assert.equal(detectarSector("clínica dental"), "clinica");
  assert.equal(detectarSector("panadería de barrio"), "panaderia");
  assert.equal(detectarSector("restaurante de comida de mar"), "restaurante");
  assert.equal(detectarSector("peluquería y uñas"), "belleza");
  assert.equal(detectarSector("una cosa rara sin palabras"), "negocio-local");
});

test("la ciudad se toma de la frase y nunca se inventa", () => {
  assert.equal(ciudadDe(FRASE), "Barranquilla");
  assert.equal(ciudadDe("cafetería en bogota"), "Bogotá");
  assert.equal(ciudadDe("cafetería en san andrés"), "San Andrés");
  assert.equal(ciudadDe("cafetería sin ciudad"), "Colombia");
});

test("el oficio sale del sector", () => {
  assert.equal(oficioDe("cafeteria"), "cafetería");
  assert.equal(oficioDe("panaderia"), "panadería");
  assert.equal(oficioDe("negocio-local"), "negocio");
});

test("la dirección de arte respeta la tabla del documento", () => {
  const tostado = direccionPara("cafeteria");
  assert.equal(tostado.id, "tostado");
  assert.equal(tostado.papel, "#F6F1E8");
  assert.equal(tostado.tinta, "#16120F");
  assert.equal(tostado.acento, "#A24D22");
  assert.equal(tostado.display.nombre, "Fraunces");
  assert.equal(tostado.texto.nombre, "Work Sans");
  assert.equal(tostado.datos.nombre, "IBM Plex Mono");

  assert.equal(direccionPara("taller").id, "acero");
  assert.equal(DIRECCIONES.acero.papel, "#0E0F11");
  assert.equal(DIRECCIONES.acero.acento, "#C7F04A");

  assert.equal(direccionPara("clinica").id, "sala");
  assert.equal(DIRECCIONES.sala.acento, "#6E7F6A");
});

test("el teléfono se normaliza a enlace y a texto legible", () => {
  assert.equal(normalizarTelefono("300 214 7788"), "+573002147788");
  assert.equal(normalizarTelefono("(300) 214-7788"), "+573002147788");
  assert.equal(normalizarTelefono("+57 300 214 7788"), "+573002147788");
  assert.equal(normalizarTelefono(""), "");
  assert.equal(normalizarTelefono(null), "");
  assert.equal(mostrarTelefono("+573002147788"), "300 214 7788");
  assert.equal(enlaceWhatsApp("+573002147788"), "https://wa.me/573002147788");
  assert.equal(enlaceWhatsApp(""), "");
});

test("el enlace del mapa codifica la dirección", () => {
  const mapa = enlaceMapa("Carrera 52 #76-24", "Barranquilla");
  assert.ok(mapa.startsWith("https://www.google.com/maps/search/?api=1&query="));
  assert.ok(mapa.includes("Carrera%2052%20%2376-24"));
  assert.equal(enlaceMapa("", "Barranquilla"), "");
});

test("el slug sale del nombre y la ciudad", () => {
  assert.equal(crearSlug("Café Matamba", "Barranquilla"), "cafe-matamba-barranquilla");
  assert.equal(crearSlug("  ", ""), "sitio");
});

test("los precios se escriben al modo colombiano", () => {
  assert.equal(formatearPrecio(6000), "6.000");
  assert.equal(formatearPrecio(38000), "38.000");
  assert.equal(formatearPrecio(0), "0");
});

test("la cafetería con datos completos tiene la anatomía de siete secciones", () => {
  const plan = crearPlan(entradaCompleta());
  assert.deepEqual(
    plan.secciones.map((seccion) => seccion.id),
    ["cabecera", "portada", "barra", "local", "horario", "frase", "cierre"],
  );
  assert.deepEqual(plan.omitidas, []);
  assert.equal(plan.sector, "cafeteria");
  assert.equal(plan.direccion.id, "tostado");
  assert.equal(plan.carta.familias.length, 4);
  assert.equal(plan.fotos.length, 3);
  assert.equal(plan.id, "cafe-matamba-barranquilla");
  assert.ok(plan.copy.navegacion.some((enlace) => enlace.ancla === "#carta"));
  assert.ok(plan.copy.titular.length > 0 && plan.copy.titular.length <= 60);
});

test("sin datos no se pintan secciones: se omiten con su motivo", () => {
  const plan = crearPlan(entradaVacia(FRASE));
  const omitidas = plan.omitidas.map((seccion) => seccion.id);
  assert.ok(omitidas.includes("horario"));
  assert.ok(omitidas.includes("frase"));
  assert.equal(seccionPresente(plan, "horario"), false);
  assert.equal(seccionPresente(plan, "portada"), true);
  assert.equal(plan.datos.horario.length, 0);
  assert.equal(plan.datos.direccion, "");
  // La navegación no enlaza a la sección que no existe.
  assert.equal(plan.copy.navegacion.some((enlace) => enlace.ancla === "#horario"), false);
  // El nombre sale del oficio y la ciudad, que sí están en la frase.
  assert.equal(plan.datos.nombre, "Cafetería en Barranquilla");
});

test("un oficio sin carta no tiene barra", () => {
  const plan = crearPlan({ ...entradaVacia("un taller de motos en Cali") });
  assert.equal(plan.sector, "taller");
  assert.equal(seccionPresente(plan, "barra"), false);
  assert.ok(plan.omitidas.some((seccion) => seccion.id === "barra"));
});

test("el plan es determinista", () => {
  const a = JSON.stringify(crearPlan(entradaCompleta()));
  const b = JSON.stringify(crearPlan(entradaCompleta()));
  assert.equal(a, b);
});

test("las fotos son tres, reales, y están en el disco", () => {
  const fotos = elegirFotos("cafeteria", direccionPara("cafeteria"));
  assert.equal(fotos.length, 3);
  assert.deepEqual(
    fotos.map((foto) => foto.uso),
    ["portada", "local", "detalle"],
  );
  for (const foto of fotos) {
    assert.ok(foto.alt.length > 10);
    assert.match(foto.src, /^\/fotos\/[a-z0-9-]+\.jpg$/);
    assert.ok(
      existsSync(new URL(`../public${foto.src}`, import.meta.url)),
      `la foto ${foto.src} no está en public/fotos`,
    );
    assert.ok(foto.clave.startsWith("tostado-"));
  }
});

test("un oficio sin fotos verificadas no inventa huecos", () => {
  assert.deepEqual(elegirFotos("bienestar", direccionPara("bienestar")), []);
  assert.equal(crearPlan({ ...entradaVacia("un estudio de yoga en Cali") }).fotos.length, 0);
});

test("una barbería o una peluquería se nombran por su oficio, no como estudio de belleza", () => {
  // El sector sigue siendo el de belleza: el banco de fotos y la defensa son los mismos.
  assert.equal(detectarSector("una barbería de barrio en Manizales"), "belleza");
  assert.equal(oficioDeFrase("una barbería de barrio en Manizales"), "barbería");
  assert.equal(oficioDeFrase("Peluquería Doña Rosa en Cali"), "peluquería");

  // Lo que ya funcionaba no se mueve.
  assert.equal(oficioDeFrase("un estudio de belleza con uñas y maquillaje"), "estudio de belleza");
  assert.equal(oficioDeFrase(FRASE), "cafetería");
  assert.equal(oficioDe("belleza"), "estudio de belleza");

  const plan = crearPlan(entradaVacia("una barbería de barrio en Manizales"));
  assert.equal(plan.sector, "belleza");
  assert.equal(plan.oficio, "barbería");
  assert.equal(plan.datos.ciudad, "Manizales");
});

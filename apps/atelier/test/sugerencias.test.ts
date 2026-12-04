// Pruebas de las sugerencias: una regla, un cambio aplicable.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  acortarTitular,
  crearPlan,
  entradaVacia,
  sugerencias,
  totalPlatos,
} from "../src/motor/index.ts";
import type { Carta, EntradaNegocio, Plan } from "../src/motor/index.ts";

const FRASE = "una cafetería en Barranquilla";

function entradaCompleta(): EntradaNegocio {
  return {
    ...entradaVacia(FRASE),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [{ dia: "Lunes a jueves", horas: "6:30 — 20:00" }],
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  };
}

function planVacio(): Plan {
  return crearPlan(entradaVacia(FRASE));
}

test("al plan vacío le faltan horario, dirección y teléfono, y van primero", () => {
  const lista = sugerencias(planVacio());
  const reglas = lista.map((sugerencia) => sugerencia.regla);
  assert.ok(reglas.includes("falta-horario"));
  assert.ok(reglas.includes("falta-direccion"));
  assert.ok(reglas.includes("falta-telefono"));
  assert.equal(lista[0]?.impacto, "alta");
  const horario = lista.find((sugerencia) => sugerencia.regla === "falta-horario");
  assert.deepEqual(horario?.accion, {
    tipo: "pedir-dato",
    campo: "horario",
    pregunta: "¿Qué días y a qué horas abres?",
  });
});

test("un plan completo no arrastra sugerencias de datos que faltan", () => {
  const reglas = sugerencias(crearPlan(entradaCompleta())).map((sugerencia) => sugerencia.regla);
  assert.equal(reglas.includes("falta-horario"), false);
  assert.equal(reglas.includes("falta-direccion"), false);
  assert.equal(reglas.includes("falta-telefono"), false);
});

test("los precios sin precio se numeran", () => {
  const base = crearPlan(entradaCompleta());
  const carta: Carta = {
    familias: [
      {
        nombre: "Espresso",
        platos: [
          { nombre: "Espresso solo", descripcion: "", precio: null },
          { nombre: "Cortado", descripcion: "", precio: 7000 },
        ],
      },
      {
        nombre: "Del horno",
        platos: [
          { nombre: "Croissant", descripcion: "", precio: null },
          { nombre: "Pan de bono", descripcion: "", precio: 3500 },
          { nombre: "Torta", descripcion: "", precio: 8000 },
        ],
      },
    ],
  };
  const lista = sugerencias({ ...base, carta });
  const sugerencia = lista.find((candidata) => candidata.regla === "precios-sin-precio");
  assert.ok(sugerencia !== undefined);
  assert.deepEqual(sugerencia.accion, {
    tipo: "numerar-precios",
    platos: ["Espresso solo", "Croissant"],
  });
});

test("un titular de más de 60 caracteres propone uno corto", () => {
  const base = crearPlan(entradaCompleta());
  const largo = "Café de origen tostado a mano en Barranquilla, todos los martes por la mañana";
  const lista = sugerencias({ ...base, copy: { ...base.copy, titular: largo } });
  const sugerencia = lista.find((candidata) => candidata.regla === "titular-largo");
  assert.ok(sugerencia !== undefined);
  assert.equal(sugerencia.accion.tipo, "acortar-titular");
  if (sugerencia.accion.tipo === "acortar-titular") {
    assert.ok(sugerencia.accion.propuesta.length <= 56);
    assert.ok(sugerencia.accion.propuesta.length > 20);
    assert.equal(sugerencia.accion.propuesta, sugerencia.accion.propuesta.trim());
  }
});

test("acortarTitular no corta palabras ni deja signos colgando", () => {
  assert.equal(acortarTitular("Café corto"), "Café corto");
  assert.equal(
    acortarTitular("Tostamos los martes y molemos cuando pides, sin excepción, en El Prado"),
    "Tostamos los martes y molemos cuando pides, sin",
  );
});

test("con una sola foto se proponen tres del mismo oficio", () => {
  const base = crearPlan(entradaCompleta());
  const primera = base.fotos[0];
  assert.ok(primera !== undefined);
  const lista = sugerencias({ ...base, fotos: [primera] });
  const sugerencia = lista.find((candidata) => candidata.regla === "una-sola-foto");
  assert.ok(sugerencia !== undefined);
  if (sugerencia.accion.tipo === "anadir-fotos") {
    assert.equal(sugerencia.accion.claves.length, 3);
    assert.deepEqual(sugerencia.accion.claves, ["tostado-portada", "tostado-local", "tostado-detalle"]);
  }
});

test("una sección sin trabajo se retira", () => {
  const base = crearPlan(entradaCompleta());
  const lista = sugerencias({ ...base, copy: { ...base.copy, localParrafos: [] } });
  const sugerencia = lista.find((candidata) => candidata.regla === "seccion-sin-trabajo");
  assert.ok(sugerencia !== undefined);
  assert.deepEqual(sugerencia.accion, { tipo: "retirar-seccion", seccion: "local" });
});

test("la retícula divide el número de platos y no deja huérfanos", () => {
  const base = crearPlan(entradaCompleta());
  const deCuatro: Carta = {
    familias: [
      {
        nombre: "Del horno",
        platos: [
          { nombre: "Uno", descripcion: "", precio: 1000 },
          { nombre: "Dos", descripcion: "", precio: 2000 },
          { nombre: "Tres", descripcion: "", precio: 3000 },
          { nombre: "Cuatro", descripcion: "", precio: 4000 },
        ],
      },
    ],
  };
  assert.equal(totalPlatos(deCuatro), 4);
  // Con dos columnas ya puestas no se propone nada: repetirla sería un consejo vacío.
  const conCuatro = sugerencias({ ...base, carta: deCuatro });
  assert.equal(
    conCuatro.some((candidata) => candidata.regla === "reticula-huerfana"),
    false,
    "propone la retícula que ya está puesta",
  );
  const conTres = sugerencias({ ...base, carta: deCuatro, reticulaCarta: 3 });
  assert.deepEqual(
    conTres.find((candidata) => candidata.regla === "reticula-huerfana")?.accion,
    { tipo: "reticula", columnas: 2 },
  );

  const deSeis: Carta = {
    familias: [
      {
        nombre: "Del horno",
        platos: Array.from({ length: 6 }, (_, indice) => ({
          nombre: `Plato ${indice}`,
          descripcion: "",
          precio: 1000 * (indice + 1),
        })),
      },
    ],
  };
  const conSeis = sugerencias({ ...base, carta: deSeis });
  assert.equal(
    conSeis.some((candidata) => candidata.regla === "reticula-huerfana"),
    false,
  );
});

test("las sugerencias se ordenan por impacto", () => {
  const lista = sugerencias(planVacio());
  const pesos = lista.map((sugerencia) => ({ alta: 0, media: 1, baja: 2 })[sugerencia.impacto]);
  assert.deepEqual(pesos, [...pesos].sort((a, b) => a - b));
});

// La demo es la página que se ve al abrir el estudio: es sobre la que se juzga.
import { EDICIONES_VACIAS, aplicarEdiciones, aplicarSugerencia } from "../src/motor/index.ts";
import { entradaDemo } from "../src/demo.ts";

function reglasDe(plan: Plan): string[] {
  return sugerencias(plan).map((sugerencia) => sugerencia.regla);
}

test("la página de ejemplo trae al menos tres sugerencias distintas y ordenadas por impacto", () => {
  const lista = sugerencias(crearPlan(entradaDemo()));
  assert.ok(lista.length >= 3, `la demo solo ofrece ${lista.length} sugerencia(s)`);

  const ids = lista.map((sugerencia) => sugerencia.id);
  assert.equal(new Set(ids).size, ids.length, `hay sugerencias repetidas: ${ids.join(", ")}`);

  const pesos = lista.map((sugerencia) => ({ alta: 0, media: 1, baja: 2 })[sugerencia.impacto]);
  assert.deepEqual(pesos, [...pesos].sort((a, b) => a - b), "no van ordenadas por impacto");
  assert.ok(lista.every((sugerencia) => sugerencia.texto.trim() !== ""), "hay una sugerencia sin texto");
});

test("ninguna sugerencia se repite después de aplicarla", () => {
  const respuestas: Record<string, string> = {
    horario: "Lunes a sábado, 7:00 — 19:00",
    direccion: "Calle 42 #11-08, Centro",
    telefono: "300 555 1122",
  };
  const planes: { nombre: string; plan: Plan }[] = [
    { nombre: "demo", plan: crearPlan(entradaDemo()) },
    { nombre: "vacío", plan: planVacio() },
  ];

  for (const { nombre, plan } of planes) {
    for (const sugerencia of sugerencias(plan)) {
      const campo = sugerencia.accion.tipo === "pedir-dato" ? sugerencia.accion.campo : "";
      const ediciones = aplicarSugerencia(plan, EDICIONES_VACIAS, sugerencia, respuestas[campo] ?? "");
      const despues = aplicarEdiciones(plan, ediciones);
      assert.equal(
        reglasDe(despues).includes(sugerencia.regla),
        false,
        `en el plan ${nombre} la sugerencia ${sugerencia.regla} vuelve a salir después de aplicarla`,
      );
    }
  }
});

test("la retícula deja de proponerse cuando ya está puesta", () => {
  const base = crearPlan(entradaDemo());
  const paraOcho = sugerencias(base).find((sugerencia) => sugerencia.regla === "reticula-huerfana");
  assert.ok(paraOcho !== undefined, "con ocho platos no se propone retícula");
  const aplicada = aplicarEdiciones(base, aplicarSugerencia(base, EDICIONES_VACIAS, paraOcho));
  assert.equal(
    aplicada.reticulaCarta,
    paraOcho.accion.tipo === "reticula" ? paraOcho.accion.columnas : -1,
  );
  assert.equal(reglasDe(aplicada).includes("reticula-huerfana"), false, "la retícula aplicada se propone otra vez");
});

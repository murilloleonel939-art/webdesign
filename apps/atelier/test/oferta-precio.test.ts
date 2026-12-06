// Pruebas del precio de una oferta en la tanda de propuestas: la cifra, su rótulo
// y su condición son una decisión del negocio y salen iguales en las tres. Lo que
// incluye cada propuesta y sus objeciones siguen siendo de cada hueco.
// El arquetipo `local` no se toca: ahí no hay bloque `oferta` que unificar.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ASIGNACIONES,
  archivosPorDefecto,
  crearPropuestas,
  entradaVacia,
  paletaDe,
} from "../src/motor/index.ts";
import type {
  DireccionId,
  EntradaNegocio,
  OfertaPlan,
  SalidaDirector,
  TransporteDirector,
} from "../src/motor/index.ts";

const LANDING = "quiero una landing page para vender páginas web";

function oferta(): EntradaNegocio {
  return {
    ...entradaVacia(LANDING),
    nombre: "Estudio Marea",
    whatsapp: "300 214 7788",
  };
}

function cafeteria(): EntradaNegocio {
  return {
    ...entradaVacia("una cafetería en Barranquilla"),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [{ dia: "Lunes a jueves", horas: "6:30 — 20:00" }],
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  };
}

/** Una frase de «qué incluye» distinta por hueco, con su largo dentro del rango. */
const INCLUYE: Record<string, string> = {
  tostado: "Una landing de una página con dos rondas de cambios incluidas.",
  acero: "Los textos escritos para tu oferta y una ronda de cambios incluida.",
  sala: "La publicación en tu dominio con el correo del estudio a un clic.",
};

/** El bloque de un hueco: lo suyo difiere; el precio lo pone la prueba. */
function bloqueDe(direccion: DireccionId, cifra: string): OfertaPlan {
  return {
    tituloIncluye: `Qué entra en el encargo (${direccion})`,
    incluye: [
      INCLUYE[direccion] ?? "",
      "Los textos escritos para esta oferta, no de plantilla.",
      "Publicación y dominio a tu nombre desde el día uno.",
    ],
    rotuloPrecio: "Precio cerrado",
    cifra,
    condicion: `Lo que entra en la cifra lo escribe el hueco ${direccion} en su propia condición.`,
    tituloObjeciones: `Lo que preguntan antes de empezar (${direccion})`,
    objeciones: [
      {
        pregunta: "¿Cuánto tarda en estar publicada?",
        respuesta: "Diez días desde que apruebas los textos; si no los tienes, los escribo yo la primera semana.",
      },
      {
        pregunta: "¿Qué pasa si no me gusta el diseño?",
        respuesta: "Se revisa dos veces sin coste; si aun así no encaja, no se cobra la segunda revisión.",
      },
    ],
  };
}

/** Una salida del Director válida para una oferta, con el bloque que se le pase. */
function salidaOferta(direccion: DireccionId, bloque: OfertaPlan | undefined): SalidaDirector {
  return {
    direccion,
    paleta: paletaDe(direccion),
    titular: "Una landing que vende tu oferta sin prometer de más",
    entradilla: "Qué es, qué incluye y cuánto cuesta, escrito antes de que lo preguntes tú.",
    parrafos: [
      "Qué entra en el precio y qué no, cerrado antes de empezar: la lista se firma contigo y no cambia sola.",
    ],
    gesto: "tipografica",
    fotos: { portada: "", local: "negocio-local-local.jpg", detalle: "negocio-local-detalle.jpg" },
    columnas: 2,
    secciones: ["portada", "incluye", "precio", "cierre"],
    defensa: "Lo que entra en el precio, lo que no y lo que pasa después, escrito antes de cobrar.",
    ...(bloque === undefined ? {} : { oferta: bloque }),
  };
}

/** Una salida del Director válida para un negocio con puerta: sin bloque `oferta`. */
function salidaLocal(direccion: DireccionId): SalidaDirector {
  return {
    direccion,
    paleta: paletaDe(direccion),
    titular: "Café tostado en la Sierra, molido cuando lo pides",
    entradilla: "Abrimos a las seis y media. Tostamos los martes y el café se muele cuando lo pides.",
    parrafos: [
      "La barra es de mármol y el molino está a la vista: si el café se muele en otro sitio, aquí no entra.",
    ],
    gesto: "partida",
    fotos: archivosPorDefecto("cafeteria"),
    columnas: 2,
    secciones: ["portada", "barra", "local", "horario"],
    defensa: "El molino a la vista no se copia de otra cafetería del barrio.",
  };
}

/** La dirección que pide el material: cada hueco se reconoce por ella. */
function direccionDe(material: string): DireccionId {
  // La línea del final del material: «…va en la dirección tostado, gesto tipografica».
  const coincidencia = /dirección (\w+), gesto ([\w-]+)/.exec(material);
  return (coincidencia?.[1] as DireccionId | undefined) ?? "tostado";
}

/** Transporte que contesta a cada hueco lo que le toque, y puede reventar en uno. */
function transporteQue(
  contestar: (direccion: DireccionId) => SalidaDirector | Error,
): TransporteDirector {
  return {
    completo: (peticion) => {
      const respuesta = contestar(direccionDe(peticion.usuario));
      return respuesta instanceof Error ? Promise.reject(respuesta) : Promise.resolve(JSON.stringify(respuesta));
    },
  };
}

const CIFRAS: Record<DireccionId, string> = {
  tostado: "1.200.000 COP",
  acero: "1.900.000 COP",
  sala: "1.450.000 COP",
};

test("las tres propuestas de una oferta salen con la cifra, el rótulo y la condición del primer hueco del Director", async () => {
  const transporte = transporteQue((direccion) =>
    salidaOferta(direccion, bloqueDe(direccion, CIFRAS[direccion])),
  );
  const propuestas = await crearPropuestas(oferta(), transporte, ASIGNACIONES);

  assert.equal(propuestas.length, 3);
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.origen),
    ["director", "director", "director"],
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.cifra),
    [CIFRAS.tostado, CIFRAS.tostado, CIFRAS.tostado],
    "la misma oferta no puede salir a tres precios distintos",
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.rotuloPrecio),
    ["Precio cerrado", "Precio cerrado", "Precio cerrado"],
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.condicion),
    Array(3).fill("Lo que entra en la cifra lo escribe el hueco tostado en su propia condición."),
  );

  // Lo que sí es de cada hueco sigue difiriendo: qué incluye y sus objeciones.
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.tituloIncluye),
    ["Qué entra en el encargo (tostado)", "Qué entra en el encargo (acero)", "Qué entra en el encargo (sala)"],
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.incluye[0]),
    [INCLUYE.tostado, INCLUYE.acero, INCLUYE.sala],
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.tituloObjeciones),
    [
      "Lo que preguntan antes de empezar (tostado)",
      "Lo que preguntan antes de empezar (acero)",
      "Lo que preguntan antes de empezar (sala)",
    ],
  );
});

test("una propuesta caída al motor recibe la cifra del Director en vez de «A consultar»", async () => {
  const transporte = transporteQue((direccion) =>
    direccion === "acero"
      ? new Error("el gateway no contesta")
      : salidaOferta(direccion, bloqueDe(direccion, CIFRAS[direccion])),
  );
  const propuestas = await crearPropuestas(oferta(), transporte, ASIGNACIONES);

  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.origen),
    ["director", "motor", "director"],
  );
  assert.equal(
    propuestas[1]?.plan.oferta?.cifra,
    CIFRAS.tostado,
    "el respaldo del motor no repite su cifra de relleno",
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.cifra),
    [CIFRAS.tostado, CIFRAS.tostado, CIFRAS.tostado],
  );
  assert.equal(
    propuestas[1]?.plan.oferta?.condicion,
    "Lo que entra en la cifra lo escribe el hueco tostado en su propia condición.",
  );
});

test("sin bloque de oferta en ninguna propuesta del Director, el respaldo del motor se queda como está", async () => {
  const transporte = transporteQue((direccion) => salidaOferta(direccion, undefined));
  const propuestas = await crearPropuestas(oferta(), transporte, ASIGNACIONES);

  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.origen),
    ["director", "director", "director"],
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.cifra),
    ["A consultar", "A consultar", "A consultar"],
    "sin cifra del Director no se inventa ninguna",
  );
});

test("el primer hueco sin cifra no manda: se toma la del primero que la trae", async () => {
  const transporte = transporteQue((direccion) =>
    direccion === "tostado"
      ? salidaOferta(direccion, undefined)
      : salidaOferta(direccion, bloqueDe(direccion, CIFRAS[direccion])),
  );
  const propuestas = await crearPropuestas(oferta(), transporte, ASIGNACIONES);

  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.oferta?.cifra),
    [CIFRAS.acero, CIFRAS.acero, CIFRAS.acero],
    "la cifra sale del primer Director que la trajo, no de un hueco vacío",
  );
});

test("una página local no gana bloque de oferta ni se le toca el plan", async () => {
  const transporte = transporteQue((direccion) => salidaLocal(direccion));
  const propuestas = await crearPropuestas(cafeteria(), transporte, ASIGNACIONES);

  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.origen),
    ["director", "director", "director"],
  );
  for (const propuesta of propuestas) {
    assert.equal(propuesta.plan.arquetipo, "local");
    assert.equal(propuesta.plan.oferta, undefined, "el arquetipo local no lleva bloque de oferta");
  }
});

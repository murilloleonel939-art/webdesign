// Pruebas de la tanda de propuestas: tres llamadas en paralelo, el hueco lo pone
// la asignación y un hueco que falla no se lleva a los otros dos.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ASIGNACIONES,
  DIRECCIONES,
  archivosPorDefecto,
  contraste,
  crearDirector,
  crearPropuestas,
  entradaVacia,
  imponerAsignacion,
  paletaDe,
} from "../src/motor/index.ts";
import type {
  Asignacion,
  DireccionId,
  EntradaNegocio,
  SalidaDirector,
  TransporteDirector,
} from "../src/motor/index.ts";

function entradaCafeteria(): EntradaNegocio {
  return {
    ...entradaVacia("una cafetería en Barranquilla"),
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

const TITULARES: Record<DireccionId, string> = {
  tostado: "Café tostado en la Sierra, servido en Barranquilla",
  acero: "El molino se ve desde la barra del Café Matamba",
  sala: "Catorce mesas, un tueste propio y la puerta abierta",
};

/** El modelo, a propósito, contesta con otra dirección y otro gesto. */
function salidaContraria(direccion: DireccionId): SalidaDirector {
  return {
    direccion,
    paleta: paletaDe(direccion),
    titular: TITULARES[direccion],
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

/** El hueco que pide el material: dice qué dirección y qué gesto van impuestos. */
function hueco(material: string): Asignacion | null {
  const coincidencia = /dirección (\w+), gesto ([\w-]+)/.exec(material);
  if (coincidencia === null) return null;
  const direccion = coincidencia[1] as DireccionId;
  return { direccion, gesto: coincidencia[2] as Asignacion["gesto"], etiqueta: `hueco ${direccion}` };
}

type Marca = { activas: number; maximo: number; llamadas: number };

/**
 * Transporte que tarda distinto en cada hueco: el de tostado contesta el último.
 * Si las llamadas fueran en serie, `maximo` se quedaría en 1.
 */
function transporteLento(
  retrasos: Partial<Record<DireccionId, number>> = { tostado: 40, acero: 25, sala: 5 },
): { transporte: TransporteDirector; marca: Marca } {
  const marca: Marca = { activas: 0, maximo: 0, llamadas: 0 };
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      const pedido = hueco(peticion.usuario);
      const direccion = pedido?.direccion ?? "tostado";
      marca.llamadas += 1;
      marca.activas += 1;
      marca.maximo = Math.max(marca.maximo, marca.activas);
      return new Promise<string>((resolver) => {
        setTimeout(() => {
          marca.activas -= 1;
          resolver(JSON.stringify(salidaContraria(direccion)));
        }, retrasos[direccion] ?? 5);
      });
    },
  };
  return { transporte, marca };
}

test("las tres propuestas salen en paralelo y vuelven en el orden de las asignaciones", async () => {
  const { transporte, marca } = transporteLento();
  const propuestas = await crearPropuestas(entradaCafeteria(), transporte, ASIGNACIONES);

  assert.equal(marca.maximo, 3, "tres llamadas a la vez: en serie el máximo sería 1");
  assert.equal(marca.llamadas, 3, "una llamada por hueco, sin reintentos");
  assert.equal(propuestas.length, 3);

  // El de tostado es el que más tarda: si se ordenara por llegada, iría el último.
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.asignacion.direccion),
    ["tostado", "acero", "sala"],
  );
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.copy.titular),
    [TITULARES.tostado, TITULARES.acero, TITULARES.sala],
    "cada copy va con su hueco, no con el que llegue antes",
  );
});

test("la dirección y el gesto salen de la asignación aunque el modelo diga otra cosa", async () => {
  const { transporte } = transporteLento();
  const propuestas = await crearPropuestas(entradaCafeteria(), transporte, ASIGNACIONES);

  assert.deepEqual(
    propuestas.map((propuesta) => [propuesta.plan.direccion.id, propuesta.plan.gesto]),
    [
      ["tostado", "tipografica"],
      ["acero", "partida"],
      ["sala", "foto-completa"],
    ],
  );
  for (const propuesta of propuestas) {
    assert.equal(propuesta.origen, "director");
    assert.equal(propuesta.plan.origen, "director");
    assert.equal(
      propuesta.plan.direccion.papel,
      DIRECCIONES[propuesta.asignacion.direccion].papel,
      "la paleta es la de la dirección asignada, no la del modelo",
    );
  }
});

test("el material le dice al modelo que la dirección y el gesto son obligatorios", async () => {
  const pedidos: string[] = [];
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      pedidos.push(peticion.usuario);
      return Promise.resolve(JSON.stringify(salidaContraria("acero")));
    },
  };
  await crearDirector(transporte).pensar(entradaCafeteria(), ASIGNACIONES[0]);

  assert.equal(pedidos.length, 1);
  const material = pedidos[0] ?? "";
  const ultima = material.split("\n").filter((linea) => linea.trim() !== "").pop() ?? "";
  assert.equal(ultima, "Esta propuesta va en la dirección tostado, gesto tipografica; respétalos.");
});

test("sin asignación el material termina igual que siempre: nada de líneas de más", async () => {
  const pedidos: string[] = [];
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      pedidos.push(peticion.usuario);
      return Promise.resolve(JSON.stringify(salidaContraria("tostado")));
    },
  };
  await crearDirector(transporte).pensar(entradaCafeteria());
  assert.ok(!(pedidos[0] ?? "").includes("respétalos"));
});

test("si un hueco falla, los otros dos llegan y el que falló cae al motor con su dirección", async () => {
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      const pedido = hueco(peticion.usuario);
      if (pedido?.direccion === "acero") return Promise.reject(new Error("sin red"));
      return Promise.resolve(JSON.stringify(salidaContraria(pedido?.direccion ?? "tostado")));
    },
  };
  const propuestas = await crearPropuestas(entradaCafeteria(), transporte, ASIGNACIONES);

  assert.equal(propuestas.length, 3, "un fallo no acorta la tanda");
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.origen),
    ["director", "motor", "director"],
  );
  assert.equal(propuestas[1]?.plan.origen, "motor");
  assert.equal(propuestas[1]?.plan.direccion.id, "acero", "el hueco conserva su dirección de arte");
  assert.equal(propuestas[1]?.plan.gesto, "partida");
  assert.notEqual(
    propuestas[1]?.plan.copy.titular,
    TITULARES.acero,
    "el que falló no se queda con el copy del modelo: cae al del motor",
  );
});

test("un transporte que revienta al llamarlo no tumba la tanda", async () => {
  const roto: TransporteDirector = {
    completo: () => {
      throw new Error("el transporte ni siquiera devuelve una promesa");
    },
  };
  const propuestas = await crearPropuestas(entradaCafeteria(), roto, ASIGNACIONES);
  assert.equal(propuestas.length, 3);
  assert.deepEqual(propuestas.map((propuesta) => propuesta.origen), ["motor", "motor", "motor"]);
});

test("sin transporte devuelve los planes del motor, uno por hueco y en orden", async () => {
  const propuestas = await crearPropuestas(entradaCafeteria(), undefined, ASIGNACIONES);

  assert.equal(propuestas.length, 3);
  for (const [indice, propuesta] of propuestas.entries()) {
    assert.equal(propuesta.origen, "motor");
    assert.equal(propuesta.plan.origen, "motor");
    assert.deepEqual(propuesta.asignacion, ASIGNACIONES[indice]);
    assert.equal(propuesta.plan.direccion.id, ASIGNACIONES[indice]?.direccion);
  }
  assert.deepEqual(
    propuestas.map((propuesta) => propuesta.plan.gesto),
    ["tipografica", "partida", "foto-completa"],
  );
});

test("ASIGNACIONES son las tres combinaciones curadas, sin repetir", () => {
  assert.deepEqual(
    ASIGNACIONES.map((asignacion) => [asignacion.direccion, asignacion.gesto]),
    [
      ["tostado", "tipografica"],
      ["acero", "partida"],
      ["sala", "foto-completa"],
    ],
  );
  assert.equal(new Set(ASIGNACIONES.map((asignacion) => asignacion.etiqueta)).size, 3);
});

test("un oficio sin banco no se queda con una portada a sangre vacía", () => {
  const tanda = crearPropuestas(entradaVacia("un estudio de yoga en Cali"), undefined, [
    ASIGNACIONES[2] ?? { direccion: "sala", gesto: "foto-completa", etiqueta: "sala" },
  ]);
  return tanda.then(([propuesta]) => {
    assert.ok(propuesta !== undefined);
    assert.equal(propuesta.plan.direccion.id, "sala", "la dirección asignada se respeta");
    assert.equal(propuesta.plan.gesto, "tipografica", "sin fotos, a sangre no existe");
    assert.deepEqual(propuesta.plan.fotos, []);
  });
});

test("imponerAsignacion no muta el plan que recibe", () => {
  return crearPropuestas(entradaCafeteria(), undefined, [ASIGNACIONES[0] ?? {
    direccion: "tostado",
    gesto: "tipografica",
    etiqueta: "tostado",
  }]).then(([primera]) => {
    assert.ok(primera !== undefined);
    const base = primera.plan;
    const antes = JSON.stringify(base);
    const impuesto = imponerAsignacion(base, { direccion: "sala", gesto: "partida", etiqueta: "otra" });
    assert.equal(JSON.stringify(base), antes, "el plan de entrada queda intacto");
    assert.equal(impuesto.direccion.id, "sala");
    assert.equal(impuesto.gesto, "partida");
  });
});

test("con hueco, el contraste se comprueba sobre la paleta que se pinta, no la del modelo", async () => {
  let llamadas = 0;
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      llamadas += 1;
      const pedido = hueco(peticion.usuario);
      const salida: SalidaDirector = {
        ...salidaContraria(pedido?.direccion ?? "tostado"),
        // Una paleta inventada que el hueco pisa: si el contraste se comprobara
        // sobre estos tres colores, la salida se tiraría y se pediría reintento.
        paleta: { papel: "#FFFFFF", tinta: "#FDFDFD", acento: "#FAFAFA" },
      };
      return Promise.resolve(JSON.stringify(salida));
    },
  };

  const propuestas = await crearPropuestas(entradaCafeteria(), transporte, ASIGNACIONES);

  assert.equal(llamadas, 3, "una llamada por hueco: la paleta del modelo no provoca reintento");
  for (const propuesta of propuestas) {
    assert.equal(propuesta.origen, "director", "una paleta inventada tumbó la propuesta");
    const { papel, tinta, acento } = propuesta.plan.direccion;
    assert.equal(papel, DIRECCIONES[propuesta.asignacion.direccion].papel, "no manda la dirección del hueco");
    assert.ok(
      contraste(papel, tinta) >= 7 - 1e-6,
      `${propuesta.asignacion.direccion}: la paleta final no se validó (${contraste(papel, tinta).toFixed(2)}:1)`,
    );
    assert.ok(
      contraste(acento, papel) >= 3.2 - 1e-6,
      `${propuesta.asignacion.direccion}: el acento final no se validó`,
    );
  }
});

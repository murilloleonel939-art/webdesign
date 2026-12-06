// Pruebas de la tanda de propuestas: tres llamadas en paralelo, el hueco lo pone
// la asignación y un hueco que falla no se lleva a los otros dos.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ASIGNACIONES,
  DIRECCIONES,
  archivosPorDefecto,
  contraste,
  construirMaterial,
  crearDirector,
  crearPlan,
  crearPropuestas,
  entradaVacia,
  indiceActivo,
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
  // El hueco de tostado tiene prohibida la ciudad: aquí no puede nombrarla.
  tostado: "Café tostado en la Sierra, molido cuando lo pides",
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
  return {
    direccion,
    gesto: coincidencia[2] as Asignacion["gesto"],
    etiqueta: `hueco ${direccion}`,
    angulo: "",
    // El hueco que se lee del material no trae vetos: estas pruebas miran el paralelismo.
    prohibe: {},
  };
}

type Marca = { activas: number; maximo: number; llamadas: number };

/**
 * ¿La petición es la traducción del español? Va aquí porque estas pruebas cuentan
 * las llamadas del Director: el inglés es una llamada corta aparte y, si se
 * contara, el número dejaría de decir «una por hueco».
 */
function esTraduccion(usuario: string): boolean {
  return usuario.includes("traducir al inglés");
}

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
      if (esTraduccion(peticion.usuario)) return Promise.resolve("");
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

test("cada hueco lleva su ángulo editorial y los tres son distintos", () => {
  assert.deepEqual(
    ASIGNACIONES.map((asignacion) => asignacion.angulo),
    ["el oficio y el origen", "el lugar y la gente", "el ritual y la hora"],
    "los ángulos de los tres huecos no son los del encargo",
  );
  assert.equal(
    new Set(ASIGNACIONES.map((asignacion) => asignacion.angulo)).size,
    3,
    "dos huecos comparten ángulo: las propuestas se pisan",
  );
});

test("cada material lleva SOLO su ángulo y la orden de no apoyarse en otro dato", () => {
  const materiales = ASIGNACIONES.map((asignacion) => construirMaterial(entradaCafeteria(), asignacion));
  assert.equal(new Set(materiales).size, 3, "los tres materiales salen iguales: el ángulo no viaja");

  for (const [indice, material] of materiales.entries()) {
    const propio = ASIGNACIONES[indice]?.angulo ?? "";
    assert.ok(
      material.includes(`«${propio}»`),
      `el material del hueco ${indice + 1} no dice su ángulo (${propio})`,
    );
    assert.ok(
      material.includes("no te apoyes en un dato que no sea el de este ángulo"),
      `el material del hueco ${indice + 1} no prohíbe apoyarse en otro dato`,
    );
    for (const [otro, asignacion] of ASIGNACIONES.entries()) {
      if (otro === indice) continue;
      assert.equal(
        material.includes(`«${asignacion.angulo}»`),
        false,
        `el material del hueco ${indice + 1} ve el ángulo del hueco ${otro + 1}: las propuestas se pisan`,
      );
    }
  }
});

test("sin ángulo en la asignación no se inventa la línea del hueco", () => {
  const material = construirMaterial(entradaCafeteria(), {
    direccion: "acero",
    gesto: "partida",
    etiqueta: "hueco sin ángulo",
    angulo: "",
    prohibe: {},
  });
  assert.equal(material.includes("ÁNGULO DE ESTE HUECO"), false, "se pinta un ángulo vacío");
});

test("cada hueco declara lo que prohíbe nombrar en su titular", () => {
  assert.deepEqual(
    ASIGNACIONES.map((asignacion) => asignacion.prohibe),
    [{ ciudad: true, horario: true }, { oficio: true }, { oficio: true, ciudad: true }],
    "los tres huecos no declaran la prohibición que les toca",
  );
});

test("el material de cada hueco lleva su prohibición y no la de los otros", () => {
  const materiales = ASIGNACIONES.map((asignacion) => construirMaterial(entradaCafeteria(), asignacion));
  const [tostado, acero, sala] = materiales as [string, string, string];

  for (const [indice, material] of materiales.entries()) {
    assert.ok(
      material.includes("PROHIBIDO EN EL TITULAR DE ESTE HUECO"),
      `el material del hueco ${indice + 1} no prohíbe nada: el ángulo es un tema y no basta`,
    );
    assert.ok(
      material.includes("No es una sugerencia"),
      `el material del hueco ${indice + 1} lo pide como consejo y no como prohibición`,
    );
  }

  // Hueco 1 (el oficio y el origen): ni la ciudad ni el horario.
  assert.ok(tostado.includes("no nombres la ciudad «Barranquilla»"), "el hueco 1 no prohíbe la ciudad");
  assert.ok(tostado.includes("no nombres el horario"), "el hueco 1 no prohíbe el horario");
  assert.equal(tostado.includes("no nombres el oficio"), false, "el hueco 1 se prohíbe a sí mismo el oficio");

  // Hueco 2 (el lugar y la gente): el oficio, y nada más.
  assert.ok(acero.includes("no nombres el oficio «cafetería»"), "el hueco 2 no prohíbe el oficio");
  assert.equal(acero.includes("no nombres la ciudad"), false, "el hueco 2 es el del lugar y prohíbe la ciudad");
  assert.equal(acero.includes("no nombres el horario"), false, "el hueco 2 prohíbe un horario que no le toca");

  // Hueco 3 (el ritual y la hora): ni el oficio ni la ciudad; la hora, sí puede.
  assert.ok(sala.includes("no nombres el oficio «cafetería»"), "el hueco 3 no prohíbe el oficio");
  assert.ok(sala.includes("no nombres la ciudad «Barranquilla»"), "el hueco 3 no prohíbe la ciudad");
  assert.equal(sala.includes("no nombres el horario"), false, "el hueco 3 es el de la hora y prohíbe el horario");
});

test("un titular que nombra el oficio prohibido gasta el reintento y cae al motor", async () => {
  let llamadas = 0;
  const transporte: TransporteDirector = {
    completo: () => {
      llamadas += 1;
      // El hueco 2 tiene prohibido el oficio y el modelo insiste en nombrarlo.
      return Promise.resolve(
        JSON.stringify({
          ...salidaContraria("acero"),
          titular: "El molino que muelen en toda cafetería del barrio",
        }),
      );
    },
  };

  const resultado = await crearDirector(transporte).pensar(entradaCafeteria(), ASIGNACIONES[1] as Asignacion);

  assert.equal(llamadas, 2, "la prohibición del hueco no entra por el reintento que ya existe");
  assert.equal(resultado.origen, "motor", "un titular prohibido dos veces no llega al plan");
  assert.deepEqual(
    resultado.incumplimientos.map((fallo) => fallo.regla),
    [15],
    "el incumplimiento que se le devuelve al modelo no es la regla del hueco",
  );
});

test("un titular limpio del mismo hueco sí sale del Director", async () => {
  const transporte: TransporteDirector = {
    completo: () => Promise.resolve(JSON.stringify(salidaContraria("acero"))),
  };

  const resultado = await crearDirector(transporte).pensar(entradaCafeteria(), ASIGNACIONES[1] as Asignacion);

  assert.equal(resultado.origen, "director", "el titular limpio se rechaza por la prohibición del hueco");
  assert.equal(resultado.llamadas, 1, "un titular limpio no gasta reintento");
  assert.equal(resultado.plan.copy.titular, TITULARES.acero);
});

test("un hueco que falla se reintenta una vez antes de caer al motor", async () => {
  const intentos: Record<string, number> = {};
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      // La traducción no es un intento del hueco: se queda sin inglés y ya.
      if (esTraduccion(peticion.usuario)) return Promise.resolve("");
      const clave = hueco(peticion.usuario)?.direccion ?? "tostado";
      intentos[clave] = (intentos[clave] ?? 0) + 1;
      // Tostado nunca devuelve el JSON del contrato: falla las dos veces.
      if (clave === "tostado") return Promise.resolve("no es el objeto que pediste");
      return Promise.resolve(JSON.stringify(salidaContraria(clave)));
    },
  };

  const propuestas = await crearPropuestas(entradaCafeteria(), transporte, ASIGNACIONES);

  assert.equal(intentos.tostado, 2, "el hueco fallido se queda con un solo intento");
  assert.equal(intentos.acero, 1, "un hueco que acierta a la primera no se repite");
  assert.equal(intentos.sala, 1, "un hueco que acierta a la primera no se repite");
  assert.deepEqual(propuestas.map((propuesta) => propuesta.origen), ["motor", "director", "director"]);
  assert.equal(propuestas[0]?.plan.direccion.id, "tostado", "el hueco que cae conserva su dirección");
});

test("un transporte que revienta al llamarlo también se intenta dos veces por hueco", async () => {
  let llamadas = 0;
  const roto: TransporteDirector = {
    completo: (peticion) => {
      // La traducción sí revienta aquí, y la página tiene que salir igual en español.
      if (esTraduccion(peticion.usuario)) return Promise.resolve("");
      llamadas += 1;
      throw new Error("el transporte ni siquiera devuelve una promesa");
    },
  };
  const propuestas = await crearPropuestas(entradaCafeteria(), roto, [
    ASIGNACIONES[0] ?? {
      direccion: "tostado",
      gesto: "tipografica",
      etiqueta: "uno",
      angulo: "el oficio y el origen",
      prohibe: { ciudad: true, horario: true },
    },
  ]);

  assert.equal(llamadas, 2, "el hueco no se reintenta antes de caer al motor");
  assert.equal(propuestas[0]?.origen, "motor");
});

test("la activa es la del Director aunque venga en segunda posición", async () => {
  const tanda = await crearPropuestas(entradaCafeteria(), undefined, ASIGNACIONES);
  const delMotor = tanda.map((propuesta) => ({ ...propuesta, origen: "motor" as const }));

  assert.equal(indiceActivo(delMotor), 0, "sin ninguna del Director, la primera");
  // El caso de producción: la primera cayó al motor y la segunda la escribió el Director.
  const mixta = [
    delMotor[0]!,
    { ...delMotor[1]!, origen: "director" as const },
    delMotor[2]!,
  ];
  assert.equal(indiceActivo(mixta), 1, "la activa es la primera a ciegas, no la del Director");
});

test("un oficio sin banco no se queda con una portada a sangre vacía", () => {
  const tanda = crearPropuestas(entradaVacia("un estudio de yoga en Cali"), undefined, [
    ASIGNACIONES[2] ?? {
      direccion: "sala",
      gesto: "foto-completa",
      etiqueta: "sala",
      angulo: "el ritual y la hora",
      prohibe: { oficio: true, ciudad: true },
    },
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
    angulo: "el oficio y el origen",
    prohibe: { ciudad: true, horario: true },
  }]).then(([primera]) => {
    assert.ok(primera !== undefined);
    const base = primera.plan;
    const antes = JSON.stringify(base);
    const impuesto = imponerAsignacion(base, {
      direccion: "sala",
      gesto: "partida",
      etiqueta: "otra",
      angulo: "el lugar y la gente",
      prohibe: { oficio: true },
    });
    assert.equal(JSON.stringify(base), antes, "el plan de entrada queda intacto");
    assert.equal(impuesto.direccion.id, "sala");
    assert.equal(impuesto.gesto, "partida");
  });
});

test("con hueco, el contraste se comprueba sobre la paleta que se pinta, no la del modelo", async () => {
  let llamadas = 0;
  const transporte: TransporteDirector = {
    completo: (peticion) => {
      if (esTraduccion(peticion.usuario)) return Promise.resolve("");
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

test("un hueco tipográfico con portada del modelo sale del Director, no del motor", async () => {
  let llamadas = 0;
  const transporte: TransporteDirector = {
    completo: () => {
      llamadas += 1;
      // Lo que pasaba en producción: el modelo obedece el gesto impuesto y, aun
      // así, elige una foto de portada. La contradicción no es suya.
      return Promise.resolve(
        JSON.stringify({
          ...salidaContraria("tostado"),
          gesto: "tipografica",
          fotos: archivosPorDefecto("cafeteria"),
        }),
      );
    },
  };

  const resultado = await crearDirector(transporte).pensar(entradaCafeteria(), ASIGNACIONES[0]);

  assert.equal(llamadas, 1, "la contradicción del gesto impuesto gasta un reintento");
  assert.equal(resultado.origen, "director", "el hueco 1 cae al motor por una decisión que no tomó el modelo");
  assert.equal(resultado.plan.gesto, "tipografica");
  assert.deepEqual(
    resultado.plan.fotos.map((foto) => foto.uso),
    ["local", "detalle"],
    "la portada tipográfica se queda con la foto del modelo",
  );
});

test("el material del hueco tipográfico pide la portada vacía y el de partida no", () => {
  const tipografico = construirMaterial(entradaCafeteria(), ASIGNACIONES[0]);
  assert.ok(tipografico.includes("PORTADA DE ESTE HUECO"), "el material no dice qué hacer con la portada");
  assert.ok(tipografico.includes("fotos.portada` va vacía"), "el material no pide vaciar fotos.portada");
  assert.equal(
    construirMaterial(entradaCafeteria(), ASIGNACIONES[1]).includes("PORTADA DE ESTE HUECO"),
    false,
    "el hueco de portada partida no pide una portada vacía",
  );
});

test("el respaldo del motor no repite el titular en las tres propuestas", async () => {
  const tanda = await crearPropuestas(entradaCafeteria(), undefined, ASIGNACIONES);
  const titulares = tanda.map((propuesta) => propuesta.plan.copy.titular);

  assert.equal(
    new Set(titulares).size,
    3,
    `los tres huecos dicen lo mismo con distinta paleta: ${titulares.join(" | ")}`,
  );
  for (const [indice, titular] of titulares.entries()) {
    const largo = [...titular].length;
    assert.ok(largo >= 24 && largo <= 68, `titular del hueco ${indice + 1} fuera de medida (${largo})`);
    assert.ok(
      titular.includes("Barranquilla"),
      `el titular del hueco ${indice + 1} no sale de los datos de la entrada: ${titular}`,
    );
  }
  // El primer ángulo es el del oficio: ahí el motor se queda con su copy de siempre.
  assert.equal(titulares[0], crearPlan(entradaCafeteria()).copy.titular);
});

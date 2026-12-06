// Pruebas del Director: JSON válido, reintento, extracción y caída al motor.
// Sin red: se inyecta un transporte falso con respuestas grabadas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DIRECCIONES,
  IDENTIDAD,
  TRANSPORTE_NULO,
  aplicarSalida,
  archivosPorDefecto,
  candidatasPorUso,
  construirMaterial,
  contraste,
  crearDirector,
  crearPlan,
  elegirFotos,
  entradaVacia,
  extraerJson,
  paletaDe,
  totalPlatos,
  validarSalida,
} from "../src/motor/index.ts";
import type {
  Asignacion,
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

function salidaValida(cambios: Partial<SalidaDirector> = {}): SalidaDirector {
  const base: SalidaDirector = {
    direccion: "tostado",
    paleta: paletaDe("tostado"),
    titular: "Café tostado en la Sierra, servido en Barranquilla",
    entradilla: "Abrimos a las seis y media. Tostamos los martes y el café se muele cuando lo pides.",
    parrafos: [
      "La barra es de mármol y el molino está a la vista: si el café se muele en otro sitio, aquí no entra.",
    ],
    gesto: "foto-completa",
    fotos: archivosPorDefecto("cafeteria"),
    columnas: 2,
    secciones: ["portada", "barra", "local", "horario"],
    defensa: "El molino a la vista no se copia de otra cafetería del barrio.",
  };
  return { ...base, ...cambios };
}

type Registro = { sistema: string; usuario: string; maxSalida: number };

/** Transporte falso: devuelve las respuestas grabadas, en orden, y las apunta. */
function transporteFalso(respuestas: string[]): {
  transporte: TransporteDirector;
  llamadas: Registro[];
} {
  const llamadas: Registro[] = [];
  let indice = 0;
  return {
    llamadas,
    transporte: {
      completo: (entrada) => {
        llamadas.push(entrada);
        const respuesta = respuestas[indice] ?? "";
        indice += 1;
        return Promise.resolve(respuesta);
      },
    },
  };
}

const BUENA = JSON.stringify(salidaValida());

/** Espía sobre `console.warn`: recoge los avisos y los quita de la salida de la suite. */
async function conAvisos(funcion: () => Promise<void>): Promise<string[]> {
  const avisos: string[] = [];
  const original = console.warn;
  console.warn = (...partes: unknown[]) => {
    avisos.push(partes.map((parte) => String(parte)).join(" "));
  };
  try {
    await funcion();
  } finally {
    console.warn = original;
  }
  return avisos;
}

test("un JSON válido produce un plan con origen director y los valores del modelo", async () => {
  const { transporte, llamadas } = transporteFalso([BUENA]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());

  assert.equal(resultado.origen, "director");
  assert.equal(resultado.plan.origen, "director");
  assert.equal(resultado.plan.copy.titular, salidaValida().titular);
  assert.equal(resultado.plan.copy.entradilla, salidaValida().entradilla);
  assert.deepEqual(resultado.plan.copy.localParrafos, salidaValida().parrafos);
  assert.equal(resultado.plan.direccion.papel, "#F6F1E8");
  assert.equal(resultado.plan.direccion.tinta, "#16120F");
  assert.equal(resultado.plan.direccion.acento, "#A24D22");
  assert.deepEqual(
    resultado.plan.secciones.map((seccion) => seccion.id),
    ["portada", "barra", "local", "horario"],
  );
  assert.equal(resultado.salida?.gesto, "foto-completa");
  assert.equal(llamadas.length, 1, "una respuesta buena es una sola llamada");
  assert.equal(llamadas[0]?.sistema, IDENTIDAD);
});

test("el plan del director conserva las tipografías de la dirección elegida", async () => {
  const { transporte } = transporteFalso([BUENA]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());
  assert.equal(resultado.plan.direccion.display.nombre, DIRECCIONES.tostado.display.nombre);
});

test("las tres fotos elegidas por el Director son las del plan, en su uso", async () => {
  const { transporte } = transporteFalso([
    JSON.stringify(
      salidaValida({
        fotos: {
          portada: "restaurante-portada.jpg",
          local: "cafeteria-local-2.jpg",
          detalle: "cafeteria-detalle-2.jpg",
        },
      }),
    ),
  ]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());

  assert.deepEqual(
    resultado.plan.fotos.map((foto) => [foto.uso, foto.src.split("/").pop()]),
    [
      ["portada", "restaurante-portada.jpg"],
      ["local", "cafeteria-local-2.jpg"],
      ["detalle", "cafeteria-detalle-2.jpg"],
    ],
  );
  assert.deepEqual(resultado.salida?.fotos, {
    portada: "restaurante-portada.jpg",
    local: "cafeteria-local-2.jpg",
    detalle: "cafeteria-detalle-2.jpg",
  });
});

test("el alt viaja con la candidata elegida, no con la que estaba antes", async () => {
  const candidata = candidatasPorUso("cafeteria").detalle[2];
  assert.ok(candidata !== undefined);
  const { transporte } = transporteFalso([
    JSON.stringify(salidaValida({ fotos: { ...archivosPorDefecto("cafeteria"), detalle: "cafeteria-detalle-3.jpg" } })),
  ]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());
  const detalle = resultado.plan.fotos.find((foto) => foto.uso === "detalle");
  assert.equal(detalle?.alt, candidata.alt);
});

test("el gesto, la defensa y las columnas del Director llegan al plan", async () => {
  const { transporte } = transporteFalso([
    JSON.stringify(salidaValida({ gesto: "partida", columnas: 3 })),
  ]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());
  assert.equal(resultado.plan.gesto, "partida");
  assert.equal(resultado.plan.columnas, 3);
  assert.equal(resultado.plan.defensa, salidaValida().defensa);
});

test("una violación de contraste pide reintento y el reintento válido entra", async () => {
  const rota = JSON.stringify(
    salidaValida({ paleta: { papel: "#FFFFFF", tinta: "#5A5A5A", acento: "#A24D22" } }),
  );
  assert.ok(contraste("#FFFFFF", "#5A5A5A") < 7);
  const { transporte, llamadas } = transporteFalso([rota, BUENA]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());

  assert.equal(resultado.origen, "director");
  assert.equal(resultado.plan.origen, "director");
  assert.equal(llamadas.length, 2, "un fallo se negocia una sola vez");
  assert.ok(llamadas[1]?.usuario.includes("regla 3"), "el reintento lleva el incumplimiento concreto");
  assert.ok(llamadas[1]?.usuario.includes("7.0"), "el reintento dice qué hacía falta");
});

test("dos respuestas inválidas caen al motor determinista con dos llamadas exactas", async () => {
  const rota = JSON.stringify(
    salidaValida({ paleta: { papel: "#FFFFFF", tinta: "#5A5A5A", acento: "#A24D22" } }),
  );
  const { transporte, llamadas } = transporteFalso([rota, rota]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());

  assert.equal(resultado.origen, "motor");
  assert.equal(resultado.plan.origen, "motor");
  assert.equal(resultado.salida, null);
  assert.equal(llamadas.length, 2, "el segundo fallo no se negocia");
  assert.ok(resultado.incumplimientos.some((fallo) => fallo.regla === 3));
  assert.deepEqual(resultado.plan, crearPlan(entradaCafeteria()), "la página sale igual que sin director");
});

test("un JSON envuelto en texto o en cercas de markdown se extrae", async () => {
  const envuelto = `Claro, aquí tienes el plan:\n\n\`\`\`json\n${BUENA}\n\`\`\`\n\nEspero que sirva.`;
  const { transporte, llamadas } = transporteFalso([envuelto]);
  const resultado = await crearDirector(transporte).pensar(entradaCafeteria());
  assert.equal(resultado.origen, "director");
  assert.equal(llamadas.length, 1);
});

test("extraerJson aguanta texto alrededor, cercas y llaves sueltas antes", () => {
  assert.deepEqual(extraerJson(`antes ${BUENA} después`), salidaValida());
  assert.deepEqual(extraerJson("```json\n" + BUENA + "\n```"), salidaValida());
  assert.deepEqual(extraerJson(`{esto no} y luego ${BUENA}`), salidaValida());
  assert.equal(extraerJson("no hay objeto aquí"), null);
  assert.equal(extraerJson(""), null);
  assert.equal(extraerJson(`{"titular": "llave sin cerrar"`), null);
  assert.equal(extraerJson("{".repeat(5000)), null, "mil llaves no cuelgan la extracción");
  assert.equal(extraerJson(`{"a": "texto con } dentro"}`)?.constructor, Object);
});

test("el material lleva nombre, ciudad, oficio, un precio y cada nombre de archivo de foto", () => {
  const entrada = entradaCafeteria();
  const material = construirMaterial(entrada);
  const fotos = elegirFotos("cafeteria", DIRECCIONES.tostado);

  assert.ok(material.includes("Café Matamba"), "falta el nombre");
  assert.ok(material.includes("Barranquilla"), "falta la ciudad");
  assert.ok(material.includes("cafetería"), "falta el oficio");
  assert.ok(material.includes("6.000"), "falta un precio real de la carta");
  assert.equal(fotos.length, 3);
  for (const foto of fotos) {
    const archivo = foto.src.split("/").pop() ?? "";
    assert.ok(material.includes(archivo), `falta el archivo de foto ${archivo}`);
    assert.ok(material.includes(foto.alt), `falta la línea de qué se ve en ${archivo}`);
  }
});

test("el material lleva las nueve candidatas, cada una con su archivo y su alt", () => {
  const material = construirMaterial(entradaCafeteria());
  const candidatas = candidatasPorUso("cafeteria");
  const sueltas = Object.values(candidatas).flat();
  assert.equal(sueltas.length, 9, "la cafetería ofrece tres candidatas por uso");

  for (const [uso, lista] of Object.entries(candidatas)) {
    assert.ok(material.includes(`${uso}:`), `falta el bloque de ${uso}`);
    for (const candidata of lista) {
      const archivo = candidata.src.split("/").pop() ?? "";
      assert.ok(material.includes(archivo), `falta la candidata ${archivo}`);
      assert.ok(material.includes(candidata.alt), `falta el alt de ${archivo}`);
    }
  }
  assert.ok(material.includes("COLUMNAS"), "el material dice cuántas columnas caben");
});

test("el material lleva el horario, el contacto, la dirección de arte y el esquema de salida", () => {
  const material = construirMaterial(entradaCafeteria());
  assert.ok(material.includes("Lunes a jueves: 6:30 — 20:00"));
  assert.ok(material.includes("300 214 7788"));
  assert.ok(material.includes("#F6F1E8") && material.includes("#16120F") && material.includes("#A24D22"));
  assert.ok(material.includes('"portada"') && material.includes('"columnas"'), "falta el esquema nuevo");
  assert.ok(material.includes("cabecera, portada, barra, local, horario, frase, cierre"));
  assert.ok(material.includes("tostado (Tostado)"));
});

test("el material cierra pidiendo JSON compacto, sin markdown y sin repetirlo", () => {
  const material = construirMaterial(entradaCafeteria());
  const lineas = material.split("\n").filter((linea) => linea.trim() !== "");
  const ultima = lineas[lineas.length - 1] ?? "";
  assert.match(ultima, /RESPUESTA/);
  assert.match(ultima, /compacto/);
  assert.match(ultima, /sin markdown/);
  assert.match(ultima, /sin comentarios/);
  assert.match(ultima, /sin repetir este material/);
});

/** Un hueco que prohíbe la ciudad, la dirección y el gesto aparte. */
const HUECO_CIUDAD: Asignacion = {
  direccion: "tostado",
  gesto: "partida",
  etiqueta: "uno",
  angulo: "el lugar y la gente",
  prohibe: { ciudad: true },
};

test("sin ciudad nombrada el material no prohíbe la ciudad: nadie la dijo", () => {
  const sinCiudad = construirMaterial(entradaVacia("una barbería de barrio"), HUECO_CIUDAD);
  assert.equal(
    /no nombres la ciudad/i.test(sinCiudad),
    false,
    "el material prohíbe una ciudad que el cliente no nombró",
  );
  const conCiudad = construirMaterial(entradaVacia("una barbería en Manizales"), HUECO_CIUDAD);
  assert.ok(
    conCiudad.includes("no nombres la ciudad «Manizales»"),
    "con una ciudad de verdad el material sí la prohíbe",
  );
});

test("con ciudad genérica el Director acepta un titular que dice «Colombia»", async () => {
  const { transporte, llamadas } = transporteFalso([
    JSON.stringify(
      salidaValida({ titular: "Café tostado en la Sierra, servido en Colombia" }),
    ),
  ]);
  const resultado = await crearDirector(transporte).pensar(
    entradaVacia("una cafetería de barrio"),
    HUECO_CIUDAD,
  );
  assert.equal(resultado.origen, "director", "se rechazó por una ciudad que el cliente no dijo");
  assert.equal(llamadas.length, 1, "no hizo falta reintento");
});

// El modelo razona de verdad: el log da 6.000 tokens para 2.220 caracteres de
// JSON, así que con 6.000 el presupuesto se gastaba pensando y la respuesta se
// cortaba. El tope va a 8.000 para que el razonamiento y el JSON quepan juntos.
test("el Director pide 8000 tokens de salida: el razonamiento y el JSON caben sin corte", async () => {
  const { transporte, llamadas } = transporteFalso([BUENA]);
  await crearDirector(transporte).pensar(entradaCafeteria());
  assert.equal(llamadas.length, 1);
  assert.equal(
    llamadas[0]?.maxSalida,
    8000,
    "el modelo razona antes de contestar: por debajo de 8000 se corta la respuesta buena",
  );
});

test("un fallo de validación deja un aviso con la regla, el campo y el largo del texto crudo", async () => {
  // Falla solo el titular (palabra prohibida): la regla 6 y su campo son lo que
  // tiene que aparecer en el aviso, sin volcar el JSON que devolvió el modelo.
  const rota = JSON.stringify(salidaValida({ titular: "Café moderno y tostado en la Sierra" }));
  const { transporte } = transporteFalso([rota, rota]);
  let origen = "";
  const avisos = await conAvisos(async () => {
    origen = (await crearDirector(transporte).pensar(entradaCafeteria())).origen;
  });

  assert.equal(origen, "motor", "dos intentos inválidos siguen cayendo al motor");
  assert.equal(avisos.length, 2, "cada intento fallido deja una sola línea");
  for (const [indice, aviso] of avisos.entries()) {
    assert.match(aviso, new RegExp(`intento ${indice + 1}`), "el aviso numera el intento");
    assert.match(aviso, /regla 6/, "el aviso dice la regla que se rompió");
    assert.match(aviso, /titular/, "el aviso dice el campo que se rompió");
    assert.match(
      aviso,
      new RegExp(`crudo de ${[...rota].length} caracteres`),
      "el aviso da el largo del texto crudo",
    );
    assert.equal(aviso.includes("parrafos"), false, "el aviso no vuelca el texto crudo");
    assert.equal(aviso.includes("tostado en la Sierra"), false, "el aviso no vuelca el titular");
  }
});

test("un intento sin respuesta deja aviso de transporte y el texto crudo a cero caracteres", async () => {
  const { transporte } = transporteFalso([""]);
  const avisos = await conAvisos(async () => {
    await crearDirector(transporte).pensar(entradaCafeteria());
  });

  assert.equal(avisos.length, 2, "los dos intentos dejan su línea");
  assert.match(avisos[0] ?? "", /intento 1/);
  assert.match(avisos[0] ?? "", /transporte/);
  assert.match(avisos[0] ?? "", /crudo de 0 caracteres/);
  assert.equal(/regla/.test(avisos[0] ?? ""), false, "sin validación no hay regla que citar");
});

test("sin fotos el material lo dice en vez de inventar una portada", () => {
  const material = construirMaterial(entradaVacia("un estudio de yoga en Cali"));
  assert.ok(material.includes("No hay fotos verificadas"));
  assert.ok(material.includes("no hay carta" ) === false);
});

test("TRANSPORTE_NULO cae al motor: sin gateway la página sale determinista", async () => {
  const resultado = await crearDirector(TRANSPORTE_NULO).pensar(entradaCafeteria());
  assert.equal(resultado.origen, "motor");
  assert.equal(resultado.plan.origen, "motor");
  assert.deepEqual(resultado.plan, crearPlan(entradaCafeteria()));
});

test("un transporte que se cuelga cae al motor al agotarse el tiempo", async () => {
  const colgado: TransporteDirector = { completo: () => new Promise<string>(() => undefined) };
  const resultado = await crearDirector(colgado, { timeoutMs: 20 }).pensar(entradaCafeteria());
  assert.equal(resultado.origen, "motor");
});

test("un transporte que revienta cae al motor sin subir el error", async () => {
  const roto: TransporteDirector = { completo: () => Promise.reject(new Error("sin red")) };
  const resultado = await crearDirector(roto).pensar(entradaCafeteria());
  assert.equal(resultado.origen, "motor");
});

test("crearPlan sin transporte se comporta como siempre: plan inmediato y origen motor", () => {
  const plan = crearPlan(entradaCafeteria());
  assert.equal(plan.origen, "motor");
  assert.ok(Array.isArray(plan.secciones));
  assert.equal(plan.copy.titular, "Café tostado en la Sierra, servido en Barranquilla");
});

test("crearPlan con transporte devuelve un plan con las decisiones del director", async () => {
  const { transporte, llamadas } = transporteFalso([BUENA]);
  const plan = await crearPlan(entradaCafeteria(), { transporte });
  assert.equal(plan.origen, "director");
  assert.equal(llamadas.length, 2, "una llamada de decisiones y una de traducción, no dos redacciones");
  assert.ok(
    llamadas[1]?.usuario.includes("traducir al inglés"),
    "la segunda llamada traduce el español ya terminado",
  );
});

test("aplicarSalida no toca el plan base ni inventa secciones que el motor no tiene", () => {
  const base = crearPlan(entradaVacia("un taller de motos en Cali"));
  const contexto = { sector: base.sector, platos: totalPlatos(base.carta) };
  const salida = salidaValida({
    direccion: "acero",
    paleta: paletaDe("acero"),
    secciones: ["portada", "barra", "local", "horario"],
  });
  // El taller no tiene carta ni fotos: la regla 10 y la 1 lo impiden.
  assert.equal(validarSalida(salida, contexto).valido, false);

  const limpia = salidaValida({
    direccion: "acero",
    paleta: paletaDe("acero"),
    secciones: ["portada", "local", "horario", "frase"],
  });
  const plan = aplicarSalida(base, {
    ...limpia,
    gesto: "partida",
    fotos: { portada: "", local: "", detalle: "" },
  });
  assert.equal(plan.origen, "director");
  assert.ok(!plan.secciones.some((seccion) => seccion.id === "barra"), "el taller no tiene barra");
  assert.deepEqual(plan.fotos, [], "un oficio sin banco no inventa fotos");
  assert.equal(base.origen, "motor", "el plan base no se muta");
});

test("sin transporte el motor determina lo mismo que antes: primera foto, gesto y columnas", () => {
  const plan = crearPlan(entradaCafeteria());
  const candidatas = candidatasPorUso("cafeteria");

  assert.deepEqual(
    plan.fotos.map((foto) => [foto.uso, foto.src, foto.alt]),
    (["portada", "local", "detalle"] as const).map((uso) => {
      const primera = candidatas[uso][0];
      assert.ok(primera !== undefined);
      return [uso, primera.src, primera.alt];
    }),
  );
  assert.equal(plan.gesto, "foto-completa", "hay foto de portada: gesto de foto completa");
  assert.equal(plan.columnas, 3, "ocho platos caben en tres columnas");
  assert.equal(plan.reticulaCarta, 2, "el lienzo sigue pintando dos hasta la fase de CSS");
  assert.equal(plan.origen, "motor");
  assert.equal(plan.copy.titular, "Café tostado en la Sierra, servido en Barranquilla");
});

test("sin banco de fotos el plan determinista sale tipográfico y con dos columnas", () => {
  const plan = crearPlan(entradaVacia("un estudio de yoga en Cali"));
  assert.deepEqual(plan.fotos, []);
  assert.equal(plan.gesto, "tipografica");
  assert.equal(plan.columnas, 2);
});

test("la defensa del motor es una línea de argumento que pasa la regla 12", () => {
  for (const frase of ["una cafetería en Barranquilla", "un taller de motos en Cali", "un estudio de yoga en Cali"]) {
    const plan = crearPlan(entradaVacia(frase));
    assert.ok(plan.defensa.length >= 20 && plan.defensa.length <= 140, `defensa fuera de rango: ${plan.defensa}`);
  }
});

test("la identidad es el bloque literal de docs/DIRECTOR.md", () => {
  const doc = readFileSync(new URL("../../../docs/DIRECTOR.md", import.meta.url), "utf8").split("\n");
  const desde = doc.findIndex((linea) => linea.startsWith("## Identidad"));
  assert.ok(desde >= 0, "el doc tiene la sección de identidad");
  const abre = doc.findIndex((linea, indice) => indice > desde && linea.trim() === "```");
  const cierra = doc.findIndex((linea, indice) => indice > abre && linea.trim() === "```");
  assert.ok(abre > desde && cierra > abre, "el bloque va entre cercas");
  const bloque = doc.slice(abre + 1, cierra).join("\n");
  assert.equal(IDENTIDAD, bloque);
});

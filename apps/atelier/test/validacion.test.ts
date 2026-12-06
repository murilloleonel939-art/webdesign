// Pruebas de las reglas 1–14 de docs/DIRECTOR.md, con el caso límite de cada una.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DIRECCIONES,
  archivosPorDefecto,
  cartaPorSector,
  contraste,
  direccionPara,
  distanciaRgb,
  luminancia,
  matizHsl,
  nombreDeArchivo,
  paletaDe,
  rgbDe,
  terminosProhibidos,
  totalPlatos,
  validarSalida,
} from "../src/motor/index.ts";
import type { ContextoValidacion, SalidaDirector } from "../src/motor/index.ts";

/** Contexto de una cafetería en Barranquilla: impone `tostado` y tiene ocho platos. */
function contextoCafeteria(): ContextoValidacion {
  return { sector: "cafeteria", platos: totalPlatos(cartaPorSector("cafeteria")) };
}

/** Una salida que pasa las catorce reglas; cada prueba rompe solo la suya. */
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

/** Reglas que dispara una salida (vacío = válida). */
function reglas(crudo: unknown, contexto: ContextoValidacion = contextoCafeteria()): number[] {
  return validarSalida(crudo, contexto).incumplimientos.map((fallo) => fallo.regla);
}

test("la salida completa pasa las catorce reglas y se devuelve normalizada", () => {
  const resultado = validarSalida(salidaValida(), contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.valido, true);
  assert.ok(resultado.salida !== null);
  assert.equal(resultado.salida.direccion, "tostado");
});

// 1. La dirección la impone el oficio.
test("regla 1: cambiar la dirección sin excepción escrita se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ direccion: "acero" })), [1]);
});

test("regla 1: excepción de 20–120 caracteres con el oficio negocio-local sí pasa", () => {
  const contexto: ContextoValidacion = { sector: "negocio-local", platos: 8 };
  const salida = salidaValida({
    direccion: "acero",
    fotos: archivosPorDefecto("negocio-local"),
    excepcion: "El taller pide gris de máquina, no el tostado de la tabla.",
  });
  const resultado = validarSalida(salida, contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.salida?.excepcion, "El taller pide gris de máquina, no el tostado de la tabla.");
});

test("regla 1: excepción corta se rechaza", () => {
  const contexto: ContextoValidacion = { sector: "negocio-local", platos: 8 };
  const salida = salidaValida({
    direccion: "acero",
    fotos: archivosPorDefecto("negocio-local"),
    excepcion: "porque sí",
  });
  assert.deepEqual(reglas(salida, contexto), [1]);
});

test("regla 1: un oficio que no es negocio-local no puede cambiar la dirección ni con excepción", () => {
  const salida = salidaValida({
    direccion: "acero",
    excepcion: "El taller pide gris de máquina, no el tostado de la tabla.",
  });
  assert.deepEqual(reglas(salida), [1]);
});

test("regla 1: una dirección que no está en la tabla se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ direccion: "morado" as SalidaDirector["direccion"] })), [1]);
});

// 2. Tres colores `#RRGGBB`, normalizados a mayúsculas.
test("regla 2: un color que no es #RRGGBB se rechaza", () => {
  const salida = salidaValida({ paleta: { ...paletaDe("tostado"), papel: "#F6F1E" } });
  assert.deepEqual(reglas(salida), [2]);
});

test("regla 2: los colores en minúsculas se normalizan a mayúsculas", () => {
  const salida = salidaValida({
    paleta: { papel: "#f6f1e8", tinta: "#16120f", acento: "#a24d22" },
  });
  const resultado = validarSalida(salida, contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.deepEqual(resultado.salida?.paleta, paletaDe("tostado"));
});

// 3. Contraste papel↔tinta ≥ 7.0 (AAA).
test("regla 3: el contraste justo en 7.0 acepta y 6.9 rechaza", () => {
  const justo = salidaValida({ paleta: { papel: "#FFFFFF", tinta: "#585858", acento: "#A24D22" } });
  assert.ok(contraste("#FFFFFF", "#585858") >= 7, "el par de prueba pasa de 7.0");
  assert.deepEqual(reglas(justo), []);

  const falto = salidaValida({ paleta: { papel: "#FFFFFF", tinta: "#5A5A5A", acento: "#A24D22" } });
  assert.ok(contraste("#FFFFFF", "#5A5A5A").toFixed(1) === "6.9", "el par de prueba ronda 6.9");
  assert.ok(contraste("#FFFFFF", "#5A5A5A") < 7, "el par de prueba no llega a 7.0");
  assert.deepEqual(reglas(falto), [3]);
});

// 4. Acento legible sobre el papel y distinto de papel y tinta.
test("regla 4: un acento que no se ve sobre el papel se rechaza", () => {
  const salida = salidaValida({ paleta: { ...paletaDe("tostado"), acento: "#C7F04A" } });
  assert.ok(contraste("#C7F04A", "#F6F1E8") < 3.2);
  assert.deepEqual(reglas(salida), [4]);
});

test("regla 4: un acento igual al papel se rechaza por indistinguible", () => {
  const salida = salidaValida({ paleta: { ...paletaDe("tostado"), acento: "#F6F1E8" } });
  const fallos = validarSalida(salida, contextoCafeteria()).incumplimientos;
  assert.ok(fallos.some((fallo) => fallo.regla === 4 && fallo.motivo.includes("indistinguible")));
});

// 5. El morado se prohíbe por rango de color.
test("regla 5: el morado #7C5CFF se rechaza", () => {
  const salida = salidaValida({ paleta: { ...paletaDe("tostado"), acento: "#7C5CFF" } });
  const { h, s } = matizHsl("#7C5CFF");
  assert.ok(h >= 250 && h <= 320 && s >= 0.35, `matiz ${h} saturación ${s}`);
  assert.deepEqual(reglas(salida), [5]);
});

test("regla 5: un color del mismo rango con saturación baja no es el morado prohibido", () => {
  const { h, s } = matizHsl("#4A4358");
  assert.ok(h >= 250 && h <= 320 && s < 0.35, `matiz ${h} saturación ${s}`);
  const salida = salidaValida({ paleta: { ...paletaDe("tostado"), acento: "#4A4358" } });
  assert.deepEqual(reglas(salida), []);
});

// 6. Titular.
test("regla 6: un titular de 23 caracteres se rechaza", () => {
  const salida = salidaValida({ titular: "Café tostado en la Sierra Nevada".slice(0, 23) });
  assert.equal(salida.titular.length, 23);
  assert.deepEqual(reglas(salida), [6]);
});

// 6. Titular. El recorte solo corta en un cierre de frase y un titular no termina en
// punto, así que el que se pasa se reescribe: nunca se pinta medio titular.
test("regla 6: un titular de 69 caracteres se rechaza en vez de pintarse a mitad de frase", () => {
  const largo = "Café ".repeat(20).slice(0, 69);
  assert.equal(largo.length, 69);
  assert.deepEqual(reglas(salidaValida({ titular: largo })), [6], "sin cierre donde cortar, el titular cae");

  const excesivo = "Café ".repeat(20).slice(0, 90);
  assert.equal(excesivo.length, 90);
  assert.deepEqual(reglas(salidaValida({ titular: excesivo })), [6], "90 pasa del 15 % y cae");
});

test("regla 6: un titular que termina en punto se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ titular: "Café tostado en la Sierra, servido con calma." })), [6]);
});

test("regla 6: «soluciones integrales» en el titular se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ titular: "Nuestras soluciones integrales para tu negocio" })), [6]);
});

// 7. Entradilla. La de 39 sigue corta; la de 161 se recorta en su último punto.
test("regla 7: una entradilla de 39 y de 170 caracteres se rechazan", () => {
  const corta = "Abrimos a las seis y media. Tostamos los martes".slice(0, 39);
  assert.equal(corta.length, 39);
  assert.deepEqual(reglas(salidaValida({ entradilla: corta })), [7]);
  const larga = `${"Se muele al pedirlo ".repeat(10)}`.slice(0, 170);
  assert.equal(larga.length, 170);
  assert.deepEqual(reglas(salidaValida({ entradilla: larga })), [7]);
});

test("regla 7: una entradilla larga se recorta en el último punto, no a mitad de frase", () => {
  const entradilla =
    "Abrimos a las seis y media y tostamos los martes. El café se muele cuando lo pides y la barra es de mármol con el molino a la vista. Y la mesa es tuya sin prisa.";
  assert.equal(entradilla.length, 161);
  const resultado = validarSalida(salidaValida({ entradilla }), contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  const recortada = resultado.salida?.entradilla ?? "";
  assert.deepEqual(
    recortada,
    "Abrimos a las seis y media y tostamos los martes. El café se muele cuando lo pides y la barra es de mármol con el molino a la vista.",
    "el recorte deja las frases que caben, no un fragmento",
  );
  assert.equal(recortada.endsWith("."), true, "el recorte cierra la frase");
});

test("regla 7: sin un punto donde cortar, la entradilla larga se rechaza en vez de quedar a mitad", () => {
  const entradilla =
    "Se muele al pedirlo y la barra es de marmol con el molino a la vista para que cualquiera lo vea desde la puerta y no haya duda de nada nunca jamas";
  assert.equal(entradilla.length, 146);
  assert.deepEqual(reglas(salidaValida({ entradilla })), [7], "no hay fragmento terminado en palabra");
});

// 8. Párrafos.
test("regla 8: cero párrafos y cuatro párrafos se rechazan", () => {
  assert.deepEqual(reglas(salidaValida({ parrafos: [] })), [8]);
  const parrafo = salidaValida().parrafos[0] ?? "";
  assert.deepEqual(reglas(salidaValida({ parrafos: [parrafo, parrafo, parrafo, parrafo] })), [8]);
});

test("regla 8: un párrafo de 79 y de 300 caracteres se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ parrafos: ["B".repeat(79)] })), [8]);
  assert.deepEqual(reglas(salidaValida({ parrafos: ["B".repeat(300)] })), [8]);
});

test("regla 8: un párrafo de 270 se recorta al tope y la salida sigue en pie", () => {
  const parrafo = "La barra es de mármol y el molino está a la vista. ".repeat(6).slice(0, 270).trimEnd();
  assert.ok(parrafo.length > 260 && parrafo.length <= 299, `el párrafo mide ${parrafo.length}`);
  const resultado = validarSalida(salidaValida({ parrafos: [parrafo] }), contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  const recortado = resultado.salida?.parrafos[0] ?? "";
  assert.ok(recortado.length <= 260, `el párrafo recortado mide ${recortado.length}`);
  assert.equal(parrafo.startsWith(recortado), true, "el recorte no inventa texto");
  assert.equal(parrafo[recortado.length], " ", "el recorte parte por un espacio, no a mitad de palabra");
});

// 9. Gesto.
test("regla 9: un gesto que no está en el contrato se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ gesto: "diagonal" as SalidaDirector["gesto"] })), [9]);
});

// 10. Las tres fotos salen de las candidatas de su uso.
test("regla 10: la elección válida entra y las fotos se devuelven tal cual", () => {
  const fotos = {
    portada: "restaurante-portada.jpg",
    local: "cafeteria-local-2.jpg",
    detalle: "cafeteria-detalle-3.jpg",
  };
  const resultado = validarSalida(salidaValida({ fotos }), contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.deepEqual(resultado.salida?.fotos, fotos);
});

test("regla 10: una foto que no existe se rechaza", () => {
  assert.deepEqual(
    reglas(salidaValida({ fotos: { ...archivosPorDefecto("cafeteria"), portada: "hero-99.jpg" } })),
    [10],
  );
});

test("regla 10: una candidata de otro uso no vale como portada", () => {
  const salida = salidaValida({ fotos: { ...archivosPorDefecto("cafeteria"), portada: "gallery-02.jpg" } });
  const fallos = validarSalida(salida, contextoCafeteria()).incumplimientos;
  assert.deepEqual(fallos.map((fallo) => fallo.regla), [10]);
  assert.ok(fallos[0]?.motivo.includes("portada"), "el motivo dice de qué uso es la que falta");
});

test("regla 10: un oficio con banco no puede salir con la portada vacía", () => {
  const salida = salidaValida({ fotos: { ...archivosPorDefecto("cafeteria"), portada: "" } });
  assert.deepEqual(reglas(salida), [10]);
});

test("regla 10: sin banco, toda foto se rechaza", () => {
  const contexto: ContextoValidacion = { sector: "bienestar", platos: 0 };
  const salida = salidaValida({
    direccion: "sala",
    paleta: paletaDe("sala"),
    gesto: "partida",
    fotos: { portada: "hero-01.jpg", local: "gallery-02.jpg", detalle: "hero-03.jpg" },
  });
  assert.deepEqual(reglas(salida, contexto), [10, 10, 10]);
});

test("regla 10: sin banco, el gesto foto-completa se rechaza", () => {
  const contexto: ContextoValidacion = { sector: "bienestar", platos: 0 };
  const salida = salidaValida({
    direccion: "sala",
    paleta: paletaDe("sala"),
    gesto: "foto-completa",
    fotos: { portada: "", local: "", detalle: "" },
  });
  assert.deepEqual(reglas(salida, contexto), [10]);
});

test("regla 10: sin banco, tipográfica y sin foto es una salida válida", () => {
  const contexto: ContextoValidacion = { sector: "bienestar", platos: 0 };
  const salida = salidaValida({
    direccion: "sala",
    paleta: paletaDe("sala"),
    gesto: "tipografica",
    fotos: { portada: "", local: "", detalle: "" },
  });
  const resultado = validarSalida(salida, contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.valido, true);
  assert.deepEqual(resultado.salida?.fotos, { portada: "", local: "", detalle: "" });
});

test("regla 10: el gesto tipográfico no lleva foto de portada", () => {
  const salida = salidaValida({ gesto: "tipografica" });
  const fallos = validarSalida(salida, contextoCafeteria()).incumplimientos;
  assert.deepEqual(fallos.map((fallo) => fallo.regla), [10]);
  assert.ok(fallos[0]?.motivo.includes("tipografica"), "el motivo nombra el gesto");
});

// 10 bis. En una oferta no hay banco ni fotos: el material pide las tres vacías y
// la página pinta la portada en tipos, así que la regla no tiene nada que juzgar.
test("regla 10: en una oferta las fotos vacías pasan y la salida las deja en «»", () => {
  const contexto: ContextoValidacion = { sector: "negocio-local", platos: 0, arquetipo: "oferta" };
  const resultado = validarSalida(salidaValida({ gesto: "tipografica", fotos: { portada: "", local: "", detalle: "" } }), contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.deepEqual(resultado.salida?.fotos, { portada: "", local: "", detalle: "" });
});

test("regla 10: en una oferta un nombre de foto inventado también pasa, porque no se pinta", () => {
  const contexto: ContextoValidacion = { sector: "negocio-local", platos: 0, arquetipo: "oferta" };
  const inventadas = { portada: "hero-01.jpg", local: "gallery-02.jpg", detalle: "hero-03.jpg" };
  const resultado = validarSalida(salidaValida({ gesto: "partida", fotos: inventadas }), contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.deepEqual(
    resultado.salida?.fotos,
    { portada: "", local: "", detalle: "" },
    "la oferta sale sin fotos: lo que dijera el modelo no llega a la página",
  );
});

// 11. Secciones.
test("regla 11: secciones repetidas se rechazan", () => {
  assert.deepEqual(reglas(salidaValida({ secciones: ["portada", "portada", "local", "horario"] })), [11]);
});

test("regla 11: menos de cuatro secciones se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ secciones: ["portada", "local", "horario"] })), [11]);
});

test("regla 11: una sección que no está en la anatomía se rechaza", () => {
  assert.deepEqual(
    reglas(
      salidaValida({
        secciones: ["portada", "barra", "local", "horario", "precios" as SalidaDirector["secciones"][number]],
      }),
    ),
    [11],
  );
});

test("regla 11: el orden lo pone el motor, no el modelo", () => {
  const salida = salidaValida({ secciones: ["horario", "portada", "local", "barra"] });
  const resultado = validarSalida(salida, contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.deepEqual(resultado.salida?.secciones, ["portada", "barra", "local", "horario"]);
});

// 12. Defensa.
test("regla 12: una defensa corta se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ defensa: "Es bonita." })), [12]);
});

test("regla 12: «profesional» en la defensa se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ defensa: "Una página profesional para el barrio entero." })), [12]);
});

test("regla 12: una defensa de 150 se recorta al tope y no cae", () => {
  const defensa = "El molino a la vista no se copia de otra cafetería del barrio. ".repeat(4).slice(0, 150).trimEnd();
  assert.ok(defensa.length > 140 && defensa.length <= 161, `la defensa mide ${defensa.length}`);
  const resultado = validarSalida(salidaValida({ defensa }), contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  const recortada = resultado.salida?.defensa ?? "";
  assert.ok(recortada.length <= 140, `la defensa recortada mide ${recortada.length}`);
  assert.equal(defensa.startsWith(recortada), true, "el recorte no inventa texto");
  assert.equal(defensa[recortada.length], " ", "el recorte parte por un espacio, no a mitad de palabra");
});

test("regla 12: una defensa de 173 se acepta y se recorta a ≤140 en el punto", () => {
  // Lo que llegó de producción: 173 caracteres, con un punto en el 103.
  const defensa =
    "El molino a la vista no se copia de otra cafetería del barrio porque el tueste se hace aquí cada semana. Y la taza que llega a la mesa se muele al pedirla, no antes de que e";
  assert.equal(defensa.length, 173);
  const resultado = validarSalida(salidaValida({ defensa }), contextoCafeteria());
  assert.deepEqual(resultado.incumplimientos, []);
  const recortada = resultado.salida?.defensa ?? "";
  assert.ok(recortada.length <= 140, `la defensa recortada mide ${recortada.length}`);
  assert.equal(recortada.endsWith("."), true, `la defensa recortada tiene que cerrar frase: «${recortada}»`);
  assert.equal(defensa.startsWith(recortada), true, "el recorte no inventa texto");
});

test("regla 12: una defensa de 173 sin punto donde cortar se rechaza", () => {
  const sinCierre =
    "El molino a la vista no se copia de otra cafetería del barrio porque el tueste se hace aquí cada semana y la taza que llega a la mesa se muele al pedirla, nunca antes de que";
  assert.equal(sinCierre.length, 173);
  assert.equal(/[.!?]/.test(sinCierre), false, "la defensa de prueba no lleva ningún cierre");
  assert.deepEqual(reglas(salidaValida({ defensa: sinCierre })), [12]);
});

test("regla 12: por encima de 220 se rechaza sin recortar", () => {
  const excesiva = "El molino a la vista no se copia de otra cafetería del barrio. ".repeat(5).slice(0, 221);
  assert.equal(excesiva.length, 221);
  assert.deepEqual(reglas(salidaValida({ defensa: excesiva })), [12]);
});

// 13. Sin marcadores de relleno.
test("regla 13: lorem, {{ y [ en cualquier texto se rechazan", () => {
  assert.deepEqual(reglas(salidaValida({ titular: "Lorem ipsum dolor sit amet del café" })), [13]);
  assert.deepEqual(reglas(salidaValida({ entradilla: "Abrimos a las seis y media {{titulo}} y tostamos los martes" })), [13]);
  assert.deepEqual(
    reglas(
      salidaValida({
        parrafos: ["El molino está a la vista [pendiente] y el café se muele al pedirlo, nunca antes."],
      }),
    ),
    [13],
  );
});

// 14. Columnas de la carta.
test("regla 14: tres columnas con ocho platos se aceptan y con dos platos se rechazan", () => {
  assert.deepEqual(reglas(salidaValida({ columnas: 3 })), []);
  const contexto: ContextoValidacion = { sector: "cafeteria", platos: 2 };
  const fallos = validarSalida(salidaValida({ columnas: 3 }), contexto).incumplimientos;
  assert.deepEqual(fallos.map((fallo) => fallo.regla), [14]);
  assert.ok(fallos[0]?.motivo.includes("seis platos"), "el motivo dice cuántos platos pide");
});

test("regla 14: dos columnas caben con cualquier carta, incluso sin platos", () => {
  const contexto: ContextoValidacion = { sector: "cafeteria", platos: 0 };
  const resultado = validarSalida(salidaValida({ columnas: 2 }), contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.salida?.columnas, 2);
});

test("regla 14: una retícula que no es 2 ni 3 se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ columnas: 4 as SalidaDirector["columnas"] })), [14]);
  assert.deepEqual(reglas(salidaValida({ columnas: "3" as unknown as SalidaDirector["columnas"] })), [14]);
});

// 15. El titular no nombra lo que su hueco tiene prohibido.
test("regla 15: un titular con el oficio prohibido se rechaza", () => {
  const contexto: ContextoValidacion = { ...contextoCafeteria(), prohibido: ["cafeteria"] };
  const salida = salidaValida({ titular: "Café tostado en la Sierra, servido por una cafetería" });
  assert.deepEqual(reglas(salida, contexto), [15]);
});

test("regla 15: el mismo titular sin el término prohibido pasa", () => {
  const contexto: ContextoValidacion = { ...contextoCafeteria(), prohibido: ["cafeteria"] };
  const salida = salidaValida({ titular: "Café tostado en la Sierra, servido sin prisa" });
  assert.deepEqual(reglas(salida, contexto), []);
});

test("regla 15: la ciudad prohibida se reconoce con mayúsculas y sin acentos", () => {
  const pereira: ContextoValidacion = { ...contextoCafeteria(), prohibido: ["pereira"] };
  assert.deepEqual(
    reglas(salidaValida({ titular: "Ruedas armadas a mano en Pereira, radio a radio" }), pereira),
    [15],
  );
  const medellin: ContextoValidacion = { ...contextoCafeteria(), prohibido: ["medellin"] };
  assert.deepEqual(
    reglas(salidaValida({ titular: "Ruedas armadas a mano en Medellín, radio a radio" }), medellin),
    [15],
  );
});

test("regla 15: se compara por palabras completas, no por subcadena", () => {
  const contexto: ContextoValidacion = { ...contextoCafeteria(), prohibido: ["sal"] };
  const dentro = salidaValida({ titular: "El salón de la esquina huele a café tostado" });
  assert.deepEqual(reglas(dentro, contexto), [], "«sal» está dentro de «salón» y no debe disparar");
  const suelto = salidaValida({ titular: "Sal marina y café tostado en la Sierra" });
  assert.deepEqual(reglas(suelto, contexto), [15], "«sal» suelta sí es el término prohibido");
});

test("sin términos prohibidos en el contexto la regla 15 no se dispara", () => {
  assert.deepEqual(reglas(salidaValida()), []);
  assert.deepEqual(reglas(salidaValida(), { ...contextoCafeteria(), prohibido: [] }), []);
  assert.deepEqual(reglas(salidaValida(), { ...contextoCafeteria(), prohibido: [""] }), []);
});

test("terminosProhibidos resuelve oficio y ciudad normalizados y no el horario", () => {
  assert.deepEqual(terminosProhibidos({ oficio: true, ciudad: true }, "Cafetería", "Bogotá"), [
    "cafeteria",
    "bogota",
  ]);
  assert.deepEqual(terminosProhibidos({ ciudad: true, horario: true }, "Cafetería", "Bogotá"), ["bogota"]);
  assert.deepEqual(terminosProhibidos({ oficio: true }, "Cafetería", "Bogotá"), ["cafeteria"]);
  assert.deepEqual(terminosProhibidos({}, "Cafetería", "Bogotá"), []);
  assert.deepEqual(terminosProhibidos({ oficio: true }, "", "Bogotá"), [], "un término vacío no prohíbe nada");
});

test("la ciudad genérica no se prohíbe: la frase no nombró ninguna", () => {
  assert.deepEqual(
    terminosProhibidos({ ciudad: true }, "Barbería", "Colombia"),
    [],
    "«Colombia» es el relleno de ciudadDe, no una ciudad que dijera el cliente",
  );
  assert.deepEqual(
    terminosProhibidos({ oficio: true, ciudad: true }, "Barbería", "colombia"),
    ["barberia"],
    "el oficio sí se sigue prohibiendo",
  );
  assert.deepEqual(
    terminosProhibidos({ ciudad: true }, "Barbería", "Manizales"),
    ["manizales"],
    "una ciudad de verdad sí se prohíbe",
  );
});

test("regla 15: con ciudad genérica, el titular puede nombrar «Colombia»", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: terminosProhibidos({ ciudad: true }, "cafetería", "Colombia"),
  };
  const salida = salidaValida({ titular: "Café tostado en la Sierra, servido en Colombia" });
  assert.deepEqual(reglas(salida, contexto), [], "se rechazó por una ciudad que el cliente no dijo");
});

// 15 bis. El nombre propio del negocio queda exento: «Barbería El Cóndor» es un
// nombre, no una mención del oficio.
test("regla 15: el nombre del negocio que lleva el oficio no cuenta como oficio", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: ["barberia"],
    nombre: "Barbería El Cóndor",
  };
  const salida = salidaValida({ titular: "Barbería El Cóndor, de martes a sábado" });
  assert.deepEqual(reglas(salida, contexto), [], "el nombre propio no es una mención del oficio");
});

test("regla 15: con el nombre exento, un oficio fuera del nombre se sigue rechazando", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: ["barberia"],
    nombre: "Barbería El Cóndor",
  };
  assert.deepEqual(
    reglas(salidaValida({ titular: "Una barbería de barrio, de martes a sábado" }), contexto),
    [15],
    "el titular nombra el oficio por su cuenta",
  );
  assert.deepEqual(
    reglas(salidaValida({ titular: "Barbería El Cóndor, una barbería de barrio" }), contexto),
    [15],
    "quitar el nombre no tapa la mención que queda fuera",
  );
});

test("regla 15: un nombre que no lleva el oficio no exime la mención del oficio", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: ["barberia"],
    nombre: "El Cóndor",
  };
  assert.deepEqual(
    reglas(salidaValida({ titular: "El Cóndor, barbería de martes a sábado" }), contexto),
    [15],
  );
});

test("regla 15: la exención es del nombre entero, no de una palabra suelta", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: ["barberia"],
    nombre: "Barbería El Cóndor",
  };
  assert.deepEqual(
    reglas(salidaValida({ titular: "Barbería, de martes a sábado" }), contexto),
    [15],
    "«barbería» a secas no es «Barbería El Cóndor»",
  );
});

test("regla 15: el nombre se reconoce sin tildes y en minúsculas", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: ["barberia"],
    nombre: "barberia el condor",
  };
  assert.deepEqual(reglas(salidaValida({ titular: "Barbería El Cóndor, de martes a sábado" }), contexto), []);
});

test("regla 15: un titular que solo es el nombre no incumple por este motivo", () => {
  const contexto: ContextoValidacion = {
    ...contextoCafeteria(),
    prohibido: ["barberia"],
    nombre: "Barbería El Cóndor de la Sierra",
  };
  assert.deepEqual(reglas(salidaValida({ titular: "Barbería El Cóndor de la Sierra" }), contexto), []);
});

test("entradas hostiles no rompen la validación: siempre rechazan con motivo", () => {
  const hostiles: unknown[] = [
    {},
    [],
    0,
    null,
    undefined,
    true,
    "texto",
    { paleta: null, secciones: null, parrafos: null, titular: 1, entradilla: 2, defensa: 3, gesto: 4, fotos: 5, columnas: 6, direccion: 6 },
    { paleta: { papel: "#FFFFFF", tinta: "#000000", acento: "#000000" }, secciones: [1, 2, 3], parrafos: [{}, null, 3] },
    { paleta: { papel: "#F6F1E8", tinta: "#16120F", acento: "#A24D22" }, secciones: Array(500).fill("portada") },
    {
      direccion: "tostado",
      paleta: paletaDe("tostado"),
      titular: "x".repeat(100_000),
      entradilla: "y".repeat(100_000),
      parrafos: ["z".repeat(200_000)],
      gesto: "partida",
      fotos: { portada: ["hero-01.jpg"], local: {}, detalle: 3 },
      columnas: 3.5,
      secciones: ["portada", "barra", "local", "horario"],
      defensa: "d".repeat(50_000),
    },
  ];
  for (const caso of hostiles) {
    const resultado = validarSalida(caso, contextoCafeteria());
    assert.equal(resultado.valido, false);
    assert.ok(resultado.incumplimientos.length > 0, "todo rechazo dice por qué");
    assert.equal(resultado.salida, null);
  }
});

test("una respuesta que no es un objeto se rechaza con la regla 0", () => {
  assert.deepEqual(reglas("no soy un objeto"), [0]);
  assert.deepEqual(reglas(null), [0]);
});

test("los incumplimientos se acumulan: no se negocia solo el primero", () => {
  const salida = salidaValida({ direccion: "acero", gesto: "diagonal" as SalidaDirector["gesto"] });
  const numeros = reglas(salida);
  assert.ok(numeros.includes(1) && numeros.includes(9));
});

// Cálculo a mano del contraste y del matiz: sin librerías.
test("contraste WCAG: negro sobre blanco da 21 y un color consigo mismo, 1", () => {
  assert.equal(Number(contraste("#000000", "#FFFFFF").toFixed(2)), 21);
  assert.equal(Number(contraste("#A24D22", "#A24D22").toFixed(2)), 1);
  assert.equal(luminancia("#FFFFFF"), 1);
  assert.equal(luminancia("#000000"), 0);
});

test("matiz HSL a mano: rojo 0°, verde 120°, azul 240°", () => {
  assert.equal(Math.round(matizHsl("#FF0000").h), 0);
  assert.equal(Math.round(matizHsl("#00FF00").h), 120);
  assert.equal(Math.round(matizHsl("#0000FF").h), 240);
  assert.equal(Math.round(matizHsl("#7C5CFF").h), 252);
  assert.equal(matizHsl("#808080").s, 0);
});

test("rgbDe y distanciaRgb: el mismo color está a distancia 0", () => {
  assert.deepEqual(rgbDe("#A24D22"), [162, 77, 34]);
  assert.equal(rgbDe("#A24D2"), null);
  assert.equal(distanciaRgb("#FFFFFF", "#FFFFFF"), 0);
  assert.ok(distanciaRgb("#000000", "#FFFFFF") > 24);
});

test("la dirección que impone el oficio es la de direccionPara, y nombreDeArchivo la parte el src", () => {
  assert.equal(direccionPara("cafeteria").id, "tostado");
  assert.equal(nombreDeArchivo("/fotos/hero-01.jpg"), "hero-01.jpg");
  assert.deepEqual(paletaDe("acero"), {
    papel: DIRECCIONES.acero.papel,
    tinta: DIRECCIONES.acero.tinta,
    acento: DIRECCIONES.acero.acento,
  });
});

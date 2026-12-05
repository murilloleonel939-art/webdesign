// Pruebas de las reglas 1–13 de docs/DIRECTOR.md, con el caso límite de cada una.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DIRECCIONES,
  contraste,
  direccionPara,
  distanciaRgb,
  elegirFotos,
  luminancia,
  matizHsl,
  nombreDeArchivo,
  paletaDe,
  rgbDe,
  validarSalida,
} from "../src/motor/index.ts";
import type { ContextoValidacion } from "../src/motor/index.ts";
import type { SalidaDirector } from "../src/motor/index.ts";

/** Contexto de una cafetería en Barranquilla: impone `tostado` y tiene tres fotos. */
function contextoCafeteria(): ContextoValidacion {
  return { sector: "cafeteria", fotos: elegirFotos("cafeteria", DIRECCIONES.tostado) };
}

/** Una salida que pasa las trece reglas; cada prueba rompe solo la suya. */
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
    fotoPortada: "hero-01.jpg",
    secciones: ["portada", "barra", "local", "horario"],
    defensa: "El molino a la vista no se copia de otra cafetería del barrio.",
  };
  return { ...base, ...cambios };
}

/** Reglas que dispara una salida (vacío = válida). */
function reglas(crudo: unknown, contexto: ContextoValidacion = contextoCafeteria()): number[] {
  return validarSalida(crudo, contexto).incumplimientos.map((fallo) => fallo.regla);
}

test("la salida completa pasa las trece reglas y se devuelve normalizada", () => {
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
  const contexto: ContextoValidacion = { sector: "negocio-local", fotos: contextoCafeteria().fotos };
  const salida = salidaValida({
    direccion: "acero",
    excepcion: "El taller pide gris de máquina, no el tostado de la tabla.",
  });
  const resultado = validarSalida(salida, contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.salida?.excepcion, "El taller pide gris de máquina, no el tostado de la tabla.");
});

test("regla 1: excepción corta se rechaza", () => {
  const contexto: ContextoValidacion = { sector: "negocio-local", fotos: contextoCafeteria().fotos };
  const salida = salidaValida({ direccion: "acero", excepcion: "porque sí" });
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

test("regla 6: un titular de 69 caracteres se rechaza", () => {
  const salida = salidaValida({ titular: "Café ".repeat(20).slice(0, 69) });
  assert.equal(salida.titular.length, 69);
  assert.deepEqual(reglas(salida), [6]);
});

test("regla 6: un titular que termina en punto se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ titular: "Café tostado en la Sierra, servido con calma." })), [6]);
});

test("regla 6: «soluciones integrales» en el titular se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ titular: "Nuestras soluciones integrales para tu negocio" })), [6]);
});

// 7. Entradilla.
test("regla 7: una entradilla de 39 y de 141 caracteres se rechazan", () => {
  const corta = "Abrimos a las seis y media. Tostamos los martes".slice(0, 39);
  assert.equal(corta.length, 39);
  assert.deepEqual(reglas(salidaValida({ entradilla: corta })), [7]);
  assert.deepEqual(reglas(salidaValida({ entradilla: "A".repeat(141) })), [7]);
});

// 8. Párrafos.
test("regla 8: cero párrafos y cuatro párrafos se rechazan", () => {
  assert.deepEqual(reglas(salidaValida({ parrafos: [] })), [8]);
  const parrafo = salidaValida().parrafos[0] ?? "";
  assert.deepEqual(reglas(salidaValida({ parrafos: [parrafo, parrafo, parrafo, parrafo] })), [8]);
});

test("regla 8: un párrafo de 79 y de 261 caracteres se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ parrafos: ["B".repeat(79)] })), [8]);
  assert.deepEqual(reglas(salidaValida({ parrafos: ["B".repeat(261)] })), [8]);
});

// 9. Gesto.
test("regla 9: un gesto que no está en el contrato se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ gesto: "diagonal" as SalidaDirector["gesto"] })), [9]);
});

// 10. La foto de portada existe.
test("regla 10: una foto que no existe se rechaza", () => {
  assert.deepEqual(reglas(salidaValida({ fotoPortada: "hero-99.jpg" })), [10]);
});

test("regla 10: sin fotos disponibles no hay portada posible", () => {
  const contexto: ContextoValidacion = { sector: "cafeteria", fotos: [] };
  assert.ok(reglas(salidaValida(), contexto).includes(10));
});

test("regla 10: un oficio con banco no puede salir sin fotoPortada", () => {
  assert.deepEqual(reglas(salidaValida({ fotoPortada: "" })), [10]);
});

test("regla 10: un oficio sin banco prohíbe la fotoPortada", () => {
  const contexto: ContextoValidacion = { sector: "bienestar", fotos: [] };
  const salida = salidaValida({
    direccion: "sala",
    paleta: paletaDe("sala"),
    gesto: "tipografica",
    fotoPortada: "hero-01.jpg",
  });
  assert.deepEqual(reglas(salida, contexto), [10]);
});

test("regla 10: sin banco, el gesto foto-completa se rechaza", () => {
  const contexto: ContextoValidacion = { sector: "bienestar", fotos: [] };
  const salida = salidaValida({
    direccion: "sala",
    paleta: paletaDe("sala"),
    gesto: "foto-completa",
    fotoPortada: "",
  });
  assert.deepEqual(reglas(salida, contexto), [10]);
});

test("regla 10: sin banco, tipográfica y sin foto es una salida válida", () => {
  const contexto: ContextoValidacion = { sector: "bienestar", fotos: [] };
  const salida = salidaValida({
    direccion: "sala",
    paleta: paletaDe("sala"),
    gesto: "tipografica",
    fotoPortada: "",
  });
  const resultado = validarSalida(salida, contexto);
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.valido, true);
  assert.equal(resultado.salida?.fotoPortada, "");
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

test("entradas hostiles no rompen la validación: siempre rechazan con motivo", () => {
  const hostiles: unknown[] = [
    {},
    [],
    0,
    null,
    undefined,
    true,
    "texto",
    { paleta: null, secciones: null, parrafos: null, titular: 1, entradilla: 2, defensa: 3, gesto: 4, fotoPortada: 5, direccion: 6 },
    { paleta: { papel: "#FFFFFF", tinta: "#000000", acento: "#000000" }, secciones: [1, 2, 3], parrafos: [{}, null, 3] },
    { paleta: { papel: "#F6F1E8", tinta: "#16120F", acento: "#A24D22" }, secciones: Array(500).fill("portada") },
    {
      direccion: "tostado",
      paleta: paletaDe("tostado"),
      titular: "x".repeat(100_000),
      entradilla: "y".repeat(100_000),
      parrafos: ["z".repeat(200_000)],
      gesto: "partida",
      fotoPortada: "hero-01.jpg",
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

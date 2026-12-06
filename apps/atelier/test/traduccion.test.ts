// El inglés de la página: una traducción del español ya terminado, en una sola
// llamada corta. Estas pruebas no tocan la red: el transporte es de mentira y
// contesta lo que se le diga según lo que se le pida.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ASIGNACIONES,
  TOLERANCIA_LONGITUD,
  construirPeticionTraduccion,
  crearPlan,
  crearPropuestas,
  entradaVacia,
  textosTraducibles,
  validarTextosEn,
} from "../src/motor/index.ts";
import type { EntradaNegocio, Plan, TextosEs, TransporteDirector } from "../src/motor/index.ts";

const CAFETERIA = "una cafetería en Barranquilla";
const LANDING = "quiero una landing page para vender páginas web";

/** Marca de la petición de traducción: el Director nunca la escribe. */
const MARCA = "traducir al inglés";

function cafeteria(): EntradaNegocio {
  return {
    ...entradaVacia(CAFETERIA),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [{ dia: "Lunes a jueves", horas: "6:30 — 20:00" }],
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  };
}

/** Texto en inglés de la misma longitud exacta que el español: 0 % de desvío. */
const RELLENO = "The bar opens early and the mill stays in sight for everyone";

function enLargo(es: string): string {
  const cuantos = [...es].length;
  let salida = "";
  while ([...salida].length < cuantos) salida += `${RELLENO} `;
  const recorte = salida.slice(0, cuantos);
  return recorte.endsWith(" ") ? `${recorte.slice(0, -1)}x` : recorte;
}

/** Un objeto con la forma del español, todo en «inglés» y sin desviarse de largo. */
type Ingles = Record<string, unknown>;

function inglesDe(textos: TextosEs): Ingles {
  const traducido: Ingles = {
    titular: enLargo(textos.titular),
    entradilla: enLargo(textos.entradilla),
    llamadaPrimaria: enLargo(textos.llamadaPrimaria),
    llamadaSecundaria: enLargo(textos.llamadaSecundaria),
    parrafos: textos.parrafos.map(enLargo),
    navegacion: textos.navegacion.map((enlace) => ({ etiqueta: enLargo(enlace.etiqueta) })),
    cartaTitulo: enLargo(textos.cartaTitulo),
    cartaNota: enLargo(textos.cartaNota),
    localTitulo: enLargo(textos.localTitulo),
    horarioTitulo: enLargo(textos.horarioTitulo),
    horarioNota: enLargo(textos.horarioNota),
    testimonioTitulo: enLargo(textos.testimonioTitulo),
    cierre: {
      titulo: enLargo(textos.cierre.titulo),
      texto: enLargo(textos.cierre.texto),
      accion: enLargo(textos.cierre.accion),
    },
    fotos: textos.fotos.map((foto) => ({ alt: foto.alt === "" ? "" : enLargo(foto.alt) })),
    metaTitulo: "Café Matamba, coffee roasted in the Sierra and ground to order",
    metaDescripcion:
      "A bar with the mill in sight, eighteen hours of cold brew and a door that opens at half past six.",
  };
  const oferta = textos.oferta;
  if (oferta !== undefined) {
    traducido.oferta = {
      tituloIncluye: enLargo(oferta.tituloIncluye),
      incluye: oferta.incluye.map(enLargo),
      rotuloPrecio: enLargo(oferta.rotuloPrecio),
      cifra: enLargo(oferta.cifra),
      condicion: enLargo(oferta.condicion),
      tituloObjeciones: enLargo(oferta.tituloObjeciones),
      objeciones: oferta.objeciones.map((objecion) => ({
        pregunta: enLargo(objecion.pregunta),
        respuesta: enLargo(objecion.respuesta),
      })),
    };
  }
  return traducido;
}

type Peticion = { sistema: string; usuario: string; maxSalida: number };

/**
 * Transporte de mentira: el Director contesta vacío (la página se queda la del
 * motor, que es estable) y la traducción contesta lo que diga `traduccion`.
 */
function transporteDe(
  traduccion: (textos: TextosEs) => string,
): { transporte: TransporteDirector; traducciones: string[] } {
  const traducciones: string[] = [];
  const transporte: TransporteDirector = {
    completo: (peticion: Peticion) => {
      if (!peticion.usuario.includes(MARCA)) return Promise.resolve("");
      traducciones.push(peticion.usuario);
      // El español viaja literal dentro de la petición: se recupera de ahí para
      // que la prueba traduzca el texto real del plan y no uno inventado.
      const original = JSON.parse(
        peticion.usuario.slice(
          peticion.usuario.indexOf("TEXTO EN ESPAÑOL") + "TEXTO EN ESPAÑOL".length,
          peticion.usuario.indexOf("CONTRATO DE SALIDA"),
        ),
      ) as TextosEs;
      return Promise.resolve(traduccion(original));
    },
  };
  return { transporte, traducciones };
}

/** Un plan en español sin inglés: la referencia de «cómo quedaría sin traducir». */
function planEnEspanol(entrada: EntradaNegocio): Plan {
  return crearPlan(entrada);
}

/** Recoge los avisos de `console.warn` para no ensuciar la salida de la suite. */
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

/** Solo los avisos de la traducción: el Director también avisa cuando no contesta. */
function deTraduccion(avisos: string[]): string[] {
  return avisos.filter((aviso) => aviso.includes("[traduccion]"));
}

test("el plan nace en español y solo lleva inglés si se le dio transporte", async () => {
  const sinTransporte = crearPlan(cafeteria());
  assert.equal(sinTransporte.idioma, "es");
  assert.equal(sinTransporte.en, undefined, "sin transporte no hay a quién preguntar");

  const { transporte } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const conTraduccion = await crearPlan(cafeteria(), { transporte });
  assert.equal(conTraduccion.idioma, "es", "el original sigue siendo el español");
  assert.notEqual(conTraduccion.en, undefined, "con transporte la página trae su inglés");
});

test("la traducción completa llega entera: todas las claves y la misma forma", async () => {
  const { transporte, traducciones } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const plan = await crearPlan(cafeteria(), { transporte });
  const en = plan.en;

  assert.notEqual(en, undefined, "una traducción completa no puede quedarse fuera");
  assert.equal(traducciones.length, 1, "el inglés es una sola llamada corta, no una por campo");
  assert.equal(en?.parrafos.length, plan.copy.localParrafos.length, "faltan párrafos");
  assert.equal(en?.navegacion.length, plan.copy.navegacion.length, "faltan etiquetas de navegación");
  assert.equal(en?.fotos.length, plan.fotos.length, "faltan alt de fotos");
  assert.equal(en?.oferta, undefined, "un negocio con puerta no gana bloque de oferta");
  assert.notEqual(en?.metaTitulo, "", "el <title> en inglés no puede venir vacío");
  assert.notEqual(en?.metaDescripcion, "", "la meta description no puede venir vacía");
});

test("una oferta traduce también su bloque: qué incluye, precio y objeciones", async () => {
  const { transporte } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const plan = await crearPlan(entradaVacia(LANDING), { transporte });
  const en = plan.en;
  const oferta = plan.oferta;

  assert.notEqual(oferta, undefined, "la oferta del motor trae su bloque de respaldo");
  assert.notEqual(en?.oferta, undefined, "la oferta sin bloque en inglés queda medio traducida");
  assert.equal(en?.oferta?.incluye.length, oferta?.incluye.length, "faltan líneas de «qué incluye»");
  assert.equal(en?.oferta?.objeciones.length, oferta?.objeciones.length, "faltan objeciones");
  assert.equal([...(en?.oferta?.cifra ?? "")].length, [...(oferta?.cifra ?? "")].length);
});

test("la petición pide traducir, no reescribir, y manda el español tal cual", async () => {
  const textos = textosTraducibles(planEnEspanol(cafeteria()));
  const peticion = construirPeticionTraduccion(textos);

  assert.ok(peticion.includes("Traduce, no reescribas"), "no se le prohíbe reescribir");
  assert.ok(peticion.includes("No añadas ni quites datos"), "no se le prohíbe inventar datos");
  assert.ok(
    peticion.includes("Conserva la longitud aproximada"),
    "no se le pide respetar la longitud",
  );
  const porcentaje = `un ${Math.round(TOLERANCIA_LONGITUD * 100)} %`;
  assert.ok(peticion.includes(porcentaje), `la tolerancia no dice cuánto es (${porcentaje})`);
  assert.ok(peticion.includes(textos.titular), "la petición no lleva el titular en español");
  assert.ok(peticion.includes(MARCA), "la marca de la petición cambió y las pruebas no la verían");
});

test("una traducción incompleta no se guarda: la página queda solo en español", async () => {
  const casos: { nombre: string; romper: (ingles: Ingles) => void; motivo: RegExp }[] = [
    { nombre: "sin metaTitulo", romper: (ingles) => delete ingles.metaTitulo, motivo: /metaTitulo/ },
    {
      nombre: "sin entradilla",
      romper: (ingles) => delete ingles.entradilla,
      motivo: /entradilla/,
    },
    {
      nombre: "con un párrafo de menos",
      romper: (ingles) => {
        (ingles.parrafos as string[]).pop();
      },
      motivo: /parrafos/,
    },
    {
      nombre: "con un alt de menos",
      romper: (ingles) => {
        (ingles.fotos as unknown[]).pop();
      },
      motivo: /fotos/,
    },
    {
      nombre: "sin cierre",
      romper: (ingles) => delete ingles.cierre,
      motivo: /cierre/,
    },
  ];

  for (const caso of casos) {
    const { transporte } = transporteDe((textos) => {
      const ingles = inglesDe(textos);
      caso.romper(ingles);
      return JSON.stringify(ingles);
    });
    let plan: Plan | undefined;
    const avisos = await conAvisos(async () => {
      plan = await crearPlan(cafeteria(), { transporte });
    });
    assert.equal(plan?.en, undefined, `${caso.nombre}: la página se quedó medio traducida`);
    assert.equal(plan?.idioma, "es", `${caso.nombre}: el español dejó de ser el original`);
    assert.deepEqual(plan, planEnEspanol(cafeteria()), `${caso.nombre}: cambió la página en español`);
    assert.ok(
      deTraduccion(avisos).some((aviso) => caso.motivo.test(aviso)),
      `${caso.nombre}: no se apuntó por qué se quedó sin inglés`,
    );
  }
});

test("una traducción que se pasa de largo o llega vacía tampoco se guarda", async () => {
  const casos: { nombre: string; romper: (ingles: Ingles) => void; motivo: RegExp }[] = [
    {
      nombre: "un titular un 40 % más largo",
      romper: (ingles) => {
        const largo = String(ingles.titular);
        ingles.titular = `${largo} y además una coletilla que nadie escribió`;
      },
      motivo: /titular/,
    },
    {
      nombre: "una entradilla vacía",
      romper: (ingles) => {
        ingles.entradilla = "   ";
      },
      motivo: /entradilla: está vacío/,
    },
    {
      nombre: "una respuesta sin JSON",
      romper: () => undefined,
      motivo: /objeto JSON/,
    },
  ];

  for (const caso of casos) {
    const sinJson = caso.nombre === "una respuesta sin JSON";
    const { transporte } = transporteDe((textos) => {
      if (sinJson) return "no es el objeto que pediste";
      const ingles = inglesDe(textos);
      caso.romper(ingles);
      return JSON.stringify(ingles);
    });
    const avisos = await conAvisos(async () => {
      const traducido = await crearPlan(cafeteria(), { transporte });
      assert.equal(traducido.en, undefined, `${caso.nombre}: se guardó una traducción inválida`);
      assert.deepEqual(traducido, planEnEspanol(cafeteria()), `${caso.nombre}: cambió el español`);
    });
    const suyos = deTraduccion(avisos);
    assert.equal(suyos.length, 1, `${caso.nombre}: no se apuntó el motivo`);
    assert.match(suyos[0] ?? "", caso.motivo, `${caso.nombre}: el motivo no dice qué rompió`);
  }
});

test("si el transporte revienta, la página sale igual y en español", async () => {
  const roto: TransporteDirector = {
    completo: (peticion: Peticion) => {
      if (!peticion.usuario.includes(MARCA)) return Promise.resolve("");
      throw new Error("el transporte ni siquiera devuelve una promesa");
    },
  };
  const avisos = await conAvisos(async () => {
    const plan = await crearPlan(cafeteria(), { transporte: roto });
    assert.equal(plan.en, undefined, "un transporte roto dejó un inglés a medias");
    assert.deepEqual(plan, planEnEspanol(cafeteria()), "la página en español cambió");
  });
  assert.equal(deTraduccion(avisos).length, 1, "el fallo de la traducción no se apuntó");
});

test("el inglés se valida por longitud con un 30 % de margen, ni más ni menos", () => {
  const original: TextosEs = {
    titular: "Café tostado", // 12 caracteres
    entradilla: "Abrimos temprano y molemos al pedir", // 37
    llamadaPrimaria: "Ver la carta",
    llamadaSecundaria: "Escríbenos",
    parrafos: ["Masa madre y molino a la vista"],
    navegacion: [{ etiqueta: "La barra" }],
    cartaTitulo: "La barra",
    cartaNota: "Precios en pesos. IVA incluido.",
    localTitulo: "El local",
    horarioTitulo: "Horario y sitio",
    horarioNota: "Ven temprano los sábados.",
    testimonioTitulo: "Lo que dice la gente",
    cierre: { titulo: "Ven al barrio", texto: "La puerta está abierta", accion: "Escríbenos" },
    fotos: [{ alt: "La barra de mármol" }],
  };
  // La traducción buena se arma con la misma forma y sin desviarse un carácter:
  // lo que este test mide es el margen de longitud del titular, no el texto.
  const base: Ingles = inglesDe(original);

  const justa = validarTextosEn(JSON.stringify(base), original);
  assert.equal(justa.motivo, null, `una traducción correcta se rechazó: ${justa.motivo}`);
  assert.notEqual(justa.textos, null);

  // Sobre diez caracteres, trece es exactamente un 30 % más: entra. Catorce es un
  // 40 % y no entra; seis es un 40 % menos y tampoco.
  const diez = "x".repeat(10);
  const alLimite = validarTextosEn(JSON.stringify({ ...base, titular: "y".repeat(13) }), {
    ...original,
    titular: diez,
  });
  assert.equal(alLimite.motivo, null, "un 30 % justo de diferencia se rechazó");

  const pasada = validarTextosEn(JSON.stringify({ ...base, titular: "y".repeat(14) }), {
    ...original,
    titular: diez,
  });
  assert.equal(pasada.textos, null, "un 40 % de diferencia se coló como traducción");
  assert.match(pasada.motivo ?? "", /titular/, "el motivo no dice qué campo se pasó");

  const corta = validarTextosEn(JSON.stringify({ ...base, titular: "y".repeat(6) }), {
    ...original,
    titular: diez,
  });
  assert.equal(corta.textos, null, "media frase también es desviarse de la longitud");
});

test("la navegación traduce la etiqueta y no el ancla", async () => {
  const { transporte } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const plan = await crearPlan(cafeteria(), { transporte });
  const etiquetas = plan.en?.navegacion ?? [];

  assert.equal(etiquetas.length, plan.copy.navegacion.length);
  for (const [indice, enlace] of etiquetas.entries()) {
    assert.equal(Object.keys(enlace).join(","), "etiqueta", "el inglés arrastra el ancla en español");
    assert.notEqual(enlace.etiqueta, plan.copy.navegacion[indice]?.etiqueta, "no se tradujo");
  }
});

test("la tanda traduce cada propuesta sobre su copy definitivo, no sobre el del motor", async () => {
  const { transporte, traducciones } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const propuestas = await crearPropuestas(cafeteria(), transporte, ASIGNACIONES);

  assert.equal(traducciones.length, 3, "una traducción por propuesta, no una por tanda");
  for (const propuesta of propuestas) {
    assert.equal(propuesta.plan.idioma, "es");
    assert.notEqual(propuesta.plan.en, undefined, "una propuesta se quedó sin inglés");
    // El inglés es del titular que se pinta, no de otro: el hueco ya lo cambió.
    assert.equal([...(propuesta.plan.en?.titular ?? "")].length, [...propuesta.plan.copy.titular].length);
  }
  // Cada hueco escribe un titular distinto y su inglés no se repite.
  const titulares = propuestas.map((propuesta) => propuesta.plan.en?.titular ?? "");
  assert.equal(new Set(titulares).size, 3, "las tres propuestas comparten el mismo inglés");
});

test("una tanda sin traducción no deja ninguna propuesta medio en inglés", async () => {
  const roto: TransporteDirector = {
    completo: () => Promise.resolve(""),
  };
  const avisos = await conAvisos(async () => {
    const tanda = await crearPropuestas(cafeteria(), roto, ASIGNACIONES);
    for (const propuesta of tanda) {
      assert.equal(propuesta.plan.en, undefined, "se guardó un inglés que no existe");
      assert.equal(propuesta.plan.idioma, "es");
    }
  });
  assert.equal(deTraduccion(avisos).length, 3, "no se apuntó por qué las tres se quedaron sin inglés");
});

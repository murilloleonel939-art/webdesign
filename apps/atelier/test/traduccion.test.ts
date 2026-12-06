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
  planEnIdioma,
  textosTraducibles,
  textoNoPublicable,
  topeDe,
  validarTextosEn,
} from "../src/motor/index.ts";
import type { Carta, EntradaNegocio, Plan, TextosEs, TransporteDirector } from "../src/motor/index.ts";
import { UMBRAL_PROPORCION } from "../src/motor/traduccion.ts";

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

/** Una carta de dos familias con tres platos cada una, con precios distintos. */
const CARTA_ES: Carta = {
  familias: [
    {
      nombre: "Del horno",
      platos: [
        { nombre: "Pan campesino", descripcion: "Masa madre, 900 g", precio: 12000 },
        { nombre: "Pan de yuca", descripcion: "Recién horneado", precio: 3000 },
        { nombre: "Croissant", descripcion: "De mantequilla", precio: 8000 },
      ],
    },
    {
      nombre: "Dulce",
      platos: [
        { nombre: "Torta de zanahoria", descripcion: "Porción", precio: 7000 },
        { nombre: "Buñuelo", descripcion: "Con queso costeño", precio: 2500 },
        { nombre: "Flan de panela", descripcion: "Con crema", precio: null },
      ],
    },
  ],
};

/** La misma cafetería con la carta de dos familias y su testimonio. */
function conCarta(): EntradaNegocio {
  return {
    ...cafeteria(),
    carta: CARTA_ES,
    testimonio: { texto: "El pan más honesto del centro.", autor: "Laura M." },
  };
}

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
    carta: {
      familias: textos.carta.familias.map((familia) => ({
        nombre: enLargo(familia.nombre),
        platos: familia.platos.map((plato) => ({
          nombre: enLargo(plato.nombre),
          descripcion: plato.descripcion === "" ? "" : enLargo(plato.descripcion),
        })),
      })),
    },
    localTitulo: enLargo(textos.localTitulo),
    horarioTitulo: enLargo(textos.horarioTitulo),
    horarioNota: enLargo(textos.horarioNota),
    testimonioTitulo: enLargo(textos.testimonioTitulo),
    testimonio:
      textos.testimonio === null
        ? null
        : { texto: enLargo(textos.testimonio.texto) },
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
  // La cifra no viaja al traductor ni vuelve de él: es un dato, no texto.
  assert.equal(
    Object.hasOwn(en?.oferta ?? {}, "cifra"),
    false,
    "el inglés de la oferta lleva una cifra, y no debería",
  );

  // Con una cifra de verdad: no se le manda al traductor y no se reformatea.
  const conCifra: Plan = { ...plan, oferta: { ...oferta!, cifra: "2.400.000 COP" } };
  const peticion = construirPeticionTraduccion(textosTraducibles(conCifra));
  assert.equal(
    peticion.includes("2.400.000 COP"),
    false,
    "la petición le manda la cifra al traductor",
  );
  // Y la página inglesa la enseña tal cual la escribió el cliente, sin reformatear.
  assert.equal(
    planEnIdioma(conCifra, "en").oferta?.cifra,
    "2.400.000 COP",
    "la cifra cambió al pasar la oferta al inglés",
  );
});

test("la petición pide traducir, no reescribir, y manda el español tal cual", async () => {
  const textos = textosTraducibles(planEnEspanol(cafeteria()));
  const peticion = construirPeticionTraduccion(textos);

  assert.ok(peticion.includes("Traduce, no reescribas"), "no se le prohíbe reescribir");
  assert.ok(
    peticion.includes("Traduce el sentido, no las palabras"),
    "no se le da la regla de modismos",
  );
  assert.ok(
    peticion.includes("Se entra a las ocho y se sale con la boca cerrada"),
    "la regla de modismos no lleva el ejemplo real",
  );
  assert.ok(peticion.includes("No añadas ni quites datos"), "no se le prohíbe inventar datos");
  assert.ok(
    peticion.includes("Conserva la longitud aproximada"),
    "no se le pide respetar la longitud",
  );
  const porcentaje = `un ${Math.round(TOLERANCIA_LONGITUD * 100)} %`;
  assert.ok(peticion.includes(porcentaje), `la tolerancia no dice cuánto es (${porcentaje})`);
  assert.ok(peticion.includes(textos.titular), "la petición no lleva el titular en español");
  // El autor del testimonio no viaja: es un nombre propio y no se le pide al traductor.
  assert.equal(/autor/i.test(peticion), false, "la petición le pide al traductor el autor del testimonio");
  assert.equal(peticion.includes("Laura M."), false, "la petición manda el nombre del autor");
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
    carta: {
      familias: [
        { nombre: "Del horno", platos: [{ nombre: "Pan de bono", descripcion: "Con queso" }] },
      ],
    },
    localTitulo: "El local",
    horarioTitulo: "Horario y sitio",
    horarioNota: "Ven temprano los sábados.",
    testimonioTitulo: "Lo que dice la gente",
    testimonio: { texto: "El mejor pan del centro." },
    cierre: { titulo: "Ven al barrio", texto: "La puerta está abierta", accion: "Escríbenos" },
    fotos: [{ alt: "La barra de mármol" }],
  };
  // La traducción buena se arma con la misma forma y sin desviarse un carácter:
  // lo que este test mide es el margen de longitud del titular, no el texto.
  const base: Ingles = inglesDe(original);

  const justa = validarTextosEn(JSON.stringify(base), original);
  assert.equal(justa.motivo, null, `una traducción correcta se rechazó: ${justa.motivo}`);
  assert.notEqual(justa.textos, null);

  // La proporción solo mide desde `UMBRAL_PROPORCION`, así que el borde se mide
  // sobre cuarenta caracteres: doce de más son exactamente un 30 % y entran;
  // trece son un 32,5 % y no. Doce de menos entran; trece, tampoco.
  const largo = "x".repeat(UMBRAL_PROPORCION + 10); // 40
  const originalLargo: TextosEs = { ...original, titular: largo };
  const medir = (cuantos: number) =>
    validarTextosEn(JSON.stringify({ ...base, titular: "y".repeat(cuantos) }), originalLargo);

  assert.equal(medir(52).motivo, null, "un 30 % justo de diferencia se rechazó");
  assert.equal(medir(28).motivo, null, "un 30 % justo de menos se rechazó");

  const pasada = medir(53);
  assert.equal(pasada.textos, null, "un 32,5 % de diferencia se coló como traducción");
  assert.match(pasada.motivo ?? "", /titular/, "el motivo no dice qué campo se pasó");

  const corta = medir(27);
  assert.equal(corta.textos, null, "media frase también es desviarse de la longitud");
});

/** Un `TextosEs` con un solo campo de texto cambiado, sin perder el tipo. */
function conCampo(
  textos: TextosEs,
  campo: "llamadaPrimaria" | "llamadaSecundaria" | "horarioTitulo",
  valor: string,
): TextosEs {
  const copia: TextosEs = { ...textos };
  copia[campo] = valor;
  return copia;
}

test("un original corto se mide por su tope y no por proporción", () => {
  const textos = textosTraducibles(planEnEspanol(conCarta()));
  const casos: {
    campo: "llamadaPrimaria" | "llamadaSecundaria" | "horarioTitulo";
    es: string;
    en: string;
  }[] = [
    { campo: "llamadaSecundaria", es: "Escríbenos", en: "Write to us on WhatsApp" },
    { campo: "llamadaPrimaria", es: "Escríbenos por WhatsApp", en: "Message us on WhatsApp right now" },
    { campo: "horarioTitulo", es: "Horario", en: "Hours" },
  ];

  for (const caso of casos) {
    const cuantos = [...caso.es].length;
    assert.ok(cuantos < UMBRAL_PROPORCION, `${caso.es} no está bajo el umbral (${cuantos})`);
    const original = conCampo(textos, caso.campo, caso.es);
    const ingles: Ingles = inglesDe(original);
    ingles[caso.campo] = caso.en;

    const resultado = validarTextosEn(JSON.stringify(ingles), original);
    assert.equal(resultado.motivo, null, `${caso.es} → ${caso.en} se descartó: ${resultado.motivo}`);
    assert.equal(resultado.textos?.[caso.campo], caso.en, "la traducción corta no llegó tal cual");
  }
});

test("un párrafo largo devuelto corto sigue sin pasar", () => {
  const textos = textosTraducibles(planEnEspanol(conCarta()));
  const original: TextosEs = { ...textos, parrafos: ["x".repeat(200)] };
  const ingles: Ingles = { ...inglesDe(original), parrafos: ["y".repeat(40)] };

  const resultado = validarTextosEn(JSON.stringify(ingles), original);
  assert.equal(resultado.textos, null, "un párrafo de 200 devuelto con 40 se coló");
  assert.match(resultado.motivo ?? "", /parrafos\.0/, "el motivo no dice qué párrafo se pasó");
});

test("un botón corto devuelto como párrafo de 400 no se publica", () => {
  const original = conCampo(textosTraducibles(planEnEspanol(conCarta())), "llamadaSecundaria", "Escríbenos");
  const parrafo = "y".repeat(400);
  // El campo se queda en su tope: lo que esta prueba mide es que la proporción
  // no se aplica a un original de diez letras, no el recorte, que va aparte.
  const tope = topeDe("copy.llamadaSecundaria");
  assert.notEqual(tope, null, "la llamada no tiene tope declarado");
  const dentro = "y".repeat(tope?.max ?? 0);
  const ingles: Ingles = { ...inglesDe(original), llamadaSecundaria: dentro };

  // La traducción ya no mide proporción sobre diez letras; el tope absoluto sigue
  // siendo el de `publicable.ts`, que es el que mira `server.ts` al publicar el
  // inglés bajo la ruta del español (60 caracteres para una llamada).
  assert.equal(
    validarTextosEn(JSON.stringify(ingles), original).motivo,
    null,
    "la traducción midió la proporción de un botón de diez letras",
  );
  assert.ok(parrafo.length > (tope?.max ?? 0), "el párrafo cabe en el tope de su campo");

  const rechazo = textoNoPublicable({ copy: { llamadaSecundaria: parrafo } });
  assert.equal(rechazo?.ruta, "copy.llamadaSecundaria", "el rechazo no señala el botón");
  assert.equal(
    textoNoPublicable({ copy: { llamadaSecundaria: "Message us on WhatsApp" } }),
    null,
    "el control debería poder publicarse",
  );
});

/** Un texto del largo exacto pedido, hecho de frases que terminan en punto. */
function frasesDeLargo(cuantos: number, frase: string): string {
  let salida = "";
  while (salida.length < cuantos) salida += frase;
  return salida.slice(0, cuantos);
}

/** El máximo de una ruta según la tabla de `publicable.ts`, sin copiar la cifra. */
function maximoDe(ruta: string): number {
  const tope = topeDe(ruta);
  assert.notEqual(tope, null, `${ruta} no tiene tope declarado`);
  return tope?.max ?? 0;
}

test("un párrafo traducido que se pasa del tope se recorta y el inglés se conserva", () => {
  const base = textosTraducibles(planEnEspanol(conCarta()));
  const esPanorama = frasesDeLargo(210, "Cada paso se explica entero y sin prisa. ");
  const enLargo266 = frasesDeLargo(266, "Every step is explained in full. ");
  assert.equal([...enLargo266].length, 266, "la prueba necesita un párrafo de 266 caracteres");

  const original: TextosEs = { ...base, parrafos: [esPanorama] };
  const ingles: Ingles = { ...inglesDe(original), parrafos: [enLargo266] };

  const resultado = validarTextosEn(JSON.stringify(ingles), original);
  assert.equal(resultado.motivo, null, `el párrafo que se pasa del tope tumbó la traducción: ${resultado.motivo}`);
  const salida = resultado.textos?.parrafos[0] ?? "";
  const tope = maximoDe("copy.localParrafos.0");

  assert.ok([...salida].length > 0, "el recorte dejó el párrafo vacío");
  assert.ok([...salida].length <= tope, `el recorte dejó ${[...salida].length} caracteres y el tope es ${tope}`);
  assert.match(salida, /[.!?]$/, "el recorte no acabó en final de frase");
  assert.ok(enLargo266.startsWith(salida), "el recorte no es el principio de la traducción");
  assert.equal(
    [...salida].length,
    enLargo266.lastIndexOf(".", tope - 1) + 1,
    "el recorte no cayó en el último final de frase anterior al tope",
  );

  // Y el inglés se conserva: el plan publicado lo mantiene en lugar de perderlo.
  const textosEn = resultado.textos;
  assert.notEqual(textosEn, null, "la traducción no trajo sus textos");
  if (textosEn === null) return;
  const plan: Plan = { ...planEnEspanol(conCarta()), en: textosEn };
  const publicado = planEnIdioma(plan, "en");
  assert.equal(publicado.copy.localParrafos[0], salida, "el plan publicado no lleva el párrafo recortado");
  assert.equal(
    textoNoPublicable(JSON.parse(JSON.stringify(publicado))),
    null,
    "la página inglesa con el párrafo recortado no se puede publicar",
  );
});

test("un texto que ya cabe no se toca, carácter a carácter", () => {
  const base = textosTraducibles(planEnEspanol(conCarta()));
  const topeParrafo = maximoDe("copy.localParrafos.0");
  const enJusto = frasesDeLargo(topeParrafo, "Every step is explained in full. ");
  assert.equal([...enJusto].length, topeParrafo, "la prueba necesita un párrafo justo en el tope");

  const original: TextosEs = {
    ...base,
    parrafos: [frasesDeLargo(210, "Cada paso se explica entero y sin prisa. "), "Abrimos temprano"],
  };
  const ingles: Ingles = { ...inglesDe(original), parrafos: [enJusto, "We open  early."] };

  const resultado = validarTextosEn(JSON.stringify(ingles), original);
  assert.equal(resultado.motivo, null, `un texto que cabe se rechazó: ${resultado.motivo}`);
  const salida = resultado.textos?.parrafos ?? [];
  assert.deepEqual([...salida[0] ?? ""], [...enJusto], "el texto justo en el tope cambió al pasar por la traducción");
  assert.deepEqual([...salida[1] ?? ""], [..."We open  early."], "el texto corto cambió al pasar por la traducción");
});

test("sin final de frase el recorte cae en el último espacio, nunca a mitad de palabra", () => {
  const base = conCampo(textosTraducibles(planEnEspanol(conCarta())), "llamadaSecundaria", "Escríbenos");
  const enLargo = "Write to us on WhatsApp when you need an appointment and we answer fast";
  const tope = maximoDe("copy.llamadaSecundaria");
  assert.ok([...enLargo].length > tope, "la prueba necesita un botón que se pase del tope");

  const ingles: Ingles = { ...inglesDe(base), llamadaSecundaria: enLargo };
  const resultado = validarTextosEn(JSON.stringify(ingles), base);
  const salida = resultado.textos?.llamadaSecundaria ?? "";

  assert.equal(resultado.motivo, null, `el botón sin punto final se rechazó: ${resultado.motivo}`);
  assert.ok([...salida].length <= tope, `el recorte dejó ${[...salida].length} caracteres y el tope es ${tope}`);
  assert.ok(enLargo.startsWith(salida), "el recorte no es el principio del botón");
  assert.equal(enLargo[salida.length], " ", "el recorte partió una palabra por la mitad");
  assert.equal(salida, salida.trim(), "el recorte dejó un espacio colgando");
});

test("un texto sin espacio ni puntuación que se pasa del tope se rechaza como antes", () => {
  const base = conCampo(textosTraducibles(planEnEspanol(conCarta())), "llamadaPrimaria", "Ver la carta");
  const tope = maximoDe("copy.llamadaPrimaria");
  const ingles: Ingles = { ...inglesDe(base), llamadaPrimaria: "W".repeat(tope + 1) };

  const resultado = validarTextosEn(JSON.stringify(ingles), base);
  assert.equal(resultado.textos, null, "un texto sin dónde cortar se coló como traducción");
  assert.match(resultado.motivo ?? "", /llamadaPrimaria/, "el motivo no dice qué campo se pasó");
  assert.match(resultado.motivo ?? "", /cortar/, "el motivo no dice que no había dónde cortar");
});

test("el recorte mide con el tope de cada ruta, no con un número copiado", () => {
  const base = textosTraducibles(planEnEspanol(conCarta()));
  const original: TextosEs = {
    ...base,
    parrafos: [frasesDeLargo(210, "Cada paso se explica entero y sin prisa. ")],
    carta: {
      familias: [
        {
          nombre: "Del horno",
          platos: [{ nombre: "Pan campesino", descripcion: "Masa madre, 900 g" }],
        },
      ],
    },
    fotos: [{ alt: "La barra de mármol" }],
  };
  const parrafo = frasesDeLargo(270, "Every step is explained in full. ");
  const descripcion = frasesDeLargo(250, "Sourdough with a dark crust and a soft crumb. ");
  const alt = frasesDeLargo(200, "The marble bar with stools and the mill in sight. ");
  const ingles: Ingles = {
    ...inglesDe(original),
    parrafos: [parrafo],
    carta: { familias: [{ nombre: "From the oven", platos: [{ nombre: "Farmhouse loaf", descripcion }] }] },
    fotos: [{ alt }],
  };

  const resultado = validarTextosEn(JSON.stringify(ingles), original);
  assert.equal(resultado.motivo, null, `el recorte por ruta tumbó la traducción: ${resultado.motivo}`);

  const casos: { nombre: string; ruta: string; salida: string; entro: string }[] = [
    { nombre: "párrafo", ruta: "copy.localParrafos.0", salida: resultado.textos?.parrafos[0] ?? "", entro: parrafo },
    {
      nombre: "descripción de plato",
      ruta: "carta.familias.0.platos.0.descripcion",
      salida: resultado.textos?.carta.familias[0]?.platos[0]?.descripcion ?? "",
      entro: descripcion,
    },
    { nombre: "alt de foto", ruta: "fotos.0.alt", salida: resultado.textos?.fotos[0]?.alt ?? "", entro: alt },
  ];
  for (const caso of casos) {
    const tope = maximoDe(caso.ruta);
    assert.ok([...caso.entro].length > tope, `${caso.nombre}: la prueba no se pasa del tope`);
    assert.ok([...caso.salida].length <= tope, `${caso.nombre}: ${[...caso.salida].length} caracteres con tope ${tope}`);
    assert.match(caso.salida, /[.!?]$/, `${caso.nombre}: el recorte no acabó en final de frase`);
    assert.ok(caso.entro.startsWith(caso.salida), `${caso.nombre}: el recorte no es el principio del texto`);
  }
});

test("la petición le dice al modelo el máximo de cada campo, sacado de la tabla", () => {
  const textos = textosTraducibles(planEnEspanol(conCarta()));
  const peticion = construirPeticionTraduccion(textos);
  const desde = peticion.indexOf("CONTRATO DE SALIDA");
  const hasta = peticion.indexOf("\nRESPUESTA:");
  assert.ok(desde > 0 && hasta > desde, "la petición perdió su contrato de salida");
  const contrato = JSON.parse(
    peticion.slice(peticion.indexOf("{", desde), hasta),
  ) as Record<string, unknown>;

  const conTope = (valor: unknown, ruta: string): void => {
    assert.ok(
      String(valor).includes(`máximo ${maximoDe(ruta)} caracteres`),
      `${ruta}: la petición no dice su máximo (${String(valor)})`,
    );
  };
  conTope(contrato.titular, "copy.titular");
  conTope(contrato.entradilla, "copy.entradilla");
  conTope((contrato.parrafos as unknown[])[0], "copy.localParrafos.0");
  conTope(((contrato.navegacion as { etiqueta: unknown }[])[0] ?? {}).etiqueta, "copy.navegacion.0.etiqueta");
  conTope(contrato.cartaTitulo, "copy.cartaTitulo");
  conTope((contrato.cierre as Record<string, unknown>).accion, "copy.cierre.accion");
  conTope((contrato.testimonio as Record<string, unknown>).texto, "datos.testimonio.texto");
  const familia = (contrato.carta as { familias: { platos: { descripcion: unknown }[] }[] }).familias[0];
  conTope(familia?.platos[0]?.descripcion, "carta.familias.0.platos.0.descripcion");
  conTope(((contrato.fotos as { alt: unknown }[])[0] ?? {}).alt, "fotos.0.alt");
  // Los metadatos no son texto del plan y no tienen tope en la tabla: no se inventa.
  assert.equal(String(contrato.metaTitulo).includes("máximo"), false, "los metadatos ganaron un tope inventado");
});

test("una traducción realista del fixture entera ya no se descarta por longitud", () => {
  const original = textosTraducibles(planEnEspanol(conCarta()));
  // Escrita a mano, como la devolvería el modelo: los campos cortos cambian de
  // largo («Horario» → «Hours») y eso no es un defecto de la traducción.
  const ingles: Ingles = {
    titular: "Coffee roasted in the Sierra and served in Barranquilla",
    entradilla: "We open at half past six. We roast on Tuesdays and the coffee is ground when you order.",
    llamadaPrimaria: "See the menu",
    llamadaSecundaria: "Message us on WhatsApp right now",
    parrafos: [
      "The bar is marble and the mill is in plain sight: if the coffee is ground somewhere else, it does not come in here.",
      "We serve roast from the Sierra Nevada, bought by the sack from three coffee-growing families on the Caribbean coast. The pastries come out of the same kitchen, every morning.",
    ],
    navegacion: [{ etiqueta: "Menu" }, { etiqueta: "The place" }, { etiqueta: "Hours" }],
    cartaTitulo: "The bar",
    cartaNota: "Prices in Colombian pesos. VAT included.",
    carta: {
      familias: [
        {
          nombre: "From the oven",
          platos: [
            { nombre: "Farmhouse loaf", descripcion: "Sourdough, 900 g" },
            { nombre: "Cassava bun", descripcion: "Freshly baked" },
            { nombre: "Croissant", descripcion: "Made with butter" },
          ],
        },
        {
          nombre: "Sweet",
          platos: [
            { nombre: "Carrot cake", descripcion: "One slice" },
            { nombre: "Buñuelo", descripcion: "With coastal cheese" },
            { nombre: "Panela flan", descripcion: "With cream" },
          ],
        },
      ],
    },
    localTitulo: "The place",
    horarioTitulo: "Hours and address",
    horarioNota: "Coming as a group? Tell us beforehand on WhatsApp.",
    testimonioTitulo: "What people say",
    testimonio: { texto: "The most honest bread downtown." },
    cierre: {
      titulo: "The coffee is ready, and so is your table",
      texto: "We answer fast on WhatsApp. If you prefer, call and someone from the café picks up.",
      accion: "Message us on WhatsApp right now",
    },
    fotos: [
      { alt: "Interior of a café with a checkered floor, a bar and stools" },
      { alt: "Bright café with tables, chairs and pictures on the wall" },
      { alt: "Restaurant room with a panelled ceiling and wooden tables" },
    ],
    metaTitulo: "Café Matamba, coffee roasted in the Sierra and ground to order",
    metaDescripcion:
      "A marble bar, a mill in sight and roast from the Sierra Nevada: we open at half past six and grind your coffee when you ask.",
  };

  const resultado = validarTextosEn(JSON.stringify(ingles), original);
  assert.equal(resultado.motivo, null, `la traducción realista se descartó: ${resultado.motivo}`);
  assert.notEqual(resultado.textos, null);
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

test("la carta y el testimonio pasan al inglés y los precios se quedan idénticos", async () => {
  const entrada = conCarta();
  const { transporte } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const plan = await crearPlan(entrada, { transporte });
  const en = plan.en;
  assert.notEqual(en, undefined, "la carta no puede tumbar una traducción entera");

  const ingles = planEnIdioma(plan, "en");
  assert.equal(ingles.carta.familias.length, 2, "el inglés perdió familias de la carta");
  for (const [f, familia] of ingles.carta.familias.entries()) {
    const espanola = plan.carta.familias[f]!;
    const traducida = en?.carta.familias[f];
    assert.equal(familia.nombre, traducida?.nombre, "el nombre de la familia no es el traducido");
    assert.notEqual(familia.nombre, espanola.nombre, "la familia sigue en español");
    assert.equal(familia.platos.length, espanola.platos.length, "el inglés perdió platos");
    for (const [p, plato] of familia.platos.entries()) {
      const original = espanola.platos[p]!;
      const suyo = traducida?.platos[p];
      assert.equal(plato.nombre, suyo?.nombre, "el nombre del plato no es el traducido");
      assert.notEqual(plato.nombre, original.nombre, "el plato sigue en español");
      assert.equal(plato.descripcion, suyo?.descripcion, "la descripción no es la traducida");
      assert.notEqual(plato.descripcion, original.descripcion, "la descripción sigue en español");
      // El precio no se traduce ni se pierde: la cifra es del español, tal cual.
      assert.equal(plato.precio, original.precio, "el precio cambió al pasar al inglés");
    }
  }

  // El inglés trae lo que dice el cliente; el autor se queda el del español, que
  // es un nombre propio y no se traduce.
  assert.deepEqual(
    ingles.datos.testimonio,
    { texto: en?.testimonio?.texto, autor: plan.datos.testimonio?.autor },
    "el testimonio no es el traducido con su autor en español",
  );
  assert.equal(
    en?.testimonio === null || en?.testimonio === undefined ? "autor" : Object.keys(en.testimonio).join(","),
    "texto",
    "el autor viaja en el inglés, y no debería",
  );
  assert.notEqual(
    ingles.datos.testimonio?.texto,
    plan.datos.testimonio?.texto,
    "el testimonio sigue en español",
  );

  // Y el original no se toca: la carta en español y su testimonio siguen intactos.
  assert.deepEqual(plan.carta, CARTA_ES, "la carta en español cambió");
  assert.deepEqual(plan.datos.testimonio, entrada.testimonio, "el testimonio en español cambió");
  assert.deepEqual(planEnIdioma(plan, "es"), plan, "pedir español devolvió otra página");
});

test("el autor del testimonio no se traduce: pasa al inglés carácter a carácter", async () => {
  const entrada = conCarta();
  const autorEs = entrada.testimonio?.autor ?? "";
  assert.notEqual(autorEs, "", "la prueba necesita un autor en español");

  const { transporte } = transporteDe((textos) => JSON.stringify(inglesDe(textos)));
  const plan = await crearPlan(entrada, { transporte });
  const en = plan.en;
  assert.notEqual(en, undefined, "el testimonio tumbó la traducción entera");

  // El inglés del testimonio lleva solo el texto: el autor no viaja.
  assert.deepEqual(
    en?.testimonio === null || en?.testimonio === undefined ? null : Object.keys(en.testimonio),
    ["texto"],
    "el inglés del testimonio trae algo más que el texto",
  );

  const ingles = planEnIdioma(plan, "en");
  const autorEn = ingles.datos.testimonio?.autor ?? "";
  assert.equal(autorEn, autorEs, "el autor del testimonio no es el del español");
  assert.deepEqual([...autorEn], [...autorEs], "el autor cambió algún carácter al pasar al inglés");
  // Y lo que dice el cliente sí es el inglés, no el español.
  assert.equal(ingles.datos.testimonio?.texto, en?.testimonio?.texto, "el texto no es el traducido");
  assert.notEqual(ingles.datos.testimonio?.texto, plan.datos.testimonio?.texto, "el texto sigue en español");
});

test("un `autor` que devuelva el traductor se ignora: de más, de menos o inventado", async () => {
  const casos: { nombre: string; tocar: (testimonio: Ingles) => void }[] = [
    {
      nombre: "con un autor alargado y adornado",
      tocar: (testimonio) => {
        testimonio.autor = "Laura M., la dueña de la panadería desde 1998";
      },
    },
    { nombre: "con un autor de una letra", tocar: (testimonio) => (testimonio.autor = "L") },
    { nombre: "con un autor vacío", tocar: (testimonio) => (testimonio.autor = "   ") },
    { nombre: "con un autor que no es texto", tocar: (testimonio) => (testimonio.autor = 42) },
    { nombre: "sin autor", tocar: (testimonio) => delete testimonio.autor },
  ];
  const entrada = conCarta();
  const autorEs = entrada.testimonio?.autor ?? "";

  for (const caso of casos) {
    const { transporte } = transporteDe((textos) => {
      const ingles = inglesDe(textos);
      const testimonio = ingles.testimonio as Ingles | null;
      if (testimonio !== null) caso.tocar(testimonio);
      return JSON.stringify(ingles);
    });
    const avisos = await conAvisos(async () => {
      const plan = await crearPlan(entrada, { transporte });
      assert.notEqual(plan.en, undefined, `${caso.nombre}: se perdió el inglés de la página entera`);
      assert.equal(
        plan.en?.testimonio?.texto,
        plan.datos.testimonio === null ? undefined : enLargo(plan.datos.testimonio.texto),
        `${caso.nombre}: el texto del testimonio no es el traducido`,
      );
      // Y al poner la página en inglés el autor sigue siendo el del español.
      assert.equal(
        planEnIdioma(plan, "en").datos.testimonio?.autor,
        autorEs,
        `${caso.nombre}: el autor del inglés no es el del español`,
      );
    });
    assert.deepEqual(deTraduccion(avisos), [], `${caso.nombre}: se apuntó un fallo que no existe`);
  }
});

test("una carta a medias tumba la traducción entera: la página se queda sin `en`", async () => {
  const casos: { nombre: string; romper: (carta: Ingles) => void; motivo: RegExp }[] = [
    {
      nombre: "con un plato de menos",
      romper: (carta) => {
        const familias = carta.familias as { platos: unknown[] }[];
        familias[1]?.platos.pop();
      },
      motivo: /carta\.familias\.1\.platos/,
    },
    {
      nombre: "con una familia de menos",
      romper: (carta) => {
        (carta.familias as unknown[]).pop();
      },
      motivo: /carta\.familias/,
    },
  ];

  for (const caso of casos) {
    const { transporte } = transporteDe((textos) => {
      const ingles = inglesDe(textos);
      caso.romper(ingles.carta as Ingles);
      return JSON.stringify(ingles);
    });
    let plan: Plan | undefined;
    const avisos = await conAvisos(async () => {
      plan = await crearPlan(conCarta(), { transporte });
    });
    assert.equal(plan?.en, undefined, `${caso.nombre}: se guardó una carta a medio traducir`);
    assert.deepEqual(plan, planEnEspanol(conCarta()), `${caso.nombre}: cambió la página en español`);
    assert.ok(
      deTraduccion(avisos).some((aviso) => caso.motivo.test(aviso)),
      `${caso.nombre}: no se apuntó qué faltaba`,
    );
  }
});

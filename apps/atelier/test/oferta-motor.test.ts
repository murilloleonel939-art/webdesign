// Pruebas del bloque `oferta` del motor: los datos propios de una página que
// vende algo sin local (qué incluye, precio, objeciones) los escribe el Director,
// el motor los valida y, si no vienen o no sirven, caen al respaldo determinista.
// El arquetipo `local` no cambia: su plan sigue sin bloque `oferta`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ASIGNACIONES,
  ORDEN_OFERTA,
  TITULOS_OFERTA,
  anguloDeHueco,
  construirMaterial,
  crearDirector,
  crearPlan,
  entradaVacia,
  paletaDe,
  textoNoPublicable,
  validarSalida,
} from "../src/motor/index.ts";
import type {
  Arquetipo,
  EntradaNegocio,
  OfertaPlan,
  SalidaDirector,
  SeccionId,
  TransporteDirector,
} from "../src/motor/index.ts";

const LANDING = "quiero una landing page para vender páginas web";

function ofertaEntrada(): EntradaNegocio {
  return {
    ...entradaVacia(LANDING),
    nombre: "Estudio Marea",
    whatsapp: "300 214 7788",
  };
}

function barberia(): EntradaNegocio {
  return {
    ...entradaVacia("una barbería en Manizales"),
    nombre: "Barbería El Cóndor",
    telefono: "300 214 7788",
    direccion: "Carrera 23 #45-12",
    horario: [{ dia: "Lunes a sábado", horas: "9:00 — 19:00" }],
    apertura: 2015,
    testimonio: { texto: "Corte impecable.", autor: "Andrés" },
  };
}

/** El bloque tal como lo devuelve el modelo, con todos sus rangos cumplidos. */
function bloque(): OfertaPlan {
  return {
    tituloIncluye: "Qué incluye esta landing",
    incluye: [
      "Una landing de una página, con dos revisiones",
      "Los textos escritos para tu oferta, no de plantilla",
      "Publicación y dominio a tu nombre desde el día uno",
    ],
    rotuloPrecio: "Precio cerrado",
    cifra: "2.400.000 COP",
    condicion: "El precio cubre diseño, textos y publicación; las fotos las pones tú.",
    tituloObjeciones: "Antes de escribir",
    objeciones: [
      {
        pregunta: "¿Cuánto tarda en estar publicada?",
        respuesta:
          "Diez días desde que apruebas los textos; si no los tienes, los escribo yo la primera semana.",
      },
      {
        pregunta: "¿Qué pasa si no me gusta el diseño?",
        respuesta:
          "Se revisa dos veces sin coste; si aun así no encaja, no se cobra la segunda revisión.",
      },
    ],
  };
}

/** Una salida del Director válida para una oferta, con el bloque que se le pase. */
function salida(cambios: Partial<SalidaDirector> = {}): SalidaDirector {
  return {
    direccion: "tostado",
    paleta: paletaDe("tostado"),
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
    oferta: bloque(),
    ...cambios,
  };
}

function contexto(arquetipo: Arquetipo = "oferta") {
  return {
    sector: "negocio-local" as const,
    platos: 0,
    arquetipo,
    gestoImpuesto: "tipografica" as const,
  };
}

/** Los incumplimientos del bloque `oferta` (regla 16) de una salida concreta. */
function fallosDeOferta(bloqueCrudo: unknown): { regla: number; campo: string; motivo: string }[] {
  const resultado = validarSalida(salida({ oferta: bloqueCrudo as OfertaPlan }), contexto());
  return resultado.salida === null
    ? resultado.incumplimientos.filter((fallo) => fallo.regla === 16)
    : [];
}

function conBloque(cambios: Partial<OfertaPlan>): OfertaPlan {
  return { ...bloque(), ...cambios };
}

test("el bloque oferta válido pasa y vuelve en la salida", () => {
  const resultado = validarSalida(salida(), contexto());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.deepEqual(resultado.salida?.oferta, bloque());
});

test("sin bloque oferta la salida es válida: se cae al respaldo y no se inventa nada", () => {
  const { oferta: _omitida, ...resto } = salida();
  const resultado = validarSalida(resto, contexto());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.salida?.oferta, undefined);
});

test("una página local no lleva bloque oferta: lo que venga de más no se juzga", () => {
  const resultado = validarSalida(salida({ oferta: { basura: true } as unknown as OfertaPlan }), contexto("local"));
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.salida?.oferta, undefined);
});

test("incluye acepta de 2 a 8 frases y se queda con 6", () => {
  const una = fallosDeOferta(conBloque({ incluye: bloque().incluye.slice(0, 1) }));
  assert.ok(una.some((fallo) => fallo.campo === "oferta.incluye"), una.map((f) => f.motivo).join(" | "));

  const nueve = fallosDeOferta(
    conBloque({ incluye: Array.from({ length: 9 }, (_, i) => `${bloque().incluye[i % 3]!} (${i})`) }),
  );
  assert.ok(nueve.some((fallo) => fallo.campo === "oferta.incluye"), "nueve frases pasan de la tolerancia");

  const dos = validarSalida(salida({ oferta: conBloque({ incluye: bloque().incluye.slice(0, 2) }) }), contexto());
  assert.deepEqual(dos.incumplimientos, [], "dos frases entran en la tolerancia");
  assert.equal(dos.salida?.oferta?.incluye.length, 2);

  const siete = validarSalida(
    salida({
      oferta: conBloque({
        incluye: [...bloque().incluye, "Una cuarta frase del encargo", "Una quinta frase distinta", "Una sexta frase del encargo", "Una séptima frase suelta"],
      }),
    }),
    contexto(),
  );
  assert.deepEqual(siete.incumplimientos, []);
  assert.equal(siete.salida?.oferta?.incluye.length, 6, "de más no tumba la página: se recorta al tope");
});

test("cada frase de incluye mide entre 20 y 90 caracteres, y la que se pasa se recorta", () => {
  const corta = fallosDeOferta(conBloque({ incluye: ["Una landing corta", ...bloque().incluye.slice(1)] }));
  assert.ok(corta.some((fallo) => fallo.campo === "oferta.incluye.0"));

  const frase = "Una landing de una página con dos revisiones y una tercera de regalo, para que sobre sitio de sobra siempre";
  assert.ok(frase.length > 103, `la frase de prueba mide ${frase.length}`);
  const larga = fallosDeOferta(conBloque({ incluye: [frase, ...bloque().incluye.slice(1)] }));
  assert.ok(larga.some((fallo) => fallo.campo === "oferta.incluye.0"), "más de un 15 % por encima del tope cae");

  const justa = "Una landing de una página, con dos revisiones y una tercera de regalo. Y sobra sitio de sobra.";
  assert.ok(justa.length > 90 && justa.length <= 103, `la frase tolerada mide ${justa.length}`);
  const resultado = validarSalida(
    salida({ oferta: conBloque({ incluye: [justa, ...bloque().incluye.slice(1)] }) }),
    contexto(),
  );
  assert.deepEqual(resultado.incumplimientos, []);
  const recortada = resultado.salida?.oferta?.incluye[0] ?? "";
  assert.equal(
    recortada,
    "Una landing de una página, con dos revisiones y una tercera de regalo.",
    "el recorte deja la frase cerrada y no una cola suelta",
  );
  assert.ok(recortada.length <= 90, `la frase recortada mide ${recortada.length}`);

  const sinCierre = "Una landing de una página con dos revisiones y una tercera de regalo, para que sobre sitio de más";
  assert.ok(sinCierre.length > 90 && sinCierre.length <= 103, `la frase sin cierre mide ${sinCierre.length}`);
  assert.ok(
    fallosDeOferta(conBloque({ incluye: [sinCierre, ...bloque().incluye.slice(1)] })).some(
      (fallo) => fallo.campo === "oferta.incluye.0",
    ),
    "sin un punto donde cortar la frase se rechaza en vez de quedar a mitad",
  );
});

test("la cifra mide entre 2 y 24 caracteres y lleva su moneda", () => {
  assert.ok(fallosDeOferta(conBloque({ cifra: "dos mil cuatrocientos pesos colombianos" })).some(
    (fallo) => fallo.campo === "oferta.cifra",
  ));
  assert.ok(fallosDeOferta(conBloque({ cifra: "2.400.000" })).some((fallo) => fallo.campo === "oferta.cifra"));
  assert.equal(fallosDeOferta(conBloque({ cifra: "USD 640" })).length, 0);
});

test("doble moneda: «$1.200.000 COP» se normaliza al código en vez de caer", () => {
  const resultado = validarSalida(salida({ oferta: conBloque({ cifra: "$1.200.000 COP" }) }), contexto());
  assert.deepEqual(resultado.incumplimientos, []);
  assert.equal(resultado.salida?.oferta?.cifra, "1.200.000 COP", "se queda el código, no el símbolo");

  const conTexto = validarSalida(salida({ oferta: conBloque({ cifra: "desde $1.200.000 COP" }) }), contexto());
  assert.deepEqual(conTexto.incumplimientos, []);
  assert.equal(conTexto.salida?.oferta?.cifra, "desde 1.200.000 COP");
});

test("una sola moneda se respeta tal cual llega", () => {
  for (const [una, esperada] of [
    ["$1.200.000", "$1.200.000"],
    ["1.200.000 COP", "1.200.000 COP"],
    ["€1.200", "€1.200"],
    ["USD 640", "USD 640"],
    ["1.200.000 pesos", "1.200.000 pesos"],
  ] as const) {
    const resultado = validarSalida(salida({ oferta: conBloque({ cifra: una }) }), contexto());
    assert.deepEqual(resultado.incumplimientos, [], `«${una}» lleva una sola moneda`);
    assert.equal(resultado.salida?.oferta?.cifra, esperada);
  }
});

test("la cifra sin ninguna moneda se rechaza: «Según presupuesto» no es un precio", () => {
  for (const sinMoneda of ["Según presupuesto", "2.400.000", "A convenir contigo"]) {
    assert.ok(
      fallosDeOferta(conBloque({ cifra: sinMoneda })).some((fallo) => fallo.campo === "oferta.cifra"),
      `«${sinMoneda}» no lleva moneda y tiene que caer`,
    );
  }
});

test("dos códigos o dos símbolos siguen siendo dos precios", () => {
  for (const dos of ["USD 640 COP", "$1.200 €", "$1.200 USD COP"]) {
    assert.ok(
      fallosDeOferta(conBloque({ cifra: dos })).some((fallo) => fallo.campo === "oferta.cifra"),
      `«${dos}» lleva dos monedas sin una que mande`,
    );
  }
});

test("el recorte no parte una cifra por el punto de los miles", () => {
  const condicion =
    "El precio cubre el diseño y los textos de la página, y la publicación en tu dominio. Las fotos las pones tú. Desde $1.200.000 el paquete sale con revisión.";
  assert.ok(condicion.length > 140 && condicion.length <= 161, `la condición mide ${condicion.length}`);
  const resultado = validarSalida(salida({ oferta: conBloque({ condicion }) }), contexto());
  assert.deepEqual(resultado.incumplimientos, []);
  const recortada = resultado.salida?.oferta?.condicion ?? "";
  assert.equal(
    recortada,
    "El precio cubre el diseño y los textos de la página, y la publicación en tu dominio. Las fotos las pones tú.",
    "el corte va al último punto de frase, no al de los miles",
  );
  assert.equal(recortada.includes("$"), false, "la cifra no se queda a medias");
});

test("la condición mide entre 20 y 140 caracteres", () => {
  assert.ok(fallosDeOferta(conBloque({ condicion: "Cubre todo" })).some((fallo) => fallo.campo === "oferta.condicion"));
  const larga = "Cubre el diseño, los textos, la publicación y la primera revisión, y además el dominio, el correo y una segunda revisión con cambios de estructura y una tercera de regalo";
  assert.ok(larga.length > 161, `la condición de prueba mide ${larga.length}`);
  assert.ok(fallosDeOferta(conBloque({ condicion: larga })).some((fallo) => fallo.campo === "oferta.condicion"));
});

test("objeciones acepta de 1 a 5 pares y se queda con 4", () => {
  const ninguno = fallosDeOferta(conBloque({ objeciones: [] }));
  assert.ok(ninguno.some((fallo) => fallo.campo === "oferta.objeciones"));

  const seis = [...bloque().objeciones, ...bloque().objeciones, ...bloque().objeciones];
  assert.ok(fallosDeOferta(conBloque({ objeciones: seis })).some((fallo) => fallo.campo === "oferta.objeciones"));

  const uno = validarSalida(salida({ oferta: conBloque({ objeciones: bloque().objeciones.slice(0, 1) }) }), contexto());
  assert.deepEqual(uno.incumplimientos, [], "una objeción entra en la tolerancia");
  assert.equal(uno.salida?.oferta?.objeciones.length, 1);

  const cinco = validarSalida(
    salida({
      oferta: conBloque({
        objeciones: [
          ...bloque().objeciones,
          { pregunta: "¿Y si quiero cambiar algo?", respuesta: "Se revisa dos veces sin coste y se deja cerrado antes de publicar." },
          { pregunta: "¿Trabajas por fuera de la ciudad?", respuesta: "Todo el encargo va por escrito y se revisa en línea, sin visitas." },
          { pregunta: "¿Quién pone las fotos?", respuesta: "Las fotos las pones tú; si no las tienes, se buscan con licencia libre." },
        ],
      }),
    }),
    contexto(),
  );
  assert.deepEqual(cinco.incumplimientos, []);
  assert.equal(cinco.salida?.oferta?.objeciones.length, 4, "de más no tumba la página: se recorta al tope");
});

test("la pregunta mide entre 10 y 60 y termina en interrogante", () => {
  const corta = [bloque().objeciones[0]!, { ...bloque().objeciones[1]!, pregunta: "¿Y ya?" }];
  assert.ok(fallosDeOferta(conBloque({ objeciones: corta })).some((fallo) => fallo.campo.startsWith("oferta.objeciones.1")));

  const sinSigno = [bloque().objeciones[0]!, { ...bloque().objeciones[1]!, pregunta: "Cuánto tarda esto en estar listo" }];
  assert.ok(
    fallosDeOferta(conBloque({ objeciones: sinSigno })).some((fallo) =>
      fallo.campo.startsWith("oferta.objeciones.1"),
    ),
  );
});

test("la respuesta mide entre 40 y 160 caracteres", () => {
  const corta = [bloque().objeciones[0]!, { ...bloque().objeciones[1]!, respuesta: "Diez días" }];
  assert.ok(fallosDeOferta(conBloque({ objeciones: corta })).some((fallo) => fallo.campo.startsWith("oferta.objeciones.1")));

  const larga = [
    bloque().objeciones[0]!,
    {
      ...bloque().objeciones[1]!,
      respuesta:
        "Diez días desde que apruebas los textos, y si no los tienes los escribo yo la primera semana, con dos revisiones incluidas en el precio y una tercera revisión de estructura que se cobra aparte cuando haga falta",
    },
  ];
  assert.ok(
    fallosDeOferta(conBloque({ objeciones: larga })).some((fallo) => fallo.campo.startsWith("oferta.objeciones.1")),
  );
});

test("una frase repetida no vale, aunque cambie de mayúsculas o de tildes", () => {
  const repetida = [
    bloque().incluye[0]!,
    bloque().incluye[1]!,
    `  ${bloque().incluye[0]!.toUpperCase().replace("PÁGINA", "PAGINA")}  `,
  ];
  assert.ok(fallosDeOferta(conBloque({ incluye: repetida })).some((fallo) => fallo.campo === "oferta.incluye.2"));

  const respuestaRepetida = [
    bloque().objeciones[0]!,
    { ...bloque().objeciones[1]!, respuesta: bloque().objeciones[0]!.respuesta },
  ];
  assert.ok(
    fallosDeOferta(conBloque({ objeciones: respuestaRepetida })).some((fallo) =>
      fallo.campo.startsWith("oferta.objeciones.1"),
    ),
  );
});

test("un título que falta no tumba el hueco: se toma el del respaldo del motor", () => {
  const resultado = validarSalida(salida({ oferta: conBloque({ tituloObjeciones: "" }) }), contexto());
  assert.deepEqual(resultado.incumplimientos, [], "un rótulo vacío no es motivo de rechazo");
  assert.equal(resultado.salida?.oferta?.tituloObjeciones, TITULOS_OFERTA.tituloObjeciones);

  const plano = validarSalida(
    salida({
      oferta: {
        incluye: bloque().incluye,
        cifra: bloque().cifra,
        condicion: bloque().condicion,
        objeciones: bloque().objeciones,
      } as unknown as OfertaPlan,
    }),
    contexto(),
  );
  assert.deepEqual(plano.incumplimientos, [], "sin los tres títulos el bloque sigue en pie");
  assert.deepEqual(
    [plano.salida?.oferta?.tituloIncluye, plano.salida?.oferta?.rotuloPrecio, plano.salida?.oferta?.tituloObjeciones],
    [TITULOS_OFERTA.tituloIncluye, TITULOS_OFERTA.rotuloPrecio, TITULOS_OFERTA.tituloObjeciones],
  );
});

test("la página de una oferta sin tituloObjeciones se publica: el hueco no cae al motor", async () => {
  const sinTitulo = conBloque({ tituloObjeciones: undefined as unknown as string });
  const { transporte, llamadas } = transporteFalso([JSON.stringify(salida({ oferta: sinTitulo }))]);
  const resultado = await crearDirector(transporte).pensar(ofertaEntrada());

  assert.equal(llamadas.length, 1, "el título ausente no pide reintento");
  assert.equal(resultado.origen, "director");
  assert.equal(resultado.plan.oferta?.tituloObjeciones, crearPlan(ofertaEntrada()).oferta?.tituloObjeciones);
  assert.equal(resultado.plan.oferta?.tituloObjeciones, "Lo que se pregunta antes");
});

test("sin incluye, cifra u objeciones, el bloque sí cae", () => {
  for (const campo of ["incluye", "cifra", "objeciones"] as const) {
    const roto = { ...bloque() } as Record<string, unknown>;
    delete roto[campo];
    assert.ok(
      fallosDeOferta(roto as unknown as OfertaPlan).some((fallo) => fallo.campo === `oferta.${campo}`),
      `falta «${campo}» y el bloque no cae`,
    );
  }
});

test("el material pide el bloque solo cuando la página es una oferta", () => {
  const ofertaMaterial = construirMaterial(ofertaEntrada());
  for (const campo of ["tituloIncluye", "incluye", "rotuloPrecio", "cifra", "condicion", "tituloObjeciones", "objeciones"]) {
    assert.ok(ofertaMaterial.includes(campo), `el material de una oferta no pide «${campo}»`);
  }
  assert.match(ofertaMaterial, /oferta/i);

  const localMaterial = construirMaterial(barberia());
  for (const campo of ["tituloIncluye", "rotuloPrecio", "tituloObjeciones"]) {
    assert.equal(localMaterial.includes(campo), false, `el material de un local pide «${campo}»`);
  }
});

test("el material exige nombrar este encargo y prohíbe frases de cualquier negocio", () => {
  const material = construirMaterial(ofertaEntrada());
  assert.match(material, /cualquier negocio/i);
  assert.match(material, /este encargo concreto/i);
});

test("sin bloque del modelo, el plan de una oferta monta el respaldo de redactarCopyOferta", () => {
  const plan = crearPlan(ofertaEntrada());
  assert.equal(plan.arquetipo, "oferta");
  assert.ok(plan.oferta !== undefined, "la oferta no trae bloque");
  assert.equal(plan.oferta.tituloIncluye, plan.copy.localTitulo);
  assert.deepEqual(plan.oferta.incluye, plan.copy.localParrafos);
  assert.equal(plan.oferta.rotuloPrecio, plan.copy.cartaTitulo);
  assert.equal(plan.oferta.condicion, plan.copy.cartaNota);
  assert.equal(plan.oferta.tituloObjeciones, plan.copy.horarioTitulo);
  assert.equal(plan.oferta.objeciones.length, 2);
  // El respaldo también cumple los rangos del contrato: si no, no sería publicable.
  for (const frase of plan.oferta.incluye) {
    assert.ok(frase.length >= 20 && frase.length <= 90, `«${frase}» mide ${frase.length}`);
  }
  for (const { pregunta, respuesta } of plan.oferta.objeciones) {
    assert.ok(pregunta.length >= 10 && pregunta.length <= 60, pregunta);
    assert.ok(pregunta.trimEnd().endsWith("?"), pregunta);
    assert.ok(respuesta.length >= 40 && respuesta.length <= 160, respuesta);
  }
});

test("un plan local no lleva bloque oferta: el arquetipo local queda igual que en HEAD", () => {
  const antes = JSON.parse(
    readFileSync(new URL("./fixtures/plan-local-antes.json", import.meta.url), "utf8"),
  ) as Record<string, Record<string, unknown>>;

  const casos: [string, EntradaNegocio][] = [
    ["barberia", barberia()],
    ["simple", entradaVacia("una barbería en Manizales")],
    ["cafeteria", entradaVacia("una cafetería en Barranquilla")],
  ];
  for (const [nombre, entrada] of casos) {
    const plan = crearPlan(entrada) as unknown as Record<string, unknown> & { arquetipo: string };
    assert.equal(plan.arquetipo, "local", nombre);
    assert.equal("oferta" in plan, false, `«${nombre}» lleva un bloque oferta`);
    const { arquetipo: _omitido, ...resto } = plan;
    assert.deepEqual(resto, antes[nombre], `«${nombre}» cambió respecto de HEAD`);
  }
});

function transporteFalso(respuestas: string[]): { transporte: TransporteDirector; llamadas: string[] } {
  const llamadas: string[] = [];
  let indice = 0;
  const transporte: TransporteDirector = {
    completo: (entrada) => {
      llamadas.push(entrada.usuario);
      const respuesta = respuestas[indice] ?? "";
      indice += 1;
      return Promise.resolve(respuesta);
    },
  };
  return { transporte, llamadas };
}

test("con el bloque del modelo, la página de oferta lo monta tal cual", async () => {
  const { transporte } = transporteFalso([JSON.stringify(salida())]);
  const resultado = await crearDirector(transporte).pensar(ofertaEntrada());

  assert.equal(resultado.origen, "director");
  assert.deepEqual(resultado.plan.oferta, bloque());
});

test("un bloque inválido manda la página al motor, como cualquier otra regla", async () => {
  const roto = salida({ oferta: conBloque({ incluye: bloque().incluye.slice(0, 1) }) });
  const { transporte, llamadas } = transporteFalso([JSON.stringify(roto), JSON.stringify(roto)]);
  const resultado = await crearDirector(transporte).pensar(ofertaEntrada());

  assert.equal(llamadas.length, 2, "el bloque roto se corrige una vez y no dos");
  assert.equal(resultado.origen, "motor");
  assert.deepEqual(
    resultado.incumplimientos.map((fallo) => [fallo.regla, fallo.campo]),
    [[16, "oferta.incluye"]],
    "el bloque roto es lo único que se rechaza",
  );
  assert.deepEqual(resultado.plan.oferta, crearPlan(ofertaEntrada()).oferta);
});

test("el bloque oferta se publica: ningún texto suyo se queda sin tope", () => {
  const plan = crearPlan(ofertaEntrada()) as unknown as Record<string, unknown>;
  assert.equal(textoNoPublicable(JSON.parse(JSON.stringify(plan))), null);

  const conModelo = { ...plan, oferta: { ...bloque(), condicion: `${bloque().condicion} ${"y".repeat(200)}` } };
  const fallo = textoNoPublicable(JSON.parse(JSON.stringify(conModelo)));
  assert.equal(fallo?.ruta, "oferta.condicion");
});

test("en una oferta los tres huecos hablan del precio, del plazo y de la prueba", () => {
  const angulos = ASIGNACIONES.map((asignacion) => anguloDeHueco(asignacion, "oferta"));
  assert.deepEqual(
    angulos,
    [
      "el precio cerrado y lo que entra en él",
      "el plazo y lo que no se cobra después",
      "la prueba y el miedo a que quede mal",
    ],
    "los ángulos de la oferta son los del encargo, no los de un negocio con puerta",
  );
  for (const asignacion of ASIGNACIONES) {
    assert.equal(anguloDeHueco(asignacion, "local"), asignacion.angulo, "la página local no cambia de ángulo");
  }

  const materiales = ASIGNACIONES.map((asignacion) => construirMaterial(ofertaEntrada(), asignacion));
  assert.equal(new Set(materiales).size, 3, "los tres materiales salen iguales: el ángulo no viaja");
  for (const [indice, material] of materiales.entries()) {
    const propio = angulos[indice] ?? "";
    assert.ok(material.includes(`«${propio}»`), `el material del hueco ${indice + 1} no dice su ángulo de oferta`);
    assert.equal(/pan de la esquina|espacio de trabajo/.test(material), false, "el material de oferta no trae el ángulo de la puerta");
    assert.equal(
      material.includes("PROHIBIDO EN EL TITULAR"),
      false,
      "en una oferta no se veta nada del titular: la regla 15 no se juzga ahí",
    );
  }
});

test("el material de una oferta prohíbe escribir del proceso interno y del código", () => {
  const material = construirMaterial(ofertaEntrada());
  assert.match(material, /proceso interno del estudio/);
  assert.match(material, /c[óo]digo/);
});

test("en una oferta la regla 15 no se aplica: el titular puede nombrar el oficio", async () => {
  const titular = "Una página que vende páginas web sin prometer de más";
  const hueco = ASIGNACIONES[1];
  assert.ok(hueco !== undefined);
  assert.equal(hueco.prohibe.oficio, true, "el hueco dos prohíbe el oficio en una página local");

  const { transporte, llamadas } = transporteFalso([JSON.stringify(salida({ titular }))]);
  const resultado = await crearDirector(transporte).pensar(ofertaEntrada(), hueco);

  assert.equal(llamadas.length, 1, "no hay reintento: la regla 15 no rechaza en una oferta");
  assert.equal(resultado.origen, "director");
  assert.equal(resultado.plan.copy.titular, titular);
});

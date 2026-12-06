// Validación del plan publicable, en funciones puras del motor. El servidor las usa
// para decidir el 400 de `/api/publicar`; aquí se prueban sin levantar el servidor.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  crearPlan,
  esFotoValida,
  esRutaSinTope,
  sonCandidatasValidas,
  textosDelPlan,
  textoNoPublicable,
  topeDe,
  urlEnlaceSegura,
} from "../src/motor/index.ts";
// Los topes del recorrido se leen del módulo que los declara: son suyos, y el test
// los compara contra la página real en vez de copiarlos aquí a mano.
import {
  TOPE_NODOS,
  TOPE_PROFUNDIDAD,
  limpiarNoPublicables,
  tieneNoPublicable,
} from "../src/motor/publicable.ts";
import { entradaDemo } from "../src/demo.ts";

function foto(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clave: "tostado-portada",
    alt: "Fachada del local con toldo verde",
    src: "/fotos/hero-01.jpg",
    proporcion: "7/5",
    uso: "portada",
    ...extra,
  };
}

test("esFotoValida acepta una foto correcta y una sin src asignado", () => {
  assert.equal(esFotoValida(foto()), true);
  assert.equal(esFotoValida(foto({ src: "", video: true, poster: "" })), true, "sin src es válida");
  assert.equal(esFotoValida(foto({ video: true, poster: "/fotos/hero-01.jpg" })), true, "poster local");
});

test("esFotoValida rechaza src y poster que no pasan urlMedioSegura", () => {
  assert.equal(esFotoValida(foto({ src: "javascript:alert(1)" })), false, "src javascript:");
  assert.equal(esFotoValida(foto({ video: true, poster: "javascript:alert(1)" })), false, "poster javascript:");
  assert.equal(esFotoValida(foto({ poster: "/fotos/../package.json" })), false, "poster con ..");
  assert.equal(esFotoValida(foto({ src: "ftp://no-permitido.com/x.jpg" })), false, "src ftp: no permitida");
});

test("esFotoValida rechaza alt con controles o de más de 160 caracteres", () => {
  assert.equal(esFotoValida(foto({ alt: "normal\u0000con\u0007control" })), false, "alt con controles");
  assert.equal(esFotoValida(foto({ alt: "x".repeat(161) })), false, "alt de 161");
  assert.equal(esFotoValida(foto({ alt: "x".repeat(160) })), true, "alt de 160 justo pasa");
  assert.equal(esFotoValida(foto({ alt: 42 })), false, "alt que no es texto");
});

test("esFotoValida exige `video` booleano si viene", () => {
  assert.equal(esFotoValida(foto({ video: true })), true);
  assert.equal(esFotoValida(foto({ video: false })), true);
  assert.equal(esFotoValida(foto({ video: "sí" })), false, "video cadena");
  assert.equal(esFotoValida(foto({ video: 1 })), false, "video número");
});

test("esFotoValida rechaza lo que no es una foto", () => {
  assert.equal(esFotoValida(null), false);
  assert.equal(esFotoValida([]), false, "un array no es una foto");
  assert.equal(esFotoValida("foto"), false);
  assert.equal(esFotoValida({ clave: "x" }), false, "faltan campos");
});

test("sonCandidatasValidas acepta hasta 12 y rechaza 13", () => {
  assert.equal(sonCandidatasValidas([]), true, "sin candidatas es válido");
  assert.equal(sonCandidatasValidas([{ src: "/fotos/hero-01.jpg", alt: "fachada" }]), true);
  const doce = Array.from({ length: 12 }, () => ({ src: "/fotos/hero-01.jpg", alt: "" }));
  assert.equal(sonCandidatasValidas(doce), true, "12 candidatas pasan");
  const trece = Array.from({ length: 13 }, () => ({ src: "/fotos/hero-01.jpg", alt: "" }));
  assert.equal(sonCandidatasValidas(trece), false, "13 no");
});

test("sonCandidatasValidas rechaza src insegura y forma rara", () => {
  assert.equal(sonCandidatasValidas([{ src: "javascript:alert(1)", alt: "" }]), false, "src javascript:");
  assert.equal(sonCandidatasValidas([{ src: "/fotos/hero-01.jpg" }]), false, "sin alt");
  assert.equal(sonCandidatasValidas([null]), false, "null no es candidata");
  assert.equal(sonCandidatasValidas("nada"), false, "una cadena no es lista");
});

test("urlEnlaceSegura acepta https, tel, mailto y anclas reales", () => {
  assert.equal(urlEnlaceSegura("https://wa.me/573002147788"), true, "https de WhatsApp");
  assert.equal(urlEnlaceSegura("https://www.google.com/maps/search/?api=1&query=x"), true, "https del mapa");
  assert.equal(urlEnlaceSegura("tel:+573002147788"), true, "tel:");
  assert.equal(urlEnlaceSegura("mailto:hola@cafe.example"), true, "mailto:");
  for (const ancla of ["#carta", "#local", "#horario", "#frase", "#cierre"]) {
    assert.equal(urlEnlaceSegura(ancla), true, `el ancla real ${ancla} no pasa`);
  }
});

test("urlEnlaceSegura rechaza esquemas peligrosos, rutas y anclas inventadas", () => {
  assert.equal(urlEnlaceSegura("javascript:alert(1)"), false, "javascript:");
  assert.equal(urlEnlaceSegura("  JaVaScRiPt:alert(1)"), false, "javascript: con mayúsculas y espacios");
  assert.equal(urlEnlaceSegura("data:text/html;base64,PHNjcmlwdD4="), false, "data:");
  assert.equal(urlEnlaceSegura("//evil.com/x"), false, "//host es esquema relativo");
  assert.equal(urlEnlaceSegura("/p/otro-sitio"), false, "ruta relativa");
  assert.equal(urlEnlaceSegura("otro-sitio"), false, "ruta sin barra");
  assert.equal(urlEnlaceSegura(""), false, "vacía");
  assert.equal(urlEnlaceSegura("   "), false, "solo espacios");
  assert.equal(urlEnlaceSegura("#inventada"), false, "ancla que no existe en la página");
  assert.equal(urlEnlaceSegura("#"), false, "ancla sola");
  assert.equal(urlEnlaceSegura("ftp://no-permitido.example/x"), false, "ftp:");
  assert.equal(urlEnlaceSegura("http://sin-tls.example"), false, "http: sin TLS");
});

// --- Topes del texto publicado: una tabla, no un `if` por campo -------------------
// `textoNoPublicable` es la misma función que usa `/api/publicar` para decidir el
// 400, así que una ruta sin regla se ve aquí antes de verla en el navegador.

function planPublicable(): Record<string, unknown> {
  const copia = structuredClone(crearPlan(entradaDemo())) as unknown as Record<string, unknown>;
  delete copia.id;
  return copia;
}

/** Rompe un texto del plan por su ruta: `copy.titular`, `carta.familias.0.platos.1.nombre`. */
function conTexto(plan: Record<string, unknown>, ruta: string, valor: unknown): Record<string, unknown> {
  const copia = structuredClone(plan) as Record<string, unknown>;
  const partes = ruta.split(".");
  const ultima = partes.pop() ?? "";
  let nodo: unknown = copia;
  for (const parte of partes) {
    nodo = Array.isArray(nodo) ? nodo[Number(parte)] : (nodo as Record<string, unknown>)[parte];
  }
  if (Array.isArray(nodo)) nodo[Number(ultima)] = valor;
  else (nodo as Record<string, unknown>)[ultima] = valor;
  return copia;
}

test("el plan de muestra no tiene un solo texto fuera de su tope", () => {
  assert.equal(textoNoPublicable(planPublicable()), null, "el plan de muestra no se publica");
});

test("topeDe lee la tabla por ruta, con los índices tal cual y sin tope para las URLs", () => {
  assert.deepEqual(topeDe("copy.titular"), { min: 24, max: 68 });
  assert.deepEqual(topeDe("copy.entradilla"), { min: 40, max: 140 });
  assert.deepEqual(topeDe("copy.localParrafos.2"), { max: 260 });
  assert.deepEqual(topeDe("carta.familias.1.platos.3.descripcion"), { max: 200 });
  assert.deepEqual(topeDe("candidatas.detalle.7.alt"), { max: 160 });
  for (const ruta of ["datos.mapa", "fotos.0.src", "copy.navegacion.1.ancla", "datos.slug"]) {
    assert.equal(topeDe(ruta), null, `${ruta} no debe tener tope de caracteres`);
    assert.equal(esRutaSinTope(ruta), true, `${ruta} debe estar declarada como identificador`);
  }
});

test("un carácter de control se rechaza en cualquier texto publicado, no solo en la defensa", () => {
  const plan = planPublicable();
  const rutas = ["copy.titular", "copy.entradilla", "datos.nombre", "copy.localParrafos.0", "datos.testimonio.texto"];
  for (const ruta of rutas) {
    for (const control of ["\u0000", "\u001f", "\u007f"]) {
      const roto = textoNoPublicable(conTexto(plan, ruta, `texto${control}con control`));
      assert.equal(roto?.ruta, ruta, `${ruta} con ${JSON.stringify(control)} no se rechaza`);
      assert.match(roto?.motivo ?? "", /control/);
    }
  }
});

/**
 * Todos los code points del criterio, uno a uno y sacados de sus rangos, no de una
 * muestra: C0, DEL y C1, el guion blando, el marcador árabe, los rellenos de ancho
 * cero con el LRM y el RLM, los separadores de línea y de párrafo, los controles de
 * dirección y el BOM. Si mañana se abre un rango, la prueba lo recorre entero.
 */
function invisibles(): number[] {
  const rangos: [number, number][] = [
    [0x0000, 0x001f], // C0, el salto de línea incluido
    [0x007f, 0x009f], // DEL y los C1, con el U+0085 dentro
    [0x00ad, 0x00ad], // guion blando
    [0x061c, 0x061c], // marcador árabe de orden
    [0x200b, 0x200c], // ancho cero y no-joiner (ZWJ U+200D queda fuera: emoji compuestos)
    [0x200e, 0x200f], // LRM y RLM
    [0x2028, 0x2029], // separador de línea y de párrafo
    [0x202a, 0x202e], // embedding, override y pop de dirección
    [0x2060, 0x2060], // joiner de palabras
    [0x2066, 0x2069], // aislamientos de dirección
    [0xfeff, 0xfeff], // BOM
  ];
  return rangos.flatMap(([desde, hasta]) =>
    Array.from({ length: hasta - desde + 1 }, (_, salto) => desde + salto),
  );
}

/** El code point en la forma en que se lee en un mensaje: `U+202E`. */
function codigo(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

test("los invisibles que no son ASCII también se rechazan: C1, separadores, dirección y BOM", () => {
  const plan = planPublicable();
  const rutas = ["copy.titular", "copy.entradilla", "datos.nombre", "copy.localParrafos.0"];
  /**
   * Un texto de la banda de todas esas rutas (51 caracteres, entre 40 y 68), con el
   * invisible en el sitio de un espacio: el largo no cambia y lo único que puede
   * rechazarlo es el carácter.
   */
  const base = "La barra abre temprano y el molino queda a la vista";
  const conInvisible = (cp: number): string => base.replace(" ", String.fromCodePoint(cp));
  assert.equal(
    [...conInvisible(0x202e)].length,
    [...base].length,
    "la prueba no movió el largo",
  );
  for (const ruta of rutas) {
    assert.equal(textoNoPublicable(conTexto(plan, ruta, base)), null, `${ruta} limpia no pasa`);
    for (const cp of invisibles()) {
      const roto = textoNoPublicable(conTexto(plan, ruta, conInvisible(cp)));
      assert.equal(roto?.ruta, ruta, `${ruta} con ${codigo(cp)} no se rechaza`);
      assert.match(roto?.motivo ?? "", /control/, `${ruta} con ${codigo(cp)} no dice por qué`);
    }
  }
});

/**
 * Los añadidos al criterio —guion blando, marcador árabe de orden, ancho cero con el
 * LRM y el RLM, y el joiner de palabras— son los que se colaban por el `alt`: la
 * foto se validaba con una lista solo ASCII. Aquí van en las dos rutas de `alt`, una
 * por foto y otra por candidata, que son las que llegan del navegador.
 */
test("cada invisible añadido se rechaza también en el alt de una foto y de una candidata", () => {
  const plan = planPublicable();
  // U+200D (ZWJ) ya no está: es el pegamento de los emoji compuestos y se deja pasar.
  for (const cp of [0x00ad, 0x061c, 0x200b, 0x200c, 0x200e, 0x200f, 0x2060]) {
    const alt = `Barra del café${String.fromCodePoint(cp)} con taburetes`;
    for (const ruta of ["fotos.0.alt", "candidatas.portada.0.alt", "candidatas.local.2.alt"]) {
      const roto = textoNoPublicable(conTexto(plan, ruta, alt));
      assert.equal(roto?.ruta, ruta, `${ruta} con ${codigo(cp)} no se rechaza`);
      assert.match(roto?.motivo ?? "", /control/, `${ruta} con ${codigo(cp)} no dice por qué`);
    }
    assert.equal(esFotoValida(foto({ alt })), false, `esFotoValida aceptó un alt con ${codigo(cp)}`);
    assert.equal(esFotoValida(foto({ alt: `Portada${String.fromCodePoint(cp)} del local` })), false);
  }
});

test("el ZWJ (U+200D) pasa intacto: es el pegamento de los emoji compuestos", () => {
  const plan = planPublicable();
  // 👨‍👩‍👧 y 🧑‍🍳 se forman con U+200D entre sus partes; sin él se rompen en glifos sueltos.
  const frase = "Familia 👨\u200D👩\u200D👧 y cocinero 🧑\u200D🍳 bienvenidos";
  assert.equal(tieneNoPublicable(frase), false, "el ZWJ entró en el criterio de no-publicables");
  assert.equal(limpiarNoPublicables(frase), frase, "limpiarNoPublicables tocó el ZWJ");
  for (const ruta of ["fotos.0.alt", "candidatas.local.0.alt", "copy.titular"]) {
    // copy.titular necesita entre 24 y 68 caracteres; la frase tiene ese largo.
    if (ruta === "copy.titular") {
      const titulo = "Familiar 👨\u200D👩\u200D👧 y cocinero 🧑\u200D🍳";
      assert.equal(textoNoPublicable(conTexto(plan, ruta, titulo)), null, `${ruta} rechaza un emoji ZWJ`);
    } else {
      assert.equal(textoNoPublicable(conTexto(plan, ruta, frase)), null, `${ruta} rechaza un emoji ZWJ`);
    }
  }
  // U+200C (no-joiner) sigue rechazándose
  assert.equal(tieneNoPublicable("texto\u200Ccon nojoiner"), true, "el no-joiner dejó de rechazarse");
});

test("un emoji con selector de variación y un alt con acentos pasan intactos", () => {
  const plan = planPublicable();
  // U+FE0F no es un invisible que se borra: es lo que hace que el ☕ se pinte como
  // emoji. Los acentos y la eñe, tampoco. El criterio es «no se lee», no «no es ASCII».
  const alt = "Barra del café — ☕\uFE0F y la eñe del cartel";
  const emoji = "☕\uFE0F";
  assert.equal(tieneNoPublicable(emoji), false, "el selector de variación entró en el criterio");
  assert.equal(limpiarNoPublicables(alt), alt, "la limpieza tocó un alt que no tenía nada");
  for (const ruta of ["fotos.0.alt", "candidatas.local.0.alt"]) {
    assert.equal(textoNoPublicable(conTexto(plan, ruta, alt)), null, `${ruta} rechaza un emoji ☕️`);
  }
  assert.equal(esFotoValida(foto({ alt })), true, "esFotoValida rechaza un alt con acento y emoji");
  assert.equal(limpiarNoPublicables("Casa\u200Fde café"), "Casade café", "el RLM sobrevive a la limpieza");
  assert.equal(tieneNoPublicable(""), false, "la cadena vacía lleva un invisible");
  assert.equal(limpiarNoPublicables(""), "", "limpiar la cadena vacía no la deja vacía");
});

test("un acento, una eñe, un emoji y un guion largo siguen pasando intactos", () => {
  const plan = planPublicable();
  // Lo que se lee y no está en ASCII: ni se rechaza ni cambia de largo al medirse.
  const conMarca = "Café de la sierra, eñe y guion largo — 🙂 ¡abrimos ya!";
  const cuantos = [...conMarca].length;
  assert.ok(cuantos >= 24 && cuantos <= 68, "la prueba necesita un titular en su banda");
  for (const ruta of ["copy.titular", "copy.entradilla", "datos.nombre", "copy.localParrafos.0"]) {
    assert.equal(
      textoNoPublicable(conTexto(plan, ruta, conMarca)),
      null,
      `${ruta} rechaza un acento, una eñe, un emoji o el guion largo`,
    );
  }
});

test("el tope de cada campo es el del contrato, y justo en el borde pasa", () => {
  const plan = planPublicable();
  // ruta, longitud que cabe, longitud que ya no
  const casos: [string, number, number][] = [
    ["copy.titular", 24, 69],
    ["copy.entradilla", 140, 141],
    ["copy.localParrafos.0", 260, 300],
    ["datos.nombre", 80, 81],
    ["datos.direccion", 160, 161],
    ["datos.telefonoTexto", 40, 41],
    ["datos.testimonio.texto", 400, 401],
    ["carta.familias.0.platos.1.nombre", 80, 81],
    ["fotos.0.alt", 160, 161],
    ["candidatas.local.0.alt", 160, 161],
  ];
  for (const [ruta, cabe, noCabe] of casos) {
    assert.equal(textoNoPublicable(conTexto(plan, ruta, "x".repeat(cabe))), null, `${ruta} de ${cabe} no pasa`);
    const roto = textoNoPublicable(conTexto(plan, ruta, "x".repeat(noCabe)));
    assert.equal(roto?.ruta, ruta, `${ruta} de ${noCabe} pasa`);
    assert.match(roto?.motivo ?? "", new RegExp(`${noCabe} caracteres`));
  }
});

test("el mínimo del contrato también se exige: titular y entradilla cortos no publican", () => {
  const plan = planPublicable();
  assert.equal(textoNoPublicable(conTexto(plan, "copy.titular", "x".repeat(23)))?.ruta, "copy.titular");
  assert.equal(textoNoPublicable(conTexto(plan, "copy.entradilla", "x".repeat(39)))?.ruta, "copy.entradilla");
});

test("los párrafos son de uno a tres, y se cuentan antes de medirlos", () => {
  const plan = planPublicable();
  for (const cuantos of [0, 4]) {
    const roto = textoNoPublicable(conTexto(plan, "copy.localParrafos", Array.from({ length: cuantos }, () => "x".repeat(100))));
    assert.equal(roto?.ruta, "copy.localParrafos", `${cuantos} párrafos pasan`);
    assert.match(roto?.motivo ?? "", /entre 1 y 3/);
  }
});

test("un texto publicado que no esté en la tabla no se publica: falla cerrado", () => {
  const plan = planPublicable();
  const roto = textoNoPublicable(conTexto(plan, "copy.desconocido", "x".repeat(10)));
  assert.equal(roto?.ruta, "copy.desconocido");
  assert.match(roto?.motivo ?? "", /no tiene tope declarado/);

  // Lo que el cliente añade fuera de las ramas publicadas no se mira: no llega a la página.
  assert.equal(textoNoPublicable({ ...plan, ajeno: "x".repeat(5000) }), null);
});

// --- Los topes del recorrido: un plan hostil se rechaza, no tumba el proceso ----
// `/api/publicar` acepta 512 KiB de JSON sin auth. Un cuerpo así de anidado hacía
// que el recorrido recursivo agotara la pila y el cliente viera un 500 por el
// proceso muerto; ahora se corta con un motivo, como cualquier otro rechazo.

/** Un objeto de `niveles` pisos, con una hoja de texto al fondo. */
function anidado(niveles: number): Record<string, unknown> {
  let hondo: unknown = "x";
  for (let i = 0; i < niveles; i++) hondo = { hijo: hondo };
  return hondo as Record<string, unknown>;
}

test("un objeto con 5.000 niveles devuelve motivo en vez de lanzar RangeError", () => {
  const plan = planPublicable();
  const copia = structuredClone(plan) as Record<string, unknown>;
  (copia.copy as Record<string, unknown>).hondo = anidado(5000);

  const roto = ((): ReturnType<typeof textoNoPublicable> => {
    try {
      return textoNoPublicable(copia);
    } catch (error) {
      assert.fail(`el recorrido no puede lanzar: ${(error as Error).constructor.name}`);
    }
  })();
  assert.notEqual(roto, null, "un plan de 5.000 niveles no se publica");
  assert.match(roto!.ruta, /^copy\.hondo(\.hijo)+$/, "el motivo tiene que traer la ruta donde se pasó");
  assert.match(roto!.motivo, /niveles/);
  assert.ok(TOPE_PROFUNDIDAD < 5000, "el tope tiene que estar muy por debajo de la pila");
});

test("un objeto normal de página sigue pasando el recorrido", () => {
  const plan = planPublicable();
  assert.equal(textoNoPublicable(plan), null, "la página de muestra no se rompe");
  assert.equal(textoNoPublicable({ ...plan, ajeno: anidado(5000) }), null, "fuera de las ramas publicadas no se mira");
});

test("un plan con más nodos de los permitidos se rechaza con su motivo", () => {
  const plan = planPublicable();
  const copia = structuredClone(plan) as Record<string, unknown>;
  // Dos nodos por entrada más el arreglo: con el tope y un pelo de más ya no es página.
  copia.omitidas = Array.from({ length: TOPE_NODOS + 10 }, (_, i) => ({ id: `s${i}`, motivo: "x" }));

  const roto = textoNoPublicable(copia);
  assert.notEqual(roto, null, "un plan de más de TOPE_NODOS nodos no se publica");
  assert.match(roto!.ruta, /^omitidas/, "el motivo tiene que traer la ruta donde se pasó");
  assert.match(roto!.motivo, /nodos/);
  assert.equal(textosDelPlan(copia).exceso?.ruta, roto!.ruta);
});

test("una página real no se acerca a los topes: carta de 3 familias, 12 platos y horario de 7 tramos", () => {
  const plan = structuredClone(planPublicable()) as Record<string, unknown>;
  const carta = plan.carta as Record<string, unknown>;
  carta.familias = ["Desayunos", "Salados", "Dulces"].map((nombre) => ({
    nombre,
    platos: Array.from({ length: 4 }, (_, i) => ({
      nombre: `Plato ${i + 1} de la casa`,
      descripcion: "Una descripción de plato como la del contrato, de largo normal.",
      precio: 9000 + i * 1000,
    })),
  }));
  (plan.datos as Record<string, unknown>).horario = Array.from({ length: 7 }, (_, i) => ({
    dia: `Día ${i + 1}`,
    horas: "6:30 — 20:00",
  }));

  const recorrido = textosDelPlan(plan);
  assert.equal(recorrido.exceso, null, "una página real no puede pasarse de ningún tope");
  assert.equal(textoNoPublicable(plan), null, "y menos aún rechazarse");

  // «No se acerca» medido: sobra sitio para diez veces esa carta en nodos, y la
  // ruta más honda del contrato está a la mitad del tope de profundidad.
  assert.ok(
    recorrido.visitados * 10 < TOPE_NODOS,
    `la página real visita ${recorrido.visitados} nodos de ${TOPE_NODOS}`,
  );
  assert.equal(recorrido.profundidad, 6, "la ruta más honda es carta.familias.N.platos.N.descripcion");
  assert.ok(
    recorrido.profundidad * 2 <= TOPE_PROFUNDIDAD,
    `la página real anida ${recorrido.profundidad} niveles de ${TOPE_PROFUNDIDAD}`,
  );
});

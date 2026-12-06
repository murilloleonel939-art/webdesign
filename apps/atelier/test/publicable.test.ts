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
import { TOPE_NODOS, TOPE_PROFUNDIDAD } from "../src/motor/publicable.ts";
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

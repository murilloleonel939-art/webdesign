// Pruebas de las sugerencias: una regla, un cambio aplicable.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  acortarTitular,
  crearPlan,
  entradaVacia,
  sugerencias,
  totalPlatos,
} from "../src/motor/index.ts";
import {
  EDICIONES_VACIAS,
  ORDEN_ANATOMIA,
  anclaDe,
  aplicarEdiciones,
  aplicarSugerencia,
  esFotoValida,
  platosDe,
  sonCandidatasValidas,
  urlEnlaceSegura,
} from "../src/motor/index.ts";
import type { Carta, EntradaNegocio, Foto, Plan } from "../src/motor/index.ts";

const FRASE = "una cafetería en Barranquilla";

function entradaCompleta(): EntradaNegocio {
  return {
    ...entradaVacia(FRASE),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [{ dia: "Lunes a jueves", horas: "6:30 — 20:00" }],
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  };
}

function planVacio(): Plan {
  return crearPlan(entradaVacia(FRASE));
}

test("al plan vacío le faltan horario, dirección y teléfono, y van primero", () => {
  const lista = sugerencias(planVacio());
  const reglas = lista.map((sugerencia) => sugerencia.regla);
  assert.ok(reglas.includes("falta-horario"));
  assert.ok(reglas.includes("falta-direccion"));
  assert.ok(reglas.includes("falta-telefono"));
  assert.equal(lista[0]?.impacto, "alta");
  const horario = lista.find((sugerencia) => sugerencia.regla === "falta-horario");
  assert.deepEqual(horario?.accion, {
    tipo: "pedir-dato",
    campo: "horario",
    pregunta: "¿Qué días y a qué horas abres?",
  });
});

test("un plan completo no arrastra sugerencias de datos que faltan", () => {
  const reglas = sugerencias(crearPlan(entradaCompleta())).map((sugerencia) => sugerencia.regla);
  assert.equal(reglas.includes("falta-horario"), false);
  assert.equal(reglas.includes("falta-direccion"), false);
  assert.equal(reglas.includes("falta-telefono"), false);
});

test("los precios sin precio se numeran", () => {
  const base = crearPlan(entradaCompleta());
  const carta: Carta = {
    familias: [
      {
        nombre: "Espresso",
        platos: [
          { nombre: "Espresso solo", descripcion: "", precio: null },
          { nombre: "Cortado", descripcion: "", precio: 7000 },
        ],
      },
      {
        nombre: "Del horno",
        platos: [
          { nombre: "Croissant", descripcion: "", precio: null },
          { nombre: "Pan de bono", descripcion: "", precio: 3500 },
          { nombre: "Torta", descripcion: "", precio: 8000 },
        ],
      },
    ],
  };
  const lista = sugerencias({ ...base, carta });
  const sugerencia = lista.find((candidata) => candidata.regla === "precios-sin-precio");
  assert.ok(sugerencia !== undefined);
  assert.deepEqual(sugerencia.accion, {
    tipo: "numerar-precios",
    platos: ["Espresso solo", "Croissant"],
  });
});

test("un titular de más de 60 caracteres propone uno corto", () => {
  const base = crearPlan(entradaCompleta());
  const largo = "Café de origen tostado a mano en Barranquilla, todos los martes por la mañana";
  const lista = sugerencias({ ...base, copy: { ...base.copy, titular: largo } });
  const sugerencia = lista.find((candidata) => candidata.regla === "titular-largo");
  assert.ok(sugerencia !== undefined);
  assert.equal(sugerencia.accion.tipo, "acortar-titular");
  if (sugerencia.accion.tipo === "acortar-titular") {
    assert.ok(sugerencia.accion.propuesta.length <= 56);
    assert.ok(sugerencia.accion.propuesta.length > 20);
    assert.equal(sugerencia.accion.propuesta, sugerencia.accion.propuesta.trim());
  }
});

test("acortarTitular no corta palabras ni deja signos colgando", () => {
  assert.equal(acortarTitular("Café corto"), "Café corto");
  assert.equal(
    acortarTitular("Tostamos los martes y molemos cuando pides, sin excepción, en El Prado"),
    "Tostamos los martes y molemos cuando pides, sin",
  );
});

test("con una sola foto se proponen tres del mismo oficio", () => {
  const base = crearPlan(entradaCompleta());
  const primera = base.fotos[0];
  assert.ok(primera !== undefined);
  const lista = sugerencias({ ...base, fotos: [primera] });
  const sugerencia = lista.find((candidata) => candidata.regla === "una-sola-foto");
  assert.ok(sugerencia !== undefined);
  if (sugerencia.accion.tipo === "anadir-fotos") {
    assert.equal(sugerencia.accion.claves.length, 3);
    assert.deepEqual(sugerencia.accion.claves, ["tostado-portada", "tostado-local", "tostado-detalle"]);
  }
});

test("una sección sin trabajo se retira", () => {
  const base = crearPlan(entradaCompleta());
  const lista = sugerencias({ ...base, copy: { ...base.copy, localParrafos: [] } });
  const sugerencia = lista.find((candidata) => candidata.regla === "seccion-sin-trabajo");
  assert.ok(sugerencia !== undefined);
  assert.deepEqual(sugerencia.accion, { tipo: "retirar-seccion", seccion: "local" });
});

test("la retícula divide el número de platos y no deja huérfanos", () => {
  const base = crearPlan(entradaCompleta());
  const deCuatro: Carta = {
    familias: [
      {
        nombre: "Del horno",
        platos: [
          { nombre: "Uno", descripcion: "", precio: 1000 },
          { nombre: "Dos", descripcion: "", precio: 2000 },
          { nombre: "Tres", descripcion: "", precio: 3000 },
          { nombre: "Cuatro", descripcion: "", precio: 4000 },
        ],
      },
    ],
  };
  assert.equal(totalPlatos(deCuatro), 4);
  // Con dos columnas ya puestas no se propone nada: repetirla sería un consejo vacío.
  const conCuatro = sugerencias({ ...base, carta: deCuatro });
  assert.equal(
    conCuatro.some((candidata) => candidata.regla === "reticula-huerfana"),
    false,
    "propone la retícula que ya está puesta",
  );
  const conTres = sugerencias({ ...base, carta: deCuatro, reticulaCarta: 3 });
  assert.deepEqual(
    conTres.find((candidata) => candidata.regla === "reticula-huerfana")?.accion,
    { tipo: "reticula", columnas: 2 },
  );

  const deSeis: Carta = {
    familias: [
      {
        nombre: "Del horno",
        platos: Array.from({ length: 6 }, (_, indice) => ({
          nombre: `Plato ${indice}`,
          descripcion: "",
          precio: 1000 * (indice + 1),
        })),
      },
    ],
  };
  const conSeis = sugerencias({ ...base, carta: deSeis });
  assert.equal(
    conSeis.some((candidata) => candidata.regla === "reticula-huerfana"),
    false,
  );
});

test("las sugerencias se ordenan por impacto", () => {
  const lista = sugerencias(planVacio());
  const pesos = lista.map((sugerencia) => ({ alta: 0, media: 1, baja: 2 })[sugerencia.impacto]);
  assert.deepEqual(pesos, [...pesos].sort((a, b) => a - b));
});

// --- El contrato del Director -------------------------------------------------
// Copia fiel de `esPlanPublicable` (src/server.ts, privada) más las reglas de
// `validacion.ts` que siguen mandando sobre el plan ya editado. Una sugerencia que
// deje un plan que no pasa por aquí no es un consejo: es una página que no se publica.

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function todosTexto(crudo: Record<string, unknown>, campos: string[]): boolean {
  return campos.every((campo) => typeof crudo[campo] === "string");
}

function aceptaServidor(crudo: unknown): boolean {
  if (!esObjeto(crudo)) return false;
  if (crudo.reticulaCarta !== 2 && crudo.reticulaCarta !== 3) return false;
  if (crudo.gesto !== "foto-completa" && crudo.gesto !== "partida" && crudo.gesto !== "tipografica") return false;
  if (typeof crudo.frase !== "string" || typeof crudo.oficio !== "string") return false;
  if (typeof crudo.sector !== "string") return false;
  if (typeof crudo.defensa !== "string") return false;
  if (/[\u0000-\u001f\u007f]/.test(crudo.defensa)) return false;
  if ([...crudo.defensa.trim()].length > 140) return false;

  const direccion = crudo.direccion;
  if (!esObjeto(direccion)) return false;
  if (direccion.id !== "tostado" && direccion.id !== "acero" && direccion.id !== "sala") return false;
  if (!esObjeto(direccion.display) || !esObjeto(direccion.texto) || !esObjeto(direccion.datos)) return false;
  if (!todosTexto(direccion, ["etiqueta", "usos", "papel", "tinta", "acento"])) return false;

  const datos = crudo.datos;
  if (!esObjeto(datos)) return false;
  if (
    !todosTexto(datos, [
      "nombre",
      "ciudad",
      "telefono",
      "telefonoTexto",
      "telefonoEnlace",
      "whatsapp",
      "direccion",
      "mapa",
      "slug",
    ])
  ) {
    return false;
  }
  if (!Array.isArray(datos.horario)) return false;
  if (!datos.horario.every((tramo) => esObjeto(tramo) && todosTexto(tramo, ["dia", "horas"]))) return false;
  for (const campo of ["telefonoEnlace", "whatsapp", "mapa"]) {
    const valor = datos[campo];
    if (typeof valor !== "string") return false;
    if (valor !== "" && !urlEnlaceSegura(valor)) return false;
  }
  if (datos.testimonio !== null) {
    if (!esObjeto(datos.testimonio) || !todosTexto(datos.testimonio, ["texto", "autor"])) return false;
  }

  const copy = crudo.copy;
  if (!esObjeto(copy)) return false;
  if (
    !todosTexto(copy, [
      "titular",
      "entradilla",
      "llamadaPrimaria",
      "llamadaSecundaria",
      "cartaTitulo",
      "cartaNota",
      "localTitulo",
      "horarioTitulo",
      "horarioNota",
      "testimonioTitulo",
      "pie",
    ])
  ) {
    return false;
  }
  if (!Array.isArray(copy.navegacion)) return false;
  if (!copy.navegacion.every((enlace) => esObjeto(enlace) && todosTexto(enlace, ["etiqueta", "ancla"]))) {
    return false;
  }
  if (!copy.navegacion.every((enlace) => urlEnlaceSegura((enlace as { ancla: string }).ancla))) return false;
  if (typeof copy.titular !== "string") return false;
  const letrasDelTitular = [...copy.titular.trim()].length;
  if (letrasDelTitular < 24 || letrasDelTitular > 68) return false;
  if (!Array.isArray(copy.localParrafos) || !copy.localParrafos.every((p) => typeof p === "string")) return false;
  if (!esObjeto(copy.cierre) || !todosTexto(copy.cierre, ["titulo", "texto", "accion"])) return false;

  const carta = crudo.carta;
  if (!esObjeto(carta) || !Array.isArray(carta.familias)) return false;
  for (const familia of carta.familias) {
    if (!esObjeto(familia) || typeof familia.nombre !== "string" || !Array.isArray(familia.platos)) return false;
    for (const plato of familia.platos) {
      if (!esObjeto(plato) || !todosTexto(plato, ["nombre", "descripcion"])) return false;
      if (plato.precio !== null && typeof plato.precio !== "number") return false;
    }
  }

  const fotos = crudo.fotos;
  if (!Array.isArray(fotos) || fotos.length > 6) return false;
  if (!fotos.every((foto) => esFotoValida(foto))) return false;

  const candidatas = crudo.candidatas;
  if (!esObjeto(candidatas)) return false;
  for (const uso of ["portada", "local", "detalle"]) {
    if (!sonCandidatasValidas(candidatas[uso])) return false;
  }

  if (!Array.isArray(crudo.secciones)) return false;
  if (!crudo.secciones.every((seccion) => esObjeto(seccion) && todosTexto(seccion, ["id", "titulo", "variante"]))) {
    return false;
  }
  return Array.isArray(crudo.omitidas);
}

/** Las reglas de `validacion.ts` que el plan editado sigue teniendo que cumplir. */
function fallosDeContrato(plan: Plan): string[] {
  const fallos: string[] = [];
  const platos = platosDe(plan.carta).length;
  if (plan.columnas !== 2 && plan.columnas !== 3) fallos.push(`columnas ${String(plan.columnas)}`);
  if (plan.reticulaCarta !== 2 && plan.reticulaCarta !== 3) fallos.push(`retícula ${plan.reticulaCarta}`);
  if (plan.reticulaCarta === 3 && platos < 6) fallos.push(`tres columnas con ${platos} platos`);
  const conPortada = plan.fotos.some((foto) => foto.uso === "portada");
  if (plan.gesto === "foto-completa" && !conPortada) fallos.push("foto-completa sin foto de portada");
  if (plan.gesto === "tipografica" && conPortada) fallos.push("tipografica con foto de portada");
  const ids = plan.secciones.map((seccion) => seccion.id);
  if (ids.length < 4 || ids.length > 8) fallos.push(`secciones ${ids.length}`);
  if (new Set(ids).size !== ids.length) fallos.push("secciones repetidas");
  const fuera = ids.filter((id) => !ORDEN_ANATOMIA.includes(id));
  if (fuera.length > 0) fallos.push(`secciones fuera de la anatomía: ${fuera.join(", ")}`);
  const anclas = new Set(ids.map((id) => anclaDe(id)));
  for (const enlace of plan.copy.navegacion) {
    if (!anclas.has(enlace.ancla)) fallos.push(`enlace a ${enlace.ancla}, que no está en la página`);
  }
  return fallos;
}

function cartaDe(platos: number, precios: (number | null)[] = []): Carta {
  return {
    familias: [
      {
        nombre: "De la casa",
        platos: Array.from({ length: platos }, (_, indice) => ({
          nombre: `Plato ${indice}`,
          descripcion: "",
          precio: precios[indice] === undefined ? 1000 * (indice + 1) : precios[indice],
        })),
      },
    ],
  };
}

// La demo es la página que se ve al abrir el estudio: es sobre la que se juzga.
import { entradaDemo } from "../src/demo.ts";

function reglasDe(plan: Plan): string[] {
  return sugerencias(plan).map((sugerencia) => sugerencia.regla);
}

test("la página de ejemplo trae sugerencias distintas y ordenadas por impacto", () => {
  const lista = sugerencias(crearPlan(entradaDemo()));
  assert.ok(lista.length >= 2, `la demo solo ofrece ${lista.length} sugerencia(s)`);

  const ids = lista.map((sugerencia) => sugerencia.id);
  assert.equal(new Set(ids).size, ids.length, `hay sugerencias repetidas: ${ids.join(", ")}`);

  const pesos = lista.map((sugerencia) => ({ alta: 0, media: 1, baja: 2 })[sugerencia.impacto]);
  assert.deepEqual(pesos, [...pesos].sort((a, b) => a - b), "no van ordenadas por impacto");
  assert.ok(lista.every((sugerencia) => sugerencia.texto.trim() !== ""), "hay una sugerencia sin texto");
  // La demo tiene los datos y ocho platos: su retícula ya está en un reparto limpio y
  // no se le inventa un consejo que no cambiaría nada.
  assert.deepEqual(
    lista.map((sugerencia) => sugerencia.regla),
    ["entradilla-dos-frases", "navegacion-sin-cierre"],
  );
});

test("ninguna sugerencia se repite después de aplicarla", () => {
  const respuestas: Record<string, string> = {
    horario: "Lunes a sábado, 7:00 — 19:00",
    direccion: "Calle 42 #11-08, Centro",
    telefono: "300 555 1122",
  };
  const planes: { nombre: string; plan: Plan }[] = [
    { nombre: "demo", plan: crearPlan(entradaDemo()) },
    { nombre: "vacío", plan: planVacio() },
  ];

  for (const { nombre, plan } of planes) {
    for (const sugerencia of sugerencias(plan)) {
      const campo = sugerencia.accion.tipo === "pedir-dato" ? sugerencia.accion.campo : "";
      const ediciones = aplicarSugerencia(plan, EDICIONES_VACIAS, sugerencia, respuestas[campo] ?? "");
      const despues = aplicarEdiciones(plan, ediciones);
      assert.equal(
        reglasDe(despues).includes(sugerencia.regla),
        false,
        `en el plan ${nombre} la sugerencia ${sugerencia.regla} vuelve a salir después de aplicarla`,
      );
    }
  }
});

test("la retícula deja de proponerse cuando ya está puesta", () => {
  // Una retícula heredada de cuatro columnas: el contrato solo admite dos o tres.
  const base: Plan = { ...crearPlan(entradaDemo()), reticulaCarta: 4 };
  const paraOcho = sugerencias(base).find((sugerencia) => sugerencia.regla === "reticula-huerfana");
  assert.ok(paraOcho !== undefined, "una retícula fuera de contrato no se propone arreglar");
  const aplicada = aplicarEdiciones(base, aplicarSugerencia(base, EDICIONES_VACIAS, paraOcho));
  assert.equal(
    aplicada.reticulaCarta,
    paraOcho.accion.tipo === "reticula" ? paraOcho.accion.columnas : -1,
  );
  assert.equal(reglasDe(aplicada).includes("reticula-huerfana"), false, "la retícula aplicada se propone otra vez");
  assert.deepEqual(fallosDeContrato(aplicada), [], "la retícula aplicada sigue fuera de contrato");
});

test("la retícula nunca propone fuera del contrato: dos, o tres con seis platos", () => {
  const base = crearPlan(entradaCompleta());
  let propuestas = 0;
  for (const platos of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    for (const actual of [2, 3, 4]) {
      const plan: Plan = { ...base, carta: cartaDe(platos), reticulaCarta: actual };
      const sugerencia = sugerencias(plan).find((candidata) => candidata.regla === "reticula-huerfana");
      if (sugerencia === undefined) continue;
      assert.ok(sugerencia.accion.tipo === "reticula", "la retícula no propone columnas");
      if (sugerencia.accion.tipo !== "reticula") continue;
      const columnas = sugerencia.accion.columnas;
      assert.ok(columnas === 2 || columnas === 3, `propone ${columnas} columnas con ${platos} platos`);
      assert.notEqual(columnas, actual, `propone ${columnas}, que es la que ya está puesta`);
      if (columnas === 3) assert.ok(platos >= 6, `tres columnas con ${platos} platos`);
      // Si la retícula puesta ya era legal, la propuesta no puede dejar una huérfana.
      // Fuera de contrato, primero se corrige la regla y después la estética.
      const legal = actual === 2 || (actual === 3 && platos >= 6);
      if (legal) assert.notEqual(platos % columnas, 1, `${platos} platos en ${columnas} columnas deja una huérfana`);

      const despues = aplicarEdiciones(plan, aplicarSugerencia(plan, EDICIONES_VACIAS, sugerencia));
      assert.equal(despues.reticulaCarta, columnas, "la retícula aplicada no es la propuesta");
      assert.deepEqual(fallosDeContrato(despues), [], `con ${platos} platos la retícula deja el plan roto`);
      propuestas += 1;
    }
  }
  assert.ok(propuestas > 0, "no se propuso ninguna retícula en ningún caso");
});

test("aplicar cualquier sugerencia deja un plan que el servidor publica", () => {
  const respuestas: Record<string, string> = {
    horario: "Lunes a sábado, 7:00 — 19:00",
    direccion: "Calle 42 #11-08, Centro",
    telefono: "300 555 1122",
  };
  const demo = crearPlan(entradaDemo());
  const primera = demo.fotos[0];
  assert.ok(primera !== undefined);
  const casos: { nombre: string; plan: Plan }[] = [
    { nombre: "demo", plan: demo },
    { nombre: "vacío", plan: planVacio() },
    {
      nombre: "sin banco de fotos",
      plan: crearPlan({ ...entradaVacia("un centro de bienestar en Cali"), nombre: "Luna" }),
    },
    { nombre: "cuatro platos", plan: { ...demo, carta: cartaDe(4) } },
    { nombre: "siete platos", plan: { ...demo, carta: cartaDe(7) } },
    { nombre: "nueve platos", plan: { ...demo, carta: cartaDe(9) } },
    { nombre: "local vacío", plan: { ...demo, copy: { ...demo.copy, localParrafos: [] } } },
    { nombre: "una sola foto", plan: { ...demo, fotos: [primera] } },
    {
      nombre: "portada tipográfica sin foto de portada",
      plan: { ...demo, gesto: "tipografica", fotos: demo.fotos.filter((foto) => foto.uso !== "portada") },
    },
  ];

  let comprobadas = 0;
  for (const { nombre, plan } of casos) {
    assert.deepEqual(fallosDeContrato(plan), [], `el caso ${nombre} ya venía roto`);
    assert.equal(aceptaServidor(plan), true, `el caso ${nombre} ya venía roto para el servidor`);
    for (const sugerencia of sugerencias(plan)) {
      const campo = sugerencia.accion.tipo === "pedir-dato" ? sugerencia.accion.campo : "";
      const ediciones = aplicarSugerencia(plan, EDICIONES_VACIAS, sugerencia, respuestas[campo] ?? "");
      const despues = aplicarEdiciones(plan, ediciones);
      assert.deepEqual(
        fallosDeContrato(despues),
        [],
        `en el caso ${nombre} la sugerencia ${sugerencia.regla} deja el plan fuera de contrato`,
      );
      assert.equal(
        aceptaServidor(despues),
        true,
        `en el caso ${nombre} la sugerencia ${sugerencia.regla} deja un plan que el servidor rechaza`,
      );
      comprobadas += 1;
    }
  }
  assert.ok(comprobadas >= 15, `solo se comprobaron ${comprobadas} sugerencias`);
});

test("no se retira la portada ni la cabecera: son el marco de la página", () => {
  const base = crearPlan(entradaCompleta());
  const sinTitular: Plan = { ...base, copy: { ...base.copy, titular: "" } };
  assert.equal(
    sugerencias(sinTitular).some(
      (sugerencia) => sugerencia.accion.tipo === "retirar-seccion" && sugerencia.accion.seccion === "portada",
    ),
    false,
    "retirar la portada deja la página sin titular, y el servidor no la publica",
  );
  const sinNombre: Plan = { ...base, datos: { ...base.datos, nombre: "" } };
  assert.equal(
    sugerencias(sinNombre).some(
      (sugerencia) => sugerencia.accion.tipo === "retirar-seccion" && sugerencia.accion.seccion === "cabecera",
    ),
    false,
    "retirar la cabecera se lleva por delante el nombre y la navegación",
  );
});

test("no se retira una sección si la página se queda por debajo de cuatro", () => {
  const base = crearPlan(entradaCompleta());
  const cinco = base.secciones.filter((seccion) =>
    ["cabecera", "portada", "barra", "local", "cierre"].includes(seccion.id),
  );
  const plan: Plan = {
    ...base,
    secciones: cinco,
    copy: { ...base.copy, localParrafos: [], cierre: { titulo: "", texto: "", accion: "" } },
  };
  const retiradas = sugerencias(plan).filter((sugerencia) => sugerencia.accion.tipo === "retirar-seccion");
  assert.equal(retiradas.length, 1, `se proponen ${retiradas.length} retiradas para una página de cinco secciones`);
  let despues = plan;
  for (const sugerencia of retiradas) {
    despues = aplicarEdiciones(despues, aplicarSugerencia(despues, EDICIONES_VACIAS, sugerencia));
  }
  assert.ok(despues.secciones.length >= 4, `la página se quedó en ${despues.secciones.length} secciones`);
});

test("sin banco de fotos no se propone añadir fotos, y con portada tipográfica tampoco", () => {
  const sinBanco = crearPlan({ ...entradaVacia("un centro de bienestar en Cali"), nombre: "Luna" });
  const foto: Foto = {
    clave: "acero-portada",
    alt: "Foto de Luna",
    src: "/fotos/hero-01.jpg",
    proporcion: "7/5",
    uso: "portada",
  };
  const unaFoto: Plan = { ...sinBanco, fotos: [foto] };
  assert.equal(reglasDe(unaFoto).includes("una-sola-foto"), false, "propone tres fotos que este oficio no tiene");

  const completo = crearPlan(entradaCompleta());
  const tipografica: Plan = {
    ...completo,
    gesto: "tipografica",
    fotos: completo.fotos.filter((otra) => otra.uso !== "portada"),
  };
  assert.equal(
    reglasDe(tipografica).includes("una-sola-foto"),
    false,
    "reponer las tres fotos rompería el gesto tipográfico (regla 10)",
  );
});

test("sin ningún precio de referencia no se propone numerar precios", () => {
  const base = crearPlan(entradaCompleta());
  const sinPrecios: Plan = { ...base, carta: cartaDe(3, [null, null, null]) };
  assert.equal(
    reglasDe(sinPrecios).includes("precios-sin-precio"),
    false,
    "no hay mediana con la que numerar y la sugerencia no cambiaría nada",
  );
});

test("la sugerencia de navegación nombra la última entrada real de la cabecera", () => {
  // Sin horario ni dirección la cabecera termina en «El local», no en «Horario».
  const base = crearPlan({ ...entradaVacia(FRASE), nombre: "Café Matamba" });
  const ultimo = base.copy.navegacion.at(-1);
  assert.ok(ultimo !== undefined);
  assert.notEqual(ultimo.etiqueta, "Horario", "el caso no distingue el texto fijo del real");
  const sugerencia = sugerencias(base).find((candidata) => candidata.regla === "navegacion-sin-cierre");
  assert.ok(sugerencia !== undefined);
  assert.ok(
    sugerencia.texto.includes(`«${ultimo.etiqueta}»`),
    `la sugerencia dice «${sugerencia.texto}» y la cabecera termina en «${ultimo.etiqueta}»`,
  );
});

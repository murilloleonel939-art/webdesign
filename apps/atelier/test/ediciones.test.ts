// Pruebas de la edición en sitio: parches de texto, medios, sugerencias aplicadas
// y persistencia. Todo el motor es puro: aquí no hay DOM.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  aplicarSugerencia,
  claveAlmacen,
  clavePermitida,
  conMedio,
  conParche,
  esVideo,
  guardarEdiciones,
  leerEdiciones,
  sanearEdiciones,
  sugerencias,
  urlMedioSegura,
} from "../src/motor/index.ts";
import { candidatasPorUso, crearPlan, entradaVacia } from "../src/motor/index.ts";
import type { Ediciones, EntradaNegocio, Plan } from "../src/motor/index.ts";

const FRASE = "una cafetería en Barranquilla";

/** El cliente escribió la frase y dio nombre y teléfono; horario y dirección no. */
function planCliente(): Plan {
  const entrada: EntradaNegocio = {
    ...entradaVacia(FRASE),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    mesas: 12,
    apertura: 2018,
    testimonio: { texto: "Vengo por el cold brew y me quedo por el pan.", autor: "Laura M." },
  };
  return crearPlan(entrada);
}

function planCompleto(): Plan {
  return crearPlan({
    ...entradaVacia(FRASE),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [{ dia: "Lunes a jueves", horas: "6:30 — 20:00" }],
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  });
}

function editar(ediciones: Partial<Ediciones>): Ediciones {
  return { ...EDICIONES_VACIAS, ...ediciones };
}

test("una edición de texto no toca el plan original y cambia el titular", () => {
  const plan = planCompleto();
  const original = plan.copy.titular;
  const editado = aplicarEdiciones(plan, editar({ parches: { "copy.titular": "Café de la esquina" } }));
  assert.equal(editado.copy.titular, "Café de la esquina");
  assert.equal(plan.copy.titular, original, "el plan original se mutó");
});

test("solo se aplican las claves de la lista blanca", () => {
  const plan = planCompleto();
  const veneno = editar({
    parches: {
      "datos.slug": "otro-sitio",
      "datos.mapa": "https://evil.example",
      __proto__: "x",
      "copy.inventado": "x",
      "carta.platos": "x",
      "copy.titular": "Sí entra",
    },
  });
  const editado = aplicarEdiciones(plan, veneno);
  assert.equal(editado.id, plan.id);
  assert.equal(editado.datos.mapa, plan.datos.mapa);
  assert.equal(editado.copy.titular, "Sí entra");
  assert.equal(clavePermitida("datos.slug"), false);
  assert.equal(clavePermitida("__proto__"), false);
  assert.equal(clavePermitida("copy.localParrafos.0"), true);
  assert.equal(clavePermitida("carta.familias.0.platos.1.precio"), true);
});

test("el teléfono editado recalcula enlace y WhatsApp", () => {
  const editado = aplicarEdiciones(planCompleto(), editar({ parches: { "datos.telefonoTexto": "301 555 0000" } }));
  assert.equal(editado.datos.telefonoTexto, "301 555 0000");
  assert.equal(editado.datos.telefono, "+573015550000");
  assert.equal(editado.datos.telefonoEnlace, "tel:+573015550000");
  assert.equal(editado.datos.whatsapp, "https://wa.me/573015550000");
});

test("la dirección editada rehace el enlace del mapa", () => {
  const editado = aplicarEdiciones(
    planCliente(),
    editar({ parches: { "datos.direccion": "Calle 84 #47-11" } }),
  );
  assert.equal(editado.datos.direccion, "Calle 84 #47-11");
  assert.ok(editado.datos.mapa.includes("Calle%2084"));
});

test("el precio acepta el formato colombiano y el vacío queda en null", () => {
  const plan = planCompleto();
  const conPrecio = aplicarEdiciones(
    plan,
    editar({ parches: { "carta.familias.0.platos.0.precio": "6.500" } }),
  );
  assert.equal(conPrecio.carta.familias[0]?.platos[0]?.precio, 6500);
  const sinPrecio = aplicarEdiciones(
    plan,
    editar({ parches: { "carta.familias.0.platos.0.precio": "—" } }),
  );
  assert.equal(sinPrecio.carta.familias[0]?.platos[0]?.precio, null);
});

test("un tramo de horario inexistente se crea al escribir sus horas", () => {
  const plan = planCliente();
  assert.equal(plan.datos.horario.length, 0);
  const editado = aplicarEdiciones(
    plan,
    editar({ parches: { "datos.horario.0.dia": "Todos los días", "datos.horario.0.horas": "7:00 — 19:00" } }),
  );
  assert.deepEqual(editado.datos.horario, [{ dia: "Todos los días", horas: "7:00 — 19:00" }]);
});

test("los medios sustituyen la foto, admiten vídeo y se pueden quitar", () => {
  const plan = planCompleto();
  const conImagen = aplicarEdiciones(
    plan,
    editar({ medios: { portada: { tipo: "imagen", src: "https://cdn.example/foto.jpg", poster: "", alt: "" } } }),
  );
  assert.equal(conImagen.fotos.find((foto) => foto.uso === "portada")?.src, "https://cdn.example/foto.jpg");

  const conVideo = aplicarEdiciones(
    plan,
    editar({
      medios: {
        local: {
          tipo: "video",
          src: "https://cdn.example/local.mp4",
          poster: "https://cdn.example/p.jpg",
          alt: "",
        },
      },
    }),
  );
  const video = conVideo.fotos.find((foto) => foto.uso === "local");
  assert.equal(video?.video, true);
  assert.equal(video?.poster, "https://cdn.example/p.jpg");

  const quitado = aplicarEdiciones(plan, editar({ medios: { portada: null } }));
  assert.equal(quitado.fotos.some((foto) => foto.uso === "portada"), false);
  assert.equal(quitado.fotos.length, plan.fotos.length - 1);
});

test("solo se admiten URL de medio seguras", () => {
  assert.equal(urlMedioSegura("https://cdn.example/a.jpg"), true);
  assert.equal(urlMedioSegura("/fotos/hero-01.jpg"), true);
  assert.equal(urlMedioSegura("data:image/png;base64,AAA"), true);
  assert.equal(urlMedioSegura("javascript:alert(1)"), false);
  assert.equal(urlMedioSegura("data:text/html;base64,AAA"), false);
  assert.equal(urlMedioSegura("javascript&#58;alert(1)"), false);
  assert.equal(esVideo("https://cdn.example/a.mp4"), true);
  assert.equal(esVideo("https://cdn.example/a.webm?x=1"), true);
  assert.equal(esVideo("https://cdn.example/a.jpg"), false);
});

test("retirar una sección la saca del plan y de la navegación", () => {
  const editado = aplicarEdiciones(planCompleto(), editar({ retiradas: ["frase"] }));
  assert.equal(editado.secciones.some((seccion) => seccion.id === "frase"), false);
  assert.equal(editado.copy.navegacion.some((enlace) => enlace.ancla === "#frase"), false);
});

test("la retícula aplicada manda sobre la del plan", () => {
  const plan = planCompleto();
  assert.equal(plan.reticulaCarta, 2);
  assert.equal(aplicarEdiciones(plan, editar({ columnas: 4 })).reticulaCarta, 4);
});

test("las fotos puestas reponen las tres del oficio", () => {
  const plan = planCompleto();
  const una = { ...plan, fotos: plan.fotos.slice(0, 1) };
  assert.equal(aplicarEdiciones(una, editar({ fotosCompletas: true })).fotos.length, 3);
});

test("aplicar una sugerencia de dato escribe el parche y es idempotente", () => {
  const plan = planCliente();
  const sugerencia = sugerencias(plan).find((candidata) => candidata.regla === "falta-horario");
  assert.ok(sugerencia !== undefined);

  const primera = aplicarSugerencia(plan, EDICIONES_VACIAS, sugerencia, "Lunes a sábado, 7:00 — 19:00");
  const planEditado = aplicarEdiciones(plan, primera);
  assert.deepEqual(planEditado.datos.horario, [{ dia: "Lunes a sábado", horas: "7:00 — 19:00" }]);
  assert.equal(sugerencias(planEditado).some((otra) => otra.regla === "falta-horario"), false);

  const segunda = aplicarSugerencia(plan, primera, sugerencia, "Lunes a sábado, 7:00 — 19:00");
  assert.deepEqual(aplicarEdiciones(plan, segunda).datos.horario, [
    { dia: "Lunes a sábado", horas: "7:00 — 19:00" },
  ]);
});

test("aplicar una sugerencia de dato sin respuesta no inventa nada", () => {
  const plan = planCliente();
  const sugerencia = sugerencias(plan).find((candidata) => candidata.regla === "falta-direccion");
  assert.ok(sugerencia !== undefined);
  const ediciones = aplicarSugerencia(plan, EDICIONES_VACIAS, sugerencia);
  assert.deepEqual(ediciones, EDICIONES_VACIAS);
});

test("aplicar el titular corto escribe la propuesta", () => {
  const base = planCompleto();
  const largo = { ...base, copy: { ...base.copy, titular: "Café tostado a mano en Barranquilla los martes por la mañana, sin excusas" } };
  const sugerencia = sugerencias(largo).find((candidata) => candidata.regla === "titular-largo");
  assert.ok(sugerencia !== undefined);
  const ediciones = aplicarSugerencia(largo, EDICIONES_VACIAS, sugerencia);
  const plan = aplicarEdiciones(largo, ediciones);
  assert.ok(plan.copy.titular.length <= 56);
  assert.notEqual(plan.copy.titular, largo.copy.titular);
});

test("aplicar los precios que faltan les pone un número editable", () => {
  const base = planCompleto();
  const conHuecos = structuredClone(base);
  const familia = conHuecos.carta.familias[0];
  assert.ok(familia !== undefined);
  const primero = familia.platos[0];
  assert.ok(primero !== undefined);
  primero.precio = null;

  const sugerencia = sugerencias(conHuecos).find((candidata) => candidata.regla === "precios-sin-precio");
  assert.ok(sugerencia !== undefined);
  const plan = aplicarEdiciones(conHuecos, aplicarSugerencia(conHuecos, EDICIONES_VACIAS, sugerencia));
  const precio = plan.carta.familias[0]?.platos[0]?.precio;
  assert.equal(typeof precio, "number");
  assert.ok((precio ?? 0) > 0);
});

test("aplicar retirar y retícula deja el plan como pide la sugerencia", () => {
  const base = planCompleto();
  const conVacio = { ...base, copy: { ...base.copy, localParrafos: [] } };
  const retirar = sugerencias(conVacio).find((candidata) => candidata.regla === "seccion-sin-trabajo");
  assert.ok(retirar !== undefined);
  assert.equal(aplicarEdiciones(conVacio, aplicarSugerencia(conVacio, EDICIONES_VACIAS, retirar)).secciones.some((seccion) => seccion.id === "local"), false);

  const reticula = sugerencias(base).find((candidata) => candidata.regla === "reticula-huerfana");
  assert.ok(reticula !== undefined);
  assert.equal(aplicarEdiciones(base, aplicarSugerencia(base, EDICIONES_VACIAS, reticula)).reticulaCarta, 4);
});

test("las ediciones se guardan y se leen del almacén, tolerando basura", () => {
  const memoria = new Map<string, string>();
  const almacen = {
    getItem: (clave: string) => memoria.get(clave) ?? null,
    setItem: (clave: string, valor: string) => void memoria.set(clave, valor),
  };

  assert.equal(claveAlmacen("cafe-matamba-barranquilla"), "atelier:ediciones:cafe-matamba-barranquilla");

  const ediciones = conMedio(
    conParche(EDICIONES_VACIAS, "copy.titular", "Café de la esquina"),
    "portada",
    { tipo: "imagen", src: "https://cdn.example/a.jpg", poster: "", alt: "" },
  );
  guardarEdiciones(almacen, "cafe-matamba-barranquilla", ediciones);
  const leidas = leerEdiciones(almacen, "cafe-matamba-barranquilla");
  assert.equal(leidas.parches["copy.titular"], "Café de la esquina");
  assert.equal(leidas.medios["portada"]?.src, "https://cdn.example/a.jpg");

  // Un almacén corrupto no rompe la app: se empieza sin ediciones.
  memoria.set(claveAlmacen("x"), "no soy json");
  assert.deepEqual(leerEdiciones(almacen, "x"), EDICIONES_VACIAS);
  memoria.set(claveAlmacen("y"), JSON.stringify({ parches: { "datos.slug": "otro" }, retiradas: ["inventada"] }));
  const saneada = leerEdiciones(almacen, "y");
  assert.deepEqual(saneada.parches, {});
  assert.deepEqual(saneada.retiradas, []);
  assert.equal(leerEdiciones(almacen, "no-existe"), EDICIONES_VACIAS);
});

test("cambiar el medio por la biblioteca deja el alt de la candidata, no el viejo", () => {
  const plan = planCompleto();
  const candidata = candidatasPorUso("cafeteria").portada[1];
  assert.ok(candidata !== undefined, "cafetería no ofrece candidatas de portada");
  const viejo = plan.fotos.find((foto) => foto.uso === "portada")?.alt;
  assert.notEqual(viejo, candidata.alt, "la prueba necesita un alt distinto del de partida");

  const editado = aplicarEdiciones(
    plan,
    editar({ medios: { portada: { tipo: "imagen", src: candidata.src, poster: "", alt: candidata.alt } } }),
  );
  const portada = editado.fotos.find((foto) => foto.uso === "portada");
  assert.equal(portada?.src, candidata.src);
  assert.equal(portada?.alt, candidata.alt, "el alt no viajó con la candidata");
});

test("un medio sin alt cae a «Foto de <nombre>» y no hereda el de la foto anterior", () => {
  const plan = planCompleto();
  const viejo = plan.fotos.find((foto) => foto.uso === "local")?.alt;
  assert.ok(viejo !== undefined && viejo !== "Foto de Café Matamba");

  const subido = aplicarEdiciones(
    plan,
    editar({ medios: { local: { tipo: "imagen", src: "data:image/png;base64,AAA", poster: "", alt: "" } } }),
  );
  assert.equal(subido.fotos.find((foto) => foto.uso === "local")?.alt, "Foto de Café Matamba");

  // Un uso que no tenía foto también recibe el respaldo, no la cadena vacía.
  const sinFoto = aplicarEdiciones(
    plan,
    editar({ medios: { portada: null, detalle: { tipo: "imagen", src: "https://cdn.example/d.jpg", poster: "", alt: "" } } }),
  );
  assert.equal(sinFoto.fotos.find((foto) => foto.uso === "detalle")?.alt, "Foto de Café Matamba");
});

test("un alt de 300 caracteres se recorta a 160", () => {
  const plan = planCompleto();
  const largo = `${"Alt".repeat(100)}`;
  assert.equal(largo.length, 300);
  const editado = aplicarEdiciones(
    plan,
    editar({ medios: { portada: { tipo: "imagen", src: "https://cdn.example/x.jpg", poster: "", alt: largo } } }),
  );
  const alt = editado.fotos.find((foto) => foto.uso === "portada")?.alt ?? "";
  assert.equal(alt.length, 160);
  assert.equal(alt, largo.slice(0, 160));
});

test("un alt numérico en localStorage no rompe la edición", () => {
  const saneadas = sanearEdiciones({
    medios: { portada: { tipo: "imagen", src: "https://cdn.example/a.jpg", poster: "", alt: 42 } },
    parches: { "copy.titular": "Café de la esquina" },
  });
  assert.equal(saneadas.medios["portada"]?.src, "https://cdn.example/a.jpg", "la edición entera se perdió");
  assert.equal(saneadas.medios["portada"]?.alt, "", "un alt que no es texto no cae a cadena vacía");
  assert.equal(saneadas.parches["copy.titular"], "Café de la esquina");

  const plan = planCompleto();
  const alt = aplicarEdiciones(plan, saneadas).fotos.find((foto) => foto.uso === "portada")?.alt;
  assert.equal(alt, "Foto de Café Matamba");
});

test("sanearEdiciones limpia el alt: recorta a 160 y quita caracteres de control", () => {
  const saneadas = sanearEdiciones({
    medios: {
      local: { tipo: "imagen", src: "https://cdn.example/b.jpg", poster: "", alt: `  Bar\u0000ra de café${"x".repeat(300)}  ` },
    },
  });
  const alt = saneadas.medios["local"]?.alt ?? "";
  assert.equal(alt.includes("\u0000"), false, "quedó un carácter de control");
  assert.ok(alt.startsWith("Barra de café"), "el alt se perdió al limpiarlo");
  assert.equal(alt.length <= 160, true, "el alt saneado pasa de 160");
});

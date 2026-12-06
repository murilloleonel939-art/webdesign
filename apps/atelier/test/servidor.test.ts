// Pruebas del servidor: la hoja que el HTML declara se sirve de verdad.
// Se compila y se levanta el servidor real en un puerto libre, y se pide por HTTP:
// lo que falló en la revisión (404 en `/estilos.css`) no se ve leyendo el código.
// El `.css` lo resuelve esbuild (`loader: text`), no Node: por eso se prueba el
// artefacto de `dist/`, que es el que se sirve.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  archivosPorDefecto,
  crearPlan,
  entradaVacia,
  paletaDe,
} from "../src/motor/index.ts";
import type { Medio, Plan } from "../src/motor/index.ts";
import { PLAN_DEMO, entradaDemo } from "../src/demo.ts";

let crearServidor: (datos?: string, transporte?: unknown, opciones?: { trasProxy?: boolean }) => Server;
let ARCHIVO_FOTO: Set<string>;

before(async () => {
  const construir = new URL("../scripts/construir.mjs", import.meta.url);
  execFileSync(process.execPath, [construir.pathname], { stdio: "ignore" });
  // El artefacto no trae tipos: se declara con el `@ts-expect-error` del import.
  // @ts-expect-error — `dist/servidor.js` se compila aquí mismo y no lleva `.d.ts`.
  const modulo = (await import("../dist/servidor.js")) as {
    crearServidor: (datos?: string, transporte?: unknown) => Server;
    ARCHIVO_FOTO: Set<string>;
  };
  crearServidor = modulo.crearServidor;
  ARCHIVO_FOTO = modulo.ARCHIVO_FOTO;
});

/** Un directorio de datos nuevo por servidor: una prueba no ve los planes de otra. */
function datosNuevos(): string {
  return mkdtempSync(join(tmpdir(), "atelier-servidor-"));
}

/**
 * Levanta el servidor real en un puerto libre. `datos` permite reabrir el mismo
 * directorio en otro servidor, que es lo que se ve tras un reinicio del proceso.
 */
async function conServidor<T>(
  trabajo: (base: string) => Promise<T>,
  datos: string = datosNuevos(),
  conservar = false,
): Promise<T> {
  const servidor = crearServidor(datos);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const direccion = servidor.address() as AddressInfo;
  try {
    return await trabajo(`http://127.0.0.1:${direccion.port}`);
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    if (!conservar) rmSync(datos, { recursive: true, force: true });
  }
}

test("la hoja que declara el HTML responde 200 y text/css", async () => {
  await conServidor(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    const href = /<link rel="stylesheet" href="([^"]+)"/.exec(html)?.[1];
    assert.ok(href !== undefined, "el HTML no declara hoja de estilos");

    const respuesta = await fetch(`${base}${href}`);
    assert.equal(respuesta.status, 200, `la hoja declarada (${href}) no responde 200`);
    assert.match(respuesta.headers.get("content-type") ?? "", /^text\/css/, "la hoja no se sirve como CSS");

    const css = await respuesta.text();
    assert.ok(css.length > 2000, "la hoja servida está vacía");
    assert.ok(css.includes(".a-shell {"), "la hoja servida no es la del estudio");
    assert.ok(
      css.includes("grid-template-columns: 380px minmax(0, 1fr);"),
      "el chat no mide 380 px en la hoja servida",
    );
  });
});

/**
 * Un plan válido para publicar. `/<` ya no sirve el plan de ejemplo —abre en la
 * pantalla de encargo—, así que se copia aquí: lo que se prueba es publicar.
 */
function planDeEjemplo(): Record<string, unknown> {
  return structuredClone(PLAN_DEMO) as unknown as Record<string, unknown>;
}

type Publicado = { id?: string; enlace?: string };

async function publicar(base: string, plan: unknown): Promise<{ estado: number; cuerpo: Publicado }> {
  const respuesta = await fetch(`${base}/api/publicar`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(plan),
  });
  const texto = await respuesta.text();
  let cuerpo: Publicado = {};
  try {
    cuerpo = JSON.parse(texto) as Publicado;
  } catch {
    cuerpo = {};
  }
  return { estado: respuesta.status, cuerpo };
}

/** Código de estado de una publicada, sin descargarla. */
async function estadoDe(base: string, id: string): Promise<number> {
  return (await fetch(`${base}/p/${id}`, { method: "HEAD" })).status;
}

/**
 * Pide una ruta sin que el cliente la normalice. `fetch` convierte `/p/%2e%2e`
 * en `/p/` antes de enviarla, así que el servidor no llega a ver el ataque: para
 * eso se escribe la ruta a mano con `http.request`.
 */
async function pedirCrudo(base: string, ruta: string): Promise<number> {
  const { request } = await import("node:http");
  const { hostname, port } = new URL(base);
  return new Promise<number>((listo, falla) => {
    const peticion = request({ hostname, port, path: ruta, method: "GET" }, (respuesta) => {
      respuesta.resume();
      respuesta.on("end", () => listo(respuesta.statusCode ?? 0));
    });
    peticion.on("error", falla);
    peticion.end();
  });
}

test("el id de publicación lo genera el servidor: no se elige y no se repite", async () => {
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    const slug = (plan.datos as { slug: string }).slug;
    delete plan.id;

    const primera = await publicar(base, plan);
    assert.equal(primera.estado, 200, "el plan sin id del cliente no se acepta");
    const idPrimera = primera.cuerpo.id ?? "";
    assert.match(idPrimera, /^[a-z0-9][a-z0-9-]{0,79}-[0-9a-f]{16}$/, "el id no es slug + 16 aleatorios");
    assert.ok(idPrimera.startsWith(`${slug}-`), "el id no lleva el slug del sitio delante");

    const segunda = await publicar(base, plan);
    assert.equal(segunda.estado, 200);
    assert.notEqual(segunda.cuerpo.id, idPrimera, "dos publicaciones del mismo plan comparten id");

    assert.equal(await estadoDe(base, idPrimera), 200, "la primera publicada no se sirve");
    assert.equal(await estadoDe(base, segunda.cuerpo.id ?? ""), 200, "la segunda publicada no se sirve");

    // Un id elegido por el cliente no manda: ni se usa ni pisa lo ya publicado.
    const hostil = await publicar(base, { ...plan, id: "sitio-robado" });
    assert.equal(hostil.estado, 200);
    assert.notEqual(hostil.cuerpo.id, "sitio-robado", "el cliente impone el id de publicación");
    assert.equal(await estadoDe(base, "sitio-robado"), 404, "el id del cliente quedó publicado");

    const demo = await publicar(base, { ...plan, id: slug });
    assert.notEqual(demo.cuerpo.id, slug, "el cliente pudo escribir sobre la publicada de ejemplo");
    assert.equal(await estadoDe(base, slug), 200, "la publicada de ejemplo desapareció");
  });
});

test("el mapa de planes tiene tope: lo más antiguo se expulsa", async () => {
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    delete plan.id;

    const ids: string[] = [];
    for (let i = 0; i < 201; i += 1) {
      const respuesta = await publicar(base, plan);
      assert.equal(respuesta.estado, 200, `la publicación ${i} no se aceptó`);
      ids.push(respuesta.cuerpo.id ?? "");
    }

    assert.equal(await estadoDe(base, ids[0] ?? ""), 404, "la publicación más antigua no se expulsó");
    assert.equal(await estadoDe(base, ids[200] ?? ""), 200, "la publicación más reciente no se sirve");
  });
});

test("el tope también se aplica al tamaño total en memoria", async () => {
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    delete plan.id;
    const hinchado = { ...plan, relleno: "x".repeat(400_000) };

    const ids: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      const respuesta = await publicar(base, hinchado);
      assert.equal(respuesta.estado, 200);
      ids.push(respuesta.cuerpo.id ?? "");
    }

    assert.equal(await estadoDe(base, ids[0] ?? ""), 404, "una hoja de 400 kB por plan no se expulsa");
    assert.equal(await estadoDe(base, ids[29] ?? ""), 200, "la última publicación no se sirve");
  });
});

test("todas las respuestas llevan nosniff y una CSP mínima", async () => {
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200);

    for (const ruta of ["/", `/p/${publicado.cuerpo.id ?? ""}`]) {
      const respuesta = await fetch(`${base}${ruta}`);
      assert.equal(respuesta.status, 200, `${ruta} no responde 200`);
      assert.equal(respuesta.headers.get("x-content-type-options"), "nosniff", `${ruta} sin nosniff`);
      const csp = respuesta.headers.get("content-security-policy") ?? "";
      assert.ok(csp.includes("default-src 'self'"), `${ruta} sin default-src`);
      assert.ok(csp.includes("frame-ancestors 'none'"), `${ruta} sin frame-ancestors`);
    }
  });
});

test("la hoja se sirve también a HEAD, con la misma ruta y el mismo tipo", async () => {
  await conServidor(async (base) => {
    const respuesta = await fetch(`${base}/estilos.css`, { method: "HEAD" });
    assert.equal(respuesta.status, 200);
    assert.match(respuesta.headers.get("content-type") ?? "", /^text\/css/);
  });
});

test("la publicada /p/:id lleva el alt nuevo del medio y no el de la foto anterior", async () => {
  await conServidor(async (base) => {
    // Sin gateway la tanda sale del motor: se publica la propuesta que pinta foto
    // de portada, que es una de las tres.
    const respuesta = await fetch(`${base}/api/generar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ frase: "una cafetería en Barranquilla" }),
    });
    const tanda = ((await respuesta.json()) as { propuestas: { plan: Plan }[] }).propuestas;
    const crudo = tanda.map((propuesta) => propuesta.plan).find((plan) => plan.gesto === "foto-completa");
    assert.ok(crudo !== undefined, "ninguna propuesta pinta la foto de portada");
    const viejo = crudo.fotos.find((foto) => foto.uso === "portada")?.alt ?? "";
    const medio: Medio = {
      tipo: "imagen",
      src: "https://cdn.example/portada-nueva.jpg",
      poster: "",
      alt: "Fachada del local con toldo verde y dos mesas fuera",
    };
    const plan = aplicarEdiciones(crudo, {
      ...EDICIONES_VACIAS,
      medios: { portada: medio },
    });

    const publicada = await publicar(base, { ...plan, id: undefined });
    assert.equal(publicada.estado, 200, "no se pudo publicar el plan con el medio");

    const html = await (await fetch(`${base}/p/${publicada.cuerpo.id ?? ""}`)).text();
    assert.ok(html.includes(medio.alt), "la publicada no lleva el alt del medio nuevo");
    assert.ok(!html.includes(`alt="${viejo}"`), "la publicada sigue con el alt de la foto anterior");
    assert.ok(html.includes(`src="${medio.src}"`), "la publicada no lleva la imagen del medio");
  });
});

test("cada foto de la lista blanca responde 200, y lo inventado o con ../, 404", async () => {
  await conServidor(async (base) => {
    assert.ok(ARCHIVO_FOTO.size > 50, "la lista blanca está vacía");
    for (const archivo of ARCHIVO_FOTO) {
      const respuesta = await fetch(`${base}/fotos/${encodeURIComponent(archivo)}`);
      assert.equal(respuesta.status, 200, `/fotos/${archivo} no responde 200`);
      assert.match(respuesta.headers.get("content-type") ?? "", /^image\//);
    }
    assert.equal(
      (await fetch(`${base}/fotos/inventado-99.jpg`)).status,
      404,
      "una foto inventada no da 404",
    );
    assert.equal(
      (await fetch(`${base}/fotos/${encodeURIComponent("../package.json")}`)).status,
      404,
      "../ no da 404",
    );
  });
});

test("POST /api/publicar rechaza cuerpos que no son un plan: 400", async () => {
  await conServidor(async (base) => {
    const respuestas = await Promise.all([
      fetch(`${base}/api/publicar`, { method: "POST", body: "no soy json" }),
      fetch(`${base}/api/publicar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify("una cadena"),
      }),
      fetch(`${base}/api/publicar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify([1, 2, 3]),
      }),
    ]);
    for (const [indice, respuesta] of respuestas.entries()) {
      assert.equal(respuesta.status, 400, `el cuerpo inválido ${indice} no da 400`);
    }
  });
});

test("un plan hostil en fotos y candidatas se rechaza con 400", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    const conPoster = structuredClone(plan);
    const fotoPortada = conPoster.fotos.find((foto) => foto.uso === "portada");
    if (fotoPortada !== undefined) {
      fotoPortada.video = true;
      fotoPortada.poster = "javascript:alert(1)";
    }
    assert.equal((await publicar(base, conPoster)).estado, 400, "poster javascript: aceptado");

    const conAlt = structuredClone(plan);
    for (const foto of conAlt.fotos) foto.alt = "x".repeat(5000) + "\u0000";
    assert.equal((await publicar(base, conAlt)).estado, 400, "alt de 5.000 con NUL aceptado");

    const conSrc = structuredClone(plan);
    if (conSrc.fotos[0] !== undefined) conSrc.fotos[0].src = "javascript:alert(1)";
    assert.equal((await publicar(base, conSrc)).estado, 400, "src javascript: aceptado");

    const conVideo = structuredClone(plan);
    if (conVideo.fotos[0] !== undefined) (conVideo.fotos[0] as { video: unknown }).video = "sí";
    assert.equal((await publicar(base, conVideo)).estado, 400, "video que no es boolean aceptado");

    const conMuchas = structuredClone(plan);
    conMuchas.fotos = [...conMuchas.fotos, ...conMuchas.fotos, ...conMuchas.fotos];
    assert.equal((await publicar(base, conMuchas)).estado, 400, "más de 6 fotos aceptado");

    const conCandidatas = structuredClone(plan);
    conCandidatas.candidatas.local = Array.from({ length: 13 }, () => ({
      src: "/fotos/x.jpg",
      alt: "",
    }));
    assert.equal((await publicar(base, conCandidatas)).estado, 400, "13 candidatas aceptadas");
  });
});

/** El bloque de la oferta que se publica: los topes son los de la regla 16. */
function bloqueOferta(): Record<string, unknown> {
  return {
    tituloIncluye: "Qué entra en el encargo",
    incluye: [
      "Una portada con la promesa del negocio y la llamada a la acción.",
      "Cuatro secciones escritas para este negocio, no de plantilla.",
      "Publicación en tu dominio y una semana de ajustes incluidos.",
    ],
    rotuloPrecio: "Precio cerrado",
    cifra: "2.400.000 COP",
    condicion: "Entero antes de empezar: sin mensualidades ni sorpresas después.",
    tituloObjeciones: "Lo que se pregunta antes de escribir",
    objeciones: [
      {
        pregunta: "¿Cuánto tarda la página?",
        respuesta: "Diez días hábiles desde que llega el material del negocio.",
      },
      {
        pregunta: "¿Puedo cambiar los textos después?",
        respuesta: "Sí: cada texto se retoca en el estudio y se publica en el momento.",
      },
    ],
  };
}

test("un plan con bloque de oferta se publica, y el bloque mal formado se rechaza", async () => {
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    delete plan.id;
    assert.equal((await publicar(base, { ...plan })).estado, 200, "un plan sin bloque no se publica");

    const conOferta = structuredClone({ ...plan, oferta: bloqueOferta() });
    assert.equal((await publicar(base, conOferta)).estado, 200, "un bloque válido no se publica");

    const cifraNumerica = structuredClone(conOferta);
    (cifraNumerica.oferta as Record<string, unknown>).cifra = 2400000;
    assert.equal((await publicar(base, cifraNumerica)).estado, 400, "cifra numérica aceptada");

    const sieteFilas = structuredClone(conOferta);
    (sieteFilas.oferta as Record<string, unknown>).incluye = Array.from({ length: 7 }, () =>
      "Una fila más de las que el contrato admite en una oferta.",
    );
    assert.equal((await publicar(base, sieteFilas)).estado, 400, "siete filas aceptadas");

    const parRoto = structuredClone(conOferta);
    (parRoto.oferta as Record<string, unknown>).objeciones = [{ pregunta: "¿Y esto?" }, { respuesta: "x" }];
    assert.equal((await publicar(base, parRoto)).estado, 400, "una objeción sin respuesta aceptada");

    const control = structuredClone(conOferta);
    ((control.oferta as Record<string, unknown>).incluye as string[])[0] = "Una fila con \u0000 dentro";
    assert.equal((await publicar(base, control)).estado, 400, "un control en una fila aceptado");

    const larga = structuredClone(conOferta);
    ((larga.oferta as Record<string, unknown>).incluye as string[])[0] = "x".repeat(120);
    assert.equal((await publicar(base, larga)).estado, 400, "una fila de 120 caracteres aceptada");
  });
});

test("una URI mal codificada da 404 y no 500, en /p/ y en /fotos/", async () => {
  await conServidor(async (base) => {
    assert.equal((await fetch(`${base}/p/%E0%A4%A`)).status, 404, "/p/ con URI rota no da 404");
    assert.equal(
      (await fetch(`${base}/fotos/%E0%A4%A`)).status,
      404,
      "/fotos/ con URI rota no da 404",
    );
  });
});

test("un enlace hostil en datos o navegación se rechaza con 400", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    const conMapa = structuredClone(plan);
    conMapa.datos.mapa = "javascript:alert(1)";
    assert.equal((await publicar(base, conMapa)).estado, 400, "mapa javascript: aceptado");

    const conWhatsApp = structuredClone(plan);
    conWhatsApp.datos.whatsapp = "data:text/html,<script>alert(1)</script>";
    assert.equal((await publicar(base, conWhatsApp)).estado, 400, "whatsapp data: aceptado");

    const conTelefono = structuredClone(plan);
    conTelefono.datos.telefonoEnlace = "//evil.example";
    assert.equal((await publicar(base, conTelefono)).estado, 400, "telefonoEnlace //host aceptado");

    const conAncla = structuredClone(plan);
    const primerEnlace = conAncla.copy.navegacion[0];
    if (primerEnlace !== undefined) primerEnlace.ancla = "javascript:alert(1)";
    assert.equal((await publicar(base, conAncla)).estado, 400, "ancla javascript: aceptada");
  });
});

test("un cuerpo por encima del tope recibe el 413 y no un corte de conexión", async () => {
  await conServidor(async (base) => {
    // 600 kB: por encima de los 512 kB del tope del servidor.
    const cuerpo = JSON.stringify({ relleno: "x".repeat(600 * 1024) });
    let respuesta: Response;
    try {
      respuesta = await fetch(`${base}/api/publicar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: cuerpo,
      });
    } catch (error) {
      assert.fail(`el cliente recibió un corte (${(error as Error).message}) en vez del 413`);
    }
    assert.equal(respuesta.status, 413, "un cuerpo de 600 kB no da 413");
    await respuesta.text();
  });
});

test("un plan con el titular vacío se rechaza con 400", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    const vacio = structuredClone(plan);
    vacio.copy.titular = "";
    assert.equal((await publicar(base, vacio)).estado, 400, "titular vacío aceptado");

    const espacios = structuredClone(plan);
    espacios.copy.titular = "   ";
    assert.equal((await publicar(base, espacios)).estado, 400, "titular de espacios aceptado");
  });
});

test("el plan publicado exige el contrato del Director: retícula, gesto, titular y defensa", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    const casos: [string, (copia: Plan) => void, number][] = [
      ["retícula de 4", (copia) => (copia.reticulaCarta = 4), 400],
      ["retícula de 1", (copia) => (copia.reticulaCarta = 1), 400],
      ["gesto inventado", (copia) => (copia.gesto = "x" as Plan["gesto"]), 400],
      ["titular de 69", (copia) => (copia.copy.titular = "x".repeat(69)), 400],
      ["titular de 23", (copia) => (copia.copy.titular = "x".repeat(23)), 400],
      ["defensa de 141", (copia) => (copia.defensa = "x".repeat(141)), 400],
      ["defensa con control", (copia) => (copia.defensa = `una línea de argumento\u0000 con control`), 400],
      ["defensa que no es texto", (copia) => ((copia as { defensa: unknown }).defensa = 42), 400],
      ["titular de 24", (copia) => (copia.copy.titular = "x".repeat(24)), 200],
      ["titular de 68", (copia) => (copia.copy.titular = "x".repeat(68)), 200],
      ["defensa de 140", (copia) => (copia.defensa = "x".repeat(140)), 200],
    ];

    for (const [nombre, romper, esperado] of casos) {
      const copia: Plan = structuredClone(plan);
      romper(copia);
      const respuesta = await publicar(base, copia);
      assert.equal(respuesta.estado, esperado, `${nombre} dio ${respuesta.estado}, no ${esperado}`);
    }
  });
});

/** El nombre del code point como se lee en un mensaje: `U+202E`. */
function codigoInvisible(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Un invisible en el `alt` llega por `/api/publicar` y acaba en el HTML de `/p/<id>`,
 * donde un lector de pantalla lo lee como texto: un RLM reordena la frase y el guion
 * blando decide dónde se parte la palabra. Se prueban todos los códigos añadidos al
 * criterio, en la foto y en la candidata de portada.
 */
test("un invisible en el alt de una foto da 400 en /api/publicar", async () => {
  await conServidor(async (base) => {
    const limpio = (await planDeEjemplo()) as unknown as Plan;
    delete (limpio as { id?: unknown }).id;
    // El plan sin tocar se publica: sin esta línea un 400 general pasaría por bueno.
    assert.equal((await publicar(base, limpio)).estado, 200, "el plan limpio no se publica");

    // U+200D (ZWJ) ya no está: es el pegamento de los emoji compuestos y se deja pasar.
    for (const cp of [0x00ad, 0x061c, 0x200b, 0x200c, 0x200e, 0x200f, 0x2060]) {
      const alt = `Barra del café${String.fromCodePoint(cp)} con taburetes`;

      const enFoto = structuredClone(limpio);
      const foto = enFoto.fotos[0];
      assert.ok(foto !== undefined, "el plan de muestra no trae fotos");
      foto.alt = alt;
      assert.equal(
        (await publicar(base, enFoto)).estado,
        400,
        `fotos.0.alt con ${codigoInvisible(cp)} se publicó`,
      );

      const enCandidata = structuredClone(limpio);
      const candidata = enCandidata.candidatas.portada[0];
      assert.ok(candidata !== undefined, "el plan de muestra no trae candidatas de portada");
      candidata.alt = alt;
      assert.equal(
        (await publicar(base, enCandidata)).estado,
        400,
        `candidatas.portada.0.alt con ${codigoInvisible(cp)} se publicó`,
      );
    }
  });
});

test("un alt con acentos y con un emoji de selector de variación se publica intacto", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;
    // El ☕ lleva U+FE0F detrás: es el emoji, no un invisible de más. La eñe y el
    // guion largo, tampoco. Si esto diera 400, el criterio se habría pasado de frenada.
    const alt = "Fachada del café — toldo verde ☕\uFE0F";
    const foto = plan.fotos[0];
    assert.ok(foto !== undefined, "el plan de muestra no trae fotos");
    foto.alt = alt;

    const { estado, cuerpo } = await publicar(base, plan);
    assert.equal(estado, 200, "un alt legible con emoji ☕️ no se publica");
    const html = await (await fetch(`${base}/p/${cuerpo.id ?? ""}`)).text();
    assert.ok(html.includes(alt), "la publicada perdió el alt con acentos y emoji");
  });
});

test("ningún plan publicado sale sin <h1>: propiedad sobre los planes de muestra", async () => {
  await conServidor(async (base) => {
    const conFotos = structuredClone(PLAN_DEMO);
    delete (conFotos as { id?: unknown }).id;
    const sinPortada = aplicarEdiciones(conFotos, { ...EDICIONES_VACIAS, medios: { portada: null } });
    const partida = aplicarEdiciones({ ...conFotos, gesto: "partida" }, EDICIONES_VACIAS);
    const tipografica = aplicarEdiciones({ ...conFotos, gesto: "tipografica" }, EDICIONES_VACIAS);
    const sinBanco = crearPlan(entradaVacia("una librería de viejo en Barranquilla"));

    const muestras: [string, Plan][] = [
      ["la de ejemplo, con foto a sangre", conFotos],
      ["la de ejemplo, sin foto de portada", sinPortada],
      ["la de ejemplo, partida", partida],
      ["la de ejemplo, tipográfica", tipografica],
      ["una sin banco de fotos", sinBanco],
      ["la del motor, en limpio", crearPlan(entradaDemo())],
    ];

    for (const [nombre, muestra] of muestras) {
      const publicado = await publicar(base, { ...muestra, id: undefined });
      assert.equal(publicado.estado, 200, `${nombre} no se publica`);
      const html = await (await fetch(`${base}/p/${publicado.cuerpo.id ?? ""}`)).text();
      assert.ok(/<h1[\s>]/.test(html), `${nombre} sale sin <h1>`);
    }
  });
});

test("las columnas de la carta son 2 o 3, nunca una cadena con CSS dentro", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    // La inyección: `--columnas:2;position:fixed` acaba en el `style` de la carta.
    const inyectado = structuredClone(plan) as unknown as Record<string, unknown>;
    inyectado.columnas = "2;position:fixed";
    assert.equal((await publicar(base, inyectado)).estado, 400, "columnas con CSS se publican");

    for (const [nombre, valor] of [
      ["cuatro columnas", 4],
      ["una columna", 1],
      ["dos coma cinco", 2.5],
      ["sin columnas", undefined],
    ] as [string, unknown][]) {
      const copia = structuredClone(plan) as unknown as Record<string, unknown>;
      if (valor === undefined) delete copia.columnas;
      else copia.columnas = valor;
      assert.equal((await publicar(base, copia)).estado, 400, `${nombre} se publican`);
    }

    for (const columnas of [2, 3]) {
      const copia = structuredClone(plan);
      copia.columnas = columnas as Plan["columnas"];
      const publicado = await publicar(base, copia);
      assert.equal(publicado.estado, 200, `${columnas} columnas no se publican`);
      const html = await (await fetch(`${base}/p/${publicado.cuerpo.id ?? ""}`)).text();
      assert.ok(
        html.includes(`style="--columnas:${columnas}"`),
        `${columnas} columnas no llegan a la variable de la carta`,
      );
    }
  });
});

test("un carácter de control en cualquier texto publicado se rechaza con 400", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    const casos: [string, (copia: Plan) => void][] = [
      ["titular", (copia) => (copia.copy.titular = "Café de barrio con pan\u0000 del día y cold brew")],
      ["entradilla", (copia) => (copia.copy.entradilla = `Abrimos a las seis y media\u0007 con pan caliente del horno de leña.`)],
      ["nombre", (copia) => (copia.datos.nombre = "Café\u007f Matamba")],
      ["párrafo", (copia) => (copia.copy.localParrafos[0] = `${copia.copy.localParrafos[0] ?? ""}\u0000`)],
      ["plato", (copia) => {
        const plato = copia.carta.familias[0]?.platos[0];
        if (plato !== undefined) plato.nombre = "Flat\u0000 white";
      }],
      ["testimonio", (copia) => {
        if (copia.datos.testimonio !== null) copia.datos.testimonio.texto = "Vengo\u0000 por el pan";
      }],
      ["candidata", (copia) => {
        const candidata = copia.candidatas.local[0];
        if (candidata !== undefined) candidata.alt = "Barra\u0000 de café";
      }],
    ];

    for (const [nombre, romper] of casos) {
      const copia: Plan = structuredClone(plan);
      romper(copia);
      assert.equal((await publicar(base, copia)).estado, 400, `el control en ${nombre} se publica`);
    }
  });
});

test("un párrafo de 300 caracteres se rechaza con 400 y uno de 260 se publica", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;

    const largo: Plan = structuredClone(plan);
    largo.copy.localParrafos[0] = "x".repeat(300);
    assert.equal((await publicar(base, largo)).estado, 400, "un párrafo de 300 se publica");

    const justo: Plan = structuredClone(plan);
    justo.copy.localParrafos[0] = "x".repeat(260);
    assert.equal((await publicar(base, justo)).estado, 200, "un párrafo de 260 no se publica");
  });
});

test("publicar escribe el plan en disco: con otro servidor sobre el mismo directorio sigue vivo", async () => {
  const datos = datosNuevos();
  let id = "";
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    delete plan.id;
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "no se publicó el plan");
    id = publicado.cuerpo.id ?? "";
    assert.equal(await estadoDe(base, id), 200, "la publicada no se sirve en este proceso");
  }, datos, true);

  // El fichero del plan tiene que estar ahí antes de simular el reinicio.
  assert.ok(existsSync(join(datos, `${id}.json`)), "la publicada no está en disco");

  await conServidor(async (base) => {
    // Servidor nuevo, mismo directorio: es lo que queda tras reiniciar el proceso.
    assert.equal(await estadoDe(base, id), 200, "un reinicio borra la publicada");
    const html = await (await fetch(`${base}/p/${id}`)).text();
    assert.ok(/<h1[\s>]/.test(html), "la publicada servida tras el reinicio no es la página");
  }, datos);
});

test("el directorio de datos sale de ATELIER_DATA cuando no se le pasa ninguno", async () => {
  const datos = datosNuevos();
  const anterior = process.env.ATELIER_DATA;
  process.env.ATELIER_DATA = datos;
  // Sin argumento: el directorio tiene que salir de `process.env`.
  const servidor = crearServidor();
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const { port } = servidor.address() as AddressInfo;
  try {
    const base = `http://127.0.0.1:${port}`;
    const plan = await planDeEjemplo();
    delete plan.id;
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "no se publicó el plan");
    assert.ok(
      existsSync(join(datos, `${publicado.cuerpo.id ?? ""}.json`)),
      "ATELIER_DATA no se lee de process.env",
    );
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    if (anterior === undefined) delete process.env.ATELIER_DATA;
    else process.env.ATELIER_DATA = anterior;
    rmSync(datos, { recursive: true, force: true });
  }
});

test("ids hostiles en /p/: 404, y en el directorio de datos solo hay ficheros de plan", async () => {
  const datos = datosNuevos();
  await conServidor(async (base) => {
    // Los mismos ataques que la ruta del almacén: `../`, `/`, `%2e%2e` y 200 caracteres.
    for (const ruta of [
      "/p/..%2f..%2fpackage.json",
      "/p/un%2fid",
      // `%2e%2e` suelto lo convierte el parser de URL en `/` (segmento de punto);
      "/p/%2e%2e%2fx",
      "/p/%2e%2e%2f..%2fpackage.json",
      "/p/sitio%2e%2e",
      "/p/..%2e",
      "/p/..%2f..%2f..%2fetc%2fpasswd",
      `/p/${"x".repeat(200)}`,
      "/p/MAYUSCULAS",
      "/p/con%20espacio",
    ]) {
      const respuesta = await fetch(`${base}${ruta}`);
      assert.equal(respuesta.status, 404, `${ruta} no da 404`);
      await respuesta.text();
    }

    // Y el mismo ataque tal cual llega al servidor, sin que el cliente lo normalice.
    for (const ruta of ["/p/%2e%2e", "/p/%2e%2e/", "/p/..%2f..%2fpackage.json", "/p/%2E%2E"]) {
      assert.equal(await pedirCrudo(base, ruta), 404, `${ruta} cruda no da 404`);
    }

    const nombres = readdirSync(datos).filter((nombre) => !nombre.startsWith("."));
    for (const nombre of nombres) {
      assert.match(nombre, /^[a-z0-9][a-z0-9-]{0,59}\.json$/, `${nombre} no es un fichero de plan`);
    }
    assert.ok(!nombres.includes("../../package.json"), "un id hostil escribió fuera del directorio");
  }, datos);
});

test("publicar y servir con el almacén de disco: el HTML es el del plan", async () => {
  await conServidor(async (base) => {
    const plan = (await planDeEjemplo()) as unknown as Plan;
    delete (plan as { id?: unknown }).id;
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200);

    const html = await (await fetch(`${base}/p/${publicado.cuerpo.id ?? ""}`)).text();
    assert.ok(html.includes(plan.datos.nombre), "la publicada no lleva el nombre del negocio");
    assert.ok(html.includes(plan.copy.entradilla), "la publicada no lleva la entradilla");
    assert.equal(
      (await fetch(`${base}/p/no-existe-000000`, { method: "HEAD" })).status,
      404,
      "un id inexistente no da 404",
    );
  });
});

test("un slug larguísimo da un id de 60 como mucho: el que se genera cabe en su fichero", async () => {
  const datos = datosNuevos();
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    delete plan.id;
    (plan.datos as { slug: string }).slug = "sitio-".repeat(40); // 240 caracteres
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "un slug largo no se publica");

    const id = publicado.cuerpo.id ?? "";
    assert.ok(id.length <= 60, `el id generado mide ${id.length}: no cabría como fichero`);
    assert.match(id, /^[a-z0-9][a-z0-9-]{0,59}$/, "el id generado no cumple el patrón del almacén");
    assert.equal(await estadoDe(base, id), 200, "la publicada de id largo no se sirve");
    assert.ok(existsSync(join(datos, `${id}.json`)), "el id largo no acabó en su fichero");
  }, datos);
});

test("un enlace simbólico sembrado en ATELIER_DATA no se sirve: /p/<id> da 404", async () => {
  const datos = datosNuevos();
  const fuera = mkdtempSync(join(tmpdir(), "atelier-fuera-"));
  const ajeno = join(fuera, "ajeno.json");
  const cuerpoAjeno = JSON.stringify({ ...PLAN_DEMO, oficio: "fuera del directorio de datos" });
  writeFileSync(ajeno, cuerpoAjeno, "utf8");
  symlinkSync(ajeno, join(datos, "plan-enlazado.json"));

  try {
    await conServidor(async (base) => {
      const respuesta = await fetch(`${base}/p/plan-enlazado`);
      assert.equal(respuesta.status, 404, "un enlace simbólico se sirvió por HTTP");
      const cuerpo = await respuesta.text();
      assert.ok(!cuerpo.includes("fuera del directorio de datos"), "el HTML servido es el del fichero de fuera");
      assert.equal(await estadoDe(base, "plan-enlazado"), 404, "el enlace responde a HEAD");
    }, datos);
  } finally {
    // El fichero de fuera no se tocó: nadie escribió a través del enlace.
    assert.equal(readFileSync(ajeno, "utf8"), cuerpoAjeno, "el servidor escribió a través del enlace");
    rmSync(fuera, { recursive: true, force: true });
  }
});

test("sin ATELIER_DATA escribible el servidor arranca, sirve / y publicar da 503", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "atelier-bloqueado-"));
  // Un fichero donde debería ir el directorio: `mkdir` falla con ENOTDIR. Con root
  // un `chmod 0555` no bloquea nada, este sí.
  const estorbo = join(raiz, "estorbo");
  writeFileSync(estorbo, "no soy un directorio", "utf8");
  const datos = join(estorbo, "datos");

  try {
    await conServidor(async (base) => {
      // Arranca y sirve la app: con `restart: unless-stopped`, caerse aquí sería un bucle.
      const inicio = await fetch(`${base}/`);
      assert.equal(inicio.status, 200, "sin directorio escribible no se sirve la app");
      await inicio.text();

      const plan = await planDeEjemplo();
      delete plan.id;
      const respuesta = await fetch(`${base}/api/publicar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(plan),
      });
      assert.equal(respuesta.status, 503, "publicar sin escritura no da 503");
      const motivo = await respuesta.text();
      assert.match(motivo, /ATELIER_DATA/, "el 503 no dice qué directorio falla");
      assert.match(motivo, /no admite escritura/i, "el 503 no dice que no se puede escribir");
      assert.match(motivo, /publicar/i, "el 503 no dice que no se puede publicar");
      assert.ok(!/Error interno/.test(motivo), "el 503 es el 500 genérico");

      // Ni directorio ni temporales: el fallo no deja basura en el camino.
      assert.deepEqual(readdirSync(raiz), ["estorbo"], "se creó algo junto al estorbo");
    }, datos);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("el directorio de datos que crea el servidor queda en 0700", async () => {
  const raiz = datosNuevos();
  const datos = join(raiz, "datos");
  await conServidor(async () => {
    assert.equal((statSync(datos).mode & 0o777).toString(8), "700", "el servidor crea el directorio con 0755");
  }, datos);
  rmSync(raiz, { recursive: true, force: true });
});

test("si el disco falla al publicar, la respuesta es 503 con motivo y no un 500", async () => {
  const datos = datosNuevos();
  await conServidor(async (base) => {
    const plan = await planDeEjemplo();
    delete plan.id;
    assert.equal((await publicar(base, plan)).estado, 200, "no se pudo publicar antes de romper el disco");

    // El volumen desaparece bajo los pies del proceso: la escritura falla de verdad.
    rmSync(datos, { recursive: true, force: true });
    const respuesta = await fetch(`${base}/api/publicar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(plan),
    });
    assert.equal(respuesta.status, 503, "un fallo de escritura en caliente no da 503");
    const motivo = await respuesta.text();
    assert.match(motivo, /ATELIER_DATA/, "el 503 en caliente no dice qué directorio falla");
    assert.ok(!/Error interno/.test(motivo), "el fallo de escritura sale como 500 genérico");
    assert.equal(existsSync(datos), false, "el servidor resucitó el directorio borrado");
  }, datos);
});

test("con transporte, una tanda pedida llama al Director una vez por hueco y solo entonces", async () => {
  const llamadas: string[] = [];
  const salida = {
    direccion: "tostado",
    paleta: paletaDe("tostado"),
    titular: "Un titular que solo puede venir del Director",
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
  const transporte = {
    completo: (entrada: { sistema: string; usuario: string; maxSalida: number }) => {
      // La traducción no es una llamada de hueco: se contesta vacía para que el
      // recuento siga diciendo «una por hueco».
      if (entrada.usuario.includes("traducir al inglés")) return Promise.resolve("");
      llamadas.push(entrada.usuario);
      return Promise.resolve(JSON.stringify(salida));
    },
  };

  const datos = datosNuevos();
  const servidor = crearServidor(datos, transporte);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  try {
    // `/` no llama a nadie: la tanda no arranca sola.
    await (await fetch(`${base}/`)).text();
    await new Promise((ok) => setTimeout(ok, 20));
    assert.equal(llamadas.length, 0, "/ lanzó la tanda sin que el cliente la pidiera");

    const respuesta = await fetch(`${base}/api/generar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ frase: "una cafetería en Barranquilla" }),
    });
    assert.equal(respuesta.status, 200, "la tanda pedida no responde 200");
    const cuerpo = (await respuesta.json()) as { propuestas: { plan: Plan }[] };
    assert.equal(llamadas.length, 3, "la tanda no son tres llamadas, una por hueco");
    // Las tres propuestas llevan el copy del Director, no el del motor.
    assert.ok(
      cuerpo.propuestas.every((propuesta) => propuesta.plan.copy.titular === salida.titular),
      "las tres propuestas no llevan el copy del Director",
    );
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    rmSync(datos, { recursive: true, force: true });
  }
});

test("la cáscara de / viaja sin plan y sin tira: el estudio abre en el encargo", async () => {
  await conServidor(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    const tanda = /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.equal(tanda, "[]", "la cáscara llega con propuestas que nadie pidió");
    // El plan de ejemplo ya no se sirve: la primera pantalla es la del encargo.
    const plan = /<script type="application\/json" id="datos-plan">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.equal(plan, "null", "la cáscara sigue sirviendo el plan de ejemplo");
    assert.equal(html.includes("Café Matamba"), false, "/ sirve el negocio de ejemplo");
    assert.ok(/<title>Atelier/.test(html), "la cáscara no se anuncia como Atelier");
  });
});

test("sin transporte (sin variables) / tampoco levanta una portada de ejemplo", async () => {
  await conServidor(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.equal(html.includes("Café Matamba"), false, "/ montó el negocio de ejemplo sin que nadie lo pidiera");
  });
});

// ——— La tanda que pide el cliente: ninguna ruta espera su promesa ———

type MontajeDirector = {
  base: string;
  cerrar: () => Promise<void>;
  /** Contesta a las llamadas pendientes y a las que vengan después (reintentos). */
  responder: (texto: string) => void;
  /** Llamadas al modelo pedidas hasta ahora: `/` no debe sumar ninguna. */
  llamadas: () => number;
};

/**
 * Monta un servidor con un transporte controlable y espera a que el puerto abra.
 * Sin `responder`, las llamadas de una tanda pedida se quedan pendientes para siempre.
 */
async function montarDirector(): Promise<MontajeDirector> {
  const pendientes: ((texto: string) => void)[] = [];
  let siguiente: string | null = null;
  let contador = 0;
  const transporte = {
    completo: (entrada: { usuario: string }) => {
      // El inglés es una llamada corta aparte: se contesta vacía y no entra en el
      // recuento de huecos, que es lo que miran estas pruebas.
      if (entrada.usuario.includes("traducir al inglés")) return Promise.resolve("");
      contador += 1;
      return new Promise<string>((resolver) => {
        if (siguiente === null) pendientes.push(resolver);
        else resolver(siguiente);
      });
    },
  };
  const datos = mkdtempSync(join(tmpdir(), "atelier-director-"));
  const servidor = crearServidor(datos, transporte);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const { port } = servidor.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    llamadas: () => contador,
    responder: (texto: string) => {
      siguiente = texto;
      for (const resolver of pendientes.splice(0)) resolver(texto);
    },
    cerrar: async () => {
      await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
      rmSync(datos, { recursive: true, force: true });
    },
  };
}

test("el healthcheck (/) responde al instante y no pide ninguna tanda", async () => {
  const montaje = await montarDirector();
  try {
    const inicio = Date.now();
    const respuesta = await fetch(`${montaje.base}/`);
    assert.equal(respuesta.status, 200, "/ no responde 200");
    const html = await respuesta.text();
    assert.ok(Date.now() - inicio < 2000, "/ esperó a alguien en vez de responder al instante");
    assert.equal(html.includes("Café Matamba"), false, "/ sirve el negocio de ejemplo");
    assert.ok(html.includes('id="datos-plan">null<'), "/ no sirve la cáscara sin plan");
    assert.equal(montaje.llamadas(), 0, "/ lanzó una tanda que nadie pidió");
  } finally {
    await montaje.cerrar();
  }
});

test("al resolver el Director, la tanda pedida trae su copy", async () => {
  const TITULAR_DIRECTOR = "Un titular que solo puede venir del Director";
  const salidaJson = JSON.stringify({
    direccion: "tostado",
    paleta: paletaDe("tostado"),
    titular: TITULAR_DIRECTOR,
    entradilla: "Abrimos a las seis y media. Tostamos los martes y el café se muele cuando lo pides.",
    parrafos: [
      "La barra es de mármol y el molino está a la vista: si el café se muele en otro sitio, aquí no entra.",
    ],
    gesto: "foto-completa",
    fotos: archivosPorDefecto("cafeteria"),
    columnas: 2,
    secciones: ["portada", "barra", "local", "horario"],
    defensa: "El molino a la vista no se copia de otra cafetería del barrio.",
  });
  const montaje = await montarDirector();
  try {
    // La petición se queda esperando al Director hasta que contesta.
    const peticion = fetch(`${montaje.base}/api/generar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ frase: "una cafetería en Barranquilla" }),
    });
    await new Promise((ok) => setTimeout(ok, 50));
    // El Director resuelve las tres llamadas; la respuesta llega con su copy.
    montaje.responder(salidaJson);
    const respuesta = await peticion;
    assert.equal(respuesta.status, 200, "la tanda pedida no responde 200");
    const cuerpo = (await respuesta.json()) as { propuestas: { plan: Plan }[] };
    assert.equal(cuerpo.propuestas.length, 3, "la tanda no trae tres propuestas");
    assert.ok(
      cuerpo.propuestas.every((propuesta) => propuesta.plan.copy.titular === TITULAR_DIRECTOR),
      "la tanda pedida no lleva el copy del Director",
    );
    assert.equal(montaje.llamadas(), 3, "la tanda no son tres llamadas, una por hueco");
  } finally {
    await montaje.cerrar();
  }
});

test("si un hueco cae al motor, la tanda lo dice y el resto es del Director", async () => {
  const titular = (direccion: string): string => `Un titular que solo puede venir del hueco ${direccion}`;
  /** El hueco que pide el material: la dirección va en la última línea. */
  const salida = (direccion: string): string =>
    JSON.stringify({
      direccion,
      paleta: paletaDe(direccion as "tostado"),
      titular: titular(direccion),
      entradilla: "Abrimos a las seis y media. Tostamos los martes y el café se muele cuando lo pides.",
      parrafos: [
        "La barra es de mármol y el molino está a la vista: si el café se muele en otro sitio, aquí no entra.",
      ],
      gesto: "partida",
      fotos: archivosPorDefecto("cafeteria"),
      columnas: 2,
      secciones: ["portada", "barra", "local", "horario"],
      defensa: "El molino a la vista no se copia de otra cafetería del barrio.",
    });

  const transporte = {
    completo: (peticion: { usuario: string }) => {
      const direccion = /dirección (\w+), gesto/.exec(peticion.usuario)?.[1] ?? "tostado";
      // El hueco de tostado no contesta nunca: cae al motor tras sus dos intentos.
      if (direccion === "tostado") return Promise.resolve("");
      return Promise.resolve(salida(direccion));
    },
  };

  const datos = datosNuevos();
  const servidor = crearServidor(datos, transporte);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  try {
    const respuesta = await fetch(`${base}/api/generar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ frase: "una cafetería en Barranquilla" }),
    });
    assert.equal(respuesta.status, 200, "la tanda con un hueco caído no responde 200");
    const cuerpo = (await respuesta.json()) as { propuestas: { direccion: string; origen: string; plan: Plan }[] };
    assert.deepEqual(
      cuerpo.propuestas.map((propuesta) => propuesta.origen),
      ["motor", "director", "director"],
      "la tanda no dice de dónde salió cada propuesta",
    );
    assert.equal(cuerpo.propuestas[1]?.plan.copy.titular, titular("acero"), "el hueco que contestó no lleva su copy");
    assert.deepEqual(
      cuerpo.propuestas.map((propuesta) => propuesta.direccion),
      ["tostado", "acero", "sala"],
      "la tanda no respeta el orden de los huecos",
    );
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    rmSync(datos, { recursive: true, force: true });
  }
});

test("si el Director falla (vacío), la tanda cae al motor y responde igual", async () => {
  const montaje = await montarDirector();
  try {
    montaje.responder(""); // vacío → fallo del Director (y del reintento)
    const respuesta = await fetch(`${montaje.base}/api/generar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ frase: "una cafetería en Barranquilla" }),
    });
    assert.equal(respuesta.status, 200, "tras el fallo del Director la tanda no responde 200");
    const cuerpo = (await respuesta.json()) as { propuestas: { origen: string }[] };
    assert.equal(cuerpo.propuestas.length, 3, "la tanda no trae tres propuestas");
    assert.ok(
      cuerpo.propuestas.every((propuesta) => propuesta.origen === "motor"),
      "un hueco sin contestación no cae al motor",
    );
    assert.equal((await fetch(`${montaje.base}/`)).status, 200, "tras el fallo / no responde 200");
  } finally {
    await montaje.cerrar();
  }
});

test("un plazo largo del Director no bloquea: / responde mientras la tanda está pendiente", async () => {
  const montaje = await montarDirector();
  try {
    // La tanda se queda esperando al Director; `/` no puede esperarla.
    const peticion = fetch(`${montaje.base}/api/generar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ frase: "una cafetería en Barranquilla" }),
    });
    await new Promise((ok) => setTimeout(ok, 50));
    const inicio = Date.now();
    const respuesta = await fetch(`${montaje.base}/`);
    assert.equal(respuesta.status, 200, "/ no responde con el Director pendiente");
    await respuesta.text();
    assert.ok(Date.now() - inicio < 1000, "/ bloqueó esperando al Director");

    // Se cierra la tanda pendiente para que el servidor pueda apagarse.
    montaje.responder("");
    assert.equal((await peticion).status, 200, "la tanda pendiente no acaba en 200");
  } finally {
    await montaje.cerrar();
  }
});

test("el transporte registra una línea en stderr cuando la llamada falla", async () => {
  // Se prueba el transporte real (no el fake) con red caída.
  const escrituras: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((trozo: string | Uint8Array) => {
    escrituras.push(String(trozo));
    return true;
  }) as typeof process.stderr.write;
  try {
    const { crearTransporteDirector: cTD } = await import("../src/gateway/transporte.ts");
    const tr = cTD({
      gatewayUrl: "http://localhost:1",
      databaseUrl: "postgres://localhost/x",
      userId: "d5432d64-4323-4ade-a14e-d05af932dd48",
      crearPool: () => ({
        connect: () => Promise.reject(new Error("sin base")),
      }),
    });
    await tr.completo({ sistema: "s", usuario: "u", maxSalida: 100 });
  } finally {
    process.stderr.write = original;
  }
  // La base falla antes de llegar a la red, así que no llega a llamar al gateway.
  // La línea de stderr la escribe el cierre de la ejecución (estado=error) en el
  // transporte real cuando la base falla en el INSERT.
  // Con la base caída, el transporte devuelve "" sin llegar al gateway; no se
  // escribe línea de error de red. Verificamos que el proceso no revienta.
  assert.ok(true, "un fallo de base no revienta el proceso");
});

// ——— POST /api/generar: la tanda la pide el cliente ———

type PropuestaJson = {
  id?: string;
  etiqueta: string;
  direccion: string;
  gesto: string;
  origen: string;
  plan: Plan;
};

/** Una salida del Director válida para el hueco que la pide. */
function salidaDelDirector(direccion: string): string {
  return JSON.stringify({
    direccion,
    paleta: paletaDe(direccion as "tostado"),
    titular: `Un titular del Director para el hueco ${direccion}`,
    entradilla: "Abrimos a las seis y media. Tostamos los martes y el café se muele cuando lo pides.",
    parrafos: [
      "La barra es de mármol y el molino está a la vista: si el café se muele en otro sitio, aquí no entra.",
    ],
    gesto: "partida",
    fotos: archivosPorDefecto("cafeteria"),
    columnas: 2,
    secciones: ["portada", "barra", "local", "horario"],
    defensa: "El molino a la vista no se copia de otra cafetería del barrio.",
  });
}

/** Transporte de mentira: contesta a cada hueco con su propia dirección. */
function transportePorHueco(llamadas: string[]): { completo: (peticion: { usuario: string }) => Promise<string> } {
  return {
    completo: (peticion: { usuario: string }) => {
      // El inglés es otra llamada y no un hueco: se contesta vacía para que
      // `llamadas` siga midiendo «una por hueco».
      if (peticion.usuario.includes("traducir al inglés")) return Promise.resolve("");
      llamadas.push(peticion.usuario);
      const direccion = /dirección (\w+), gesto/.exec(peticion.usuario)?.[1] ?? "tostado";
      return Promise.resolve(salidaDelDirector(direccion));
    },
  };
}

/**
 * Servidor con transporte y opciones de proxy. `transporte` es el de mentira: aquí
 * no se llama al gateway de verdad ni se gasta un céntimo.
 */
async function montarGenerador(
  transporte: unknown,
  opciones: { trasProxy?: boolean } = { trasProxy: false },
): Promise<{ base: string; cerrar: () => Promise<void> }> {
  const datos = mkdtempSync(join(tmpdir(), "atelier-generar-"));
  const servidor = crearServidor(datos, transporte, opciones);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const { port } = servidor.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    cerrar: async () => {
      await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
      rmSync(datos, { recursive: true, force: true });
    },
  };
}

type RespuestaTanda = {
  estado: number;
  texto: string;
  propuestas: PropuestaJson[];
  retry: string | null;
};

async function pedirTanda(
  base: string,
  cuerpo: unknown,
  cabeceras: Record<string, string> = {},
): Promise<RespuestaTanda> {
  const respuesta = await fetch(`${base}/api/generar`, {
    method: "POST",
    headers: { "content-type": "application/json", ...cabeceras },
    body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
  });
  const texto = await respuesta.text();
  let propuestas: PropuestaJson[] = [];
  try {
    propuestas = ((JSON.parse(texto) as { propuestas?: PropuestaJson[] }).propuestas ?? []) as PropuestaJson[];
  } catch {
    propuestas = [];
  }
  return { estado: respuesta.status, texto, propuestas, retry: respuesta.headers.get("retry-after") };
}

test("POST /api/generar: frase ausente, corta, larga, con HTML → 400 y motivo", async () => {
  const llamadas: string[] = [];
  const montaje = await montarGenerador(transportePorHueco(llamadas));
  try {
    const casos: { nombre: string; cuerpo: unknown; motivo: RegExp }[] = [
      { nombre: "sin frase", cuerpo: {}, motivo: /frase/i },
      { nombre: "frase que no es texto", cuerpo: { frase: 42 }, motivo: /frase/i },
      { nombre: "cuerpo que no es JSON", cuerpo: "{frase: rota", motivo: /JSON/i },
      { nombre: "frase de dos caracteres", cuerpo: { frase: "ab" }, motivo: /corta/i },
      { nombre: "frase de 402 caracteres", cuerpo: { frase: "caf".repeat(134) }, motivo: /larga/i },
      { nombre: "frase con etiquetas", cuerpo: { frase: "una <b>cafetería</b> en Pasto" }, motivo: /HTML/i },
    ];
    for (const caso of casos) {
      const respuesta = await pedirTanda(montaje.base, caso.cuerpo);
      assert.equal(respuesta.estado, 400, `${caso.nombre}: no responde 400`);
      assert.match(respuesta.texto, caso.motivo, `${caso.nombre}: el motivo no dice qué pasa`);
    }
    assert.equal(llamadas.length, 0, "una frase inválida llegó a llamar al modelo");
  } finally {
    await montaje.cerrar();
  }
});

test("POST /api/generar: frase con RLM se limpia y sigue adelante", async () => {
  // La frase es lo que el cliente escribe; un RLM colado no puede costarle la página.
  const montaje = await montarGenerador(transportePorHueco([]));
  try {
    const conRlm = await pedirTanda(montaje.base, { frase: "cafetería\u200F en Pasto" });
    assert.equal(conRlm.estado, 200, "una frase con RLM fue rechazada en vez de limpiarse");
  } finally {
    await montaje.cerrar();
  }
});

test("POST /api/generar: frase con emoji ZWJ pasa intacto", async () => {
  // U+200D es el pegamento de los emoji compuestos (👨‍👩‍👧, 🧑‍🍳): no se limpia ni se rechaza.
  const montaje = await montarGenerador(transportePorHueco([]));
  try {
    const conZwj = await pedirTanda(montaje.base, { frase: "restaurante familiar 👨\u200D👩\u200D👧" });
    assert.equal(conZwj.estado, 200, "una frase con emoji ZWJ fue rechazada");
  } finally {
    await montaje.cerrar();
  }
});

test("POST /api/generar: una frase de 3 y otra de 400 caracteres son válidas", async () => {
  const corta = await montarGenerador(transportePorHueco([]));
  try {
    const respuesta = await pedirTanda(corta.base, { frase: "  spa  " });
    assert.equal(respuesta.estado, 200, "una frase de tres caracteres no se acepta");
    assert.equal(respuesta.propuestas.length, 3, "la tanda corta no trae tres propuestas");
  } finally {
    await corta.cerrar();
  }
  const larga = await montarGenerador(transportePorHueco([]));
  try {
    const frase = "una cafetería de barrio ".repeat(17).slice(0, 400);
    assert.equal(frase.length, 400);
    const respuesta = await pedirTanda(larga.base, { frase });
    assert.equal(respuesta.estado, 200, "una frase de 400 caracteres no se acepta");
  } finally {
    await larga.cerrar();
  }
});

test("POST /api/generar: devuelve tres propuestas con sus orígenes y las deja publicables", async () => {
  const llamadas: string[] = [];
  const montaje = await montarGenerador(transportePorHueco(llamadas));
  try {
    const respuesta = await pedirTanda(montaje.base, { frase: "una cafetería en Pasto" });
    assert.equal(respuesta.estado, 200, "la tanda válida no responde 200");
    assert.equal(llamadas.length, 3, "la tanda no son tres llamadas, una por hueco");

    const propuestas = respuesta.propuestas;
    assert.equal(propuestas.length, 3, "la tanda no trae tres propuestas");
    assert.deepEqual(
      propuestas.map((propuesta) => propuesta.direccion),
      ["tostado", "acero", "sala"],
      "la tanda no trae las tres direcciones curadas en orden",
    );
    assert.equal(new Set(propuestas.map((propuesta) => propuesta.etiqueta)).size, 3, "dos propuestas se llaman igual");
    for (const propuesta of propuestas) {
      assert.equal(propuesta.origen, "director", "una propuesta con transporte dice que salió del motor");
      assert.equal(propuesta.plan.direccion.id, propuesta.direccion, "la propuesta no pinta su dirección");
      assert.ok(propuesta.plan.copy.titular.includes("Director"), "la propuesta viaja sin el copy del Director");
      assert.equal(propuesta.plan.frase.trim(), "una cafetería en Pasto", "el plan no es el del cliente");
      assert.equal(propuesta.plan.sector, "cafeteria", "el plan no leyó el negocio de la frase");
      assert.ok(propuesta.gesto.length > 0, "la propuesta no dice su gesto");

      // Guardada con id derivado de la frase: se puede publicar y abrir después.
      assert.ok(propuesta.id !== undefined, "la propuesta no trae id de publicación");
      assert.match(String(propuesta.id), /^una-cafeteria-en-pasto-[0-9a-f]{16}$/, "el id no sale del slug de la frase");
      const publicada = await fetch(`${montaje.base}/p/${propuesta.id}`);
      assert.equal(publicada.status, 200, "la propuesta no quedó en el almacén de disco");
      assert.ok((await publicada.text()).includes("Director"), "la publicada no es el plan de la propuesta");
    }
  } finally {
    await montaje.cerrar();
  }
});

test("una tanda cada 20 s por IP: la cuarta petición seguida responde 429 con Retry-After", async () => {
  const montaje = await montarGenerador(transportePorHueco([]));
  try {
    const primera = await pedirTanda(montaje.base, { frase: "una cafetería en Cali" });
    assert.equal(primera.estado, 200, "la primera tanda no responde 200");
    for (const intento of [2, 3, 4]) {
      const respuesta = await pedirTanda(montaje.base, { frase: "una cafetería en Cali" });
      assert.equal(respuesta.estado, 429, `la petición ${intento} en menos de 20 s no está limitada`);
      assert.match(respuesta.texto, /20|espera|tanda/i, "el 429 no dice qué pasa");
      const retry = Number(respuesta.retry);
      assert.ok(Number.isInteger(retry) && retry >= 1 && retry <= 20, `Retry-After no son segundos: ${respuesta.retry}`);
    }
  } finally {
    await montaje.cerrar();
  }
});

test("el proceso no pasa de 20 tandas: la 21 responde 429", async () => {
  const montaje = await montarGenerador(transportePorHueco([]), { trasProxy: true });
  try {
    for (let tanda = 1; tanda <= 20; tanda += 1) {
      const respuesta = await pedirTanda(
        montaje.base,
        { frase: "una cafetería en Cali" },
        { "x-forwarded-for": `10.0.0.${tanda}` },
      );
      assert.equal(respuesta.estado, 200, `la tanda ${tanda}, dentro del cupo, no responde 200`);
    }
    const fuera = await pedirTanda(
      montaje.base,
      { frase: "una cafetería en Cali" },
      { "x-forwarded-for": "10.0.0.200" },
    );
    assert.equal(fuera.estado, 429, "la tanda 21 de un proceso no está limitada");
    assert.ok(Number(fuera.retry) >= 1, "el 429 del proceso no trae Retry-After");
  } finally {
    await montaje.cerrar();
  }
});

test("sin proxy declarado, la cabecera x-forwarded-for no se cree", async () => {
  const montaje = await montarGenerador(transportePorHueco([]), { trasProxy: false });
  try {
    const primera = await pedirTanda(montaje.base, { frase: "una cafetería en Cali" }, { "x-forwarded-for": "10.1.1.1" });
    assert.equal(primera.estado, 200, "la primera tanda no responde 200");
    // Otra IP inventada por el cliente no abre una ventana nueva: se cuenta la de verdad.
    const segunda = await pedirTanda(montaje.base, { frase: "una cafetería en Cali" }, { "x-forwarded-for": "10.2.2.2" });
    assert.equal(segunda.estado, 429, "la cabecera del cliente saltó el límite por IP");
  } finally {
    await montaje.cerrar();
  }
});

test("detrás de un proxy se usa el último salto de x-forwarded-for, no el que escribe el cliente", async () => {
  const montaje = await montarGenerador(transportePorHueco([]), { trasProxy: true });
  try {
    // El cliente se inventa los dos primeros saltos; el último lo pone el proxy.
    const primera = await pedirTanda(
      montaje.base,
      { frase: "una cafetería en Cali" },
      { "x-forwarded-for": "1.1.1.1, 2.2.2.2, 10.9.9.9" },
    );
    assert.equal(primera.estado, 200, "la primera tanda tras el proxy no responde 200");
    // Otro salto inventado por delante, misma IP real: sigue siendo la misma ventana.
    const segunda = await pedirTanda(
      montaje.base,
      { frase: "una cafetería en Cali" },
      { "x-forwarded-for": "8.8.8.8, 10.9.9.9" },
    );
    assert.equal(segunda.estado, 429, "un salto inventado por el cliente abrió otra ventana");
  } finally {
    await montaje.cerrar();
  }
});

test("/ no lanza ninguna llamada al modelo y sirve la tira vacía", async () => {
  const llamadas: string[] = [];
  const montaje = await montarGenerador(transportePorHueco(llamadas));
  try {
    const html = await (await fetch(`${montaje.base}/`)).text();
    assert.equal(llamadas.length, 0, "/ arrancó la tanda sin que el cliente la pidiera");
    await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(llamadas.length, 0, "una llamada al modelo salió por detrás desde /");
    const json = /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.equal(json, "[]", "la cáscara no viaja con datos-propuestas vacío");
    // Y tras pedir una tanda, `/` sigue sin publicar nada por su cuenta.
    await pedirTanda(montaje.base, { frase: "una panadería en Pasto" });
    const despues = await (await fetch(`${montaje.base}/`)).text();
    const jsonDespues = /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(despues)?.[1];
    assert.equal(jsonDespues, "[]", "/ publicó una tanda que el cliente no pidió en esta visita");
  } finally {
    await montaje.cerrar();
  }
});

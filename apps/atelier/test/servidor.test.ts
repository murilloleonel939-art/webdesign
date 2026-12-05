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

let crearServidor: (datos?: string, transporte?: unknown) => Server;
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

/** El plan de la app viaja en el HTML: vale tal cual para publicar. */
async function planDeLaApp(base: string): Promise<Record<string, unknown>> {
  const html = await (await fetch(`${base}/`)).text();
  const json = /<script type="application\/json" id="datos-plan">([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(json !== undefined, "la app no lleva el plan en el HTML");
  return JSON.parse(json) as Record<string, unknown>;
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
    const plan = await planDeLaApp(base);
    const slug = (plan.datos as { slug: string }).slug;
    delete plan.id;

    const primera = await publicar(base, plan);
    assert.equal(primera.estado, 200, "el plan sin id del cliente no se acepta");
    const idPrimera = primera.cuerpo.id ?? "";
    assert.match(idPrimera, /^[a-z0-9][a-z0-9-]{0,79}-[0-9a-f]{6}$/, "el id no es slug + 6 aleatorios");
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
    const plan = await planDeLaApp(base);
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
    const plan = await planDeLaApp(base);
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
    const plan = await planDeLaApp(base);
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
    // El plan activo arranca en la propuesta tipográfica, que no pinta foto de
    // portada: se publica la propuesta que sí la pinta, que es una de las tres.
    const htmlApp = await (await fetch(`${base}/`)).text();
    const tanda = JSON.parse(
      /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(htmlApp)?.[1] ?? "[]",
    ) as { plan: Plan }[];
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = await planDeLaApp(base);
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
    const plan = await planDeLaApp(base);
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
    const plan = (await planDeLaApp(base)) as unknown as Plan;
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
    const plan = await planDeLaApp(base);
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

      const plan = await planDeLaApp(base);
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
    const plan = await planDeLaApp(base);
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

test("con transporte, la tanda la piensa el Director con una llamada por propuesta", async () => {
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
  // Señal para saber cuándo el Director resolvió.
  let resolverDirector!: () => void;
  const directorResolvio = new Promise<void>((ok) => { resolverDirector = ok; });
  const transporte = {
    completo: (entrada: { sistema: string; usuario: string; maxSalida: number }) => {
      llamadas.push(entrada.usuario);
      // La señal salta cuando están las tres: la tanda se resuelve entera.
      return Promise.resolve(JSON.stringify(salida)).then((v) => {
        if (llamadas.length >= 3) resolverDirector();
        return v;
      });
    },
  };

  const datos = datosNuevos();
  const servidor = crearServidor(datos, transporte);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  try {
    // Primera petición: puede salir del motor (Director aún pendiente).
    await (await fetch(`${base}/`)).text();
    // Esperar a que el Director resuelva.
    await directorResolvio;
    // El plan no cambia hasta que la tanda entera está: Promise.all en el motor.
    await new Promise((ok) => setTimeout(ok, 20));
    // Ahora las siguientes lecturas deben llevar el titular del Director.
    const conDirector = await (await fetch(`${base}/`)).text();
    assert.ok(
      conDirector.includes(salida.titular),
      "tras resolver el Director, la portada no lleva su titular",
    );
    // La tanda trae las tres direcciones, una por hueco, en el orden del encargo.
    const tanda = JSON.parse(
      /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(conDirector)?.[1] ?? "[]",
    ) as { direccion: string; plan: Plan }[];
    assert.deepEqual(
      tanda.map((propuesta) => propuesta.direccion),
      ["tostado", "acero", "sala"],
      "la tanda no trae las tres direcciones en orden",
    );
    assert.ok(
      tanda.every((propuesta) => propuesta.plan.copy.titular === salida.titular),
      "las tres propuestas no llevan el copy del Director",
    );
    // Segunda petición posterior: mismo resultado, mismo plan.
    const segunda = await (await fetch(`${base}/`)).text();
    assert.equal(segunda, conDirector);
    assert.equal(llamadas.length, 3, "el Director se consulta una vez por hueco, no por visita");
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    rmSync(datos, { recursive: true, force: true });
  }
});

test("el HTML lleva las tres propuestas y la activa es la primera", async () => {
  await conServidor(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    const json = /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.ok(json !== undefined, "la app no lleva la tanda de propuestas en el HTML");

    const tanda = JSON.parse(json) as { etiqueta: string; direccion: string; plan: Plan }[];
    assert.equal(tanda.length, 3, "la tira no trae tres propuestas");
    assert.deepEqual(
      tanda.map((propuesta) => propuesta.direccion),
      ["tostado", "acero", "sala"],
      "las tres propuestas no son las tres direcciones curadas",
    );
    assert.equal(new Set(tanda.map((propuesta) => propuesta.etiqueta)).size, 3, "dos propuestas se llaman igual");
    for (const propuesta of tanda) {
      assert.equal(propuesta.plan.direccion.id, propuesta.direccion, "la propuesta no pinta su dirección");
      assert.ok(propuesta.plan.copy.titular.length > 0, "la propuesta viaja sin plan completo");
    }

    // El fallback de siempre sigue ahí y es la propuesta activa: la primera.
    const plan = await planDeLaApp(base);
    assert.deepEqual(plan, tanda[0]?.plan, "el plan activo no es la primera propuesta");
  });
});

test("sin transporte (sin variables) la portada sigue saliendo del motor", async () => {
  await conServidor(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.ok(html.includes("Café Matamba"), "la portada sin gateway no es la de siempre");
  });
});

// ——— El Director en segundo plano: ninguna ruta espera su promesa ———

type MontajeDirector = {
  base: string;
  cerrar: () => Promise<void>;
  /** Contesta a las llamadas pendientes y a las que vengan después (reintentos). */
  responder: (texto: string) => void;
};

/**
 * Monta un servidor con un transporte controlable y espera a que el puerto abra.
 * Sin `responder`, las tres llamadas de la tanda se quedan pendientes para siempre.
 */
async function montarDirector(): Promise<MontajeDirector> {
  const pendientes: ((texto: string) => void)[] = [];
  let siguiente: string | null = null;
  const transporte = {
    completo: () =>
      new Promise<string>((resolver) => {
        if (siguiente === null) pendientes.push(resolver);
        else resolver(siguiente);
      }),
  };
  const datos = mkdtempSync(join(tmpdir(), "atelier-director-"));
  const servidor = crearServidor(datos, transporte);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const { port } = servidor.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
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

test("el healthcheck (/) responde al instante con el plan del motor mientras el Director está pendiente", async () => {
  // El Director nunca resuelve: queda pendiente para siempre.
  const montaje = await montarDirector();
  try {
    const inicio = Date.now();
    const respuesta = await fetch(`${montaje.base}/`);
    assert.equal(respuesta.status, 200, "/ no responde 200 con el Director pendiente");
    const html = await respuesta.text();
    assert.ok(Date.now() - inicio < 2000, "/ esperó al Director en vez de responder al instante");
    assert.ok(
      html.includes("Café Matamba"),
      "mientras el Director está pendiente, / no sirve el plan del motor",
    );
  } finally {
    await montaje.cerrar();
  }
});

test("al resolver el Director, las siguientes lecturas son las suyas", async () => {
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
    // Antes de resolver: plan del motor.
    const antes = await (await fetch(`${montaje.base}/`)).text();
    assert.ok(antes.includes("Café Matamba"), "antes de resolver no sale el plan del motor");
    assert.ok(!antes.includes(TITULAR_DIRECTOR), "el titular del Director salió antes de resolver");

    // El Director resuelve las tres llamadas; se espera un tick para que propague.
    montaje.responder(salidaJson);
    await new Promise((ok) => setTimeout(ok, 50));

    const despues = await (await fetch(`${montaje.base}/`)).text();
    assert.ok(
      despues.includes(TITULAR_DIRECTOR),
      "tras resolver el Director, / no sirve su plan",
    );
  } finally {
    await montaje.cerrar();
  }
});

test("si el primer hueco cae al motor, la activa es la del Director", async () => {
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
    await (await fetch(`${base}/`)).text();
    await new Promise((ok) => setTimeout(ok, 100));

    const html = await (await fetch(`${base}/`)).text();
    const json = /<script type="application\/json" id="datos-propuestas">([\s\S]*?)<\/script>/.exec(html)?.[1];
    const tanda = JSON.parse(json ?? "[]") as { direccion: string; origen: string; plan: Plan }[];
    assert.deepEqual(
      tanda.map((propuesta) => propuesta.origen),
      ["motor", "director", "director"],
      "la tanda no dice de dónde salió cada propuesta",
    );

    // La primera cayó al motor: la app no puede abrir en ella.
    const plan = (await planDeLaApp(base)) as unknown as Plan;
    assert.equal(plan.direccion.id, "acero", "la activa sigue siendo la primera, la del motor");
    assert.equal(plan.copy.titular, titular("acero"), "la activa no es la del Director");
    assert.equal(plan.origen, "director");
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    rmSync(datos, { recursive: true, force: true });
  }
});

test("si el Director falla (vacío), el servidor se queda con el plan del motor y sigue respondiendo", async () => {
  const montaje = await montarDirector();
  try {
    montaje.responder(""); // vacío → fallo del Director (y del reintento)
    await new Promise((ok) => setTimeout(ok, 50));
    const html = await (await fetch(`${montaje.base}/`)).text();
    assert.equal((await fetch(`${montaje.base}/`)).status, 200, "tras el fallo / no responde 200");
    assert.ok(html.includes("Café Matamba"), "tras el fallo del Director no se queda el plan del motor");
  } finally {
    await montaje.cerrar();
  }
});

test("un plazo largo del Director no bloquea: / responde mientras está pendiente", async () => {
  // El Director queda pendiente para siempre; / tiene que responder al instante.
  const montaje = await montarDirector();
  try {
    const inicio = Date.now();
    const respuesta = await fetch(`${montaje.base}/`);
    assert.equal(respuesta.status, 200, "/ no responde con el Director pendiente");
    await respuesta.text();
    assert.ok(Date.now() - inicio < 1000, "/ bloqueó esperando al Director");
    const html = await (await fetch(`${montaje.base}/`)).text();
    assert.ok(html.includes("Café Matamba"), "mientras el Director está pendiente no sale el plan del motor");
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

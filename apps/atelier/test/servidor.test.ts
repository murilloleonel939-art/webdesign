// Pruebas del servidor: la hoja que el HTML declara se sirve de verdad.
// Se compila y se levanta el servidor real en un puerto libre, y se pide por HTTP:
// lo que falló en la revisión (404 en `/estilos.css`) no se ve leyendo el código.
// El `.css` lo resuelve esbuild (`loader: text`), no Node: por eso se prueba el
// artefacto de `dist/`, que es el que se sirve.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import { EDICIONES_VACIAS, aplicarEdiciones } from "../src/motor/index.ts";
import type { Medio, Plan } from "../src/motor/index.ts";

let crearServidor: () => Server;
let ARCHIVO_FOTO: Set<string>;

before(async () => {
  const construir = new URL("../scripts/construir.mjs", import.meta.url);
  execFileSync(process.execPath, [construir.pathname], { stdio: "ignore" });
  // El artefacto no trae tipos: se declara con el `@ts-expect-error` del import.
  // @ts-expect-error — `dist/servidor.js` se compila aquí mismo y no lleva `.d.ts`.
  const modulo = (await import("../dist/servidor.js")) as {
    crearServidor: () => Server;
    ARCHIVO_FOTO: Set<string>;
  };
  crearServidor = modulo.crearServidor;
  ARCHIVO_FOTO = modulo.ARCHIVO_FOTO;
});

async function conServidor<T>(trabajo: (base: string) => Promise<T>): Promise<T> {
  const servidor = crearServidor();
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const direccion = servidor.address() as AddressInfo;
  try {
    return await trabajo(`http://127.0.0.1:${direccion.port}`);
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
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
    const crudo = (await planDeLaApp(base)) as unknown as Plan;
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

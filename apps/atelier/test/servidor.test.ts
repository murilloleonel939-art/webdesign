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

let crearServidor: () => Server;

before(async () => {
  const construir = new URL("../scripts/construir.mjs", import.meta.url);
  execFileSync(process.execPath, [construir.pathname], { stdio: "ignore" });
  // El artefacto no trae tipos: se declara con el `@ts-expect-error` del import.
  // @ts-expect-error — `dist/servidor.js` se compila aquí mismo y no lleva `.d.ts`.
  const modulo = (await import("../dist/servidor.js")) as { crearServidor: () => Server };
  crearServidor = modulo.crearServidor;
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

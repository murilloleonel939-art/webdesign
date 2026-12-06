// Fase 3 del bilingüe: el servidor sirve el inglés en su propia ruta.
// Se compila y se levanta el servidor real (`dist/servidor.js`), como en
// `servidor.test.ts`: lo que se prueba es lo que responde por HTTP, no una
// función a mano. El `.css` del documento lo resuelve esbuild, no Node.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import type { FC } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSync } from "esbuild";

import {
  crearPlan,
  documentoPublicado,
  entradaVacia,
  urlPublicada,
} from "../src/motor/index.ts";
import type { Plan, TextosEn } from "../src/motor/index.ts";

type CrearServidor = (datos?: string, transporte?: unknown) => Server;

let crearServidor: CrearServidor;
let esPlanPublicable: (crudo: unknown) => boolean;

before(async () => {
  const construir = new URL("../scripts/construir.mjs", import.meta.url);
  execFileSync(process.execPath, [construir.pathname], { stdio: "ignore" });
  // @ts-expect-error — `dist/servidor.js` se compila aquí mismo y no lleva `.d.ts`.
  const modulo = (await import("../dist/servidor.js")) as {
    crearServidor: CrearServidor;
    esPlanPublicable: (crudo: unknown) => boolean;
  };
  crearServidor = modulo.crearServidor;
  esPlanPublicable = modulo.esPlanPublicable;
});

function datosNuevos(): string {
  return mkdtempSync(join(tmpdir(), "atelier-bilingue-"));
}

async function conServidor<T>(trabajo: (base: string) => Promise<T>): Promise<T> {
  const datos = datosNuevos();
  const servidor = crearServidor(datos);
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const direccion = servidor.address() as AddressInfo;
  try {
    return await trabajo(`http://127.0.0.1:${direccion.port}`);
  } finally {
    await new Promise<void>((cerrado) => servidor.close(() => cerrado()));
    rmSync(datos, { recursive: true, force: true });
  }
}

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

/**
 * El lienzo es TSX y Node no lo lee: se compila con esbuild y se pinta con
 * `react-dom/server`, como en `idioma-lienzo.test.ts`. Así la página esperada se
 * arma con la misma llamada que hacía el servidor antes de esta fase.
 */
let pagina: Promise<FC<{ plan: Plan }>> | undefined;

function cargarPagina(): Promise<FC<{ plan: Plan }>> {
  pagina ??= (async () => {
    mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
    const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", "pagina-bilingue"));
    const salida = join(destino, "pagina-bilingue.mjs");
    buildSync({
      absWorkingDir: RAIZ,
      entryPoints: ["src/lienzo/Pagina.tsx"],
      outfile: salida,
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      jsx: "automatic",
      external: ["react", "react/jsx-runtime", "react-dom", "react-dom/server"],
      logLevel: "silent",
    });
    const modulo = (await import(pathToFileURL(salida).href)) as { Pagina: FC<{ plan: Plan }> };
    rmSync(destino, { recursive: true, force: true });
    return modulo.Pagina;
  })();
  return pagina;
}

/** Una panadería con local, escrita por el motor: el original en español. */
function planLocal(): Plan {
  return crearPlan({
    ...entradaVacia("una panadería de masa madre en Pasto"),
    nombre: "La Espiga",
    telefono: "300 214 7788",
    direccion: "Calle 19 #4-55",
    horario: [{ dia: "Lunes a sábado", horas: "6:00 — 13:00" }],
  });
}

/**
 * El inglés de un plan, con las listas del tamaño del español y cada texto
 * dentro de su tope de `publicable.ts`. Se arma a partir del plan para que las
 * longitudes no dependan de una frase escrita a mano: la prueba no debe caer
 * porque el motor cambie el número de párrafos de una panadería.
 */
function textosEn(plan: Plan): TextosEn {
  const copy = plan.copy;
  const oferta = plan.oferta;
  const en: TextosEn = {
    titular: "Bread from a wood oven, before the street wakes up",
    entradilla: "A neighbourhood bakery where the dough rests all night long.",
    llamadaPrimaria: "See the menu",
    llamadaSecundaria: "Write us on WhatsApp",
    parrafos: copy.localParrafos.map((_, i) => `Paragraph number ${i + 1} in English.`),
    navegacion: copy.navegacion.map((_, i) => ({ etiqueta: `Section ${i + 1}` })),
    cartaTitulo: "The counter",
    cartaNota: "Prices in Colombian pesos, taxes included.",
    carta: {
      familias: plan.carta.familias.map((familia, f) => ({
        nombre: `Family ${f + 1}`,
        platos: familia.platos.map((plato, p) => ({
          nombre: `Dish ${f + 1}.${p + 1}`,
          descripcion: plato.descripcion === "" ? "" : `Description of dish ${f + 1}.${p + 1}`,
        })),
      })),
    },
    localTitulo: "The place",
    horarioTitulo: "Hours and where to find us",
    horarioNota: "Coming as a group? Message us on WhatsApp first.",
    testimonioTitulo: "What people say",
    testimonio:
      plan.datos.testimonio === null ? null : { texto: "The most honest bread downtown." },
    cierre: {
      titulo: "Come by before noon",
      texto: "There is bread until it runs out.",
      accion: "Write us on WhatsApp",
    },
    fotos: plan.fotos.map((foto, i) => ({ alt: foto.alt === "" ? "" : `Photo number ${i + 1} in English` })),
    metaTitulo: "La Espiga · bakery in Pasto",
    metaDescripcion: "Wood-oven bread in Pasto, baked every morning.",
  };
  if (oferta === undefined) return en;
  en.oferta = {
    tituloIncluye: "What the job includes",
    incluye: oferta.incluye.map((_, i) => `Included item number ${i + 1}`),
    rotuloPrecio: "Fixed price",
    condicion: "Includes the English version and the first month of changes.",
    tituloObjeciones: "Before you write",
    objeciones: oferta.objeciones.map((_, i) => ({
      pregunta: `Question number ${i + 1} about it?`,
      respuesta: `Answer number ${i + 1} for that question.`,
    })),
  };
  return en;
}

function planConIngles(): Plan {
  const plan = planLocal();
  return { ...plan, en: textosEn(plan) };
}

/**
 * La panadería con el testimonio de un cliente: la forma que el inglés tiene que
 * respetar. `entradaVacia` no trae testimonio, así que sin esto la prueba no
 * podría distinguir «el español lo tiene» de «el español no lo tiene».
 */
function planConTestimonio(): Plan {
  return crearPlan({
    ...entradaVacia("una panadería de masa madre en Pasto"),
    nombre: "La Espiga",
    testimonio: { texto: "El pan de masa madre aguanta tres días tierno.", autor: "Marta R." },
  });
}

/** El plan con su inglés tal como viaja por HTTP: sin `id`, que lo pone el servidor. */
function crudoConIngles(plan: Plan): Record<string, unknown> {
  const crudo = JSON.parse(JSON.stringify({ ...plan, en: textosEn(plan) })) as Record<string, unknown>;
  delete crudo.id;
  return crudo;
}

/**
 * Una oferta con su bloque completo y su inglés: la cifra se escribe en español
 * y no viaja en `en`, que es lo que el servidor tiene que seguir aceptando.
 */
function planOfertaConIngles(): Plan {
  const plan = crearPlan(entradaVacia("una landing para vender un curso de fotografía online"));
  assert.equal(plan.arquetipo, "oferta", "la frase no da una oferta");
  const oferta = plan.oferta;
  assert.notEqual(oferta, undefined, "la oferta no trae su bloque");
  const conCifra: Plan = { ...plan, oferta: { ...oferta!, cifra: "2.400.000 COP" } };
  return { ...conCifra, en: textosEn(conCifra) };
}

type Publicado = { id?: string; enlace?: string; enlaceEn?: string | null };

/** El enlace de cambio de idioma de la cabecera, con sus atributos y su texto. */
type EnlaceIdioma = { href: string; hreflang: string; lang: string; aria: string; etiqueta: string };

function enlaceIdioma(html: string): EnlaceIdioma | null {
  const enlace = /<a class="a-idioma"([^>]*)>([^<]*)<\/a>/.exec(html);
  if (enlace === null) return null;
  const atributos = enlace[1] ?? "";
  // En HTML el nombre de un atributo no distingue mayúsculas: React lo escribe
  // `hrefLang` en el marcado estático y el navegador lee `hreflang` igual.
  const valor = (nombre: string): string =>
    new RegExp(` ${nombre}="([^"]*)"`, "i").exec(atributos)?.[1] ?? "";
  return {
    href: valor("href"),
    hreflang: valor("hreflang"),
    lang: valor("lang"),
    aria: valor("aria-label"),
    etiqueta: enlace[2] ?? "",
  };
}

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

/** El `href` de un `<link rel=...>` del documento, si está. */
function enlaceDe(html: string, rel: string, hreflang?: string): string | null {
  const patron =
    hreflang === undefined
      ? new RegExp(`<link rel="${rel}" href="([^"]*)">`)
      : new RegExp(`<link rel="${rel}" hreflang="${hreflang}" href="([^"]*)">`);
  return patron.exec(html)?.[1] ?? null;
}

test("/p/<id> y /p/<id>/en sirven la misma página, cada una en su idioma", async () => {
  await conServidor(async (base) => {
    const plan = planConIngles();
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "un plan con su inglés entero no se publica");
    const id = publicado.cuerpo.id ?? "";

    // La respuesta enseña las dos URLs: es lo que el estudio pone en el panel.
    assert.equal(publicado.cuerpo.enlace, `/p/${id}`, "la URL del español no vuelve");
    assert.equal(publicado.cuerpo.enlaceEn, `/p/${id}/en`, "la URL del inglés no vuelve");

    const es = await fetch(`${base}/p/${id}`);
    const htmlEs = await es.text();
    const en = await fetch(`${base}/p/${id}/en`);
    const htmlEn = await en.text();

    assert.equal(es.status, 200, "la versión española no responde 200");
    assert.equal(en.status, 200, "la versión inglesa no responde 200");
    assert.match(en.headers.get("content-type") ?? "", /^text\/html/, "el inglés no se sirve como HTML");

    // Español: el original, declarado en español.
    assert.ok(htmlEs.includes('<html lang="es">'), "la española no se declara en español");
    assert.ok(htmlEs.includes(plan.copy.titular), "la española no trae su titular");
    assert.equal(htmlEs.includes(plan.en!.titular), false, "la española trae el titular inglés");

    // Inglés: `lang="en"` y todo el texto de `plan.en`, sin el español.
    assert.ok(htmlEn.includes('<html lang="en">'), "la inglesa no se declara en inglés");
    assert.ok(htmlEn.includes(plan.en!.titular), "la inglesa no trae el titular traducido");
    assert.ok(htmlEn.includes(plan.en!.entradilla), "la inglesa no trae la entradilla traducida");
    assert.ok(htmlEn.includes(plan.en!.cierre.accion), "la inglesa no trae la llamada del cierre");
    assert.equal(htmlEn.includes(plan.copy.titular), false, "la inglesa sigue con el titular español");
    assert.equal(htmlEn.includes(plan.copy.entradilla), false, "la inglesa sigue con la entradilla española");

    // Los dos documentos declaran los mismos alternos y cada uno su canónica.
    for (const [nombre, html, idioma] of [
      ["española", htmlEs, "es"],
      ["inglesa", htmlEn, "en"],
    ] as const) {
      assert.equal(enlaceDe(html, "alternate", "es"), urlPublicada(id, "es"), `la ${nombre} no declara el \`hreflang\` del español`);
      assert.equal(enlaceDe(html, "alternate", "en"), urlPublicada(id, "en"), `la ${nombre} no declara el \`hreflang\` del inglés`);
      assert.equal(enlaceDe(html, "canonical"), urlPublicada(id, idioma), `la ${nombre} no lleva la canónica de su idioma`);
    }

    // Y las dos canónicas se distinguen: si la inglesa se declara copia de la
    // española, el buscador consolida todo en el español y el inglés no sale.
    const canonicaEs = enlaceDe(htmlEs, "canonical");
    const canonicaEn = enlaceDe(htmlEn, "canonical");
    assert.notEqual(canonicaEs, canonicaEn, "las dos versiones declaran la misma canónica");
    assert.equal(canonicaEs, urlPublicada(id, "es"), "la canónica de /p/<id> no es su propia URL");
    assert.equal(canonicaEn, urlPublicada(id, "en"), "la canónica de /p/<id>/en no es su propia URL");
  });
});

test("una oferta con inglés se publica y su página inglesa enseña la cifra española", async () => {
  await conServidor(async (base) => {
    const plan = planOfertaConIngles();
    const cifraEs = plan.oferta?.cifra ?? "";
    assert.equal(cifraEs, "2.400.000 COP", "la prueba necesita la cifra en español");

    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "una oferta con su inglés entero no se publica");
    const id = publicado.cuerpo.id ?? "";
    assert.equal(publicado.cuerpo.enlaceEn, `/p/${id}/en`, "la oferta no anuncia su inglés");

    const inglesa = await fetch(`${base}/p/${id}/en`);
    assert.equal(inglesa.status, 200, "la página inglesa de la oferta no responde 200");
    const htmlEn = await inglesa.text();

    // La cifra no viaja en el inglés: el servidor la reutiliza del español tal cual.
    assert.ok(htmlEn.includes(cifraEs), "la página inglesa no enseña la cifra española");
    assert.ok(
      htmlEn.includes(plan.en?.oferta?.rotuloPrecio ?? ""),
      "la página inglesa no trae el rótulo del precio traducido",
    );
    assert.equal(
      htmlEn.includes(plan.oferta?.condicion ?? "\u0000"),
      false,
      "la página inglesa sigue con la condición del precio en español",
    );
  });
});

test("una cifra reformateada que llegue en el inglés no pisa la del español", async () => {
  await conServidor(async (base) => {
    const plan = planOfertaConIngles() as Plan & Record<string, unknown>;
    delete (plan as { id?: string }).id;
    // El caso que motivó todo esto: el traductor devuelve «2.4 million COP» y
    // antes colaba, porque a la cifra solo se le medía la longitud.
    (plan.en!.oferta as unknown as Record<string, unknown>).cifra = "2.4 million COP";

    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "una cifra de más en el inglés tumbó la publicación");
    const id = publicado.cuerpo.id ?? "";
    const htmlEn = await (await fetch(`${base}/p/${id}/en`)).text();
    assert.ok(htmlEn.includes("2.400.000 COP"), "la página inglesa perdió la cifra española");
    assert.equal(
      htmlEn.includes("2.4 million COP"),
      false,
      "la cifra del traductor llegó a la página inglesa",
    );
  });
});

test("sin inglés, /p/<id> sale igual que hoy y /p/<id>/en da 404 con el camino de vuelta", async () => {
  await conServidor(async (base) => {
    const plan = planLocal();
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "un plan solo en español no se publica");
    const id = publicado.cuerpo.id ?? "";
    assert.equal(publicado.cuerpo.enlaceEn, null, "se anuncia un inglés que no existe");

    const es = await fetch(`${base}/p/${id}`);
    const html = await es.text();
    assert.equal(es.status, 200);

    // Idéntica a lo que servía la fase 2: el mismo documento del motor, armado
    // con la hoja que el servidor sirve y con la misma llamada al lienzo que
    // hacía HEAD (`{ plan }`, sin idioma). Si la rama española cambiara, no
    // cuadraría ni un byte.
    const Pagina = await cargarPagina();
    const css = await (await fetch(`${base}/estilos.css`)).text();
    const esperado = documentoPublicado({
      titulo: `${plan.datos.nombre} · ${plan.oficio}`,
      descripcion: plan.copy.entradilla,
      css,
      id,
      cuerpo: renderToStaticMarkup(createElement(Pagina, { plan: { ...plan, id } })),
    });
    assert.equal(html, esperado, "la ruta española de un plan sin inglés cambió");
    assert.equal(html.includes("hreflang"), false, "un sitio sin inglés declara dos idiomas");
    assert.equal(html.includes("canonical"), false, "un sitio sin inglés estrena canónica");
    assert.equal(html.includes('lang="en"'), false, "un sitio sin inglés se declara en inglés");
    assert.equal(enlaceIdioma(html), null, "un sitio sin inglés ofrece un cambio que no lleva a nada");

    const en = await fetch(`${base}/p/${id}/en`);
    const htmlEn = await en.text();
    assert.equal(en.status, 404, "sin inglés la ruta inglesa no da 404");
    assert.match(en.headers.get("content-type") ?? "", /^text\/html/, "el 404 no es una página");
    assert.ok(htmlEn.includes(`href="${urlPublicada(id, "es")}"`), "el 404 no enlaza a la versión española");
    assert.equal(htmlEn.includes(plan.copy.titular), false, "el 404 sirve la página española como si fuera inglés");
  });
});

test("la publicada deja cambiar de idioma: la española lleva al inglés y la inglesa al español", async () => {
  await conServidor(async (base) => {
    const plan = planConIngles();
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "un plan con su inglés entero no se publica");
    const id = publicado.cuerpo.id ?? "";

    const htmlEs = await (await fetch(`${base}/p/${id}`)).text();
    const htmlEn = await (await fetch(`${base}/p/${id}/en`)).text();

    // La española: el enlace lleva a la versión inglesa y lo dice con `hreflang`.
    const es = enlaceIdioma(htmlEs);
    assert.notEqual(es, null, "la página española no tiene forma de pasar al inglés");
    assert.equal(es?.href, urlPublicada(id, "en"), "el enlace español no lleva a /p/<id>/en");
    assert.equal(es?.hreflang, "en", "el enlace no declara el idioma de destino con `hreflang`");
    assert.equal(es?.lang, "en", "el enlace no declara su propio idioma con `lang`");
    assert.equal(es?.etiqueta, "English", "el enlace al inglés no se lee «English»");
    assert.ok(es?.aria !== "", "el enlace al inglés no tiene nombre accesible");

    // La inglesa: el de vuelta al español, con su `hreflang` y su etiqueta.
    const en = enlaceIdioma(htmlEn);
    assert.notEqual(en, null, "la página inglesa no tiene forma de volver al español");
    assert.equal(en?.href, urlPublicada(id, "es"), "el enlace inglés no vuelve a /p/<id>");
    assert.equal(en?.hreflang, "es", "el enlace de vuelta no declara el español con `hreflang`");
    assert.equal(en?.lang, "es", "el enlace de vuelta no declara su propio idioma con `lang`");
    assert.equal(en?.etiqueta, "Español", "el enlace de vuelta no se lee «Español»");
    assert.ok(en?.aria !== "", "el enlace de vuelta no tiene nombre accesible");

    // Y va antes del botón de WhatsApp, que sigue siendo el que cierra la cabecera.
    assert.ok(
      htmlEs.indexOf('class="a-idioma"') < htmlEs.indexOf('class="a-wa"'),
      "el cambio de idioma no está antes del botón de WhatsApp",
    );
  });
});

test("/p/<id>/en de un sitio que no existe da 404 y no 500", async () => {
  await conServidor(async (base) => {
    const respuesta = await fetch(`${base}/p/no-existe-1234/en`);
    assert.equal(respuesta.status, 404, "un id desconocido con `/en` no da 404");
    assert.equal((await fetch(`${base}/p/no-existe-1234`)).status, 404, "el id desconocido sin `/en` cambió");
    // Un id con forma válida que termina en `-en` es un id, no un idioma.
    assert.equal((await fetch(`${base}/p/cafeteria-1234-es`)).status, 404);
  });
});

test("esPlanPublicable acepta `idioma` y `en`, y rechaza un `en` incompleto", () => {
  const plan = planConIngles();
  const crudo = JSON.parse(JSON.stringify(plan)) as Record<string, unknown>;
  delete crudo.id;
  assert.equal(esPlanPublicable(crudo), true, "un plan con su inglés entero no se acepta");

  const sinClave = structuredClone(crudo);
  delete (sinClave.en as Record<string, unknown>).horarioNota;
  assert.equal(esPlanPublicable(sinClave), false, "un `en` al que le falta una clave se acepta");

  const vacio = structuredClone(crudo);
  (vacio.en as Record<string, unknown>).entradilla = "   ";
  assert.equal(esPlanPublicable(vacio), false, "un `en` con una cadena vacía se acepta");

  const listaCorta = structuredClone(crudo);
  ((listaCorta.en as Record<string, unknown>).parrafos as string[]).pop();
  assert.equal(esPlanPublicable(listaCorta), false, "un `en` con menos párrafos que el español se acepta");

  const listaLarga = structuredClone(crudo);
  ((listaLarga.en as Record<string, unknown>).navegacion as unknown[]).push({ etiqueta: "De más" });
  assert.equal(esPlanPublicable(listaLarga), false, "un `en` con más enlaces que el español se acepta");

  const largo = structuredClone(crudo);
  (largo.en as Record<string, unknown>).cartaTitulo = "x".repeat(81);
  assert.equal(esPlanPublicable(largo), false, "un texto del `en` por encima de su tope se acepta");

  const conControl = structuredClone(crudo);
  (conControl.en as Record<string, unknown>).cartaNota = "Prices\u0007 here";
  assert.equal(esPlanPublicable(conControl), false, "un `en` con un carácter de control se acepta");

  const idiomaRaro = structuredClone(crudo);
  idiomaRaro.idioma = "en";
  assert.equal(esPlanPublicable(idiomaRaro), false, "un plan que dice estar en inglés se acepta como original");
});

test("un `en` roto no tumba la publicación: la página sale solo en español", async () => {
  await conServidor(async (base) => {
    const roto = planConIngles() as unknown as Record<string, unknown>;
    delete roto.id;
    delete (roto.en as Record<string, unknown>).testimonioTitulo;

    const publicado = await publicar(base, roto);
    assert.equal(publicado.estado, 200, "un inglés incompleto tumbó la publicación entera");
    const id = publicado.cuerpo.id ?? "";
    assert.equal(publicado.cuerpo.enlaceEn, null, "se anuncia un inglés que se descartó");

    const es = await fetch(`${base}/p/${id}`);
    assert.equal(es.status, 200, "la página española no se sirvió");
    const html = await es.text();
    assert.ok(html.includes(planLocal().copy.titular), "la página perdió su titular español");
    assert.equal(html.includes("hreflang"), false, "se declara un inglés que se descartó");
    assert.equal((await fetch(`${base}/p/${id}/en`)).status, 404, "el inglés descartado quedó publicado");
  });
});

/** La carta inglesa de un plan crudo, con la forma con la que tiene que cuadrar. */
type CartaEn = { familias: { nombre: string; platos: { nombre: string; descripcion: string }[] }[] };

function cartaEnDe(crudo: Record<string, unknown>): CartaEn {
  return (crudo.en as { carta: CartaEn }).carta;
}

test("esPlanPublicable mide la carta inglesa y el testimonio del `en` contra el español", () => {
  const sano = crudoConIngles(planLocal());
  assert.equal(esPlanPublicable(sano), true, "una carta inglesa sana no se acepta");

  // El agujero que se cierra: la carta no se miraba, y una inventada pasaba.
  const platoMenos = structuredClone(sano);
  cartaEnDe(platoMenos).familias[0]!.platos.pop();
  assert.equal(esPlanPublicable(platoMenos), false, "una carta inglesa con un plato de menos se acepta");

  const familiaMenos = structuredClone(sano);
  cartaEnDe(familiaMenos).familias.pop();
  assert.equal(esPlanPublicable(familiaMenos), false, "una carta inglesa con una familia de menos se acepta");

  const platoDeMas = structuredClone(sano);
  cartaEnDe(platoDeMas).familias[0]!.platos.push({ nombre: "Invented dish", descripcion: "" });
  assert.equal(esPlanPublicable(platoDeMas), false, "una carta inglesa con un plato de más se acepta");

  const nombreVacio = structuredClone(sano);
  cartaEnDe(nombreVacio).familias[0]!.platos[0]!.nombre = "   ";
  assert.equal(esPlanPublicable(nombreVacio), false, "un plato inglés sin nombre se acepta");

  const nombreLargo = structuredClone(sano);
  cartaEnDe(nombreLargo).familias[0]!.platos[0]!.nombre = "x".repeat(120);
  assert.equal(esPlanPublicable(nombreLargo), false, "un nombre de plato inglés de 120 caracteres se acepta");

  const familiaVacia = structuredClone(sano);
  cartaEnDe(familiaVacia).familias[0]!.nombre = "";
  assert.equal(esPlanPublicable(familiaVacia), false, "una familia inglesa sin nombre se acepta");

  const familiaLarga = structuredClone(sano);
  cartaEnDe(familiaLarga).familias[0]!.nombre = "x".repeat(81);
  assert.equal(esPlanPublicable(familiaLarga), false, "una familia inglesa de 81 caracteres se acepta");

  // La descripción sigue la regla del `alt` de las fotos: vacía solo si la española lo está.
  const descripcionVacia = structuredClone(sano);
  cartaEnDe(descripcionVacia).familias[0]!.platos[0]!.descripcion = "";
  assert.equal(esPlanPublicable(descripcionVacia), false, "se acepta un plato inglés sin su descripción");

  const descripcionVaciaEnLasDos = structuredClone(descripcionVacia);
  cartaEnDe(descripcionVaciaEnLasDos).familias[0]!.platos[0]!.descripcion = "";
  (
    descripcionVaciaEnLasDos.carta as { familias: { platos: { descripcion: string }[] }[] }
  ).familias[0]!.platos[0]!.descripcion = "";
  assert.equal(
    esPlanPublicable(descripcionVaciaEnLasDos),
    true,
    "se rechaza un plato sin descripción en los dos idiomas",
  );

  // El testimonio: la forma la manda el español, y el texto se mide con su tope.
  assert.equal(
    (sano.en as Record<string, unknown>).testimonio,
    null,
    "la prueba necesita un español sin testimonio",
  );
  const testimonioSobrante = structuredClone(sano);
  (testimonioSobrante.en as Record<string, unknown>).testimonio = { texto: "A quote nobody gave." };
  assert.equal(
    esPlanPublicable(testimonioSobrante),
    false,
    "se acepta un testimonio inglés donde el español no lo tiene",
  );

  const conTestimonio = crudoConIngles(planConTestimonio());
  assert.equal(esPlanPublicable(conTestimonio), true, "un testimonio con su inglés no se acepta");

  const sinTestimonio = structuredClone(conTestimonio);
  (sinTestimonio.en as Record<string, unknown>).testimonio = null;
  assert.equal(esPlanPublicable(sinTestimonio), false, "se acepta un inglés que borra el testimonio español");

  const testimonioVacio = structuredClone(conTestimonio);
  (testimonioVacio.en as { testimonio: { texto: string } }).testimonio.texto = "   ";
  assert.equal(esPlanPublicable(testimonioVacio), false, "se acepta un testimonio inglés vacío");

  const testimonioLargo = structuredClone(conTestimonio);
  (testimonioLargo.en as { testimonio: { texto: string } }).testimonio.texto = "x".repeat(401);
  assert.equal(esPlanPublicable(testimonioLargo), false, "se acepta un testimonio inglés de 401 caracteres");
});

test("una carta inglesa con un plato de menos descarta el inglés y publica el español", async () => {
  await conServidor(async (base) => {
    const plan = planConIngles();
    plan.en!.carta.familias[0]!.platos.pop();

    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "un inglés roto tumbó la publicación entera");
    const id = publicado.cuerpo.id ?? "";
    assert.equal(publicado.cuerpo.enlaceEn, null, "se anuncia un inglés que se descartó");

    const es = await fetch(`${base}/p/${id}`);
    assert.equal(es.status, 200, "la página española no se sirvió");
    const html = await es.text();
    assert.ok(html.includes(planLocal().copy.titular), "la página perdió su titular español");
    assert.equal((await fetch(`${base}/p/${id}/en`)).status, 404, "el inglés descartado quedó publicado");
  });
});

test("un nombre de plato inglés de 120 caracteres descarta el inglés igual", async () => {
  await conServidor(async (base) => {
    const plan = planConIngles();
    plan.en!.carta.familias[0]!.platos[0]!.nombre = "x".repeat(120);

    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "un nombre de plato largo tumbó la publicación entera");
    const id = publicado.cuerpo.id ?? "";
    assert.equal(publicado.cuerpo.enlaceEn, null, "se anuncia un inglés con un texto fuera de tope");

    const es = await fetch(`${base}/p/${id}`);
    assert.equal(es.status, 200, "la página española no se sirvió");
    const html = await es.text();
    assert.equal(html.includes("x".repeat(120)), false, "el nombre fuera de tope llegó a la página española");
    assert.equal((await fetch(`${base}/p/${id}/en`)).status, 404, "el inglés fuera de tope quedó publicado");
  });
});

test("una carta inglesa completa se publica y su página enseña los platos en inglés", async () => {
  await conServidor(async (base) => {
    const plan = planConIngles();
    const publicado = await publicar(base, plan);
    assert.equal(publicado.estado, 200, "una carta inglesa completa no se publica");
    const id = publicado.cuerpo.id ?? "";
    assert.equal(publicado.cuerpo.enlace, `/p/${id}`, "la URL del español no vuelve");
    assert.equal(publicado.cuerpo.enlaceEn, `/p/${id}/en`, "la URL del inglés no vuelve");

    const htmlEn = await (await fetch(`${base}/p/${id}/en`)).text();
    const familiaEn = plan.en!.carta.familias[0]!;
    for (const [indice, plato] of familiaEn.platos.entries()) {
      assert.ok(htmlEn.includes(plato.nombre), `la página inglesa no trae el plato ${indice + 1} en inglés`);
      assert.ok(htmlEn.includes(plato.descripcion), `la página inglesa no trae la descripción del plato ${indice + 1}`);
      assert.equal(
        htmlEn.includes(plan.carta.familias[0]!.platos[indice]!.nombre),
        false,
        `la página inglesa sigue con el plato ${indice + 1} en español`,
      );
    }
    assert.ok(htmlEn.includes(familiaEn.nombre), "la página inglesa no trae el nombre de la familia en inglés");
  });
});

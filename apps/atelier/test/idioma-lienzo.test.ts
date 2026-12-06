// Fase 2 del bilingüe, en el lienzo: el selector ES/EN de la cabecera, la página
// que cambia de idioma sin dejar de ser la misma y los dos `hreflang` del
// documento publicado. Los componentes son TSX y Node no los lee: se compilan con
// esbuild y se pintan con `react-dom/server`, como en `cabecera-ciudad.test.ts`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  metadatosDe,
  urlPublicada,
} from "../src/motor/index.ts";
import type { Ediciones, Plan, TextosEn } from "../src/motor/index.ts";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

type EdicionVista = { texto: (clave: string, valor: string) => void; medio: (uso: string, medio: null) => void };
type CambioVisto = { href: string; etiqueta: string; idioma: "es" | "en"; aria: string };
type PropsPagina = {
  plan: Plan;
  edicion?: EdicionVista;
  prefijo?: string;
  idioma?: "es" | "en";
  cambioDeIdioma?: CambioVisto;
};
type PropsApp = { plan: Plan; propuestas?: unknown[] };
type PropsChat = {
  plan: Plan;
  ediciones: Ediciones;
  onEdiciones: (actualizar: (previas: Ediciones) => Ediciones) => void;
  abierta: boolean;
  onHoja: (abierta: boolean) => void;
  idioma?: "es" | "en";
};

/** Compila una entrada del lienzo una sola vez y devuelve lo que exporta. */
function compilar<T>(entrada: string, marca: string): Promise<T> {
  mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
  const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", marca));
  const salida = join(destino, `${marca}.mjs`);
  buildSync({
    absWorkingDir: RAIZ,
    entryPoints: [entrada],
    outfile: salida,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    jsx: "automatic",
    external: ["react", "react/jsx-runtime", "react-dom", "react-dom/server"],
    logLevel: "silent",
  });
  return (async () => {
    const modulo = await import(pathToFileURL(salida).href);
    rmSync(destino, { recursive: true, force: true });
    return modulo as T;
  })();
}

let pagina: Promise<FC<PropsPagina>> | undefined;
let app: Promise<FC<PropsApp>> | undefined;
let chat: Promise<FC<PropsChat>> | undefined;

function cargarPagina(): Promise<FC<PropsPagina>> {
  pagina ??= compilar<{ Pagina: FC<PropsPagina> }>("src/lienzo/Pagina.tsx", "pagina-idioma").then(
    (modulo) => modulo.Pagina,
  );
  return pagina;
}

function cargarApp(): Promise<FC<PropsApp>> {
  app ??= compilar<{ App: FC<PropsApp> }>("src/lienzo/App.tsx", "app-idioma").then((modulo) => modulo.App);
  return app;
}

function cargarChat(): Promise<FC<PropsChat>> {
  chat ??= compilar<{ Chat: FC<PropsChat> }>("src/lienzo/Chat.tsx", "chat-idioma").then(
    (modulo) => modulo.Chat,
  );
  return chat;
}

/** El inglés de una panadería: una frase por cada hueco que se ve. */
const INGLES: TextosEn = {
  titular: "Bread from a wood oven, out of the door before the street wakes up",
  entradilla:
    "A neighbourhood bakery where the dough rests overnight and the first loaf leaves the oven at dawn.",
  llamadaPrimaria: "See the menu",
  llamadaSecundaria: "Write us on WhatsApp",
  parrafos: [
    "We bake with stone-ground flour, water, salt and nothing else.",
    "The oven was built by hand into the same wall in 1998.",
  ],
  navegacion: [{ etiqueta: "Bread" }, { etiqueta: "The place" }],
  cartaTitulo: "The counter",
  cartaNota: "Prices in Colombian pesos, VAT included.",
  carta: {
    familias: [
      {
        nombre: "From the oven",
        platos: [
          { nombre: "Country loaf", descripcion: "Sourdough starter, 900 g" },
          { nombre: "Cassava roll", descripcion: "Baked this morning" },
        ],
      },
      {
        nombre: "Sweet",
        platos: [
          { nombre: "Carrot cake", descripcion: "One slice" },
          { nombre: "Fried dough ball", descripcion: "With coastal cheese" },
        ],
      },
    ],
  },
  localTitulo: "The place",
  horarioTitulo: "Hours and where to find us",
  horarioNota: "Coming as a group? Message us first on WhatsApp.",
  testimonioTitulo: "What people say",
  testimonio: { texto: "The most honest sourdough bread downtown." },
  cierre: {
    titulo: "Come by before noon",
    texto: "There is bread until it runs out, and coffee while it lasts.",
    accion: "Write us on WhatsApp",
  },
  fotos: [
    { alt: "A sourdough loaf on a wooden counter" },
    { alt: "The bakery counter at first light" },
    { alt: "Hands shaping dough on a floured table" },
  ],
  metaTitulo: "La Espiga · bakery in Pasto",
  metaDescripcion: "Wood-oven bread in Pasto, baked every morning before opening.",
};

/** El inglés de una oferta: el bloque entero, con sus pares. */
const INGLES_OFERTA: TextosEn = {
  ...INGLES,
  oferta: {
    tituloIncluye: "What the job includes",
    incluye: ["A landing written for this offer", "Copy and photography direction", "Two rounds of changes"],
    rotuloPrecio: "Fixed price",
    condicion: "Includes the English version and the first month of changes.",
    tituloObjeciones: "Before you write",
    objeciones: [
      { pregunta: "How long does it take?", respuesta: "Two weeks from the day we have your text." },
      { pregunta: "Can I pay in two parts?", respuesta: "Yes: half to start and half on delivery." },
    ],
  },
};

/** Una panadería con local, en español, tal como la deja el motor. */
function planLocal(): Plan {
  return crearPlan({
    ...entradaVacia("una panadería de masa madre en Pasto"),
    nombre: "La Espiga",
    telefono: "300 214 7788",
    direccion: "Calle 19 #4-55",
    horario: [{ dia: "Lunes a sábado", horas: "6:00 — 13:00" }],
    testimonio: { texto: "El pan de masa madre más honesto del centro.", autor: "Marta R." },
  });
}

/** El mismo plan con su inglés ya validado, como lo deja la fase 1. */
function planConIngles(): Plan {
  const plan = planLocal();
  return { ...plan, en: { ...INGLES, fotos: plan.fotos.map((foto, i) => ({ alt: INGLES.fotos[i]?.alt ?? "" })) } };
}

/** Una oferta con su bloque completo y su inglés. */
function planOfertaConIngles(): Plan {
  const plan = crearPlan(entradaVacia("una landing para vender un curso de fotografía online"));
  assert.equal(plan.arquetipo, "oferta", "la frase no da una oferta");
  // La cifra es del español: el inglés no la lleva y se reutiliza tal cual.
  return {
    ...plan,
    oferta: { ...plan.oferta!, cifra: "2.400.000 COP" },
    en: INGLES_OFERTA,
  };
}

/** Lo que se toca: texto y medio. En inglés no debe usarse. */
const EDICION: EdicionVista = { texto: () => {}, medio: () => {} };

async function pintarPagina(plan: Plan, idioma?: "es" | "en", conEdicion = false): Promise<string> {
  const Pagina = await cargarPagina();
  const props: PropsPagina = { plan };
  if (idioma !== undefined) props.idioma = idioma;
  if (conEdicion) props.edicion = EDICION;
  return renderToStaticMarkup(createElement(Pagina, props));
}

/** La página con el enlace de idioma que arma el servidor al publicar. */
async function pintarPublicada(
  plan: Plan,
  idioma: "es" | "en",
  cambioDeIdioma: CambioVisto,
): Promise<string> {
  const Pagina = await cargarPagina();
  return renderToStaticMarkup(createElement(Pagina, { plan, idioma, cambioDeIdioma }));
}

test("el selector de idioma solo aparece cuando hay traducción", async () => {
  const App = await cargarApp();
  const sinIngles = renderToStaticMarkup(createElement(App, { plan: planLocal() }));
  assert.equal(sinIngles.includes("a-idiomas"), false, "sin traducción hay selector");
  assert.equal(/<button[^>]*disabled/.test(sinIngles), false, "sin traducción queda un botón deshabilitado");

  const conIngles = renderToStaticMarkup(createElement(App, { plan: planConIngles() }));
  assert.ok(conIngles.includes('class="a-idiomas"'), "con traducción no hay selector");
  // Solo el grupo del idioma: la tira de propuestas también usa `aria-pressed`.
  const grupo = /<div class="a-idiomas"[^>]*>([\s\S]*?)<\/div>/.exec(conIngles)?.[1] ?? "";
  assert.ok(grupo !== "", "el selector no es un grupo");
  const botones = [...grupo.matchAll(/<button[^>]*class="a-idiomas__boton"[^>]*>(ES|EN)<\/button>/g)];
  assert.deepEqual(botones.map((boton) => boton[1]), ["ES", "EN"], "el selector no son dos botones ES y EN");
  // Arranca en español: ES apretado y EN no, con `aria-pressed` en los dos.
  assert.equal((grupo.match(/aria-pressed="true"/g) ?? []).length, 1, "no hay exactamente uno elegido");
  assert.ok(/class="a-idiomas__boton"[^>]*aria-pressed="true"[^>]*>ES</.test(grupo), "ES no arranca elegido");
  assert.ok(/class="a-idiomas__boton"[^>]*aria-pressed="false"[^>]*>EN</.test(grupo), "EN no arranca suelto");
});

test("el selector es de interfaz, mide 44 px y no es monoespaciado", () => {
  const css = readFileSync(join(RAIZ, "src/lienzo/estilos.css"), "utf8");
  const inicio = css.indexOf(".a-idiomas__boton {");
  assert.ok(inicio > 0, "falta la regla del botón de idioma");
  const regla = css.slice(inicio, css.indexOf("}", inicio) + 1);
  assert.ok(regla.includes("min-height: 44px"), "el botón de idioma no llega a 44 px");
  assert.ok(/font-family: "Work Sans"/.test(regla), "el botón de idioma no va en la tipografía de texto");
  assert.equal(/Plex|mono/i.test(regla), false, "el botón de idioma va en monoespaciada");
});

test("al elegir EN la página se pinta en inglés y su contenedor pasa a `lang=\"en\"`", async () => {
  const plan = planConIngles();
  const ingles = await pintarPagina(plan, "en");

  assert.ok(ingles.includes('class="a-pagina a-pagina--tostado" lang="en"') || /class="a-pagina[^"]*" lang="en"/.test(ingles),
    "el contenedor de la página no se declara en inglés");
  for (const texto of [
    INGLES.titular,
    INGLES.entradilla,
    INGLES.parrafos[0] ?? "",
    INGLES.navegacion[0]?.etiqueta ?? "",
    INGLES.cierre.titulo,
    INGLES.cierre.texto,
    INGLES.cierre.accion,
    INGLES.fotos[0]?.alt ?? "",
  ]) {
    assert.ok(ingles.includes(texto), `el inglés no pinta «${texto.slice(0, 40)}…»`);
  }
  assert.equal(ingles.includes(plan.copy.titular), false, "el español del titular sigue en la página en inglés");

  const espanol = await pintarPagina(plan);
  assert.equal(espanol.includes('lang="en"'), false, "la página en español se declara en inglés");
  assert.ok(espanol.includes(plan.copy.titular), "el español no pinta su titular");
});

test("la oferta entera pasa al inglés: incluye, precio y objeciones", async () => {
  const plan = planOfertaConIngles();
  const ingles = await pintarPagina(plan, "en");
  const oferta = INGLES_OFERTA.oferta!;
  for (const texto of [
    oferta.tituloIncluye,
    oferta.incluye[0] ?? "",
    oferta.rotuloPrecio,
    oferta.condicion,
    oferta.tituloObjeciones,
    oferta.objeciones[0]?.pregunta ?? "",
    oferta.objeciones[0]?.respuesta ?? "",
  ]) {
    assert.ok(ingles.includes(texto), `la oferta no pinta en inglés «${texto.slice(0, 40)}…»`);
  }
  // El precio es un dato: la cifra española se pinta idéntica y el inglés no la trae.
  assert.ok(ingles.includes(plan.oferta?.cifra ?? "\u0000"), "la oferta no pinta la cifra española en inglés");
  assert.equal(
    Object.hasOwn(INGLES_OFERTA.oferta ?? {}, "cifra"),
    false,
    "el inglés de la oferta lleva una cifra, y no debería",
  );
  assert.equal(ingles.includes(plan.oferta!.incluye[0] ?? "\u0000"), false, "el incluye español sigue en la página");
});

/**
 * Todo lo que la página dice y sale del plan en español: si alguna de estas
 * cadenas se ve en inglés, queda una palabra sin traducir. `copy.pie` no entra
 * —es el nombre del negocio—, ni la dirección, el teléfono o el precio de un
 * plato, que son datos y no se traducen. El autor de un testimonio tampoco: es un
 * nombre propio.
 */
function textosEnEspanol(plan: Plan): string[] {
  const copy = plan.copy;
  const oferta = plan.oferta;
  const textos = [
    copy.titular,
    copy.entradilla,
    copy.llamadaPrimaria,
    copy.llamadaSecundaria,
    ...copy.localParrafos,
    ...copy.navegacion.map((enlace) => enlace.etiqueta),
    copy.cartaTitulo,
    copy.cartaNota,
    ...plan.carta.familias.flatMap((familia) => [
      familia.nombre,
      ...familia.platos.flatMap((plato) => [plato.nombre, plato.descripcion]),
    ]),
    copy.localTitulo,
    copy.horarioTitulo,
    copy.horarioNota,
    copy.testimonioTitulo,
    plan.datos.testimonio?.texto ?? "",
    copy.cierre.titulo,
    copy.cierre.texto,
    copy.cierre.accion,
    ...plan.datos.horario.map((tramo) => tramo.dia),
    ...plan.fotos.map((foto) => foto.alt),
    ...(oferta === undefined
      ? []
      : [
          oferta.tituloIncluye,
          ...oferta.incluye,
          oferta.rotuloPrecio,
          oferta.condicion,
          oferta.tituloObjeciones,
          ...oferta.objeciones.flatMap((par) => [par.pregunta, par.respuesta]),
        ]),
  ];
  return [...new Set(textos.filter((texto) => texto.trim() !== ""))];
}

test("una página real en `en` no deja ni un texto del plan en español", async () => {
  // Una panadería con todo lo que se ve: horario, mesas, año de apertura y las
  // tres secciones del local. La que se publica es esta, no un plan de juguete.
  const base = planConIngles();
  const local: Plan = { ...base, datos: { ...base.datos, mesas: 8, apertura: 1998 } };
  // Y la oferta entera, que es la otra anatomía y la que más texto propio lleva.
  const oferta = planOfertaConIngles();

  for (const plan of [local, oferta]) {
    const html = await pintarPagina(plan, "en");
    // Solo el texto que se lee: los `id` de sección («precio», «local») son
    // anclas de máquina y no se traducen nunca.
    const visible = html.replace(/<[^>]*>/g, " ");
    for (const espanol of textosEnEspanol(plan)) {
      assert.equal(
        visible.includes(espanol),
        false,
        `en inglés sigue el español «${espanol.slice(0, 60)}…»`,
      );
    }
    // Los rótulos del lienzo tampoco: no vienen del plan, pero se ven igual.
    for (const rotulo of [
      "Secciones de la página",
      "Dónde estamos",
      "Ver en el mapa",
      " mesas",
      "abierto desde",
    ]) {
      assert.equal(html.includes(rotulo), false, `en inglés sigue el rótulo «${rotulo}»`);
    }
  }
});

test("la navegación en inglés sale entera aunque la traducción venga corta", async () => {
  // El inglés de prueba trae dos etiquetas y la página tiene tres enlaces: el
  // hueco lo tapa el ancla, nunca la etiqueta española.
  const plan = planConIngles();
  assert.equal(plan.copy.navegacion.length, 3, "la panadería no tiene tres enlaces");
  assert.equal(INGLES.navegacion.length, 2, "el inglés de prueba ya trae la lista entera");

  const html = await pintarPagina(plan, "en");
  const etiquetas = [...html.matchAll(/<a class="a-nav__enlace" href="([^"]+)">([^<]+)<\/a>/g)].map(
    (enlace) => ({ ancla: enlace[1] ?? "", etiqueta: enlace[2] ?? "" }),
  );
  assert.deepEqual(
    etiquetas.map((enlace) => enlace.etiqueta),
    ["The menu", "The place", "Hours"],
    "la navegación en inglés no sale entera",
  );
  for (const [indice, enlace] of plan.copy.navegacion.entries()) {
    assert.notEqual(enlace.etiqueta, etiquetas[indice]?.etiqueta, "una etiqueta se quedó en español");
  }
});

test("los rótulos del lienzo se piden en el idioma que se pinta", async () => {
  const espanol = await pintarPagina(planConIngles());
  assert.ok(espanol.includes('aria-label="Secciones de la página"'), "el español perdió su aria-label");
  assert.ok(espanol.includes("Dónde estamos"), "el español perdió el título del sitio");
  assert.ok(espanol.includes("Ver en el mapa"), "el español perdió el botón del mapa");

  const ingles = await pintarPagina(planConIngles(), "en");
  assert.ok(ingles.includes('aria-label="Page sections"'), "el inglés no traduce el aria-label");
  assert.ok(ingles.includes("Where we are"), "el inglés no traduce el título del sitio");
  assert.ok(ingles.includes("See it on the map"), "el inglés no traduce el botón del mapa");
});

test("sin traducción no hay EN: pedirlo deja la página en español", async () => {
  const plan = planLocal();
  const html = await pintarPagina(plan, "en");
  assert.ok(html.includes(plan.copy.titular), "sin `en` la página se queda sin su titular");
  assert.equal(html.includes('lang="en"'), false, "sin `en` la página se declara en inglés");
});

test("el lienzo del estudio no pinta enlace de idioma: ahí ya está el selector", async () => {
  // El estudio cambia de idioma con el grupo ES/EN de la cabecera. Si el lienzo
  // pintara además el enlace de la publicada, habría dos caminos y ninguno claro.
  for (const idioma of ["es", "en"] as const) {
    const html = await pintarPagina(planConIngles(), idioma, true);
    assert.equal(html.includes("a-idioma"), false, `el lienzo en «${idioma}» pinta enlace de idioma`);
    assert.equal(/hreflang/i.test(html), false, `el lienzo en «${idioma}» declara un \`hreflang\``);
  }
});

test("con la prop, el enlace de idioma va en la cabecera y antes del botón", async () => {
  const cambio: CambioVisto = {
    href: "/p/abc123/en",
    etiqueta: "English",
    idioma: "en",
    aria: "Ver la página en inglés",
  };
  const html = await pintarPublicada(planConIngles(), "es", cambio);
  const enlace = /<a class="a-idioma"[^>]*>English<\/a>/.exec(html)?.[0] ?? "";
  assert.ok(enlace !== "", "la prop no pinta el enlace del idioma");
  assert.ok(enlace.includes('href="/p/abc123/en"'), "el enlace no lleva su `href`");
  // `hrefLang` es el nombre de React; en HTML el atributo no distingue mayúsculas.
  assert.ok(/hreflang="en"/i.test(enlace), "el enlace no lleva su `hreflang`");
  assert.ok(enlace.includes('lang="en"'), "el enlace no lleva su `lang`");
  assert.ok(enlace.includes('aria-label="Ver la página en inglés"'), "el enlace no lleva su nombre");
  assert.ok(
    html.indexOf('class="a-idioma"') < html.indexOf('class="a-wa"'),
    "el enlace no va antes del botón de WhatsApp",
  );
});

test("en inglés no hay edición: ni Editable, ni realces, ni cursor de texto", async () => {
  const plan = planConIngles();
  const conEdicion = await pintarPagina(plan, "es", true);
  assert.equal(/contenteditable/i.test(conEdicion), true, "el español con edición no es editable");

  const preview = await pintarPagina(plan, "en", true);
  assert.equal(/contenteditable/i.test(preview), false, "en inglés se sigue editando el texto");
  assert.equal(preview.includes("a-editable"), false, "en inglés quedan los realces de la edición");
  assert.equal(preview.includes("a-medio__boton"), false, "en inglés queda el botón de cambiar la foto");
});

test("el panel de estudio dice en una línea que es vista previa, en español", async () => {
  const Chat = await cargarChat();
  const ediciones: Ediciones = {
    parches: {},
    medios: {},
    enlaces: [],
    retiradas: [],
    columnas: null,
    fotosCompletas: false,
  };
  const props = {
    plan: planConIngles(),
    ediciones,
    onEdiciones: () => {},
    abierta: false,
    onHoja: () => {},
  };
  const enIngles = renderToStaticMarkup(createElement(Chat, { ...props, idioma: "en" }));
  const avisos = [...enIngles.matchAll(/<p class="a-chat__aviso">([\s\S]*?)<\/p>/g)].map((m) => m[1] ?? "");
  assert.equal(avisos.length, 1, "el panel no dice en una sola línea que es vista previa");
  assert.ok(/vista previa/i.test(avisos[0] ?? ""), "la línea del panel no habla de vista previa");
  assert.ok(/espa|edita/i.test(avisos[0] ?? ""), "la línea del panel no dice en español cómo se edita");
  // En español el aviso no está: no hay nada que advertir.
  const enEspanol = renderToStaticMarkup(createElement(Chat, props));
  assert.equal(enEspanol.includes("a-chat__aviso"), false, "el aviso sale también en español");
});

test("los metadatos de la página son los del idioma que se pinta", () => {
  const plan = planConIngles();
  assert.deepEqual(metadatosDe(plan, "en"), {
    titulo: INGLES.metaTitulo,
    descripcion: INGLES.metaDescripcion,
  });
  assert.deepEqual(metadatosDe(plan, "es"), {
    titulo: `${plan.datos.nombre} · ${plan.oficio}`,
    descripcion: plan.copy.entradilla,
  });
  // Sin traducción, el inglés no inventa metadatos: los del español.
  const sinIngles = metadatosDe(planLocal(), "en");
  assert.equal(sinIngles.descripcion, planLocal().copy.entradilla);
});

test("el documento publicado declara los dos idiomas con su URL", () => {
  const id = "abc123";
  const html = documentoPublicado({
    titulo: "La Espiga · panadería",
    descripcion: "Masa madre",
    css: "body{margin:0}",
    cuerpo: "<p>hola</p>",
    id,
    en: true,
  });

  assert.ok(html.includes('<html lang="es">'), "el documento no se declara en español");
  assert.ok(html.includes('rel="alternate" hreflang="es"'), "falta el `hreflang` del español");
  assert.ok(html.includes('rel="alternate" hreflang="en"'), "falta el `hreflang` del inglés");
  assert.ok(html.includes(`href="${urlPublicada(id, "es")}"`), "la URL del español no sale de la función");
  assert.ok(html.includes(`href="${urlPublicada(id, "en")}"`), "la URL del inglés no sale de la función");
  assert.notEqual(urlPublicada(id, "es"), urlPublicada(id, "en"), "los dos idiomas comparten URL");
  assert.ok(urlPublicada(id, "es").startsWith("/p/abc123"), "la URL no es la del sitio publicado");
});

test("sin inglés el documento publicado sale como hasta ahora", () => {
  const html = documentoPublicado({
    titulo: "La Espiga · panadería",
    descripcion: "Masa madre",
    css: "body{margin:0}",
    cuerpo: "<p>hola</p>",
    id: "abc123",
  });
  assert.equal(/hreflang/.test(html), false, "un sitio sin inglés declara un idioma que no existe");
  assert.equal(html.includes('rel="alternate"'), false, "un sitio sin inglés lleva alternos");
});

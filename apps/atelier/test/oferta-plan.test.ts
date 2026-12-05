// El lienzo de la oferta lee el bloque propio del plan (`oferta`): sus textos,
// sus filas de «qué incluye» y sus pares de objeción, cada uno con su clave de
// edición. Sin bloque —planes ya en disco— las secciones se pintan como hasta hoy.
// El componente es TSX y Node no lo lee: se compila con esbuild y se pinta con
// `react-dom/server`, igual que en `cabecera-ciudad.test.ts`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import type { FC } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSync } from "esbuild";

import { crearPlan, entradaVacia } from "../src/motor/index.ts";
import type { OfertaPlan, Plan } from "../src/motor/index.ts";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

let cargada: Promise<FC<{ plan: Plan; edicion?: undefined }>> | undefined;

/** Compila `Pagina.tsx` una sola vez y devuelve el lienzo ya compilado. */
function cargarPagina(): Promise<FC<{ plan: Plan; edicion?: undefined }>> {
  cargada ??= (async () => {
    mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
    const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", "oferta-pagina-"));
    const salida = join(destino, "Pagina.mjs");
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
    const modulo = (await import(pathToFileURL(salida).href)) as {
      Pagina: FC<{ plan: Plan; edicion?: undefined }>;
    };
    rmSync(destino, { recursive: true, force: true });
    return modulo.Pagina;
  })();
  return cargada;
}

/** El bloque de oferta que escribe el Director para este encargo. */
const BLOQUE: OfertaPlan = {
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
    {
      pregunta: "¿Qué pasa si no me gusta?",
      respuesta: "Se corrige antes de publicar; el precio no cambia por las correcciones.",
    },
  ],
};

/** La oferta del motor, con el bloque que haga falta para el caso. */
function planOferta(bloque: OfertaPlan | null = BLOQUE): Plan {
  const plan = crearPlan(entradaVacia("quiero una landing page para vender páginas web"));
  assert.equal(plan.arquetipo, "oferta", "el encargo no salió como oferta");
  const copia = { ...plan };
  // Sin bloque se borra la propiedad: es lo que hay en los planes ya en disco.
  if (bloque === null) delete copia.oferta;
  else copia.oferta = bloque;
  return copia;
}

async function pintar(plan: Plan): Promise<string> {
  const Pagina = await cargarPagina();
  return renderToStaticMarkup(createElement(Pagina, { plan }));
}

/** ¿El HTML lleva un nodo con esa clave de edición? */
function tieneClave(html: string, clave: string): boolean {
  return html.includes(`data-ed="${clave}"`);
}

test("«qué incluye» pinta las filas del bloque, cada una con su clave", async () => {
  const html = await pintar(planOferta());
  const seccion = html.slice(html.indexOf('data-seccion="incluye"'), html.indexOf('data-seccion="precio"'));
  assert.ok(seccion.includes(BLOQUE.tituloIncluye), "el título no es el del bloque");
  assert.ok(!seccion.includes("data-ed=\"copy.localTitulo\""), "sigue leyendo el título del local");
  for (const [indice, frase] of BLOQUE.incluye.entries()) {
    assert.ok(seccion.includes(frase), `no se pinta la fila ${indice}`);
    assert.ok(tieneClave(seccion, `oferta.incluye.${indice}`), `la fila ${indice} no se edita`);
  }
  assert.equal(tieneClave(seccion, "copy.localParrafos.0"), false, "la fila vieja sigue en el HTML");
  const filas = seccion.match(/class="a-incluye__fila"/g) ?? [];
  assert.equal(filas.length, BLOQUE.incluye.length, "las filas no son las del bloque");
});

test("el precio pinta rótulo, cifra y condición, y la cifra manda", async () => {
  const html = await pintar(planOferta());
  const banda = html.slice(html.indexOf('data-seccion="precio"'), html.indexOf('data-seccion="objeciones"'));
  assert.ok(tieneClave(banda, "oferta.rotuloPrecio"), "falta el rótulo del precio");
  assert.ok(banda.includes(BLOQUE.rotuloPrecio), "el rótulo no es el del bloque");
  assert.ok(
    /class="a-precio__cifra" data-ed="oferta.cifra"/.test(banda),
    "la cifra no es la mayor de la banda",
  );
  assert.ok(banda.includes(BLOQUE.cifra), "no se pinta la cifra");
  assert.ok(
    /class="a-precio__condicion" data-ed="oferta.condicion"/.test(banda),
    "la condición no va debajo en texto pequeño",
  );
  assert.ok(banda.includes(BLOQUE.condicion), "no se pinta la condición");
  for (const vieja of ["copy.cartaTitulo", "copy.cartaNota"]) {
    assert.equal(tieneClave(banda, vieja), false, `el precio sigue leyendo «${vieja}»`);
  }
});

test("el rótulo se suprime cuando la cifra ya empieza por esa palabra", async () => {
  const html = await pintar(
    planOferta({ ...BLOQUE, rotuloPrecio: "Precio cerrado", cifra: "Precio cerrado: 2.400.000 COP" }),
  );
  const banda = html.slice(html.indexOf('data-seccion="precio"'), html.indexOf('data-seccion="objeciones"'));
  assert.equal(tieneClave(banda, "oferta.rotuloPrecio"), false, "el rótulo repite la cifra");
  assert.ok(tieneClave(banda, "oferta.cifra"), "sin rótulo se perdió la cifra");
});

test("las objeciones van una por una: pregunta en la display y respuesta debajo", async () => {
  const html = await pintar(planOferta());
  const seccion = html.slice(html.indexOf('data-seccion="objeciones"'), html.indexOf('data-seccion="cierre"'));
  assert.ok(seccion.includes(BLOQUE.tituloObjeciones), "el título no es el del bloque");
  for (const vieja of ["copy.horarioTitulo", "copy.horarioNota"]) {
    assert.equal(tieneClave(seccion, vieja), false, `las objeciones siguen leyendo «${vieja}»`);
  }
  for (const [indice, par] of BLOQUE.objeciones.entries()) {
    assert.ok(
      new RegExp(`class="a-objeciones__pregunta" data-ed="oferta\\.objeciones\\.${indice}\\.pregunta"`).test(seccion),
      `la pregunta ${indice} no va en la display`,
    );
    assert.ok(
      new RegExp(`class="a-objeciones__texto" data-ed="oferta\\.objeciones\\.${indice}\\.respuesta"`).test(seccion),
      `la respuesta ${indice} no va en texto corrido`,
    );
    assert.ok(seccion.includes(par.pregunta), `no se pinta la pregunta ${indice}`);
    assert.ok(seccion.includes(par.respuesta), `no se pinta la respuesta ${indice}`);
  }
  assert.equal(/<button|<details|<summary/.test(seccion), false, "las objeciones son un acordeón");
});

test("sin bloque de oferta, las tres secciones se pintan como hasta hoy", async () => {
  const base = planOferta(null);
  // La nota de la carta empieza por el rótulo y el rótulo se suprime: aquí se
  // cambia por otra que no lo repite, para ver los dos puestos del precio.
  const plan: Plan = {
    ...base,
    copy: { ...base.copy, cartaNota: "Antes de empezar se cierra el importe entero." },
  };
  const html = await pintar(plan);
  const incluye = html.slice(html.indexOf('data-seccion="incluye"'), html.indexOf('data-seccion="precio"'));
  const precio = html.slice(html.indexOf('data-seccion="precio"'), html.indexOf('data-seccion="objeciones"'));
  const objeciones = html.slice(html.indexOf('data-seccion="objeciones"'), html.indexOf('data-seccion="cierre"'));
  assert.ok(tieneClave(incluye, "copy.localTitulo"), "«qué incluye» perdió su título de siempre");
  assert.ok(tieneClave(incluye, "copy.localParrafos.0"), "«qué incluye» perdió sus filas de siempre");
  assert.ok(tieneClave(precio, "copy.cartaTitulo"), "el precio perdió su rótulo de siempre");
  assert.ok(tieneClave(precio, "copy.cartaNota"), "el precio perdió su nota de siempre");
  assert.ok(tieneClave(objeciones, "copy.horarioTitulo"), "las objeciones perdieron su título");
  assert.ok(tieneClave(objeciones, "copy.horarioNota"), "las objeciones perdieron su nota");
  // Y ninguna clave nueva: lo que no está en el plan no se pinta.
  assert.equal(/data-ed="oferta\./.test(html), false, "una página sin bloque pinta el bloque");
});

test("la oferta del motor, sin tocar nada, ya lee su bloque de respaldo", async () => {
  const plan = crearPlan(entradaVacia("quiero una landing page para vender páginas web"));
  const html = await pintar(plan);
  assert.ok(plan.oferta !== undefined, "el motor no deja bloque de respaldo");
  assert.ok(html.includes(plan.oferta.tituloIncluye), "el lienzo no lee el bloque del motor");
  assert.ok(tieneClave(html, "oferta.cifra"), "la cifra del respaldo no se edita");
  assert.ok(tieneClave(html, "oferta.objeciones.1.pregunta"), "la segunda objeción no está");
});

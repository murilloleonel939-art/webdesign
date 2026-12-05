// La cabecera no repite la ciudad cuando el nombre del negocio ya la dice.
// El componente es TSX y Node no lo lee: se compila con esbuild y se pinta con
// `react-dom/server`, como en `popover.test.ts`. Se mira el HTML, no el fuente.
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
import type { Plan } from "../src/motor/index.ts";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

let cargada: Promise<FC<{ plan: Plan; edicion?: undefined }>> | undefined;

/** Compila `Pagina.tsx` una sola vez y devuelve el componente ya compilado. */
function cargarPagina(): Promise<FC<{ plan: Plan; edicion?: undefined }>> {
  cargada ??= (async () => {
    mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
    const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", "pagina-"));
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

/** El plan de una barbería, con el nombre que se quiera y la frase que se quiera. */
function planBarberia(
  frase: string,
  nombre: string | null = null,
  extra: { direccion?: string; horario?: { dia: string; horas: string }[] } = {},
): Plan {
  return crearPlan({ ...entradaVacia(frase), nombre, ...extra });
}

/** La dirección y el horario que hacen que la línea de datos tenga algo que decir. */
const SITIO = {
  direccion: "Calle 50 #23-10",
  horario: [{ dia: "Lunes a viernes", horas: "9:00 — 19:00" }],
};

/** El `<header>` pintado, con las entidades que el marcador deja. */
async function cabecera(plan: Plan): Promise<string> {
  const Pagina = await cargarPagina();
  const html = renderToStaticMarkup(createElement(Pagina, { plan }));
  const encontrado = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";
  assert.ok(encontrado !== "", "la página no pinta cabecera");
  return encontrado;
}

/** La línea de datos de la cabecera: lo que va debajo del nombre. */
async function lineaDeDatos(plan: Plan): Promise<string> {
  const html = await cabecera(plan);
  return /<p class="a-cabecera__linea">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "";
}

function cuantasVeces(texto: string, buscado: string): number {
  return texto.split(buscado).length - 1;
}

test("el nombre ya dice la ciudad: la cabecera no la repite", async () => {
  const plan = planBarberia("una barbería en Manizales", null, SITIO);
  assert.equal(plan.datos.nombre, "Barbería en Manizales", "el nombre deducido dice la ciudad");
  const html = await cabecera(plan);
  assert.equal(cuantasVeces(html, "Manizales"), 1, "la ciudad sale dos veces en la cabecera");
  const linea = await lineaDeDatos(plan);
  assert.equal(linea.includes("Manizales"), false, `la línea de datos repite la ciudad: ${linea}`);
  assert.ok(linea.includes("Calle 50 #23-10"), `la línea perdió los otros datos: ${linea}`);
  assert.ok(linea.includes("9:00 — 19:00"), `la línea perdió el horario: ${linea}`);
});

test("con un nombre que no dice la ciudad, la cabecera la dice una vez", async () => {
  const plan = planBarberia("una barbería en Manizales", "Barbería El Cóndor", SITIO);
  assert.equal(plan.datos.nombre, "Barbería El Cóndor");
  const linea = await lineaDeDatos(plan);
  assert.ok(linea.includes("Manizales"), `la línea de datos perdió la ciudad: ${linea}`);
  assert.equal(cuantasVeces(await cabecera(plan), "Manizales"), 1, "la ciudad sale dos veces");
});

test("la comparación es por palabra completa: «Cali» no está dentro de «Calidad»", async () => {
  const plan = planBarberia("una barbería en Cali", "Calidad y Tijera", SITIO);
  assert.equal(plan.datos.ciudad, "Cali");
  const linea = await lineaDeDatos(plan);
  assert.ok(linea.includes("Cali"), `la ciudad desapareció por una subcadena: ${linea}`);
});

test("la comparación ignora acentos y mayúsculas", async () => {
  const plan = planBarberia("una barbería en Bogotá", "BOGOTA BARBER SHOP", SITIO);
  assert.equal(plan.datos.ciudad, "Bogotá");
  const linea = await lineaDeDatos(plan);
  assert.equal(linea.includes("Bogotá"), false, `la ciudad se repite sin acento: ${linea}`);
});

test("sin ciudad nombrada, la cabecera no repite el relleno «Colombia»", async () => {
  const plan = planBarberia("una barbería de barrio", null, SITIO);
  assert.equal(plan.datos.ciudad, "Colombia", "sin ciudad la frase cae en el valor genérico");
  assert.equal(plan.datos.nombre, "Barbería en Colombia");
  const linea = await lineaDeDatos(plan);
  assert.equal(linea.includes("Colombia"), false, `la cabecera imprime el relleno: ${linea}`);
});

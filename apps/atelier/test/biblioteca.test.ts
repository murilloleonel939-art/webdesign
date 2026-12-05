// Pruebas de la biblioteca del popover: la fila «De la biblioteca» enseña una miniatura
// por candidata y cada miniatura pone la foto en el uso que le toca.
// El componente es TSX y Node no lo lee: se compila con esbuild a un módulo temporal y
// se pinta con `react-dom/server`, así el número de miniaturas se cuenta de verdad y no
// leyendo el fuente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import type { FC } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSync } from "esbuild";

import { candidatasPorUso } from "../src/motor/index.ts";
import type { Candidata } from "../src/motor/index.ts";

type PropsFila = { uso: string; candidatas: Candidata[]; onMedio: (uso: string) => void };

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

let cargado: Promise<FC<PropsFila>> | undefined;

/** Compila `Editable.tsx` una sola vez y devuelve la fila ya compilada. */
function cargarFila(): Promise<FC<PropsFila>> {
  cargado ??= (async () => {
    // Dentro del paquete, para que Node resuelva `react` desde aquí y no desde `/tmp`.
    mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
    const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", "editable-"));
    const salida = join(destino, "Editable.mjs");
    buildSync({
      absWorkingDir: RAIZ,
      entryPoints: ["src/lienzo/Editable.tsx"],
      outfile: salida,
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      jsx: "automatic",
      external: ["react", "react/jsx-runtime", "react-dom", "react-dom/server"],
      logLevel: "silent",
    });
    const modulo = (await import(pathToFileURL(salida).href)) as { FilaBiblioteca: FC<PropsFila> };
    rmSync(destino, { recursive: true, force: true });
    return modulo.FilaBiblioteca;
  })();
  return cargado;
}

function contarMiniaturas(html: string): number {
  return (html.match(/a-biblioteca__miniatura/g) ?? []).length;
}

test("la fila pinta tantas miniaturas como candidatas trae el uso", async () => {
  const FilaBiblioteca = await cargarFila();
  const candidatas = candidatasPorUso("cafeteria").portada;
  assert.equal(candidatas.length, 3, "cafetería ofrece tres candidatas de portada");

  const html = renderToStaticMarkup(
    createElement(FilaBiblioteca, { uso: "portada", candidatas, onMedio: () => {} }),
  );
  assert.equal(contarMiniaturas(html), 3, "no hay una miniatura por candidata");
  assert.ok(html.includes("De la biblioteca"), "la fila no lleva su rótulo");

  for (const candidata of candidatas) {
    assert.ok(html.includes(`src="${candidata.src}"`), `falta la miniatura de ${candidata.src}`);
    assert.ok(html.includes(`alt="${candidata.alt}"`), "la miniatura no lleva el alt real");
  }
});

test("sin candidatas no se pinta ninguna miniatura", async () => {
  const FilaBiblioteca = await cargarFila();
  const html = renderToStaticMarkup(
    createElement(FilaBiblioteca, { uso: "portada", candidatas: [], onMedio: () => {} }),
  );
  assert.equal(contarMiniaturas(html), 0);
});

test("un oficio sin banco deja la fila vacía en los tres usos", async () => {
  const FilaBiblioteca = await cargarFila();
  for (const lista of Object.values(candidatasPorUso("bienestar"))) {
    const html = renderToStaticMarkup(
      createElement(FilaBiblioteca, { uso: "portada", candidatas: lista, onMedio: () => {} }),
    );
    assert.equal(contarMiniaturas(html), 0);
  }
});

test("la miniatura pone la foto como imagen del uso, sin póster", () => {
  const fuente = readFileSync(new URL("../src/lienzo/Editable.tsx", import.meta.url), "utf8");
  assert.ok(
    /onMedio\(uso, \{[^}]*src: candidata\.src[^}]*alt: candidata\.alt[^}]*\}\)/.test(fuente),
    "la miniatura no suelta la foto al lienzo con el alt de la candidata",
  );
  // Subir un archivo o pegar una URL no tiene alt: viaja vacío y el motor pone el respaldo.
  const subidos = fuente.match(/soltar\(\{[^}]*alt: ""[^}]*\}\)/g) ?? [];
  assert.equal(subidos.length, 2, "subir archivo y pegar URL no mandan el alt vacío");
  // La fila vive dentro del popover y solo cuando el uso tiene candidatas.
  assert.ok(fuente.includes("candidatas[uso]"), "el popover no consulta las candidatas del uso");
  assert.ok(
    /deBiblioteca\.length > 0 &&[\s\S]{0,200}<FilaBiblioteca/.test(fuente),
    "la fila se pinta aunque no haya candidatas",
  );
});

test("la página le pasa al popover las candidatas del plan", () => {
  const pagina = readFileSync(new URL("../src/lienzo/Pagina.tsx", import.meta.url), "utf8");
  assert.ok(pagina.includes("candidatas={plan.candidatas}"), "el lienzo no pasa la biblioteca");
});

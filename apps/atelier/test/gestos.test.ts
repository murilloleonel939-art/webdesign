// Pruebas de la fase e2: el gesto y las columnas se ven en el lienzo, y la
// defensa del Director se dice en el chat. Se leen las fuentes como texto, igual
// que en `lienzo.test.ts` y `shell.test.ts`: sin DOM y sin navegador.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { crearPlan, entradaVacia } from "../src/motor/index.ts";
import type { EntradaNegocio, GestoPortada } from "../src/motor/index.ts";

function fuente(ruta: string): string {
  return readFileSync(new URL(`../src/${ruta}`, import.meta.url), "utf8");
}

const GTESOS: GestoPortada[] = ["foto-completa", "partida", "tipografica"];

/** Un plan con carta de `platos` platos repartidos en familias de a dos. */
function planConPlatos(platos: number) {
  const familias = [];
  for (let i = 0; i < platos / 2; i += 1) {
    familias.push({
      nombre: `Familia ${i + 1}`,
      platos: [
        { nombre: `Plato ${i * 2 + 1}`, descripcion: "", precio: 9000 },
        { nombre: `Plato ${i * 2 + 2}`, descripcion: "", precio: 11000 },
      ],
    });
  }
  const entrada: EntradaNegocio = {
    ...entradaVacia("una cafetería en Barranquilla"),
    nombre: "Café Matamba",
    carta: { familias },
  };
  return crearPlan(entrada);
}

test("la portada declara su gesto y el CSS tiene una regla por cada uno", () => {
  const pagina = fuente("lienzo/Pagina.tsx");
  const css = fuente("lienzo/estilos.css");

  assert.ok(pagina.includes("data-gesto="), "la portada no se marca con su gesto");
  for (const gesto of GTESOS) {
    assert.ok(
      css.includes(`.a-portada[data-gesto="${gesto}"]`),
      `falta la regla del gesto ${gesto}`,
    );
  }
});

test("los tres gestos son tres portadas distintas, no la misma con otro nombre", () => {
  const pagina = fuente("lienzo/Pagina.tsx");
  const css = fuente("lienzo/estilos.css");

  // foto-completa: foto a sangre 7/5 y titular debajo, sin cinta de datos encima.
  const completa = css.slice(
    css.indexOf('.a-portada[data-gesto="foto-completa"] {'),
    css.indexOf('.a-portada[data-gesto="partida"] {'),
  );
  assert.ok(completa.length > 0, "la regla de foto-completa está vacía");
  assert.ok(completa.includes("display: block"), "la foto completa no manda sobre la página");
  const sangrada = css.slice(
    css.indexOf('.a-portada[data-gesto="foto-completa"] .a-portada__foto {'),
    css.indexOf('.a-portada[data-gesto="foto-completa"] .a-portada__foto {') + 120,
  );
  assert.ok(sangrada.includes("aspect-ratio: 7 / 5"), "la foto no va a sangre 7/5");
  assert.ok(pagina.includes("a-cabecera__linea"), "los datos no están en la línea de la cabecera");
  assert.equal(pagina.includes("a-portada__banda"), false, "la cinta de datos sigue en la portada");

  // partida: dos columnas de verdad, foto a un lado y titular al otro.
  const partida = css.slice(
    css.indexOf('.a-portada[data-gesto="partida"] {'),
    css.indexOf('.a-portada[data-gesto="tipografica"] {'),
  );
  assert.ok(/grid-template-columns:\s*minmax\(0, 7fr\) minmax\(0, 5fr\)/.test(partida), "partida no son dos columnas");

  // tipografica: sin foto, filete arriba y el titular al tamaño máximo.
  const tipografica = css.slice(css.indexOf('.a-portada[data-gesto="tipografica"] {'));
  assert.ok(tipografica.includes("--t1:"), "la tipográfica no agranda el titular");
  assert.ok(pagina.includes("a-portada__filete"), "la tipográfica no lleva filete arriba");
  // Los datos ya se dicen en la cabecera: la portada tipográfica no los repite.
  assert.equal(pagina.includes("a-portada__datos"), false, "la tipográfica repite la línea de datos");
  assert.equal(css.includes(".a-portada__datos"), false, "la hoja conserva la línea de datos de la portada");

  // Cada gesto ocupa su propio hueco en el componente: tres ramas, no una.
  for (const gesto of GTESOS) {
    assert.ok(pagina.includes(`"${gesto}"`), `el lienzo no distingue el gesto ${gesto}`);
  }
});

test("los datos van en una línea de cabecera, en texto, sin mayúsculas y sin el teléfono", () => {
  const css = fuente("lienzo/estilos.css");
  const pagina = fuente("lienzo/Pagina.tsx");
  assert.equal(css.includes(".a-portada__banda"), false, "la cinta de datos de la portada sigue en la hoja");

  const regla = /\.a-cabecera__linea \{[^}]*\}/.exec(css)?.[0] ?? "";
  assert.ok(regla.length > 0, "falta la línea de datos de la cabecera");
  assert.ok(regla.includes("font-family: var(--texto)"), "los datos no van en la tipografía de texto");
  assert.ok(regla.includes("font-size: 13px"), "los datos no van a 13 px");
  assert.equal(/text-transform|uppercase/.test(regla), false, "los datos van en mayúsculas");
  assert.equal(/var\(--datos\)|mono/.test(regla), false, "los datos van en mono");

  const linea = pagina.slice(
    pagina.indexOf("function DatosCabecera("),
    pagina.indexOf("function Portada("),
  );
  assert.ok(linea.length > 0, "no hay línea de datos en la cabecera");
  assert.ok(linea.includes("plan.datos.ciudad"), "la línea no lleva la ciudad");
  assert.ok(linea.includes("plan.datos.direccion"), "la línea no lleva la dirección");
  assert.ok(linea.includes("primerTramo(plan)"), "la línea no lleva el horario");
  assert.equal(/telefono/i.test(linea), false, "el teléfono se repite en la cabecera");
});

test("en la tipográfica no se pinta foto de portada", () => {
  const pagina = fuente("lienzo/Pagina.tsx");
  const portada = pagina.slice(pagina.indexOf("function Portada("), pagina.indexOf("function Barra("));
  assert.ok(
    /gesto\s*===\s*"tipografica"\s*\?\s*null/.test(portada.replace(/\n\s*/g, " ")),
    "la tipográfica sigue pintando foto de portada",
  );
});

test("la retícula de la carta es la del plan en escritorio y una sola columna por debajo de 560 px", () => {
  const pagina = fuente("lienzo/Pagina.tsx");
  const css = fuente("lienzo/estilos.css");

  assert.ok(pagina.includes("plan.columnas"), "el lienzo no lee las columnas del plan");
  assert.ok(pagina.includes('"--columnas"'), "las columnas no llegan a la hoja");

  // El plan decide: ocho platos caben en tres columnas; cuatro, en dos.
  assert.equal(planConPlatos(8).columnas, 3);
  assert.equal(planConPlatos(4).columnas, 2);

  // La retícula se lee de la variable, no de un número escrito a mano.
  assert.ok(css.includes("repeat(var(--columnas, 2), minmax(0, 1fr))"));

  // Entre 560 y 900 px el plan manda igual: se aprieta el aire, no la retícula.
  const tablet = css.slice(css.indexOf("@media (max-width: 900px) {"));
  const carta = tablet.slice(tablet.indexOf(".a-carta {"), tablet.indexOf(".a-carta {") + 240);
  assert.ok(carta.includes("repeat(var(--columnas, 2)"), "en tablet la retícula se aplana a una columna");

  // Por debajo de 560 px la carta es una sola columna aunque el plan diga tres, y
  // entonces nombre y precio van en la misma línea, sin punto de guía.
  assert.ok(css.includes("@media (max-width: 560px) {"), "falta el corte de móvil de la carta");
  const movil = css.slice(css.indexOf("@media (max-width: 560px) {"));
  const bloque = movil.slice(0, movil.indexOf("\n}") + 2);
  assert.equal(bloque.includes("data-columnas"), false, "el móvil depende de las columnas del plan");
  assert.ok(
    bloque.includes("grid-template-columns: minmax(0, 1fr);"),
    "a 390 px la carta no pinta una columna",
  );
  assert.match(
    bloque,
    /\.a-plato \{\s*grid-template-columns: minmax\(0, 1fr\) auto;/,
    "sin la guía, nombre y precio no quedan en la misma línea",
  );
  assert.match(bloque, /\.a-plato__guia \{\s*display: none;/, "el punto de guía sigue en móvil");
});

test("la defensa se dice en el chat, en una línea y sin tarjeta, solo si viene del Director", () => {
  const chat = fuente("lienzo/Chat.tsx");
  const css = fuente("lienzo/estilos.css");

  assert.ok(chat.includes("a-chat__defensa"), "la defensa no se pinta en el chat");
  assert.ok(chat.includes("plan.defensa"), "el chat no usa la defensa del plan");
  assert.ok(
    chat.includes('plan.origen === "director"'),
    "la defensa sale también cuando la pensó el motor",
  );

  // Es un mensaje más, no una tarjeta ni un panel.
  const linea = chat.slice(chat.indexOf("a-chat__defensa") - 200, chat.indexOf("a-chat__defensa") + 200);
  assert.equal(linea.includes("a-chat__tarjeta"), false, "la defensa va dentro de una tarjeta");
  assert.equal(/<section|<aside|<figure/.test(linea), false, "la defensa se envuelve en un panel");

  const regla = css.slice(css.indexOf(".a-chat__defensa {"), css.indexOf(".a-chat__defensa {") + 300);
  assert.ok(regla.length > 0, "falta el estilo de la línea de defensa");
  assert.equal(/background|border-radius|box-shadow/.test(regla), false, "la defensa parece una tarjeta");
});

test("el estudio no enseña la defensa más que como línea de chat", () => {
  const pagina = fuente("lienzo/Pagina.tsx");
  const app = fuente("lienzo/App.tsx");
  assert.equal(pagina.includes("defensa"), false, "la defensa no va en la página publicada");
  assert.equal(app.includes("defensa"), false, "la defensa no va en la cabecera del estudio");
});

test("la previsualización escribe tres HTML sueltos con el CSS de dist y las dependencias justas", () => {
  const ruta = new URL("../scripts/previsualizar.mjs", import.meta.url);
  assert.ok(existsSync(ruta), "falta scripts/previsualizar.mjs");

  const script = readFileSync(ruta, "utf8");
  assert.ok(script.includes("react-dom/server"), "no se pinta con react-dom/server");
  assert.ok(script.includes("dist/cliente.css"), "no se usa el CSS construido");
  for (const gesto of GTESOS) {
    assert.ok(script.includes(gesto), `la previsualización no cubre el gesto ${gesto}`);
  }

  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).sort();
  assert.deepEqual(deps, [
    "@types/node",
    // `pg` solo para el transporte del Director: la única dependencia de servidor.
    "@types/pg",
    "@types/react",
    "@types/react-dom",
    "esbuild",
    "pg",
    "react",
    "react-dom",
    "typescript",
  ]);
});

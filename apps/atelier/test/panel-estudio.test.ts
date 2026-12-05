// El panel del estudio habla del negocio del cliente y de lo que se decidió, no
// de la mecánica de la herramienta. Se mira el HTML pintado, no el fuente: el
// componente es TSX y se compila con esbuild, como en `cabecera-ciudad.test.ts`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import type { FC } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSync } from "esbuild";

import { ASIGNACIONES, crearPlan, entradaVacia, imponerAsignacion } from "../src/motor/index.ts";
import type { Ediciones, Plan } from "../src/motor/index.ts";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

type PropsChat = {
  plan: Plan;
  ediciones: Ediciones;
  onEdiciones: (actualizar: (previas: Ediciones) => Ediciones) => void;
  abierta: boolean;
  onHoja: (abierta: boolean) => void;
};

const SIN_EDICIONES: Ediciones = {
  parches: {},
  medios: {},
  enlaces: [],
  retiradas: [],
  columnas: null,
  fotosCompletas: false,
};

let cargada: Promise<FC<PropsChat>> | undefined;

/** Compila `Chat.tsx` una sola vez y devuelve el componente ya compilado. */
function cargarChat(): Promise<FC<PropsChat>> {
  cargada ??= (async () => {
    mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
    const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", "chat-"));
    const salida = join(destino, "Chat.mjs");
    buildSync({
      absWorkingDir: RAIZ,
      entryPoints: ["src/lienzo/Chat.tsx"],
      outfile: salida,
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node22",
      jsx: "automatic",
      external: ["react", "react/jsx-runtime", "react-dom", "react-dom/server"],
      logLevel: "silent",
    });
    const modulo = (await import(pathToFileURL(salida).href)) as { Chat: FC<PropsChat> };
    rmSync(destino, { recursive: true, force: true });
    return modulo.Chat;
  })();
  return cargada;
}

/** El plan de una cafetería, con nombre de negocio y la frase que se quiera. */
function planCafeteria(): Plan {
  return crearPlan({
    ...entradaVacia("una cafetería de especialidad en Barranquilla"),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [
      { dia: "Lunes a viernes", horas: "6:30 — 20:00" },
      { dia: "Sábado", horas: "7:00 — 22:00" },
    ],
    mesas: 12,
    apertura: 2018,
    testimonio: { texto: "El mejor cold brew del barrio.", autor: "Laura M." },
  });
}

/** Las tres propuestas tal como se le enseñan al cliente, en el orden de la tira. */
function propuestas(): Plan[] {
  const base = planCafeteria();
  return ASIGNACIONES.map((asignacion) => imponerAsignacion(base, asignacion));
}

/** El texto del párrafo del estudio, ya pintado por el componente. */
async function parrafoEstudio(plan: Plan): Promise<string> {
  const Chat = await cargarChat();
  const html = renderToStaticMarkup(
    createElement(Chat, {
      plan,
      ediciones: SIN_EDICIONES,
      onEdiciones: () => {},
      abierta: true,
      onHoja: () => {},
    }),
  );
  const encontrado = /<p class="a-chat__estudio">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "";
  assert.ok(encontrado !== "", "el panel no pinta el párrafo del estudio");
  return encontrado;
}

/** Cómo se leería lo que el cliente tiene delante: sin etiquetas y con el texto plano. */
function visible(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sin tildes y en minúsculas: «clic» y «clic» cuentan igual, también con acento. */
function plano(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Lo que el panel NO puede decir: la herramienta explicándose a sí misma.
 * Todo lo de esta lista es la mecánica de la app, no el negocio del cliente.
 */
const PROHIBIDAS = [
  "toca",
  "tocar",
  "tocado",
  "toque",
  "toquen",
  "click",
  "clic",
  "titular",
  "entradilla",
  "foto",
  "fotos",
  "navegador",
  "guardar",
  "guarda",
  "guardas",
  "almacen",
  "almacenamiento",
  "enlace",
  "enlaces",
  "publicar",
  "publicacion",
];

/** Las palabras prohibidas que aparecen en el texto, como palabras enteras. */
function prohibidasEn(texto: string): string[] {
  const limpio = plano(texto);
  return PROHIBIDAS.filter((palabra) => new RegExp(`(^|[^a-z])${palabra}([^a-z]|$)`).test(limpio));
}

test("el panel del estudio no menciona tocar, clicar ni ninguna pieza de la app", async () => {
  for (const plan of propuestas()) {
    const texto = visible(await parrafoEstudio(plan));
    assert.deepEqual(
      prohibidasEn(texto),
      [],
      `la propuesta ${plan.direccion.id} habla de la herramienta: «${texto}»`,
    );
  }
});

test("cada propuesta se lee distinta: no es la misma frase con otro color", async () => {
  const textos = [];
  for (const plan of propuestas()) textos.push(visible(await parrafoEstudio(plan)));

  assert.equal(new Set(textos).size, 3, `dos propuestas dicen lo mismo: ${JSON.stringify(textos)}`);
});

test("cada propuesta dice su dirección, su ángulo y en qué se separa de las otras dos", async () => {
  const textos = await Promise.all(propuestas().map((plan) => parrafoEstudio(plan)));

  ASIGNACIONES.forEach((asignacion, indice) => {
    const texto = plano(visible(textos[indice] ?? ""));
    const propias = plano(asignacion.angulo)
      .split(/\s+|\b(?:y|el|la|los|las)\b/)
      .filter((palabra) => palabra.length > 3);

    assert.ok(
      texto.includes(plano(asignacion.etiqueta.split(",")[0] ?? "")),
      `la propuesta ${asignacion.direccion} no nombra su dirección`,
    );
    for (const palabra of propias) {
      assert.ok(texto.includes(palabra), `la propuesta ${asignacion.direccion} no dice su ángulo: falta «${palabra}»`);
    }
    // Y se distingue: la frase nombra a las otras dos, no se queda en sí misma.
    assert.ok(texto.includes("otras dos"), `la propuesta ${asignacion.direccion} no se compara con las otras`);
  });
});

test("el panel habla del cliente y se cierra en dos frases", async () => {
  for (const plan of propuestas()) {
    const texto = visible(await parrafoEstudio(plan));
    const frases = texto.split(/(?<=[.!?])\s+/).filter((frase) => frase.trim() !== "");

    assert.ok(texto.includes(plan.datos.nombre), `la propuesta ${plan.direccion.id} no nombra al negocio`);
    assert.ok(frases.length <= 2, `la propuesta ${plan.direccion.id} se va a ${frases.length} frases`);
  }
});

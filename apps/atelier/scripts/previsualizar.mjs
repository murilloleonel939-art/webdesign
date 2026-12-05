// PREVISUALIZA los tres gestos de portada sin levantar la app ni el servidor.
//
// POR QUÉ EXISTE: para juzgar si `foto-completa`, `partida` y `tipografica` se
// distinguen de un vistazo hay que mirarlas, y mirarlas no debería costar
// arrancar `server.ts`, la base ni el chat. Esto pinta cada gesto con
// `react-dom/server` y la hoja de `dist/`, y deja tres HTML sueltos que se abren
// en cualquier navegador (o se capturan con `scripts/captura-web.mjs`).
//
// Sin dependencias nuevas: usa esbuild (ya está) para entender el .tsx de la
// página y `react-dom/server` (ya está) para el HTML.
//
// USO:
//   node scripts/previsualizar.mjs            → .previsualizacion/<gesto>.html
//   node scripts/previsualizar.mjs <carpeta>  → los escribe donde digas
//
// El CSS se incrusta en cada HTML, así que se abren con doble clic (o se capturan
// con `scripts/captura-web.mjs`). Las fotos se piden al banco de `public/fotos/`
// con ruta relativa a la carpeta de salida. Los textos salen sin edición, como la
// publicada. La carpeta es de usar y tirar: no se versiona.

import { build } from "esbuild";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { documentoPublicado } from "../src/motor/index.ts";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const destino = path.resolve(raiz, process.argv[2] ?? ".previsualizacion");

/** Los tres gestos del contrato (`docs/DIRECTOR.md`). */
const GESTOS = ["foto-completa", "partida", "tipografica"];

/**
 * Módulo que se compila con esbuild: el motor arma un plan de verdad —cafetería
 * con horario, teléfono y ocho platos, que dan tres columnas— y la página lo
 * pinta. El gesto se fuerza porque es lo que se quiere ver, no lo que decida el
 * motor para esta frase.
 */
const ENTRADA = `
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { crearPlan, entradaVacia } from "./src/motor/index.ts";
import { Pagina } from "./src/lienzo/Pagina.tsx";

const FRASE = "una cafetería de especialidad en Barranquilla";

/** Un plan completo: si algo falta, la portada sale vacía y no se puede juzgar. */
function planBase() {
  return crearPlan({
    ...entradaVacia(FRASE),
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

/** El marcado de un gesto, sin edición: como sale publicado. */
export function pintar(gesto) {
  const plan = { ...planBase(), gesto };
  return renderToStaticMarkup(createElement(Pagina, { plan }));
}
`;

let css;
try {
  css = await readFile(path.join(raiz, "dist", "cliente.css"), "utf8");
} catch {
  console.error("previsualizar: falta dist/cliente.css; corre `npm run build` en apps/atelier");
  process.exit(1);
}

// El .tsx se compila a un módulo temporal dentro de dist/ para que resuelva
// react desde node_modules del propio paquete.
const temporal = path.join(raiz, "dist", "previsualizacion.motor.mjs");

await build({
  stdin: {
    contents: ENTRADA,
    resolveDir: raiz,
    sourcefile: "previsualizacion.entrada.tsx",
    loader: "tsx",
  },
  outfile: temporal,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  jsx: "automatic",
  external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime"],
  logLevel: "warning",
});

const { pintar } = await import(pathToFileURL(temporal).href);

await mkdir(destino, { recursive: true });

// Las fotos son del servidor (`/fotos/...`): en un fichero suelto se piden al
// banco del paquete, que es el mismo archivo que sirve la app.
const relativo = path.relative(destino, path.join(raiz, "public")).split(path.sep).join("/");
const prefijoFotos = relativo === "" ? "fotos/" : `${relativo}/fotos/`;

const escritos = [];
for (const gesto of GESTOS) {
  const cuerpo = pintar(gesto).replaceAll('src="/fotos/', `src="${prefijoFotos}`);
  const html = documentoPublicado({
    titulo: `Atelier · portada ${gesto}`,
    descripcion: `Previsualización del gesto ${gesto}`,
    css,
    cuerpo,
  });
  const fichero = path.join(destino, `${gesto}.html`);
  await writeFile(fichero, html, "utf8");
  escritos.push(fichero);
}

await rm(temporal, { force: true });

for (const fichero of escritos) console.log(`previsualizar: ${fichero}`);

// Construye dos artefactos: el cliente (navegador) y el servidor (Node).
// El servidor importa la hoja de estilos como texto para poder servirla e incrustarla.
import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("..", import.meta.url));

await rm(new URL("dist", `file://${raiz}`), { recursive: true, force: true });
await mkdir(new URL("dist", `file://${raiz}`), { recursive: true });

// 1) Cliente: React + hoja de estilos propia.
await build({
  absWorkingDir: raiz,
  entryPoints: ["src/lienzo/cliente.tsx"],
  outfile: "dist/cliente.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  legalComments: "none",
});

// 2) Servidor: Node, sin DOM. React y ReactDOM quedan externos (ya están enlazados).
await build({
  absWorkingDir: raiz,
  entryPoints: ["src/server.ts"],
  outfile: "dist/servidor.js",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  jsx: "automatic",
  loader: { ".css": "text" },
  external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime", "pg"],
});

console.log("atelier: dist/cliente.js, dist/cliente.css y dist/servidor.js listos");

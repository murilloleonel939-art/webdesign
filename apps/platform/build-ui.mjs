import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir } from "node:fs/promises";

// Construye el panel del editor en un unico bundle servido por la plataforma.
// React y Puck van dentro: el panel no carga nada de terceros (CSP del panel).
// esbuild transpila sin comprobar tipos: un `useState` usado antes de
// declararse compila igual y revienta en el navegador con la pantalla en
// blanco. El tsconfig de src no incluye `ui/`, asi que este paso es el unico
// que mira el codigo del panel.
const check = spawnSync("../../node_modules/.bin/tsc", ["-p", "tsconfig.ui.json"], { stdio: "inherit" });
if (check.status !== 0) {
  console.error("El panel no compila: corrige los errores antes de construir.");
  process.exit(1);
}
await mkdir("ui-dist", { recursive: true });
await build({
  entryPoints: ["ui/panel.tsx"],
  bundle: true,
  outfile: "ui-dist/panel.js",
  // `iife` y no `esm`: el panel es un unico script autocontenido, sin imports ni
  // code splitting, y asi no queda `import.meta` en el bundle. Con `esm`, una
  // sola referencia a `import.meta` (la traia el renderer al resolver la carpeta
  // de fuentes) obligaba a cargarlo como modulo y cualquier evaluacion como
  // script clasico -la prueba de humo del panel, entre otras- moria en el
  // analisis con «Cannot use 'import.meta' outside a module». `panel.html` lo
  // sirve, por tanto, sin `type="module"`.
  format: "iife",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  loader: { ".css": "css" },
  // El renderer resuelve la carpeta de fuentes con `import.meta.url` para que
  // `publish` copie solo los .ttf que el tema pide; en el navegador ese dato no
  // existe y `FONTS_DIR` sale vacio a proposito (ver `theme-css.ts`). El aviso
  // de esbuild es esperado, no un fallo.
  logOverride: { "empty-import-meta": "silent" },
  logLevel: "warning",
});
await copyFile("ui/panel.html", "ui-dist/panel.html");
// Puck importa una fuente remota (rsms.me). El panel no carga terceros: se quita.
const { readFile, writeFile } = await import("node:fs/promises");
const css = await readFile("ui-dist/panel.css", "utf8");
await writeFile("ui-dist/panel.css", css.replace(/@import"https:\/\/rsms\.me[^;]*;/g, ""));
console.log("css sin terceros");
console.log("panel construido");

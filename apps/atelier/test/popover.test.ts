// Pruebas del popover de cambiar foto: las fichas de la biblioteca, el campo de
// URL con su «Usar» que solo se habilita con una URL válida, el cierre propio y
// el selector de archivo invisible tras un botón nuestro.
// El componente es TSX y Node no lo lee: se compila con esbuild y se pinta con
// `react-dom/server`, igual que en `biblioteca.test.ts`. Lo que es CSS o fuente
// se lee como texto.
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

type PropsPanel = {
  uso: string;
  deBiblioteca: Candidata[];
  elegida: string;
  url: string;
  poster: string;
  nombreArchivo: string;
  aviso: string;
  onUrl: (valor: string) => void;
  onPoster: (valor: string) => void;
  onUsar: () => void;
  onSubir: (archivo: File | undefined) => void;
  onElegir: (uso: string, medio: unknown) => void;
  onQuitar: () => void;
  onCerrar: () => void;
};

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

let cargado: Promise<FC<PropsPanel>> | undefined;

/** Compila `Editable.tsx` una sola vez y devuelve el panel ya compilado. */
function cargarPanel(): Promise<FC<PropsPanel>> {
  cargado ??= (async () => {
    // Dentro del paquete, para que Node resuelva `react` desde aquí y no desde `/tmp`.
    mkdirSync(join(RAIZ, "node_modules", ".cache"), { recursive: true });
    const destino = mkdtempSync(join(RAIZ, "node_modules", ".cache", "panel-"));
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
    const modulo = (await import(pathToFileURL(salida).href)) as { PanelMedio: FC<PropsPanel> };
    rmSync(destino, { recursive: true, force: true });
    return modulo.PanelMedio;
  })();
  return cargado;
}

type PropsPanelCorto = Pick<
  PropsPanel,
  "uso" | "deBiblioteca" | "elegida" | "url" | "poster" | "nombreArchivo" | "aviso"
>;

/** El panel con las salidas de un medio, sin tocar el estado del popover. */
async function pintar(cambios: Partial<PropsPanelCorto> = {}): Promise<string> {
  const PanelMedio = await cargarPanel();
  return renderToStaticMarkup(
    createElement(PanelMedio, {
      uso: "portada",
      deBiblioteca: [],
      elegida: "",
      url: "",
      poster: "",
      nombreArchivo: "",
      aviso: "",
      onUrl: () => {},
      onPoster: () => {},
      onUsar: () => {},
      onSubir: () => {},
      onElegir: () => {},
      onQuitar: () => {},
      onCerrar: () => {},
      ...cambios,
    }),
  );
}

function leerCss(): string {
  return readFileSync(new URL("../src/lienzo/estilos.css", import.meta.url), "utf8");
}

function leerFuente(relativa: string): string {
  return readFileSync(new URL(`../src/${relativa}`, import.meta.url), "utf8");
}

/** El bloque CSS de un selector, de llave a llave. */
function bloque(css: string, selector: string): string {
  const inicio = css.indexOf(`${selector} {`);
  assert.ok(inicio > -1, `no hay bloque para ${selector}`);
  return css.slice(inicio, css.indexOf("}", inicio) + 1);
}

/** Las fichas de la biblioteca, cada una recortada hasta la siguiente. */
function fichas(html: string): string[] {
  const trozos = html.split("<button").slice(1);
  return trozos.filter((trozo) => trozo.includes("a-biblioteca__miniatura"));
}

test("el popover pinta una ficha por candidata, en 4:3 y con el alt por etiqueta", async () => {
  const candidatas = candidatasPorUso("cafeteria").portada;
  assert.equal(candidatas.length, 3, "cafetería ofrece tres candidatas de portada");

  const html = await pintar({ deBiblioteca: candidatas });
  const pintadas = fichas(html);
  assert.equal(pintadas.length, 3, "no hay una ficha por candidata");

  for (const candidata of candidatas) {
    assert.ok(html.includes(`src="${candidata.src}"`), `falta la ficha de ${candidata.src}`);
    assert.ok(
      html.includes(`aria-label="${candidata.alt}"`),
      "la ficha no se anuncia con el alt de la foto",
    );
  }

  const css = leerCss();
  assert.ok(bloque(css, ".a-biblioteca__miniatura").includes("aspect-ratio: 4 / 3"));
  assert.ok(bloque(css, ".a-biblioteca__miniatura").includes("border: 1px solid"));
});

test("la ficha puesta lleva borde de acento de 2 px y su marca; las demás no", async () => {
  const candidatas = candidatasPorUso("cafeteria").portada;
  const elegida = candidatas[1]?.src ?? "";

  const html = await pintar({ deBiblioteca: candidatas, elegida });
  const marcadas = fichas(html).filter((ficha) => ficha.includes('aria-pressed="true"'));
  assert.equal(marcadas.length, 1, "no hay exactamente una ficha marcada");
  assert.ok(marcadas[0]?.includes(`src="${elegida}"`), "la marcada no es la foto puesta");
  assert.ok(marcadas[0]?.includes("a-biblioteca__marca"), "la ficha puesta no lleva su marca");

  const marca = bloque(leerCss(), '.a-biblioteca__miniatura[aria-pressed="true"]');
  assert.ok(marca.includes("2px solid"), "la ficha puesta no lleva borde de acento de 2 px");
  assert.ok(marca.includes("var(--acento"), "el borde de la ficha puesta no es el acento");
});

test("«Usar» está apagado sin URL válida y encendido con una válida", async () => {
  const apagado = /class="a-medio__usar"[^>]*disabled/;
  const encendido = /<button type="button" class="a-medio__usar">Usar<\/button>/;

  const vacio = await pintar({ url: "" });
  assert.match(vacio, apagado, "«Usar» se enciende con el campo vacío");

  const roto = await pintar({ url: "javascript:alert(1)" });
  assert.match(roto, apagado, "«Usar» traga una URL que no es un medio");

  const relativa = await pintar({ url: "/fotos/hero-01.jpg" });
  assert.match(relativa, encendido, "«Usar» no se enciende con una foto de la casa");

  const remota = await pintar({ url: "https://ejemplo.com/foto.jpg" });
  assert.match(remota, encendido, "«Usar» no se enciende con una URL absoluta");
});

test("hay botón de cerrar propio, con su ×, y no un «Cancelar»", async () => {
  const html = await pintar();
  assert.ok(html.includes("a-popover__cerrar"), "falta el botón de cerrar del popover");
  assert.ok(html.includes('aria-label="Cerrar"'), "el botón de cerrar no se anuncia");
  assert.ok(html.includes("<svg"), "la × no es un icono propio");
  assert.equal(html.includes("Cancelar"), false, "sigue el «Cancelar» del sistema");
  assert.ok(html.includes("Cambiar foto"), "el popover no lleva su cabecera");
});

test("el selector de archivo no se ve: va oculto detrás de un botón nuestro", async () => {
  const html = await pintar();
  const css = leerCss();

  assert.ok(html.includes('type="file"'), "no hay selector de archivo que disparar");
  assert.match(html, /<input[^>]*type="file"[^>]*hidden/, "el selector de archivo se ve");
  assert.ok(html.includes("a-medio__archivo"), "el selector no lleva su clase de oculto");
  assert.ok(bloque(css, ".a-medio__archivo").includes("display: none"), "el selector sigue a la vista");
  assert.equal(/<label[^>]*>\s*<input[^>]*type="file"/.test(html), false, "sigue el control nativo a la vista");

  assert.ok(html.includes("Subir una foto"), "falta el botón propio de subir");
  assert.ok(html.includes("a-medio__subir-boton"), "el botón de subir no es nuestro");
  assert.equal(
    /a-medio__subir-boton[^>]*type="file"/.test(html),
    false,
    "el botón de subir es el propio input de archivo",
  );
});

test("el nombre del archivo elegido sale en nuestra tipografía, recortado", async () => {
  const html = await pintar({ nombreArchivo: "cafe-con-mesas-de-madera-y-lamparas-colgantes.jpg" });
  assert.ok(html.includes("a-medio__nombre"), "el fichero elegido no se nombra");
  assert.ok(html.includes("cafe-con-mesas-de-madera-y-lamparas-colgantes.jpg"));

  const nombre = bloque(leerCss(), ".a-medio__nombre");
  assert.ok(nombre.includes("font-family: var(--texto)"), "el nombre no va en Work Sans");
  assert.ok(nombre.includes("text-overflow: ellipsis"), "el nombre no se recorta");
});

test("el campo de URL es nuestro: papel, tinta, foco en acento y pista al 40 %", async () => {
  const html = await pintar();
  assert.ok(html.includes('class="a-medio__campo"'), "el campo de URL no es nuestro");
  assert.ok(html.includes("o pega una URL"), "no hay rótulo para pegar la URL");
  assert.ok(html.includes("Usar"), "no hay botón de usar la URL");

  const css = leerCss();
  const campo = bloque(css, ".a-medio__campo");
  assert.ok(campo.includes("font-family: var(--texto)"), "el campo de URL no va en Work Sans");
  assert.ok(campo.includes("background: var(--papel"), "el campo no va sobre papel");
  assert.ok(campo.includes("border: 1px solid var(--tinta"), "el campo no lleva borde de tinta");

  const foco = bloque(css, ".a-medio__campo:focus-visible");
  assert.ok(foco.includes("outline: 2px solid var(--acento"), "el foco del campo no va en acento");

  const pista = bloque(css, ".a-medio__campo::placeholder");
  assert.ok(pista.includes("40%"), "la pista no es tinta al 40 %");
});

test("el popover nace anclado a la foto y a 560 px o menos es hoja inferior", async () => {
  const css = leerCss();
  const panel = bloque(css, ".a-popover");
  assert.ok(panel.includes("position: absolute"), "el popover no se ancla a la foto");
  assert.ok(panel.includes("max-width:"), "el popover no se ciñe al ancho de la foto");
  assert.equal(panel.includes("position: fixed"), false, "el popover flota suelto en el centro");

  const movil = css.slice(css.lastIndexOf("@media (max-width: 560px) {"));
  const hoja = bloque(movil, ".a-popover");
  assert.ok(hoja.includes("position: fixed"), "a 560 px el popover no es hoja inferior");
  assert.ok(hoja.includes("bottom: 0"), "la hoja no se pega al borde de abajo");

  // El panel se pinta dentro del marco de la foto, no en la capa del botón.
  const editable = leerFuente("lienzo/Editable.tsx");
  const capa = editable.slice(
    editable.indexOf('className={`a-medio__capa'),
    editable.indexOf('className="a-popover"', editable.indexOf('className={`a-medio__capa')),
  );
  assert.ok(capa.includes("</div>"), "el panel sigue dentro de la capa del botón");
  assert.ok(capa.includes("<button"), "el disparador no está en la capa");
  assert.ok(leerFuente("lienzo/Pagina.tsx").includes("actual={foto.src}"), "el panel no sabe qué foto edita");
});

test("el foco de teclado va en acento y no queda anillo del sistema", () => {
  const css = leerCss();
  const panel = css.slice(css.indexOf(".a-popover {"), css.indexOf("@media (pointer: coarse) {"));
  assert.ok(
    panel.includes(".a-popover :where(button, input):focus-visible"),
    "el panel no declara su foco de teclado",
  );
  assert.ok(panel.includes("outline: 2px solid var(--acento"), "el foco no va en acento");
  assert.ok(panel.includes("outline: none"), "no se apaga el anillo del navegador");
  assert.equal(panel.includes("outline: auto"), false, "queda el anillo del sistema");
  assert.ok(css.includes("@media (pointer: coarse)"), "no hay trato para el dedo");
  assert.ok(
    bloque(css.slice(css.indexOf("@media (pointer: coarse) {")), ".a-popover :where(button, input)").includes("44px"),
    "en táctil ningún control llega a 44 px",
  );
});

test("quitar la foto es una acción de texto al pie, no un botón de sistema", async () => {
  const html = await pintar();
  const quitar = html.indexOf("Quitar la foto");
  assert.ok(quitar > -1, "no hay salida para quitar la foto");
  assert.ok(quitar > html.indexOf("a-popover__aviso"), "quitar no va al pie");

  const css = bloque(leerCss(), ".a-medio__quitar");
  assert.ok(css.includes("text-decoration: underline"), "quitar no es una acción de texto");
  assert.ok(css.includes("background: transparent"), "quitar lleva fondo de botón");
  assert.ok(css.includes("border: 0"), "quitar lleva borde de botón");
});

test("las secciones con ancla se detienen bajo la cabecera de 64 px", () => {
  const css = leerCss();
  assert.ok(
    /\.a-pagina \[id\] \{\n\s*scroll-margin-top: calc\(64px \+ 1rem\);/.test(css),
    "las anclas no se apartan de la cabecera pegajosa",
  );
  // El id lleva el prefijo de la sección: la tira de propuestas pinta tres páginas
  // en el mismo documento y los ids no pueden repetirse.
  for (const ancla of ["carta", "local", "horario", "cierre"]) {
    const marca = `id={\`\${prefijo}${ancla}\`}`;
    assert.ok(leerFuente("lienzo/Pagina.tsx").includes(marca), `falta el ancla ${ancla}`);
  }
});

test("la carta anti-slop prohíbe los controles nativos a la vista", () => {
  const doc = readFileSync(new URL("../../../docs/ATELIER.md", import.meta.url), "utf8");
  assert.match(doc, /ningún control nativo visible/i, "la regla no está en la carta anti-slop");
  assert.match(
    doc,
    /ningún control nativo visible[^\n]*\n[^\n]*(porque|por que|el sistema|del sistema)/i,
    "la regla no explica por qué",
  );
});

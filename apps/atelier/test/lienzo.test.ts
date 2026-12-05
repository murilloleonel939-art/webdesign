// Pruebas del lienzo: carta anti-slop sobre el CSS y anatomía en el componente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { DIRECCIONES, documentoPublicado, escaparHtml } from "../src/motor/index.ts";
import type { DireccionId } from "../src/motor/index.ts";

function leerCss(): string {
  return readFileSync(new URL("../src/lienzo/estilos.css", import.meta.url), "utf8");
}

function leerPagina(): string {
  return readFileSync(new URL("../src/lienzo/Pagina.tsx", import.meta.url), "utf8");
}

function luminancia(hex: string): number {
  const valor = hex.replace("#", "");
  const canales = [0, 2, 4].map((inicio) => {
    const canal = Number.parseInt(valor.slice(inicio, inicio + 2), 16) / 255;
    return canal <= 0.03928 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = canales;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const uno = luminancia(a);
  const otro = luminancia(b);
  const claro = Math.max(uno, otro);
  const oscuro = Math.min(uno, otro);
  return (claro + 0.05) / (oscuro + 0.05);
}

test("el CSS no tiene degradados, ni Inter/Geist, ni glasmorfismo", () => {
  const css = leerCss().toLowerCase();
  assert.equal(/gradient/.test(css), false, "aparece un degradado");
  assert.equal(css.includes("backdrop-filter"), false, "aparece glasmorfismo");

  const familias = [...leerCss().matchAll(/font-family:\s*([^;]+);/g)].map((coincidencia) =>
    (coincidencia[1] ?? "").toLowerCase(),
  );
  assert.ok(familias.length > 0);
  for (const familia of familias) {
    assert.equal(familia.includes("inter"), false, `Inter prohibido: ${familia}`);
    assert.equal(familia.includes("geist"), false, `Geist prohibido: ${familia}`);
  }
});

test("el CSS usa los tres tamaños y dos sueltos: 13 px de cabecera y 11 px del gesto", () => {
  const tamanos = new Set(
    [...leerCss().matchAll(/font-size:\s*([^;]+);/g)].map((coincidencia) =>
      (coincidencia[1] ?? "").trim(),
    ),
  );
  // Dos sueltos por orden expresa: los 13 px de la cabecera y los 11 px del gesto
  // de portada que se lee bajo la etiqueta de cada propuesta. Nada más se sale.
  assert.deepEqual([...tamanos].sort(), ["11px", "13px", "var(--t1)", "var(--t2)", "var(--t3)"]);
});

test("el CSS cumple lo exigible: foco, movimiento reducido, móvil sin scroll horizontal", () => {
  const css = leerCss();
  assert.ok(css.includes(":focus-visible"));
  assert.ok(css.includes("prefers-reduced-motion"));
  assert.ok(css.includes("@media (max-width: 900px)"));
  assert.ok(css.includes("@media (max-width: 420px)"));
  assert.equal(css.includes("100vw"), false, "100vw provoca scroll horizontal");
  assert.ok(css.includes("object-fit: cover"));
  assert.ok(css.includes("body {\n  margin: 0;\n}"), "falta el reinicio del margen del documento");
});

test("el botón primario es visible: el color del enlace no lo pisa", () => {
  const css = leerCss();
  // El color heredado del enlace va con especificidad cero para no tapar los botones.
  assert.ok(css.includes(":where(.a-pagina) a"));
  const boton = css.slice(css.indexOf(".a-accion--primaria {"), css.indexOf(".a-accion--primaria {") + 200);
  assert.ok(boton.includes("background: var(--tinta)"));
  assert.ok(boton.includes("color: var(--papel)"));
});

test("los reinicios de márgenes no pisan el espaciado de los componentes", () => {
  const css = leerCss();
  assert.ok(css.includes(":where(.a-pagina) :where(h1, h2, h3, p, dl, dd, blockquote, figure)"));
  assert.equal(/:where\(\.a-pagina\) h1,/.test(css), false);
  assert.ok(css.includes(".a-seccion__titulo {"));
  assert.ok(css.includes("margin-bottom: 1.5rem;"));
});

test("ningún icono es un emoji", () => {
  const fuente = leerPagina() + readFileSync(new URL("../src/lienzo/iconos.tsx", import.meta.url), "utf8");
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(fuente), false);
  assert.ok(fuente.includes('strokeWidth="1.5"'));
});

test("el lienzo pinta las siete secciones en el orden del documento", () => {
  const fuente = leerPagina();
  const esperadas = ['visible("portada")', 'visible("barra")', 'visible("local")', 'visible("horario")', 'visible("frase")', 'visible("cierre")'];
  const posiciones = esperadas.map((marca) => fuente.indexOf(marca));
  for (const posicion of posiciones) assert.ok(posicion > -1);
  assert.deepEqual(posiciones, [...posiciones].sort((a, b) => a - b));
  assert.ok(fuente.includes("<Cabecera"));
});

test("cada dirección de arte cumple contraste AA", () => {
  for (const id of Object.keys(DIRECCIONES) as DireccionId[]) {
    const direccion = DIRECCIONES[id];
    assert.ok(
      contraste(direccion.papel, direccion.tinta) >= 7,
      `${id}: texto sobre papel no llega a AAA`,
    );
    assert.ok(
      contraste(direccion.tinta, direccion.papel) >= 7,
      `${id}: texto sobre tinta no llega a AAA`,
    );
    assert.ok(
      contraste(direccion.papel, direccion.acento) >= 3,
      `${id}: el acento no se distingue del papel`,
    );
  }
});

test("el documento publicado es un HTML autocontenido", () => {
  const html = documentoPublicado({
    titulo: "Café Matamba <h1>",
    descripcion: "Café \"de origen\"",
    css: ".a-pagina{color:#16120f}",
    cuerpo: "<div>hola</div>",
  });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes('<html lang="es">'));
  assert.ok(html.includes("width=device-width"));
  assert.ok(html.includes("&lt;h1&gt;"));
  assert.ok(html.includes("&quot;de origen&quot;"));
  assert.ok(html.includes("<style>"));
  assert.ok(html.includes("<div>hola</div>"));
  assert.equal(html.includes("<script src="), false);
});

test("el CSS incrustado no puede cerrar su etiqueta", () => {
  const html = documentoPublicado({
    titulo: "t",
    descripcion: "d",
    css: "a{} </style><script>alert(1)</script>",
    cuerpo: "<p>x</p>",
  });
  assert.equal(html.includes("</style><script>"), false);
});

test("escaparHtml cubre los cinco caracteres", () => {
  assert.equal(escaparHtml(`a&b<c>d"e'f`), "a&amp;b&lt;c&gt;d&quot;e&#39;f");
});

test("la portada ocupa el primer viewport: 100svh menos la cabecera de 64 px", () => {
  const css = leerCss();
  const portada = css.slice(css.indexOf(".a-portada {"), css.indexOf(".a-portada {") + 300);
  assert.ok(portada.includes("min-height: calc(100svh - 64px)"), "la portada no llena el viewport");
  const foto = css.slice(css.indexOf(".a-portada__foto {"), css.indexOf(".a-portada__foto {") + 300);
  assert.ok(foto.includes("align-self: stretch"), "la foto no estira hasta el borde");
});

/** El primer bloque de reglas del selector, sin sus llaves de cierre anidadas. */
function bloque(css: string, selector: string): string {
  const inicio = css.indexOf(`${selector} {`);
  if (inicio < 0) return "";
  return css.slice(inicio, css.indexOf("}", inicio) + 1);
}

function valorDe(reglas: string, variable: string): string {
  return new RegExp(`${variable}:\\s*([^;]+);`).exec(reglas)?.[1]?.trim() ?? "";
}

test("el teléfono vive solo en el botón de WhatsApp de la cabecera", () => {
  const pagina = leerPagina();
  const cabecera = pagina.slice(pagina.indexOf("function Cabecera("), pagina.indexOf("function Acciones("));
  assert.equal(cabecera.includes("a-contacto"), false, "sigue el bloque de contacto antiguo");
  assert.equal(cabecera.includes("a-boton-llamar"), false, "sigue el botón de auricular");
  assert.equal(cabecera.includes("<IconoTelefono />"), false, "el auricular sigue en la cabecera");
  assert.equal(
    cabecera.split("valor={datos.telefonoTexto}").length - 1,
    1,
    "el número se pinta más de una vez en la cabecera",
  );
  assert.ok(cabecera.includes("aria-label="), "el botón no se anuncia cuando solo lleva el glifo");
  assert.ok(cabecera.includes("<IconoWhatsApp />"), "el botón no lleva el glifo de WhatsApp");
  assert.ok(readFileSync(new URL("../src/lienzo/iconos.tsx", import.meta.url), "utf8").includes("IconoWhatsApp"));
});

test("el botón de WhatsApp es sólido, medible y legible en las tres direcciones", () => {
  const css = leerCss();
  const boton = bloque(css, ".a-wa");
  assert.ok(boton.length > 0, "falta el botón de WhatsApp");
  assert.ok(boton.includes("background: var(--wa-fondo)"), "el botón no es sólido");
  assert.ok(boton.includes("color: var(--wa-texto)"), "el botón no fija su tinta");
  assert.equal(/var\(--datos\)|mono/.test(boton), false, "el botón va en la fuente mono");
  assert.equal(/text-decoration: underline/.test(boton), false, "el botón es un enlace subrayado");

  // El fondo es el acento de la dirección; sala lo oscurece un paso porque su
  // acento se queda en 4.1:1. El texto va en el papel, que en acero es oscuro.
  assert.equal(valorDe(bloque(css, ".a-pagina"), "--wa-fondo"), "var(--acento)");
  const sala = valorDe(bloque(css, ".a-pagina--sala"), "--wa-fondo");
  for (const id of Object.keys(DIRECCIONES) as DireccionId[]) {
    const direccion = DIRECCIONES[id];
    const fondo = id === "sala" && sala.startsWith("#") ? sala : direccion.acento;
    const razon = contraste(direccion.papel, fondo);
    assert.ok(razon >= 4.5, `${id}: el botón da ${razon.toFixed(2)}:1 y hacen falta 4.5:1`);
  }

  // En móvil, solo el glifo, con objetivo táctil de 44 px.
  const movil = css.slice(css.indexOf("@media (max-width: 720px) {"));
  const cuerpo = movil.slice(0, movil.indexOf("\n}\n"));
  assert.match(cuerpo, /\.a-wa \{[^}]*width: 44px;[^}]*height: 44px;/, "el botón táctil no mide 44×44");
  assert.match(cuerpo, /\.a-wa__texto \{\s*display: none;/, "el número sigue en móvil");
});

test("no quedan fotos de mentira: ni marcador ni svg generado", () => {
  const fuentes = [
    "../src/server.ts",
    "../src/motor/fotos.ts",
    "../src/lienzo/Pagina.tsx",
  ]
    .map((ruta) => readFileSync(new URL(ruta, import.meta.url), "utf8"))
    .join("\n");
  assert.equal(/foto pendiente/i.test(fuentes), false, "sigue el marcador de foto pendiente");
  assert.equal(fuentes.includes("svgFoto"), false, "sigue el generador de marcadores");
  assert.equal(/\/fotos\/[^"']*\.svg/.test(fuentes), false, "alguna foto apunta a un svg de relleno");
});

test("El local lleva dos fotos: la del local y la del detalle, sin huecos", () => {
  const pagina = leerPagina();
  assert.ok(pagina.includes("a-local__foto"));
  assert.ok(pagina.includes("a-local__detalle"), "falta la segunda foto de El local");
  assert.ok(pagina.includes('fotoPorUso(plan.fotos, "detalle")'));
  assert.ok(pagina.includes("detalle !== null &&"));
});

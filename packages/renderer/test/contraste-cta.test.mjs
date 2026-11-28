import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { themeCss } from "../dist/index.js";
import { renderPage } from "../dist/index.js";
import { siteDocumentSchema } from "@webdesign/site-schema";

// cta--block: la banda de cierre (T-034).
//
// POR QUÉ ESTA PRUEBA LEE EL CSS Y NO EL SQL: la versión anterior comprobaba el
// contraste sobre los colores del catálogo, y por eso una mutación que dejaba la
// banda en «acento sobre tinta» —el par que NO cumple AA— pasaba igual. Lo que
// hay que defender es el par que pinta la regla, no un par cualquiera del SQL.

const MIGRACIONES = new URL("../../db/migrations/", import.meta.url);

/** Los ocho presets reales: 0009 siembra colores, radio y secciones. */
function presetsDelCatalogo() {
  const out = new Map();
  const sql = readFileSync(new URL("0009_design_catalog.sql", MIGRACIONES), "utf8");
  const re = /\('([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\w+)',\s*'\{[^']+\}'/g;
  for (const m of sql.matchAll(re)) {
    const c = JSON.parse(m[2]);
    out.set(m[1], { colors: { ground: c.ground, ink: c.ink, accent: c.accent }, typography: JSON.parse(m[3]), spacing: JSON.parse(m[4]), radius: m[5] });
  }
  return out;
}

/** Un tema completo para `themeCss`, con los tokens de un preset. */
const tema = (p) => ({
  colors: p.colors,
  typography: { family: "editorial", scale: "large" },
  spacing: p.spacing,
  radius: p.radius,
});

/** Luminancia relativa y razón de contraste WCAG 2.1. */
function aSl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const canal = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}
function ratio(a, b) {
  const [x, y] = [aSl(a), aSl(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/**
 * Resuelve `var(--x)` a su color del tema dentro de una declaración.
 *
 * Devuelve `undefined` si la declaración pinta con algo que no es un token del
 * tema (`--ink` incluido): el llamador decide si eso es un fallo.
 */
function tokenDe(declaracion, colores) {
  const m = /var\(--(ground|ink|accent)\)/.exec(declaracion);
  if (m === null) return undefined;
  return { nombre: m[1], valor: colores[m[1]] };
}

/** Todas las declaraciones de las reglas cuyo selector casa con `filtro`. */
function reglas(css, filtro) {
  // Los comentarios se quitan primero: el selector de una regla viene precedido
  // por el comentario que la documenta, y sin esto `.cta--block` nunca casaría
  // consigo mismo (el selector sería `/* … */\n.cta--block`).
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectores = m[1].split(",").map((s) => s.trim());
    if (!selectores.some((s) => filtro(s))) continue;
    out.push({ selector: selectores.filter((s) => filtro(s)).join(", "), decls: m[2] });
  }
  return out;
}

/**
 * El par fondo/texto que pinta una regla.
 *
 * Mira `background` para el fondo y `color` para el texto. Si la regla pinta el
 * fondo con un token y el texto con otro, ese es el par que hay que medir; si
 * alguno no es un token del tema, se devuelve lo que haya para que la prueba lo
 * señale en vez de callarlo.
 */
function parDe(decls, colores) {
  const bg = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/.exec(decls)?.[1];
  const fg = /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(decls)?.[1];
  return { fondo: bg === undefined ? undefined : tokenDe(bg, colores), texto: fg === undefined ? undefined : tokenDe(fg, colores), bg, fg };
}

// ---------------------------------------------------------------------------
// 1. La regla existe y cambia la banda
// ---------------------------------------------------------------------------

test("cta--block tiene regla propia: fondo de acento y texto del fondo", () => {
  const css = themeCss(tema(presetsDelCatalogo().get("tech")));
  const [banda] = reglas(css, (s) => s === ".cta--block");
  assert.ok(banda !== undefined, "no hay regla para .cta--block");

  // Lo que la hace distinta de .cta-block: el fondo deja de ser la tinta.
  assert.match(banda.decls, /background:var\(--accent\)/, "la banda pinta con --accent");
  assert.match(banda.decls, /(?:^|;)\s*color:var\(--ground\)/, "y el texto con --ground");
  assert.doesNotMatch(banda.decls, /var\(--ink\)/, "no puede usar --ink: es el par que no llega a AA");

  // A sangre: sin margen lateral y sin radio.
  assert.match(banda.decls, /margin-inline:0/);
  assert.match(banda.decls, /border-radius:0/);
  assert.match(banda.decls, /max-width:none/);

  // Y no es la misma regla que el cierre normal.
  const [normal] = reglas(css, (s) => s === ".cta-block");
  assert.notEqual(normal.decls, banda.decls);
  assert.match(normal.decls, /background:var\(--ink\)/, "el cierre normal sigue en tinta");
});

test("cta--block: titular a escala de display y botón invertido con estados", () => {
  const css = themeCss(tema(presetsDelCatalogo().get("bold")));
  // Titular más grande que el del cierre normal (clamp 2rem→3.4rem).
  const [h2] = reglas(css, (s) => s === ".cta--block h2");
  assert.ok(h2 !== undefined, "falta el titular de la banda");
  const tam = /font-size:calc\(clamp\(([\d.]+)rem/.exec(h2.decls)?.[1];
  assert.ok(tam !== undefined, "el titular no fija tamaño");
  assert.ok(Number(tam) >= 2.4, `el titular de display debe arrancar en 2.4rem o más, arranca en ${tam}`);

  // Botón invertido: fondo del tema, texto del acento.
  const boton = reglas(css, (s) => /^\.cta--block \.cta(,|$)/.test(s) || s.startsWith(".cta--block .cta"));
  assert.ok(boton.length > 0, "falta la regla del botón");
  const decls = boton.map((r) => r.decls).join(";");
  assert.match(decls, /background:var\(--ground\)/, "el botón va con el fondo del tema");
  assert.match(decls, /color:var\(--accent\)/, "y el texto con el acento");

  // Con estado de foco/ratón: sin él, el botón no responde.
  const estados = reglas(css, (s) => /:hover|:focus-visible/.test(s) && s.includes(".cta--block"));
  assert.ok(estados.length > 0, "el botón no tiene :hover ni :focus-visible");
});

// ---------------------------------------------------------------------------
// 2. Contraste AA medido sobre el par que pinta el CSS
// ---------------------------------------------------------------------------

test("cta--block cumple AA en los ocho presets, medido sobre el CSS", () => {
  const presets = presetsDelCatalogo();
  assert.equal(presets.size, 8);
  const lineas = [];
  for (const [id, p] of presets) {
    const css = themeCss(tema(p));
    const [banda] = reglas(css, (s) => s === ".cta--block");
    const par = parDe(banda.decls, p.colors);
    assert.ok(par.fondo !== undefined, `${id}: la banda no pinta fondo con un token del tema`);
    assert.ok(par.texto !== undefined, `${id}: la banda no pinta el texto con un token del tema`);
    const r = ratio(par.fondo.valor, par.texto.valor);
    lineas.push(`${id}: ${par.texto.nombre} sobre ${par.fondo.nombre} = ${r.toFixed(2)}:1`);
    assert.ok(r >= 4.5, `${id}: ${r.toFixed(2)}:1 no llega a AA — ${par.texto.nombre} sobre ${par.fondo.nombre}`);

    // Y el botón, que pinta el par al revés.
    const boton = reglas(css, (s) => s.startsWith(".cta--block .cta")).map((x) => parDe(x.decls, p.colors)).find((x) => x.fondo && x.texto);
    assert.ok(boton !== undefined, `${id}: el botón no pinta con tokens del tema`);
    const rb = ratio(boton.fondo.valor, boton.texto.valor);
    assert.ok(rb >= 4.5, `${id}: el botón queda en ${rb.toFixed(2)}:1`);
  }
  // Se imprime para que quede en el registro de la ejecución.
  console.log("contraste cta--block\n" + lineas.join("\n"));
});

// ---------------------------------------------------------------------------
// 3. Regresión en móvil y márgenes
// ---------------------------------------------------------------------------

test("cta--block no desborda: ni width mayor que 100vw ni márgenes negativos", () => {
  for (const [id, p] of presetsDelCatalogo()) {
    const css = themeCss(tema(p));
    const bloques = reglas(css, (s) => s.includes(".cta--block"));
    for (const { selector, decls } of bloques) {
      const width = /(?:^|;)\s*width\s*:\s*([^;]+)/.exec(decls)?.[1];
      if (width !== undefined) {
        assert.doesNotMatch(width, /100vw|1[0-9][0-9]vw/, `${id}: ${selector} fija width:${width}`);
      }
      for (const m of decls.matchAll(/margin(?:-inline)?(?:-(?:left|right))?\s*:\s*([^;]+)/g)) {
        assert.doesNotMatch(m[1], /-\d/, `${id}: ${selector} tiene margen negativo (${m[1]})`);
      }
      // El relleno lateral sale del margen del tema, no de un número fijo que
      // se coma la pantalla en 390 px.
      if (/padding-inline/.test(decls)) {
        assert.match(decls, /padding-inline:max\(var\(--margin\),calc\(\(100% - 1140px\) \/ 2\)\)/, `${id}: ${selector} rellena con algo que no es el margen del tema`);
      }
    }
    // Y en la hoja de móvil la banda no se queda sin su relleno lateral.
    const movil = css.slice(css.indexOf("@media"));
    assert.doesNotMatch(movil, /\.cta--block\{[^}]*padding-inline:0/, `${id}: la banda pierde el relleno en móvil`);
  }
});

// ---------------------------------------------------------------------------
// 4. El HTML la lleva, y sigue habiendo un solo cierre
// ---------------------------------------------------------------------------

test("el cierre con variante block sale con la clase cta--block y sin duplicar secciones", () => {
  const doc = siteDocumentSchema.parse({
    schemaVersion: 1,
    meta: { name: "Prueba", lang: "es" },
    theme: {
      colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
      typography: { family: "editorial", scale: "large" },
      spacing: { margin: 64, sectionGap: 72 },
      radius: "rounded",
    },
    // `assets` y `design` son obligatorios en el esquema: sin ellos el
    // documento no valida y la prueba fallaría por el motivo equivocado.
    assets: [],
    design: {
      brief: "",
      idea: "Prueba",
      presetId: "editorial",
      dials: { variance: 4, motion: 2, density: 4 },
    },
    pages: [
      {
        id: "p1",
        slug: "/",
        seo: { title: "Prueba", description: "Prueba de la banda de cierre.", noindex: false },
        sections: [
          { id: "s_cta", type: "cta", variant: "block", props: { headline: "Empezamos cuando quieras", cta: { label: "Escribir", href: "#contacto" } } },
        ],
      },
    ],
  });
  const html = renderPage(doc, "p1");
  assert.match(html, /class="cta-block cta--block"/);
  assert.equal((html.match(/class="cta-block/g) ?? []).length, 1, "un solo cierre en la página");
});

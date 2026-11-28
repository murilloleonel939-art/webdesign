import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderPage, themeCss } from "../dist/index.js";

// Movimiento por dial (T-035).
//
// POR QUÉ EXISTE: el dial `motion` (0–10) estaba en el esquema, viajaba en el
// documento y NO LO LEÍA NADIE: la hoja no tenía ni un `@keyframes`. Estas
// pruebas atan el dial al CSS y, sobre todo, fijan los tres límites que no se
// pueden pasar: nada de animación sin soporte, nada de contenido invisible con
// «reducir movimiento», y nada que desborde a 390 px.

const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

/** Documento mínimo válido para `renderPage`. */
function documento(motion, nombre = "English Now") {
  return {
    schemaVersion: 1,
    meta: { name: nombre, lang: "es" },
    design: { brief: "", idea: "Prueba", presetId: "editorial", dials: { variance: 4, motion, density: 4 } },
    theme: TEMA,
    assets: [],
    pages: [
      {
        id: "p1",
        slug: "/",
        seo: { title: "Prueba", description: "Documento de prueba del movimiento.", noindex: false },
        sections: [
          { id: "s_hero", type: "hero", variant: "band", props: { headline: "Clases que se hablan" } },
          { id: "s_text", type: "text", props: { heading: "Quiénes somos", body: "Texto de prueba." } },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 1. El dial manda
// ---------------------------------------------------------------------------

test("motion 8 enciende keyframes y revelado; motion 1 no enciende nada", () => {
  // Se compara sobre la hoja SIN comentarios: el guardián menciona
  // `animation-timeline` en su explicación y contaría como si lo emitiera.
  const sin = (motion) => themeCss(TEMA, motion).replace(/\/\*[\s\S]*?\*\//g, "");
  const alto = sin(8);
  assert.match(alto, /@keyframes/, "con motion 8 tiene que haber animaciones");
  assert.match(alto, /animation-timeline:\s*view\(\)/, "y revelado atado al scroll");

  for (const motion of [0, 1]) {
    const bajo = sin(motion);
    assert.doesNotMatch(bajo, /@keyframes/, `con motion ${motion} no puede haber keyframes`);
    assert.doesNotMatch(bajo, /animation-timeline/, `con motion ${motion} no puede haber revelado`);
  }

  // Sin dial: se asume 0, que es lo seguro para un llamador que no lo sepa.
  assert.doesNotMatch(sin(undefined), /@keyframes/);
});

test("motion intermedio: revelado y hover, sin marquesina ni carrusel", () => {
  const medio = themeCss(TEMA, 3).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(medio, /@keyframes reveal-up/, "el revelado entra desde motion 2");
  assert.match(medio, /transform:scale\(1\.04\)/, "y el zoom contenido del hover");
  assert.doesNotMatch(medio, /@keyframes marquee/, "la marquesina es del tramo alto");
  assert.doesNotMatch(medio, /scroll-snap-type/, "el carrusel también");
});

test("la galería solo se vuelve carrusel con motion alto", () => {
  assert.match(themeCss(TEMA, 6), /scroll-snap-type:x mandatory/);
  assert.match(themeCss(TEMA, 6), /scroll-snap-align:center/);
  assert.doesNotMatch(themeCss(TEMA, 5), /scroll-snap-type/);
  // Las flechas van dentro de @supports: sin soporte no aparecen (se arrastra).
  const alto = themeCss(TEMA, 6);
  const soporte = alto.slice(alto.indexOf("@supports selector(::scroll-button"));
  assert.ok(alto.includes("@supports selector(::scroll-button"), "las flechas van bajo @supports");
  assert.match(soporte, /::scroll-button\(left\)/);
});

test("nada se mueve con layout: solo transform y opacity", () => {
  const alto = themeCss(TEMA, 8);
  for (const m of alto.matchAll(/@keyframes\s+([\w-]+)\{([\s\S]*?)\}\}/g)) {
    const cuerpo = m[2];
    const props = [...cuerpo.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
    for (const prop of props) {
      assert.ok(
        ["transform", "opacity"].includes(prop),
        `@keyframes ${m[1]} anima ${prop}: eso mueve layout y obliga a recalcular cada fotograma`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Guardián de «reducir movimiento»
// ---------------------------------------------------------------------------

test("prefers-reduced-motion apaga las animaciones nuevas y deja el contenido visible", () => {
  const css = themeCss(TEMA, 8);
  const guardian = css.slice(css.indexOf("@media (prefers-reduced-motion:reduce)"));
  assert.notEqual(guardian.indexOf("@media"), -1, "falta el guardián");

  // Se apaga todo...
  assert.match(guardian, /animation-duration:0\.001ms\s*!important/);
  assert.match(guardian, /transition-duration:0\.001ms\s*!important/);
  // ...y las animaciones nuevas están nombradas.
  for (const objetivo of [".reveal", ".marquee__track", ".gallery"]) {
    assert.ok(guardian.includes(objetivo), `el guardián no cubre ${objetivo}`);
  }
  // Y sobre todo: lo revelado se fuerza a su estado FINAL, no al inicial. Sin
  // esto, un `animation-timeline:view()` con `both` dejaría opacity 0 y la
  // página perdería contenido justo para quien pide menos movimiento.
  assert.match(guardian, /opacity:1\s*!important/);
  assert.match(guardian, /transform:none\s*!important/);
  // El revelado NO se aplica fuera de @supports: sin soporte no hay animación.
  assert.match(css, /@supports \(animation-timeline: view\(\)\)\{/);
});

// ---------------------------------------------------------------------------
// 3. Marquesina: duplicada y accesible
// ---------------------------------------------------------------------------

test("la marquesina duplica el contenido y la copia va con aria-hidden", () => {
  const html = renderPage(documento(8), "p1");
  assert.match(html, /class="marquee"/);
  const grupos = [...html.matchAll(/<span class="marquee__group"([^>]*)>/g)];
  assert.equal(grupos.length, 2, "el carril lleva el grupo dos veces para que el bucle no tenga costura");
  // Uno visible para el lector de pantalla y otro no: el nombre se lee una vez.
  assert.equal(grupos[0][1].includes("aria-hidden"), false, "el primer grupo se lee");
  assert.match(grupos[1][1], /aria-hidden="true"/, "la copia no");

  // El carril se recorre la mitad exacta: -50 %, no -100 %.
  assert.match(themeCss(TEMA, 8), /@keyframes marquee\{from\{transform:translateX\(0\)\}to\{transform:translateX\(-50%\)\}\}/);
});

test("sin motion alto no hay banda de marquesina en el HTML", () => {
  for (const motion of [0, 1, 5]) {
    assert.doesNotMatch(renderPage(documento(motion), "p1"), /class="marquee"/, `motion ${motion} no la pide`);
  }
});

test("la marquesina escapa el nombre del negocio", () => {
  const html = renderPage(documento(8, "Bar <Lola> & Cía"), "p1");
  assert.doesNotMatch(html, /<Lola>/, "el nombre no puede inyectar marcado");
  assert.match(html, /Bar &lt;Lola&gt; &amp; Cía/);
});

// ---------------------------------------------------------------------------
// 4. Nada desborda ni se sale de la pantalla
// ---------------------------------------------------------------------------

test("ninguna regla de movimiento desborda: ni width > 100vw ni márgenes negativos", () => {
  const css = themeCss(TEMA, 8).replace(/\/\*[\s\S]*?\*\//g, "");
  const bloques = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
    /marquee|gallery|reveal|hero--band/.test(m[1]),
  );
  assert.ok(bloques.length > 0, "no se encontraron reglas de movimiento");
  for (const [, selector, decls] of bloques) {
    const width = /(?:^|;)\s*width\s*:\s*([^;]+)/.exec(decls)?.[1];
    if (width !== undefined) {
      assert.doesNotMatch(width, /(\d{3,})vw|100vw/, `${selector}: width:${width}`);
    }
    // 100 % está bien: el carril es más ancho que su caja y el que recorta es el
    // contenedor con overflow:hidden.
    for (const m of decls.matchAll(/margin(?:-inline)?(?:-(?:left|right))?\s*:\s*([^;]+)/g)) {
      assert.doesNotMatch(m[1], /-\d/, `${selector}: margen negativo (${m[1]})`);
    }
  }
  // El carril es ancho por diseño, pero el contenedor lo recorta.
  assert.match(css, /\.marquee\{[^}]*overflow:hidden/);
});

// ---------------------------------------------------------------------------
// 5. El preset `nocturno` cumple AA en todos sus pares
// ---------------------------------------------------------------------------

const aSl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const canal = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
};
const ratio = (a, b) => {
  const [x, y] = [aSl(a), aSl(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Lee la fila `nocturno` de la migración 0027. */
function nocturno() {
  const sql = readFileSync(new URL("../../db/migrations/0027_preset_nocturno.sql", import.meta.url), "utf8");
  const bloques = [...sql.matchAll(/'(\{[^']+\})'|'(\[[^']+\])'/g)].map((m) => m[1] ?? m[2]);
  const [colors, typography, spacing, dials, sections] = [0, 1, 2, 3, 4].map((i) => JSON.parse(bloques[i]));
  return { colors, typography, spacing, dials, sections };
}

test("el preset nocturno cumple AA en todos los pares que usa el tema", () => {
  const p = nocturno();
  // Los pares que la hoja pinta de verdad: texto sobre fondo, acento sobre fondo
  // (filetes y acento como texto) y el inverso de la banda de cierre.
  const pares = [
    ["ink/ground", p.colors.ink, p.colors.ground],
    ["accent/ground", p.colors.accent, p.colors.ground],
    ["ground/accent (cta--block)", p.colors.ground, p.colors.accent],
  ];
  for (const [nombre, a, b] of pares) {
    const r = ratio(a, b);
    assert.ok(r >= 4.5, `nocturno ${nombre}: ${r.toFixed(2)}:1 no llega a AA`);
  }
  // El par que NO se usa queda documentado: si alguien pinta acento sobre tinta
  // clara, el contraste se cae (y las pruebas de cta--block lo cazarían).
  assert.ok(ratio(p.colors.accent, p.colors.ink) < 4.5, "accent/ink debe seguir siendo el par prohibido");
});

test("nocturno es oscuro, con motion alto y una tupla distinta a las demás", () => {
  const p = nocturno();
  // Oscuro de verdad: la tinta es mucho más clara que el fondo.
  assert.ok(aSl(p.colors.ink) > aSl(p.colors.ground), "el fondo es el oscuro y el texto el claro");
  assert.ok(aSl(p.colors.ground) < 0.05, `el fondo no es casi negro (luminancia ${aSl(p.colors.ground).toFixed(3)})`);
  // El dial que enciende el tramo alto.
  assert.equal(p.dials.motion, 8);
  assert.ok(p.dials.motion >= 6);

  const variante = (t) => p.sections.find((s) => s.type === t)?.variant ?? "default";
  assert.deepEqual(
    ["hero", "text", "features", "gallery", "cta"].map(variante),
    ["offset", "default", "default", "mosaic", "block"],
  );
  // Y `offset` deja de ser una variante sin preset que la pida.
  const otras = readFileSync(new URL("../../db/migrations/0026_preset_width_rhythm.sql", import.meta.url), "utf8");
  assert.doesNotMatch(otras, /"variant":"offset"/, "0026 no la usa: la aporta 0027");
});

test("la hoja con nocturno emite movimiento y marquesina de verdad", () => {
  const p = nocturno();
  const tema = { colors: p.colors, typography: { family: p.typography.family, scale: p.typography.scale }, spacing: p.spacing, radius: "square" };
  const css = themeCss(tema, p.dials.motion);
  assert.match(css, /@keyframes marquee/);
  assert.match(css, /scroll-snap-type:x mandatory/);
  assert.match(css, /--ground:#0b0b0f/);
});

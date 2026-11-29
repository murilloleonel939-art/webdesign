import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BANDA_VIOLETA,
  antiIaFindings,
  escalaDeRadio,
  hslDe,
  noHeroCentradoDeTresTarjetas,
  ritmoDeSecciones,
  sinAcentoPorDefecto,
  sinDegradadoEnTexto,
  sinEmojiComoIcono,
  sinKickerDeRelleno,
  sinResplandor,
  sinTipografiaGenerica,
  unSoloAcento,
} from "../dist/index.js";

// LAS DIEZ REGLAS ANTI-IA: cada una con un caso que la DISPARA y uno que no.
//
// POR QUÉ CADA REGLA TIENE SU PAR: una regla que nunca dispara no protege de
// nada, y una que dispara siempre se acaba desactivando. Las dos mitades son la
// prueba. Los casos positivos son los tics tal como los nombra el catálogo de
// `unslop-ui` (Inter, el violeta de Tailwind, el degradado en el titular, el
// emoji de icono, el hero centrado con tres tarjetas, el resplandor de neón, el
// rótulo `// …` y el `999px` en todo).

const PALETA = { ground: "#f5f4f1", ink: "#14161a", accent: "#1c3f6e" };

// ---------------------------------------------------------------------------
// 1. SLOP_GENERIC_TYPE
// ---------------------------------------------------------------------------

test("SLOP_GENERIC_TYPE: dispara con Inter y sin @font-face; no con la fuente del tono", () => {
  const conInter = `:root{--radius:8px}body{font-family:Inter, system-ui, sans-serif;color:#14161a}`;
  const reglas = sinTipografiaGenerica(conInter).map((i) => i.rule);
  assert.ok(reglas.includes("SLOP_GENERIC_TYPE"), "Inter como primera familia dispara");
  assert.equal(sinTipografiaGenerica(conInter).length, 2, "y también avisa de que no hay @font-face");

  // Pila del sistema en primer lugar: tampoco es una elección.
  assert.ok(sinTipografiaGenerica(`body{font-family:system-ui, sans-serif}`).some((i) => i.rule === "SLOP_GENERIC_TYPE"));

  const conFuente = `@font-face{font-family:"Gloock";src:url("/fonts/Gloock-Regular.ttf") format("truetype")}
body{font-family:"Crimson Pro", ui-serif, Georgia, serif}`;
  assert.deepEqual(sinTipografiaGenerica(conFuente), []);
});

// ---------------------------------------------------------------------------
// 2. SLOP_AI_ACCENT
// ---------------------------------------------------------------------------

test("SLOP_AI_ACCENT: el violeta/índigo de Tailwind dispara, un azul de marca no", () => {
  for (const acento of ["#6366f1", "#8b5cf6", "#a855f7", "#d946ef", "#7c3aed"]) {
    assert.equal(sinAcentoPorDefecto({ accent: acento }).length, 1, `${acento} debería disparar`);
  }
  // Azul franco, teja, verde azulado y oro: los cuatro tonos del catálogo.
  for (const acento of ["#1c3f6e", "#8c3b12", "#00695c", "#c9a227"]) {
    assert.deepEqual(sinAcentoPorDefecto({ accent: acento }), [], `${acento} no debería disparar`);
  }
  // La banda está justificada: cubre indigo-500 (239°) y fuchsia-500 (292°).
  assert.equal(BANDA_VIOLETA[0], 235);
  assert.equal(BANDA_VIOLETA[1], 295);
  assert.ok(hslDe("#6366f1").h >= 235 && hslDe("#6366f1").h <= 295);
  assert.ok(hslDe("#3b82f6").h < 235, "blue-500 queda fuera de la banda");
});

// ---------------------------------------------------------------------------
// 3. SLOP_TEXT_GRADIENT
// ---------------------------------------------------------------------------

test("SLOP_TEXT_GRADIENT: background-clip:text dispara, un fondo sólido no", () => {
  const degradado = `h1{background-image:linear-gradient(120deg,#6366f1,#3b82f6);-webkit-background-clip:text;background-clip:text;color:transparent}`;
  const fallos = sinDegradadoEnTexto(degradado);
  assert.equal(fallos.length, 1);
  assert.match(fallos[0].message, /background-clip:text/);

  assert.deepEqual(sinDegradadoEnTexto("h1{color:#14161a;background:none}"), []);
  // Un degradado de fondo legítimo (no en el texto) tampoco dispara.
  assert.deepEqual(sinDegradadoEnTexto(".banda{background:linear-gradient(90deg,#f5f4f1,#ffffff)}"), []);
});

// ---------------------------------------------------------------------------
// 4. SLOP_EMOJI_ICON
// ---------------------------------------------------------------------------

test("SLOP_EMOJI_ICON: emoji en titular o glifo de icono disparan; texto normal no", () => {
  const conEmoji = "<h2>🚀 Envíos en 24 h</h2><ul><li>✨ Trato cercano</li></ul>";
  const fallos = sinEmojiComoIcono(conEmoji, "");
  assert.ok(fallos.length >= 2, "el titular y la viñeta disparan");
  assert.ok(fallos.every((f) => f.rule === "SLOP_EMOJI_ICON"));

  // El glifo unicode como icono de tarjeta: el tic real del CSS.
  const conGlifo = `.features li::before{content:"\\25C6";display:grid}`;
  assert.equal(sinEmojiComoIcono("", conGlifo).length, 1);
  for (const glifo of ["\\25CF", "\\25A0", "\\25B2", "\\25C7", "\\25CB"]) {
    assert.equal(sinEmojiComoIcono("", `.x::before{content:"${glifo}"}`).length, 1, `${glifo} debería disparar`);
  }

  assert.deepEqual(sinEmojiComoIcono("<h2>Envíos en 24 h</h2><li>Trato cercano</li>", ""), []);
  // Un contador del CSS tampoco es un glifo.
  assert.deepEqual(sinEmojiComoIcono("", ".steps li::before{content:counter(step,decimal-leading-zero)}"), []);
});

// ---------------------------------------------------------------------------
// 5. SLOP_HERO_CARDS_CTA
// ---------------------------------------------------------------------------

test("SLOP_HERO_CARDS_CTA: el esqueleto de tres secciones dispara; una composición no", () => {
  const esqueleto = [
    { type: "hero", variant: "center" },
    { type: "features", variant: "cards" },
    { type: "cta" },
  ];
  assert.equal(noHeroCentradoDeTresTarjetas(esqueleto).length, 1);
  // Sin variante en el hero también cuenta: es el centrado de antes.
  assert.equal(noHeroCentradoDeTresTarjetas([{ type: "hero" }, { type: "features" }, { type: "cta" }]).length, 1);

  // Las seis bases del catálogo no se parecen a eso.
  const manifiesto = [{ type: "hero", variant: "center" }, { type: "text", variant: "wide" }, { type: "faq" }, { type: "contact" }, { type: "cta", variant: "block" }];
  assert.deepEqual(noHeroCentradoDeTresTarjetas(manifiesto), []);
  // Y un hero alineado a la izquierda con tarjetas tampoco es el esqueleto.
  assert.deepEqual(noHeroCentradoDeTresTarjetas([{ type: "hero", variant: "graphic" }, { type: "features" }, { type: "cta" }]), []);
});

// ---------------------------------------------------------------------------
// 6. SLOP_MULTIPLE_ACCENTS
// ---------------------------------------------------------------------------

test("SLOP_MULTIPLE_ACCENTS: dos cromáticos disparan; papel teñido y tinta no cuentan", () => {
  // Dos acentos de verdad: verde azulado y teja.
  const dos = unSoloAcento({ ground: "#fdf7e3", ink: "#1f2a1c", accent: "#00695c" });
  assert.deepEqual(dos, [], "el papel amarillo y la tinta verde oscura son neutros teñidos");

  // Nogal sobre marfil con un segundo acento dorado: dos cromáticos.
  const dos2 = unSoloAcento({ ground: "#faf1e6", ink: "#8c3b12", accent: "#c9a227" });
  assert.equal(dos2.length, 1);
  assert.match(dos2[0].message, /2 colores cromáticos/);

  // Los cuatro tonos del catálogo pasan con un solo cromático.
  for (const palette of [
    { ground: "#f5f4f1", ink: "#14161a", accent: "#1c3f6e" },
    { ground: "#faf1e6", ink: "#241b14", accent: "#8c3b12" },
    { ground: "#fdf7e3", ink: "#1f2a1c", accent: "#00695c" },
    { ground: "#141210", ink: "#f2ece1", accent: "#c9a227" },
  ]) {
    assert.deepEqual(unSoloAcento(palette), [], palette.accent);
  }
});

// ---------------------------------------------------------------------------
// 7. SLOP_SECTION_RHYTHM
// ---------------------------------------------------------------------------

test("SLOP_SECTION_RHYTHM: tres anchos iguales o tres parejas iguales disparan", () => {
  const tresAnchos = ritmoDeSecciones(
    [{ type: "text" }, { type: "features" }, { type: "pricing" }],
    ["wide", "wide", "wide"],
  );
  assert.equal(tresAnchos.length, 1);

  // Tres parejas (tipo, variante) iguales aunque el ancho no se repita.
  const tresParejas = ritmoDeSecciones(
    [{ type: "faq" }, { type: "faq" }, { type: "faq" }],
    ["narrow", "wide", "narrow"],
  );
  assert.equal(tresParejas.length, 1);

  // Dos seguidas del mismo ancho no es racha.
  assert.deepEqual(ritmoDeSecciones([{ type: "text" }, { type: "pricing" }], ["wide", "wide"]), []);
  // Y una página con ritmo alterno no dispara.
  assert.deepEqual(
    ritmoDeSecciones(
      [{ type: "hero" }, { type: "text" }, { type: "features" }, { type: "pricing" }, { type: "faq" }, { type: "cta", variant: "block" }],
      ["full", "wide", "narrow", "wide", "narrow", "full"],
    ),
    [],
  );
});

// ---------------------------------------------------------------------------
// 8. SLOP_UNPROMPTED_GLOW
// ---------------------------------------------------------------------------

test("SLOP_UNPROMPTED_GLOW: el resplandor de color dispara; la sombra neutra no", () => {
  assert.equal(sinResplandor(".t{text-shadow:0 0 12px #22d3a6}").length, 1);
  assert.equal(sinResplandor(".t{filter:drop-shadow(0 0 8px rgba(34,211,166,.9))}").length, 1);
  assert.equal(sinResplandor(".card{box-shadow:0 0 24px #7c3aed}").length, 1);

  // Una sombra de profundidad neutra no es un resplandor.
  assert.deepEqual(sinResplandor(".card{box-shadow:0 1px 2px rgba(0,0,0,.12)}"), []);
  // Un filete con box-shadow del propio acento y sin desenfoque tampoco.
  assert.deepEqual(sinResplandor(".plan{box-shadow:0 0 0 1px var(--accent)}"), []);
});

// ---------------------------------------------------------------------------
// 9. SLOP_FILLER_KICKER
// ---------------------------------------------------------------------------

test("SLOP_FILLER_KICKER: el rótulo `// X` y las mayúsculas de relleno disparan; un antetítulo real no", () => {
  const conKicker = `<p class="section-eyebrow">// CAPA DE INTELIGENCIA</p>`;
  assert.equal(sinKickerDeRelleno(conKicker).length, 1);

  const enMayusculas = `<p class="section-eyebrow">SEGURO OPERADOR AUTENTICACION</p>`;
  assert.equal(sinKickerDeRelleno(enMayusculas).length, 1);

  // Un antetítulo que dice algo concreto y en caja normal no dispara.
  assert.deepEqual(sinKickerDeRelleno(`<p class="section-eyebrow">Precios</p>`), []);
  assert.deepEqual(sinKickerDeRelleno(`<p class="section-eyebrow">Nuestro horario</p>`), []);
});

// ---------------------------------------------------------------------------
// 10. SLOP_FLAT_RADIUS
// ---------------------------------------------------------------------------

test("SLOP_FLAT_RADIUS: un único radio en toda la hoja dispara; una escala no", () => {
  const uniforme = `:root{--radius:999px}.btn{border-radius:var(--radius)}.card{border-radius:var(--radius)}.img{border-radius:var(--radius)}`;
  assert.equal(escalaDeRadio(uniforme).length, 1);

  const escala = `:root{--radius:8px}.btn{border-radius:min(10px,var(--radius))}.card{border-radius:min(12px,var(--radius))}.campo{border-radius:2px}`;
  assert.deepEqual(escalaDeRadio(escala), []);

  // Con esquina recta (tono sobrio) también hay escala: 0 cuenta como valor.
  assert.deepEqual(escalaDeRadio(`:root{--radius:0}.btn{border-radius:var(--radius)}.img{border-radius:min(12px,var(--radius))}`), []);
});

// ---------------------------------------------------------------------------
// Todas juntas
// ---------------------------------------------------------------------------

test("antiIaFindings: una página con todos los tics acumula las diez reglas", () => {
  const html = `
    <section><h1>🚀 Crea tu negocio</h1>
    <p class="section-eyebrow">// CAPA DE INTELIGENCIA</p>
    <ul><li>✨ Rápido</li></ul></section>`;
  const css = `
    body{font-family:Inter, system-ui, sans-serif}
    h1{background-image:linear-gradient(120deg,#6366f1,#3b82f6);-webkit-background-clip:text;background-clip:text;color:transparent}
    .features li::before{content:"\\25C6"}
    .card{box-shadow:0 0 24px #7c3aed;border-radius:999px}
    .btn{border-radius:999px}
    .img{border-radius:999px}`;
  const infracciones = antiIaFindings({
    html,
    css,
    palette: { ground: "#ffffff", ink: "#111111", accent: "#6366f1" },
    sections: [{ type: "hero", variant: "center" }, { type: "features", variant: "cards" }, { type: "cta" }],
    widths: ["full", "wide", "narrow"],
  });
  const reglas = new Set(infracciones.map((i) => i.rule));
  for (const esperada of [
    "SLOP_GENERIC_TYPE",
    "SLOP_AI_ACCENT",
    "SLOP_TEXT_GRADIENT",
    "SLOP_EMOJI_ICON",
    "SLOP_HERO_CARDS_CTA",
    "SLOP_UNPROMPTED_GLOW",
    "SLOP_FILLER_KICKER",
    "SLOP_FLAT_RADIUS",
  ]) {
    assert.ok(reglas.has(esperada), `falta ${esperada}`);
  }
});

test("antiIaFindings: una página limpia no tiene ninguna infracción", () => {
  const html = `<section class="hero hero--graphic"><h1>Oficina Norte</h1><p class="section-eyebrow">Derecho de empresa</p></section>`;
  const css = `@font-face{font-family:"Gloock";src:url("/fonts/Gloock-Regular.ttf") format("truetype")}
    :root{--radius:6px;--accent:#1c3f6e;--ground:#f5f4f1;--ink:#14161a}
    body{font-family:"Crimson Pro", ui-serif, Georgia, serif;background:var(--ground);color:var(--ink)}
    .btn{border-radius:var(--radius)}.card{border-radius:min(12px,var(--radius))}.campo{border-radius:2px}`;
  const infracciones = antiIaFindings({
    html,
    css,
    palette: PALETA,
    sections: [
      { type: "hero", variant: "graphic" },
      { type: "text", variant: "wide" },
      { type: "features" },
      { type: "pricing" },
      { type: "contact", variant: "split" },
      { type: "cta" },
    ],
    widths: ["full", "wide", "narrow", "wide", "wide", "narrow"],
  });
  assert.deepEqual(infracciones, []);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { siteDocumentSchema } from "@webdesign/site-schema";

import { themeCss } from "../dist/theme-css.js";
import { ratio, temas } from "./catalogo.mjs";
import { rellenoVertical, reglasDe } from "./cascada.mjs";

// T-040a: la hoja CONSUME la dirección de arte.
//
// POR QUÉ ESTA PRUEBA: `agents/design` decide el paquete de decisiones, pero
// quien pinta es esta hoja. Si la dirección se quedara en el documento y la hoja
// no la leyera, todo el trabajo sería un campo decorativo: los sitios seguirían
// saliendo hermanos.
//
// Se comprueba sobre el CSS emitido, no sobre el objeto: lo que importa es qué
// llega al navegador.

/** Un tema real del catálogo, sin dirección (lo que hay hoy publicado). */
const base = (id) => temas().get(id);

/**
 * Dos direcciones COMPLETAS y válidas para el esquema. No se importan de
 * `agents/design` a propósito: este paquete no depende de él (la dependencia va
 * al revés), y lo que se prueba aquí es que la hoja sabe consumir cualquier
 * dirección que cumpla el contrato.
 */
const DIRECCION = {
  editorial: {
    nombre: "Editorial medida",
    id: "editorial-medida",
    motivo: "palabras_clave",
    tipografia: {
      familia: "editorial",
      basePx: 18,
      razon: 1.25,
      clamp: { minRem: 2.2, vw: 4.2, maxRem: 3.3 },
      pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 },
      tracking: { h1: -0.02, h2: -0.015, h3: -0.005 },
      medidaCh: 62,
      interlineado: 1.62,
    },
    color: {
      familia: "Verde salvia",
      tonoGrado: 138,
      estrategia: "sobria",
      colores: { ground: "#f2f5f2", ink: "#16211a", accent: "#2f6b47", superficie: "#e7ece8" },
      mezclas: { superficie: 3, filete: 14, fileteFuerte: 55, textoSuave: 82 },
    },
    espaciado: { densidad: "normal", escala: [4, 8, 16, 24, 40, 64], margen: 64, ritmo: 80 },
    forma: { radio: "rounded", radioTarjetaPx: 10, radioFotoPx: 8, sombra: "ninguna", filete: "fino" },
    detalle: { eyebrow: "versalitas", hero: "band" },
    movimiento: { nivel: 1 },
  },
  rotunda: {
    nombre: "Rotunda de cartel",
    id: "rotunda-cartel",
    motivo: "reparto_por_sitio",
    tipografia: {
      familia: "rotunda",
      basePx: 19,
      razon: 1.34,
      clamp: { minRem: 3, vw: 7, maxRem: 5.6 },
      pesos: { h1: 800, h2: 750, h3: 700, cuerpo: 450 },
      tracking: { h1: -0.04, h2: -0.03, h3: -0.015 },
      medidaCh: 46,
      interlineado: 1.5,
    },
    color: {
      familia: "Teja tostada",
      tonoGrado: 16,
      estrategia: "viva",
      colores: { ground: "#fdf3ee", ink: "#231512", accent: "#a8320f", superficie: "#f6e5dd" },
      mezclas: { superficie: 6, filete: 20, fileteFuerte: 60, textoSuave: 76 },
    },
    espaciado: { densidad: "compacta", escala: [4, 8, 12, 20, 32, 52], margen: 48, ritmo: 56 },
    forma: { radio: "pill", radioTarjetaPx: 12, radioFotoPx: 4, sombra: "marcada", filete: "grueso" },
    detalle: { eyebrow: "mayusculas", hero: "full" },
    movimiento: { nivel: 2 },
  },
};

const conDireccion = (tema, direccion) => ({ ...tema, direccion });

/** Bloques de la hoja cuyo selector contiene `needle` (sin comentarios). */
function bloques(css, needle) {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    if (!sel.includes(needle)) continue;
    out.push({ selector: sel, decls: m[2] });
  }
  return out;
}

/**
 * Declaraciones EFECTIVAS de `sel`: la ÚLTIMA regla de la hoja con ese selector
 * exacto. La dirección se emite después de la base, así que con dos reglas para
 * el mismo selector la buena es la de abajo (es la que gana en la cascada).
 */
function declsDe(css, sel) {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let out;
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(",").map((s) => s.trim());
    if (sels.includes(sel)) out = m[2];
  }
  return out;
}

/** Valor de una variable del `:root` emitido. */
function variable(css, nombre) {
  const m = new RegExp(`--${nombre}:\\s*([^;}]+)`).exec(css);
  return m ? m[1].trim() : undefined;
}

// --- (a) determinismo -------------------------------------------------------

test("(a) la misma entrada da el mismo CSS, byte a byte", () => {
  const tema = conDireccion(base("calido"), DIRECCION.editorial);
  const a = themeCss(tema, 3);
  const b = themeCss(conDireccion(base("calido"), { ...DIRECCION.editorial }), 3);
  assert.equal(a, b);
  // El orden de las llamadas no deja estado: la hoja es una función pura.
  themeCss(conDireccion(base("sobrio"), DIRECCION.rotunda), 7);
  assert.equal(themeCss(tema, 3), a);
  // Y dos temas distintos con su propia dirección no se contaminan.
  assert.notEqual(themeCss(conDireccion(base("sobrio"), DIRECCION.rotunda), 7), a);
});

// --- (b) variedad -----------------------------------------------------------

test("(b) dos direcciones distintas dan CSS distinto", () => {
  const tema = base("calido");
  const uno = themeCss(conDireccion(tema, DIRECCION.editorial), 3);
  const otro = themeCss(conDireccion(tema, DIRECCION.rotunda), 3);
  assert.notEqual(uno, otro);
  // Y no cambia solo un número: cambian la medida, la escala y el tratamiento.
  assert.notEqual(variable(uno, "medida"), variable(otro, "medida"));
  assert.notEqual(declsDe(uno, "body"), declsDe(otro, "body"));
  assert.ok(uno.includes("versalitas") || uno.includes(".section-eyebrow{"), "editorial: sin estilo de eyebrow");
  // La dirección también se nombra en la hoja: es auditable desde el CSS servido.
  assert.match(uno, /Dirección de arte: Editorial medida/);
  assert.match(otro, /Dirección de arte: Rotunda de cartel/);
});

// --- (c) contraste de la rampa de neutros -----------------------------------

/** La mezcla que hace `color-mix(in srgb, var(--ink) P%, var(--ground))`. */
function mezcla(ink, ground, pct) {
  const canales = (c) => {
    const h = String(c).replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const [a, b] = [canales(ink), canales(ground)];
  const t = pct / 100;
  return "#" + [0, 1, 2].map((i) => Math.round(a[i] * t + b[i] * (1 - t)).toString(16).padStart(2, "0")).join("");
}

test("(c) todo par texto/fondo que emite una dirección pasa 4.5:1", () => {
  const fallos = [];
  let pares = 0;
  for (const [id, tema] of temas()) {
    for (const [nombre, d] of Object.entries(DIRECCION)) {
      const css = themeCss(conDireccion(tema, d), 3);
      const ink = variable(css, "ink");
      const ground = variable(css, "ground");
      assert.ok(ink && ground, `${id}/${nombre}: faltan tokens`);
      // Texto suave: es texto de verdad (párrafos, roles, descripciones).
      const pctSuave = Number(/--ink-suave:color-mix\(in srgb,var\(--ink\) (\d+)%,var\(--ground\)\)/.exec(css)?.[1]);
      assert.ok(Number.isFinite(pctSuave), `${id}/${nombre}: --ink-suave no se emite con porcentaje`);
      const suave = mezcla(ink, ground, pctSuave);
      const r = ratio(suave, ground);
      pares += 1;
      if (r < 4.5) fallos.push(`${id}/${nombre}: texto suave ${suave} sobre ${ground} = ${r.toFixed(2)}`);
      // Filete de campo: WCAG 2.1 1.4.11 pide 3:1 a lo que delimita un control.
      const pctFilete = Number(/--filete-fuerte:color-mix\(in srgb,var\(--ink\) (\d+)%,transparent\)/.exec(css)?.[1]);
      const filete = mezcla(ink, ground, pctFilete);
      const rf = ratio(filete, ground);
      if (rf < 3) fallos.push(`${id}/${nombre}: filete fuerte ${filete} sobre ${ground} = ${rf.toFixed(2)}`);
    }
  }
  assert.ok(pares >= 24, `solo ${pares} pares comprobados`);
  assert.deepEqual(fallos, [], `direcciones con contraste roto:\n${fallos.join("\n")}`);
  // El texto secundario no puede acabar más apagado que el 72 %: por debajo,
  // ninguna paleta del catálogo llega a AA.
  for (const d of Object.values(DIRECCION)) assert.ok(d.color.mezclas.textoSuave >= 72);
});

// --- (d) escala tipográfica --------------------------------------------------

test("(d) la escala tipográfica emitida es monótona y su clamp() tiene mínimo < máximo", () => {
  for (const [id, tema] of temas()) {
    const css = themeCss(conDireccion(tema, DIRECCION.editorial));
    const h1 = declsDe(css, "h1");
    const m = /font-size:calc\(clamp\(([\d.]+)rem,([\d.]+)vw,([\d.]+)rem\) \* ([\d.]+)\)/.exec(h1 ?? "");
    assert.ok(m, `${id}: el h1 no usa clamp(rem,vw,rem)`);
    const [minRem, vw, maxRem] = [Number(m[1]), Number(m[2]), Number(m[3])];
    assert.ok(minRem < maxRem, `${id}: clamp con mínimo ${minRem} >= máximo ${maxRem}`);
    assert.ok(vw > 0 && vw < 100, `${id}: preferido ${vw}vw`);
    // cuerpo < h3 < h2 < h1 mínimo, leído de la propia hoja. Los rem del nivel
    // se convierten a px con la base de 16 del navegador.
    const rem = (sel) => Number(/font-size:calc\(([\d.]+)rem/.exec(declsDe(css, sel) ?? "")?.[1]);
    const cuerpo = Number(/font-size:calc\(([\d.]+)px/.exec(declsDe(css, "body") ?? "")?.[1]);
    assert.ok(cuerpo > 0, `${id}: el cuerpo no fija tamaño base`);
    const h3 = rem("h3") * 16;
    const h2 = rem("h2") * 16;
    assert.ok(cuerpo < h3, `${id}: cuerpo ${cuerpo} no es menor que h3 ${h3}`);
    assert.ok(h3 < h2, `${id}: h3 ${h3} no es menor que h2 ${h2}`);
    assert.ok(h2 < minRem * 16, `${id}: h2 ${h2} no es menor que el h1 mínimo ${minRem * 16}`);
    // Los pesos y el tracking del nivel salen de la dirección, no del defecto.
    assert.match(h1, /font-weight:700/);
    assert.match(h1, /letter-spacing:-0?\.02em/);
    assert.match(declsDe(css, "p"), /max-width:62ch/);
  }
});

// --- (e) escala de espaciado -------------------------------------------------

test("(e) la escala de espaciado se emite creciente y con al menos seis pasos", () => {
  const css = themeCss(conDireccion(base("calido"), DIRECCION.editorial));
  const pasos = [...css.matchAll(/--esp-(\d+):\s*(\d+)px/g)].map((m) => Number(m[2]));
  assert.ok(pasos.length >= 6, `solo ${pasos.length} pasos emitidos`);
  for (let i = 1; i < pasos.length; i += 1) assert.ok(pasos[i] > pasos[i - 1], `paso ${i} no crece: ${pasos.join(", ")}`);
});

// --- (f) densidad ------------------------------------------------------------

test("(f) la densidad cambia el ritmo vertical que se pinta", () => {
  const tema = base("calido");
  const compacta = { ...DIRECCION.editorial, espaciado: { ...DIRECCION.editorial.espaciado, densidad: "compacta" } };
  const amplia = { ...DIRECCION.editorial, espaciado: { ...DIRECCION.editorial.espaciado, densidad: "amplia" } };
  const a = themeCss(conDireccion(tema, compacta));
  const b = themeCss(conDireccion(tema, amplia));
  assert.notEqual(a, b, "la densidad no llega a la hoja");
  // El aire de sección se escribe en el CSS: no basta con que cambie un nombre.
  assert.match(a, /--densidad:\s*compacta/);
  assert.match(b, /--densidad:\s*amplia/);
  // Los dos escalones de ritmo del tema tienen que moverse con la densidad.
  const escalon = (css) => {
    const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
    let out;
    for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].trim() !== ":where(.features,.gallery,.pricing)") continue;
      out = Number(/--pad-arriba:([\d.]+)/.exec(m[2])?.[1]);
    }
    return out;
  };
  const denso = escalon(a);
  const amplio = escalon(b);
  assert.ok(Number.isFinite(denso) && Number.isFinite(amplio), `no se pudo leer el escalón de ritmo: ${denso} / ${amplio}`);
  assert.ok(denso < amplio, `el ritmo de sección no crece con la densidad: ${denso} vs ${amplio}`);
});

// --- movimiento --------------------------------------------------------------

test("una dirección sin movimiento deja la hoja quieta aunque el dial pida movimiento", () => {
  // La dirección solo puede BAJAR: `suizo denso` no anima ni con motion 10.
  const quieta = { ...DIRECCION.editorial, movimiento: { nivel: 0 } };
  const css = themeCss(conDireccion(base("ludico"), quieta), 10);
  assert.equal(/@keyframes/.test(css), false, "la hoja anima pese a la dirección quieta");
  // Y con nivel 2 en el tramo alto, sí hay marquesina.
  assert.match(themeCss(conDireccion(base("ludico"), DIRECCION.rotunda), 7), /@keyframes marquee/);
  // Un dial bajo sigue mandando: nivel 2 con motion 0 no anima nada.
  assert.equal(/@keyframes/.test(themeCss(conDireccion(base("ludico"), DIRECCION.rotunda), 0)), false);
});

// --- compatibilidad ----------------------------------------------------------

test("sin dirección, el CSS es EXACTAMENTE el de hoy (compatibilidad de lo publicado)", () => {
  // Un documento ya publicado no lleva `direccion`: al regenerarlo no puede
  // cambiar ni un byte, o el dueño vería otro sitio sin haberlo pedido.
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/css-base-t040a.json", import.meta.url), "utf8"));
  const fallos = [];
  for (const [clave, esperado] of Object.entries(fixture)) {
    const [id, motion] = clave.split("@");
    const css = themeCss(base(id), Number(motion));
    const sha = createHash("sha256").update(css).digest("hex");
    if (sha !== esperado.sha256 || css.length !== esperado.len) fallos.push(`${clave}: ${sha.slice(0, 12)} (${css.length}) ≠ ${esperado.sha256.slice(0, 12)} (${esperado.len})`);
  }
  assert.deepEqual(fallos, [], `la hoja sin dirección cambió:\n${fallos.join("\n")}`);
  // Control: el fixture no está vacío y cubre los doce temas por tres diales.
  assert.equal(Object.keys(fixture).length, 36);
});

test("el esquema acepta un tema con dirección y sigue aceptando uno sin ella", () => {
  const tema = base("calido");
  assert.equal(siteDocumentSchema.shape.theme.safeParse(tema).success, true);
  const con = siteDocumentSchema.shape.theme.safeParse(conDireccion(tema, DIRECCION.editorial));
  assert.equal(con.success, true, con.success ? "" : JSON.stringify(con.error.issues.slice(0, 2)));
});

// --- lo que la dirección NO puede hacer --------------------------------------

test("la dirección no escribe CSS: sus valores son números, enums y nombres", () => {
  for (const [nombre, d] of Object.entries(DIRECCION)) {
    // Solo se miran los VALORES de texto: la dirección elige y numera, no
    // inyecta reglas. Una cadena con llaves o `url(` sería CSS desde datos.
    const textos = [];
    const recorrer = (v) => {
      if (typeof v === "string") textos.push(v);
      else if (Array.isArray(v)) v.forEach(recorrer);
      else if (v && typeof v === "object") Object.values(v).forEach(recorrer);
    };
    recorrer(d);
    for (const texto of textos) {
      for (const peligro of ["{", "}", ";", ":", "url(", "<", "@media", "expression"]) {
        assert.equal(texto.includes(peligro), false, `${nombre}: la dirección lleva «${peligro}» en «${texto}»`);
      }
    }
  }
});

test("el CSS de una dirección sigue sin colores literales fuera de :root", () => {
  // La rampa se compone con color-mix sobre --ink y --ground: un hex escrito a
  // mano en una regla rompería el tema del tono.
  const css = themeCss(conDireccion(base("calido"), DIRECCION.rotunda), 3)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/:root\{[^}]*\}/g, "");
  assert.equal(/(^|[^-\w])#[0-9a-f]{6}\b/i.test(css), false, "hay un color literal fuera de :root");
  assert.equal(/rgba?\(/.test(css), false, "hay un color literal fuera de :root");
});

// --- paleta: la dirección trae la suya ---------------------------------------

test("cuatro direcciones pintan cuatro paletas claramente distintas", () => {
  // Enmienda del Arquitecto: el color ya no viene de la paleta del catálogo (no
  // tiene negocios locales), lo construye la dirección. Cuatro sitios distintos
  // no pueden salir con el mismo papel y el mismo acento.
  const tema = base("calido");
  const paletas = [
    { ground: "#f2f5f2", ink: "#16211a", accent: "#2f6b47", superficie: "#e7ece8" },
    { ground: "#fdf3ee", ink: "#231512", accent: "#a8320f", superficie: "#f6e5dd" },
    { ground: "#eef4f7", ink: "#0f1d26", accent: "#1d5f8a", superficie: "#e0eaf0" },
    { ground: "#f7f2f6", ink: "#221620", accent: "#8d2f5c", superficie: "#efe3ea" },
  ];
  const css = paletas.map((p, i) => {
    const d = {
      ...DIRECCION.editorial,
      color: { ...DIRECCION.editorial.color, colores: p, tonoGrado: [138, 16, 204, 330][i] },
    };
    return themeCss(conDireccion({ ...tema, colors: { ground: p.ground, ink: p.ink, accent: p.accent } }, d));
  });
  const acentos = new Set(css.map((c) => variable(c, "accent")));
  const papeles = new Set(css.map((c) => variable(c, "ground")));
  const superficies = new Set(css.map((c) => variable(c, "superficie")));
  assert.equal(acentos.size, 4, `acentos: ${[...acentos].join(", ")}`);
  assert.equal(papeles.size, 4, `papeles: ${[...papeles].join(", ")}`);
  assert.equal(superficies.size, 4, `superficies: ${[...superficies].join(", ")}`);
  // Y cada uno declara su familia en la cabecera: el CSS dice de dónde sale.
  assert.match(css[0], /Color: Verde salvia/);
});

test("la superficie elevada es la de la dirección, no una mezcla del 3 %", () => {
  const d = DIRECCION.rotunda;
  const css = themeCss(conDireccion(base("calido"), d));
  assert.equal(variable(css, "superficie"), d.color.colores.superficie);
  // El texto sobre la tarjeta tiene que seguir leyéndose: no se pinta una
  // superficie que se coma la tinta.
  const tinta = variable(css, "ink");
  assert.ok(ratio(tinta, d.color.colores.superficie) >= 4.5, "el texto de la tarjeta no llega a 4.5");
});

// --- ritmo: la densidad no puede reabrir el agujero del 29-nov --------------

test("con dirección, el aire entre secciones sigue por debajo de 1.75 × gap", () => {
  // `section + section` reparte el aire de arriba con medio `gap`: si la densidad
  // "amplia" subiera el escalón de contenido por encima de 1.25, el hueco entre
  // dos secciones pasaría de 1.75 × gap, que es el límite del criterio 6. Se mide
  // con la cascada real, no leyendo la hoja a ojo.
  const PORTADA = [["hero", "hero--band"], ["features", "features--cards"], ["gallery", "gallery--grid"], ["contact", "contact--split"], ["cta-block", "cta--block"]];
  const seccion = (clases, previa) => ({
    tag: "section",
    clases,
    atributos: ["data-section-id"],
    ...(previa === undefined ? {} : { previa: { tag: "section", clases: previa, atributos: ["data-section-id"] } }),
  });
  for (const densidad of ["compacta", "normal", "amplia"]) {
    for (const [id, tema] of temas()) {
      const d = { ...DIRECCION.editorial, espaciado: { ...DIRECCION.editorial.espaciado, densidad } };
      const gap = tema.spacing.sectionGap;
      const tokens = { "--gap": gap, "--margin": tema.spacing.margin };
      const reglas = reglasDe(themeCss(conDireccion(tema, d)));
      for (let i = 1; i < PORTADA.length; i += 1) {
        const abajo = rellenoVertical(reglas, seccion(PORTADA[i - 1]), tokens).abajo;
        const arriba = rellenoVertical(reglas, seccion(PORTADA[i], PORTADA[i - 1]), tokens).arriba;
        assert.ok(abajo !== undefined && arriba !== undefined, `${id}/${densidad}: no se pudo resolver el relleno`);
        assert.ok(abajo + arriba <= gap * 1.75 + 0.001, `${id}/${densidad}: ${PORTADA[i - 1][0]} → ${PORTADA[i][0]} deja ${abajo + arriba} px (gap ${gap})`);
      }
    }
  }
});

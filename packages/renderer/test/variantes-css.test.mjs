import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { themeCss } from "../dist/index.js";

// CADA VARIANTE QUE UN PRESET DECLARA TIENE QUE PINTARSE.
//
// POR QUÉ ESTA PRUEBA EXISTE: tres veces seguidas se prometió una variante de
// sección y no se escribió su CSS —`text--wide`, `text--narrow`,
// `features--cards`, `contact--split` y `cta--block` llegaron a estar
// declaradas en las migraciones y en el HTML sin una sola regla detrás—. Las
// pruebas de entonces comprobaban que la clase llegaba al marcado, y eso no
// demuestra nada: la clase puede estar y no hacer nada. Las mutaciones que
// quitaban esas reglas dejaban la suite en verde.
//
// Aquí se cierra la clase entera de defecto: se leen las migraciones (lo que el
// catálogo PROMETE), se lee el CSS real (lo que el tema PINTA) y se exige que
// cada promesa tenga al menos tres declaraciones distintas de su variante por
// defecto, una de ellas estructural.

const MIGRACIONES = new URL("../../db/migrations/", import.meta.url);

/** El tema base sobre el que se genera la hoja; los tokens vienen del catálogo. */
const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

/**
 * Pares `(tipo de sección, variante)` que declaran las migraciones.
 *
 * Se leen 0025 y 0026 (más 0009, que trae las secciones originales) porque son
 * las que asignan variantes. `default` no cuenta: es la ausencia de variante y
 * se compara contra ella.
 */
function variantesDeclaradas() {
  const pares = new Set();
  // 0028 trae las 24 plantillas (base x tono): sus tuplas declaran variantes y
  // tienen el mismo derecho a que se les exija CSS que las de un preset.
  for (const fichero of ["0009_design_catalog.sql", "0025_design_art_direction.sql", "0026_preset_width_rhythm.sql", "0027_preset_nocturno.sql", "0028_design_templates.sql"]) {
    const sql = readFileSync(new URL(fichero, MIGRACIONES), "utf8");
    // Todas las listas de secciones del fichero: las de 0009 van en el INSERT y
    // las de 0025/0026 en un `sections = '[...]'`.
    for (const m of sql.matchAll(/'(\[\{"type"[\s\S]*?\])'/g)) {
      let secciones;
      try {
        secciones = JSON.parse(m[1]);
      } catch {
        continue;
      }
      if (!Array.isArray(secciones)) continue;
      for (const s of secciones) {
        if (s === null || typeof s !== "object") continue;
        const tipo = s.type;
        const variante = s.variant;
        if (typeof tipo !== "string" || typeof variante !== "string") continue;
        if (variante === "" || variante === "default") continue;
        pares.add(`${tipo}|${variante}`);
      }
    }
  }
  return pares;
}

/**
 * Las reglas de la hoja, ya sin comentarios.
 *
 * Los comentarios se quitan antes de parsear: el selector de cada regla viene
 * precedido por el comentario que la documenta, y si no se limpia, el selector
 * sale con el texto del comentario delante y nada casa.
 */
function reglasDeLaHoja() {
  const limpio = themeCss(TEMA).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const selector of m[1].split(",").map((s) => s.trim())) {
      if (selector === "") continue;
      out.push({ selector, decls: m[2] });
    }
  }
  return out;
}

/** Declaraciones `prop: valor` de un bloque, normalizadas. */
function declaraciones(decls) {
  const out = new Map();
  for (const trozo of decls.split(";")) {
    const i = trozo.indexOf(":");
    if (i < 0) continue;
    const prop = trozo.slice(0, i).trim();
    const valor = trozo.slice(i + 1).trim();
    if (prop === "" || valor === "") continue;
    out.set(prop, valor);
  }
  return out;
}

/**
 * ¿El selector es de la variante? Se busca `.<tipo>--<variante>` como clase
 * completa, en cualquier posición y con cualquier combinador detrás: vale tanto
 * `.text--narrow` como `.contact--split .lead-form` o `.hero--graphic h1`.
 */
function esDeVariante(selector, tipo, variante) {
  return new RegExp(`\\.${tipo}--${variante}(?![\\w-])`).test(selector);
}

/**
 * ¿El selector aplica a la sección por defecto (sin variante)?
 *
 * `.text`, `.text:has(h2)` y `.text > p` sí; `.text--wide` no. Se excluye
 * cualquier clase con sufijo `--`.
 */
function esPorDefecto(selector, tipo) {
  const re = new RegExp(`\\.${tipo}(?![\\w-])`);
  if (!re.test(selector)) return false;
  return !new RegExp(`\\.${tipo}--[\\w-]`).test(selector);
}

/**
 * Propiedades que cambian la ESTRUCTURA de la sección, no un adorno.
 *
 * Además de las de la lista original (columnas, ancho, relleno, fondo, tamaño de
 * letra, dirección y radio) cuentan la alineación y el reparto: un héroe
 * centrado frente a uno alineado a la izquierda es otra composición aunque solo
 * cambie `text-align` y `align-items`.
 */
const ESTRUCTURALES = [
  "grid-template-columns",
  "max-width",
  "padding",
  "padding-inline",
  "padding-left",
  "background",
  "background-color",
  "font-size",
  "flex-direction",
  "border-radius",
  "text-align",
  "align-items",
];

/**
 * Variantes que el catálogo declara para NOMBRAR el comportamiento por defecto.
 *
 * `gallery--grid` es la rejilla uniforme, que es justo lo que ya pinta `.gallery`
 * sin variante. Existe para que el preset diga en voz alta qué quiere en vez de
 * depender de un detalle ajeno, así que se compara con su base: coincide, y no
 * se le exige tres diferencias. Está en una lista explícita para que añadir otra
 * excepción no sea gratis.
 */
const EQUIVALENTES_AL_DEFECTO = new Set(["gallery|grid"]);

/**
 * Declaraciones de la variante que NO están (o son distintas) en su variante
 * por defecto, medidas sobre el MISMO selector relativo.
 *
 * La comparación es por «misma parte del selector»: `.text--wide p` se compara
 * con `.text p`, no con `.text` a secas. Si no hay equivalente por defecto, sus
 * declaraciones cuentan como propias.
 */
function diferencias(tipo, variante, reglas) {
  const propias = reglas.filter((r) => esDeVariante(r.selector, tipo, variante));
  const base = reglas.filter((r) => esPorDefecto(r.selector, tipo));

  /** El resto del selector tras la clase de variante (` p`, ` ul`, vacío…). */
  const resto = (selector, clase) => {
    const i = selector.indexOf(clase);
    return selector.slice(i + clase.length).replace(/^::?[\w-]+/, "");
  };

  const distintas = [];
  for (const regla of propias) {
    const clase = `.${tipo}--${variante}`;
    const cola = resto(regla.selector, clase);
    // Reglas por defecto del mismo tipo y con la misma cola, en cualquier orden
    // de clases del selector.
    const equivalentes = base.filter((r) => {
      const sinTipo = r.selector.replace(new RegExp(`\\.${tipo}(?![\\w-])`), "");
      return sinTipo.replace(/\s+/g, " ").trim() === cola.replace(/\s+/g, " ").trim();
    });
    const valoresBase = new Map();
    for (const eq of equivalentes) {
      for (const [p, v] of declaraciones(eq.decls)) valoresBase.set(p, v);
    }
    for (const [prop, valor] of declaraciones(regla.decls)) {
      if (valoresBase.get(prop) !== valor) distintas.push({ prop, valor, selector: regla.selector });
    }
  }
  return distintas;
}

// ---------------------------------------------------------------------------
// 1. La prueba que cierra la clase entera de defecto
// ---------------------------------------------------------------------------

test("toda variante declarada en el catálogo tiene CSS propio y estructural", () => {
  const pares = variantesDeclaradas();
  // Control: si el lector de migraciones se rompe, la prueba pasaría siempre.
  assert.ok(pares.size >= 12, `solo se leyeron ${pares.size} variantes declaradas: revisa el lector`);

  const reglas = reglasDeLaHoja();
  const fallos = [];
  for (const par of pares) {
    const [tipo, variante] = par.split("|");
    const propias = reglas.filter((r) => esDeVariante(r.selector, tipo, variante));
    if (propias.length === 0) {
      fallos.push(`${tipo}--${variante}: el catálogo la declara y no hay NINGUNA regla en el CSS`);
      continue;
    }
    if (EQUIVALENTES_AL_DEFECTO.has(par)) continue;
    const distintas = diferencias(tipo, variante, reglas);
    const props = new Set(distintas.map((d) => d.prop));
    if (distintas.length < 3) {
      fallos.push(`${tipo}--${variante}: solo ${distintas.length} declaración(es) distinta(s) de la variante por defecto (${[...props].join(", ") || "ninguna"})`);
      continue;
    }
    const estructural = ESTRUCTURALES.filter((p) => props.has(p));
    if (estructural.length === 0) {
      fallos.push(`${tipo}--${variante}: cambia ${[...props].join(", ")}, pero ninguna es estructural (${ESTRUCTURALES.join(", ")})`);
    }
  }
  assert.deepEqual(fallos, [], `variantes declaradas sin CSS que las pinte:\n${fallos.join("\n")}`);
});

test("el lector de diferencias distingue de verdad (control positivo)", () => {
  // Sin este control, un `diferencias()` que devolviera siempre tres cosas
  // pasaría la prueba anterior sin comprobar nada.
  const reglas = [
    { selector: ".ejemplo", decls: "max-width:60ch;padding:0" },
    { selector: ".ejemplo--ancha", decls: "max-width:none;padding:2rem;background:red;font-size:2rem" },
  ];
  const d = diferencias("ejemplo", "ancha", reglas);
  assert.ok(d.length >= 3, `se esperaban tres diferencias, hay ${d.length}`);
  assert.ok(d.some((x) => x.prop === "max-width" && x.valor === "none"), "max-width distinto cuenta");

  // Y una variante idéntica a su base NO tiene diferencias.
  const iguales = [
    { selector: ".otro", decls: "max-width:60ch;padding:0" },
    { selector: ".otro--igual", decls: "max-width:60ch;padding:0" },
  ];
  assert.deepEqual(diferencias("otro", "igual", iguales), []);
});

// ---------------------------------------------------------------------------
// 2. Comprobación inversa: variantes del CSS que nadie declara
// ---------------------------------------------------------------------------

test("aviso: variantes del CSS que el catálogo no usa", () => {
  // No es un fallo (puede haber variantes de reserva o para páginas futuras),
  // pero sí un resto que conviene ver: CSS que se mantiene sin que ningún
  // preset lo pida acaba acumulándose.
  const declaradas = variantesDeclaradas();
  const reglas = reglasDeLaHoja();
  const enCss = new Set();
  for (const { selector } of reglas) {
    for (const m of selector.matchAll(/\.([a-z]+)--([a-z][\w-]*)/g)) {
      enCss.add(`${m[1]}|${m[2]}`);
    }
  }
  // `hero--photo` no es una variante que declare el catálogo: la pone el
  // componente cuando hay imagen dentro del hero.
  // `contact|invertido` la produce la política de adaptación (formulario primero
  // cuando la portada no lleva foto), no la declara ninguna plantilla: la hoja
  // la pinta como clase hermana de `contact--split`, no como variante del catálogo.
  const exentas = new Set(["hero|photo", "contact|invertido"]);
  const sinUso = [...enCss].filter((p) => !declaradas.has(p) && !exentas.has(p)).sort();
  if (sinUso.length > 0) {
    console.log(`variantes del CSS sin preset que las declare: ${sinUso.join(", ")}`);
  }
  // La prueba no falla, pero deja constancia. Se afirma que el conjunto se
  // calculó: un lector roto devolvería vacío y no avisaría de nada.
  assert.ok(enCss.size > 0, "no se leyó ninguna variante del CSS");
});

// ---------------------------------------------------------------------------
// 3. contact--split en móvil
// ---------------------------------------------------------------------------

test("contact--split baja a una columna por debajo de 720 px", () => {
  const css = themeCss(TEMA);
  // La hoja tiene un bloque móvil; dentro tiene que estar la regla.
  // Los comentarios se quitan también aquí: el que documenta la regla quedaría
  // pegado al selector y la búsqueda no casaría.
  const movil = css.split("@media (max-width:719px){")[1]?.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(movil !== undefined, "no hay bloque móvil en la hoja");
  // Cada regla del bloque móvil se mira por separado: el selector y sus
  // declaraciones, emparejados. Juntarlas todas en un texto escondía cuál
  // declaraba qué.
  const reglasMovil = [...movil.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1], decls: m[2] }));
  const split = reglasMovil.filter((r) => /^\.contact--split\s*$/.test(r.selector.trim()));
  assert.ok(split.length > 0, "contact--split no tiene regla en el bloque móvil");
  assert.match(split.map((r) => r.decls).join(";"), /grid-template-columns:\s*1fr/, "en móvil tiene que ser una sola columna");

  // Y el formulario de dentro también, o seguiría en dos columnas de campos.
  const formulario = reglasMovil.filter((r) => /^\.contact--split \.lead-form\s*$/.test(r.selector.trim()));
  assert.ok(formulario.length > 0, "el formulario de dentro no baja a una columna");
  assert.match(formulario.map((r) => r.decls).join(";"), /grid-template-columns:\s*1fr/);
});

// ---------------------------------------------------------------------------
// 4. Teclado y rejillas apretadas en móvil (T-036)
// ---------------------------------------------------------------------------

test("la galería enfocable tiene foco visible", () => {
  // El contenedor lleva `tabindex="0"` (ver ui-components): sin regla de foco,
  // quien navega con teclado pulsa Tab y no ve dónde está. El foco se dibuja con
  // el acento del tema, no con el anillo del navegador, para no romper la paleta.
  const css = themeCss(TEMA).replace(/\/\*[\s\S]*?\*\//g, "");
  const regla = /\.gallery:focus-visible\{([^}]*)\}/.exec(css)?.[1];
  assert.ok(regla !== undefined, "falta .gallery:focus-visible");
  assert.match(regla, /outline:\s*3px solid var\(--accent\)/, "el foco se ve con el acento del tema");
  assert.match(regla, /outline-offset/, "y se separa del borde para no confundirse con el marco");
});

test("las cuatro rejillas bajan a una columna en móvil", () => {
  const css = themeCss(TEMA);
  const movil = css.split("@media (max-width:719px){")[1]?.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(movil !== undefined, "no hay bloque móvil");

  // Cada rejilla con su selector exacto y una sola columna.
  for (const selector of [".pricing", ".testimonials ul", ".metrics dl", ".gallery--mosaic"]) {
    const re = new RegExp(`${selector.replace(".", "\\.")}\\{([^}]*)\\}`);
    const decls = re.exec(movil)?.[1];
    assert.ok(decls !== undefined, `${selector} no tiene regla en móvil`);
    assert.match(decls, /grid-template-columns:\s*1fr/, `${selector} no baja a una columna`);
  }
});

test("la pieza grande del mosaico solo ocupa dos columnas desde 720 px", () => {
  const css = themeCss(TEMA);
  const movilInicio = css.indexOf("@media (max-width:719px){");
  const escritorioInicio = css.indexOf("@media (min-width:720px){");
  const movil = css.slice(movilInicio).replace(/\/\*[\s\S]*?\*\//g, "");
  const escritorio = css.slice(escritorioInicio, movilInicio).replace(/\/\*[\s\S]*?\*\//g, "");
  const general = css.slice(0, escritorioInicio).replace(/\/\*[\s\S]*?\*\//g, "");

  const span2 = /\.gallery--mosaic img:first-child\{[^}]*grid-column:span 2/;
  assert.match(escritorio, span2, "en escritorio la primera foto sí ocupa 2×2");
  assert.doesNotMatch(general, span2, "la regla general no puede pedir dos columnas siempre");
  // En móvil se deshace: una columna, una fila.
  assert.match(movil, /\.gallery--mosaic img:first-child\{[^}]*grid-column:span 1/, "en móvil el span se anula");
});

// ---------------------------------------------------------------------------
// 4. T-043a: las variantes de la sección de imagen
// ---------------------------------------------------------------------------
//
// Estas dos variantes no las declara ninguna migración todavía (las elige el
// planificador de la tarea), así que la prueba del catálogo no las exige. Se
// comprueban aquí porque una clase sin regla detrás es justo el defecto que esta
// prueba existe para cerrar: `image--sangre` tiene que quitar de verdad el
// margen lateral, y `image--mascara` tiene que traer la máscara, no solo el
// nombre.

/** Declaraciones de la primera regla con ese selector exacto. */
function declsDe(selector) {
  const reglas = reglasDeLaHoja().filter((r) => r.selector === selector);
  const out = new Map();
  for (const r of reglas) for (const [p, v] of declaraciones(r.decls)) out.set(p, v);
  return out;
}

test("image--sangre: la foto va a sangre, 3/2 y sin radio ni sombra", () => {
  const seccion = declsDe(".image.image--sangre");
  assert.ok(seccion.size > 0, "no hay regla para .image--sangre");
  assert.equal(seccion.get("max-width"), "none", "a sangre: sin el máximo de 1140 px de las secciones");
  assert.equal(seccion.get("margin-inline"), "0", "a sangre: sin margen lateral");
  assert.equal(seccion.get("padding-inline"), "0", "a sangre: sin relleno lateral");

  const foto = declsDe(".image.image--sangre img");
  assert.ok(foto.size > 0, "no hay regla para la foto de .image--sangre");
  assert.equal(foto.get("aspect-ratio"), "3/2", "la proporción es 3/2");
  assert.equal(foto.get("width"), "100%", "la foto ocupa el ancho completo");
  assert.equal(foto.get("border-radius"), "0", "sin radio");
  assert.equal(foto.get("box-shadow"), "none", "sin sombra");
});

test("image--mascara: la foto se disuelve por abajo y no lleva borde", () => {
  const foto = declsDe(".image.image--mascara img");
  assert.ok(foto.size > 0, "no hay regla para la foto de .image--mascara");
  const mascara = foto.get("mask-image") ?? "";
  assert.match(mascara, /linear-gradient\(/, "la máscara es un degradado");
  assert.match(mascara, /to bottom/, "el degradado baja: opaca arriba, transparente abajo");
  assert.match(mascara, /transparent\)?\s*$/, "abajo del todo no queda nada: transparent");
  assert.equal(foto.get("border-radius"), "0", "sin radio");
  assert.equal(foto.get("border"), "0", "sin borde");

  // La máscara solo toca su variante: la imagen por defecto sigue redondeada.
  assert.ok(declsDe(".image img").get("border-radius") !== "0", "la variante por defecto no pierde su radio");
});

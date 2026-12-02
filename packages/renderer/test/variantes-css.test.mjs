import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// DIST/ VIEJO: FALLO, NO VERDE.
//
// POR QUÉ ESTA PRUEBA EXISTE: todo lo de aquí abajo mide el CSS que sale de
// `dist/`, no de `src/`. Con `turbo run test` no hay problema (`test` depende de
// `build` en turbo.json), pero al ejecutar la suite suelta —`node --test
// test/variantes-css.test.mjs`— nadie compila antes, y la prueba puede quedarse
// en verde midiendo código que ya no existe. El verde falso es peor que el rojo.
//
// CONTRA QUÉ SE COMPARA: contra TODOS los fuentes de `src/`, no contra
// `theme-css.ts` a secas. Comparar solo contra uno dejaba pasar el caso real que
// esta guarda viene a evitar: se cambia la CSP en `src/index.ts`, no se compila y
// la suite mide un `dist/` con la CSP vieja, en verde. Los fuentes se descubren
// recorriendo el directorio, no con una lista escrita a mano: un `src/` nuevo
// (o uno que se parta en dos) queda cubierto sin tocar la prueba.
//
// POR QUÉ `mtime` Y NO OTRA COMPROBACIÓN: compilar dentro de la prueba sería
// correcto y carísimo (un `tsc` por corrida), y comparar contenidos contra
// `dist/` supone reimplementar el compilador. El `mtime` es la señal más barata
// que responde a «¿se editó algo después de compilar?». Sus dos puntos flacos se
// tratan aparte, sin convertirlos en rojo injustificado:
//   - `dist/` no existe (clon nuevo, `dist` ignorado): no se compara nada; el
//     mensaje dice «falta compilar», que es exactamente lo que pasa.
//   - `dist/` restaurado por la caché de turbo: las `mtime` dejan de ser
//     comparables entre sí, pero una entrada de caché solo se sirve si el hash
//     de los fuentes coincide, es decir, si el `dist/` ES el de esos fuentes.
//     Si aun así sale rojo, el remedio que pide el mensaje —un `build`— es
//     idempotente y barato; al revés, un verde falso publica CSS y HTML viejos.
// Con esa regla, el falso rojo cuesta un `pnpm build` y el falso verde, un sitio.
const DIST = new URL("../dist/index.js", import.meta.url);
const SRC = fileURLToPath(new URL("../src/", import.meta.url));

/**
 * El artefacto, cargado a mano.
 *
 * POR QUÉ NO UN `import` ESTÁTICO: con el import arriba, un `dist/` que no
 * existe rompe el fichero entero con `ERR_MODULE_NOT_FOUND`, y el corredor
 * escupe diez errores de resolución en vez de la frase que hace falta leer:
 * «falta compilar». Cargándolo aquí, ese caso sale como un fallo con mensaje.
 */
const build = existsSync(DIST) ? await import(DIST.href) : null;

function themeCss(tema) {
  if (build === null) {
    throw new Error(
      "falta compilar: packages/renderer/dist/index.js no existe y esta suite mide " +
        "justo ese artefacto. Ejecuta `pnpm --filter @webdesign/renderer build`.",
    );
  }
  return build.themeCss(tema);
}

/** Todos los fuentes de `src/`, recursivo y descubierto en tiempo de corrida. */
function fuentesDeSrc() {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) => join(entrada.parentPath, entrada.name));
}

test("dist/index.js no es más viejo que ningún fuente de src/", () => {
  assert.ok(
    build !== null,
    "falta compilar: packages/renderer/dist/index.js no existe y esta suite mide " +
      "justo ese artefacto. Ejecuta `pnpm --filter @webdesign/renderer build`.",
  );

  const fuentes = fuentesDeSrc().map((ruta) => ({ ruta, mtime: statSync(ruta).mtimeMs }));
  assert.ok(fuentes.length > 0, `no se encontró ningún fuente en ${SRC}: la guarda de frescura no puede comparar nada`);

  const masNuevo = fuentes.reduce((a, b) => (b.mtime > a.mtime ? b : a));
  const dist = statSync(DIST).mtimeMs;
  const nombre = masNuevo.ruta.slice(SRC.length);
  assert.ok(
    dist >= masNuevo.mtime,
    `dist/ está desactualizado: packages/renderer/src/${nombre} es más nuevo ` +
      "que packages/renderer/dist/index.js, así que esta suite mediría código viejo. " +
      "Ejecuta `pnpm --filter @webdesign/renderer build` antes de las pruebas.",
  );
});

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

// ---------------------------------------------------------------------------
// 5. features--cards contra el mosaico: la cascada decide, no el orden
// ---------------------------------------------------------------------------

/**
 * Contador de especificidad (a, b, c) de un selector.
 *
 * `a` = ids, `b` = clases + atributos + pseudoclases (incluidas `:not(...)`,
 * que suma lo de dentro), `c` = elementos. Un `:where(...)` cuenta cero, como
 * en el navegador.
 */
function especificidad(selector) {
  const sinWhere = selector.replace(/:where\([^)]*\)/g, "");
  const a = (sinWhere.match(/#[\w-]+/g) ?? []).length;
  const b = (sinWhere.match(/\.[\w-]+/g) ?? []).length
    + (sinWhere.match(/\[[^\]]*\]/g) ?? []).length
    + (sinWhere.match(/:(?!:)[\w-]+/g) ?? []).length;
  const c = (sinWhere.replace(/:not\([^)]*\)/g, "")
    .match(/(^|[\s>+~])[a-z][\w-]*/g) ?? []).length;
  return [a, b, c];
}

/** Compara dos especificidades: >0 si `x` gana a `y`. */
const cmp = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];

/**
 * Valor efectivo de `prop` para una pieza de `features`, resolviendo la
 * cascada de verdad entre las reglas de la hoja que pueden casar con ella.
 *
 * `clasesContenedor` son las clases del bloque (`features`, `features--cards`…)
 * y `pieza` una de "li", "li:first-child", "li:hover" o "li:first-child h3".
 * Una regla candidata casa si todas sus clases de contenedor estan presentes,
 * sus `:not(.x)` no excluyen ninguna y su cola tras el ` li` es exactamente la
 * pieza. Gana la de mayor especificidad; a igualdad, la mas tardia en la hoja.
 * Las reglas de dentro de `@media` se ignoran: se mide el escritorio, que es
 * donde se ve el defecto (en movil todo es una columna y el span da igual).
 */
function efectivo(clasesContenedor, pieza, prop, cssHoja) {
  // Se corta donde empiezan los bloques `@media`: aqui interesa el escritorio,
  // que es donde se ve el defecto (en movil todo es una columna y da igual).
  const css = cssHoja.replace(/\/\*[\s\S]*?\*\//g, "");
  const reglas = [];
  for (const m of css.slice(0, css.indexOf("@media")).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const sel of m[1].split(",").map((x) => x.trim())) {
      if (sel !== "") reglas.push({ selector: sel, decls: m[2] });
    }
  }
  const base = `.${clasesContenedor.join(".")}`;
  let mejor = null;
  reglas.forEach((r, i) => {
    const s = r.selector;
    // La pieza va al final: `^(.*) <pieza>$`. Anclar al final es lo que evita
    // confundir `--cards li` con el propio ` li` que separa contenedor y pieza.
    const m = new RegExp(`^(.*) ${pieza}$`).exec(s);
    if (!s.startsWith(".") || m === null) return;
    const contenedor = m[1];
    const pide = (contenedor.replace(/:not\([^)]*\)/g, "").match(/\.[\w-]+/g) ?? []).map((c) => c.slice(1));
    if (pide.some((c) => !clasesContenedor.includes(c))) return;
    const negadas = [...contenedor.matchAll(/:not\(\.([\w-]+)\)/g)].map((n) => n[1]);
    if (negadas.some((c) => clasesContenedor.includes(c))) return;
    const decls = declaraciones(r.decls);
    if (!decls.has(prop)) return;
    const e = especificidad(contenedor);
    if (mejor === null || cmp(e, mejor.e) >= 0) mejor = { e, valor: decls.get(prop), orden: i };
  });
  if (mejor === null) throw new Error(`${base} ${pieza}: ninguna regla declara ${prop}`);
  return mejor.valor;
}

/** Hoja con dirección de arte: es la que repinta fondo y filete de las tarjetas. */
function hojaConDireccion() {
  return themeCss({
    ...TEMA,
    direccion: {
      nombre: "Editorial medida", id: "editorial-medida", motivo: "palabras_clave",
      tipografia: { familia: "editorial", basePx: 18, razon: 1.25, clamp: { minRem: 2.2, vw: 4.2, maxRem: 3.3 },
        pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 }, tracking: { h1: -0.02, h2: -0.015, h3: -0.005 }, medidaCh: 62, interlineado: 1.62 },
      color: { familia: "Verde salvia", tonoGrado: 138, estrategia: "sobria",
        colores: { ground: "#f2f5f2", ink: "#16211a", accent: "#2f6b47", superficie: "#e7ece8" },
        mezclas: { superficie: 3, filete: 14, fileteFuerte: 55, textoSuave: 82 } },
      espaciado: { densidad: "normal", escala: [4, 8, 16, 24, 40, 64], margen: 64, ritmo: 80 },
      forma: { radio: "rounded", radioTarjetaPx: 10, radioFotoPx: 8, sombra: "ninguna", filete: "fino" },
      detalle: { eyebrow: "versalitas", hero: "band" }, movimiento: { nivel: 1 },
    },
  });
}

test("features--cards: la primera tarjeta no lleva la pieza grande del mosaico", () => {
  // Antes, `.features:not(.features--steps) li:first-child` ganaba a
  // `.features--cards li:first-child` y la primera tarjeta de una rejilla
  // uniforme conservaba span 4 / span 2, el relleno de 2.2rem y el acento, y
  // dejaba un hueco. Se mide el valor EFECTIVO, no la presencia de una regla:
  // la regla estaba, lo que no llegaba era a aplicarse.
  //
  // El mosaico pesa 0,4,1 y no 0,3,1 como parecia: `:not(.features--steps)`
  // cuenta su argumento. Por eso `features--cards` tiene que llegar tambien a
  // 0,4,1 (clase repetida dos veces) y ganar por orden, que es lo que hace.
  const base = themeCss(TEMA);
  const conTarjetas = ["features", "features--cards"];

  // Las dos hojas: la base y la que trae direccion de arte. El defecto estaba
  // en la base; el fondo de acento de las tarjetas se repinta en la de direccion.
  for (const [nombre, hoja] of [["base", base], ["direccion", hojaConDireccion()]]) {
    assert.equal(efectivo(conTarjetas, "li:first-child", "grid-column", hoja), "span 1", `${nombre}: la primera tarjeta no puede ocupar cuatro columnas`);
    assert.equal(efectivo(conTarjetas, "li:first-child", "grid-row", hoja), "span 1", `${nombre}: ni dos filas`);
    assert.equal(efectivo(conTarjetas, "li:first-child", "padding", hoja), "1.6rem", `${nombre}: ni el relleno de la pieza grande`);
    assert.doesNotMatch(efectivo(conTarjetas, "li:first-child", "background", hoja), /var\(--accent\)/, `${nombre}: ni el fondo de acento`);
    assert.doesNotMatch(efectivo(conTarjetas, "li:first-child", "border-color", hoja), /var\(--accent\)/, `${nombre}: ni el filete de acento`);
  }

  // Control invertido: el mosaico normal conserva su pieza grande en las dos
  // hojas. Si alguien "arregla" esto tocando la regla del mosaico, cae aqui.
  const mosaico = ["features"];
  for (const [nombre, hoja] of [["base", base], ["direccion", hojaConDireccion()]]) {
    assert.equal(efectivo(mosaico, "li:first-child", "grid-column", hoja), "span 4", `${nombre}: el mosaico sin --cards sigue con su pieza de cuatro columnas`);
    assert.equal(efectivo(mosaico, "li:first-child", "grid-row", hoja), "span 2", `${nombre}: y de dos filas`);
    assert.equal(efectivo(mosaico, "li:first-child", "padding", hoja), "2.2rem", `${nombre}: con su relleno`);
    assert.match(efectivo(mosaico, "li:first-child", "background", hoja), /var\(--accent\)/, `${nombre}: y su fondo de acento`);
  }

  // Y los pasos tampoco la llevan: `features--steps` ya estaba cubierto por el
  // `:not()`, se afirma para que no se rompa al tocar estas reglas. El reset
  // vive en `.features--steps li`, sin `:first-child`, asi que se mide ahi.
  assert.equal(efectivo(["features", "features--steps"], "li", "grid-column", base), "auto");
});

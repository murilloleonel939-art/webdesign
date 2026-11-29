// Mini-cascada para las pruebas del CSS que se publica.
//
// POR QUÉ EXISTE: las tres reglas de esta ronda (contraste de bordes, filete del
// cierre, aire entre secciones) se miden sobre la hoja que `themeCss` emite de
// verdad, no sobre una copia. Y el defecto del filete del `cta-block` era de
// ESPECIFICIDAD —la regla base de `section[...]>h2::before` ganaba a la del
// cierre—, así que la prueba necesita la cascada: especificidad primero y, a
// igualdad, orden de aparición.
//
// Lo que esta mini-cascada NO es: un motor de CSS. Cubre las formas de selector
// que el tema usa para las propiedades medidas (etiqueta, clases, `:where()`,
// atributo, hermano `+`, hijo `>`, pseudo-elemento). Si aparece una regla que
// declare relleno vertical sobre una sección y no se sepa emparejar, la prueba
// lo dice en vez de ignorarla en silencio.

/** Bloques de nivel superior: `{ prelude, cuerpo }`. Los @media anidan. */
function bloques(css, profundidad = 0) {
  const out = [];
  let i = 0;
  let inicio = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === "{") {
      // Retroceder al principio del preludio de este bloque.
      const prelude = css.slice(inicio, i).trim();
      let nivel = 1;
      let j = i + 1;
      while (j < css.length && nivel > 0) {
        if (css[j] === "{") nivel += 1;
        else if (css[j] === "}") nivel -= 1;
        j += 1;
      }
      const cuerpo = css.slice(i + 1, j - 1);
      out.push({ prelude, cuerpo, profundidad });
      i = j;
      inicio = j;
      continue;
    }
    if (c === "}") {
      // Cierre del nivel superior: el preludio sobrante no es un bloque.
      i += 1;
      inicio = i;
      continue;
    }
    i += 1;
  }
  return out;
}

/**
 * Reglas de la hoja, aplanadas.
 *
 * `media` es la condición del `@media` que la envuelve (`""` fuera de ellos).
 * `orden` es la posición en la hoja: desempata a igual especificidad.
 */
export function reglasDe(css) {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  const visitar = (texto, media) => {
    for (const b of bloques(texto)) {
      if (b.prelude.startsWith("@media")) {
        visitar(b.cuerpo, (media === "" ? "" : `${media} and `) + b.prelude.slice("@media".length).trim());
        continue;
      }
      // @font-face y compañía no tienen selectores: no se miden.
      if (b.prelude.startsWith("@")) continue;
      for (const selector of b.prelude.split(",").map((s) => s.trim()).filter((s) => s !== "")) {
        out.push({ media, selector, decls: declaraciones(b.cuerpo), orden: out.length });
      }
    }
  };
  visitar(limpio, "");
  return out;
}

/** Declaraciones `prop: valor` en orden, con la propiedad en minúsculas. */
export function declaraciones(cuerpo) {
  const out = [];
  for (const trozo of cuerpo.split(";")) {
    const i = trozo.indexOf(":");
    if (i < 0) continue;
    const prop = trozo.slice(0, i).trim().toLowerCase();
    const valor = trozo.slice(i + 1).trim();
    if (prop === "" || valor === "" || prop.startsWith("/*")) continue;
    out.push({ prop, valor });
  }
  return out;
}

/** Valor de una propiedad, o `undefined`. */
export function valor(decls, prop) {
  const found = decls.filter((d) => d.prop === prop).at(-1);
  return found === undefined ? undefined : found.valor;
}

/**
 * Especificidad (a, b, c): ids, clases/atributos/pseudo-clases, elementos.
 *
 * El pseudo-elemento cuenta como elemento, igual que en el navegador, así que
 * `section[...]>h2::before` (0,1,2) y `.cta-block>h2::before` (0,1,1) no empatan:
 * ahí estaba el defecto.
 */
export function especificidad(selector) {
  const sel = selector
    .replace(/:where\([^)]*\)/g, "") // :where() aporta 0 por definición
    .replace(/::[a-z-]+(\([^)]*\))?/gi, " x"); // pseudo-elemento -> elemento
  const ids = (sel.match(/#[\w-]+/g) ?? []).length;
  const clases = (sel.match(/\.[\w-]+/g) ?? []).length + (sel.match(/\[[^\]]*\]/g) ?? []).length;
  const pseudoClases = (sel.match(/:(?!:)[\w-]+/g) ?? []).length;
  const sinClases = sel
    .replace(/\.[\w-]+/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/:[a-z-]+(\([^)]*\))?/gi, " ");
  const elementos = (sinClases.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return [ids, clases + pseudoClases, elementos];
}

/** Compara dos especificidades: >0 si `a` gana. */
export function comparar(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/**
 * ¿La regla gana a `otra` para el mismo elemento?
 *
 * Misma regla que el navegador: gana la más específica; a igualdad, la última.
 */
export function gana(regla, otra) {
  const d = comparar(especificidad(regla.selector), especificidad(otra.selector));
  return d > 0 || (d === 0 && regla.orden > otra.orden);
}

/**
 * La regla que gana entre las que casan con un elemento descrito por sus partes.
 *
 * `partes` describe el sujeto del selector: `{ tag, clases, atributos }`. El
 * emparejador entiende: etiqueta, `.clase`, `[atributo]`, `:where(...)`, hijo
 * `>` (solo para `h2` dentro de la sección), hermano `+` (misma etiqueta con otra
 * lista de clases) y el pseudo-elemento `::before` como sufijo opcional.
 */
export function reglasQueCasan(reglas, partes) {
  return reglas.filter((r) => casa(r.selector, partes));
}

function casaCompuesto(compuesto, partes) {
  let resto = compuesto.trim();
  if (resto === "") return false;
  // :where(a,b) -> cuenta como una clase de las de dentro
  const where = /:where\(([^)]*)\)/.exec(resto);
  if (where !== null) {
    const dentro = where[1].split(",").map((s) => s.trim());
    if (!dentro.some((s) => casaCompuesto(s, partes))) return false;
    resto = resto.replace(where[0], " ");
  }
  const tag = /^([a-z][\w-]*)/i.exec(resto);
  if (tag !== null && tag[1].toLowerCase() !== partes.tag) return false;
  const clases = (resto.match(/\.[\w-]+/g) ?? []).map((c) => c.slice(1));
  const tiene = partes.clases ?? [];
  for (const c of clases) if (!tiene.includes(c)) return false;
  const atributos = (resto.match(/\[([\w-]+)/g) ?? []).map((a) => a.slice(1));
  for (const a of atributos) if (partes.atributos !== undefined && !partes.atributos.includes(a)) return false;
  return true;
}

/** Trocea un selector en compuestos y combinadores, respetando `()` y `[]`. */
function trocearSelector(selector) {
  const out = [];
  let actual = "";
  let nivel = 0;
  for (const c of selector) {
    if (c === "(" || c === "[") nivel += 1;
    if (c === ")" || c === "]") nivel -= 1;
    if (nivel === 0 && (c === ">" || c === "+" || /\s/.test(c))) {
      if (actual.trim() !== "") out.push(actual.trim());
      actual = "";
      if (c === ">" || c === "+") out.push(c);
      continue;
    }
    actual += c;
  }
  if (actual.trim() !== "") out.push(actual.trim());
  return out;
}

function casa(selector, partes) {
  let sel = selector.trim();
  // Pseudo-elemento: se mide sobre el mismo elemento que lo lleva.
  const pseudo = /::[a-z-]+$/.exec(sel);
  if (pseudo !== null) {
    if (partes.pseudo === undefined || `::${partes.pseudo}` !== pseudo[0]) return false;
    sel = sel.slice(0, -pseudo[0].length);
  } else if (partes.pseudo !== undefined) {
    return false;
  }
  const tokens = trocearSelector(sel);
  const compuestos = tokens.filter((t) => t !== ">" && t !== "+");
  const combinator = tokens.find((t) => t === ">" || t === "+");
  if (compuestos.length === 0) return false;
  const sujeto = compuestos[compuestos.length - 1];
  if (!casaCompuesto(sujeto, partes)) return false;
  if (compuestos.length === 1) return true;
  // Con dos compuestos se mira el de la izquierda: hermano o hijo. Con más, el
  // matcher no se compromete (el tema no los usa para el relleno vertical).
  if (compuestos.length > 2) return false;
  if (combinator === "+") return partes.previa !== undefined && casaCompuesto(compuestos[0], partes.previa);
  if (combinator === ">") return partes.ancestro !== undefined && casaCompuesto(compuestos[0], partes.ancestro);
  // Descendiente: el sujeto ya casó; el ancestro directo, si se conoce, también.
  return partes.ancestro === undefined || casaCompuesto(compuestos[0], partes.ancestro);
}

/**
 * Resuelve un valor del tema: `var(--x)`, `calc()`, `rem`, `min()`/`max()`.
 *
 * Se resuelve lo que el tema emite; un valor que no se sepa resolver devuelve
 * `undefined` para que la prueba lo diga en vez de inventarse un número.
 */
export function resolverPx(texto, tokens) {
  if (texto === undefined) return undefined;
  let faltan = false;
  // `var(--x)` por su valor del tema; un token que no exista invalida el cálculo.
  const expr = texto
    .trim()
    .replace(/var\((--[\w-]+)(?:\s*,\s*([^)]*))?\)/g, (_m, nombre, respaldo) => {
      const v = tokens[nombre] ?? respaldo;
      if (v === undefined) {
        faltan = true;
        return "0";
      }
      return String(v).replace(/px$/, "");
    })
    .replace(/(\d*\.?\d+)rem/g, (_m, n) => String(Number(n) * 16));
  if (faltan) return undefined;
  const redondeado = evaluar(expr);
  return Number.isFinite(redondeado) ? redondeado : undefined;
}

/** Evalúa `min()`, `max()`, `calc()` y aritmética suelta. `undefined` si no sabe. */
function evaluar(expr) {
  let e = expr.trim();
  if (e === "") return undefined;
  for (const fn of ["min", "max"]) {
    const m = new RegExp(`^${fn}\\((.+)\\)$`).exec(e);
    if (m !== null) {
      const trozos = m[1].split(",").map((t) => evaluar(t.trim()));
      if (trozos.some((t) => t === undefined)) return undefined;
      return fn === "min" ? Math.min(...trozos) : Math.max(...trozos);
    }
  }
  const calc = /^calc\((.+)\)$/.exec(e);
  if (calc !== null) e = calc[1];
  // Aritmética pura: cualquier letra que quede no es un número.
  if (!/^[\d.\s()+\-*/]+$/.test(e)) return undefined;
  // eslint-disable-next-line no-new-func -- aritmética controlada: solo dígitos y operadores
  return Number(new Function(`return (${e});`)());
}

/**
 * Trozos de un `padding` por espacios de primer nivel.
 *
 * `calc(var(--gap) * 1.5) var(--margin) calc(var(--gap) * 1.5)` son TRES trozos,
 * no nueve: partir por espacios a lo bruto rompía los `calc` por la mitad.
 */
export function tramos(valor) {
  const out = [];
  let actual = "";
  let nivel = 0;
  for (const c of valor.trim()) {
    if (c === "(") nivel += 1;
    if (c === ")") nivel -= 1;
    if (/\s/.test(c) && nivel === 0) {
      if (actual !== "") out.push(actual);
      actual = "";
      continue;
    }
    actual += c;
  }
  if (actual !== "") out.push(actual);
  return out;
}

/**
 * Relleno vertical de una sección, resuelto con la cascada.
 *
 * Devuelve `{ arriba, abajo }` en px. `partes` describe la sección y su vecina
 * anterior (para los selectores de hermanos, que son justo los que reparten el
 * aire entre secciones seguidas).
 */
export function rellenoVertical(reglas, partes, tokens, media = "") {
  // Orden de cascada: de la más débil a la más fuerte, así la última que se
  // aplica es la que gana en el navegador.
  const casan = reglas
    // Las reglas sin `@media` valen en cualquier ancho: se aplican siempre.
    .filter((r) => r.media === "" || r.media === media)
    .filter((r) => casa(r.selector, partes))
    .sort((a, b) => {
      const d = comparar(especificidad(a.selector), especificidad(b.selector));
      return d !== 0 ? d : a.orden - b.orden;
    });
  // Las propiedades personalizadas del propio elemento (`--pad-arriba` y
  // compañía) se resuelven antes: son las que dan valor a los `calc()`.
  const conVariables = { ...tokens };
  for (const r of casan) {
    for (const d of r.decls) if (d.prop.startsWith("--")) conVariables[d.prop] = d.valor;
  }
  const tokensResueltos = conVariables;
  let arriba;
  let abajo;
  for (const r of casan) {
    const p = valor(r.decls, "padding");
    if (p !== undefined) {
      const t = tramos(p);
      arriba = resolverPx(t[0], tokensResueltos) ?? arriba;
      abajo = resolverPx(t[2] ?? t[0], tokensResueltos) ?? abajo;
    }
    const pb = valor(r.decls, "padding-block");
    if (pb !== undefined) {
      const t = tramos(pb);
      arriba = resolverPx(t[0], tokensResueltos) ?? arriba;
      abajo = resolverPx(t[1] ?? t[0], tokensResueltos) ?? abajo;
    }
    const pt = valor(r.decls, "padding-top");
    if (pt !== undefined) arriba = resolverPx(pt, tokensResueltos) ?? arriba;
    const pbottom = valor(r.decls, "padding-bottom");
    if (pbottom !== undefined) abajo = resolverPx(pbottom, tokensResueltos) ?? abajo;
  }
  return { arriba, abajo };
}

/** Longhands de un shorthand de caja, en orden top/right/bottom/left. */
function expandir(prop, valor) {
  const mapaPrevio = (prefijo, nombres) => ({
    [`${prefijo}-top`]: nombres[0],
    [`${prefijo}-right`]: nombres[1],
    [`${prefijo}-bottom`]: nombres[2],
    [`${prefijo}-left`]: nombres[3],
  });
  const cuatro = (t) => (t.length === 1 ? [t[0], t[0], t[0], t[0]] : t.length === 2 ? [t[0], t[1], t[0], t[1]] : t.length === 3 ? [t[0], t[1], t[2], t[1]] : [t[0], t[1], t[2], t[3]]);
  if (prop === "margin" || prop === "padding") {
    const t = tramos(valor);
    const [top, right, bottom, left] = cuatro(t);
    return mapaPrevio(prop, [top, right, bottom, left]);
  }
  if (prop === "margin-inline" || prop === "padding-inline") {
    const prefijo = prop.slice(0, -"-inline".length);
    const t = tramos(valor);
    const [ini, fin] = t.length === 1 ? [t[0], t[0]] : [t[0], t[1]];
    return { [`${prefijo}-left`]: ini, [`${prefijo}-right`]: fin };
  }
  if (prop === "margin-block" || prop === "padding-block") {
    const prefijo = prop.slice(0, -"-block".length);
    const t = tramos(valor);
    const [ini, fin] = t.length === 1 ? [t[0], t[0]] : [t[0], t[1]];
    return { [`${prefijo}-top`]: ini, [`${prefijo}-bottom`]: fin };
  }
  return { [prop]: valor };
}

/**
 * Estilos resueltos de un elemento imaginario, con la cascada del navegador.
 *
 * Devuelve un `Map` de longhand -> valor. Los shorthands se expanden antes de
 * aplicar, que es justo lo que hace falta para el defecto del filete del
 * `cta-block`: la regla base gana con `margin` (shorthand) y deja el filete a la
 * izquierda aunque la regla del cierre pida `margin-inline:auto`.
 */
export function estilosDe(reglas, partes, media = "") {
  const casan = reglas
    .filter((r) => r.media === "" || r.media === media)
    .filter((r) => casa(r.selector, partes))
    .sort((a, b) => {
      const d = comparar(especificidad(a.selector), especificidad(b.selector));
      return d !== 0 ? d : a.orden - b.orden;
    });
  const out = new Map();
  const variables = new Map();
  for (const r of casan) {
    for (const { prop, valor } of r.decls) {
      if (valor.includes("!important")) continue; // los `!important` del guardián de movimiento
      if (prop.startsWith("--")) {
        variables.set(prop, valor);
        continue;
      }
      for (const [k, v] of Object.entries(expandir(prop, valor))) out.set(k, v);
    }
  }
  // `var(--x)` se resuelve con lo que el propio elemento declara, como el
  // navegador: un `margin-inline` que dependa de una variable tiene que leerse
  // con su valor, no como la cadena `var(...)`.
  for (const [k, v] of out) {
    out.set(k, v.replace(/var\((--[\w-]+)(?:\s*,\s*([^)]*))?\)/g, (_m, nombre, respaldo) => variables.get(nombre) ?? respaldo ?? `var(${nombre})`));
  }
  return out;
}

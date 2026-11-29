// REGLAS ANTI-IA: los tics que delatan una página generada, comprobados sobre el
// HTML y el CSS que produce el tema.
//
// POR QUÉ ESTÁN AQUÍ Y NO EN UN CONSEJO: una guía de estilo en un documento se
// ignora al tercer día. Cada regla es una función determinista sobre el marcado
// y la hoja, con su prueba y su caso que la dispara. Se ejecutan sobre las 24
// plantillas (ver `agents/design/test/plantillas-anti-ia.test.mjs`), no sobre la
// prosa de un prompt.
//
// LAS NUEVE SEÑALES, con su peso según el catálogo de `unslop-ui` (que sale de
// minar ~3.2 M de mensajes de 47 subreddits de IA y SaaS; el porcentaje es la
// proporción de comentarios que nombra ese tic):
//
//   1. SLOP_GENERIC_TYPE        Inter/Geist/pila del sistema.            (0.4 %)
//   2. SLOP_AI_ACCENT           acento en el violeta/índigo por defecto.  (2.3 %)
//   3. SLOP_TEXT_GRADIENT       degradado en el texto.                    (2.0 %)
//   4. SLOP_EMOJI_ICON          emoji —o glifo unicode— como icono.       (0.5 %)
//   5. SLOP_HERO_CARDS_CTA      hero centrado + tres tarjetas + CTA.      (1.6 %)
//   6. SLOP_MULTIPLE_ACCENTS    más de un acento cromático.               (2.3 %)
//   7. SLOP_SECTION_RHYTHM      tres secciones seguidas iguales.          (0.2 %)
//   8. SLOP_UNPROMPTED_GLOW     resplandor sobre fondo oscuro.            (0.7 %)
//   9. SLOP_FILLER_KICKER       rótulo de relleno (`// X`, mono-mayúsculas). (0.2 %)
//  10. SLOP_FLAT_RADIUS         un único radio aplicado a todo.            (0.8 %)
//
// Las tres del medio del catálogo original (animaciones de más, esquinas
// redondeadas, aspecto shadcn «sin tocar») no se comprueban aquí porque o no son
// deterministas sobre una hoja estática o ya las cubre `sameCardRadius`. Y las
// tres que la fuente descarta (fondos mesh/aurora, bento, glassmorphism) NO se
// comprueban a propósito: los datos dicen que no son lo que delata a un sitio.

/** Una infracción: código estable y mensaje que dice dónde y qué cambiar. */
export interface Infraccion {
  rule: string;
  message: string;
}

/**
 * Banda de tono PROHIBIDA para el acento, en grados HSL.
 *
 * Justificación con los valores de Tailwind, que es de donde salen casi todos
 * los acentos «por defecto»: indigo-500 `#6366f1` = 239°, violet-500 `#8b5cf6`
 * = 258°, purple-500 `#a855f7` = 271°, fuchsia-500 `#d946ef` = 292°.
 *
 * 235–295 cubre los cuatro con margen y deja fuera el azul franco (blue-500
 * `#3b82f6` = 217°) y el cian: un azul de marca no es el tic, el violeta sí.
 * El límite es por TONO y no por hex a propósito: `#7c3aed` y `#6d28d9` son el
 * mismo acierto con otra luminosidad, y una lista de hexes no los cubre.
 */
export const BANDA_VIOLETA: readonly [number, number] = [235, 295];

/** Familias que delatan que nadie eligió la tipografía. */
export const FAMILIAS_GENERICAS: readonly string[] = [
  "inter",
  "geist",
  "roboto",
  "arial",
  "helvetica",
  "system-ui",
  "sans-serif",
  "serif",
  "monospace",
  "-apple-system",
];

/** Emoji y pictogramas: cualquier `\p{Extended_Pictographic}` está prohibido como icono. */
const EMOJI = /[\p{Extended_Pictographic}]/u;

/**
 * Desde cuándo una saturación cuenta como «color de acento» y no como un neutro
 * teñido. El papel cálido (#faf1e6) y una tinta casi negra tienen saturación
 * alta en HSL (la fórmula la dispara cerca de los extremos de luminosidad) y por
 * eso la regla mira también la luminosidad: un cromático vistoso vive en el
 * medio, no pegado al blanco ni al negro.
 */
const SATURACION_ACENTO = 0.25;
const LUMINOSIDAD_MIN = 0.12;
const LUMINOSIDAD_MAX = 0.88;

interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** HSL (h en grados, s y l en 0..1) de un color `#rgb` o `#rrggbb`. */
export function hslDe(hex: string): Hsl | undefined {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return undefined;
  let raw = m[1]!;
  if (raw.length === 3) raw = raw.split("").map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

/** ¿Este color es un acento cromático (ni papel ni tinta teñida)? */
export function esCromatico(hex: string): boolean {
  const c = hslDe(hex);
  if (c === undefined) return false;
  return c.s >= SATURACION_ACENTO && c.l >= LUMINOSIDAD_MIN && c.l <= LUMINOSIDAD_MAX;
}

/** Todas las declaraciones de la hoja, sin comentarios, ya emparejadas. */
export function reglasDeCss(css: string): Array<{ selector: string; decls: string }> {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Array<{ selector: string; decls: string }> = [];
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const selector of m[1]!.split(",").map((s) => s.trim())) {
      if (selector !== "") out.push({ selector, decls: m[2]! });
    }
  }
  return out;
}

/** Valor de una variable del tema (`--accent: #...`) declarada en la hoja. */
export function variableDeCss(css: string, nombre: string): string | undefined {
  const m = new RegExp(`${nombre}\\s*:\\s*([^;}]+)`, "i").exec(css);
  return m?.[1]?.trim();
}

/** La primera familia de una pila `font-family`. */
function primeraFamilia(pila: string): string {
  return (pila.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "").toLowerCase();
}

// ---------------------------------------------------------------------------
// 1. Tipografía genérica
// ---------------------------------------------------------------------------

/**
 * La tipografía de cuerpo es la pila genérica o Inter.
 *
 * Se mira la PRIMERA familia de `body`, que es la que manda: una pila que
 * empiece por `system-ui` con una serif detrás sigue siendo la pila del sistema.
 * Y se exige que la hoja declare `@font-face`: sin fuente propia, el navegador
 * acaba pintando la del sistema y todas las plantillas se leen igual.
 */
export function sinTipografiaGenerica(css: string): Infraccion[] {
  const cuerpo = reglasDeCss(css).find((r) => /(^|[\s,:>])body$/i.test(r.selector.trim()) || r.selector.trim() === "body");
  const declarado = cuerpo === undefined ? undefined : /font-family\s*:\s*([^;}]+)/i.exec(cuerpo.decls)?.[1];
  const pila = declarado ?? variableDeCss(css, "--font-body");
  if (pila === undefined) {
    return [{ rule: "SLOP_GENERIC_TYPE", message: "la hoja no declara la familia del cuerpo" }];
  }
  const primera = primeraFamilia(pila);
  const out: Infraccion[] = [];
  if (FAMILIAS_GENERICAS.includes(primera)) {
    out.push({
      rule: "SLOP_GENERIC_TYPE",
      message: `el cuerpo usa la pila genérica («${primera}»): hay que poner una familia del tono`,
    });
  }
  if (!/@font-face\s*\{/.test(css)) {
    out.push({ rule: "SLOP_GENERIC_TYPE", message: "la hoja no declara ninguna @font-face: la fuente acaba siendo la del sistema" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Acento por defecto (violeta/índigo)
// ---------------------------------------------------------------------------

/** El acento cae en la banda violeta/índigo de los generadores. */
export function sinAcentoPorDefecto(palette: { accent: string }): Infraccion[] {
  const c = hslDe(palette.accent);
  if (c === undefined) return [{ rule: "SLOP_AI_ACCENT", message: `acento ilegible: ${palette.accent}` }];
  const [min, max] = BANDA_VIOLETA;
  if (c.h < min || c.h > max) return [];
  return [
    {
      rule: "SLOP_AI_ACCENT",
      message: `el acento ${palette.accent} está a ${Math.round(c.h)}° de tono: dentro de la banda prohibida ${min}–${max}° (violeta/índigo por defecto)`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 3. Degradado en el texto
// ---------------------------------------------------------------------------

/**
 * Degradado aplicado al TEXTO (`background-clip:text` + `color:transparent`).
 *
 * Es el tic con el comentario mejor votado de todo el corpus: casi ninguna marca
 * deliberada pone un degradado sobre el titular corriente. Se mira la hoja
 * entera, no solo el hero: el número de un paso numerado también es texto.
 */
export function sinDegradadoEnTexto(css: string): Infraccion[] {
  const out: Infraccion[] = [];
  for (const r of reglasDeCss(css)) {
    if (!/background-clip\s*:\s*text|-webkit-background-clip\s*:\s*text/i.test(r.decls)) continue;
    out.push({
      rule: "SLOP_TEXT_GRADIENT",
      message: `${r.selector}: degrada texto con background-clip:text; usa un color sólido`,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 4. Emoji (o glifo unicode) como icono
// ---------------------------------------------------------------------------

/**
 * Emoji en un titular o como viñeta, y glifos unicode haciendo de icono.
 *
 * Los dos son el mismo defecto: rellenar el hueco de un icono sin juego de
 * iconos. En el HTML se miran los titulares y las viñetas; en la hoja, los
 * `content:"\25xx"` / `content:"\2Bxx"` (◆ ● ■ ▲ ◇ ○ ✦ …), que es lo que se
 * pinta como icono de tarjeta.
 */
export function sinEmojiComoIcono(html: string, css: string): Infraccion[] {
  const out: Infraccion[] = [];
  for (const m of html.matchAll(/<(h1|h2|h3|li|summary|dt|dd)\b[^>]*>([\s\S]{0,200}?)<\/\1>/gi)) {
    const texto = m[2] ?? "";
    if (!EMOJI.test(texto)) continue;
    const etiqueta = m[1]!.toLowerCase();
    out.push({
      rule: "SLOP_EMOJI_ICON",
      message: `<${etiqueta}> usa un emoji (${(EMOJI.exec(texto) ?? [""])[0]}) como icono o viñeta`,
    });
  }
  for (const r of reglasDeCss(css)) {
    const glifo = /content\s*:\s*"\\(25[0-9a-f]{2}|2b[0-9a-f]{2}|260[0-9a-f]|272[0-9a-f])"/i.exec(r.decls);
    if (glifo === null) continue;
    out.push({ rule: "SLOP_EMOJI_ICON", message: `${r.selector}: dibuja un glifo unicode como icono (${glifo[0]})` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Hero centrado + tres tarjetas + CTA, y nada más
// ---------------------------------------------------------------------------

/**
 * La página es el esqueleto de plantilla: hero centrado, tres tarjetas iguales
 * y un cierre, sin nada más.
 *
 * Se mide sobre las secciones PLANIFICADAS (que es donde consta la composición),
 * no sobre el HTML: contar tarjetas en el marcado daría falsos positivos con una
 * galería. La definición es literal: como mucho tres secciones, el hero centrado
 * (o sin variante, que es el centrado de antes) y las tarjetas en `cards`.
 */
export function noHeroCentradoDeTresTarjetas(sections: readonly { type: string; variant?: string }[]): Infraccion[] {
  if (sections.length > 3) return [];
  const hero = sections.find((s) => s.type === "hero");
  const features = sections.find((s) => s.type === "features");
  if (hero === undefined || features === undefined) return [];
  const centrado = hero.variant === undefined || hero.variant === "center";
  if (!centrado) return [];
  const restantes = sections.filter((s) => s.type !== "hero" && s.type !== "features");
  const soloCierre = restantes.every((s) => s.type === "cta" || s.type === "contact");
  if (!soloCierre) return [];
  return [
    {
      rule: "SLOP_HERO_CARDS_CTA",
      message: `la página es hero centrado + tarjetas + cierre (${sections.map((s) => s.type).join(", ")}): rompe la rejilla`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 6. Más de un acento cromático
// ---------------------------------------------------------------------------

/**
 * Dos acentos cromáticos en la misma página.
 *
 * El tema tiene tres colores: papel, tinta y acento. Un acento es UNO: si el
 * papel o la tinta son cromáticos, compiten con él y la paleta deja de ser una
 * decisión. `esCromatico` deja fuera los neutros teñidos (el marfil cálido o una
 * tinta casi negra), que sí son legítimos.
 */
export function unSoloAcento(palette: { ground: string; ink: string; accent: string }): Infraccion[] {
  const cromaticos = (["ground", "ink", "accent"] as const).filter((k) => esCromatico(palette[k]));
  if (cromaticos.length <= 1) return [];
  return [
    {
      rule: "SLOP_MULTIPLE_ACCENTS",
      message: `hay ${cromaticos.length} colores cromáticos (${cromaticos.map((k) => `${k}=${palette[k]}`).join(", ")}): el acento tiene que ser uno`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 7. Ritmo de secciones
// ---------------------------------------------------------------------------

/**
 * Tres secciones seguidas con el mismo ancho —o tres veces la misma pareja
 * (tipo, variante)—: la página se lee como una lista.
 *
 * Los anchos los calcula el planificador (`anchoDe`), que es el dueño del mapa;
 * aquí solo se comprueba la racha. Se piden las dos cosas al mismo tiempo porque
 * una racha de anchos iguales con variantes distintas todavía tiene ritmo visual,
 * y tres `text` seguidos no.
 */
export function ritmoDeSecciones(
  sections: readonly { type: string; variant?: string }[],
  widths: readonly string[],
): Infraccion[] {
  const out: Infraccion[] = [];
  for (let i = 2; i < sections.length; i += 1) {
    const a = sections[i - 2]!;
    const b = sections[i - 1]!;
    const c = sections[i]!;
    const [wa, wb, wc] = [widths[i - 2], widths[i - 1], widths[i]];
    const mismaPareja = `${a.type}|${a.variant ?? ""}` === `${b.type}|${b.variant ?? ""}` && `${b.type}|${b.variant ?? ""}` === `${c.type}|${c.variant ?? ""}`;
    const mismoAncho = wa !== undefined && wa === wb && wb === wc;
    if (!mismoAncho && !mismaPareja) continue;
    out.push({
      rule: "SLOP_SECTION_RHYTHM",
      message: `tres secciones seguidas iguales en ${i - 1} (${c.type}${c.variant ? `: ${c.variant}` : ""}, ancho ${String(wc)})`,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 8. Resplandor sobre fondo oscuro
// ---------------------------------------------------------------------------

/**
 * Resplandor de color no pedido: `text-shadow`/`box-shadow` de color saturado y
 * desenfoque pequeño, o `filter: drop-shadow(0 0 …)`.
 *
 * No es el modo oscuro el que delata (el tono de lujo es oscuro y está bien): es
 * la luz de neón que nadie pidió.
 */
export function sinResplandor(css: string): Infraccion[] {
  const out: Infraccion[] = [];
  for (const r of reglasDeCss(css)) {
    const sombra = /(text-shadow|box-shadow|filter)\s*:\s*([^;}]+)/gi;
    for (const m of r.decls.matchAll(sombra)) {
      const prop = (m[1] ?? "").toLowerCase();
      const valor = m[2] ?? "";
      if (!/drop-shadow/i.test(valor) && !/rgba?\(|#[0-9a-f]{3,8}/i.test(valor)) continue;
      // Un resplandor es desenfoque pequeño con color propio y sin desplazamiento
      // (0 0 Npx) o un drop-shadow de color. Las sombras de profundidad neutras
      // (`0 1px 2px rgba(0,0,0,.1)`) no son resplandor.
      const ceros = /^\s*0(px)?\s+0(px)?\s+/.test(valor);
      const colorPropio = /rgba?\(\s*(?!0\s*,\s*0\s*,\s*0)/i.test(valor) || /#[0-9a-f]{3,8}/i.test(valor);
      if (!colorPropio) continue;
      if (!ceros && !/drop-shadow/i.test(valor)) continue;
      out.push({ rule: "SLOP_UNPROMPTED_GLOW", message: `${r.selector}: resplandor de color (${prop}: ${valor.trim()})` });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 9. Rótulo de relleno
// ---------------------------------------------------------------------------

/**
 * Rótulo de relleno encima de un titular: `// CAPA DE INTELIGENCIA`, `SECURE…`.
 *
 * Dos formas deterministas del mismo defecto: texto que empieza por `//` (un
 * comentario de código disfrazado de antetítulo) y antetítulos en mono-mayúsculas
 * que repiten el nombre de la sección. Se mira el HTML: `\\d` no, texto real.
 */
export function sinKickerDeRelleno(html: string): Infraccion[] {
  const out: Infraccion[] = [];
  for (const m of html.matchAll(/<p\b[^>]*class="[^"]*section-eyebrow[^"]*"[^>]*>([\s\S]{0,120}?)<\/p>/gi)) {
    const texto = (m[1] ?? "").replace(/<[^>]*>/g, "").trim();
    if (texto.startsWith("//") || texto.startsWith("/*")) {
      out.push({ rule: "SLOP_FILLER_KICKER", message: `antetítulo con forma de comentario de código: «${texto.slice(0, 40)}»` });
    }
    if (texto !== "" && texto === texto.toUpperCase() && texto.length > 24) {
      out.push({ rule: "SLOP_FILLER_KICKER", message: `antetítulo de relleno en mayúsculas: «${texto.slice(0, 40)}»` });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 10. Un solo radio para todo
// ---------------------------------------------------------------------------

/**
 * Un único radio aplicado a todo (el `999px` sobre botones, tarjetas, imágenes y
 * campos) en vez de una escala.
 *
 * Se resuelven las `var(--radius)` con el valor de la hoja y se cuentan los
 * valores distintos: una hoja con una sola forma es la que delata, con dos ya
 * hay jerarquía. `0` cuenta como valor: el tono sobrio es de esquina recta y no
 * por eso deja de tener escala.
 */
export function escalaDeRadio(css: string): Infraccion[] {
  const token = variableDeCss(css, "--radius") ?? "";
  const valores = new Set<string>();
  for (const r of reglasDeCss(css)) {
    for (const m of r.decls.matchAll(/border-radius\s*:\s*([^;}]+)/gi)) {
      const valor = (m[1] ?? "").replace(/var\(--radius\)/g, token).trim().toLowerCase();
      if (valor === "") continue;
      valores.add(valor);
    }
  }
  if (valores.size >= 2) return [];
  return [
    {
      rule: "SLOP_FLAT_RADIUS",
      message: `toda la hoja usa el mismo radio (${[...valores].join(", ") || "ninguno"}): hace falta una escala`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Todas juntas
// ---------------------------------------------------------------------------

/** Lo que necesita la comprobación completa de una página generada. */
export interface EntradaAntiIa {
  html: string;
  css: string;
  /** Paleta del tema (papel, tinta y acento). */
  palette: { ground: string; ink: string; accent: string };
  /** Secciones planificadas, en orden. */
  sections: readonly { type: string; variant?: string }[];
  /** Ancho de cada sección, calculado por el planificador (`anchoDe`). */
  widths: readonly string[];
}

/**
 * Todas las reglas sobre una página. Devuelve la lista de infracciones; vacía
 * significa que la página no tiene ninguno de los tics comprobables.
 */
export function antiIaFindings(entrada: EntradaAntiIa): Infraccion[] {
  return [
    ...sinTipografiaGenerica(entrada.css),
    ...sinAcentoPorDefecto(entrada.palette),
    ...sinDegradadoEnTexto(entrada.css),
    ...sinEmojiComoIcono(entrada.html, entrada.css),
    ...noHeroCentradoDeTresTarjetas(entrada.sections),
    ...unSoloAcento(entrada.palette),
    ...ritmoDeSecciones(entrada.sections, entrada.widths),
    ...sinResplandor(entrada.css),
    ...sinKickerDeRelleno(entrada.html),
    ...escalaDeRadio(entrada.css),
  ];
}

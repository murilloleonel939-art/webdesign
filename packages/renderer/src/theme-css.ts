// Hoja de estilos del sitio publicado (Fase 2, sistema visual de Fase 6).
// Hasta la Fase 2 el renderer emitia HTML sin CSS: cualquier sitio publicado
// salia sin tema. El tema vive en el documento (`theme`), asi que el CSS se
// genera a partir de el y no hay hoja compartida que se pueda quedar desfasada.
//
// Regla de oro: los nombres de variable y de clase son contrato. El editor
// (`apps/platform/ui/panel.tsx`) reutiliza esta misma hoja y las secciones de
// `@webdesign/ui-components` dependen de cada selector de aqui. Se puede
// reescribir el valor de cada regla; renombrar un selector rompe el editor.

import type { SiteDocument } from "@webdesign/site-schema";

type Theme = SiteDocument["theme"];

// Directorio con los .ttf de las cinco direcciones, resuelto desde el propio
// modulo compilado (`dist/theme-css.js` -> `fonts/`). Lo usa `publish` para
// hardlinkear a la release solo los archivos que el tema pide: la ruta la
// conoce quien tiene las fuentes, no quien publica.
// Sin `node:url` a proposito: `apps/platform/ui/panel.tsx` importa `themeCss`
// de este mismo paquete y lo empaqueta para el navegador, donde un builtin de
// Node no resuelve. `pathname` basta porque el despliegue es Linux.
//
// El bundle del panel (esbuild, `iife`) no tiene `import.meta`: esbuild lo deja
// vacio y el directorio se queda en cadena vacia en vez de reventar al cargar
// el modulo. Ahi no se publica nada, asi que solo lo usa `publish`, que corre
// sobre el `dist` de verdad y sigue recibiendo la ruta real.
export const FONTS_DIR: string = (() => {
  const url = (import.meta as { url?: string }).url;
  if (!url) return "";
  try {
    return decodeURIComponent(new URL("../fonts/", url).pathname);
  } catch {
    return ""; // `about:blank` o cualquier base que no admita la relativa
  }
})();

// Pilas del sistema, usadas como cola de respaldo detras de las fuentes
// propias y por las familias del catalogo antiguo que no tienen archivo
// (quedan documentadas mas abajo, en FAMILY_FALLBACK).
const SANS = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
// Cola serif. Cada pila serif termina exactamente en esta cadena.
const SERIF = 'ui-serif, Georgia, "Times New Roman", Times, serif';
// Candidatas serif reales por plataforma, antes de la cola: macOS trae Iowan
// Old Style y Palatino, Windows Palatino Linotype, Book Antiqua y Georgia,
// Linux Liberation Serif, DejaVu Serif y Noto Serif. Sin ellas, todas las serif
// caian en el mismo Times.
const BOOK_SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua"';
const LINUX_SERIF = '"Liberation Serif", "DejaVu Serif", "Noto Serif"';
const CHARTER = 'Charter, "Bitstream Charter"';

// Cinco direcciones tipograficas (T-030a). Cada una trae su propio archivo en
// `packages/renderer/fonts/`, servido desde el dominio del sitio (sin
// font-src de terceros: `default-src 'self'` ya cubre /fonts/*.ttf). El
// nombre comercial de la fuente propia va primero porque @font-face la
// declara bajo ese mismo nombre; despues va una pila real del sistema por si
// el .ttf no llegase a cargar (conexion lenta, bloqueo de recursos).
//
// titular -> cuerpo:
//   editorial: Gloock -> Crimson Pro
//   clasica:   Libre Baskerville -> Instrument Sans
//   calida:    Lora -> Instrument Sans
//   moderna:   Instrument Sans -> Instrument Sans
//   rotunda:   YoungSerif -> Outfit
const HEADLINE_FAMILY: Record<string, string> = {
  editorial: `Gloock, ${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
  clasica: `"Libre Baskerville", ${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
  calida: `Lora, ${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
  moderna: `"Instrument Sans", ${SANS}`,
  rotunda: `"YoungSerif", ${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
};
const BODY_FAMILY: Record<string, string> = {
  editorial: `"Crimson Pro", ${SERIF}`,
  clasica: `"Instrument Sans", ${SANS}`,
  calida: `"Instrument Sans", ${SANS}`,
  moderna: `"Instrument Sans", ${SANS}`,
  rotunda: `Outfit, ${SANS}`,
};
// Direcciones cuyo titular es serif: la regla de cabecera se emite antes del
// cuerpo (ver nota sobre `theme.test.mjs` mas abajo).
const DIRECTION_SERIF_HEADLINE = new Set(["editorial", "clasica", "calida", "rotunda"]);
export const TYPOGRAPHY_DIRECTIONS = new Set(Object.keys(HEADLINE_FAMILY));

// Catalogo antiguo (T-029, presets anteriores a las 5 direcciones): sin
// archivo propio, pila del sistema tal cual. Se conserva para no romper temas
// ya guardados que todavia usen estos nombres.
const FAMILY_FALLBACK: Record<string, string> = {
  Inter: `Inter, ${SANS}`,
  "Instrument Sans": `"Instrument Sans", ${SANS}`,
  "Libre Franklin": `"Libre Franklin", ${SANS}`,
  Archivo: `Archivo, ${SANS}`,
  "Space Grotesk": `"Space Grotesk", ${SANS}`,
  Nunito: `Nunito, ${SANS}`,
  // Las serif nunca bajan al cuerpo: se reservan a los titulares.
  Serif: `${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
  "Source Serif 4": `"Source Serif 4", ${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
  Fraunces: `Fraunces, ${BOOK_SERIF}, ${CHARTER}, ${LINUX_SERIF}, ${SERIF}`,
  Merriweather: `Merriweather, ${BOOK_SERIF}, ${LINUX_SERIF}, ${SERIF}`,
  Mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

// Familias serif del catalogo antiguo. Lista explicita y no una comprobacion
// sobre el nombre: "Fraunces" y "Merriweather" no terminan en "Serif" y
// "Space Grotesk" no es una serif que se pueda deducir leyendo el texto.
const SERIF_FAMILIES = new Set(["Serif", "Source Serif 4", "Fraunces", "Merriweather"]);

function isDirection(name: string): boolean {
  return TYPOGRAPHY_DIRECTIONS.has(name);
}

function isSerif(name: string): boolean {
  if (isDirection(name)) return DIRECTION_SERIF_HEADLINE.has(name);
  return SERIF_FAMILIES.has(name);
}

// Pila de titulares: una direccion nueva resuelve a su fuente propia; el
// catalogo antiguo sigue resolviendo a su pila de sistema.
function headlineFamily(name: string): string {
  if (isDirection(name)) return HEADLINE_FAMILY[name]!;
  return FAMILY_FALLBACK[name] ?? SANS;
}

// Pila de cuerpo: una direccion nueva trae su propia fuente de cuerpo; el
// catalogo antiguo usa la misma pila que antes (sans si el titular era serif,
// si no la pila de la familia).
function bodyFamilyFor(name: string): string {
  if (isDirection(name)) return BODY_FAMILY[name]!;
  return isSerif(name) ? SANS : (FAMILY_FALLBACK[name] ?? SANS);
}

// `@font-face` de las cinco direcciones. `font-display: swap` evita el texto
// invisible mientras carga el .ttf; el origen es siempre el dominio del
// sitio (`/fonts/<archivo>.ttf`), copiado ahi por el release.
const FONT_FACES = `@font-face{font-family:"Gloock";src:url("/fonts/Gloock-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Crimson Pro";src:url("/fonts/CrimsonPro-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Crimson Pro";src:url("/fonts/CrimsonPro-Bold.ttf") format("truetype");font-weight:700;font-style:normal;font-display:swap}
@font-face{font-family:"Libre Baskerville";src:url("/fonts/LibreBaskerville-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Instrument Sans";src:url("/fonts/InstrumentSans-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Instrument Sans";src:url("/fonts/InstrumentSans-Bold.ttf") format("truetype");font-weight:700;font-style:normal;font-display:swap}
@font-face{font-family:"Lora";src:url("/fonts/Lora-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Lora";src:url("/fonts/Lora-Bold.ttf") format("truetype");font-weight:700;font-style:normal;font-display:swap}
@font-face{font-family:"YoungSerif";src:url("/fonts/YoungSerif-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Outfit";src:url("/fonts/Outfit-Regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Outfit";src:url("/fonts/Outfit-Bold.ttf") format("truetype");font-weight:700;font-style:normal;font-display:swap}
`;

// Archivos .ttf que sirve cada direccion (T-030b). Misma tabla que `FONT_FACES`:
// una direccion lleva el archivo de su titular y los de su cuerpo, incluido el
// Bold cuando la hoja lo declara con `font-weight:700` — si falta, el navegador
// sintetiza la negrita y la fuente pesa mas que la real. El catalogo antiguo
// (T-029) no aparece: no tiene archivo y se sirve con la pila del sistema.
const DIRECTION_FONTS: Record<string, readonly string[]> = {
  editorial: ["Gloock-Regular.ttf", "CrimsonPro-Regular.ttf", "CrimsonPro-Bold.ttf"],
  clasica: ["LibreBaskerville-Regular.ttf", "InstrumentSans-Regular.ttf", "InstrumentSans-Bold.ttf"],
  calida: ["Lora-Regular.ttf", "Lora-Bold.ttf", "InstrumentSans-Regular.ttf", "InstrumentSans-Bold.ttf"],
  moderna: ["InstrumentSans-Regular.ttf", "InstrumentSans-Bold.ttf"],
  rotunda: ["YoungSerif-Regular.ttf", "Outfit-Regular.ttf", "Outfit-Bold.ttf"],
};

/**
 * Archivos .ttf que hay que servir para este tema (T-030b).
 *
 * Lista vacia cuando el tema usa una familia del catalogo antiguo: ese sitio no
 * promete `@font-face`, asi que su release no lleva `fonts/` y sigue funcionando.
 * Es la unica fuente de verdad: `publish` no duplica la tabla.
 */
export function fontsForTheme(theme: Theme): string[] {
  const direction = theme.typography.family;
  if (!isDirection(direction)) return [];
  return [...DIRECTION_FONTS[direction]!];
}

// El radio afecta a bordes de tarjetas, campos y botones: se centraliza.
function radiusValue(radius: Theme["radius"]): string {
  if (radius === "square") return "0";
  if (radius === "pill") return "999px";
  return "12px";
}

// Escala tipografica: multiplica el tamano base sin inventar familias.
// `xlarge` lo usa el preset `bold` (0009_design_catalog.sql): sin entrada aqui
// caia a 1 y el preset mas contundente se pintaba como uno normal.
function scaleValue(scale: string): number {
  const map: Record<string, number> = { compact: 0.94, normal: 1, comfortable: 1.06, large: 1.14, xlarge: 1.24 };
  return map[scale] ?? 1;
}

/**
 * Hoja del tema.
 *
 * motion es el dial del documento (`design.dials.motion`, 0–10). No está en
 * `theme`, así que se pasa aparte; sin él se asume 0 (nada se mueve), que es lo
 * seguro para cualquier llamador que no lo conozca.
 */
/**
 * MOVIMIENTO POR TRAMOS DE DIAL (T-035).
 *
 * El dial motion (0-10) existía en el esquema, viajaba en el documento y no lo
 * leía nadie: la hoja no tenía ni un @keyframes. Aquí se convierte en tres
 * tramos, y cada uno dice por qué:
 *
 * - motion <= 1: NADA. Es la opción honesta: un negocio serio no quiere que su
 *   página se mueva, y mover sin motivo distrae de leer.
 * - motion 2-5: revelado al entrar en pantalla y micro-animaciones de hover.
 *   Suficiente para que la página no parezca un PDF, sin llamar la atención
 *   sobre sí misma.
 * - motion >= 6: además, marquesina y carrusel con scroll-snap. Es lo que
 *   piden las referencias del dueño (bandas de palabras, galerías que se
 *   arrastran) y solo tiene sentido cuando el preset declara que quiere ruido.
 *
 * NADA DE ESTO MUEVE LAYOUT: todo es transform y opacity, que se componen en
 * la GPU y no obligan a recalcular la página en cada fotograma.
 *
 * El revelado va con animation-timeline: view(), que no necesita JavaScript
 * (la CSP no deja meterlo). Va dentro de @supports y con el estado final como
 * valor por defecto: si el navegador no entiende la línea de tiempo, el bloque
 * se ve entero desde el principio. Nunca se oculta contenido a quien no puede
 * revelarlo.
 */
function movimiento(theme: Theme, motion: number): string {
  if (!Number.isFinite(motion) || motion <= 1) return "";
  const alto = motion >= 6;
  const s = scaleValue(theme.typography.scale);

  // Tramo bajo: revelado y hover. animation-range entra en el 15 % del bloque
  // y termina al 60 %: entra cuando ya se ve, no cuando asoma por abajo.
  const revelado = `
/* Revelado al entrar en pantalla. la directiva animation-timeline:view() ata la animación
   al paso del bloque por el viewport, sin JavaScript. */
@supports (animation-timeline: view()){
.reveal,.text,.features,.gallery,.metrics,.testimonials,.faq,.contact,.cta-block{animation:reveal-up .9s cubic-bezier(.22,.61,.36,1) both;animation-timeline:view();animation-range:entry 15% cover 60%}
}
@keyframes reveal-up{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
/* Hover con criterio: la foto se acerca muy poco (1.04 como máximo, más se nota
   como salto), el enlace subraya creciendo y el botón se rellena. */
.gallery img,.hero--photo img{transition:transform 420ms cubic-bezier(.22,.61,.36,1),filter 420ms ease}
.gallery img:hover,.hero--photo img:hover{transform:scale(1.04)}
a{position:relative}
a::after{content:"";position:absolute;left:0;right:0;bottom:-2px;height:1px;background:currentColor;transform:scaleX(0);transform-origin:left;transition:transform 240ms ease}
a:hover::after,a:focus-visible::after{transform:scaleX(1)}
.btn,.cta a{transition:background-color 220ms ease,color 220ms ease,border-color 220ms ease,transform 220ms ease}
.btn:hover,.cta a:hover{transform:translateY(-2px)}
`;

  if (!alto) return revelado;

  // Tramo alto: además, marquesina y carrusel. El «asomo» (peek) de la foto
  // siguiente es lo que invita a arrastrar; sin él, una galería con scroll no
  // se descubre y el visitante se queda en la primera foto.
  return revelado + `
/* --- Marquesina (motion >= 6) -------------------------------------------
   Una banda de palabras o logos en movimiento continuo. El contenido se
   duplica en el marcado con aria-hidden="true" (ver MarqueeBand): el lector de
   pantalla lee la lista una vez. El recorrido es -50 %, que es exactamente una
   copia: en cuanto la primera sale, la segunda está en su sitio y el bucle no
   tiene costura. will-change:transform se pone solo aquí, donde de verdad se
   anima algo en cada fotograma. */
.marquee{overflow:hidden;border-block:1px solid color-mix(in srgb,var(--ink) 12%,transparent);padding-block:1.1rem;background:color-mix(in srgb,var(--ink) 4%,var(--ground))}
.marquee__track{display:flex;gap:3rem;width:max-content;animation:marquee 28s linear infinite;will-change:transform}
.marquee__group{display:flex;gap:3rem;white-space:nowrap;}
.marquee__track > *{white-space:nowrap;font-weight:700;font-size:calc(1.05rem * ${s});letter-spacing:.02em;opacity:.8}
@keyframes marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.marquee:hover .marquee__track{animation-play-state:paused}

/* --- Galería como carrusel (motion >= 6) --------------------------------
   Carrusel nativo: scroll-snap y arrastre del dedo. No hay librería ni
   JavaScript; las flechas, si el navegador las soporta, son ::scroll-button()
   dentro de @supports, así que sin soporte simplemente no aparecen (se
   arrastra) en vez de quedar botones muertos. */
.gallery{scroll-snap-type:x mandatory;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;display:flex;gap:calc(var(--gap) * .22);padding-bottom:.6rem}
.gallery img{scroll-snap-align:center;flex:0 0 min(78%,520px);aspect-ratio:1}
/* El asomo: la siguiente foto entra un poco en el encuadre. */
.gallery img{scroll-margin-inline:calc(var(--gap) * .3)}
@supports (scroll-snap-type:x mandatory){
.gallery{grid-template-columns:none}
}
@supports selector(::scroll-button(*)){
.gallery{scroll-buttons:"‹" "›"}
.gallery::scroll-button(left){content:"‹";background:var(--ground);color:var(--ink);border:1px solid color-mix(in srgb,var(--ink) 25%,transparent);border-radius:50%;width:44px;height:44px;cursor:pointer}
.gallery::scroll-button(right){content:"›";background:var(--ground);color:var(--ink);border:1px solid color-mix(in srgb,var(--ink) 25%,transparent);border-radius:50%;width:44px;height:44px;cursor:pointer}
}

/* --- Portada con parallax suave -----------------------------------------
   Solo la variante band: la foto va debajo del titular y se queda fija
   (position:sticky) mientras el texto sigue subiendo. Es un parallax con dos
   líneas de CSS y sin JavaScript; en las demás variantes la foto ocupa su
   columna y fijarla rompería la composición. */
.hero--band.hero--photo img{position:sticky;top:0;align-self:start}
`;
}

export function themeCss(theme: Theme, motion = 0): string {
  const r = radiusValue(theme.radius);
  const s = scaleValue(theme.typography.scale);
  // Margenes y separacion vienen del documento y estan acotados por el esquema.
  const margin = theme.spacing.margin;
  const gap = theme.spacing.sectionGap;
  const direction = theme.typography.family;
  const serifHeadings = isSerif(direction);
  const headlineStack = headlineFamily(direction);
  const bodyFamily = bodyFamilyFor(direction);
  // Cuando el preset empareja serif + sans, la regla de titulares se emite
  // ANTES del cuerpo. No es capricho: `theme.test.mjs` decide si una familia es
  // serif leyendo la PRIMERA declaracion `font-family:` de la hoja.
  const headline = serifHeadings ? `h1,h2,h3,blockquote{font-family:${headlineStack}}\n` : "";
  // Las cinco direcciones nuevas traen sus .ttf: el @font-face solo se emite
  // cuando el tema usa una de ellas. El catalogo antiguo (T-029) no tiene
  // archivo propio y sigue prometiendo solo su pila de sistema: emitirle un
  // @font-face sin fuente servida repetiria el fallo de `document.fonts` vacio.
  const faces = isDirection(direction) ? FONT_FACES : "";
  return `${faces}:root{

--ground:${theme.colors.ground};
--ink:${theme.colors.ink};
--accent:${theme.colors.accent};
--radius:${r};
--margin:${margin}px;
--gap:${gap}px;
}
*{box-sizing:border-box}
${headline}body{margin:0;background:var(--ground);color:var(--ink);font-family:${bodyFamily};font-size:calc(16px * ${s});line-height:1.6;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased}
/* Escala de display: el titular manda y el resto acompana. Con clamp() el
   tamano deja de depender del ancho de escritorio y el movil no se rompe. */
h1,h2,h3{line-height:1.1;margin:0 0 .5em;text-wrap:balance}
h1{font-size:calc(clamp(2.4rem,4.6vw,3.6rem) * ${s});letter-spacing:-.03em;font-weight:800}
h2{font-size:calc(clamp(1.8rem,3.4vw,2.8rem) * ${s});letter-spacing:-.025em;font-weight:750}
h3{font-size:calc(1.2rem * ${s});letter-spacing:-.01em;font-weight:700}
p{margin:0 0 1em;max-width:68ch;text-wrap:pretty}
a{color:var(--accent);text-decoration-thickness:.08em;text-underline-offset:.15em}
img{max-width:100%;height:auto}
/* Foco visible en todo el sitio: quien navega con teclado necesita saber
   donde esta. Es una regla, no un detalle de un boton concreto. */
a:focus-visible,button:focus-visible,summary:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:2px}
/* RITMO VERTICAL CON DOS VARIABLES (criterio 6 del 29-nov).
   Antes cada seccion escribia su \`padding-block\` y dos secciones seguidas
   SUMABAN los dos colchones: entre «qué puedes tomar» y «cómo empezar» quedaban
   ~340 px de fondo vacío, media pantalla de negro muerto.
   Ahora cada seccion declara cuanto respira con \`--pad-arriba\` y
   \`--pad-abajo\`, y el aire de arriba lo reparte una sola regla: cuando una
   seccion va detras de otra entra con medio \`gap\`. Las variables van dentro de
   \`:where()\` para que \`section + section\` (dos elementos) pueda ganarlas: si
   fueran clases normales, el colchon propio de la seccion ganaria siempre y la
   regla del hermano no serviria de nada. */
section{padding:calc(var(--gap) * var(--pad-arriba, 1)) var(--margin) calc(var(--gap) * var(--pad-abajo, 1));max-width:1140px;margin-inline:auto}

/* Dos escalones de ritmo, ahora como datos de cada seccion. Las de contenido
   respiran mas y las de servicio menos, y ese contraste es lo que marca el
   compas de la pagina. */
:where(.features,.gallery,.pricing){--pad-arriba:1.2;--pad-abajo:1.2}
:where(.faq,.contact){--pad-arriba:.7;--pad-abajo:.7}
/* Ninguna seccion que va detras de otra paga dos veces el mismo aire. */
section + section{padding-top:calc(var(--gap) * .5)}

/* Etiqueta de seccion: el hilo conductor del ritmo editorial. */
.section-eyebrow{display:block;text-transform:uppercase;letter-spacing:.18em;font-size:.78rem;font-weight:700;color:var(--accent);margin-bottom:.9rem}
/* Abridor de seccion. El esquema del sitio no tiene campo de etiqueta y aqui no
   se inventa copy, asi que el eyebrow se dibuja: una raya de acento del mismo
   ancho en las nueve secciones que abren con titular. Es el recurso que
   sustituye al h2 pelado que arrancaba cada bloque a peso igual. */
section[data-section-id]>h2::before{content:"";display:block;width:clamp(28px,4vw,44px);height:.22rem;margin:0 0 1.1rem;border-radius:min(2px,var(--radius));background:var(--accent)}
/* FILETE DEL CIERRE (criterio 5 del 29-nov).
   El cierre centra su titular, así que su filete tiene que quedar centrado con
   él. La regla de antes —\`.cta-block>h2::before{margin-inline:auto}\`— NO se
   aplicaba: la regla base de arriba es más específica (cuenta un elemento más por
   el \`section\`), así que su \`margin:0 0 1.1rem\` ganaba y el filete se quedaba
   pegado al borde izquierdo de la caja del titular mientras el texto iba
   centrado: medido en Chrome, 50 px de desalineación. Ahora el selector lleva
   la sección Y la clase, así que gana por especificidad y no por orden.
   La prueba lo resuelve con la cascada real (ver filete-cierre.test.mjs). */
section.cta-block[data-section-id]>h2::before{margin-inline:auto;background:var(--ground)}

/* Cta pinta un <a class="cta">, no un enlace dentro de .cta: el selector
   .cta a nunca casaba y los botones salian como enlace subrayado. Se conserva
   la forma antigua por si algun preset envuelve el boton. */
.btn,.cta a,.cta,button[type=submit]{display:inline-flex;align-items:center;gap:.6em;background:var(--accent);color:var(--ground);padding:.85em 1.5em;border:0;border-radius:var(--radius);font:inherit;font-weight:650;letter-spacing:-.01em;text-decoration:none;cursor:pointer;transition:transform 160ms ease,opacity 160ms ease}
.btn:hover,.cta a:hover,.cta:hover,button[type=submit]:hover{transform:translateY(-1px);opacity:.92}
/* La flecha es la pista de que aquello se pulsa. content y no un icono: la
   CSP no admite data: y no se sirven imagenes decorativas. */
.cta a::after,.cta::after{content:"\\2192";font-weight:400;transition:transform 160ms ease}
.cta a:hover::after,.cta:hover::after{transform:translateX(3px)}
` + themeLayoutCss(theme) + movimiento(theme, movimientoEfectivo(theme, motion)) + direccionCss(theme);
}

// ---------------------------------------------------------------------------
// Maquetacion de secciones. Se mantiene aparte para que el bloque de arriba
// quede legible; \`themeCss\` (unico export que usan el renderer y el editor)
// concatena esta parte al final.
// ---------------------------------------------------------------------------
function themeLayoutCss(theme: Theme): string {
  const s = scaleValue(theme.typography.scale);
  return `/* Hero: UNA composición por variante (T-032).
   Antes el marcado podía llevar dos variantes a la vez (\`hero--graphic\` +
   \`hero--image\`): la decoración del gráfico se peleaba con la foto y el
   círculo salía cortado por el borde. Ahora la variante decide la ESTRUCTURA
   —columnas, dónde va la foto, alineación y escala del titular— y
   \`hero--photo\` solo dice si hay foto dentro. */
/* El hero declara su respiro con las mismas variables que el resto: así una
   sección que vaya detrás de él (o él detrás de otra, que no pasa) no suma dos
   colchones. */
.hero{position:relative;min-height:74vh;display:flex;flex-direction:column;justify-content:flex-end;align-items:flex-start;gap:0;--pad-arriba:1.6;--pad-abajo:1.2;background-color:var(--ground)}
.hero > *{position:relative;z-index:10}
/* Contraste tipográfico de verdad: titular de cartel contra texto pequeño. */
.hero h1{font-size:calc(clamp(2.8rem,5.6vw,4.6rem) * ${s});letter-spacing:-.03em;line-height:.98;font-weight:800;max-width:22ch;margin-bottom:.3em}
.hero p{font-size:calc(1.15rem * ${s});opacity:.75;max-width:46ch;margin-bottom:0}
.hero .cta,.cta-block .cta{margin-top:2.2rem}
.hero img{width:100%;height:auto;border-radius:min(12px,var(--radius));object-fit:cover}

/* IMAGEN DE PORTADA: grande de verdad. Regla del dueño: ≥45 % del ancho en
   escritorio y 420 px de alto mínimo; nunca una miniatura al lado del titular. */
.hero--photo img{aspect-ratio:16/9;min-height:420px}

/* Dos columnas, la foto pesa menos que el titular (image) o más (offset). */
.hero--image.hero--photo{display:grid;grid-template-columns:1.05fr .95fr;align-items:center;gap:calc(var(--gap) * .6)}
.hero--offset.hero--photo{display:grid;grid-template-columns:.85fr 1.15fr;align-items:start;gap:calc(var(--gap) * .6)}
/* La foto va primero en el marcado visual: el titular arranca desplazado hacia
   abajo, así el bloque de texto queda a distinta altura que la imagen. */
.hero--offset.hero--photo img{order:-1;align-self:center}
.hero--offset.hero--photo > div{padding-top:calc(var(--gap) * 1.2)}

/* Banda: titular arriba y la foto a sangre debajo, 16:9. Es la composición que
   evita la miniatura al lado del texto sin renunciar a la foto grande. */
.hero--band.hero--photo{display:grid;grid-template-columns:1fr;gap:calc(var(--gap) * .8);justify-items:stretch}
.hero--band.hero--photo img{aspect-ratio:21/9;min-height:420px}

/* Fondo a sangre con panel sólido detrás del texto: el contraste no depende de
   lo que haya en la foto. */
.hero--full.hero--photo{padding-bottom:0;min-height:86vh}
.hero--full.hero--photo img{position:absolute;inset:0;z-index:0;width:100%;height:100%;border-radius:0;object-fit:cover;min-height:420px}
.hero--full.hero--photo > div{z-index:10;margin:calc(var(--gap) * 1.2) 0 calc(var(--gap) * 1.2) max(0px,calc((100% - 62rem) / 2));padding:calc(var(--gap) * .8) calc(var(--gap) * .9);border-radius:min(14px,var(--radius));background:var(--ground)}

/* Centrada: sin foto, titular al centro. */
.hero--center{text-align:center;align-items:center}
.hero--center h1,.hero--center p{margin-inline:auto}

/* Centrada SOBRE foto (fase 2b): la foto va a sangre de fondo y el titular
   grande se queda centrado encima, sobre un panel del color del fondo para que
   el contraste no dependa de lo que salga en la imagen. Es la misma receta que
   \`hero--full\`, pero con el texto al centro y sin desplazarlo a la izquierda.
   Reglas nuevas: las de \`hero--center\` y \`hero--full\` de arriba no se tocan. */
.hero--center.hero--photo{display:grid;place-items:center;justify-items:center;min-height:86vh;padding-bottom:calc(var(--gap) * 1.2);overflow:hidden}
.hero--center.hero--photo img{position:absolute;inset:0;z-index:0;width:100%;height:100%;border-radius:0;object-fit:cover;min-height:420px}
.hero--center.hero--photo > div{z-index:10;max-width:46rem;padding:calc(var(--gap) * .8) calc(var(--gap) * .9);border-radius:min(14px,var(--radius));background:var(--ground)}
.hero--center.hero--photo h1{max-width:22ch;margin-inline:auto}

/* Gráfica: sin foto. La retícula NO es un fondo rayado que cruza la portada (se
   leía como guía de maqueta): es un marco de dos filetes que enmarca el titular
   y una barra de acento que lo abre. Todo sale de --ink y --accent al 12 %, así
   que el par titular/fondo y su contraste AA no cambian. */
.hero--graphic{min-height:78vh;overflow:hidden}
.hero--graphic:not(.hero--center) > div{position:relative;z-index:10;border-left:2px solid color-mix(in srgb,var(--accent) 70%,transparent);padding-left:calc(var(--gap) * .55)}
.hero--graphic::after{content:"";position:absolute;z-index:0;pointer-events:none;top:50%;right:0;width:min(46vw,420px);aspect-ratio:1;border-radius:50%;transform:translate(38%,-50%);border:1px solid color-mix(in srgb,var(--accent) 55%,transparent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.hero--graphic > div::before{content:"";display:block;width:clamp(56px,8vw,112px);height:.55rem;margin-bottom:1.4rem;border-radius:min(var(--radius),3px);background:var(--accent)}
.hero--graphic h1{font-size:calc(clamp(3rem,7.4vw,6rem) * ${s});max-width:15ch}
.hero--graphic.hero--center > div{position:relative;z-index:10}
.hero--graphic.hero--center > div::before{margin-inline:auto}

/* Ventajas en bento: seis columnas, la primera pieza ocupa cuatro y el resto
   dos. No es una rejilla uniforme de tarjetas iguales, que es el tic que hace
   que todos los sitios parezcan el mismo.
   El adorno se acota con \`:not(.features--steps)\` a proposito: antes
   \`.features li:nth-child(6n+2)::before\` (especificidad 0,2,2) ganaba a
   \`.features--steps li::before\` (0,1,2) y los pasos 02 y 03 se pintaban como un
   circulo y un cuadrado en vez de numerarse. */
.features ul,.features>ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(6,1fr);gap:calc(var(--gap) * .3)}
.features li{grid-column:span 2;position:relative;display:flex;flex-direction:column;padding:1.7rem;border:1px solid color-mix(in srgb,var(--ink) 12%,transparent);border-radius:min(12px,var(--radius));background:color-mix(in srgb,var(--ink) 3%,var(--ground));transition:transform 180ms ease,opacity 180ms ease}
.features:not(.features--steps) li:first-child{grid-column:span 4;grid-row:span 2;justify-content:flex-end;padding:2.2rem;background:color-mix(in srgb,var(--accent) 10%,var(--ground));border-color:color-mix(in srgb,var(--accent) 32%,transparent)}
.features:not(.features--steps) li:first-child h3{font-size:calc(1.7rem * ${s})}
.features li:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--accent) 45%,transparent)}
/* Marca de la tarjeta: un filete corto de acento, no un icono.
   ANTES era un cuadro con un glifo unicode dentro (◆ ● ■ ▲ ◇ ○). Un glifo
   haciendo de icono es el tic que delata a un generador: no hay juego de iconos
   y el caracter se pinta distinto en cada plataforma. Tampoco se dibuja un icono
   con CSS: la CSP solo permite self y https:, asi que no hay SVG en linea ni
   data URI, y un icono falso es peor que ninguno. Un filete es tipografia. */
.features:not(.features--steps) li::before{content:"";display:block;width:2.4rem;height:2px;margin-bottom:1.1rem;border-radius:0;background:var(--accent)}
/* T-033: features--cards es la rejilla uniforme de tarjetas, sin la pieza
   grande del mosaico y sin el numero de los pasos.
   El selector es \`.features.features.features--cards li:first-child\` y son TRES
   clases, no dos. La cuenta, para no tener que recontarla:
   - Mosaico, \`.features:not(.features--steps) li:first-child\`: una clase
     (\`:not()\` cuenta su argumento, y ese es el paso que se olvida) mas otras
     dos clases dan 0,3,0; mas \`li\` y \`:first-child\` dan 0,4,1.
   - Con DOS clases, \`.features.features--cards li:first-child\`, sale 0,3,1 y
     pierde: la primera tarjeta conserva span 4 / span 2, el relleno de 2.2rem
     y el fondo de acento, y deja un hueco en la rejilla.
   - Con TRES, \`.features.features.features--cards li:first-child\`, sale 0,4,1:
     empata con el mosaico y gana por orden, porque esta regla va despues.
   El mosaico normal no cambia: la clase repetida solo existe en \`--cards\`. */
.features--cards ul{grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))}
.features.features.features--cards li,.features.features.features--cards li:first-child{grid-column:span 1;grid-row:span 1;padding:1.6rem;background:color-mix(in srgb,var(--ink) 3%,var(--ground));border:1px solid color-mix(in srgb,var(--ink) 12%,transparent);border-color:color-mix(in srgb,var(--ink) 12%,transparent)}
.features.features.features--cards li:first-child h3{font-size:1.15rem}
.features--cards li::before{display:none}
.features h3{font-size:calc(1.15rem * ${s});margin-bottom:.45em}
.features p{margin:0;opacity:.78;font-size:.95em;max-width:46ch}

/* Pasos numerados: el mismo componente con la clase features--steps cuando el
   id de la seccion dice que es un proceso. Los numeros son texto de CSS, no
   HTML: asi el lector de pantalla no lee "01" antes de cada titular. */
.features--steps ul{counter-reset:step;grid-template-columns:repeat(3,1fr);gap:calc(var(--gap) * .34)}
/* Reset completo: sin \`grid-column\` heredado, sin fondo de tarjeta y sin radio
   de 999px, que con \`pill\` dibujaba un arco suelto encima de cada paso. */
.features--steps li{grid-column:auto;grid-row:auto;counter-increment:step;border:0;border-top:1px solid color-mix(in srgb,var(--ink) 18%,transparent);border-radius:0;background:none;padding:1.2rem 0 0}
.features--steps li::before{content:counter(step,decimal-leading-zero);display:block;width:auto;height:auto;background:none;color:var(--accent);border-radius:0;place-items:initial;margin-bottom:.6rem;font-size:calc(2.6rem * ${s});font-weight:800;letter-spacing:-.04em;line-height:1}
.features--steps li:hover{transform:none;border-color:color-mix(in srgb,var(--accent) 60%,transparent);border-radius:0}
.features--steps h3{font-size:calc(1.25rem * ${s})}

/* Precios: las tarjetas se igualan en alto y el precio manda. */
.pricing{display:grid;gap:calc(var(--gap) * .42);grid-template-columns:repeat(auto-fit,minmax(250px,1fr));align-items:stretch}
.pricing__plan{display:flex;flex-direction:column;padding:1.9rem;border:1px solid color-mix(in srgb,var(--ink) 14%,transparent);border-radius:min(12px,var(--radius));background:var(--ground)}
.pricing__plan h3{font-size:calc(1.05rem * ${s});text-transform:uppercase;letter-spacing:.08em;opacity:.7;margin-bottom:.6em}
.pricing__price{font-size:calc(2.4rem * ${s});font-weight:700;line-height:1;margin:0 0 1.2em}
.pricing__plan ul{list-style:none;margin:0;padding:0;display:grid;gap:.55em;font-size:.95em}
.pricing__plan li{padding-left:1.5em;position:relative}
.pricing__plan li::before{content:"";position:absolute;left:0;top:.55em;width:.5em;height:.5em;border-radius:50%;background:var(--accent)}
.pricing__plan--featured{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent);background:color-mix(in srgb,var(--accent) 7%,var(--ground))}
.pricing__plan--featured h3{opacity:1;color:var(--accent)}

/* Carta de precios (T-037): filas separadas por filetes, nombre grande, precio a
   la derecha y duración debajo. No es la rejilla de tarjetas: una carta se lee de
   arriba abajo, así que la sección deja de repartir columnas. Todo sale de
   --ink, --accent y --ground: ningún color propio. */
.pricing--carta{display:block;grid-template-columns:none;--pad-arriba:1.2;--pad-abajo:1.2}
.pricing--carta dl{margin:0;display:grid;gap:0;max-width:64ch}
.pricing__row{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"nombre precio" "descripcion precio";column-gap:calc(var(--gap) * .5);align-items:baseline;padding-block:1.05rem;border-top:1px solid color-mix(in srgb,var(--ink) 15%,transparent)}
.pricing--carta dl>div:last-child{border-bottom:1px solid color-mix(in srgb,var(--ink) 15%,transparent)}
.pricing__name{grid-area:nombre;font-size:calc(1.15rem * ${s});font-weight:700;letter-spacing:-.01em}
.pricing__desc{grid-area:descripcion;margin:0;font-size:.95em;opacity:.75;max-width:52ch}
.pricing__amount{grid-area:precio;margin:0;display:grid;gap:.15rem;justify-items:end;text-align:right}
.pricing__amount .pricing__price{font-size:calc(1.45rem * ${s});font-weight:700;line-height:1;color:var(--accent)}
.pricing__duration{font-size:.85em;opacity:.65}
.pricing__row--destacado{background:color-mix(in srgb,var(--accent) 6%,transparent)}
.pricing__row--destacado .pricing__name{color:var(--accent)}

/* Equipo (T-037): fichas de persona con filete de acento arriba. La foto es
   opcional; sin retrato real la ficha se pinta sin hueco ni avatar de banco. */
.team{--pad-arriba:1.1;--pad-abajo:1.1}
.team ul{list-style:none;margin:0;padding:0;display:grid;gap:calc(var(--gap) * .34);grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}
.team li{display:grid;gap:.45rem;align-content:start;padding-top:1rem;border-top:2px solid var(--accent)}
.team img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:min(12px,var(--radius));display:block;margin-bottom:.35rem}
.team h3{font-size:calc(1.1rem * ${s});margin:0}
.team__role{margin:0;font-size:.85em;letter-spacing:.12em;text-transform:uppercase;opacity:.7}
.team__bio{margin:0;font-size:.95em;opacity:.78;max-width:46ch}

/* Horario e información práctica (T-037): pares etiqueta/valor con filetes. La
   etiqueta en versalitas y el dato en el tamaño del cuerpo. */
.hours{--pad-arriba:.9;--pad-abajo:.9}
.hours dl{margin:0;display:grid;max-width:64ch}
.hours__row{display:grid;grid-template-columns:minmax(0,.45fr) minmax(0,1fr);gap:calc(var(--gap) * .35);align-items:baseline;padding-block:.85rem;border-top:1px solid color-mix(in srgb,var(--ink) 14%,transparent)}
.hours dl>div:last-child{border-bottom:1px solid color-mix(in srgb,var(--ink) 14%,transparent)}
.hours dt{font-size:.8rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;opacity:.7}
.hours dd{margin:0}

/* Visor de fotos (T-037): lo crea site.js al pulsar una foto de la galería, y
   solo existe si hay JavaScript. Aquí va su estilo; sin JS no hay elemento y la
   galería se ve tal cual. */
html.vista-abierta{overflow:hidden}
.vista{position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:max(var(--margin),4vw);background:color-mix(in srgb,var(--ink) 94%,var(--ground))}
.vista img{max-width:100%;max-height:80vh;width:auto;height:auto;object-fit:contain;border-radius:min(10px,var(--radius))}
.vista button{background:var(--ground);color:var(--ink);border:0;border-radius:var(--radius);padding:.6em 1.1em;font:inherit;font-weight:650;cursor:pointer}
.vista__cerrar{position:absolute;top:max(var(--margin),2vw);right:max(var(--margin),2vw)}
.vista__prev,.vista__next{position:absolute;top:50%;transform:translateY(-50%)}
.vista__prev{left:max(var(--margin),2vw)}
.vista__next{right:max(var(--margin),2vw)}
.vista__contador{position:absolute;bottom:max(var(--margin),2vw);left:50%;transform:translateX(-50%);margin:0;color:var(--ground);font-size:.9em}
.gallery img[role=button]{cursor:zoom-in}
.gallery img[role=button]:focus-visible{outline:3px solid var(--accent);outline-offset:3px}

/* Testimonios (T-025): tarjetas de cita con nombre y rol, sin foto. Todo sale
   de --ink, --accent y --ground: ningun color propio. */
.testimonials{--pad-arriba:1.2;--pad-abajo:1.2}
.testimonials ul{list-style:none;margin:0;padding:0;display:grid;gap:calc(var(--gap) * .3);grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
.testimonials li{display:flex;padding:1.7rem;border:1px solid color-mix(in srgb,var(--ink) 12%,transparent);border-radius:min(12px,var(--radius));background:color-mix(in srgb,var(--ink) 3%,var(--ground))}
.testimonials figure{margin:0;display:flex;flex-direction:column;justify-content:space-between;gap:1.2rem}
.testimonials blockquote{margin:0;font-size:calc(1.08rem * ${s});line-height:1.55}
.testimonials blockquote::before{content:"\\201C";display:block;color:var(--accent);font-size:2.4em;line-height:.6;margin-bottom:.2em}
.testimonials figcaption{display:grid;gap:.15rem;font-size:.92em}
.testimonials__name{font-weight:700}
.testimonials__role{opacity:.65}

/* Cifras (T-025): la cifra manda y la etiqueta va debajo. \`dt\` va antes en
   el marcado para que el lector de pantalla lea etiqueta y valor en orden. */
.metrics{--pad-arriba:.9;--pad-abajo:.9}
.metrics dl{margin:0;display:grid;gap:calc(var(--gap) * .3);grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}
.metrics__item{display:flex;flex-direction:column-reverse;gap:.35rem;padding-top:1rem;border-top:2px solid var(--accent)}
.metrics dd{margin:0;font-size:calc(2.6rem * ${s});font-weight:800;letter-spacing:-.03em;line-height:1;color:var(--accent)}
.metrics dt{font-size:.95em;opacity:.75}

/* Galeria: rejilla uniforme, sin huecos ni saltos de alto. El radio de la
   foto no es el del boton: con \`pill\` cada imagen de 333x250 salia como una
   elipse y perdia las esquinas de un original cuadrado. */
/* Rejilla con fotos CUADRADAS de al menos 200px (pedido del dueño): antes la
   galería usaba una proporción 4:3 y el suelo de 220px no impedía que en
   pantallas anchas las fotos se repartieran en más columnas de las pedidas.
   \`minmax(min(200px,100%),1fr)\` fija el suelo en 200px sin desbordar en un
   móvil estrecho: en anchos de lectura salen 2-3 columnas. */
.gallery{display:grid;gap:calc(var(--gap) * .22);grid-auto-rows:1fr;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))}
.gallery img{width:100%;height:100%;object-fit:cover;border-radius:min(12px,var(--radius));display:block;aspect-ratio:1}
/* T-033: gallery--grid es la rejilla uniforme. El catálogo la declara de forma
   explícita, así que tiene regla propia: heredarla del selector base la dejaba
   sin CSS que la nombrara y el preset pasaba a depender de un detalle ajeno. */
.gallery--grid{grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))}
/* T-036: el contenedor es enfocable (tabindex=0) porque con motion alto se
   convierte en carrusel y las fotos de fuera no se alcanzan de otro modo. Un
   elemento enfocable necesita foco VISIBLE: sin él, quien navega con teclado
   pulsa Tab y no sabe dónde está. Se dibuja con el acento del tema, no con el
   anillo azul del navegador, para no romper la paleta. */
.gallery:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:min(12px,var(--radius))}
/* Ritmo en la galería: la primera foto ocupa dos columnas. Una rejilla
   uniforme de cuadradas iguales es justo lo que hace que todas las webs
   parezcan la misma; la pieza grande da entrada y las demás acompañan. */
@media (min-width:720px){
/* T-036: la pieza grande del mosaico, solo desde 720 px. Antes no estaba detrás
   de ninguna media query y a 390 px pedía dos columnas sobre una rejilla de una,
   así que la primera foto se salía de su caja. */
.gallery--mosaic img:first-child{grid-column:span 2;grid-row:span 2;aspect-ratio:1}

.gallery img:first-child{grid-column:span 2;aspect-ratio:2/1}
}
/* Las secciones de contenido no llevan foto: numeración y tipografía. */
.features img,.process img{display:none}
/* T-033: gallery--mosaic da la vuelta al patrón: la primera foto ocupa 2x2 y
   el resto se apila en una torre a su lado. Frente a la rejilla uniforme, el
   ojo entra por la pieza grande.
   T-043a FASE 3: el mosaico tiene sus propios HUECOS y TAMAÑOS, y por eso no
   hereda los de la rejilla uniforme. El hueco sube a .3 (frente a .22): las
   piezas del mosaico no comparten ni alto ni ancho, así que con el hueco
   apretado de la rejilla uniforme las juntas se leen como un solo bloque
   partido. El suelo de fila (140 px) es lo que hace que la torre tenga ritmo
   aunque las fotos vengan de recortes distintos. */
.gallery--mosaic{grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr));grid-auto-rows:minmax(140px,auto);gap:calc(var(--gap) * .3)}
/* La pieza grande de mosaico NO va aquí: a 390 px, un span de dos columnas sobre
   una rejilla de una empuja la foto fuera de la caja. Se aplica dentro de la
   media query de escritorio, unas líneas más abajo. */
.gallery--masonry img{aspect-ratio:3/4}
.gallery--wide{grid-template-columns:1fr}
.gallery--wide img{aspect-ratio:21/9}

/* T-043a FASE 3: PROPORCIÓN POR FOTO (apaisada, cuadrada, retrato).
   La decide el documento foto a foto y la pinta el componente con una clase de
   lista cerrada (gallery__img--apaisada / --cuadrada / --retrato). Ninguna otra
   pieza de la hoja sabe de proporciones: si no hay clase, manda la variante.
   ESPECIFICIDAD (0,3,1), y no es capricho: la clase del modificador va repetida
   para ganar SIN DEPENDER DEL ORDEN a las dos reglas que reparten la galería y
   que hoy pesan (0,2,1) —.gallery--mosaic img:first-child y la pieza grande de
   .gallery img:first-child, las dos dentro de la media query de 720 px—. Una
   proporción pedida a mano es una decisión del dueño sobre ESA foto y no una
   decoración de la rejilla: la pieza grande conserva su span 2x2 y su alto pasa
   a ser el que se pidió. Se repite la clase por la misma razón que
   .image__respaldo: subir la especificidad del que gana, no bajarla del que
   pierde (la fase 1 está aprobada y no se toca).
   NO DEFORMA: el recorte lo hace object-fit:cover de .gallery img (0,1,1), que
   no se pisa aquí; aspect-ratio fija la caja y cover encaja la foto dentro sin
   estirarla. Lo comprueba galeria-proporciones.test.mjs midiendo la cascada. */
.gallery img.gallery__img--apaisada.gallery__img--apaisada{aspect-ratio:3/2}
.gallery img.gallery__img--cuadrada.gallery__img--cuadrada{aspect-ratio:1}
.gallery img.gallery__img--retrato.gallery__img--retrato{aspect-ratio:3/4}

/* Imagen suelta: centrada y acotada, nunca a tamaño natural. object-fit no
   hace nada sin dimensiones: sin esto la imagen salia a tamano natural
   (1280 px) y desbordaba el ancho de lectura. */
.image img{width:100%;height:auto;max-width:100%;border-radius:min(12px,var(--radius));display:block;margin-inline:auto;max-height:70vh;object-fit:cover}

/* T-043a fase 2: el VÍDEO de la foto suelta. Se encuadra con las mismas medidas
   que la foto (ancho, alto máximo, radio) para que la sección no cambie de forma
   según lleve una cosa u otra, y comparte su caja, así que el hueco que reserva
   el planificador sigue valiendo. El póster lo pone el componente; aquí solo se
   encuadra el marco.
   El RESPALDO (\`.image__respaldo\`) es la imagen que se ve con «reducir
   movimiento»: va siempre en el marcado, oculta. Necesita (0,3,0) para ganar a
   las dos reglas que lo destapaban: \`.image img{display:block}\` (0,1,1) y, con
   variante, \`.image.image--sangre img\` / \`.image.image--mascara img\` (0,2,1).
   Por eso la clase va repetida —\`.image .image__respaldo.image__respaldo\`— y no
   se baja la especificidad de las variantes: la fase 1 está aprobada y así
   gana el respaldo sin depender del orden de la hoja. */
.image video{width:100%;height:auto;max-width:100%;border-radius:min(12px,var(--radius));display:block;margin-inline:auto;max-height:70vh;object-fit:cover}
.image .image__respaldo.image__respaldo{display:none}

/* T-043a: dos composiciones de la foto suelta, elegidas por la variante de la
   seccion (\`image--sangre\`, \`image--mascara\`).
   SANGRE: se sale de los 1140 px y del relleno lateral de \`section\` y ocupa el
   ancho de la ventana, en 3/2 fijo para que la foto no cambie de alto con el
   ancho. Sin radio ni sombra: un marco redondeado la volveria a meter en la
   caja de la que acaba de salir.
   MASCARA: se queda en el ancho de lectura, pero se disuelve por abajo con un
   degradado de mascara (opaca en la mitad de arriba, transparente en el borde
   inferior), asi se funde con el fondo de la pagina en vez de cortarse con una
   linea dura. Sin borde por la misma razon. */
.image.image--sangre{max-width:none;margin-inline:0;padding-inline:0}
.image.image--sangre img{width:100%;max-width:100%;height:auto;aspect-ratio:3/2;max-height:none;border-radius:0;box-shadow:none;display:block;margin-inline:0;object-fit:cover}
.image.image--mascara img{border:0;border-radius:0;box-shadow:none;-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 45%,transparent);mask-image:linear-gradient(to bottom,#000 0%,#000 45%,transparent)}

/* Texto largo: columna legible y, en escritorio, titular fijo a la izquierda
   con el cuerpo a la derecha, como una pagina "sobre nosotros" editorial.
   La seccion conserva los 1140 px del resto de la pagina: antes esta era la
   unica de 1440 y su columna derecha no casaba con ninguna otra. */
.text:has(h2){display:grid;grid-template-columns:.8fr 1.2fr;gap:calc(var(--gap) * .6)}
.text:has(h2) h2{position:sticky;top:calc(var(--gap) * .5);align-self:start;max-width:16ch}
.text:has(h2) p{max-width:62ch}
/* T-033: el parrafo tambien compone. wide lo lleva a ancho completo con
   tipografia grande; narrow lo encierra en una columna estrecha centrada. */
.text--wide{max-width:none}
.text--wide h2{font-size:calc(clamp(2rem,4vw,3rem) * ${s});max-width:26ch}
.text--wide p{max-width:none;font-size:calc(1.18rem * ${s});line-height:1.65}
.text--narrow{max-width:52ch;margin-inline:auto;font-size:calc(1.06rem * ${s})}

/* Testimonio: cita destacada con su fuente. La medida se acota en la cita, no
   en la seccion: \`section{margin-inline:auto}\` centraba el bloque y lo sacaba
   131 px a la derecha de la retícula que siguen las demas secciones. */
.testimonial blockquote{margin:0 0 1rem;padding-left:1.4rem;border-left:3px solid var(--accent);font-size:calc(1.35rem * ${s});line-height:1.45;max-width:68ch}
.testimonial blockquote p{margin:0;max-width:none}
.testimonial cite{font-style:normal;font-size:.9em;opacity:.65;display:block;max-width:68ch}

/* Preguntas: acordeon nativo, sin JS. El "+" gira a "–" con el propio atributo
   [open]: no hace falta transicion de layout para notar el cambio. */
.faq details{border-bottom:1px solid color-mix(in srgb,var(--ink) 14%,transparent);padding:1.05rem 0;max-width:70ch}
.faq summary{cursor:pointer;font-weight:650;font-size:calc(1.1rem * ${s});list-style:none;display:flex;justify-content:space-between;align-items:center;gap:1rem}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";font-weight:400;opacity:.6;font-size:1.3em;transition:transform 160ms ease}
.faq details[open] summary::after{transform:rotate(45deg)}
.faq details p{margin:.8em 0 0;opacity:.78;max-width:none}

/* Cierre. Antes era un bloque negro con degradado violeta a cian y boton ambar
   escritos a mano (\`#0b0b14\`, \`#7c3aed\`, \`#06b6d4\`, \`#f5a524\`): no dependian
   del tema, asi que los ocho presets terminaban identicos justo en el bloque
   que la gente recuerda. Ahora es la tinta del preset con el acento del preset,
   y cierra a sangre en vez de flotar con 150 px de fondo a los lados. */
.cta-block{position:relative;overflow:hidden;text-align:center;max-width:none;margin-inline:0;--pad-arriba:1.3;--pad-abajo:1.3;padding-inline:max(var(--margin),calc((100% - 1140px) / 2));background:var(--ink);color:var(--ground);border-radius:0}
.cta-block h2{max-width:22ch;margin-inline:auto;color:var(--ground);font-size:calc(clamp(2rem,4.4vw,3.4rem) * ${s})}
.cta-block .cta,.cta-block .cta a{background:var(--accent);color:var(--ground)}
/* CIERRE A SANGRE, EN ACENTO (T-034): cta--block no es decorativa.
   Es el unico bloque a sangre ademas de la portada, y el que cierra la pagina:
   gira el cierre de la tinta del preset al ACENTO para que el final se lea como
   un remate y no como otro bloque oscuro igual que el de al lado. Sin margenes
   laterales y sin radio, de borde a borde.
   CONTRASTE: fondo --accent y texto --ground. Ese par supera 4.5:1 en los ocho
   presets del catalogo (el minimo es warm, 5.01); el par accent/ink no llega a
   3:1 en ninguno, asi que aqui NO se usa --ink. Lo comprueba
   contraste-cta.test.mjs leyendo estas mismas declaraciones. */
.cta--block{max-width:none;margin-inline:0;border-radius:0;padding-inline:max(var(--margin),calc((100% - 1140px) / 2));background:var(--accent);color:var(--ground)}
/* Titular a escala de display: mas grande que el cierre normal (3.4rem), para
   que el remate se note antes de leerlo. */
.cta--block h2{max-width:20ch;color:var(--ground);font-size:calc(clamp(2.4rem,5.4vw,4.2rem) * ${s});letter-spacing:-.03em;line-height:1}
/* Boton invertido: fondo del tema y texto del acento. Mismo par, al reves. */
.cta--block .cta,.cta--block .cta a{background:var(--ground);color:var(--accent);border:2px solid var(--ground)}
.cta--block .cta a:hover,.cta--block .cta a:focus-visible{background:var(--accent);color:var(--ground);border-color:var(--ground)}

/* UNA COLUMNA, DECLARADA (T-035, 2.ª vuelta). Antes esto era solo text-align:
   «una columna» dependía de que ninguna otra regla pidiera rejilla, y quien
   decidía si había dos columnas era la hoja con :has, por separado de la clase
   que calcula el componente. Ahora la clase decide y esta regla lo dice en voz
   alta, para que la medición lo pueda comprobar en vez de deducirlo. */
.contact{text-align:left;display:block;grid-template-columns:1fr}
/* Un solo camino para escribir: el formulario. Antes convivian "Enviar" y un
   segundo CTA "Escribir" a 60 px, ninguno de los dos alineado con el form. */
.contact>a{display:inline-flex;align-items:center;gap:.5em;margin:0 .6rem 1rem 0;padding:.7em 1.2em;border:1px solid color-mix(in srgb,var(--ink) 20%,transparent);border-radius:min(10px,var(--radius));text-decoration:none;font-weight:600}
/* T-033: contact--split pone los datos a un lado y el formulario al otro. */
.contact--split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:calc(var(--gap) * .8);align-items:start}
.contact--split .lead-form{margin-inline:0;max-width:none}
/* SPLIT SIN DATOS: NO HAY REGLA, Y ESO ES EL ARREGLO (T-035, 2.ª vuelta).
   Aquí vivía .contact--split:not(:has(>a,>address,>figure,>img,>iframe,>p))
   {grid-template-columns:1fr}, que era la SEGUNDA opinión sobre el mismo
   asunto: claseDeSeccion decidía «una columna» mirando correo y teléfono y
   esta regla decidía otra cosa mirando seis etiquetas. Dos dueños, dos
   respuestas: con una dirección, la clase pedía una columna y la hoja seguía
   partiendo en dos.
   Ahora el CSS no opina: si el componente no escribió contact--split, la
   rejilla no existe y la sección se queda en una columna por .contact. Y si
   la escribió, es porque hay datos que llenan la primera. La tabla de
   contacto-datos.test.mjs comprueba las dos mitades en los mismos casos.
   Beneficio de paso (criterio 3): un navegador sin soporte de :has ya no
   puede volver a la rejilla vacía, porque no hay :has que no soportar.
   El respaldo de un documento editado a mano es el mismo: quien escriba a mano
   contact--split sin datos está pidiendo dos columnas y las tendrá; el HTML
   que produce el sistema nunca las pide sin datos. */
/* Columnas INVERTIDAS: el formulario primero y los datos al otro lado. Es el
   unico ajuste de composicion que la politica de adaptacion permite invertir, y
   solo cuando la portada no lleva foto: sin imagen a la izquierda, el parrafo
   solo no equilibra la rejilla. Misma rejilla, mismo ancho (ver anchoDe). */
.contact--split.contact--invertido{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)}
.contact--split.contact--invertido .lead-form{order:-1}

/* Formulario. No habia ni una regla para el: \`.lead-form\` calculaba
   \`display:block\` y los campos salian con el borde nativo del navegador, a
   Arial 13.33 px (el textarea a monospace) dentro de un cuerpo de 18.24 px.
   Rejilla de dos columnas, el mensaje a todo el ancho, y un unico boton. */
.lead-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.15rem 1.5rem;align-items:start;max-width:46rem;margin-inline:auto;text-align:left}
.lead-form .field{display:grid;gap:.45rem;min-width:0}
.lead-form .field:last-of-type{grid-column:1/-1}
.lead-form label{display:block;font-size:.88rem;font-weight:600;letter-spacing:.01em;opacity:.8}
/* BORDE DE LOS CAMPOS (criterio 4 del 29-nov): 3:1 sobre el fondo, medido.
   Con la tinta al 22 % el borde quedaba en 1.87:1 sobre el fondo oscuro del tono
   y en 1.06:1 sobre el papel de sobrio: el campo no se veía como campo (WCAG
   2.1, 1.4.11). El 55 % es el mínimo que cumple en los doce temas del catálogo
   (el que aprieta es fresh, que queda en 3.40:1) y no pasa de 6:1 en ninguno,
   así que el borde sigue siendo un filete y no una caja que compita con el
   titular. Ver bordes-campos.test.mjs. */
.lead-form input,.lead-form textarea{font:inherit;width:100%;padding:.72rem .9rem;background:var(--ground);color:var(--ink);border:1px solid color-mix(in srgb,var(--ink) 55%,transparent);border-radius:min(10px,var(--radius))}
.lead-form input:focus,.lead-form textarea:focus{border-color:var(--accent)}
.lead-form textarea{min-height:8.5rem;resize:vertical}
.lead-form .consent{grid-column:1/-1;display:flex;align-items:flex-start;gap:.6rem;font-size:.92em;opacity:.85;font-weight:400}
.lead-form input[type=checkbox]{width:auto;padding:0;border:0;accent-color:var(--accent);flex:none;margin-top:.25em}
.lead-form button[type=submit]{grid-column:1/-1;justify-self:start}

/* Barra de navegacion entre paginas (T-003.1): solo aparece cuando el sitio
   tiene mas de una pagina. Fila horizontal con separacion inferior, enlaces con
   el color de tinta del tema para no competir con el acento, y el enlace de la
   pagina actual en negrita. flex-wrap evita el desbordamiento en movil. */
.site-nav{display:flex;flex-wrap:wrap;gap:.3rem 1.4rem;padding:calc(var(--gap) * .35) var(--margin);border-bottom:1px solid color-mix(in srgb,var(--ink) 12%,transparent);max-width:1140px;margin-inline:auto;margin-bottom:0}
.site-nav a{color:inherit;text-decoration:none;font-size:.93rem;font-weight:500;opacity:.72;padding:.25em 0}
.site-nav a:hover{opacity:1}
.site-nav a[aria-current="page"]{font-weight:700;opacity:1;text-decoration:underline;text-underline-offset:.2em}

/* Pie: cierra con la tinta del tema y las mismas columnas. Antes eran dos
   reglas peleandose (\`margin-top\` y luego \`margin-inline:auto\`), el negro
   estaba escrito a mano y la banda medía 1140 px con 150 px de fondo a cada
   lado, con esquinas rectas justo debajo de un cierre redondeado. */
.site-footer{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:calc(var(--gap) * .4);max-width:none;margin-inline:0;padding-block:calc(var(--gap) * .6);padding-inline:max(var(--margin),calc((100% - 1140px) / 2));background:var(--ink);color:color-mix(in srgb,var(--ground) 82%,var(--ink))}
.site-footer a{color:inherit;text-decoration-color:currentColor}
.site-footer p{margin:0;opacity:.75;max-width:40ch}
.site-footer__brand{font-weight:700;font-size:1.1rem;color:var(--ground)}

/* GUARDIÁN: con «reducir movimiento» no se anima NADA y el contenido sigue
   visible. Se apagan animaciones y transiciones de todo el árbol con
   !important, y además se fuerza el estado FINAL de lo que se revela: si solo
   se pusiera animation-duration:0, un animation-timeline:view() con «both»
   dejaría el bloque en su fotograma inicial (opacity 0) y la página perdería
   contenido para quien pide menos movimiento, que es el peor sitio donde
   fallar. De ahí las tres declaraciones de .reveal y compañía. */
@media (prefers-reduced-motion:reduce){
*{transition-duration:0.001ms !important;animation-duration:0.001ms !important;animation-delay:0s !important;scroll-behavior:auto !important}
.reveal,.text,.features,.gallery,.metrics,.testimonials,.faq,.contact,.cta-block,.marquee__track{animation:none !important;opacity:1 !important;transform:none !important}
.features li:hover,.cta a:hover::after,.cta:hover::after,.btn:hover,.hero--photo img:hover,.gallery img:hover{transform:none !important}
/* T-043a fase 2: el vídeo tampoco se mueve. Si la sección trae imagen de
   respaldo, el vídeo se esconde y manda la imagen —quieta y ya descargada del
   póster—; si no la hay, el vídeo sigue a la vista y sin transición, porque
   esconderlo dejaría la sección en blanco. La condición va en un \`:has()\` para
   que las dos cosas no puedan separarse.
   OJO: \`animation:none\` NO detiene un \`<video autoplay>\`; solo apaga el CSS.
   Sin respaldo, quien lo pausa de verdad es \`site.js\` (\`pause()\` sobre los
   \`<video>\` de \`.image\`), y por eso una página con una sección \`image\` carga el
   script. Aquí solo se apaga el movimiento del CSS.
   La regla del respaldo repite la clase, igual que la de arriba: con (0,2,0)
   perdía contra las variantes (0,2,1) y el respaldo no se destapaba en
   \`sangre\`/\`mascara\`. */
.image video{animation:none;transition:none}
.image .image__respaldo.image__respaldo{animation:none;display:block}
.image:has(> .image__respaldo) video{display:none}
}

@media (max-width:719px){
.features ul,.features>ul{grid-template-columns:1fr}
.features li,.features:not(.features--steps) li:first-child{grid-column:span 1;grid-row:span 1}
.features--steps ul{grid-template-columns:1fr}
.hero--image.hero--photo,.hero--offset.hero--photo{grid-template-columns:1fr}
.hero--offset.hero--photo > div{padding-top:0}
.hero--offset.hero--photo img{order:0}
.hero--photo img{min-height:0;aspect-ratio:16/9}
/* Hero grafico en movil: el titular mantiene el tamano de cartel y la reticula
   de cuartos se conserva, que en 390 px son cuatro lineas y no una trama. */
.hero--graphic{min-height:70vh;padding-top:calc(var(--gap) * 1.2);padding-bottom:calc(var(--gap) * 1.6)}
.hero--graphic:not(.hero--center) > div{padding-left:calc(var(--gap) * .35)}
/* En un movil no hay hueco al lado del titular: el circulo baja y se convierte
   en el arco que cierra la portada por abajo, donde solo hay aire. */
.hero--graphic::after{width:min(64vw,260px);top:auto;bottom:-30%;right:calc(var(--margin) * -.3);transform:none}
.hero--graphic h1{font-size:calc(clamp(2.4rem,10vw,3.6rem) * ${s})}
.hero--graphic.hero--center::after{width:min(64vw,260px);top:auto;bottom:-30%;left:50%;right:auto}
.text:has(h2){grid-template-columns:1fr}
.text:has(h2) h2{position:static}
/* contact--split baja a una columna en movil, como el resto de rejillas del
   tema. Sin esta regla, a 390 px las dos columnas quedaban en ~106 y ~149 px:
   no desbordaba, pero el texto se leia a cuatro palabras por linea. */
.contact--split{grid-template-columns:1fr}
.contact--split .lead-form{grid-template-columns:1fr}
.contact--split.contact--invertido{grid-template-columns:1fr}
.contact--split.contact--invertido .lead-form{order:0}
/* T-036: rejillas que se apretaban a 390 px. No desbordaban, pero el suelo de
   auto-fit (250, 260 y 160 px) dejaba dos columnas en una pantalla de 390 y el
   texto quedaba a cuatro palabras por línea. Una columna hasta 719 px. */
.pricing{grid-template-columns:1fr}
.pricing > *{grid-column:span 1}
/* Carta, equipo y horario: una columna a partir de 719 px, como el resto. */
.pricing__row{grid-template-columns:minmax(0,1fr) auto}
.team ul{grid-template-columns:1fr}
.hours__row{grid-template-columns:1fr}
.vista{padding:calc(var(--margin) * .5)}
.testimonials ul{grid-template-columns:1fr}
.metrics dl{grid-template-columns:1fr}
.gallery--mosaic{grid-template-columns:1fr}
.gallery--mosaic img:first-child{grid-column:span 1;grid-row:span 1}
.lead-form{grid-template-columns:1fr}
.site-footer{grid-template-columns:1fr}
/* Las dos bandas de cierre conservan el padding-inline del escritorio (con su
   max() sobre 1140 px) si no se recalculan aqui. */
.cta-block,.site-footer{padding-inline:calc(var(--margin) * .6)}
section{padding:calc(var(--gap) * .6) calc(var(--margin) * .6)}
/* Un solo tamaño de h1 en movil: antes \`h1{1.9rem}\` y \`.hero h1{2.1rem}\`
   competian por el mismo titular y el segundo ganaba siempre. */
.hero h1{font-size:calc(clamp(1.95rem,8.2vw,2.55rem) * ${s})}
}
`;
}

// ---------------------------------------------------------------------------
// DIRECCIÓN DE ARTE (T-040a). Se emite AL FINAL, y eso es parte del diseño:
// estas reglas ganan por orden de cascada a las de arriba sin subir de
// especificidad, así que ninguna otra prueba de la hoja cambia de significado y
// un tema SIN dirección no emite ni un byte nuevo (compatibilidad de lo ya
// publicado: lo comprueba `direccion-arte-css.test.mjs` contra un fixture de
// hashes).
//
// QUÉ HACE Y QUÉ NO: convierte un paquete de decisiones tipadas en valores de
// esta hoja (`clamp()`, escala, medida, rampa de neutros, ritmo, forma, trato de
// la etiqueta y de la portada). No escribe CSS que venga de datos: todos los
// números y enums salen del esquema de `@webdesign/site-schema`, y las cadenas
// de aquí son plantillas fijas de este fichero.
// ---------------------------------------------------------------------------

/** Número a CSS sin ceros de relleno: 2.2 → "2.2", -0.02 → "-0.02", 0 → "0". */
function n2(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

/**
 * Tope de movimiento que impone la dirección. Solo BAJA: la política de
 * adaptación prohíbe subir el movimiento por encima del tono, y la dirección es
 * parte del tono que se eligió, no una excepción.
 *
 *   nivel 0 → la hoja no se mueve, ni con `motion` 10;
 *   nivel 1 → revelado y hover como mucho (tramo 2-5 del dial);
 *   nivel 2 → lo que pida el dial, sin recortar.
 */
function movimientoEfectivo(theme: Theme, motion: number): number {
  const d = theme.direccion;
  if (d === undefined) return motion;
  if (d.movimiento.nivel === 0) return 0;
  if (d.movimiento.nivel === 1) return Math.min(motion, 5);
  return motion;
}

/**
 * Escalón de ritmo vertical por densidad. Reemplaza los dos números sueltos.
 *
 * TECHO 1.25, y no es arbitrario: la regla `section + section` reparte el aire de
 * arriba con medio `gap`, así que el hueco entre dos secciones es
 * `abajo + 0.5`. Con 1.25 el peor par suma 1.75 × `gap`, que es exactamente el
 * límite del criterio 6 (nada de tramos de fondo vacío). Con 1.5 se iba a 2 × gap
 * y la densidad «amplia» se comía el arreglo del 29-nov. Lo comprueba
 * `direccion-arte-css.test.mjs` midiendo la cascada real.
 */
const RITMO_POR_DENSIDAD: Record<string, { contenido: number; servicio: number }> = {
  compacta: { contenido: 0.9, servicio: 0.55 },
  normal: { contenido: 1.2, servicio: 0.7 },
  amplia: { contenido: 1.25, servicio: 0.9 },
};

/**
 * Trato del titular de portada según la variante que la dirección prefiere.
 * Solo toca la variante concreta: un sitio cuya portada sea `hero--image` no
 * recibe el ajuste de `hero--graphic`.
 *
 * DEUDA ABIERTA: quien elige la VARIANTE es el planificador (`plan.ts`). Aquí la
 * preferencia solo se registra y se afina; aplicarla al plan es la siguiente
 * tarea, porque cambiar la variante de una página ya publicada mueve el diseño.
 */
function heroDeLaDireccion(hero: string): string {
  switch (hero) {
    case "graphic":
      return `.hero--graphic{--pad-arriba:1.9}\n.hero--graphic::after{width:min(54vw,460px);border-color:color-mix(in srgb,var(--accent) 45%,transparent)}\n`;
    case "band":
      return `.hero--band.hero--photo{gap:calc(var(--gap) * 1)}\n`;
    case "image":
      return `.hero--image.hero--photo{grid-template-columns:1.18fr .82fr}\n`;
    case "offset":
      return `.hero--offset.hero--photo > div{padding-top:calc(var(--gap) * 1.4)}\n`;
    case "full":
      return `.hero--full.hero--photo{min-height:88vh}\n`;
    default:
      return `.hero--center{--pad-arriba:1.4}\n.hero--center h1{margin-inline:auto}\n`;
  }
}

/**
 * Tratamiento de la etiqueta de sección y del abridor.
 *
 * El esquema del sitio no tiene campo de etiqueta, así que lo que de verdad se
 * ve de esta decisión es el ABRIDOR (`section[data-section-id]>h2::before`, la
 * raya de acento que abre cada bloque): en versalitas adelgaza a un filete, en
 * mayúsculas engorda, y «ninguno» la quita —entonces la sección abre con el
 * titular pelado, que es una decisión, no un olvido.
 */
function eyebrowDeLaDireccion(estilo: string): string {
  if (estilo === "mayusculas") {
    return `section[data-section-id]>h2::before{width:clamp(32px,5vw,52px);height:.3rem;border-radius:0;background:var(--accent)}\n.section-eyebrow{text-transform:uppercase;letter-spacing:.2em;font-size:.76rem;font-weight:700;color:var(--accent)}\n`;
  }
  if (estilo === "versalitas") {
    return `section[data-section-id]>h2::before{width:clamp(22px,3vw,34px);height:1px;background:var(--filete-fuerte)}\n.section-eyebrow{text-transform:none;font-variant-caps:all-small-caps;letter-spacing:.08em;font-weight:600;color:var(--ink-suave)}\n`;
  }
  return `section[data-section-id]>h2::before{display:none}\n.section-eyebrow{display:none}\n`;
}

// Saneado del comentario de la dirección (hallazgo de seguridad, severidad
// media). El comentario viaja dentro del `<style>` publicado y el `<style>` se
// emite SIN escapar (`src/index.ts`): un cierre de comentario o un `</style>` en
// un texto libre rompe el comentario y mete CSS —o markup— en la hoja del sitio.
// Se sanea en el SUMIDERO, no en el origen: el esquema debe seguir aceptando
// nombres legibles con acentos y signos.
//
// Juego permitido: letras (con acentos), marcas combinantes, dígitos, espacio y
// `.,-_%()/°`. Todo lo demás se descarta: `*`, `/`, `<`, `>`, `{`, `}`, `;`,
// `:`, `\`, comillas y los caracteres de control.
const PERMITIDO_EN_COMENTARIO = /[^\p{L}\p{M}\p{N} .,_%()/°-]/gu;

/** Deja una cadena libre apta para el comentario CSS de la hoja. */
function textoComentario(valor: string): string {
  return String(valor ?? "").replace(PERMITIDO_EN_COMENTARIO, "");
}

/**
 * La dirección, en CSS.
 *
 * Sin `theme.direccion` devuelve cadena vacía: el sitio publicado antes de esta
 * ronda se pinta exactamente como hoy.
 */
export function direccionCss(theme: Theme): string {
  const d = theme.direccion;
  if (d === undefined) return "";
  const s = scaleValue(theme.typography.scale);
  const t = d.tipografia;
  const c = d.color.mezclas;
  const e = d.espaciado;
  const f = d.forma;
  const ritmo = RITMO_POR_DENSIDAD[e.densidad] ?? RITMO_POR_DENSIDAD.normal!;
  // El h2 y el h3 salen de la MISMA razón que el h1: es lo que hace que la
  // escala sea monótona por construcción y no por suerte.
  const h2rem = n2((t.basePx * t.razon ** 2) / 16);
  const h3rem = n2((t.basePx * t.razon) / 16);
  const clampH1 = `clamp(${n2(t.clamp.minRem)}rem,${n2(t.clamp.vw)}vw,${n2(t.clamp.maxRem)}rem)`;
  const escalones = e.escala.map((v, i) => `--esp-${i + 1}:${v}px;`).join("");
  const sombra =
    f.sombra === "ninguna"
      ? "none"
      : f.sombra === "suave"
        ? "0 1px 2px color-mix(in srgb,var(--ink) 16%,transparent)"
        : "0 2px 6px color-mix(in srgb,var(--ink) 24%,transparent)";
  const filete = f.filete === "grueso" ? "2px" : "1px";
  return `
/* --- Dirección de arte: ${textoComentario(d.nombre)} (${d.motivo}) -------------------------------
   Color: ${textoComentario(d.color.familia)}, ${textoComentario(d.color.estrategia)} (${d.color.tonoGrado}°, acento ${d.color.colores.accent}).
   Tipografía: ${textoComentario(t.familia)}, cuerpo ${t.basePx}px, razón ${n2(t.razon)}, medida ${t.medidaCh}ch.
   Densidad ${e.densidad}: margen ${e.margen}px y ritmo ${e.ritmo}px entre secciones.
   Etiqueta: ${textoComentario(d.detalle.eyebrow)}. Portada preferida: ${textoComentario(d.detalle.hero)}. Movimiento: nivel ${d.movimiento.nivel}.
   La superficie elevada viene de la dirección ya teñida con su familia; los
   filetes y el texto secundario salen de --ink y --ground con color-mix, así que
   el contraste de cada par se puede medir y la prueba lo exige sobre el CSS. */
:root{
--densidad:${e.densidad};
--superficie:${d.color.colores.superficie};
--filete:color-mix(in srgb,var(--ink) ${c.filete}%,transparent);
--filete-fuerte:color-mix(in srgb,var(--ink) ${c.fileteFuerte}%,transparent);
--ink-suave:color-mix(in srgb,var(--ink) ${c.textoSuave}%,var(--ground));
--radio-tarjeta:min(${f.radioTarjetaPx}px,var(--radius));
--radio-foto:min(${f.radioFotoPx}px,var(--radius));
--sombra-tarjeta:${sombra};
--filete-ancho:${filete};
--medida:${t.medidaCh}ch;
${escalones}
}
body{font-size:calc(${n2(t.basePx)}px * ${s});line-height:${n2(t.interlineado)};font-weight:${t.pesos.cuerpo}}
h1{font-size:calc(${clampH1} * ${s});letter-spacing:${n2(t.tracking.h1)}em;font-weight:${t.pesos.h1}}
h2{font-size:calc(${h2rem}rem * ${s});letter-spacing:${n2(t.tracking.h2)}em;font-weight:${t.pesos.h2}}
h3{font-size:calc(${h3rem}rem * ${s});letter-spacing:${n2(t.tracking.h3)}em;font-weight:${t.pesos.h3}}
p{max-width:${t.medidaCh}ch}
/* Texto secundario por COLOR, no por opacidad: así el contraste se puede medir y
   la prueba lo exige. La opacidad de antes se apilaba con la del padre y dejaba
   párrafos por debajo de AA sin que nadie lo viera. */
.features p,.pricing__desc,.pricing__duration,.team__bio,.team__role,.testimonials__role,.faq details p,.metrics dt{color:var(--ink-suave);opacity:1}
/* Tarjetas: superficie, filete y radio tienen nombre propio en vez de repetir
   tres veces la misma mezcla al 3 % y al 12 %. */
.features li,.features.features.features--cards li,.testimonials li{background:var(--superficie);border:var(--filete-ancho) solid var(--filete);border-radius:var(--radio-tarjeta)}
.features:not(.features--steps) li:first-child{border-color:color-mix(in srgb,var(--accent) 32%,transparent);background:color-mix(in srgb,var(--accent) 9%,var(--ground))}
.features.features.features--cards li:first-child{border-color:var(--filete);background:var(--superficie)}
.features li:hover{border-color:color-mix(in srgb,var(--accent) 45%,transparent)}
.features--steps li,.features--steps li:hover{background:none;border:0;border-top:var(--filete-ancho) solid var(--filete);border-radius:0}
.pricing__plan{background:var(--superficie);border:var(--filete-ancho) solid var(--filete);border-radius:var(--radio-tarjeta);box-shadow:var(--sombra-tarjeta)}
.pricing__plan--featured{background:color-mix(in srgb,var(--accent) 7%,var(--ground));border-color:var(--accent);box-shadow:none}
.pricing--carta dl .pricing__row{border-top:var(--filete-ancho) solid var(--filete)}
.team li,.metrics__item{border-top:2px solid var(--accent)}
.gallery img,.image img,.team img,.hero img{border-radius:var(--radio-foto)}
.lead-form input,.lead-form textarea{border-color:var(--filete-fuerte);border-radius:min(10px,var(--radius))}
.vista img{border-radius:var(--radio-foto)}
${eyebrowDeLaDireccion(d.detalle.eyebrow)}/* DOS ESCALONES DE RITMO, ahora con la densidad de la dirección. Son los
   mismos selectores de la hoja base, así que ganan por orden y ninguna otra
   regla cambia de significado. */
:where(.features,.gallery,.pricing){--pad-arriba:${n2(ritmo.contenido)};--pad-abajo:${n2(ritmo.contenido)}}
:where(.faq,.contact){--pad-arriba:${n2(ritmo.servicio)};--pad-abajo:${n2(ritmo.servicio)}}
/* El titular de portada en escritorio. En móvil (<=719 px) se conserva el
   tamaño de la hoja base: un clamp de 2.8rem de mínimo se come la pantalla, y la
   portada de un móvil no necesita el cartel del escritorio. Va dentro de
   min-width para no pisar la regla de móvil que está más arriba. */
@media (min-width:720px){
.hero h1{font-size:calc(${clampH1} * ${s});letter-spacing:${n2(t.tracking.h1)}em;font-weight:${t.pesos.h1};max-width:${Math.round(t.medidaCh * 0.42)}ch}
}
${heroDeLaDireccion(d.detalle.hero)}`;
}

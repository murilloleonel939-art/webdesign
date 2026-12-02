import { JSDOM } from "jsdom";
import type { LintFinding } from "@webdesign/linter";
import { computeStyles, cssVariables, finding, inlineStyles, parseCss, resolveVars, solidColor } from "./base.js";
export { cssVariables, inlineStyles, parseCss, resolveVars } from "./base.js";
import type { VisualLintOptions } from "./base.js";
import type { Ctx } from "./typography.js";
import { antiIaFindings } from "./anti-ia.js";
import {
  fontMonoculture, genericGradient, headingSkip, lowContrastOnColor,
  multipleAccents, noVisualHierarchy, paddingCramped, touchTargetSmall,
} from "./typography.js";
import {
  controlNoAccessibleName, fieldUnlabeled, linkVagueText, listNotSemantic,
  motionDurationOutOfRange, motionLayoutAnimation, motionNoReducedMotion, noVisibleFocus,
} from "./a11y.js";
import {
  centeredEverything, fixedWidthOverflow, iconTileAboveHeadings, nestedCards,
  placeholderText, repeatedSectionVariant, sameCardRadius, shadowOnEverything,
  unresponsiveGrid, zIndexArbitrary,
} from "./structure.js";

// Linter de calidad visual (spec 6.5). Actua sobre el HTML del release, justo
// despues de renderizar y antes del swap atomico (4.3).
//
// Determinista y sin coste de modelo: se ejecuta en `workers` y en CI.
// Ninguna regla de aqui bloquea una publicacion pedida por el dueno; un `error`
// exige confirmacion y queda registrado en `audit_log`.
//
// Origen: el conjunto se adapta de `impeccable` (Apache 2.0) y se reimplementa
// aqui para no depender de su CLI ni de su runtime. Ver NOTICE.

/** Orden de ejecucion; el resultado se ordena por severidad al final. */
const RULES = [
  fontMonoculture,
  genericGradient,
  lowContrastOnColor,
  headingSkip,
  noVisualHierarchy,
  paddingCramped,
  touchTargetSmall,
  nestedCards,
  iconTileAboveHeadings,
  centeredEverything,
  sameCardRadius,
  shadowOnEverything,
  unresponsiveGrid,
  fixedWidthOverflow,
  placeholderText,
  // Ampliacion de Fase 4 (ver NOTICE): accesibilidad y movimiento.
  noVisibleFocus,
  motionLayoutAnimation,
  motionNoReducedMotion,
  motionDurationOutOfRange,
  // Ampliacion ui-skills (ver NOTICE): semantica y nombres accesibles.
  controlNoAccessibleName,
  fieldUnlabeled,
  linkVagueText,
  listNotSemantic,
  multipleAccents,
  zIndexArbitrary,
  // Criterio del 29-nov: ninguna página repite la misma variante visual en dos
  // secciones consecutivas.
  repeatedSectionVariant,
];

const RANK: Record<string, number> = { error: 0, warning: 1, info: 2 };

// ---------------------------------------------------------------------------
// Reglas anti-ia, SOLO para un documento nacido de plantilla
// ---------------------------------------------------------------------------

/** Clase pintada -> tipo del documento, donde el componente no usa el tipo. */
const TIPO_POR_CLASE: Record<string, string> = { "cta-block": "cta" };

/**
 * Composicion de la pagina tal como quedo pintada: `section[data-section-id]`
 * con la clase que decide `claseDeSeccion` (`packages/ui-components/src/sections.tsx:190`).
 *
 * Se lee del DOM y no del documento porque el linter recibe HTML, y las dos
 * reglas que la usan (`noHeroCentradoDeTresTarjetas`, `ritmoDeSecciones`) piden
 * tipo y variante EN ORDEN, que es justo lo que la clase declara.
 */
function composicionPintada(doc: Document): Array<{ type: string; variant?: string }> {
  const out: Array<{ type: string; variant?: string }> = [];
  for (const el of Array.from(doc.querySelectorAll("section[data-section-id]"))) {
    const clases = (el.getAttribute("class") ?? "").trim().split(/\s+/).filter((c) => c !== "");
    const primera = clases[0];
    if (primera === undefined) continue;
    const type = TIPO_POR_CLASE[primera] ?? primera;
    const marca = `${primera}--`;
    const sufijo = clases.find((c) => c.startsWith(marca))?.slice(marca.length);
    // `--default` es la variante que el documento no declara: el componente la
    // pone por defecto, y para la regla del hero centrado cuenta como «sin
    // variante».
    out.push(sufijo === undefined || sufijo === "default" ? { type } : { type, variant: sufijo });
  }
  return out;
}

/**
 * Paleta del tema leida de la hoja: `theme-css.ts:312` la declara en `:root`.
 *
 * Sin las tres no se ejecutan las reglas anti-ia: una hoja sin `--accent` no es
 * un tema renderizado y `sinAcentoPorDefecto` diria «acento ilegible» de algo
 * que no es un acento.
 */
function paletaDeLaHoja(vars: Record<string, string>): { ground: string; ink: string; accent: string } | undefined {
  const leer = (clave: string): string | undefined => solidColor(resolveVars(vars[clave] ?? "", vars));
  const ground = leer("--ground");
  const ink = leer("--ink");
  const accent = leer("--accent");
  if (ground === undefined || ink === undefined || accent === undefined) return undefined;
  return { ground, ink, accent };
}

/**
 * Analiza el HTML de una pagina renderizada y devuelve los hallazgos de 6.5.
 *
 * `pageId` solo etiqueta los hallazgos: el HTML ya no sabe de paginas.
 */
export function lintHtml(html: string, pageId?: string, opts: VisualLintOptions = {}): LintFinding[] {
  if (!html || typeof html !== "string") return [];

  // `runScripts` fuera: el HTML del release es contenido no confiable y aqui no
  // se ejecuta nada. Sin script, sin red.
  const dom = new JSDOM(html, { runScripts: undefined, resources: undefined });
  const doc = dom.window.document;

  const rawCss = inlineStyles(html).join("\n");
  const { rules } = parseCss(rawCss);
  const ctx: Ctx = {
    doc,
    styles: computeStyles(doc, rules),
    vars: cssVariables(rawCss),
    rules,
    rawCss,
    opts,
  };

  const findings: LintFinding[] = [];
  for (const rule of RULES) {
    for (const f of rule(ctx)) findings.push(pageId ? { ...f, pageId } : f);
  }

  // Las diez anti-ia, SOLO si el documento nacio de una plantilla. Con la señal
  // apagada no se ejecuta nada de esto y el resultado es el de siempre: los
  // presets antiguos ya publicados tienen que quedar identicos.
  //
  // `widths` va vacio a proposito: el mapa de anchos es del planificador
  // (`agents/design/src/plan.ts:99`) y este paquete no depende de el. La mitad de
  // `ritmoDeSecciones` que se puede comprobar sin el (tres veces la misma pareja
  // tipo/variante) si se comprueba.
  if (opts.desdePlantilla === true) {
    const palette = paletaDeLaHoja(ctx.vars);
    if (palette !== undefined) {
      const ya = new Set(findings.map((f) => f.code));
      const antiIa = antiIaFindings({
        html, css: rawCss, palette,
        sections: composicionPintada(doc), widths: [],
      });
      for (const infraccion of antiIa) {
        // `SLOP_MULTIPLE_ACCENTS` ya lo comprueba `multipleAccents` sobre lo que
        // la hoja pinta: el mismo tic no se avisa dos veces en la misma pagina.
        if (ya.has(infraccion.rule)) continue;
        const f = finding(infraccion.rule, infraccion.message);
        findings.push(pageId ? { ...f, pageId } : f);
      }
    }
  }

  // Orden estable: severidad y luego codigo, para que la salida no dependa del
  // orden de recorrido del DOM.
  return findings.sort((a, b) => {
    const bySeverity = (RANK[a.severity] ?? 9) - (RANK[b.severity] ?? 9);
    return bySeverity !== 0 ? bySeverity : a.code.localeCompare(b.code);
  });
}

/** Analiza todas las paginas de un release ya renderizado por `pageId`. */
export function lintRelease(pages: Map<string, string>, opts: VisualLintOptions = {}): LintFinding[] {
  const out: LintFinding[] = [];
  for (const [pageId, html] of pages) out.push(...lintHtml(html, pageId, opts));
  return out;
}

/**
 * Ningun `error` de 6.5 impide publicar: como mucho exige que el dueno
 * confirme. Esta funcion existe para que el panel sepa cuando pedir esa
 * confirmacion, y para que nadie la confunda con `blocksPublication` de 6.4.
 */
export function needsOwnerConfirmation(findings: LintFinding[]): boolean {
  return findings.some((f) => f.severity === "error");
}

// ---------------------------------------------------------------------------
// Reglas anti-ia (fase 2b del rediseno)
// ---------------------------------------------------------------------------

// Se exportan SUELTAS y NO entran en `RULES` a proposito: son el contrato de las
// plantillas nuevas (base x tono), y los presets antiguos ya publicados no
// pasarian algunas (un `minimal` con hero centrado y tres tarjetas fue una
// decision legitima de su catalogo). Quien las exige es
// `agents/design/test/plantillas-anti-ia.test.mjs`, sobre las 24.
export {
  BANDA_VIOLETA,
  FAMILIAS_GENERICAS,
  antiIaFindings,
  escalaDeRadio,
  esCromatico,
  hslDe,
  noHeroCentradoDeTresTarjetas,
  reglasDeCss,
  ritmoDeSecciones,
  sinAcentoPorDefecto,
  sinDegradadoEnTexto,
  sinEmojiComoIcono,
  sinKickerDeRelleno,
  sinResplandor,
  sinTipografiaGenerica,
  unSoloAcento,
  variableDeCss,
  type EntradaAntiIa,
  type Infraccion,
} from "./anti-ia.js";

import { BRIEF_FIELDS, FIELD_LABEL, PENDING_MARKER, isPhoneLike, telefonoPuestoSistema, type BriefField, type QuickBrief } from "./brief.js";
import type { SiteCopy } from "./copy.js";
import type { Preset, SitePhotos } from "./draft.js";
import { genericCopy } from "./generic-copy.js";
import { classifyShape, type SiteShape } from "./classify.js";
import { PATTERN_SECTION_TYPE, considerationType, patternFor, productForBrief, type ResolvedPattern } from "./product.js";
// La clase que pinta cada sección: la MISMA que usa el componente. Si el plan la
// calculara por su cuenta, podría dar por rota una racha que sigue en el HTML.
import { claseDeSeccion } from "@webdesign/renderer";

/** Mínimo de fotos de la galería para que exista como sección. */
export const GALLERY_MIN = 3;
/**
 * PRESUPUESTO DE PETICIONES DE FOTOS POR GENERACIÓN (T-035, 2.ª vuelta).
 *
 * POR QUÉ 5 Y NO OTRO NÚMERO: es el caso peor MEDIDO del camino real, no una
 * estimación. `loadPhotos` pide, como mucho:
 *
 *   1. hero del copy          (landscape, 1)
 *   2. galería del copy       (square, GALLERY_MIN+1 = 4)
 *   3. hero del sector        (landscape, 2)   — solo si no hubo hero
 *   4. galería del sector     (square, 6)      — solo si la galería no llegó
 *   5. galería del copy otra vez (square, 6)   — solo si sigue sin llegar
 *
 * Contadas sobre el worker de verdad: éxito = 2, fallo (404, red caída o
 * respuesta vacía) = 5, «solo hero» = 4, «solo galería» = 3. El 5 es el techo y
 * es también el número que el propio código puede alcanzar, así que el
 * presupuesto no recorta ningún camino que hoy funcione: solo impide que un
 * cuarto intento lo pase. Subirlo pide cambiar las dos cosas a la vez —esta
 * constante y la prueba que fija la cota—, que es como debe ser.
 *
 * COSTE EXTERNO: cada petición a la ruta interna puede ser una búsqueda de
 * Unsplash (apps/platform/src/internal-photos.ts), y la cuota de Unsplash es
 * POR HORA, compartida con el constructor del banco
 * (apps/platform/src/bank-builder.ts, `maxRequests` 1–200 por ejecución). Ese
 * número —cuántas por hora— no está escrito en este repositorio y no se puede
 * leer desde aquí: no lo invento. Lo que sí se puede afirmar: una generación
 * gasta como mucho 5 de esa cuota, y el banco no se construye dentro de una
 * generación, así que no compiten en la misma ejecución.
 */
export const PRESUPUESTO_DE_PETICIONES = 5;
/**
 * Las secciones de contenido que la página necesita sí o sí, en su orden
 * canónico (T-002.6). El preset decide estilo y orden preferido, no qué
 * contenido existe: si el copy lo sostiene, la sección va, haya hueco o no.
 */
const CANONICAL = ["features", "text", "process", "faq"] as const;

/**
 * ORDEN DE LECTURA de una página (T-032).
 *
 * POR QUÉ ES UN CONTRATO Y NO UN EFECTO DEL PRESET: en la web publicada,
 * «Quiénes somos» aparecía DESPUÉS del FAQ, así que la página preguntaba y
 * respondía antes de presentarse. El orden de las secciones lo decide el
 * producto, no el capricho de cada preset:
 *
 *   hero → presentación → qué ofrecemos → cómo funciona → galería
 *        → prueba (cifras y testimonios) → preguntas → contacto → cierre
 *
 * Lo que no exista en un preset se salta; el orden relativo nunca cambia.
 */
export const SECTION_ORDER: readonly string[] = [
  "hero",
  "text",
  "features",
  "process",
  "pricing",
  "team",
  "gallery",
  "metrics",
  "testimonials",
  "faq",
  "hours",
  "contact",
  "cta",
];

/** Posición de una sección en el orden de lectura; lo desconocido va al final. */
function ordenDe(type: string): number {
  const i = SECTION_ORDER.indexOf(type);
  return i === -1 ? SECTION_ORDER.length : i;
}

/**
 * ANCHO de una sección (T-033): la mitad del criterio visual que faltaba.
 *
 * POR QUÉ: con todas las secciones al mismo ancho, la página se lee como una
 * plantilla aunque cambien colores y fuentes. El ritmo sale de alternar anchos:
 * una banda a sangre, una columna estrecha, una rejilla.
 *
 * `full`   → ocupa el ancho entero del contenedor sin respiro (banda)
 * `wide`   → ancho de lectura amplio
 * `narrow` → columna estrecha (se limita con `max-width` en el CSS)
 * `grid`   → rejilla de piezas
 */
export type Ancho = "full" | "wide" | "narrow" | "grid";

/** Ancho declarado por tipo y variante. Es la única fuente de verdad. */
export function anchoDe(type: string, variant?: string): Ancho {
  switch (type) {
    case "hero":
      return "full";
    case "text":
      // Párrafo a ancho completo con tipografía grande, o columna estrecha.
      return variant === "wide" ? "wide" : "narrow";
    case "features":
      // Los pasos van como columna de texto; el mosaico y las tarjetas ocupan
      // el ancho de lectura amplio.
      return variant === "steps" ? "narrow" : "wide";
    case "gallery":
      return "grid";
    case "process":
      // «Cómo funciona» es una lista numerada: columna estrecha. Sin esto, va
      // pegado a «qué ofrecemos» (ancho de lectura) y al párrafo siguiente, y
      // salen tres anchos iguales seguidos.
      return "narrow";
    case "pricing":
      // La carta de precios es una lista de filas: ancho de lectura, no rejilla.
      return "wide";
    case "team":
      // Fichas de personas en rejilla, como los testimonios.
      return "wide";
    case "hours":
      // Pares etiqueta/valor: columna estrecha, como el FAQ.
      return "narrow";
    case "metrics":
      return "wide";
    case "testimonials":
      return "grid";
    case "faq":
      return "narrow";
    case "contact":
      // `split` y su invertida (`split-invertido`) son la misma rejilla de dos
      // columnas con el orden cambiado: mismo ancho.
      return variant === "split" || variant === "split-invertido" ? "wide" : "narrow";
    case "cta":
      return variant === "block" ? "full" : "narrow";
    default:
      return "wide";
  }
}

/**
 * Variantes alternativas de una sección que SÍ cambian el ancho.
 *
 * Solo se ofrecen las que existen y se pintan distinto: si se cambiara a una
 * variante del mismo ancho, la racha seguiría igual y el ajuste sería un
 * cambio de clase sin efecto visual.
 */
function alternativaDe(type: string, variant: string | undefined, ancho: Ancho): string | undefined {
  // `features` NO está: su variante es DIRECCIÓN DE ARTE del preset (mosaico
  // frente a tarjetas frente a pasos), no un ajuste de ancho. Cambiarla para
  // cuadrar el ritmo borraría la decisión del preset, que es justo lo que este
  // cambio venía a proteger.
  const opciones: Record<string, string[]> = {
    text: ["wide", "narrow"],
    contact: ["split", "default"],
    cta: ["block", "default"],
  };
  const disponibles = opciones[type];
  if (disponibles === undefined) return undefined;
  // La invertida es la misma variante con las columnas al revés: para el ritmo
  // de anchos cuenta como `split`, así que no es una alterna distinta.
  const actual = variant === "split-invertido" ? "split" : (variant ?? "default");
  return disponibles.find((v) => v !== actual && anchoDe(type, v) !== ancho);
}

/**
 * ROMpe las rachas de tres secciones seguidas con el mismo ancho (T-033).
 *
 * Regla: se camina la página y, cuando tres seguidas comparten ancho, se cambia
 * la TERCERA a su variante alternativa (la que cambia de ancho de verdad). Es
 * determinista y no reordena nada: el orden de lectura es otro contrato y no se
 * toca por un problema de ritmo.
 *
 * Si la tercera no tiene alternativa (por ejemplo tres secciones de rejilla), no
 * se inventa una variante: se deja como está y se apunta el aviso, porque
 * mentir en el `variant` para pasar una prueba sería peor que el defecto.
 */
export function ajustarAnchos(
  secciones: readonly PlannedSection[],
): { secciones: PlannedSection[]; warnings: string[] } {
  const out = secciones.map((s) => ({ ...s }));
  const warnings: string[] = [];
  for (let i = 2; i < out.length; i += 1) {
    const a = anchoDe(out[i - 2]!.type, out[i - 2]!.variant);
    const b = anchoDe(out[i - 1]!.type, out[i - 1]!.variant);
    const c = anchoDe(out[i]!.type, out[i]!.variant);
    if (a !== c || b !== c) continue;
    // Se prueba la tercera y, si no tiene alternativa, la segunda y la primera:
    // una racha de tres anchos iguales se rompe por donde se pueda, sin mover
    // el orden de lectura.
    let cambiada = false;
    for (const j of [i, i - 1, i - 2]) {
      const alt = alternativaDe(out[j]!.type, out[j]!.variant, c);
      if (alt === undefined) continue;
      out[j] = { ...out[j]!, variant: alt };
      cambiada = true;
      break;
    }
    if (!cambiada) warnings.push(`ritmo: tres secciones seguidas en ancho ${c} (${out[i]!.type})`);
  }
  return { secciones: out, warnings };
}

/**
 * Variantes ALTERNATIVAS de un tipo, en orden de preferencia (criterio 2).
 *
 * Lista cerrada: aquí no se inventan variantes que la hoja no pinte. `features`
 * y `process` comparten las tres composiciones que existen (pasos numerados,
 * tarjetas y mosaico, que es la ausencia de variante). El hero y la galería no
 * aparecen: son la portada y el mosaico de fotos, y cambiarlos no es romper una
 * racha sino cambiar el producto.
 */
function alternativasDeVariante(type: string): string[] {
  switch (type) {
    case "features":
    case "process":
      return ["cards", "steps"];
    case "text":
      return ["wide", "narrow"];
    case "contact":
      return ["split", "default"];
    case "cta":
      return ["block", "default"];
    default:
      return [];
  }
}

/** La clase que se pinta de una sección planificada. Es la MISMA que el componente. */
export function claseDe(as: string, variant: string | undefined): string {
  return claseDeSeccion(variant === undefined ? { type: as } : { type: as, variant });
}

/**
 * Rompe las repeticiones de clase visual entre secciones CONSECUTIVAS (criterio 2).
 *
 * POR QUÉ: una página que repite la misma composición dos veces seguidas se lee
 * como plantilla. En la portada medida, «Qué puedes tomar» y «Cómo empezar»
 * salían las dos `features--steps`: el comentario decía que la variante del
 * proceso estaba para romper la racha y no la rompía, porque el proceso hereda
 * `steps` de su id y la base ya declaraba `steps` en los servicios.
 *
 * La clase —no la variante— es la que se compara: `claseDe` es la misma función
 * que usa el componente, así que el plan no puede creer que rompió una racha que
 * sigue en el HTML.
 *
 * Se cambia la SEGUNDA; si no tiene alternativa (un hero detrás de otro hero no
 * se arregla cambiando la variante), se intenta la primera. Si aun así la
 * repetición sigue, se deja como está y se avisa: mentir en la variante para
 * pasar una prueba sería peor que el defecto.
 */
export function ajustarVariantes(
  secciones: readonly PlannedSection[],
): { secciones: PlannedSection[]; warnings: string[] } {
  const out = secciones.map((s) => ({ ...s }));
  const warnings: string[] = [];
  const claseDeIndice = (j: number): string | undefined => (out[j] === undefined ? undefined : claseDe(out[j]!.as, out[j]!.variant));
  /** ¿La sección `s` en la posición `j` repetiría con alguno de sus vecinos? */
  const repiteConVecino = (j: number, s: PlannedSection): boolean => {
    const suya = claseDe(s.as, s.variant);
    const antes = claseDeIndice(j - 1);
    const despues = claseDeIndice(j + 1);
    return antes === suya || despues === suya;
  };
  for (let i = 1; i < out.length; i += 1) {
    const previa = claseDeIndice(i - 1);
    if (previa === undefined || claseDeIndice(i) !== previa) continue;
    let cambiada = false;
    for (const j of [i, i - 1]) {
      if (out[j] === undefined) continue;
      const actual = claseDe(out[j]!.as, out[j]!.variant);
      for (const alt of alternativasDeVariante(out[j]!.as)) {
        const prueba: PlannedSection = { ...out[j]!, variant: alt };
        // Una alterna que pinta lo mismo (el proceso en `steps` es el proceso sin
        // variante) no rompe nada: se descarta.
        if (claseDe(prueba.as, prueba.variant) === actual) continue;
        if (repiteConVecino(j, prueba)) continue;
        out[j] = prueba;
        cambiada = true;
        break;
      }
      if (cambiada) break;
    }
    if (!cambiada) warnings.push(`variantes: dos secciones seguidas con la misma clase (${previa}) en ${out[i]!.as}`);
  }
  return { secciones: out, warnings };
}

/**
 * Ritmo de la página: ni tres anchos iguales seguidos ni dos clases iguales
 * seguidas. Las dos reglas se aplican en bucle hasta que ninguna mueve nada.
 *
 * POR QUÉ EN BUCLE: `ajustarAnchos` y `ajustarVariantes` cambian las mismas
 * variantes (text, contact, cta), así que una puede deshacer lo que la otra
 * acaba de arreglar. Dos vueltas bastan para los catálogos reales —y hay una
 * comprobación final que avisa de lo que quedara sin resolver, en vez de dar por
 * bueno un ritmo que no lo es.
 */
export function ajustarRitmo(
  secciones: readonly PlannedSection[],
): { secciones: PlannedSection[]; warnings: string[] } {
  let actual: PlannedSection[] = [...secciones];
  const warnings: string[] = [];
  for (let vuelta = 0; vuelta < 2; vuelta += 1) {
    const variantes = ajustarVariantes(actual);
    const anchos = ajustarAnchos(variantes.secciones);
    warnings.push(...variantes.warnings, ...anchos.warnings);
    actual = anchos.secciones;
  }
  return { secciones: actual, warnings: [...new Set(warnings)] };
}

/**
 * Ordena por el contrato de lectura. `sort` de JS es estable, así que dos
 * secciones del mismo tipo conservan el orden en que se planificaron.
 */
export function ordenarSecciones<T extends { type: string }>(secciones: readonly T[]): T[] {
  return [...secciones].sort((a, b) => ordenDe(a.type) - ordenDe(b.type));
}

/** Mínimos de una sección publicable (criterio B2). */
export const MIN_SERVICES = 3;
export const MIN_PROCESS = 3;
export const MIN_FAQ = 2;
/**
 * Mínimos de las secciones que solo salen de datos del dueño (T-025). Por
 * debajo, la sección no existe: no se completa con nada.
 */
export const MIN_TESTIMONIALS = 1;
export const MIN_PLANS = 1;
// Una sola cifra del dueño ya es prueba y se publica (T-032): pedir tres para
// enseñar «12 años dando clase» tiraba el dato más valioso del brief. La banda
// se compone igual con una, dos o cuatro.
export const MIN_METRICS = 1;
/**
 * Mínimos de equipo y horario (criterio del 28-nov). Por debajo de esto el
 * dueño no ha dado nada y la sección sale con datos de ejemplo.
 */
export const MIN_TEAM = 1;
export const MIN_HOURS = 1;

// Inventario y plan (spec 9.1: brief → inventario → recomendación → plan →
// checkpoint → construcción → validación).
//
// Los dos pasos son DATOS, no prosa del modelo. El inventario separa lo que el
// dueño afirmó de lo que falta; el plan decide qué secciones se van a escribir
// y por qué se descarta el resto. Si esta decisión la tomara el modelo, cada
// ejecución daría un plan distinto y el dueño no podría comparar dos borradores.

export type Known = { field: BriefField; label: string; value: string };
export type Missing = { field: BriefField; label: string };

export interface Inventory {
  /** Lo que el dueño dijo, literal. */
  known: Known[];
  /** Lo que falta. Nunca se rellena con una suposición. */
  missing: Missing[];
}

/**
 * Resultado de completar el copy (T-002.9).
 *
 * Separa el copy ya completo de las claves que vinieron de la plantilla y no del
 * modelo: `substituted` se consulta para asignar `origin` sin comparar textos,
 * que es lo que producía falsos `copy_generico` cuando el modelo coincidía por
 * casualidad con la plantilla (p. ej. CTA «Contactar»).
 */
export interface CompletedCopy {
  copy: SiteCopy;
  /** Claves de SiteCopy que vinieron de la plantilla y no del modelo. */
  substituted: ReadonlySet<keyof SiteCopy>;
}

/**
 * Completa por sección el copy del modelo con el genérico (T-002.3, criterio B2).
 *
 * El producto promete una página terminada, no una a medias. Si la guardia podó
 * tanto que una sección se queda por debajo del mínimo, la sección **entera** se
 * sustituye por la de `genericCopy`: nunca se mezcla un texto del modelo con uno
 * de plantilla dentro del mismo bloque. Una sección dicha mitad por el modelo y
 * mitad por plantilla se nota, y el visitante no sabría qué está leyendo.
 *
 * Mínimos: 3 servicios, 3 pasos de proceso, `aboutBody` no vacío y 2 preguntas.
 * El encabezado va con el cuerpo que lo acompaña: si los servicios (o los pasos)
 * son los genéricos, su encabezado también lo es. Los mínimos son los mismos que usa
 * `planSections`, así que plan y documento no pueden discrepar.
 *
 * Cuando `copy === undefined` se usa el genérico entero: todas las claves que
 * forman secciones quedan en `substituted`.
 *
 * Es idempotente: aplicarla sobre un copy ya completo no cambia nada.
 */
export function completeCopy(copy: SiteCopy | undefined, brief: QuickBrief): CompletedCopy {
  const generic = genericCopy(brief);
  const substituted = new Set<keyof SiteCopy>();

  if (copy === undefined) {
    // Sin copy del modelo: todo viene de la plantilla.
    for (const k of ["services", "servicesHeading", "aboutBody", "aboutHeading", "process", "processHeading", "faq",
                      "heroHeadline", "heroSubline", "heroCta", "closingHeadline", "closingCta"] as const) {
      substituted.add(k);
    }
    return { copy: generic, substituted };
  }

  const out: SiteCopy = { ...copy };
  if (copy.services.length < MIN_SERVICES) {
    out.services = generic.services;
    out.servicesHeading = generic.servicesHeading;
    substituted.add("services");
    substituted.add("servicesHeading");
  }
  // `aboutBody` vacío es lo que deja la guardia al podar: se repone entero.
  if (copy.aboutBody.trim() === "") {
    out.aboutBody = generic.aboutBody;
    out.aboutHeading = generic.aboutHeading;
    substituted.add("aboutBody");
    substituted.add("aboutHeading");
  }
  if (copy.process.length < MIN_PROCESS) {
    out.process = generic.process;
    out.processHeading = generic.processHeading;
    substituted.add("process");
    substituted.add("processHeading");
  }
  if (copy.faq.length < MIN_FAQ) {
    out.faq = generic.faq;
    substituted.add("faq");
  }
  return { copy: out, substituted };
}

/** Inventario del brief: qué sabemos y qué no, sin interpretar. */
export function inventory(brief: QuickBrief): Inventory {
  const known: Known[] = [];
  const missing: Missing[] = [];
  for (const field of BRIEF_FIELDS) {
    const value = brief[field];
    if (value === PENDING_MARKER) missing.push({ field, label: FIELD_LABEL[field] });
    else known.push({ field, label: FIELD_LABEL[field], value });
  }
  return { known, missing };
}

/** Por qué una sección se escribe, se degrada o se omite. */
export type PlanAction = "write" | "degrade" | "omit";

/**
 * De dónde sale el TEXTO de una sección (T-002.8). Solo depende del contenido,
 * nunca del preset: el mismo texto da el mismo origen con cualquier preset.
 */
export type SectionOrigin =
  | "copy_del_dueno"
  | "copy_generico"
  | "contacto_del_dueno"
  | "contacto_generico"
  | "datos_del_dueno"
  // La sección se emite igual, pero con filas de ejemplo del sector: el panel
  // lo enseña como «ejemplo, revísalo» y el documento lo marca `sample: true`.
  | "ejemplo_del_sector";

export interface PlannedSection {
  type: string;
  /** Tipo real que se escribirá: `degrade` lo cambia a `text`. */
  as: string;
  /**
   * Variante visual declarada por el preset para esta sección (`hero--graphic`,
   * `features--steps`…). Viaja hasta el documento; `undefined` = la de por
   * defecto. Sin esto, los ocho presets pintaban el mismo esqueleto: la variedad
   * existía en el CSS y no la usaba nadie.
   */
  variant?: string;
  action: PlanAction;
  /**
   * POR QUÉ la sección está (o no) en la página: `preset`, `completitud_*`,
   * `cierre_obligatorio`, `h1_obligatorio`, `fotos_de_la_busqueda` o el motivo
   * de una omisión. No dice de dónde sale el texto: eso es `origin`.
   */
  reason: string;
  /**
   * DE DÓNDE sale su texto. Solo en las secciones que se escriben y llevan texto
   * del copy o del contacto; la galería (fotos) y las omitidas no lo tienen.
   */
  origin?: SectionOrigin;
}

export interface PlannedPage {
  slug: string;
  title: string;
  sections: PlannedSection[];
}

/** De dónde sale la composición de la portada (T-025). */
export interface Composition {
  /** Producto del catálogo que casó con el brief; ausente si ninguno. */
  productId?: string;
  patternId: string;
  match: ResolvedPattern["match"];
}

export interface Plan {
  presetId: string;
  shape: SiteShape;
  pages: PlannedPage[];
  /** Solo en `site`: producto y patrón que compusieron la portada. */
  composition?: Composition;
  /**
   * Secciones que el patrón pedía y no se escriben, con el motivo. No rompen
   * el documento: el agente las pasa a `warnings` del resultado.
   */
  warnings: string[];
}

/**
 * Decide qué hacer con cada sección del preset.
 *
 * Para `landing`, devuelve una página (`p_home`, `/`) con la lista de secciones
 * que ya producía antes. Para `site`, devuelve las cuatro páginas del contrato
 * T-003.3. En ambos casos el resultado es coherente con lo que `draftSite`
 * construirá: plan y documento no pueden discrepar.
 */
export function planSections(brief: QuickBrief, preset: Preset, copy?: SiteCopy, photos?: SitePhotos): Plan {
  const shape = classifyShape(brief);
  const { copy: text, substituted } = completeCopy(copy, brief);
  const galleryPhotos = photos?.gallery.length ?? 0;

  /**
   * Variante por tipo de sección, tal como la declara el preset.
   *
   * Se consulta en `write`, que es el único sitio donde se decide una sección
   * escrita: así la variante llega igual en la landing (que sale de
   * `preset.sections`) y en la forma «sitio», cuya portada se compone con el
   * patrón del producto y no recorre el preset. Sin esta tabla, la dirección de
   * arte solo se aplicaría a la mitad de los sitios.
   */
  const variantesDelPreset = new Map<string, string>();
  for (const seccion of preset.sections) {
    if (typeof seccion.variant === "string" && seccion.variant !== "") {
      variantesDelPreset.set(seccion.type, seccion.variant);
    }
  }

  const write = (type: string, as: string, reason: string, variant?: string): PlannedSection => {
    const efectiva = variant ?? variantesDelPreset.get(as) ?? variantesDelPreset.get(type);
    const origin = originFromSet(as, substituted, brief);
    const base = origin === undefined ? { type, as, action: "write" as const, reason } : { type, as, action: "write" as const, reason, origin };
    // `exactOptionalPropertyTypes`: la clave se omite, no se pone `undefined`.
    return efectiva === undefined ? base : { ...base, variant: efectiva };
  };
  const omit = (type: string, reason: string): PlannedSection => ({ type, as: type, action: "omit", reason });

  // Construye la lista de secciones del preset (lógica preexistente).
  function buildPresetSections(): { sections: PlannedSection[]; warnings: string[] } {
    const sections: PlannedSection[] = [];
    for (const s of preset.sections) {
      // La variante del preset viaja con su sección; el resto del plan la ignora
      // si la sección se omite o se degrada.
      const variant = typeof s.variant === "string" && s.variant !== "" ? s.variant : undefined;
      switch (s.type) {
        case "image":
          sections.push(omit(s.type, "sin_assets_del_dueno"));
          break;
        case "gallery":
          sections.push(galleryPhotos >= GALLERY_MIN ? write(s.type, "gallery", "fotos_de_la_busqueda") : omit(s.type, "sin_fotos_suficientes"));
          break;
        case "features":
          sections.push(text.services.length >= MIN_SERVICES ? write(s.type, "features", "preset", variant) : omit(s.type, "sin_servicios_del_dueno"));
          // «Cómo funciona» es una lista numerada: su variante es `steps` por
          // naturaleza, no una decisión del preset. Así hereda también el ancho
          // estrecho, que es lo que rompe la racha con «qué ofrecemos».
          sections.push(text.process.length >= MIN_PROCESS ? write("process", "process", "preset", "steps") : omit("process", "sin_pasos_del_dueno"));
          break;
        case "testimonial":
          // Con testimonios ESCRITOS POR EL DUEÑO se publican (T-032). Antes se
          // tiraban siempre, aunque el brief los trajera. Sin ellos, nada:
          // ni sección vacía ni marcador.
          sections.push(
            sectionSupported("testimonials", text, galleryPhotos, brief)
              ? write("testimonials", "testimonials", "datos_del_dueno")
              : omit(s.type, "testimonio_requiere_cliente_real"),
          );
          break;
        case "pricing":
          // Antes se omitia siempre. Ahora la seccion va: con los precios del
          // dueno si los dio y con la tabla de ejemplo del sector si no.
          sections.push(write(s.type, "pricing", ownerDataFor("pricing", brief) ? "datos_del_dueno" : "ejemplo_del_sector", variant));
          break;
        case "team":
        case "hours":
          sections.push(write(s.type, s.type, ownerDataFor(s.type, brief) ? "datos_del_dueno" : "ejemplo_del_sector", variant));
          break;
        case "faq":
          sections.push(text.faq.length >= MIN_FAQ ? write(s.type, "faq", "preset") : omit(s.type, "sin_preguntas_del_dueno"));
          break;
        case "hero":
        case "contact":
        case "cta":
          sections.push(write(s.type, s.type, "preset", variant));
          break;
        default:
          sections.push(text.aboutBody === "" ? omit(s.type, "sin_about_del_dueno") : write(s.type, s.type, "preset", variant));
      }
    }
    const hasGallery = sections.some((s) => s.as === "gallery" && s.action === "write");
    if (galleryPhotos >= GALLERY_MIN && !hasGallery) {
      let at = 0;
      sections.forEach((s, i) => {
        if (s.as === "features" || s.as === "process") at = i + 1;
      });
      sections.splice(at, 0, write("gallery", "gallery", "fotos_de_la_busqueda"));
    }
    return closePlan(sections, text, write, brief, galleryPhotos);
  }

  /**
   * Página de una plantilla: la composición la decide la BASE, no la completitud.
   *
   * POR QUÉ UNA RAMA Y NO UN PARÁMETRO DE `closePlan`: el criterio del 28-nov
   * («precios, equipo y horario no faltan nunca») y la completitud canónica son
   * contratos del camino de PRESETS, donde el preset solo describe estilo. En
   * una plantilla, en cambio, qué secciones entran ES el producto: si el
   * planificador añadiera las que la base no declara, las 24 plantillas
   * acabarían con la misma página completada y el catálogo sería decoración.
   *
   * Lo que sí se mantiene, porque es contrato de la página y no composición:
   * hero primero, contacto y cierre al final, ni una racha de tres anchos
   * iguales. Y lo que la política de adaptación ya decidió (secciones de
   * negocio, invertidas, motion) llega aquí hecho `preset.sections`.
   */
  function buildFinalSections(): { sections: PlannedSection[]; warnings: string[] } {
    const sections: PlannedSection[] = [];
    for (const s of preset.sections) {
      const variant = typeof s.variant === "string" && s.variant !== "" ? s.variant : undefined;
      switch (s.type) {
        case "image":
          sections.push(omit(s.type, "sin_assets_del_dueno"));
          break;
        case "gallery":
          sections.push(
            galleryPhotos >= GALLERY_MIN
              ? write(s.type, "gallery", "fotos_de_la_busqueda")
              : omit(s.type, "sin_fotos_suficientes"),
          );
          break;
        case "features":
          sections.push(
            text.services.length >= MIN_SERVICES
              ? write(s.type, "features", "plantilla", variant)
              : omit(s.type, "sin_servicios_del_dueno"),
          );
          break;
        case "process":
          sections.push(
            text.process.length >= MIN_PROCESS
              ? write(s.type, "process", "plantilla", variant ?? "steps")
              : omit(s.type, "sin_pasos_del_dueno"),
          );
          break;
        case "faq":
          sections.push(
            text.faq.length >= MIN_FAQ ? write(s.type, "faq", "plantilla", variant) : omit(s.type, "sin_preguntas_del_dueno"),
          );
          break;
        case "metrics":
        case "testimonials":
          // Solo con datos del dueño: la política de adaptación ya las quitó si
          // no los había; aquí se vuelve a comprobar por si llegó un preset
          // `final` construido a mano.
          sections.push(
            sectionSupported(s.type, text, galleryPhotos, brief)
              ? write(s.type, s.type, "datos_del_dueno", variant)
              : omit(s.type, s.type === "metrics" ? "sin_cifras_del_dueno" : "testimonio_requiere_cliente_real"),
          );
          break;
        case "pricing":
        case "team":
        case "hours":
          sections.push(
            write(s.type, s.type, ownerDataFor(s.type, brief) ? "datos_del_dueno" : "ejemplo_del_sector", variant),
          );
          break;
        case "text":
          sections.push(
            text.aboutBody.trim() === "" ? omit(s.type, "sin_about_del_dueno") : write(s.type, s.type, "plantilla", variant),
          );
          break;
        default:
          // hero, contact, cta y cualquier tipo que la base declare: se escriben.
          sections.push(write(s.type, s.type, "plantilla", variant));
          break;
      }
    }
    // Contratos que sobreviven a cualquier composición: hay h1 y hay cierre.
    const has = (type: string) => sections.some((s) => s.as === type && s.action === "write");
    if (!has("hero")) sections.unshift(write("hero", "hero", "h1_obligatorio"));
    if (!has("cta") && !has("contact")) sections.push(write("cta", "cta", "cierre_obligatorio"));
    const ritmo = ajustarRitmo(ordenarSecciones(sections));
    return { sections: ritmo.secciones, warnings: ritmo.warnings };
  }

  if (shape === "landing") {
    const built = preset.final === true ? buildFinalSections() : buildPresetSections();
    return {
      presetId: preset.id,
      shape,
      pages: [{ slug: "/", title: preset.id, sections: built.sections }],
      warnings: built.warnings,
    };
  }

  // shape === "site": cuatro páginas del contrato T-003.3.
  // Cada página lleva solo las secciones que el copy sostiene (completeCopy),
  // sin pricing ni testimonial, y sin el marcador.
  const avisosDePaginas: string[] = [];
  const makeSections = (...types: string[]): PlannedSection[] => {
    const result: PlannedSection[] = [];
    for (const t of types) {
      const supports = sectionSupported(t, text, galleryPhotos, brief);
      // La galería sale de la búsqueda de fotos, no del preset (mismo motivo que en landing).
      if (supports) result.push(write(t, t, t === "gallery" ? "fotos_de_la_busqueda" : "preset"));
      // No se añade omit: en el plan de sitio las páginas ya están definidas,
      // no hay que justificar cada hueco al panel.
    }
    // Mismos contratos que en la landing: orden de lectura y ritmo.
    const ritmo = ajustarRitmo(ordenarSecciones(result));
    avisosDePaginas.push(...ritmo.warnings);
    return ritmo.secciones;
  };

  // T-025: la portada sale del patrón del producto, no de una tabla fija. Las
  // páginas interiores conservan su estructura.
  const home = composeHome(brief, text, galleryPhotos, write);
  // Con plantilla, la portada es la composición de la base; las interiores
  // conservan su estructura, que es contrato del producto (T-003.3).
  let portada: PlannedSection[];
  if (preset.final === true) {
    const built = buildFinalSections();
    portada = built.sections;
    avisosDePaginas.push(...built.warnings);
  } else {
    const ritmo = ajustarRitmo(ordenarSecciones(home.sections));
    portada = ritmo.secciones;
    avisosDePaginas.push(...ritmo.warnings);
  }
  const avisosFinales = [...(preset.final === true ? [] : home.warnings), ...avisosDePaginas];
  return {
    presetId: preset.id,
    shape,
    ...(preset.final === true ? {} : { composition: home.composition }),
    warnings: [...new Set(avisosFinales)],
    pages: [
      { slug: "/",              title: preset.id, sections: portada },
      { slug: "/servicios",     title: "Servicios",       sections: makeSections("hero", "features", "pricing", "process", "team", "gallery", "cta") },
      { slug: "/sobre-nosotros",title: "Sobre nosotros",  sections: makeSections("hero", "text", "faq") },
      { slug: "/contacto",      title: "Contacto",        sections: makeSections("hero", "hours", "contact") },
    ],
  };
}

/**
 * Portada de un sitio compuesta desde el patrón del producto (T-025).
 *
 * 1. `productForBrief` → `patternFor` (o el respaldo).
 * 2. Cada sección del patrón se traduce con `PATTERN_SECTION_TYPE`; después se
 *    añaden las consideraciones del producto («Patient testimonials», «Online
 *    booking», «Insurance»…) que tengan tipo y no estén ya.
 * 3. Solo se escribe lo que se puede escribir sin inventar (`sectionSupported`).
 *    Lo que falta va a `warnings`, nunca al documento: así `plan.pages` y
 *    `doc.pages` siguen teniendo las mismas secciones.
 * 4. Orden: `hero` primero; contenido en el orden del patrón; `contact` y `cta`
 *    al final. `features` es obligatoria si el copy la sostiene (un negocio sin
 *    sus servicios en portada no vende nada).
 *
 * La galería NO va en la portada aunque el patrón la pida: las fotos ya están
 * repartidas (T-022), la principal en el hero y la galería en /servicios.
 */
function composeHome(
  brief: QuickBrief,
  text: SiteCopy,
  galleryPhotos: number,
  write: (type: string, as: string, reason: string) => PlannedSection,
): { sections: PlannedSection[]; warnings: string[]; composition: Composition } {
  const product = productForBrief(brief);
  const resolved = patternFor(product);
  const warnings: string[] = [];
  if (resolved.match === "respaldo") {
    warnings.push(
      product === undefined
        ? `portada: ningun producto del catalogo casa con el negocio; patron de respaldo ${resolved.pattern.id}`
        : `portada: el patron "${product.landingPattern}" de ${product.id} no existe; patron de respaldo ${resolved.pattern.id}`,
    );
  }

  // Tipos pedidos, en orden y sin repetir, con el motivo de cada uno.
  const wanted: Array<{ type: string; reason: string }> = [];
  const add = (type: string, reason: string) => {
    if (!wanted.some((w) => w.type === type)) wanted.push({ type, reason });
  };
  for (const name of resolved.pattern.sections) {
    if (name === "footer") continue; // El pie lo pinta siempre el renderer.
    const type = PATTERN_SECTION_TYPE[name];
    if (type === undefined || type === null) {
      warnings.push(`portada: el patron pide "${name}" y no hay tipo de seccion equivalente; se omite`);
      continue;
    }
    add(type, `patron_${resolved.pattern.id}`);
  }
  for (const c of product?.considerations ?? []) {
    const type = considerationType(c);
    if (type !== undefined) add(type, `producto_${product?.id ?? ""}`);
  }
  // Lo que el dueño aportó de verdad (cifras, planes, testimonios) se enseña
  // aunque el patrón no lo pida: es su mejor argumento y no es inventado.
  for (const type of ["metrics", "testimonials"] as const) {
    if (sectionSupported(type, text, galleryPhotos, brief)) add(type, "datos_del_dueno");
  }
  // Precios, equipo y horario van SIEMPRE en la portada: con lo que dio el dueno
  // o con la tabla de ejemplo del sector. La seccion no se inventa aqui; las
  // filas y la marca `sample` las pone `draft.ts`.

  for (const type of ["pricing", "team", "hours"] as const) {
    add(type, ownerDataFor(type, brief) ? "datos_del_dueno" : "ejemplo_del_sector");
  }

  const sections: PlannedSection[] = [];
  for (const { type, reason } of wanted) {
    if (type === "gallery") continue; // Las fotos de galería van en /servicios (T-022).
    if (sectionSupported(type, text, galleryPhotos, brief)) {
      sections.push(write(type, type, reason));
    } else if (type === "testimonials" || type === "metrics") {
      warnings.push(`portada: "${type}" requiere datos del dueno y no los dio; se omite sin inventar`);
    }
  }
  const has = (type: string) => sections.some((s) => s.type === type);
  if (!has("features") && sectionSupported("features", text, galleryPhotos, brief)) {
    // Detrás del último bloque de texto o del hero, antes de cualquier otro contenido.
    const at = sections.findIndex((s) => s.type !== "hero" && s.type !== "text");
    const added = write("features", "features", "completitud");
    sections.splice(at === -1 ? sections.length : at, 0, added);
  }
  const hero = sections.find((s) => s.type === "hero") ?? write("hero", "hero", "h1_obligatorio");
  const content = sections.filter((s) => s.type !== "hero" && s.type !== "contact" && s.type !== "cta");
  const contact = sections.filter((s) => s.type === "contact");
  const cta = sections.find((s) => s.type === "cta") ?? write("cta", "cta", "cierre_obligatorio");

  const composition: Composition =
    product === undefined
      ? { patternId: resolved.pattern.id, match: resolved.match }
      : { productId: product.id, patternId: resolved.pattern.id, match: resolved.match };
  return { sections: [hero, ...content, ...contact, cta], warnings, composition };
}

/**
 * ¿El dueño dio datos para esta sección?
 *
 * Es la bisagra del criterio del 28-nov: `pricing`, `team` y `hours` se emiten
 * siempre, pero con el texto del dueño solo cuando lo escribió. Si no, salen de
 * la tabla de ejemplo de su sector y viajan con `sample: true`.
 */
function ownerDataFor(type: string, brief?: QuickBrief): boolean {
  switch (type) {
    case "pricing":
      return (brief?.proof?.plans?.length ?? 0) >= MIN_PLANS;
    case "team":
      return (brief?.proof?.team?.length ?? 0) >= MIN_TEAM;
    case "hours":
      return (brief?.proof?.hours?.length ?? 0) >= MIN_HOURS;
    default:
      return false;
  }
}

/**
 * ¿El copy sostiene esta sección? Sin esto no se añade nada (T-002.6).
 *
 * Se pregunta al copy YA completado (`completeCopy`), que es el mismo que verá
 * el borrador: si dice que hay 3 servicios, hay sección de servicios.
 */
function supports(type: string, text: SiteCopy, brief?: QuickBrief, galleryPhotos = 0): boolean {
  switch (type) {
    case "features":
      return text.services.length >= MIN_SERVICES;
    case "text":
      return text.aboutBody.trim() !== "";
    case "process":
      return text.process.length >= MIN_PROCESS;
    case "faq":
      return text.faq.length >= MIN_FAQ;
    case "gallery":
      return galleryPhotos >= GALLERY_MIN;
    // Cifras y testimonios: SOLO los que escribió el dueño (T-032). Sin `brief`
    // no hay dato que publicar, así que se responde que no.
    case "metrics":
      return (brief?.proof?.metrics?.length ?? 0) >= MIN_METRICS;
    case "testimonials":
      return (brief?.proof?.testimonials?.length ?? 0) >= MIN_TESTIMONIALS;
    // Precios, equipo y horario EXISTEN SIEMPRE (criterio del 28-nov): sin datos
    // del dueño se emiten con la tabla de ejemplo del sector y el documento lo
    // marca `sample: true`. Aqui solo se decide que la seccion va; las filas las
    // escribe `draft.ts` desde el brief o desde `sample-sections.ts`.
    case "pricing":
    case "team":
    case "hours":
      return true;
    default:
      return false;
  }
}

/**
 * ¿Qué contacto del dueño se puede publicar? Correo o teléfono, tal cual.
 *
 * Una sola definición para el plan (que decide el `origin`) y el borrador (que
 * escribe la sección): si discreparan, el panel diría «contacto del dueño» sobre
 * una sección que sale sin datos.
 */
export function ownerContact(brief: QuickBrief): { email: string } | { phone: string } | undefined {
  // El teléfono escrito en su campo propio manda sobre el texto libre, pero SOLO
  // si lo dio el dueño: el hueco que rellena el sistema no se publica como suyo
  // (fase de datos propuestos). El corte a 30 es el tope de `contact.phone` en el
  // esquema del documento.
  //
  // FASE 2b: la marca `phone` de `propuestos` ya no basta para decidir. También
  // se pone cuando el número ES del dueño y lo único conjeturado es su forma
  // internacional (ciudad fuera de la tabla de países, prefijo neutro). Ahí el
  // número sí es suyo y la sección de contacto tiene que enseñarlo: lo que se
  // pregunta es si el valor es el hueco del sistema (`telefonoPuestoSistema`),
  // no si el campo lleva la marca.
  if ((brief.phone ?? "") !== "" && (!(brief.propuestos ?? []).includes("phone") || !telefonoPuestoSistema(brief))) {
    return { phone: brief.phone.length <= 30 ? brief.phone : brief.phone.slice(0, 30).trimEnd() };
  }
  const raw = brief.contact;
  if (raw === PENDING_MARKER || raw.trim() === "") return undefined;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return { email: raw };
  if (isPhoneLike(raw)) return { phone: raw.length <= 30 ? raw : raw.slice(0, 30).trimEnd() };
  return undefined;
}

/**
 * De dónde sale el texto de una sección (T-002.9).
 *
 * Se consulta `substituted`, el conjunto que `completeCopy` construyó al saber
 * exactamente qué claves sustituyó. No se compara texto: comparar producía falsos
 * `copy_generico` cuando el modelo coincidía por casualidad con la plantilla
 * (CTA «Contactar», titular corto igual al genérico).
 *
 * Hero: solo `copy_generico` si titular, subtítulo Y CTA vinieron todos de la
 * plantilla; si uno solo vino del modelo → `copy_del_dueno`.
 */
function originFromSet(type: string, substituted: ReadonlySet<keyof SiteCopy>, brief: QuickBrief): SectionOrigin | undefined {
  const sub = (k: keyof SiteCopy) => substituted.has(k);
  switch (type) {
    case "features":
      return sub("services") ? "copy_generico" : "copy_del_dueno";
    case "text":
      return sub("aboutBody") ? "copy_generico" : "copy_del_dueno";
    case "process":
      return sub("process") ? "copy_generico" : "copy_del_dueno";
    case "faq":
      return sub("faq") ? "copy_generico" : "copy_del_dueno";
    case "hero":
      // Solo genérico si LOS TRES campos vienen de la plantilla.
      return sub("heroHeadline") && sub("heroSubline") && sub("heroCta") ? "copy_generico" : "copy_del_dueno";
    case "cta":
      return sub("closingHeadline") || sub("closingCta") ? "copy_generico" : "copy_del_dueno";
    case "contact":
      return ownerContact(brief) === undefined ? "contacto_generico" : "contacto_del_dueno";
    case "testimonials":
    case "metrics":
      // Solo existen con datos del dueño (T-025): no hay versión genérica.
      return "datos_del_dueno";
    case "pricing":
    case "team":
    case "hours":
      // Existen siempre: del dueño si los dio y, si no, con filas de ejemplo del
      // sector. El panel distingue las dos cosas por este origen (y por `sample`).
      return ownerDataFor(type, brief) ? "datos_del_dueno" : "ejemplo_del_sector";
    default:
      // La galería lleva fotos, no texto: no tiene origen de texto.
      return undefined;
  }
}

/**
 * Cierra el plan: hero primero, contenido obligatorio, contacto y cierre al final.
 *
 * Es el arreglo de T-002.6. Antes se recorría el preset y solo se garantizaba
 * `hero`, así que un preset sin `text` entregaba la página sin presentación y
 * uno sin `features`, sin servicios ni pasos. El catálogo describe estilo; la
 * completitud no puede depender de que cada fila esté bien escrita.
 *
 * Reglas:
 *   - `hero` siempre primero.
 *   - Las canónicas que falten se añaden en orden features → text → process → faq
 *     (los pasos, detrás de los servicios), solo si el copy las sostiene.
 *   - `contact` y `cta` siempre al final, exista o no el preset.
 *   - Lo que el preset sí incluye conserva su posición relativa.
 *
 * Lo añadido aquí cambia el `reason` (por qué está), nunca el `origin` (de dónde
 * sale el texto), que `write` calcula igual que para las secciones del preset.
 */
function closePlan(
  sections: PlannedSection[],
  text: SiteCopy,
  write: (type: string, as: string, reason: string) => PlannedSection,
  brief: QuickBrief,
  galleryPhotos: number,
): { sections: PlannedSection[]; warnings: string[] } {
  const hero = sections.find((s) => s.type === "hero" && s.action === "write") ?? write("hero", "hero", "h1_obligatorio");
  const content = sections.filter((s) => s !== hero && s.type !== "hero" && s.type !== "contact" && s.type !== "cta");
  const closing = sections.filter((s) => s.type === "contact" || s.type === "cta");
  const has = (type: string) => content.some((s) => s.type === type && s.action === "write");
  for (const type of CANONICAL) {
    if (has(type) || !supports(type, text)) continue;
    // El `reason` de completitud repite el origen, como pidió el contrato de
    // T-002.6: el panel lee de un vistazo que se añadió y de dónde sale.
    const added = write(type, type, "completitud");
    content.push({ ...added, reason: `completitud_${added.origin === "copy_del_dueno" ? "copy_del_dueno" : "copy_generico"}` });
  }
  // Cifras y testimonios del dueño: si los dio y el preset no los pidió, se
  // añaden igual. Son su mejor argumento y no son inventados (T-032); sin datos
  // no se añade nada, y `supports` ya lo comprueba.
  for (const tipo of ["metrics", "testimonials"] as const) {
    if (has(tipo) || !supports(tipo, text, brief, galleryPhotos)) continue;
    content.push({ ...write(tipo, tipo, "datos_del_dueno"), reason: "completitud_datos_del_dueno" });
  }
  // Precios, equipo y horario no faltan nunca (criterio del 28-nov): o son del
  // dueno, o son el ejemplo del sector. El motivo dice cual de las dos cosas.
  for (const tipo of ["pricing", "team", "hours"] as const) {
    if (has(tipo)) continue;
    const esDelDueno = ownerDataFor(tipo, brief);
    content.push({
      ...write(tipo, tipo, esDelDueno ? "datos_del_dueno" : "ejemplo_del_sector"),
      reason: esDelDueno ? "completitud_datos_del_dueno" : "completitud_ejemplo_del_sector",
    });
  }
  const contact = closing.find((s) => s.type === "contact") ?? write("contact", "contact", "cierre_obligatorio");
  const cta = closing.find((s) => s.type === "cta") ?? write("cta", "cta", "cierre_obligatorio");
  // El orden de lectura se aplica al final, con todo ya dentro: el hero primero
  // y el cierre al final son el mismo contrato, no casos aparte. Después, el
  // ritmo: ni tres anchos iguales seguidos ni dos clases iguales seguidas.
  const ritmo = ajustarRitmo(ordenarSecciones([hero, ...content, contact, cta]));
  return { sections: ritmo.secciones, warnings: ritmo.warnings };
}

/** Los tipos que el borrador debe escribir, en orden y ya resueltos. */
export function plannedTypes(plan: Plan): string[] {
  // Compatibilidad: para landing devuelve las secciones de la primera página.
  const first = plan.pages[0];
  if (!first) return [];
  return first.sections.filter((s) => s.action !== "omit").map((s) => s.as);
}

/**
 * Igual que `plannedTypes` pero con la VARIANTE de cada sección (T-031).
 *
 * POR QUÉ EXISTE: el documento se armaba recorriendo tipos sueltos, así que la
 * `variant` que traía el plan se quedaba en el camino y todas las webs salían
 * con el mismo esqueleto. `draft.ts` necesita tipo y variante juntos.
 */
export function plannedSections(plan: Plan): Array<{ type: string; variant?: string }> {
  const first = plan.pages[0];
  if (!first) return [];
  return first.sections
    .filter((s) => s.action !== "omit")
    .map((s) => (s.variant === undefined ? { type: s.as } : { type: s.as, variant: s.variant }));
}

/**
 * ¿El copy sostiene esta sección para las páginas de sitio (T-003.3)?
 * Distinción respecto a `supports`: también acepta hero, contact y cta que
 * siempre se escriben, y gallery que depende de las fotos disponibles.
 */
function sectionSupported(type: string, text: SiteCopy, galleryPhotos: number, brief: QuickBrief): boolean {
  switch (type) {
    case "hero":
    case "contact":
    case "cta":
      return true;
    case "features":
      return text.services.length >= MIN_SERVICES;
    case "process":
      return text.process.length >= MIN_PROCESS;
    case "text":
      return text.aboutBody.trim() !== "";
    case "faq":
      return text.faq.length >= MIN_FAQ;
    case "gallery":
      return galleryPhotos >= GALLERY_MIN;
    // T-025: solo con datos que dio el dueño. No hay respaldo genérico posible:
    // un testimonio, un precio o una cifra «de ejemplo» afirmarían un hecho falso.
    case "testimonials":
      return (brief.proof?.testimonials?.length ?? 0) >= MIN_TESTIMONIALS;
    case "pricing":
    case "team":
    case "hours":
      // Siempre: sin datos del dueno, filas de ejemplo del sector (28-nov).
      return true;
    case "metrics":
      return (brief.proof?.metrics?.length ?? 0) >= MIN_METRICS;
    default:
      return false;
  }
}

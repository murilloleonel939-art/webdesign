// POLÍTICA DE ADAPTACIÓN de una plantilla al negocio del cliente.
//
// POR QUÉ EXISTE: una plantilla es una composición CERRADA. Si al adaptarla el
// sistema pudiera hacer lo que quisiera, volveríamos al problema de partida:
// cada sitio sería una improvisación distinta y el catálogo no significaría
// nada. Esta política dice, como DATO y no como prosa, qué se puede tocar y qué
// no, y `adaptarPlantilla` la aplica. Ninguna de las dos cosas es consejo: las
// pruebas de `plantillas-anti-ia.test.mjs` recorren las 24 combinaciones y
// fallan si se sale de aquí.
//
// Lo que la política NO hace: elegir plantilla (eso es `seleccion-plantilla.ts`)
// ni escribir copy/fotos (eso ya lo hacía el agente).

import type { QuickBrief } from "./brief.js";
import type { Preset } from "./draft.js";
import { GALLERY_MIN, MIN_HOURS, MIN_METRICS, MIN_PLANS, MIN_TEAM, MIN_TESTIMONIALS, ajustarAnchos, anchoDe, type PlannedSection } from "./plan.js";
import { REGLAS_SECTOR, type Plantilla, type ReglasDeSector, type SeccionDeBase, type TipoDeSeccion } from "./plantillas.js";
import type { Sector } from "./sector.js";

/**
 * La política, en datos.
 *
 * `puede` y `noPuede` no son listas decorativas: `puede` enumera los ajustes que
 * `adaptarPlantilla` sabe aplicar (cada uno está implementado y tiene prueba) y
 * `noPuede` los que ninguna ruta del agente hace. Si alguien añade un ajuste,
 * viene aquí primero.
 */
export const POLITICA_ADAPTACION = {
  puede: [
    {
      clave: "incluir_galeria_minimo_fotos",
      detalle: "Si el sector quitó la galería (o la base no la declara) y hay al menos `GALLERY_MIN` fotos, la portada recupera la galería detrás de las listas: una portada publicada no sale con una sola foto.",
    },
    {
      clave: "quitar_secciones_de_negocio",
      detalle: "Las secciones de negocio (pricing, team, hours, gallery, metrics) salen de la plantilla si el sector no las pide o si no hay datos que las sostengan.",
    },
    {
      clave: "incluir_secciones_de_negocio",
      detalle: "Se queda con las que la base ADEMÁS declara y el sector pide: la plantilla nunca gana una sección que su base no declare.",
    },
    {
      clave: "invertir_columnas",
      detalle: "Solo en las variantes que lo admiten (`contact` con `split`, que es el formulario y los datos a dos columnas).",
    },
    {
      clave: "bajar_motion",
      detalle: "El movimiento baja del tono (por sector o por petición del dueño) y nunca sube por encima del tono.",
    },
    {
      clave: "ritmo_de_anchos",
      detalle: "text, contact y cta pueden cambiar a su alterna de ancho para romper tres secciones seguidas del mismo ancho. Es la única sustitución de variante permitida.",
    },
    {
      clave: "elegir_fotos_y_copy",
      detalle: "Fotos del banco del sector y copy del brief. No cambian la composición.",
    },
  ],
  noPuede: [
    { clave: "cambiar_paleta", detalle: "Ni el fondo, ni la tinta, ni el acento del tono." },
    { clave: "cambiar_tipografia", detalle: "Ni la familia ni la escala del tono." },
    { clave: "inventar_composicion", detalle: "Ni cambiar la base, ni el orden de lectura, ni añadir secciones que la base no declare." },
    { clave: "romper_contraste", detalle: "Ningún ajuste puede dejar un par de texto por debajo de 4.5:1." },
    { clave: "variantes_fuera_de_la_base", detalle: "hero, features y gallery conservan exactamente la variante que declara la base." },
  ],
} as const;

/** Clave de un ajuste aplicado; se registra en `ajustes`. */
export type ClaveDeAjuste =
  | "incluir_galeria_minimo_fotos"
  | "quitar_seccion_sector"
  | "quitar_seccion_sin_datos"
  | "invertir_columnas"
  | "bajar_motion_sector"
  | "bajar_motion_dueno"
  | "ritmo_de_anchos";

/**
 * Recorte de movimiento por sector, como dato.
 *
 * POR QUÉ: hay sectores donde el carrusel o la marquesina sobran aunque el tono
 * los pida (una clínica no se mueve). El recorte solo BAJA: `Math.min` con el
 * `motion` del tono.
 */
export const RECORTE_MOTION: Record<Sector, number> = {
  despacho: 3,
  hosteleria: 8,
  comercio: 6,
  salud: 2,
  taller: 3,
  belleza: 7,
  // Sin criterio propio: no recorta nada (10 es el máximo del dial).
  neutro: 10,
};

/**
 * Variantes que admiten INVERTIR sus columnas.
 *
 * Lista cerrada: `contact` en `split` es una rejilla de dos columnas (datos a la
 * izquierda, formulario a la derecha); invertirla es poner el formulario
 * primero. No hay otra variante del catálogo con dos columnas simétricas, y una
 * que no esté aquí no se invierte aunque alguien lo pida.
 */
export const INVERTIBLES: Readonly<Record<string, string>> = {
  contact: "split",
};

/** La variante invertida de `contact--split`. */
export const VARIANTE_INVERTIDA = "split-invertido";

/** Qué se puede quitar de una base: las secciones de negocio. */
const SECCIONES_DE_NEGOCIO = new Set<TipoDeSeccion>(["pricing", "team", "hours", "gallery", "metrics", "testimonials"]);

export interface EntradaAdaptacion {
  plantilla: Plantilla;
  sector: Sector;
  /** Brief del dueño: solo se miran los datos que sostienen secciones. */
  brief?: QuickBrief;
  /** Hay fotos de galería suficientes (`>= GALLERY_MIN`). */
  hasGallery?: boolean;
  /** La portada lleva foto. Sin foto, el formulario va primero en una `split`. */
  hasHeroPhoto?: boolean;
  /** Movimiento que pidió el dueño (0-10). Solo puede bajar el del tono. */
  requestedMotion?: number;
  /**
   * Reglas del sector, si vienen del catálogo (BD). Sin ellas se usan las de
   * `REGLAS_SECTOR`. La política aplicada es la misma: `POLITICA_ADAPTACION`.
   */
  reglasDeSector?: ReglasDeSector | undefined;
}

/** Una sección ya adaptada, con el motivo de que esté. */
export interface SeccionAdaptada {
  type: TipoDeSeccion;
  variant?: string;
  /** `plantilla`, `sector`, `datos_del_dueno`, `ejemplo_del_sector`, `fotos`. */
  reason: string;
}

export interface Adaptacion {
  plantillaId: string;
  baseId: string;
  tonoId: string;
  sector: Sector;
  sections: SeccionAdaptada[];
  dials: { variance: number; motion: number; density: number };
  /** Ajustes aplicados, en orden. Sin esto no se puede auditar una adaptación. */
  ajustes: ClaveDeAjuste[];
  /** Lo que la política no pudo cumplir (p. ej. racha de anchos sin alterna). */
  warnings: string[];
  /** Preset listo para `planSections`/`draftSite`. */
  preset: Preset;
}

/**
 * ¿El brief sostiene esta sección de negocio?
 *
 * pricing, team y hours se sostienen siempre (sin datos del dueño van con las
 * filas de ejemplo del sector y `sample: true`). metrics y testimonials no: un
 * número o una cita de ejemplo afirmaría un hecho falso. La galería depende de
 * que haya fotos.
 */
function seccionSostenida(type: TipoDeSeccion, brief: QuickBrief | undefined, hasGallery: boolean | undefined): boolean {
  switch (type) {
    // Precios, equipo y horario se sostienen SIEMPRE: sin datos del dueño se
    // emiten con las filas de ejemplo del sector y `sample: true`.
    case "pricing":
    case "team":
    case "hours":
      return true;
    case "metrics":
      return (brief?.proof?.metrics?.length ?? 0) >= MIN_METRICS;
    case "testimonials":
      return (brief?.proof?.testimonials?.length ?? 0) >= MIN_TESTIMONIALS;
    case "gallery":
      return hasGallery === true;
    default:
      return true;
  }
}

/** Motivo con el que entra una sección de negocio. */
function motivoDeNegocio(type: TipoDeSeccion, brief: QuickBrief | undefined): string {
  switch (type) {
    case "pricing":
      return (brief?.proof?.plans?.length ?? 0) >= MIN_PLANS ? "datos_del_dueno" : "ejemplo_del_sector";
    case "team":
      return (brief?.proof?.team?.length ?? 0) >= MIN_TEAM ? "datos_del_dueno" : "ejemplo_del_sector";
    case "hours":
      return (brief?.proof?.hours?.length ?? 0) >= MIN_HOURS ? "datos_del_dueno" : "ejemplo_del_sector";
    case "gallery":
      return "fotos";
    default:
      return "datos_del_dueno";
  }
}

/**
 * Adapta una plantilla al brief y al sector. Función PURA: mismo entrada, misma
 * salida, sin reloj, sin azar y sin modelo.
 *
 * Pasos, en este orden (el orden importa: cada uno ve el resultado del anterior):
 *
 *  1. **Secciones.** Se recorre la base y se queda lo que el sector pide y los
 *     datos sostienen. Nunca se añade una sección que la base no declare.
 *  2. **Orden de lectura.** hero primero y contacto/cierre al final; lo demás
 *     conserva el orden de la base.
 *  3. **Ritmo de anchos.** `ajustarAnchos` cambia la alterna de text/contact/cta
 *     si hay tres secciones seguidas con el mismo ancho. Es la única variante
 *     que se puede mover y solo entre las declaradas para ese tipo.
 *  4. **Inversión de columnas.** Si la portada no lleva foto, `contact--split`
 *     se invierte para que el formulario quede primero: sin imagen a la
 *     izquierda, el texto solo no equilibra la rejilla. Va DESPUÉS del ritmo
 *     porque invertir no cambia el ancho.
 *  5. **Movimiento.** Se queda con el mínimo entre el tono, el recorte del
 *     sector y lo que pidió el dueño. Subir no es una opción.
 */
export function adaptarPlantilla(entrada: EntradaAdaptacion): Adaptacion {
  const { plantilla, sector, brief, hasGallery, hasHeroPhoto, requestedMotion, reglasDeSector } = entrada;
  const reglas = reglasDeSector ?? REGLAS_SECTOR[sector];
  const ajustes: ClaveDeAjuste[] = [];
  const warnings: string[] = [];

  // 1. Secciones.
  const kept: Array<{ s: SeccionDeBase; reason: string }> = [];
  for (const s of plantilla.sections) {
    if (SECCIONES_DE_NEGOCIO.has(s.type)) {
      if (!reglas.secciones.includes(s.type)) {
        ajustes.push("quitar_seccion_sector");
        continue;
      }
      if (!seccionSostenida(s.type, brief, hasGallery)) {
        ajustes.push("quitar_seccion_sin_datos");
        continue;
      }
      kept.push({ s, reason: motivoDeNegocio(s.type, brief) });
      continue;
    }
    kept.push({ s, reason: "plantilla" });
  }

  // 2. Secciones ya filtradas, sin tocar variantes todavía.
  const secciones: SeccionAdaptada[] = kept.map(({ s, reason }) =>
    s.variant === undefined ? { type: s.type, reason } : { type: s.type, variant: s.variant, reason },
  );

  // 2 (bis). Orden de lectura: hero primero, contacto y cierre al final.
  const hero = secciones.filter((s) => s.type === "hero");
  const cierre = secciones.filter((s) => s.type === "contact" || s.type === "cta");
  const cuerpo = secciones.filter((s) => s.type !== "hero" && s.type !== "contact" && s.type !== "cta");
  let ordenadas = [...hero, ...cuerpo, ...cierre];

  // 2 (ter). Galería mínima de la portada (criterio 1 del 29-nov).
  //
  // POR QUÉ ESTA ES LA ÚNICA SECCIÓN QUE PUEDE ENTRAR SIN ESTAR EN LA BASE: una
  // portada publicada con una sola foto (la del hero) se lee como plantilla, y
  // conseguir las fotos es responsabilidad del sistema, no del dueño. Cuando el
  // sector quitó la galería (`despacho` no la pide) o la base no la declara
  // (`carta`, `ficha`, `manifiesto`), y hay fotos suficientes, la galería vuelve
  // detrás de las listas —con la variante de la base si la declaraba— y el
  // ajuste queda registrado. Es un añadido con motivo (`fotos`), no una
  // improvisación: `incumplimientosDePolitica` solo lo admite marcado así.
  if (hasGallery === true && !ordenadas.some((s) => s.type === "gallery")) {
    const varianteDeLaBase = plantilla.sections.find((s) => s.type === "gallery")?.variant;
    let at = 0;
    ordenadas.forEach((s, i) => {
      if (s.type === "hero" || s.type === "text" || s.type === "features" || s.type === "process") at = i + 1;
    });
    ordenadas.splice(
      at,
      0,
      varianteDeLaBase === undefined ? { type: "gallery", reason: "fotos" } : { type: "gallery", variant: varianteDeLaBase, reason: "fotos" },
    );
    ajustes.push("incluir_galeria_minimo_fotos");
  }

  // 3. Ritmo de anchos: se aplica sobre `PlannedSection` (lo que espera el
  //    ajustador) y se vuelve a `SeccionAdaptada`. Va ANTES de invertir porque
  //    invertir no cambia el ancho: si se invirtiera primero, el ajustador
  //    volvería a mover el contacto y la inversión se perdería.
  const planas: PlannedSection[] = ordenadas.map((s) => ({
    type: s.type,
    as: s.type,
    action: "write",
    reason: s.reason,
    ...(s.variant === undefined ? {} : { variant: s.variant }),
  }));
  const ritmo = ajustarAnchos(planas);
  if (ritmo.secciones.some((s, i) => s.variant !== planas[i]?.variant)) ajustes.push("ritmo_de_anchos");
  warnings.push(...ritmo.warnings);
  ordenadas = ritmo.secciones.map((s) => ({
    type: s.type as TipoDeSeccion,
    reason: s.reason,
    ...(s.variant === undefined ? {} : { variant: s.variant }),
  }));

  // 4. Inversión de columnas (solo las variantes de `INVERTIBLES`). Se aplica
  //    sobre la variante que dejó el ritmo: si el ritmo la cambió a `default`,
  //    ya no es `split` y no hay nada que invertir.
  if (hasHeroPhoto === false) {
    ordenadas = ordenadas.map((s) => {
      const invertible = INVERTIBLES[s.type];
      if (invertible === undefined || (s.variant ?? "default") !== invertible) return s;
      ajustes.push("invertir_columnas");
      return { ...s, variant: VARIANTE_INVERTIDA };
    });
  }

  // 5. Movimiento: solo baja.
  const delTono = plantilla.dials.motion;
  const delSector = RECORTE_MOTION[sector];
  let motion = Math.min(delTono, delSector);
  if (motion < delTono) ajustes.push("bajar_motion_sector");
  if (typeof requestedMotion === "number" && Number.isFinite(requestedMotion)) {
    const pedido = Math.max(0, Math.min(10, Math.round(requestedMotion)));
    if (pedido < motion) {
      motion = pedido;
      ajustes.push("bajar_motion_dueno");
    }
  }

  const dials = { ...plantilla.dials, motion };
  const preset: Preset = {
    id: plantilla.id,
    name: plantilla.name,
    summary: plantilla.summary,
    keywords: [...plantilla.keywords],
    // Paleta y tipografía: del TONO, sin tocar. Es lo primero que prohíbe la política.
    colors: { ...plantilla.colors },
    typography: { ...plantilla.typography },
    spacing: { ...plantilla.spacing },
    radius: plantilla.radius,
    dials,
    sections: ordenadas.map((s) => (s.variant === undefined ? { type: s.type } : { type: s.type, variant: s.variant })),
    final: true,
    plantilla: { baseId: plantilla.baseId, tonoId: plantilla.tonoId },
  };

  return {
    plantillaId: plantilla.id,
    baseId: plantilla.baseId,
    tonoId: plantilla.tonoId,
    sector,
    sections: ordenadas,
    dials,
    ajustes: [...new Set(ajustes)],
    warnings,
    preset,
  };
}

/**
 * Comprueba que una adaptación cumple la política. Devuelve los incumplimientos.
 *
 * POR QUÉ HAY UNA COMPROBACIÓN ADEMÁS DE LA FUNCIÓN: la función puede cambiar y
 * la prueba tiene que fallar cuando cambie mal. Esto es la política escrita al
 * revés, y se ejecuta en las pruebas sobre las 24 plantillas × 7 sectores.
 */
export function incumplimientosDePolitica(adaptacion: Adaptacion, plantilla: Plantilla): string[] {
  const fallos: string[] = [];
  const preset = adaptacion.preset;

  if (preset.colors.ground !== plantilla.colors.ground || preset.colors.ink !== plantilla.colors.ink || preset.colors.accent !== plantilla.colors.accent) {
    fallos.push(`${plantilla.id}: cambió la paleta del tono`);
  }
  if (preset.typography.family !== plantilla.typography.family || preset.typography.scale !== plantilla.typography.scale) {
    fallos.push(`${plantilla.id}: cambió la tipografía del tono`);
  }
  if (preset.radius !== plantilla.radius) fallos.push(`${plantilla.id}: cambió el radio del tono`);
  if (adaptacion.dials.motion > plantilla.dials.motion) {
    fallos.push(`${plantilla.id}: subió el motion por encima del tono (${adaptacion.dials.motion} > ${plantilla.dials.motion})`);
  }

  const declaradas = new Map<string, string>();
  for (const s of plantilla.sections) declaradas.set(s.type, s.variant ?? "default");
  for (const s of adaptacion.sections) {
    const original = declaradas.get(s.type);
    if (original === undefined) {
      // Única excepción: la galería mínima de la portada, y solo marcada con su
      // motivo (`fotos`). Una sección que la base no declara y que llega con
      // cualquier otro motivo sigue siendo un incumplimiento.
      if (s.type === "gallery" && s.reason === "fotos") continue;
      fallos.push(`${plantilla.id}: la sección ${s.type} no está en la base`);
      continue;
    }
    const actual = s.variant ?? "default";
    if (actual === original) continue;
    // Las tres únicas variantes que la política deja mover, y solo entre las
    // alternas de ancho que el catálogo declara para ese tipo.
    const esRitmo = (s.type === "text" && actual === "wide" && original === "narrow") ||
      (s.type === "text" && actual === "narrow" && original === "wide") ||
      (s.type === "contact" && (actual === "default" || actual === "split" || actual === VARIANTE_INVERTIDA)) ||
      (s.type === "cta" && (actual === "default" || actual === "block"));
    if (!esRitmo) fallos.push(`${plantilla.id}: cambió la variante de ${s.type} a ${actual}, que la base no declara`);
  }

  // Orden: hero primero y cierre al final, siempre.
  const tipos = adaptacion.sections.map((s) => s.type);
  if (tipos.length > 0 && tipos[0] !== "hero") fallos.push(`${plantilla.id}: el hero no va primero`);
  const ultimo = tipos[tipos.length - 1];
  if (ultimo !== "cta" && ultimo !== "contact") fallos.push(`${plantilla.id}: la página no cierra con contacto o CTA`);

  // Y ninguna racha de tres anchos iguales (con la marca `plantilla` en el motivo).
  for (let i = 2; i < adaptacion.sections.length; i += 1) {
    const a = adaptacion.sections[i - 2]!;
    const b = adaptacion.sections[i - 1]!;
    const c = adaptacion.sections[i]!;
    const [wa, wb, wc] = [anchoDe(a.type, a.variant), anchoDe(b.type, b.variant), anchoDe(c.type, c.variant)];
    if (wa === wc && wb === wc) fallos.push(`${plantilla.id}: tres secciones seguidas en ancho ${wc} (${c.type})`);
  }
  return fallos;
}

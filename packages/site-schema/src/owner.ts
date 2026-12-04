import type { Page, Section, SiteDocument } from "./index.js";

// Autoría del contenido (T-027).
//
// El agente de diseño no rediseña: reconstruye el documento entero desde el
// preset (`draftSite`). Sin una fusión, un rediseño borra lo que el dueño acababa
// de escribir en el panel —testimonios, precios, cifras, su titular, su teléfono—
// y eso no tiene vuelta atrás que el dueño sepa usar.
//
// Dos piezas y una sola idea: la autoría se MARCA cuando el dueño guarda
// (`markOwnerEdits`) y se RESPETA cuando el agente vuelve a generar
// (`mergeOwnerContent`). Ninguna de las dos adivina comparando textos a ojo: la
// marca la escribe el único que sabe quién guardó (el guardado del panel) y la
// fusión solo la lee.
//
// Lo que el dueño manda:
//   - `testimonials`, `testimonial`, `pricing` y `metrics` (T-025): nacen solo de
//     sus datos, así que se conservan enteras y nunca se inventan;
//   - el `email` y el `phone` del contacto;
//   - cada prop que él cambió a mano.
//
// Lo que manda el rediseño: estilo, orden, estructura y los textos que el dueño
// nunca tocó. La excepción está en `changeRequest`: cuando el dueño pide un
// cambio explícito en el chat, sus textos viejos no se conservan (si no, su
// petición no se aplicaría nunca).

/** Tipos que solo existen con datos del dueño: su contenido es suyo por definición. */
const OWNER_DATA_TYPES = new Set(["testimonials", "testimonial", "pricing", "metrics"]);

/**
 * Lo que hay que devolver a la página si el rediseño lo deja fuera.
 *
 * `testimonial` (en singular) no está: el agente no lo escribe nunca, así que
 * solo aparece si el dueño lo añadió, y en ese caso ya lo alcanza la fusión por
 * sección mientras el tipo siga en la página.
 */
const RESTORE_TYPES = new Set(["testimonials", "pricing", "metrics"]);

/** Datos de contacto que no se pierden aunque el brief nuevo no los traiga. */
const CONTACT_KEYS = ["email", "phone"] as const;

/** Delante de estos tipos se colocan los bloques recuperados: contacto y cierre van al final. */
const TAIL_TYPES = new Set(["contact", "cta"]);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Sección con sus marcas, sin dejar `ownerEdited` vacío en el documento. */
function withMarks(section: Section, marks: readonly string[] | undefined): Section {
  const clean = [...new Set(marks ?? [])];
  if (clean.length === 0) {
    // Sin marcas no se deja la clave puesta: un `ownerEdited: []` en cada
    // sección ensuciaría el documento y el hash del borrador.
    const copy: Section = { ...section };
    delete copy.ownerEdited;
    return copy;
  }
  return { ...section, ownerEdited: clean.sort() };
}

/** ¿Son la misma página? El id manda; el slug cubre un documento reconstruido. */
function findPage(pages: readonly Page[], target: Page): Page | undefined {
  return pages.find((p) => p.id === target.id) ?? pages.find((p) => p.slug === target.slug);
}

/**
 * Sección del documento anterior que corresponde a esta del nuevo.
 *
 * Primero por id, que es lo que asigna cada escritor (`s_hero`, `s_pricing`), y
 * solo si no hay por tipo, que es lo que salva el caso real: el panel crea la
 * sección con su propio id (`testimonials-1`) y el agente la reconstruye como
 * `s_testimonials`. Se consume cada anterior una vez para no emparejar los dos
 * bloques `features` de una página con el mismo anterior.
 */
function takePrevious(prevSections: readonly Section[], used: Set<number>, target: Section): Section | undefined {
  const byId = prevSections.findIndex((s, i) => !used.has(i) && s.id === target.id);
  const index = byId !== -1 ? byId : prevSections.findIndex((s, i) => !used.has(i) && s.type === target.type);
  if (index === -1) return undefined;
  used.add(index);
  return prevSections[index];
}

/**
 * Marca como del dueño los props que él escribió.
 *
 * Se llama desde el guardado del panel (`actorType: "user"`), con el documento
 * que había en la base: la diferencia entre los dos es la prueba de autoría.
 * No compara contra lo que el agente habría escrito —eso sería una heurística—
 * sino contra lo que había guardado, que es un hecho.
 *
 * Las marcas anteriores se conservan aunque el cliente no las mande: el editor
 * de Puck reenvía la página con lo que tiene en pantalla, y si la marca viviera
 * solo en el cliente el primer guardado la borraría.
 *
 * Un documento anterior ilegible no marca nada: mejor sin marca que una falsa.
 */
export function markOwnerEdits(previous: unknown, next: SiteDocument): SiteDocument {
  const prev = asDocument(previous);
  // Si el documento que llega tampoco se puede recorrer, se devuelve intacto: la
  // marca es una mejora del guardado, nunca una razón para que falle.
  if (!prev || !asDocument(next)) return next;
  // El contacto confirmado por el dueño sobrevive al rediseño: el agente lo
  // regenera desde el brief y, sin esta fusión, un número que él corrigió en el
  // panel volvía al propuesto en la siguiente pasada.
  return {
    ...next,
    pages: next.pages.map((nextPage) => {
      const prevPage = findPage(prev.pages, nextPage);
      if (!prevPage) {
        // Página nueva: la escribió el dueño entera.
        return { ...nextPage, sections: nextPage.sections.map((s) => withMarks(s, Object.keys(s.props))) };
      }
      return {
        ...nextPage,
        sections: nextPage.sections.map((nextSection) => {
          const prevSection = prevPage.sections.find((s) => s.id === nextSection.id);
          if (!prevSection) return withMarks(nextSection, Object.keys(nextSection.props));
          const marks = new Set(prevSection.ownerEdited ?? []);
          for (const [key, value] of Object.entries(nextSection.props)) {
            if (!same(value, prevSection.props[key])) marks.add(key);
          }
          return withMarks(nextSection, [...marks]);
        }),
      };
    }),
  };
}

/**
 * Fusión del bloque de contacto: el dueño manda sobre el generador.
 *
 * POR QUÉ NO SE COPIA EL ANTERIOR ENTERO: el documento nuevo puede traer el
 * teléfono que el dueño acaba de dar en el brief, y ese también es suyo. Lo que
 * no se acepta es que un PROPUESTO pise un valor que él ya confirmó: por eso la
 * decisión va campo a campo, mirando la lista `propuestos` de cada documento.
 *
 * `undefined` cuando ninguno de los dos documentos declara contacto: no se
 * escribe un bloque vacío.
 */
function contactoFusionado(
  prev: SiteDocument["contacto"],
  next: SiteDocument["contacto"],
): SiteDocument["contacto"] {
  if (prev === undefined) return next;
  if (next === undefined) return prev;
  const propuestoEn = (doc: SiteDocument["contacto"], campo: "phone" | "whatsapp") =>
    doc?.propuestos?.includes(campo) === true;
  const elegido: { phone?: string; whatsapp?: string } = {};
  // El valor del dueño gana; si ninguno de los dos lo tiene, se queda el nuevo.
  const campo = (nombre: "phone" | "whatsapp") => {
    const deAntes = prev[nombre];
    if (deAntes !== undefined && deAntes !== "" && !propuestoEn(prev, nombre)) return { valor: deAntes, propuesto: false };
    const deAhora = next[nombre];
    if (deAhora === undefined || deAhora === "") return undefined;
    return { valor: deAhora, propuesto: propuestoEn(next, nombre) };
  };
  const propuestos: string[] = [];
  for (const nombre of ["phone", "whatsapp"] as const) {
    const r = campo(nombre);
    if (r === undefined) continue;
    elegido[nombre] = r.valor;
    if (r.propuesto) propuestos.push(nombre);
  }
  if (elegido.phone === undefined && elegido.whatsapp === undefined) return undefined;
  return propuestos.length === 0 ? elegido : { ...elegido, propuestos };
}

export interface MergeOwnerOptions {
  /**
   * El dueño pidió un cambio explícito en esta ejecución (escribió en el
   * compositor del constructor). Entonces sus textos viejos no se conservan: si
   * se conservaran, "cambia el titular a X" no se aplicaría nunca. Sus datos
   * (testimonios, precios, cifras, contacto) sí: eso no se reescribe por chat.
   */
  changeRequest?: boolean;
}

/**
 * Funde un rediseño del agente con lo que el dueño ya había escrito.
 *
 * Devuelve un documento nuevo: no muta ninguno de los dos. Si no hay anterior
 * legible, devuelve el del agente tal cual (el primer diseño no tiene nada que
 * conservar y se comporta exactamente como antes de T-027).
 */
export function mergeOwnerContent(previous: unknown, next: SiteDocument, opts: MergeOwnerOptions = {}): SiteDocument {
  const prev = asDocument(previous);
  if (!prev) return next;
  const changeRequest = opts.changeRequest === true;
  /**
   * ¿El documento anterior es de ANTES del plan nuevo? (T-035, 2.ª vuelta.)
   *
   * Sin marca `planVersion` (o con 1), el diseño que el dueño aprobó se compuso
   * con las reglas viejas: sus variantes son el diseño, no un ajuste. El
   * planificador nuevo rompe rachas de variantes y eso, aplicado a un documento
   * ya publicado, movería la página de un sitio que está en la calle
   * (`features--steps` → `features--cards`, `contact--split` → `contact`). Por
   * eso, al fusionar, el documento viejo manda en `variant` e `id` de cada
   * sección que exista en los dos.
   *
   * Un cambio PEDIDO en el chat (`changeRequest`) es la excepción y ya está
   * escrita más abajo: ahí el dueño está pidiendo justamente que el rediseño
   * mande. Se sigue respetando: quien pide cambiar acepta que cambie.
   */
  const previoSinPlanNuevo = (prev.design.planVersion ?? 1) < 2;

  // Bloques del dueño que viven en páginas que el rediseño ya no tiene (sitio de
  // cuatro páginas que pasa a landing, por ejemplo). Sin esto, cambiar de forma
  // se lleva por delante el contacto con precios de /contacto.
  const orphans = prev.pages
    .filter((p) => !next.pages.some((n) => n.id === p.id || n.slug === p.slug))
    .flatMap((p) => p.sections.filter((s) => RESTORE_TYPES.has(s.type)));
  const home = next.pages[0];

  // El contacto confirmado por el dueño sobrevive al rediseño: el agente lo
  // regenera desde el brief y, sin esta fusión, un número que él corrigió en el
  // panel volvía al propuesto en la siguiente pasada.
  const contacto = contactoFusionado(prev.contacto, next.contacto);
  return {
    ...next,
    ...(contacto === undefined ? {} : { contacto }),
    pages: next.pages.map((nextPage) => {
      const prevPage = findPage(prev.pages, nextPage);
      let sections = prevPage
        ? mergePage(prevPage.sections, nextPage.sections, changeRequest, previoSinPlanNuevo && !changeRequest)
        : nextPage.sections;
      if (nextPage.id === home?.id) {
        const extra = orphans.filter((s) => !sections.some((own) => own.type === s.type));
        if (extra.length > 0) sections = insertBeforeTail(sections, extra);
      }
      // `sections` es siempre otra lista cuando hay algo que fusionar: la del
      // rediseño se devuelve intacta si no.
      return sections === nextPage.sections ? nextPage : { ...nextPage, sections };
    }),
  };
}

/**
 * Fusión de una página: prop a prop en las secciones que existen en las dos, y
 * recuperación de los bloques de datos del dueño que el patrón nuevo no escribe.
 */
function mergePage(
  prevSections: readonly Section[],
  nextSections: readonly Section[],
  changeRequest: boolean,
  conservarVariantes: boolean,
): Section[] {
  const used = new Set<number>();
  const merged = nextSections.map((nextSection) => {
    const prevSection = takePrevious(prevSections, used, nextSection);
    return prevSection ? mergeSection(prevSection, nextSection, changeRequest, conservarVariantes) : nextSection;
  });
  const present = new Set(merged.map((s) => s.type));
  const restore = prevSections.filter((s) => RESTORE_TYPES.has(s.type) && !present.has(s.type));
  return restore.length === 0 ? merged : insertBeforeTail(merged, restore);
}

/** Una sección: los datos y los textos del dueño mandan sobre lo regenerado. */
function mergeSection(prev: Section, next: Section, changeRequest: boolean, conservarVariantes: boolean): Section {
  // Un documento anterior al plan nuevo conserva su DIBUJO: la variante y el id
  // de la sección que ya existe no se tocan, porque son las clases que el dueño
  // aprobó y que pueden estar publicadas. `variant` se pone o se OMITE según el
  // anterior: si el anterior no tenía (el proceso hereda `steps` de su id),
  // darle la variante nueva cambiaría su clase igual que cambiarla.
  const next2 = conservarVariantes ? conVarianteDe(prev, next) : next;
  // Los bloques que solo existen con sus datos se conservan enteros: el agente
  // no puede escribirlos sin inventar, así que lo que hay es mejor que lo que
  // saldría de un brief vacío.
  if (OWNER_DATA_TYPES.has(next2.type)) return withMarks({ ...next2, props: { ...prev.props } }, prev.ownerEdited);

  const props: Record<string, unknown> = { ...next2.props };
  if (next2.type === "contact") {
    for (const key of CONTACT_KEYS) {
      if (prev.props[key] !== undefined) props[key] = prev.props[key];
    }
  }
  // Un cambio pedido en el chat caduca las marcas de texto: el valor nuevo es
  // del rediseño, y dejarlo marcado congelaría el titular para siempre.
  const marks = changeRequest ? [] : (prev.ownerEdited ?? []);
  for (const key of marks) if (key in prev.props) props[key] = prev.props[key];
  return withMarks({ ...next2, props }, marks.filter((key) => key in prev.props));
}

/**
 * La sección del rediseño con la VARIANTE y el ID del documento anterior.
 *
 * `claseDeSeccion` decide con `type` + `variant` + `id`: el proceso saca
 * `features--steps` de su id, no de su variante. Por eso se conservan las dos
 * claves, y por eso `variant` se borra cuando el anterior no la tenía en vez de
 * ponerse a `undefined`: una clave con `undefined` viaja al JSON y una clave
 * ausente no.
 */
function conVarianteDe(prev: Section, next: Section): Section {
  const out: Section = { ...next, id: prev.id };
  if (prev.variant === undefined) delete out.variant;
  else out.variant = prev.variant;
  return out;
}

/** Coloca los bloques recuperados justo antes del contacto y del cierre. */
function insertBeforeTail(sections: readonly Section[], extra: readonly Section[]): Section[] {
  const at = sections.findIndex((s) => TAIL_TYPES.has(s.type));
  const index = at === -1 ? sections.length : at;
  return [...sections.slice(0, index), ...extra, ...sections.slice(index)];
}

/**
 * El documento anterior, si sirve.
 *
 * Solo se comprueban páginas y secciones: la fusión no necesita validar el
 * entero (se lo va a validar `saveDraft`), pero sí saber que puede recorrerlo sin
 * romperse con un JSON viejo, un `{}` de las pruebas o basura de la base.
 */
function asDocument(value: unknown): SiteDocument | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const doc = value as SiteDocument;
  if (!Array.isArray(doc.pages) || doc.pages.length === 0) return undefined;
  for (const page of doc.pages) {
    if (!page || !Array.isArray(page.sections)) return undefined;
    for (const section of page.sections) {
      if (!section || typeof section.type !== "string" || typeof section.props !== "object" || section.props === null) return undefined;
    }
  }
  return typeof doc.schemaVersion === "number" ? doc : undefined;
}

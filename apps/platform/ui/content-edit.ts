// Logica pura de la pestaña «Contenido» del panel (T-026 y el cierre del 28-nov).
//
// Vive fuera de `panel.tsx` para poder probarla sin navegador: el panel pinta
// formularios y esta parte decide QUE se guarda en el documento y cuando una
// seccion deja de ser de ejemplo. El camino sigue siendo el de siempre (`PUT
// /draft` con `expectedRev`), sin endpoint nuevo.

/** Una cifra: valor grande y su etiqueta. */
export interface Metric { value: string; label: string }
/** Un testimonio del dueño. */
export interface Testimonial { quote: string; name: string; role?: string }
/** Una tarjeta de precios (suscripcion), la forma antigua de `pricing`. */
export interface Plan { name: string; price: string; features: string[]; highlighted?: boolean }
/** Una fila de la carta de servicios: lo que el dueño cobra por cada servicio. */
export interface PricingItem { name: string; price: string; duration?: string; description?: string; highlighted?: boolean }
/** Una ficha del equipo. */
export interface TeamPerson { name: string; role: string; bio?: string; photo?: string }
/** Una fila de horario e informacion practica. */
export interface HoursRow { label: string; value: string }

/**
 * Contacto del negocio (fase de datos propuestos).
 *
 * `propuestos` son los nombres de los campos que rellenó el sistema porque el
 * dueño no los dio. El panel los pinta con la marca y los deja corregir; lo que
 * él cambia deja de estar en la lista, porque entonces el dato es suyo.
 */
export interface Contacto {
  phone: string;
  whatsapp: string;
  propuestos: string[];
}

/** Los dos campos que el sistema puede haber rellenado en el contacto. */
export const CAMPOS_PROPIABLES = ["phone", "whatsapp"] as const;

/** Todo lo que el dueno puede editar en la pestaña, ya en el estado del panel. */
export interface ContentEdits {
  metrics: Metric[];
  testimonials: Testimonial[];
  plans: Plan[];
  items: PricingItem[];
  people: TeamPerson[];
  hours: HoursRow[];
}

export function findSection(doc: any, pageId: string, type: string): any {
  const page = doc?.pages?.find((p: any) => p.id === pageId);
  return page?.sections?.find((s: any) => s.type === type);
}

function nextSectionId(doc: any, pageId: string, type: string): string {
  const existing = findSection(doc, pageId, type);
  if (existing) return existing.id;
  const page = doc?.pages?.find((p: any) => p.id === pageId);
  const used = new Set((page?.sections ?? []).map((s: any) => s.id));
  let n = 1;
  while (used.has(`${type}-${n}`)) n++;
  return `${type}-${n}`;
}

/**
 * Reemplaza (o quita) una seccion de un tipo dado en la pagina, sin tocar las
 * demas. Lo que se guarda desde aqui lo escribio el dueno: la seccion deja de
 * ser de ejemplo y se marca `sample: false` (criterio del 28-nov).
 */
export function withSection(doc: any, pageId: string, type: string, props: Record<string, unknown> | null, extraProps?: Record<string, unknown>): any {
  const pages = (doc.pages ?? []).map((p: any) => {
    if (p.id !== pageId) return p;
    const hadIndex = p.sections.findIndex((s: any) => s.type === type);
    if (props === null) {
      // Sin datos suficientes: la seccion no se publica, se quita si existia.
      if (hadIndex === -1) return p;
      return { ...p, sections: p.sections.filter((_: any, i: number) => i !== hadIndex) };
    }
    const id = nextSectionId(doc, pageId, type);
    const section = { id, type, props: { ...extraProps, ...props }, sample: false };
    const sections = hadIndex === -1 ? [...p.sections, section] : p.sections.map((s: any, i: number) => (i === hadIndex ? section : s));
    return { ...p, sections };
  });
  return { ...doc, pages };
}

/** Nombre de cada seccion de negocio que puede venir rellena de ejemplo. */
export const ETIQUETA_EJEMPLO: Record<string, string> = {
  pricing: "los precios",
  team: "el equipo",
  hours: "el horario",
};

/** Secciones que hoy se publican con filas de ejemplo (`sample: true`). */
export function sampleLabels(doc: any, pageId: string): string[] {
  return (doc?.pages?.find((p: any) => p.id === pageId)?.sections ?? [])
    .filter((s: any) => s.sample === true)
    .map((s: any) => ETIQUETA_EJEMPLO[s.type])
    .filter((v: string | undefined): v is string => typeof v === "string" && v !== "");
}

/**
 * El aviso que ve el dueno mientras queden secciones de ejemplo, o `null` en
 * cuanto no queda ninguna. En cuanto guarda sus datos esa seccion pasa a
 * `sample: false` y el aviso desaparece solo.
 */
export function sampleNotice(labels: string[]): string | null {
  if (labels.length === 0) return null;
  const uno = labels.length === 1;
  return `Ejemplo, revísalo: ${labels.join(", ")}. ${uno ? "Está" : "Están"} rellen${uno ? "o" : "os"} con datos de ejemplo, no con los tuyos. Cámbialos antes de publicar.`;
}

// --- Limpieza de cada lista: se guarda lo que tiene algo, no filas vacias. ---

const conTexto = (...vals: (string | undefined)[]): boolean => vals.some((v) => (v ?? "").trim() !== "");

export function cleanMetrics(metrics: Metric[]): Metric[] {
  return metrics.filter((m) => conTexto(m.value, m.label)).slice(0, 6);
}

export function cleanTestimonials(items: Testimonial[]): Testimonial[] {
  return items.filter((t) => conTexto(t.quote, t.name)).slice(0, 6);
}

/** Las tarjetas se validan como siempre: sin lineas vacias dentro de cada plan. */
export function cleanPlans(plans: Plan[]): Plan[] {
  return plans
    .map((p) => ({ ...p, features: p.features.filter((f) => f.trim() !== "") }))
    .filter((p) => conTexto(p.name, p.price) || p.features.length > 0)
    .slice(0, 6);
}

/**
 * La carta se valida por fila: nombre o precio. `description` y `highlighted`
 * llegan del documento (los escribio el agente) y se conservan aunque el panel
 * no los edite: cambiar el precio no debe borrar la descripcion.
 */
export function cleanPricingItems(items: PricingItem[]): PricingItem[] {
  return items.filter((i) => conTexto(i.name, i.price, i.duration)).slice(0, 12);
}

export function cleanTeam(people: TeamPerson[]): TeamPerson[] {
  return people.filter((p) => conTexto(p.name, p.role, p.bio)).slice(0, 8);
}

export function cleanHours(rows: HoursRow[]): HoursRow[] {
  return rows.filter((r) => conTexto(r.label, r.value)).slice(0, 8);
}

/** Compara props sin importar el orden de las claves: solo si cambio de verdad. */
function mismo(a: unknown, b: unknown): boolean {
  return JSON.stringify(ordenado(a)) === JSON.stringify(ordenado(b));
}

function ordenado(value: any): any {
  if (Array.isArray(value)) return value.map(ordenado);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, ordenado(value[k])]));
  }
  return value;
}

/**
 * Guarda lo editado en el documento de la pagina.
 *
 * Cada seccion se compara con la que ya habia: si el dueno no la toco se deja
 * intacta, con su `sample` como estaba. Asi guardar la carta no apaga el aviso
 * del equipo, y abrir la pestaña y pulsar Guardar no falsea la autoria.
 */
export function buildContentDoc(doc: any, pageId: string, edits: ContentEdits): any {
  const metrics = cleanMetrics(edits.metrics);
  const testimonials = cleanTestimonials(edits.testimonials);
  const plans = cleanPlans(edits.plans);
  const items = cleanPricingItems(edits.items);
  const people = cleanTeam(edits.people);
  const hours = cleanHours(edits.hours);

  const prev = (type: string) => findSection(doc, pageId, type)?.props ?? {};

  // Las props que se escriben, con el mismo criterio que ya usaba el panel:
  // conservar el titular que venga del documento.
  const propsPricing = {
    ...(plans.length >= 1 ? { plans } : {}),
    ...(items.length >= 1 ? { items } : {}),
    heading: prev("pricing").heading ?? "Precios",
  };
  const propsMetrics = { heading: prev("metrics").heading ?? "En cifras", items: metrics };
  const propsTestimonials = { heading: prev("testimonials").heading ?? "Opiniones", items: testimonials, ownerProvided: true };
  const propsTeam = { heading: prev("team").heading ?? "Quién te atiende", people };
  const propsHours = { heading: prev("hours").heading ?? "Horario y citas", items: hours };

  // Sin filas suficientes la seccion no se publica. Los minimos son los de
  // siempre: 3 cifras, 1 testimonio y 1 fila de carta, equipo u horario.
  const paso: [string, Record<string, unknown> | null][] = [
    ["metrics", metrics.length >= 3 ? propsMetrics : null],
    ["testimonials", testimonials.length >= 1 ? propsTestimonials : null],
    ["pricing", items.length >= 1 || plans.length >= 1 ? propsPricing : null],
    ["team", people.length >= 1 ? propsTeam : null],
    ["hours", hours.length >= 1 ? propsHours : null],
  ];

  let next = doc;
  for (const [type, props] of paso) {
    const original = findSection(next, pageId, type);
    if (props === null) {
      // Nada que guardar: solo se quita si habia algo que el dueno vacio.
      if (original) next = withSection(next, pageId, type, null);
      continue;
    }
    // Sin cambios no se reescribe: una seccion de ejemplo que se guarda tal
    // cual sigue avisando de que es de ejemplo.
    if (original && !cambio(original.props, props)) continue;
    next = withSection(next, pageId, type, props);
  }
  return next;
}

/**
 * ¿Cambio algo respecto a lo guardado? Se comparan las props que el panel
 * escribe; una seccion de ejemplo que se guarda sin tocar sigue siendo ejemplo.
 */
function cambio(original: any, props: Record<string, unknown>): boolean {
  const claves = Object.keys(props);
  const a = Object.fromEntries(claves.map((k) => [k, original?.[k]]));
  return !mismo(a, props);
}

// --- Contacto y datos propuestos (fase 1) -----------------------------------

/**
 * El contacto que hay en el documento, ya en la forma que pinta el panel.
 *
 * Un documento guardado antes de esta ronda no lleva el bloque: se lee como dos
 * campos vacíos y ninguna marca, sin romper nada.
 */
export function contactoActual(doc: any): Contacto {
  const c = doc?.contacto ?? {};
  return {
    phone: typeof c.phone === "string" ? c.phone : "",
    whatsapp: typeof c.whatsapp === "string" ? c.whatsapp : "",
    propuestos: Array.isArray(c.propuestos) ? c.propuestos.filter((n: unknown): n is string => typeof n === "string") : [],
  };
}

/** ¿Este campo lo rellenó el sistema? Es lo que enciende la marca del panel. */
export function esPropuesto(doc: any, campo: (typeof CAMPOS_PROPIABLES)[number]): boolean {
  return contactoActual(doc).propuestos.includes(campo);
}

/**
 * Guarda el contacto editado en el documento.
 *
 * Dos reglas, y las dos son sobre autoría:
 *  - un campo que el dueño CAMBIA deja de estar en `propuestos`: el valor es suyo
 *    y desde ese momento la web lo publica como su teléfono;
 *  - un campo propuesto que se guarda TAL CUAL sigue marcado. Pulsar «Guardar»
 *    no es confirmar un número: si lo fuera, la marca desaparecería sin que él
 *    hubiera mirado el teléfono, que es justo lo que la marca evita.
 *
 * El teléfono confirmado se copia además a la sección de contacto, que es lo que
 * el visitante lee. Un teléfono PROPUESTO no se copia: no se publica como del
 * dueño lo que no ha dicho.
 */
export function buildContactoDoc(doc: any, pageId: string, contacto: { phone: string; whatsapp: string }): any {
  const previo = contactoActual(doc);
  const phone = contacto.phone.trim().slice(0, 30);
  const whatsapp = contacto.whatsapp.trim().slice(0, 30);
  const propuestos = previo.propuestos.filter((nombre: string) => {
    if (nombre === "phone") return previo.phone !== "" && phone === previo.phone;
    if (nombre === "whatsapp") return previo.whatsapp !== "" && whatsapp === previo.whatsapp;
    // Un nombre que no es de estos dos se queda como estaba: no lo pone el panel.
    return true;
  });

  const bloque: Record<string, unknown> = {};
  if (phone !== "") bloque.phone = phone;
  if (whatsapp !== "") bloque.whatsapp = whatsapp;
  if (propuestos.length > 0) bloque.propuestos = propuestos;

  const next: any = { ...doc };
  if (Object.keys(bloque).length === 0) delete next.contacto;
  else next.contacto = bloque;

  // El teléfono del dueño (no propuesto) es el que se publica en la sección.
  if (phone === "" || propuestos.includes("phone")) return next;
  const original = findSection(next, pageId, "contact");
  const props = { ...(original?.props ?? {}), phone };
  return withSection(next, pageId, "contact", props);
}

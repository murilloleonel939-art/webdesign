import { validateSiteDocument, type Section, type SiteDocument } from "@webdesign/site-schema";
import { PENDING_MARKER, containsMarker, isPhoneLike, isPlaceholderName, siteName, telefonoInternacional, type QuickBrief } from "./brief.js";
import type { SiteCopy } from "./copy.js";
import { briefValueOk } from "./copy.js";
import { genericCopy, sentenceCase } from "./generic-copy.js";
import { PLAN_VERSION } from "@webdesign/site-schema";
import { GALLERY_MIN, MIN_HOURS, MIN_METRICS, MIN_PLANS, MIN_TEAM, MIN_TESTIMONIALS, completeCopy, ownerContact, plannedSections, plannedTypes, planSections } from "./plan.js";
import { sampleSectionsFor } from "./sample-sections.js";
import { classifyShape } from "./classify.js";
import { productForBrief } from "./product.js";
import { sectorForBrief } from "./sector.js";
import { themeTrace, themeSummary, allStyles } from "./theme.js";
import { elegirDireccion } from "./arte-del-sitio.js";

/**
 * Las cinco direcciones tipográficas con fuente alojada en `packages/renderer/fonts`.
 *
 * Se repiten aquí como conjunto cerrado a propósito: si el preset declara una
 * familia que no está en esta lista, el manifiesto no la sirve y el navegador
 * caería a la pila del sistema (otra vez la misma letra en todos los sitios).
 */
const DIRECCIONES_ALOJADAS = new Set(["editorial", "clasica", "calida", "moderna", "rotunda"]);

// Borrador del modo rápido (spec 9.1, paso 6).
//
// El preset llega como DATO: no se consulta el catálogo ni se importa `platform`.
// El contenido sale SIEMPRE de un copy: el del modelo (ya pasado por la guardia)
// o, si no lo hay, `genericCopy(brief)`, que solo dice lo que el brief sabe y
// rellena el resto con frases que no afirman ningún hecho del negocio (T-002.3).
// Ningún camino escribe el marcador `pendiente de confirmar` en el documento:
// lo que falta lo pide el panel a partir de `pending`, no la página publicada.
// Testimonio y precio se siguen omitiendo: no hay forma de escribirlos sin
// inventar, y un precio inventado es peor que no tener sección.

/** Preset del catálogo tal como lo entrega el llamador. */
export const PRESET_SHAPE = "id,name,summary,keywords?,colors,typography,spacing,radius,sections";

export interface Preset {
  id: string;
  name: string;
  summary: string;
  keywords?: string[];
  colors: { ground: string; ink: string; accent: string };
  typography: { family: string; scale: string };
  spacing: { margin: number; sectionGap: number };
  radius: "square" | "rounded" | "pill";
  /** Tipos de sección del preset, en su orden. */
  sections: Array<{ type: string; variant?: string }>;
  dials?: { variance: number; motion: number; density: number };
  /**
   * Las secciones de este preset son la composición CERRADA (plantillas).
   *
   * Con `true`, `planSections` no completa la página con las secciones
   * canónicas ni fuerza precios/equipo/horario: entra exactamente lo que la
   * base declara, ya adaptado por `adaptarPlantilla`. Ausente o `false` es el
   * camino de siempre (los presets del catálogo, que solo describen estilo).
   */
  final?: boolean;
  /** De qué base y qué tono salió, si es una plantilla. Trazabilidad. */
  plantilla?: { baseId: string; tonoId: string };
}

/** Una foto ya registrada en la biblioteca del sitio (`assetId` de la API). */
export interface PhotoRef {
  assetId: string;
  alt: string;
}

/** Fotos del borrador: hero opcional y galería de 3 a 4 (si no, no hay galería). */
export interface SitePhotos {
  hero?: PhotoRef;
  gallery: PhotoRef[];
}

const clamp = (n: unknown, min: number, max: number, fallback: number): number => {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : fallback;
  return Math.min(max, Math.max(min, v));
};

const cut = (s: string, max: number): string => (s.length <= max ? s : s.slice(0, max).trimEnd());

/** ¿El dueño dio este dato, o el brief lo dejo con el marcador? */
const known = (value: string): boolean => value !== PENDING_MARKER && value.trim() !== "";

// El ancla de la sección de contacto. Desde la fase 2a NO es la acción
// principal: es el RESPALDO de un brief sin ningún teléfono. Ver
// `canalesDeContacto`.
const CONTACT_HREF = "#contacto";

/**
 * ETIQUETA DEL SEGUNDO BOTÓN. Dice el CANAL, no una promesa: el número puede
 * venir de un dato PROPUESTO (fase 1), así que el texto no puede dar a entender
 * que el dueño lo confirmó. «WhatsApp» es el canal; «Escríbenos por WhatsApp al
 * número del dueño» sería afirmar algo que el borrador no sabe.
 */
const WHATSAPP_LABEL = "WhatsApp";

/**
 * LOS DOS CANALES DEL BORRADOR: la llamada y el WhatsApp (fase 2a).
 *
 * DE DÓNDE SALE EL NÚMERO, por orden: el que dio el dueño (`ownerContact`, que
 * ya distingue teléfono de correo y no publica un propuesto como suyo), y si no
 * lo hay, el que el brief trae en `phone`/`whatsapp`. Un PROPUESTO vale aquí: el
 * borrador se enseña con una vía de contacto y el dueño la corrige en el panel
 * —para eso está la marca `contacto.propuestos`—, pero el texto del botón no
 * afirma nada sobre su procedencia (ver `WHATSAPP_LABEL`).
 *
 * `tel:` se compone con los dígitos que el número ya tiene, `+` incluido: es lo
 * que marca el móvil, y un teléfono nacional («600 000 000») se marca sin que
 * haga falta adivinar el país. Para `wa.me` sí hace falta, y ahí manda
 * `telefonoInternacional`.
 *
 * EL WHATSAPP ES SU PROPIO CAMPO: si el dueño dio un número para WhatsApp
 * distinto del teléfono, el botón lleva ESE. Usar el del teléfono cuando el
 * documento declara otro sería mandar al visitante a un número que no es.
 *
 * SIN NÚMERO no se inventa una llamada: el CTA se queda en el ancla de siempre
 * (`CONTACT_HREF`) y no hay segundo botón.
 */
function canalesDeContacto(brief: QuickBrief): { tel?: string; whatsapp?: { digitos: string; href: string } } {
  const propio = ownerContact(brief);
  const telefono =
    propio !== undefined && "phone" in propio
      ? propio.phone
      : typeof brief.phone === "string" && isPhoneLike(brief.phone)
        ? brief.phone
        : typeof brief.whatsapp === "string" && isPhoneLike(brief.whatsapp)
          ? brief.whatsapp
          : undefined;
  const whatsapp =
    typeof brief.whatsapp === "string" && isPhoneLike(brief.whatsapp) ? brief.whatsapp : telefono;
  if (whatsapp === undefined && telefono === undefined) return {};
  const digitos = whatsapp === undefined ? undefined : telefonoInternacional(whatsapp, brief.city);
  return {
    ...(telefono === undefined ? {} : { tel: `tel:${telefono.replace(/[^\d+]/g, "")}` }),
    ...(digitos === undefined ? {} : { whatsapp: { digitos, href: `https://wa.me/${digitos}` } }),
  };
}
// El plan pide el proceso como bloque `features` aparte, detras de las ventajas:
// en 6.1 no existe un tipo `process`, y ambas listas tienen la misma forma.
const PROCESS_ID = "s_process";

/**
 * Titular del hero: solo hechos del brief, nunca una promesa inventada.
 *
 * El nombre del dueño manda tal cual, aunque sea corto. Si no lo hay, el tipo
 * con la ciudad. Si tampoco, el titular de `genericCopy`, que baja por los
 * textos fijados en el contrato de T-002.2 y nunca devuelve el marcador.
 */
export function heroHeadline(brief: QuickBrief): string {
  // El predicado de la guardia se aplica ANTES de interpolar (T-002.4, Fix D):
  // esta función es el respaldo del titular en `guardCopy`, y sin el filtro
  // restauraba el reclamo que la guardia acababa de podar ("taller certificado
  // en Bilbao" volvía al hero por esta vía).
  // Un nombre de relleno no es un nombre: «Mi sitio» es el hueco de la
  // plataforma y no puede acabar como titular ni como `seo.title`.
  if (briefValueOk(brief.name, brief) && !isPlaceholderName(brief.name)) return cut(brief.name, 120);
  if (briefValueOk(brief.businessType, brief) && briefValueOk(brief.city, brief)) {
    // Mayúscula inicial: este titular alimenta también `meta.name` y el
    // `seo.title` de la portada, y salían en minúscula («peluquería en Getafe»).
    return cut(sentenceCase(`${brief.businessType} en ${brief.city}`), 120);
  }
  return cut(genericCopy(brief).heroHeadline, 120);
}

/**
 * Sección escrita con el copy del modelo (spec 9.1, `generate_copy`).
 *
 * El copy ya pasó por `guardCopy`, así que aquí no hay cifras ni premios
 * inventados. Testimonio y precio NO se escriben aunque el preset los pida: el
 * modelo no puede inventarlos y un marcador ahí solo ensucia la página.
 */
function buildSection(type: string, id: string, brief: QuickBrief, copy: SiteCopy, photos: SitePhotos): Section | undefined {
  switch (type) {
    case "hero": {
      // Fase 2a: el botón de la portada LLAMA. Con teléfono, `tel:`; sin él, el
      // ancla de siempre. Y, si el número da para WhatsApp, el segundo botón.
      const canales = canalesDeContacto(brief);
      return {
        id,
        type: "hero",
        props: {
          // Recorte al máximo de la sección (T-002.7, Fix E): un titular compuesto
          // por tipo y ciudad largos superaba los 120 del esquema y abortaba la
          // ejecución entera. `cut` no puede bajar del mínimo de 8 del copy.
          headline: cut(copy.heroHeadline, 120),
          ...(copy.heroSubline ? { subline: copy.heroSubline } : {}),
          cta: { label: copy.heroCta, href: canales.tel ?? CONTACT_HREF },
          ...(canales.whatsapp === undefined
            ? {}
            : { whatsapp: { label: WHATSAPP_LABEL, href: canales.whatsapp.href } }),
          ...(photos.hero ? { image: photos.hero.assetId } : {}),
        },
      };
    }
    case "gallery":
      // La galería solo existe con fotos suficientes; si no, se omite entera.
      if (photos.gallery.length < GALLERY_MIN) return undefined;
      return { id, type: "gallery", props: { assetIds: photos.gallery.map((p) => p.assetId) } };
    case "features":
      // `completeCopy` ya garantiza el mínimo; la guarda queda por si alguien
      // llama a `copySection` con un copy sin completar.
      if (copy.services.length === 0) return undefined;
      return { id, type: "features", props: { heading: copy.servicesHeading, items: copy.services } };
    case "process":
      // Misma forma que `features`: en 6.1 no hay tipo propio para el proceso.
      if (copy.process.length === 0) return undefined;
      return { id: PROCESS_ID, type: "features", props: { heading: copy.processHeading, items: copy.process.slice(0, 4) } };
    case "text":
      // `about` sin texto propio: no se publica un parrafo vacio ni el marcador.
      if (copy.aboutBody === "") return undefined;
      return { id, type: "text", props: { heading: copy.aboutHeading, body: copy.aboutBody } };
    case "faq":
      // Menos de dos preguntas no es una sección: se omite entera.
      if (copy.faq.length < 2) return undefined;
      return { id, type: "faq", props: { items: copy.faq } };
    case "cta": {
      // El cierre lleva los MISMOS dos botones que la portada.
      const canales = canalesDeContacto(brief);
      return {
        id,
        type: "cta",
        props: {
          headline: copy.closingHeadline,
          cta: { label: copy.closingCta, href: canales.tel ?? CONTACT_HREF },
          ...(canales.whatsapp === undefined
            ? {}
            : { whatsapp: { label: WHATSAPP_LABEL, href: canales.whatsapp.href } }),
        },
      };
    }
    case "contact":
      return { id, type: "contact", props: contactProps(brief) };
    case "testimonials": {
      // T-025: solo los testimonios que dio el dueño en su brief, tal cual. Sin
      // ellos no hay sección: no existe un testimonio «genérico» honesto.
      // `ownerProvided` es verdad porque el texto lo escribió él, no el modelo.
      const items = brief.proof?.testimonials ?? [];
      if (items.length < MIN_TESTIMONIALS) return undefined;
      return { id, type: "testimonials", props: { heading: "Opiniones", items: items.slice(0, 3), ownerProvided: true } };
    }
    case "pricing": {
      // Carta de precios (criterio del 28-nov). Dos caminos, sin mezcla:
      //   - el dueño dio precios: los suyos, tal cual, y `sample: false`;
      //   - no los dio: la tabla de ejemplo de su sector, marcada `sample: true`
      //     para que el panel avise «ejemplo, revísalo». Nunca filas a medias.
      const plans = brief.proof?.plans ?? [];
      if (plans.length >= MIN_PLANS) {
        const items = plans.slice(0, 8).map((p) => ({
          name: p.name,
          price: p.price,
          ...(p.description !== undefined ? { description: p.description } : {}),
          ...(p.duration !== undefined ? { duration: p.duration } : {}),
          ...(p.highlighted === true ? { highlighted: true } : {}),
        }));
        return { id, type: "pricing", props: { heading: "Precios", items }, sample: false };
      }
      const ejemplo = sampleSectionsFor(sectorForBrief(brief)).pricing;
      return { id, type: "pricing", props: { heading: ejemplo.heading, items: ejemplo.items }, sample: true };
    }
    case "team": {
      // Equipo: nombres y roles del dueño si los escribió; si no, ejemplo del
      // sector. Una ficha de ejemplo NUNCA se mezcla con personas reales.
      const people = brief.proof?.team ?? [];
      if (people.length >= MIN_TEAM) {
        return { id, type: "team", props: { heading: "Quién te atiende", people: people.slice(0, 8) }, sample: false };
      }
      const ejemplo = sampleSectionsFor(sectorForBrief(brief)).team;
      return { id, type: "team", props: { heading: ejemplo.heading, people: ejemplo.people }, sample: true };
    }
    case "hours": {
      // Horario e información práctica: filas del dueño o ejemplo del sector.
      const filas = brief.proof?.hours ?? [];
      if (filas.length >= MIN_HOURS) {
        return { id, type: "hours", props: { heading: "Horario y citas", items: filas.slice(0, 8) }, sample: false };
      }
      const ejemplo = sampleSectionsFor(sectorForBrief(brief)).hours;
      return { id, type: "hours", props: { heading: ejemplo.heading, items: ejemplo.items }, sample: true };
    }
    case "metrics": {
      const items = brief.proof?.metrics ?? [];
      if (items.length < MIN_METRICS) return undefined;
      return { id, type: "metrics", props: { heading: "En cifras", items: items.slice(0, 4) } };
    }
    case "testimonial":
      // Inventar un testimonio es justo lo que 9.1 prohíbe.
      return undefined;
    case "image":
      return undefined;
    default:
      // Cualquier otro tipo se escribe como `text` con el "sobre el negocio";
      // sin aboutBody no hay nada que escribir.
      if (copy.aboutBody === "") return undefined;
      return { id, type: "text", props: { heading: copy.aboutHeading, body: copy.aboutBody } };
  }
}

/**
 * Red final del marcador (T-002.4, Fix A): ningún texto del documento lo lleva.
 *
 * Las capas anteriores ya lo filtran (`normalizeBrief`, `guardCopy`,
 * `briefValueOk`), pero confiar solo en ellas fue justo el fallo: un
 * `aboutBody` con "Horario pendiente de confirmar." atravesaba la guardia porque
 * no era el valor exacto. Aquí, pase lo que pase antes, la sección que lo
 * contuviera se rehace entera con el copy genérico, y si tampoco así queda
 * limpia, se omite. No se publica nunca.
 */
function copySection(type: string, id: string, brief: QuickBrief, copy: SiteCopy, photos: SitePhotos, variant?: string): Section | undefined {
  const direct = buildSection(type, id, brief, copy, photos);
  const section = direct === undefined || !hasMarker(direct)
    ? direct
    : (() => {
        const fallback = buildSection(type, id, brief, genericCopy(brief), photos);
        return fallback === undefined || hasMarker(fallback) ? undefined : fallback;
      })();
  if (section === undefined) return undefined;
  // La variante del preset se cuelga al final, tanto del texto del modelo como
  // del respaldo: la estructura visual no depende de qué copy se haya podido
  // usar. `undefined` deja la sección como estaba (la de por defecto).
  return variant === undefined ? section : { ...section, variant };
}

/** ¿Algún texto de esta sección contiene el marcador? */
function hasMarker(section: Section): boolean {
  return containsMarker(JSON.stringify(section.props));
}

/** Texto publicable: si contiene el marcador, se cae al respaldo neutro. */
function safeText(value: string, fallback: string): string {
  return containsMarker(value) ? fallback : value;
}

/**
 * Contacto: solo se rellena con lo que el dueño escribió, tal cual.
 *
 * La validación vive en `ownerContact` (plan.ts) porque el plan necesita el
 * mismo juicio para decidir el `origin` (T-002.8). Una sola definición: si aquí
 * y allí discreparan, el panel diría «contacto del dueño» sobre una sección que
 * sale sin datos.
 */
function contactProps(brief: QuickBrief): Record<string, unknown> {
  const props: Record<string, unknown> = { cta: { label: "Escribir", href: CONTACT_HREF } };
  const contact = ownerContact(brief);
  if (contact === undefined) return props;
  if ("email" in contact) props["email"] = contact.email;
  else props["phone"] = contact.phone;
  return props;
}

/**
 * Nombre del sitio: el del dueño, el que dedujo el copy o el titular.
 *
 * El orden importa: lo que escribió el dueño manda sobre lo que redactó el
 * modelo, y eso sobre el titular derivado del brief. Nunca al revés. El último
 * escalón ya no es el marcador: `meta.name` es el título de la pestaña y del
 * SEO, y "pendiente de confirmar" ahí es justo lo que T-002 quita.
 */
function docName(brief: QuickBrief, copy: SiteCopy): string {
  // El nombre que escribió el dueño se conserva tal cual, aunque lleve un
  // reclamo: es un dato identificativo, no una afirmación nuestra (decisión del
  // lead en T-002.5, documentada en un ADR).
  // Un nombre de relleno no es un nombre: si el breve llegó sin pasar por
  // `normalizeBrief` (o con «Mi sitio» escrito a mano), el sitio NO se llama así.
  if (known(brief.name) && !isPlaceholderName(brief.name)) return cut(siteName(brief), 80);
  // El nombre que dedujo el modelo pasa por la misma guardia (T-002.7, Fix C):
  // si reclama algo ("Café nº1 de Valencia") no se convierte en el nombre
  // público del sitio. Sin este filtro, el dueño sin nombre veía publicado el
  // reclamo que la guardia acababa de podar del copy.
  const deduced = copy.businessName?.trim();
  if (deduced !== undefined && deduced !== "" && !isPlaceholderName(deduced) && briefValueOk(deduced, brief)) {
    return cut(deduced, 80);
  }
  return cut(heroHeadline(brief), 80);
}

/**
 * Frase del brief que se guarda en `design.brief`: solo lo que el dueño dijo.
 *
 * Sustituye aqui a `briefSentence` (brief.ts), que interpola el marcador en
 * cada hueco ("pendiente de confirmar en pendiente de confirmar"). `design.brief`
 * viaja dentro del documento entregado, asi que tambien cuenta para B1. Si el
 * dueño no dio ningun campo, se guarda su descripcion libre o nada.
 */
function designBrief(brief: QuickBrief): string {
  const parts: string[] = [];
  const place = [brief.businessType, brief.city].filter(known);
  if (place.length > 0) parts.push(place.join(" en "));
  if (known(brief.name)) parts.push(`nombre: ${brief.name}`);
  if (known(brief.service)) parts.push(`servicio: ${brief.service}`);
  if (known(brief.contact)) parts.push(`contacto: ${brief.contact}`);
  if (parts.length === 0 && brief.description !== undefined) parts.push(brief.description);
  return parts.join("; ").slice(0, 500);
}

/**
 * Construye y valida un `SiteDocument` a partir del brief y de un preset.
 *
 * Para `landing`: una sola página (`p_home`, `/`), idéntica al comportamiento
 * anterior. Para `site`: cuatro páginas según el contrato de T-003.3.
 *
 * Se valida antes de devolver: un borrador que no pasa `site-schema` no sale de
 * esta función, así que el agente nunca muta el sitio con algo inválido.
 */
export function draftSite(brief: QuickBrief, preset: Preset, copy?: SiteCopy, photos?: SitePhotos, opciones?: { siteId?: string | undefined }): SiteDocument {
  if (preset.id.trim() === "") throw new Error("draftSite: preset sin id");
  const { copy: text } = completeCopy(copy, brief);
  const shape = classifyShape(brief);
  const neutralName = cut(genericCopy(brief).heroHeadline, 80);
  const name = safeText(docName(brief, text), neutralName);
  const noPhotos: SitePhotos = { gallery: [] };

  const usedPhotos: PhotoRef[] = [];

  // Páginas interiores: hero sin foto (portada gráfica). La foto principal va
  // solo en la portada y la galería en /servicios: ninguna foto se repite.
  const innerPhotos: SitePhotos = { gallery: photos?.gallery ?? [] };

  function buildPage(id: string, slug: string, seoTitle: string, seoDesc: string, types: string[]): { id: string; slug: string; seo: { title: string; description: string; noindex: boolean }; sections: Section[] } {
    const sections: Section[] = [];
    const used = new Set<string>();
    const push = (type: string, variant?: string) => {
      let sid = `s_${type}`;
      let n = 2;
      while (used.has(sid)) sid = `s_${type}_${n++}`;
      const section = copySection(type, sid, brief, text, innerPhotos, variant);
      if (!section) return;
      used.add(sid);
      sections.push(section);
    };
    for (const t of types) push(t);
    return {
      id,
      slug,
      seo: { title: cut(seoTitle, 70), description: cut(seoDesc, 160), noindex: false },
      sections,
    };
  }

  let pages: Array<{ id: string; slug: string; seo: { title: string; description: string; noindex: boolean }; sections: Section[] }>;

  if (shape === "landing") {
    // Landing: exactamente una página, misma lógica que antes.
    const sections: Section[] = [];
    const used = new Set<string>();
    const push = (type: string, variant?: string) => {
      let id = `s_${type}`;
      let n = 2;
      while (used.has(id)) id = `s_${type}_${n++}`;
      const section = copySection(type, id, brief, text, photos ?? noPhotos, variant);
      if (!section) return;
      used.add(id);
      sections.push(section);
    };
    for (const p of plannedSections(planSections(brief, preset, copy, photos))) push(p.type, p.variant);

    if (photos?.hero && sections.some((s) => s.type === "hero")) usedPhotos.push(photos.hero);
    if (sections.some((s) => s.type === "gallery")) usedPhotos.push(...(photos?.gallery ?? []));

    pages = [{
      id: "p_home",
      slug: "/",
      seo: {
        title: cut(name, 70),
        description: cut(safeText(text.seoDescription, genericCopy(brief).seoDescription), 160),
        noindex: false,
      },
      sections,
    }];
  } else {
    // Site: cuatro páginas según T-003.3.
    // El hero de páginas distintas a la portada usa la etiqueta de la página
    // como titular. Si no llega al mínimo del esquema (8), se añade el nombre.
    const pageLabel = (label: string): string => {
      if (label.length >= 8) return label;
      return cut(`${label} · ${name}`, 120);
    };

    // Para cada página subinterna usamos un copy con heroHeadline sustituido
    // por la etiqueta, así `copySection("hero", ...)` escribe el título correcto.
    const textWith = (headline: string): SiteCopy => ({ ...text, heroHeadline: headline });

    const homePlan = plannedSections(planSections(brief, preset, copy, photos));
    const homeSections: Section[] = [];
    const usedH = new Set<string>();
    const pushH = (type: string, variant?: string) => {
      let id = `s_${type}`; let n = 2;
      while (usedH.has(id)) id = `s_${type}_${n++}`;
      const s = copySection(type, id, brief, text, photos ?? noPhotos, variant);
      if (s) { usedH.add(id); homeSections.push(s); }
    };
    for (const p of homePlan) pushH(p.type, p.variant);
    if (photos?.hero && homeSections.some((s) => s.type === "hero")) usedPhotos.push(photos.hero);
    if (homeSections.some((s) => s.type === "gallery")) usedPhotos.push(...(photos?.gallery ?? []));

    const serviciosLabel = pageLabel("Servicios");
    const sobreLabel = pageLabel("Sobre nosotros");
    const contactoLabel = pageLabel("Contacto");

    pages = [
      {
        id: "p_home",
        slug: "/",
        seo: { title: cut(name, 70), description: cut(safeText(text.seoDescription, genericCopy(brief).seoDescription), 160), noindex: false },
        sections: homeSections,
      },
      buildPage("p_servicios", "/servicios", `Servicios — ${name}`, safeText(text.servicesHeading, "Servicios"), ["hero", "features", "pricing", "process", "team", "gallery", "cta"]),
      buildPage("p_sobre", "/sobre-nosotros", `Sobre nosotros — ${name}`, safeText(text.aboutHeading, "Sobre nosotros"), ["hero", "text", "faq"]),
      buildPage("p_contacto", "/contacto", `Contacto — ${name}`, "", ["hero", "hours", "contact"]),
    ];
    if (!homeSections.some((s) => s.type === "gallery") && pages[1]?.sections.some((s) => s.type === "gallery")) {
      usedPhotos.push(...(photos?.gallery ?? []));
    }
    // Sobrescribir el heroHeadline de las páginas subinternas: buildPage usa
    // el texto completo; reemplazamos las secciones hero con la etiqueta.
    for (const [pageIdx, label] of [[1, serviciosLabel], [2, sobreLabel], [3, contactoLabel]] as [number, string][]) {
      const pg = pages[pageIdx];
      if (!pg) continue;
      pg.sections = pg.sections.map((s) =>
        s.type === "hero"
          ? { ...s, props: { ...s.props as Record<string, unknown>, headline: cut(label, 120) } }
          : s,
      );
    }
  }

  // T-029: el tema sale del producto del catálogo (paleta + estilo + pareja
  // tipográfica), no del preset fijo. Sin producto, respaldo por sector. El
  // `presetId` se sigue guardando para trazabilidad (y el preset sigue mandando
  // en la landing de una página: orden de secciones y dials).
  const product = productForBrief(brief);
  const sector = sectorForBrief(brief);
  const traced = themeTrace(product, sector);
  // LA FUENTE DEL PRESET MANDA CUANDO ES UNA DIRECCIÓN ALOJADA (T-031).
  //
  // POR QUÉ: el tema sale del producto del catálogo, así que la tipografía la
  // decidía el producto y el preset no la tocaba. Con Inter repartida por casi
  // todo, ocho presets «distintos» se veían igual: es el tic número uno de las
  // webs hechas por IA. El preset puede declarar una de las cinco direcciones
  // con fuente propia; si declara cualquier otra cosa (o nada), se queda la del
  // tema, para no romper los presets antiguos ni prometer fuentes no servidas.
  const theme = { ...traced.theme };
  const presetFamily = preset.typography?.family;
  if (typeof presetFamily === "string" && DIRECCIONES_ALOJADAS.has(presetFamily)) {
    theme.typography = { ...theme.typography, family: presetFamily };
  }

  // PLANTILLA (base x tono): el TONO manda en el tema, entero.
  //
  // POR QUÉ ESTO VA POR ENCIMA DE T-029: el tema por producto del catálogo
  // (`themeForProduct`) está pensado para presets, que solo describen estilo. Una
  // plantilla promete algo más fuerte —«Carta · Cálido» es esa paleta y esa
  // letra— y la política de adaptación prohíbe expresamente cambiar paleta ni
  // tipografía. Si el tema se siguiera sacando del producto, el tono elegido se
  // perdería al llegar al documento y dos tonos distintos de la misma base se
  // pintarían igual.
  //
  // Los presets antiguos (`preset.plantilla === undefined`) no cambian: siguen
  // con el tema del producto, que es lo que ya estaba publicado.
  if (preset.plantilla !== undefined) {
    theme.colors = { ...preset.colors };
    theme.spacing = { ...preset.spacing };
    theme.radius = preset.radius;
    // `scale` del tema es una lista cerrada ("compact" | "normal" | "large"): el
    // tono declara una de las tres, y se comprueba antes de copiarla.
    const escala = preset.typography.scale;
    theme.typography = {
      family: preset.typography.family,
      scale: escala === "compact" || escala === "large" ? escala : "normal",
    };
  }

  // DIRECCIÓN DE ARTE (T-040a). Se deriva del sitio, no del modelo: mismo
  // (sector, tono, paleta, palabras del estilo, siteId) → misma dirección, así
  // que regenerar un sitio publicado no le cambia el aspecto por azar.
  //
  // La tipografía NO la decide: se copia la del tono (`cambiar_tipografia` está
  // en el `noPuede` de la política). Lo que sí decide es su escala, su medida, la
  // rampa de neutros, la densidad del espaciado, la forma, el trato de la
  // etiqueta y cuánto se mueve —siempre por debajo del tono—.
  const estilo = allStyles().find((x) => x.id === traced.trace.styleId);
  // La semilla es OPCIONAL y solo inclina el hue: el acento del tono si hay
  // plantilla, o el del producto si de verdad resolvió. Para un negocio local el
  // producto no resuelve (el catálogo es de SaaS), así que lo normal es que no
  // haya semilla y la dirección construya el color desde las palabras del brief.
  const semilla =
    preset.plantilla !== undefined
      ? { accent: preset.colors.accent }
      : traced.trace.fallback
        ? undefined
        : { accent: traced.theme.colors.accent };
  const direccion = elegirDireccion({
    sector,
    siteId: opciones?.siteId,
    tono: preset.plantilla?.tonoId,
    familia: theme.typography.family,
    estilo: estilo === undefined ? "" : [estilo.label, ...estilo.keywords].join(" "),
    palabrasDelBrief: [brief.businessType, brief.service, brief.description ?? "", name].join(" "),
    semilla,
    espaciadoBase: theme.spacing,
    // El dial que de verdad se va a pintar: el adaptado, que ya no sube del tono.
    movimientoDelTono: clamp(preset.dials?.motion, 0, 10, 4),
  });

  // LOS CANALES, una sola vez para todo el documento: el número que va en
  // `integrations.whatsapp` y el que llevan los botones salen de la misma
  // función, así que no pueden discrepar.
  const canales = canalesDeContacto(brief);

  const doc = {
    schemaVersion: 1 as const,
    meta: { name: safeText(docName(brief, text), neutralName), lang: "es" as const },
    design: {
      brief: safeText(designBrief(brief), ""),
      // `idea` resume el tema que de verdad se pinta (estilo, paleta y pareja
      // del catálogo). Antes era el resumen del preset fijo, que ya no decide
      // el aspecto y habría descrito un tema que la página no tiene.
      idea: preset.plantilla === undefined
        ? safeText(themeSummary(product, sector), safeText(preset.summary, ""))
        : safeText(preset.summary, safeText(preset.name, "")),
      // La frase del dueño va aparte porque los otros dos campos no la guardan:
      // `brief` se compone con los campos e `idea` es el resumen del tema.
      // Sin esto, su burbuja en el chat mostraba "buffet de abogados en
      // barranquilla" en vez de la frase que escribió. `description` es el
      // `prompt` del panel, ya recortado a 500 por el servidor.
      ownerPrompt: safeText(brief.description ?? "", ""),
      presetId: preset.id,
      // LA PLANTILLA DE ORIGEN (enmienda del Arquitecto). `preset.plantilla` solo
      // existe si el preset salió de una plantilla (`adaptarPlantilla` o
      // `presetDePlantilla`), y en ese caso su id ES el de la plantilla
      // (`base × tono`): es lo que `publish` mira para encender las anti-ia.
      // Sin plantilla el campo NO se escribe: ausente significa «preset viejo», y
      // `undefined` explícito rompería el documento en el transporte.
      ...(preset.plantilla === undefined ? {} : { templateId: preset.id }),
      // LA MARCA DEL PLAN (T-035, 2.ª vuelta). Un documento sin ella es de antes
      // del 29-nov: al rediseñarlo se conservan sus variantes para que las clases
      // de una página ya publicada no cambien. Ver `mergeOwnerContent`.
      planVersion: PLAN_VERSION,
      dials: {
        variance: clamp(preset.dials?.variance, 0, 10, 4),
        motion: clamp(preset.dials?.motion, 0, 10, 4),
        density: clamp(preset.dials?.density, 0, 10, 5),
      },
    },
    theme: {
      // EL COLOR LO PONE LA DIRECCIÓN (enmienda del Arquitecto): el catálogo no
      // tiene negocios locales y su paleta dejaba siete colores para todo el
      // mercado. El tono aporta la semilla; el resultado sale de la dirección.
      colors: direccion.color.colores,
      typography: { family: theme.typography.family, scale: theme.typography.scale },
      // El ritmo vertical ya no son dos números sueltos: sale de la escala y la
      // densidad de la dirección, y la hoja lo lee de aquí.
      spacing: {
        margin: clamp(direccion.espaciado.margen, 0, 200, 48),
        sectionGap: clamp(direccion.espaciado.ritmo, 0, 400, 64),
      },
      radius: theme.radius,
      direccion,
    },
    pages,
    assets: usedPhotos.map((p) => (containsMarker(p.alt) ? { id: p.assetId } : { id: p.assetId, alt: p.alt })),
    // CONTACTO Y DATOS PROPUESTOS (fase 1). El documento guarda el teléfono y el
    // WhatsApp del negocio y, aparte, cuáles de los dos puso el sistema: es lo
    // único que permite al panel enseñarlos con la marca «propuesto» en vez de
    // hacerlos pasar por datos del dueño. `propuestos` se omite cuando está
    // vacío, para no escribir una lista vacía en cada documento.
    contacto: {
      phone: brief.phone,
      whatsapp: brief.whatsapp,
      ...(brief.propuestos.length === 0 ? {} : { propuestos: [...brief.propuestos] }),
    },
    // LA INTEGRACIÓN DE WHATSAPP (fase 2a). El número va como lo consume
    // `wa.me`: solo dígitos, con prefijo de país, sin espacios ni signos. Es el
    // mismo que lleva el segundo botón del hero y del cierre.
    //
    // SE OMITE cuando no hay un número internacional: un `phone: null` no aporta
    // nada y el campo es opcional, así que un documento sin teléfono no declara
    // una integración que no existe.
    ...(canales.whatsapp === undefined
      ? {}
      : { integrations: { whatsapp: { phone: canales.whatsapp.digitos, message: "" } } }),
  };

  const check = validateSiteDocument(doc);
  if (!check.ok) throw new Error(`borrador inválido: ${check.errors.join("; ")}`);
  if (containsMarker(JSON.stringify(check.doc))) throw new Error("borrador inválido: contiene el marcador pendiente");
  return check.doc;
}

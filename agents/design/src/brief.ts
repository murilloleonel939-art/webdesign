import { z } from "zod";

import { describeFromText } from "./describe.js";

// Brief del modo rápido (spec 9.1, Fase 4).
//
// El dueño da cinco campos mínimos: tipo de negocio, nombre, ciudad, un servicio
// y un contacto. Todo lo que no llega NO se rellena con una suposición: se deja
// con el marcador literal y se anota en `pending`, para que el panel se lo pida.
// La regla que manda es la de 9.1: el agente no inventa clientes, cifras,
// testimonios, precios, citas ni certificaciones.

/** Marcador visible que el dueño ve en el borrador y en el panel. */
export const PENDING_MARKER = "pendiente de confirmar";

/**
 * ¿El texto contiene el marcador? Por subcadena y sin distinguir mayúsculas.
 *
 * Vive aquí, junto al marcador, porque lo necesitan `brief`, `copy` y `draft`:
 * el marcador no se publica en ninguna capa, aunque venga dentro de una frase
 * más larga.
 */
export function containsMarker(value: string): boolean {
  return value.toLowerCase().includes(PENDING_MARKER.toLowerCase());
}

/**
 * Nombres de relleno: lo que pone el panel cuando el dueño no ha escrito nada.
 *
 * POR QUÉ ES UN DATO Y NO UN DETALLE: «Mi sitio» es el nombre por defecto que
 * crea la plataforma, y acababa publicado como titular del hero y como
 * `seo.title`. No es un nombre: es un hueco. Se compara sin mayúsculas ni
 * espacios de sobra, porque el dueño puede dejarlo tal cual o reescribirlo.
 */
const PLACEHOLDER_NAMES: ReadonlySet<string> = new Set([
  "mi sitio",
  "mi web",
  "mi pagina",
  "mi página",
  "sitio web",
  "sitio",
  "web",
  "mi negocio",
  "nuevo sitio",
]);

/** ¿Es un nombre de relleno y no un nombre de verdad? */
export function isPlaceholderName(value: string): boolean {
  return PLACEHOLDER_NAMES.has(value.trim().toLowerCase().replace(/\s+/g, " "));
}

/**
 * Forma de un teléfono publicable. Una sola definición para el brief y para
 * `ownerContact` (plan.ts): si discreparan, el panel diría «propuesto» sobre un
 * número que la sección de contacto publica como del dueño.
 */
export const PHONE_PATTERN = /^[+\d][\d\s().-]{5,}$/;

/** ¿El texto tiene forma de teléfono (y no de correo, frase o marcador)? */
export function isPhoneLike(value: string): boolean {
  return PHONE_PATTERN.test(value.trim());
}

/**
 * DATOS PROPUESTOS (fase 1): nombres de los campos que rellena el sistema.
 *
 * El dueño del negocio no siempre da su teléfono, y un contacto vacío deja la
 * web sin la única vía por la que le entran clientes. La regla de 9.1 prohíbe
 * INVENTAR datos del dueño, así que aquí se distinguen las dos cosas: el hueco
 * se rellena con un número con la forma del país, se anota en `propuestos` y el
 * panel lo enseña marcado. Nunca se presenta como un dato que dio el dueño.
 */
export const PROPOSED_FIELDS = ["phone", "whatsapp"] as const;
export type ProposedField = (typeof PROPOSED_FIELDS)[number];

/**
 * Números de ejemplo por país: la forma local, con el abonado a ceros.
 *
 * POR QUÉ TODO CEROS: es la forma del país (prefijo y longitud correctos) sin
 * ser el número de nadie. Un número «normal» inventado —600 123 456— puede ser
 * el de una persona real y acabar publicado; uno de ceros no puede.
 */
const TELEFONO_POR_PAIS: Readonly<Record<string, string>> = {
  AR: "+54 11 0000 0000",
  CL: "+56 9 0000 0000",
  CO: "+57 300 000 0000",
  DE: "+49 150 0000000",
  EC: "+593 99 000 0000",
  ES: "+34 600 000 000",
  FR: "+33 6 00 00 00 00",
  GB: "+44 7700 900000",
  IT: "+39 300 000 0000",
  MX: "+52 55 0000 0000",
  PE: "+51 900 000 000",
  PT: "+351 900 000 000",
  US: "+1 555 000 0000",
  VE: "+58 412 000 0000",
};

/**
 * Sin país conocido no hay forma local que imitar: se usa un formato neutro.
 *
 * No es un teléfono: es el hueco, escrito de la única manera que se ve como un
 * teléfono. El prefijo `+00` no existe, así que nadie lo marca por error y el
 * dueño entiende de un vistazo que ese número lo ha puesto el sistema.
 */
const TELEFONO_NEUTRO = "+00 000 000 000";

/**
 * El prefijo del hueco neutro, solo: `00`.
 *
 * FASE 2b: cuando la ciudad no está en la tabla, el enlace de WhatsApp se
 * compone con este prefijo en vez de quedarse sin enlace. No es un país: es el
 * prefijo que ya delata «esto lo ha puesto el sistema», y el número va marcado
 * en `propuestos` para que el dueño lo corrija.
 */
const PREFIJO_NEUTRO = "00";

/** Ciudad (o parte de ella) → país, para dar al teléfono propuesto su forma. */
const PAIS_POR_CIUDAD: Readonly<Record<string, string>> = {
  // Colombia
  armenia: "CO", barranquilla: "CO", bogota: "CO", bucaramanga: "CO", cali: "CO",
  cartagena: "CO", cucuta: "CO", ibague: "CO", manizales: "CO", medellin: "CO",
  monteria: "CO", neiva: "CO", pasto: "CO", pereira: "CO", populayan: "CO",
  sincelejo: "CO", valledupar: "CO", villavicencio: "CO",
  // España
  alicante: "ES", barcelona: "ES", bilbao: "ES", cordoba: "ES", granada: "ES",
  madrid: "ES", malaga: "ES", murcia: "ES", oviedo: "ES", palma: "ES",
  pamplona: "ES", salamanca: "ES", santander: "ES", sevilla: "ES",
  valladolid: "ES", valencia: "ES", zaragoza: "ES",
  // México
  cdmx: "MX", guadalajara: "MX", merida: "MX", monterrey: "MX", puebla: "MX",
  queretaro: "MX", tijuana: "MX",
  // Argentina y Chile
  "buenos aires": "AR", rosario: "AR", santiago: "CL", valparaiso: "CL",
  // Perú, Ecuador, Venezuela, Estados Unidos
  arequipa: "PE", lima: "PE", trujillo: "PE", cuenca: "EC", guayaquil: "EC",
  quito: "EC", caracas: "VE", maracaibo: "VE", miami: "US", "nueva york": "US",
};

/** Minúsculas y sin acentos: «Bogotá» y «bogota» son la misma ciudad. */
function sinAcentos(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * El país que deja ver la ciudad del brief, o `undefined` si no se sabe.
 *
 * Solo se reconoce lo que está en la lista: una ciudad desconocida no se adivina
 * por el idioma ni por la moneda. Adivinar el país es como adivinar el número.
 */
function paisDeCiudad(ciudad: string | undefined): string | undefined {
  if (ciudad === undefined) return undefined;
  const limpia = sinAcentos(ciudad);
  const exacto = PAIS_POR_CIUDAD[limpia];
  if (exacto !== undefined) return exacto;
  for (const palabra of limpia.split(" ")) {
    const pais = PAIS_POR_CIUDAD[palabra];
    if (pais !== undefined) return pais;
  }
  return undefined;
}

/** Teléfono con la forma del país del brief; neutro si el país no se conoce. */
function telefonoPropuesto(ciudad: string | undefined): string {
  const pais = paisDeCiudad(ciudad);
  return (pais === undefined ? undefined : TELEFONO_POR_PAIS[pais]) ?? TELEFONO_NEUTRO;
}

/**
 * ¿El teléfono del brief es el que puso el SISTEMA y no el dueño?
 *
 * Se compara el VALOR con el hueco que rellena `telefonoPropuesto` (la forma del
 * país con el abonado a ceros, o el neutro). No se pregunta por la marca de
 * `propuestos`: desde la fase 2b esa marca también señala un número DEL DUEÑO
 * cuya forma internacional lleva prefijo neutro porque la ciudad no está en la
 * tabla, y ese número sí se puede publicar en la sección de contacto. Sin esta
 * distinción, la marca pensada para avisar del país conjeturado dejaba sin
 * teléfono la sección de contacto de casi cualquier ciudad.
 */
export function telefonoPuestoSistema(brief: QuickBrief): boolean {
  const phone = (brief.phone ?? "").trim();
  if (phone === "") return true;
  return phone === telefonoPropuesto(brief.city);
}

/**
 * EL MISMO NÚMERO, COMO LO PIDE `wa.me`: solo dígitos, con prefijo de país.
 *
 * POR QUÉ HACE FALTA: `https://wa.me/` no acepta espacios, guiones ni `+`. El
 * teléfono del brief se escribe como se marca en el país («+57 300 111 2233» o
 * «300 111 2233»), así que hay que llevarlo a su forma internacional antes de
 * ponerlo en un enlace. Sin prefijo de país el enlace no llega a nadie.
 *
 * DE DÓNDE SALE EL PREFIJO, y por qué no se adivina: si el número ya empieza por
 * `+` o por `00`, ya es internacional y solo se quitan los signos. Si no, el
 * prefijo sale del PAÍS DE LA CIUDAD, con la misma tabla que usa el teléfono
 * propuesto (una sola definición de «de dónde es este negocio»).
 *
 * CIUDAD DESCONOCIDA (fase 2b): NO se omite el botón. Se usa el PREFIJO NEUTRO
 * (`00`), el mismo del hueco de `TELEFONO_NEUTRO`, y el enlace sale con la
 * forma de siempre (`https://wa.me/<dígitos>`). Un país adivinado sería peor
 * que un prefijo neutro declarado: el número queda marcado en `propuestos`
 * (ver `normalizeBrief`), así que el panel lo enseña como «propuesto, revísalo»
 * en vez de hacerlo pasar por un número confirmado.
 *
 * EL HUECO NEUTRO NO ES UN NÚMERO: `+00 000 000 000` son todo ceros detrás del
 * prefijo, así que devuelve `undefined` y no se pinta un botón que no lleva a
 * ninguna parte. Se reconoce por los ceros, no por el `00`, justamente porque
 * un número real con prefijo neutro también empieza por `00`.
 */
export function telefonoInternacional(telefono: string, ciudad: string | undefined): string | undefined {
  const limpio = telefono.trim();
  if (!isPhoneLike(limpio)) return undefined;
  let digitos = limpio.replace(/\D/g, "");
  // El hueco propuesto (todo ceros) no tiene a quién llamar.
  if (/^0+$/.test(digitos)) return undefined;
  const yaInternacional = limpio.startsWith("+") || digitos.startsWith("00");
  if (!yaInternacional) {
    const pais = paisDeCiudad(ciudad);
    // El prefijo se lee del ejemplo del país (`"+57 300 …"` → `57`): una tabla
    // más sería un segundo sitio donde corregir el mismo dato. Sin país, el
    // neutro: el botón de WhatsApp no desaparece por no saber la ciudad.
    const prefijo = pais === undefined ? PREFIJO_NEUTRO : TELEFONO_POR_PAIS[pais]?.split(" ")[0]?.replace("+", "");
    if (prefijo === undefined) return undefined;
    digitos = `${prefijo}${digitos}`;
  }
  // Una cadena sin longitud de número no sirve de enlace.
  if (digitos.length < 8 || digitos.length > 15) return undefined;
  return digitos;
}

const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * Brief tal como puede llegar: todos los campos son opcionales porque el modo
 * rápido acepta lo que el dueño escriba en una sola frase. `z.object` con
 * `.strip()` implícito evita que un campo inventado por el modelo pase adelante.
 */
export const quickBriefSchema = z.object({
  businessType: text(120).optional(),
  name: text(80).optional(),
  city: text(80).optional(),
  service: text(200).optional(),
  /** Contacto en lenguaje natural: correo, teléfono o "WhatsApp 600 000 000". */
  contact: text(200).optional(),
  /**
   * TELÉFONO Y WHATSAPP, cada uno por su sitio (fase de datos propuestos).
   *
   * El dueño puede darlos aquí sin pasar por el campo de texto libre. Mismo
   * tope que `contact.phone` del documento (30): lo que el brief acepta no puede
   * rechazarse tres líneas más abajo al escribir la sección de contacto.
   *
   * Ninguno de los dos está en `BRIEF_FIELDS`: no se preguntan en el modo rápido
   * ni cuentan como pendientes. Si faltan, `normalizeBrief` los rellena con un
   * valor PROPUESTO y lo anota en `propuestos`.
   */
  phone: text(30).optional(),
  whatsapp: text(30).optional(),
  /**
   * Texto libre del dueño (el `prompt` del panel, máximo 500 según 6.1).
   *
   * NO es un sexto dato del negocio y no entra en `BRIEF_FIELDS`: es contexto
   * para el resumen que el agente le devuelve al dueño. Ninguna sección se
   * rellena con esto, porque de aquí no sale ningún hecho comprobable; la regla
   * de 9.1 sigue mandando (no se inventan clientes, cifras ni testimonios).
   */
  description: text(500).optional(),
  /**
   * Prueba social y precios que APORTA EL DUEÑO (T-025). Opcionales y fuera de
   * `BRIEF_FIELDS`: no se piden en el modo rápido ni cuentan como pendientes.
   * Es la única fuente de las secciones `testimonials`, `pricing` y `metrics`:
   * sin esto, el agente las omite. Nunca se rellenan con una suposición.
   */
  testimonials: z.array(z.object({ quote: text(600), name: text(80), role: text(80).optional() })).max(6).optional(),
  plans: z
    .array(
      z.object({
        name: text(40),
        price: text(20),
        features: z.array(text(120)).max(12),
        highlighted: z.boolean().optional(),
        // Descripción y duración de la fila (criterio del 28-nov): la carta de
        // precios las pinta bajo el nombre y bajo el importe. Las escribe el
        // dueño; el agente no las inventa.
        description: text(160).optional(),
        duration: text(40).optional(),
      }),
    )
    .max(6)
    .optional(),
  metrics: z.array(z.object({ value: text(20), label: text(80) })).max(4).optional(),
  /**
   * Equipo y horario del dueño (criterio del 28-nov). Mismas reglas que el
   * resto de `proof`: solo se publica lo que él escribe; si no da nada, la
   * sección sale con la tabla de ejemplo del sector y marcada `sample: true`.
   */
  team: z.array(z.object({ name: text(80), role: text(80), bio: text(200).optional() })).max(8).optional(),
  hours: z.array(z.object({ label: text(40), value: text(120) })).max(8).optional(),
});

export type QuickBriefInput = z.infer<typeof quickBriefSchema>;

/** Los cinco campos mínimos del modo rápido, en el orden en que se preguntan. */
export const BRIEF_FIELDS = ["businessType", "name", "city", "service", "contact"] as const;
export type BriefField = (typeof BRIEF_FIELDS)[number];

export interface QuickBrief {
  businessType: string;
  name: string;
  city: string;
  service: string;
  contact: string;
  /**
   * Teléfono y WhatsApp del negocio. NUNCA vacíos: si el dueño no los dio, llevan
   * el valor propuesto por el sistema y su nombre está en `propuestos`.
   */
  phone: string;
  whatsapp: string;
  /**
   * Nombres de los campos que rellenó el sistema y no el dueño (`phone`,
   * `whatsapp`). Lista vacía = todo lo que hay lo dio él. Es lo que el panel lee
   * para poner la marca visible: un dato propuesto nunca se presenta como suyo.
   */
  propuestos: string[];
  /**
   * Texto libre del dueño, ya recortado, o `undefined` si no lo escribió.
   *
   * Con `exactOptionalPropertyTypes` la clave se omite en vez de valer
   * `undefined`: es lo mismo que hace `Preset.dials` en `pg-store`.
   */
  description?: string;
  /** Campos que faltaban y quedaron con el marcador. Nunca vacío por suposición. */
  pending: BriefField[];
  /**
   * Datos del dueño para prueba social y precios (T-025), ya sin marcador.
   * Se omite la clave si no dio ninguno: así se distingue «no lo dio» de «vacío».
   */
  proof?: OwnerProof;
}

export interface OwnerTestimonial { quote: string; name: string; role?: string }
export interface OwnerPlan { name: string; price: string; features: string[]; highlighted?: boolean; description?: string; duration?: string }
export interface OwnerMetric { value: string; label: string }
export interface OwnerPerson { name: string; role: string; bio?: string }
export interface OwnerHoursRow { label: string; value: string }

/** Lo único de lo que pueden salir testimonios, precios, cifras, equipo y horario. */
export interface OwnerProof {
  testimonials?: OwnerTestimonial[];
  plans?: OwnerPlan[];
  metrics?: OwnerMetric[];
  team?: OwnerPerson[];
  hours?: OwnerHoursRow[];
}

/**
 * Copia los datos de prueba del dueño, descartando cualquier elemento con el
 * marcador (B1). Devuelve `undefined` si no queda nada.
 */
function ownerProof(data: QuickBriefInput): OwnerProof | undefined {
  const clean = (v: unknown) => !containsMarker(JSON.stringify(v));
  const out: OwnerProof = {};
  const testimonials = (data.testimonials ?? []).filter(clean).map((t) => (t.role ? { quote: t.quote, name: t.name, role: t.role } : { quote: t.quote, name: t.name }));
  const plans = (data.plans ?? []).filter(clean).map((p) => ({
    name: p.name,
    price: p.price,
    features: p.features,
    ...(p.highlighted === true ? { highlighted: true } : {}),
    ...(p.description !== undefined ? { description: p.description } : {}),
    ...(p.duration !== undefined ? { duration: p.duration } : {}),
  }));
  const metrics = (data.metrics ?? []).filter(clean).map((m) => ({ value: m.value, label: m.label }));
  const team = (data.team ?? []).filter(clean).map((t) => (t.bio !== undefined ? { name: t.name, role: t.role, bio: t.bio } : { name: t.name, role: t.role }));
  const hours = (data.hours ?? []).filter(clean).map((h) => ({ label: h.label, value: h.value }));
  if (testimonials.length > 0) out.testimonials = testimonials;
  if (plans.length > 0) out.plans = plans;
  if (metrics.length > 0) out.metrics = metrics;
  if (team.length > 0) out.team = team;
  if (hours.length > 0) out.hours = hours;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Etiqueta en español de cada campo, para el mensaje de vuelta al dueño. */
export const FIELD_LABEL: Record<BriefField, string> = {
  businessType: "Tipo de negocio",
  name: "Nombre",
  city: "Ciudad",
  service: "Servicio principal",
  contact: "Contacto",
};

/**
 * Completa el brief con marcadores en vez de inventar.
 *
 * Un campo vacío, con espacios o con una cadena que ya es el propio marcador
 * cuenta como no informado: decirlo dos veces no aporta y confundiría al panel.
 */
export function normalizeBrief(input: unknown): QuickBrief {
  const parsed = quickBriefSchema.safeParse(input);
  const raw: Partial<Record<BriefField, string | undefined>> = parsed.success ? parsed.data : {};
  const out: QuickBrief = {
    businessType: PENDING_MARKER,
    name: PENDING_MARKER,
    city: PENDING_MARKER,
    service: PENDING_MARKER,
    contact: PENDING_MARKER,
    phone: "",
    whatsapp: "",
    propuestos: [],
    pending: [],
  };
  // Lo que el dueño dio por separado. Se guarda aparte de `out` porque primero
  // hay que decidir qué falta: solo los huecos se pueden rellenar con la frase.
  const given: Partial<Record<BriefField, string>> = {};
  for (const field of BRIEF_FIELDS) {
    const value = raw[field]?.trim();
    if (!value || value.toLowerCase() === PENDING_MARKER) continue;
    // Un nombre de relleno no es un nombre: se trata como hueco y se le pide al
    // dueño. Si pasara, el titular del hero y el `seo.title` publicarían «Mi
    // sitio», que es lo que pone la plataforma cuando no hay nombre.
    if (field === "name" && isPlaceholderName(value)) continue;
    given[field] = value;
  }
  // El texto libre no es un sexto dato: no entra en `pending` ni cambia ningún
  // campo por sí mismo. Solo viaja al resumen, y vacío se omite igual que los
  // demás.
  //
  // Si CONTIENE el marcador no se da por aportado (T-002.4, Fix A): "Horario
  // pendiente de confirmar" no es una descripción del negocio, es el propio
  // marcador colado en el texto. Antes bastaba con que no fuera igual para que
  // pasara, y acababa en el documento entregado.
  const description = parsed.success ? parsed.data.description?.trim() : undefined;
  if (description && !containsMarker(description)) out.description = description;
  // T-011: de la frase se sacan tipo de negocio y ciudad, lo poco que una frase
  // dice sin ambigüedad. Solo se rellena el hueco: lo que el dueño dio por
  // separado manda siempre, porque lo escribió a propósito en su campo.
  if (out.description !== undefined) {
    const described = describeFromText(out.description);
    if (given.businessType === undefined && described.businessType !== undefined) {
      given.businessType = described.businessType;
    }
    if (given.city === undefined && described.city !== undefined) {
      given.city = described.city;
    }
  }
  const proof = parsed.success ? ownerProof(parsed.data) : undefined;
  if (proof !== undefined) out.proof = proof;
  // --- TELÉFONO Y WHATSAPP (datos propuestos) -------------------------------
  //
  // El hueco NO se queda vacío y NO se presenta como del dueño: se rellena con
  // un número con la forma del país del brief (o neutro si el país no se sabe) y
  // su nombre va a `propuestos`, que es lo que el panel pinta como «propuesto,
  // revísalo». Lo que el dueño escribió, si tiene forma de teléfono, manda.
  //
  // Un `phone` que no parece un teléfono («no tengo», «pregúntame») no cuenta
  // como dato: cuenta como hueco. Guardarlo tal cual acabaría en un `tel:` roto.
  const propio = parsed.success ? parsed.data.phone?.trim() : undefined;
  const enContacto = given.contact !== undefined && !given.contact.includes("@") && isPhoneLike(given.contact) ? given.contact : undefined;
  const phoneDado = propio !== undefined && isPhoneLike(propio) ? propio : enContacto;
  const whatsappPropio = parsed.success ? parsed.data.whatsapp?.trim() : undefined;
  const whatsappDado = whatsappPropio !== undefined && isPhoneLike(whatsappPropio) ? whatsappPropio : undefined;
  const propuestos: string[] = [];
  if (phoneDado === undefined) propuestos.push("phone");
  // FASE 2b: un número del dueño en país desconocido tampoco queda confirmado.
  // La forma internacional que se publica lleva el prefijo neutro, o sea que la
  // parte de país la ha puesto el sistema: va a `propuestos` para que el panel
  // lo enseñe como «propuesto, revísalo» y el dueño lo corrija con su prefijo.
  // Un número que ya viene en forma internacional no entra: ese sí es suyo.
  const internacionalPropio = phoneDado !== undefined && /^\s*(\+|00)/.test(phoneDado);
  if (phoneDado !== undefined && !internacionalPropio && paisDeCiudad(given.city) === undefined) {
    propuestos.push("phone");
  }
  // El WhatsApp es el mismo número del negocio salvo que el dueño dé otro.
  const whatsapp = whatsappDado ?? phoneDado ?? telefonoPropuesto(given.city);
  if (whatsappDado === undefined) propuestos.push("whatsapp");
  out.phone = phoneDado ?? telefonoPropuesto(given.city);
  out.whatsapp = whatsapp;
  out.propuestos = propuestos;
  // `pending` se construye al final, con los campos ya rellenados: lo que salió
  // de la frase no se le vuelve a pedir al dueño en el panel.
  for (const field of BRIEF_FIELDS) {
    const value = given[field];
    if (value === undefined) {
      out.pending.push(field);
      continue;
    }
    out[field] = value;
  }
  return out;
}

/**
 * ¿El dueño dio al menos un dato?
 *
 * Un brief con solo `description` cuenta como uno: hay algo escrito por él,
 * aunque falten los cinco campos y todos queden con el marcador. Lo que NO
 * cuenta es un brief sin nada, que es el que se rechaza antes de gastar.
 */
export function hasBriefData(brief: QuickBrief): boolean {
  return brief.description !== undefined || brief.pending.length < BRIEF_FIELDS.length;
}

/**
 * Contexto para el resumen del modelo: el texto libre del dueño, tal cual.
 *
 * Se devuelve sin adornos para que el modelo sepa qué le preocupa al dueño, y
 * `undefined` cuando no escribió nada. Sirve solo para hablar del trabajo hecho:
 * de aquí no se copia contenido al sitio, porque no es un dato verificado.
 */
export function briefDescriptionContext(brief: QuickBrief): string | undefined {
  return brief.description;
}

/** Nombre del sitio para `meta.name`: el del negocio o el marcador. */
export function siteName(brief: QuickBrief): string {
  return brief.name;
}

/** Frase de brief que se guarda en `design.brief` (máximo 500 según 6.1). */
export function briefSentence(brief: QuickBrief): string {
  const parts = [
    `${brief.businessType} en ${brief.city}`,
    `servicio: ${brief.service}`,
    `contacto: ${brief.contact}`,
  ];
  return parts.join("; ").slice(0, 500);
}

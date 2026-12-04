import { z } from "zod";

// Esquema del documento de sitio (spec 6.1). Formato canónico del que dependen
// editor, agentes y renderer. Tipo desconocido = rechazado.

export const SECTION_TYPES = ["hero", "text", "image", "gallery", "features", "pricing", "testimonial", "testimonials", "metrics", "faq", "contact", "cta", "team", "hours"] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

// Esquemas de enlace permitidos (spec 6.2). Nada de javascript: ni data:.
const ALLOWED_SCHEMES = ["https:", "http:", "mailto:", "tel:"];

/**
 * Pieza válida de un segmento de ruta interna (T-003.4).
 *
 * Un segmento se parte por guiones y cada pieza debe ser solo minúsculas y
 * dígitos. Un único cuantificador, sin grupos anidados: el coste es lineal y no
 * hay retroceso. El regex anterior (`([a-z0-9]+(-[a-z0-9]+)*)?`) anidaba dos
 * cuantificadores, que es la forma que permite retroceso superlineal; este no
 * puede, sea cual sea la entrada.
 *
 * Que ninguna pieza quede vacía descarta guion inicial, guion final y guiones
 * dobles, igual que antes.
 */
const SAFE_PART = /^[a-z0-9]+$/;

/**
 * ¿Es válido este segmento completo (sin contar el vacío de la barra final)?
 *
 * El segmento vacío NO se decide aquí: lo trata `isSafeUrl`, que solo admite uno
 * y solo al final (T-003.4, Fix 2).
 */
function isSafeSegment(seg: string): boolean {
  if (seg === "") return false;
  return seg.split("-").every((part) => SAFE_PART.test(part));
}

/**
 * ¿El valor es una URL que se puede poner en un `href`?
 *
 * Acepta (T-003.2):
 *  - Anclas: `#texto`
 *  - Esquemas seguros: `https:`, `http:`, `mailto:`, `tel:`
 *  - Rutas internas absolutas que empiecen por `/`, con segmentos
 *    validados uno a uno (menos de 200 caracteres).
 *
 * Rechaza todo lo demás, incluidas rutas relativas al protocolo (`//host`),
 * travesías (`..`, `%2e%2e`), espacios, caracteres peligrosos y 200 o más chars.
 */
export function isSafeUrl(value: string): boolean {
  if (value.startsWith("#")) return true; // ancla interna
  // Rutas internas absolutas (T-003.2): /segmento/otro o / solo.
  if (value.startsWith("/")) {
    // Descarta rutas relativas al protocolo (//host) y travesías de barra-barra.
    if (value.startsWith("//") || value.startsWith("/\\")) return false;
    // Frontera del límite (T-003.4, Fix 3): 199 es el máximo real, 200 se
    // rechaza, que es lo que promete el contrato ("200 o más").
    if (value.length >= 200) return false;
    // Valida segmento a segmento: elimina la barra inicial y divide.
    const segments = value.slice(1).split("/");
    // Un único segmento vacío al final es la barra final de `/servicios/`; se
    // descarta antes de validar (T-003.4, Fix 2). Cualquier otro vacío —en medio
    // o repetido— deja un `""` que `isSafeSegment` rechaza.
    if (segments[segments.length - 1] === "") segments.pop();
    return segments.every(isSafeSegment);
  }
  try {
    return ALLOWED_SCHEMES.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

const urlSchema = z.string().refine(isSafeUrl, { message: "UNSAFE_URL" });
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, { message: "invalid color" });

// El slug no admite `..`, barras repetidas ni mayúsculas.
const slugSchema = z.string().regex(/^\/([a-z0-9]+(-[a-z0-9]+)*\/?)*$/, { message: "invalid slug" });

const ctaSchema = z.object({ label: z.string().max(60), href: urlSchema });

/**
 * CONTACTO DEL NEGOCIO Y QUÉ CAMPOS PUSO EL SISTEMA (fase de datos propuestos).
 *
 * POR QUÉ ESTÁ EN LA RAÍZ Y NO SOLO EN LA SECCIÓN `contact`: la sección existe o
 * no según el plan, y el dueño sin teléfono se quedaba sin ninguna vía de
 * contacto en el documento —ni siquiera para que el panel se la pidiera—. Aquí
 * el teléfono y el WhatsApp están SIEMPRE, junto a la lista de cuáles de los dos
 * rellenó el generador, que es lo que impide que un dato propuesto se publique
 * como si lo hubiera dado el dueño.
 *
 * TODO EL BLOQUE ES OPCIONAL: los documentos guardados antes de esta ronda no lo
 * llevan y siguen validando sin migración, igual que `planVersion` ausente
 * significa «plan viejo». Ausente = el documento no declara contacto propio.
 */
const contactoSchema = z.object({
  /** Teléfono del negocio, con la forma del país. Puede ser propuesto. */
  phone: z.string().max(30).optional(),
  /** WhatsApp del negocio. Por defecto es el mismo número que `phone`. */
  whatsapp: z.string().max(30).optional(),
  /**
   * Nombres de los campos (`phone`, `whatsapp`) que rellenó el generador porque
   * el dueño no los dio. Lista cerrada de nombres, no de valores: el valor sigue
   * en su campo y el panel lo enseña marcado.
   */
  propuestos: z.array(z.string().max(40)).max(10).optional(),
});

// --- Dirección de arte (T-040a) ---------------------------------------------
//
// CONTRATO COMPARTIDO, NO UN DETALLE DE `agents/design`. Quien decide la
// dirección es el agente de diseño; quien la pinta es `packages/renderer`
// (`theme-css.ts`). Pero la dependencia entre paquetes va en un solo sentido
// (`agents/design` → `renderer`), así que el renderer no puede importar el tipo
// desde el agente: el contrato vive aquí, que es el paquete que ambos ya
// comparten, y `agents/design/src/arte-del-sitio.ts` es quien DERIVA los valores.
//
// Solo números, enums y nombres cortos: la dirección elige y numera, nunca
// escribe CSS. Todo lo que la hoja emite sale de estos campos, así que un
// documento guardado no puede inyectar una regla.
//
// LÍMITES = GARANTÍAS. Los `min`/`max` no son decorativos: acotan lo que la hoja
// puede llegar a pintar (`medidaCh` 36–90, `basePx` 13–22, radios de tarjeta y
// foto hasta 12 px para que `pill` no convierta una foto en una elipse).
export const DENSIDADES_ARTE = ["compacta", "normal", "amplia"] as const;
export const SOMBRAS_ARTE = ["ninguna", "suave", "marcada"] as const;
export const FILETES_ARTE = ["fino", "grueso"] as const;
export const EYEBROWS_ARTE = ["mayusculas", "versalitas", "ninguno"] as const;
export const HEROS_ARTE = ["graphic", "band", "image", "offset", "full", "center"] as const;
export const MOTIVOS_DIRECCION = ["palabras_clave", "reparto_por_sitio", "encaje_por_sector", "forzada"] as const;

// Los dos enums de la galería se declaran AQUÍ, antes de la dirección, porque el
// bloque de medios de la dirección (T-043a fase 4) los reutiliza: una galería no
// puede tener dos vocabularios para decir «mosaico». El bloque de la galería,
// más abajo, explica qué decide cada uno.
/** Proporción de UNA foto de la galería: apaisada, cuadrada o retrato. */
export const PROPORCIONES_GALERIA = ["apaisada", "cuadrada", "retrato"] as const;
/** Rejilla del BLOQUE de galería: uniforme (`regular`) o mosaico. */
export const MODOS_GALERIA = ["regular", "mosaico"] as const;

/**
 * Variante de la FOTO SUELTA (`type: "image"`), incluida la ausencia.
 *
 * Los dos valores con trato son los mismos que la lista cerrada del componente
 * (`IMAGE_VARIANTS` en `ui-components`), y `ninguna` no es un hueco: es la
 * decisión de no poner variante, que deja la foto centrada y acotada como antes
 * de la fase 1. Tenerla escrita evita que «no pido nada» y «no digo nada» se
 * confundan en el documento.
 */
export const MEDIOS_IMAGEN = ["ninguna", "sangre", "mascara"] as const;

/**
 * EL CRITERIO DE MEDIOS DE LA DIRECCIÓN (T-043a fase 4).
 *
 * POR QUÉ VIVE EN LA DIRECCIÓN: la variante de la foto suelta, el modo de la
 * galería y la proporción de las fotos los elegía la plantilla o el documento,
 * así que la composición de las imágenes quedaba fuera de la única decisión que
 * gobierna la tipografía, el color y la forma. Aquí pasan a ser parte de ella.
 *
 * TODO OPCIONAL, y por dos razones distintas:
 *   - `medios` ausente: los documentos guardados antes de esta fase siguen
 *     validando sin migración, y el renderer se comporta como siempre.
 *   - campo ausente: la dirección no tiene opinión sobre ese punto y manda lo que
 *     ya dijera el documento. Un bloque vacío no cambia nada.
 *
 * Los tres enums son CERRADOS y los comparten la dirección y el documento: el
 * renderer no concatena nunca un valor del documento en una clase, y una
 * variante fuera de la lista no puede llegar al HTML.
 */
const mediosArteSchema = z.object({
  /** Trato de la foto suelta. `ninguna` quita la variante del documento. */
  imagen: z.enum(MEDIOS_IMAGEN).optional(),
  /**
   * ¿La dirección usa vídeo donde el documento tenga uno?
   *
   * Solo puede VETAR: un `false` deja la foto de siempre donde había vídeo. Un
   * `true` no inventa assets ni convierte una foto en vídeo — no hay material que
   * la dirección pueda añadir, solo quitar.
   */
  video: z.boolean().optional(),
  /** Rejilla de la galería. Manda sobre `modo` y sobre la variante del bloque. */
  galeria: z.enum(MODOS_GALERIA).optional(),
  /** Proporción dominante: rellena los huecos de `proporciones`, no los pisa. */
  proporcion: z.enum(PROPORCIONES_GALERIA).optional(),
});

const direccionArteSchema = z.object({
  /** Nombre legible para el log de diseño («Suizo denso»). */
  nombre: z.string().min(1).max(60),
  /** Clave estable de la dirección del catálogo (`suizo-denso`). */
  id: z.string().min(1).max(40),
  /** Por qué se eligió. Mismo vocabulario que la elección de plantilla. */
  motivo: z.enum(MOTIVOS_DIRECCION),
  tipografia: z.object({
    /** Una de las cinco direcciones tipográficas con fuente servida. */
    familia: z.string().min(1).max(40),
    /** Tamaño del cuerpo en px. */
    basePx: z.number().min(13).max(22),
    /** Razón de la escala modular (cuerpo → h3 → h2 → h1). */
    razon: z.number().min(1.05).max(1.5),
    /** `clamp()` fluido del h1: mínimo en rem, preferido en vw, máximo en rem. */
    clamp: z.object({ minRem: z.number().min(1).max(8), vw: z.number().min(1).max(20), maxRem: z.number().min(1).max(12) }),
    pesos: z.object({ h1: z.number().int().min(300).max(900), h2: z.number().int().min(300).max(900), h3: z.number().int().min(300).max(900), cuerpo: z.number().int().min(300).max(900) }),
    /** Tracking por nivel, en em (negativo aprieta). */
    tracking: z.object({ h1: z.number().min(-0.08).max(0.06), h2: z.number().min(-0.08).max(0.06), h3: z.number().min(-0.08).max(0.06) }),
    /** Ancho de medida del párrafo, en `ch`. */
    medidaCh: z.number().int().min(36).max(90),
    interlineado: z.number().min(1.3).max(1.9),
  }),
  color: z.object({
    /**
     * SISTEMA DE COLOR PROPIO (T-040a, enmienda del Arquitecto).
     *
     * Antes el color salía de la paleta del catálogo, y el catálogo no tiene ni
     * un producto del mercado local: el tema acababa cayendo al respaldo por
     * sector y el espacio real de diseño eran siete paletas. Ahora la dirección
     * CONSTRUYE el color: familia de tono (hue), estrategia de croma y rampa de
     * neutros teñida. Las paletas del catálogo quedan como semilla opcional.
     */
    familia: z.string().min(1).max(40),
    /** Hue de la familia, en grados. Se acota a lo que se ve, no a 360. */
    tonoGrado: z.number().int().min(0).max(359),
    /** Cómo se usa el croma: papel sobrio, tierra, vivo o fondo profundo. */
    estrategia: z.enum(["sobria", "terrosa", "viva", "profunda"]),
    /** La paleta que se pinta, ya corregida por `ensureContrast`. */
    colores: z.object({
      ground: hexColor,
      ink: hexColor,
      accent: hexColor,
      /** Superficie elevada (tarjeta): el fondo teñido un paso hacia la tinta. */
      superficie: hexColor,
    }),
    /** Reglas de mezcla: % de tinta sobre el fondo. La hoja emite `color-mix`. */
    mezclas: z.object({
      superficie: z.number().min(0).max(12),
      filete: z.number().min(6).max(25),
      /** Borde de campo: WCAG 1.4.11 exige 3:1, y con menos del 55 % no llega. */
      fileteFuerte: z.number().min(55).max(80),
      /** Texto secundario: por debajo del 72 % ninguna paleta llega a AA. */
      textoSuave: z.number().min(72).max(92),
    }),
  }),
  espaciado: z.object({
    densidad: z.enum(DENSIDADES_ARTE),
    /** Escala de espaciado en px, al menos seis pasos, estrictamente creciente. */
    escala: z.array(z.number().int().min(2).max(160)).min(6).max(12),
    margen: z.number().int().min(40).max(200),
    /** Ritmo vertical entre secciones. */
    ritmo: z.number().int().min(48).max(400),
  }),
  forma: z.object({
    /**
     * HOY ES DECLARATIVO: ningún consumidor del repositorio lee este campo. Se
     * conserva porque describe la intención de la dirección, pero el radio que
     * se pinta lo fijan `theme.radius` (la perilla de tres valores de siempre)
     * junto con `radioTarjetaPx` y `radioFotoPx`, que sí los lee `theme-css.ts`.
     */
    radio: z.enum(["square", "rounded", "pill"]),
    /** Radio de tarjeta, acotado: es lo que impide la elipse con `pill`. */
    radioTarjetaPx: z.number().int().min(0).max(12),
    radioFotoPx: z.number().int().min(0).max(12),
    sombra: z.enum(SOMBRAS_ARTE),
    filete: z.enum(FILETES_ARTE),
  }),
  detalle: z.object({
    eyebrow: z.enum(EYEBROWS_ARTE),
    /**
     * Tratamiento de portada que la dirección prefiere (la hoja ya los soporta).
     *
     * `center` no tiene `case` propio en `heroDeLaDireccion`: su CSS lo emite el
     * `default` del switch de `packages/renderer/src/theme-css.ts`, que hoy es
     * también el cajón de cualquier valor desconocido. Al añadir un SÉPTIMO
     * valor hay que revisar ese `default`, o el valor nuevo heredará el trato
     * de `center` en silencio.
     */
    hero: z.enum(HEROS_ARTE),
  }),
  /** 0 = nada, 1 = revelado y hover, 2 = además marquesina y carrusel. */
  movimiento: z.object({ nivel: z.number().int().min(0).max(2) }),
  /** Criterio de medios de la dirección (T-043a fase 4). Ver `mediosArteSchema`. */
  medios: mediosArteSchema.optional(),
});

// --- Galería (T-043a, fase 3) -----------------------------------------------
//
// Dos decisiones, dos enums CERRADOS, igual que las densidades o los filetes de
// la dirección: el documento elige de una lista y nunca escribe una clase. De
// ahí salen la clase de cada foto (`gallery__img--apaisada`, etc.) y la rejilla
// del bloque (`gallery--mosaic` para `mosaico`), y por eso los topes no son
// decorativos: lo que no está en la lista no llega a la hoja.
//
// Los dos enums están declarados arriba porque la dirección de arte los usa en
// su bloque de medios (T-043a fase 4): son UN vocabulario, no dos.

const propsByType: Record<SectionType, z.ZodTypeAny> = {
  hero: z.object({
    headline: z.string().max(120),
    subline: z.string().max(240).optional(),
    cta: ctaSchema.optional(),
    /**
     * SEGUNDO BOTÓN DE LA PORTADA: WhatsApp (fase 2a).
     *
     * Es la MISMA forma que `cta` —etiqueta y destino— porque lo pinta el mismo
     * componente: el segundo botón es un modificador de `Cta`, no un componente
     * nuevo. El `href` es `https://wa.me/<dígitos>` y lo compone el agente de
     * diseño a partir del teléfono del brief.
     *
     * OPCIONAL: un documento sin número (o con un correo como único contacto) no
     * lo lleva, y los documentos guardados antes de esta fase siguen validando
     * sin migración.
     */
    whatsapp: ctaSchema.optional(),
    image: z.string().optional(),
  }),
  // `heading` es opcional: sin el, un bloque de texto tras el hero no tiene
  // nivel intermedio y la jerarquia salta de h1 a h3 (SLOP_HEADING_SKIP).
  text: z.object({ heading: z.string().max(120).optional(), body: z.string().max(4000) }),
  // Vídeo en la foto suelta (T-043a, fase 2). Los dos son OPCIONALES y los dos
  // son ids de asset, no URLs: la ruta la resuelve el renderer contra el
  // documento, igual que `assetId`, `hero.image` y `team.photo`. Sin `video` la
  // sección es la foto de siempre; sin `poster` el vídeo se pinta sin póster y
  // el respaldo de «reducir movimiento» pasa a ser la foto.
  //
  // Sin `max()` a propósito: `assetId` tampoco lo tiene, y un id que aquí se
  // acepta no puede rechazarse tres líneas más arriba por su longitud.
  image: z.object({
    assetId: z.string(),
    alt: z.string().max(200).optional(),
    video: z.string().optional(),
    poster: z.string().optional(),
  }),
  // GALERÍA (T-043a, fase 3): proporción por foto y modo de rejilla del bloque.
  //
  // `proporciones` va ALINEADO POR ÍNDICE con `assetIds`: la foto i lleva la
  // proporción i. Un hueco (menos entradas que fotos) deja esa foto con la
  // proporción de la variante, que es lo que se pinta hoy. No se guarda como
  // `{assetId: proporción}` porque el mismo asset puede repetirse en la
  // galería con dos recortes distintos y un mapa perdería uno de los dos.
  //
  // `modo` decide la rejilla del bloque entero y manda sobre la variante: es la
  // misma decisión dicha dos veces y la explícita gana (ver `claseDeSeccion`).
  //
  // Los dos enums son cerrados y con los mismos topes que el resto del bloque:
  // 24 entradas, igual que `assetIds`, para que no pueda llegar una proporción
  // que no corresponde a ninguna foto.
  gallery: z.object({
    assetIds: z.array(z.string()).max(24),
    proporciones: z.array(z.enum(PROPORCIONES_GALERIA)).max(24).optional(),
    modo: z.enum(MODOS_GALERIA).optional(),
  }),
  features: z.object({ heading: z.string().max(120).optional(), items: z.array(z.object({ title: z.string().max(80), body: z.string().max(300) })).max(12) }),
  // `highlighted` marca el plan destacado (T-025). Opcional: los documentos ya
  // guardados siguen validando y sin el ningun plan se destaca.
  //
  // DOS FORMAS, UNA SECCION (T-037):
  //   - `plans`: tarjetas de plan con lo que incluye cada uno. Es la forma que
  //     ya existia y la que siguen usando los documentos guardados y el editor.
  //   - `items`: carta de servicios, con nombre grande, precio a la derecha y
  //     duracion debajo. Es la que escribe el agente cuando el dueno dio precios
  //     reales en su brief, porque una carta se lee como una lista de precios y
  //     unas tarjetas de suscripcion no.
  // Las dos son opcionales para no invalidar nada; el componente pinta `items`
  // si los hay y, si no, las tarjetas. Ninguna se rellena sola: sin datos del
  // dueno la seccion no existe.
  pricing: z.object({
    heading: z.string().max(120).optional(),
    plans: z.array(z.object({ name: z.string().max(40), price: z.string().max(20), features: z.array(z.string().max(120)).max(12), highlighted: z.boolean().optional() })).max(6).optional(),
    items: z
      .array(
        z.object({
          name: z.string().max(60),
          // Descripcion y duracion son del dueno: el agente no las inventa.
          description: z.string().max(160).optional(),
          price: z.string().max(20),
          duration: z.string().max(40).optional(),
          highlighted: z.boolean().optional(),
        }),
      )
      .max(12)
      .optional(),
  }),
  // Equipo (T-037): personas con nombre, rol y descripcion corta. La foto es un
  // id de asset, opcional: sin retrato real la ficha se pinta sin hueco.
  team: z.object({
    heading: z.string().max(120).optional(),
    people: z
      .array(
        z.object({
          name: z.string().max(80),
          role: z.string().max(80),
          bio: z.string().max(200).optional(),
          photo: z.string().optional(),
        }),
      )
      .max(8),
  }),
  // Horario e informacion practica (T-037): pares etiqueta/valor con filetes
  // (CUANDO / DONDE / QUE TRAER). Es una lista de definicion, no una rejilla.
  hours: z.object({
    heading: z.string().max(120).optional(),
    items: z.array(z.object({ label: z.string().max(40), value: z.string().max(120) })).max(8),
  }),
  // `ownerProvided` es booleano para que el linter pueda reportar TESTIMONIAL_UNVERIFIED;
  // solo el dueno puede ponerlo a true (spec 6.2) y el renderer no publica sin el.
  testimonial: z.object({ quote: z.string().max(600), author: z.string().max(80), ownerProvided: z.boolean().optional() }),
  // Varios testimonios en un bloque (T-025): cita, nombre y rol, SIN foto (no
  // hay retratos y un avatar falso miente). Misma regla que `testimonial`:
  // sin `ownerProvided` el linter da TESTIMONIAL_UNVERIFIED y no se publica.
  testimonials: z.object({ heading: z.string().max(120).optional(), items: z.array(z.object({ quote: z.string().max(600), name: z.string().max(80), role: z.string().max(80).optional() })).max(6), ownerProvided: z.boolean().optional() }),
  // Cifras con etiqueta («15 años», «4,9 de 5»). Solo datos del dueno: el
  // agente no escribe esta seccion sin ellos (T-025).
  metrics: z.object({ heading: z.string().max(120).optional(), items: z.array(z.object({ value: z.string().max(20), label: z.string().max(80) })).max(6) }),
  faq: z.object({ items: z.array(z.object({ q: z.string().max(200), a: z.string().max(1200) })).max(20) }),
  contact: z.object({ email: z.string().email().optional(), phone: z.string().max(30).optional(), cta: ctaSchema.optional() }),
  // El cierre lleva los mismos dos botones que el hero: el principal (`cta`) y
  // el de WhatsApp (`whatsapp`, opcional). Ver la nota del hero.
  cta: z.object({ headline: z.string().max(120), cta: ctaSchema, whatsapp: ctaSchema.optional() }),
};

export const sectionSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(SECTION_TYPES),
    /**
     * Variante de composición de la sección. SIGUE SIENDO TEXTO LIBRE a propósito
     * (T-043a fase 5, decisión del Arquitecto): el campo es UNO para los catorce
     * tipos y cada uno tiene su vocabulario, y cerrarlo aquí invalidaría
     * documentos guardados sin poder mirar la base de datos —un `text` con una
     * variante antigua dejaría de validar al guardarse o al publicarse—.
     *
     * La seguridad no la da el esquema: la da el componente, que nunca concatena
     * este valor. Cada sección lo contrasta con su lista cerrada
     * (`TEXT_VARIANTS` para `text` en `ui-components/src/sections.tsx`, donde un
     * valor desconocido cae a la sección sin variante). Quien filtra es esa lista,
     * no esta comprobación.
     */
    variant: z.string().max(40).optional(),
    props: z.record(z.string(), z.unknown()),
    /**
     * Props que escribió el dueño a mano (T-027).
     *
     * Es la única prueba fiable de autoría que hay en el documento: el rediseño
     * del agente regenera la página entera y, sin esta marca, pisaría el titular
     * o el teléfono que el dueño acababa de corregir. La escribe el guardado del
     * panel (`markOwnerEdits`), nunca el agente, y es opcional para que los
     * documentos ya guardados sigan validando sin migración.
     *
     * Granularidad por prop de la sección, no por sección: así el rediseño puede
     * cambiar el subtítulo que nadie tocó sin llevarse el titular que sí.
     */
    ownerEdited: z.array(z.string().max(40)).max(40).optional(),
    /**
     * La sección lleva DATOS DE EJEMPLO, no del dueño (criterio del 28-nov).
     *
     * POR QUÉ ES UN DATO DEL DOCUMENTO Y NO TEXTO EN LA PÁGINA: cuando el dueño
     * no da precios, equipo ni horario, la sección se emite igual para que vea
     * la página terminada, pero con filas de ejemplo neutras y plausibles. El
     * visitante no debe leer «ejemplo» en el sitio publicado; quien tiene que
     * saberlo es el panel, para avisar «ejemplo, revísalo», y el editor.
     *
     * `false` explícito cuando los datos son del dueño: así «no es de ejemplo»
     * es una afirmación del documento, no la ausencia de una marca. Opcional
     * para que los documentos ya guardados sigan validando sin migración.
     */
    sample: z.boolean().optional(),
  })
  .superRefine((s, ctx) => {
    const r = propsByType[s.type].safeParse(s.props);
    if (!r.success) ctx.addIssue({ code: "custom", message: `props invalid for ${s.type}: ${r.error.issues[0]?.message ?? ""}` });
  });

export const pageSchema = z.object({
  id: z.string().min(1),
  slug: slugSchema,
  seo: z.object({ title: z.string().max(70), description: z.string().max(160), ogImage: z.string().nullable().optional(), noindex: z.boolean() }),
  themeOverrides: z.record(z.string(), z.unknown()).optional(),
  sections: z.array(sectionSchema),
});

export const siteDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  meta: z.object({ name: z.string().min(1).max(80), lang: z.enum(["es", "en"]), favicon: z.string().nullable().optional() }),
  design: z.object({
    brief: z.string().max(500),
    idea: z.string().max(500),
    /**
     * La frase literal del dueño, tal como la escribió al crear el sitio.
     *
     * Existe porque `brief` se compone con los campos ("tipo en ciudad; nombre:
     * …") e `idea` guarda el resumen del preset: ninguno de los dos conserva sus
     * palabras. Opcional para que los documentos ya guardados sigan validando.
     */
    ownerPrompt: z.string().max(500).optional(),
    presetId: z.string().max(60),
    /**
     * VERSIÓN DEL PLAN que compuso el documento (T-035, 2.ª vuelta).
     *
     * POR QUÉ EXISTE: la versión nueva del planificador rompe las rachas de
     * variantes (`ajustarVariantes`: `features--steps` → `features--cards`) y eso
     * MUEVE una página que ya está publicada. Un documento sin este campo es de
     * antes del arreglo, y su diseño es lo que el dueño aprobó: al rediseñarlo se
     * conservan sus variantes y sus clases no cambian.
     *
     * AUSENTE = 1 (anterior). Los documentos guardados antes de esta ronda no
     * llevan la marca y siguen validando: no hay migración que hacer porque el
     * significado de la ausencia es exactamente «plan viejo».
     *
     * LA LISTA ES CERRADA A PROPÓSITO: solo entran las versiones que algún
     * planificador ha emitido de verdad, así que un valor nuevo exige tocar este
     * `union` a mano. Eso es lo que mantiene atados `PLAN_VERSION` (abajo) y el
     * esquema: quien sube la constante y olvida la lista se queda en rojo en
     * `validate.test.mjs`, en vez de guardar marcas que nadie sabe interpretar.
     */
    planVersion: z.union([z.literal(1), z.literal(2)]).optional(),
    /**
     * LA PLANTILLA DE ORIGEN del sitio (`base × tono`), si nació de una.
     *
     * POR QUÉ EXISTE: hasta ahora `publish` deducía «vino de plantilla» mirando
     * si `presetId` llevaba guion (`editorial-calido` sí, `studio` no). Eso es una
     * heurística por la FORMA de una cadena: cualquier preset antiguo con guion
     * encendía las reglas anti-ia, que solo son contrato de las plantillas. Este
     * campo dice el origen sin adivinar.
     *
     * AUSENTE = no vino de plantilla (un preset del catálogo `design_styles`).
     * Los documentos guardados antes de esta ronda no llevan la marca y siguen
     * validando: no hay migración que hacer porque el significado de la ausencia
     * es exactamente «preset viejo», igual que `planVersion` ausente es «plan viejo».
     */
    templateId: z.string().max(60).optional(),
    dials: z.object({ variance: z.number().int().min(0).max(10), motion: z.number().int().min(0).max(10), density: z.number().int().min(0).max(10) }),
  }),
  theme: z.object({
    colors: z.object({ ground: hexColor, ink: hexColor, accent: hexColor }),
    typography: z.object({ family: z.string().max(60), scale: z.string().max(40) }),
    spacing: z.object({ margin: z.number().int().min(0).max(200), sectionGap: z.number().int().min(0).max(400) }),
    radius: z.enum(["square", "rounded", "pill"]),
    /**
     * DIRECCIÓN DE ARTE del sitio (T-040a).
     *
     * AUSENTE = hoja de siempre. Un documento publicado antes de esta ronda no
     * la lleva y al regenerarlo se pinta byte a byte como hoy: la ausencia es
     * exactamente «sin dirección», igual que `planVersion` ausente significa
     * «plan viejo».
     */
    direccion: direccionArteSchema.optional(),
  }),
  pages: z.array(pageSchema).min(1),
  assets: z.array(z.object({ id: z.string(), alt: z.string().max(200).optional(), credit: z.string().max(200).nullable().optional() })),
  /** Contacto del negocio y qué campos puso el sistema. Ver `contactoSchema`. */
  contacto: contactoSchema.optional(),
  integrations: z
    .object({
      chatWidget: z.object({ enabled: z.boolean() }).optional(),
      whatsapp: z.object({ phone: z.string().nullable(), message: z.string().max(300) }).optional(),
    })
    .optional(),
});

/**
 * Versión del plan que escribe `draftSite`.
 *
 * 1 = plan anterior al 29-nov (sin marca). 2 = rachas de variantes, galería
 * mínima y columnas de contacto decididas por la clase. Lo comprueba
 * `compatibilidad.test.mjs`: un documento con `planVersion: 1` (o sin marca) que
 * se rediseña conserva sus clases.
 */
export const PLAN_VERSION = 2;

export type SiteDocument = z.infer<typeof siteDocumentSchema>;
/** Dirección de arte de un tema (T-040a). Ver `direccionArteSchema`. */
export type DireccionArte = z.infer<typeof direccionArteSchema>;
/** El criterio de medios de una dirección, ya resuelto (T-043a fase 4). */
export type MediosDireccion = NonNullable<DireccionArte["medios"]>;
/** Un paso de la densidad de arte: `compacta | normal | amplia`. */
export type DensidadArte = (typeof DENSIDADES_ARTE)[number];
/** Motivo por el que se eligió una dirección. Va al log de diseño. */
export type MotivoDireccion = (typeof MOTIVOS_DIRECCION)[number];
/** Proporción de una foto de la galería (T-043a, fase 3). */
export type ProporcionGaleria = (typeof PROPORCIONES_GALERIA)[number];
/** Modo de rejilla del bloque de galería (T-043a, fase 3). */
export type ModoGaleria = (typeof MODOS_GALERIA)[number];
export type Page = z.infer<typeof pageSchema>;
export type Section = z.infer<typeof sectionSchema>;
/** Contacto del negocio y campos propuestos por el generador. */
export type ContactoDocumento = z.infer<typeof contactoSchema>;

export type ValidationResult =
  | { ok: true; doc: SiteDocument }
  | { ok: false; errors: string[] };

export function validateSiteDocument(input: unknown): ValidationResult {
  const r = siteDocumentSchema.safeParse(input);
  if (r.success) return { ok: true, doc: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join(".") || "document"}: ${i.message}`) };
}

// Autoría del contenido (T-027): el dueño marca lo que escribe y el rediseño del
// agente lo respeta. Vive junto al esquema porque los dos lados del contrato
// (el guardado del panel y el agente) ya dependen de este paquete.
export { markOwnerEdits, mergeOwnerContent } from "./owner.js";
export type { MergeOwnerOptions } from "./owner.js";

// Catálogo de PLANTILLAS: base × tono, más las reglas de sector.
//
// POR QUÉ EXISTE: hasta ahora, cada sitio salía de un preset del catálogo
// (`design_styles`) y el modelo podía escribir copy libre, así que dos negocios
// distintos acababan con la misma página con otros colores. Lo que hace Wix —y
// lo que se pide aquí— es lo contrario: hay POCAS composiciones conocidas y el
// sistema ELIGE una que ya sabe cómo es y la ADAPTA al negocio. El modelo no
// improvisa la composición: elige dentro del catálogo y ajusta lo permitido.
//
// LA FÓRMULA ES 6 × 4 = 24:
//
//   base  = esqueleto con nombre propio: qué secciones entran, en qué orden y
//           con qué variante de cada una. No tiene color ni fuente.
//   tono  = registro: paleta, familia tipográfica, radio, escala y movimiento.
//           No tiene secciones.
//   plantilla = base × tono, con nombre comercial («Carta · Cálido»).
//
// Por qué separar base y tono en vez de escribir 24 filas a mano: las bases
// tienen que ser DISTINTAS entre sí (dos bases cualesquiera difieren en al menos
// tres secciones estructuralmente, ver `diferenciaEstructural`), y los tonos
// tienen que ser coherentes por sí solos (contraste AA, un solo acento, una
// familia del tono). Escribir 24 tuplas invita a que se cuelen dos iguales y a
// que un color se salga del contraste; con 6 + 4 hay 10 conjuntos que probar y
// las 24 combinaciones salen de cruzarlos.
//
// Este módulo es DATO, no decisión: la política de adaptación está en
// `adaptacion.ts` y la elección automática en `seleccion-plantilla.ts`.

import type { Preset } from "./draft.js";
import type { Sector } from "./sector.js";

/** Las seis composiciones. */
export type BaseId = "editorial" | "retrato" | "carta" | "galeria" | "ficha" | "manifiesto";

/** Los cuatro registros. */
export type TonoId = "sobrio" | "calido" | "ludico" | "lujo";

/**
 * Tipos de sección que una base puede declarar.
 *
 * Lista cerrada a propósito: si una base pidiera un tipo que el planificador no
 * sabe escribir, la plantilla prometería una sección que nunca se pinta.
 */
export type TipoDeSeccion =
  | "hero"
  | "text"
  | "features"
  | "process"
  | "pricing"
  | "team"
  | "gallery"
  | "metrics"
  | "testimonials"
  | "faq"
  | "hours"
  | "contact"
  | "cta";

/** Sección declarada por una base: tipo y variante visual. */
export interface SeccionDeBase {
  type: TipoDeSeccion;
  variant?: string;
}

/** Una composición con nombre propio. */
export interface Base {
  id: BaseId;
  name: string;
  summary: string;
  /**
   * Papel de la FOTO en esta composición. Es lo que hace que dos bases con las
   * mismas secciones no se lean igual: dónde manda la imagen.
   */
  imageRole: string;
  /** Secciones en orden de lectura (coherente con `SECTION_ORDER`). */
  sections: readonly SeccionDeBase[];
}

/** Un registro: paleta, tipografía, forma y movimiento. */
export interface Tono {
  id: TonoId;
  name: string;
  summary: string;
  colors: { ground: string; ink: string; accent: string };
  typography: { family: "editorial" | "clasica" | "calida" | "moderna" | "rotunda"; scale: "compact" | "normal" | "comfortable" | "large" | "xlarge" };
  spacing: { margin: number; sectionGap: number };
  radius: "square" | "rounded" | "pill";
  /** `motion` es parte del tono: el sobrio no se mueve y el lúdico sí. */
  dials: { variance: number; motion: number; density: number };
}

/** Una plantilla comercial: el cruce de una base con un tono. */
export interface Plantilla {
  id: string;
  baseId: BaseId;
  tonoId: TonoId;
  /** Nombre comercial: «Carta · Cálido». */
  name: string;
  summary: string;
  keywords: readonly string[];
  colors: Tono["colors"];
  typography: Tono["typography"];
  spacing: Tono["spacing"];
  radius: Tono["radius"];
  dials: Tono["dials"];
  sections: readonly SeccionDeBase[];
}

/**
 * LAS SEIS BASES.
 *
 * Regla que cumplen todas (`diferenciaEstructural` la comprueba): dos bases
 * cualesquiera difieren en al menos TRES secciones — o porque una entra y la
 * otra no, o porque la variante es distinta. No basta cambiar el hero.
 *
 * Las secciones de negocio (`pricing`, `team`, `hours`, `gallery`, `metrics`)
 * van declaradas aquí: la plantilla dice qué composición ES, y la política de
 * sector decide después si esa sección encaja con el negocio del cliente.
 *
 * T-036: las SEIS declaran la galería. Antes `carta`, `ficha` y `manifiesto` no
 * la declaraban y una excepción de la política (`incluir_galeria_minimo_fotos`)
 * la metía en la portada cuando había fotos. Declararla aquí y dejar que el
 * sector decida es lo mismo que hacen `editorial`, `retrato` y `galeria`: la
 * galería sigue entrando cuando hay fotos, pero su sitio lo dice la base
 * (detrás de precios/equipo, como manda `SECTION_ORDER`) y no un parche.
 */
export const BASES: readonly Base[] = [
  {
    id: "editorial",
    name: "Editorial",
    summary: "Titular grande y foto a sangre: la página se lee como un reportaje.",
    imageRole: "Foto a sangre en el hero (mosaico en la galería)",
    sections: [
      // FASE 2b: el hero de portada SIEMPRE lleva foto. `graphic` es la portada
      // sin imagen (se queda para las páginas interiores); `band` mantiene el
      // titular grande y pone la foto a sangre debajo, que es lo que promete el
      // `imageRole` de esta base.
      { type: "hero", variant: "band" },
      { type: "text", variant: "wide" },
      { type: "features", variant: "default" },
      { type: "pricing" },
      { type: "gallery", variant: "mosaic" },
      { type: "faq" },
      { type: "contact" },
      { type: "cta" },
    ],
  },
  {
    id: "retrato",
    name: "Retrato",
    summary: "La foto manda a un lado y el texto la acompaña: quien atiende es el argumento.",
    imageRole: "Retrato en el hero, a un lado del titular",
    sections: [
      { type: "hero", variant: "image" },
      { type: "text", variant: "narrow" },
      { type: "features", variant: "cards" },
      { type: "team" },
      { type: "gallery", variant: "grid" },
      { type: "contact", variant: "split" },
      { type: "cta" },
    ],
  },
  {
    id: "carta",
    name: "Carta",
    summary: "La lista de precios es el eje: servicios con su importe, paso a paso.",
    imageRole: "Banda ancha bajo el titular (sin foto protagonista)",
    sections: [
      { type: "hero", variant: "band" },
      { type: "features", variant: "steps" },
      { type: "process" },
      { type: "pricing" },
      { type: "gallery" },
      { type: "hours" },
      { type: "contact", variant: "split" },
      { type: "cta" },
    ],
  },
  {
    id: "galeria",
    name: "Galería",
    summary: "El trabajo habla: mosaico de fotos, cifras y un cierre a banda completa.",
    imageRole: "Foto de fondo a sangre en el hero y mosaico en la galería",
    sections: [
      { type: "hero", variant: "full" },
      { type: "features" },
      { type: "gallery", variant: "mosaic" },
      { type: "metrics" },
      { type: "contact", variant: "split" },
      { type: "cta", variant: "block" },
    ],
  },
  {
    id: "ficha",
    name: "Ficha",
    summary: "Datos prácticos: cuándo, dónde, cuánto y qué traer, antes que nada.",
    imageRole: "Foto desplazada junto al titular (offset)",
    // Sin `faq` a propósito: en el sector `neutro` (que descarta `pricing`) el
    // FAQ y el horario quedaban pegados detrás de «cómo funciona» y salían TRES
    // secciones de columna estrecha seguidas, con ninguna alterna que rompiera la
    // racha. Una ficha ya responde lo práctico con el horario; el cuestionario
    // era la sección que sobraba.
    sections: [
      { type: "hero", variant: "offset" },
      { type: "text", variant: "wide" },
      // FASE 2b: la ficha también dice QUÉ se ofrece, antes de cómo funciona.
      // Sin esta sección, ocho de las 24 plantillas salían sin servicios.
      { type: "features", variant: "default" },
      { type: "process" },
      { type: "pricing" },
      { type: "gallery" },
      { type: "hours" },
      { type: "contact", variant: "split" },
      { type: "cta" },
    ],
  },
  {
    id: "manifiesto",
    name: "Manifiesto",
    summary: "Texto grande y pocas fotos: la página explica una idea y cierra con una banda.",
    imageRole: "Titular grande y centrado sobre una foto a sangre",
    sections: [
      // FASE 2b: `center` conserva el carácter (titular grande, centrado) pero
      // ahora se pinta SOBRE la foto a sangre de fondo; el componente embebe la
      // imagen y el CSS la pone detrás del titular.
      { type: "hero", variant: "center" },
      { type: "text", variant: "wide" },
      { type: "features", variant: "default" },
      { type: "gallery" },
      { type: "faq" },
      { type: "contact" },
      { type: "cta", variant: "block" },
    ],
  },
];

/**
 * LOS CUATRO TONOS.
 *
 * Contrastes (WCAG 2.1, calculados, no «a ojo»; la prueba de plantillas los
 * vuelve a exigir sobre los pares que el tema pinta de verdad):
 *
 *   sobrio  ink/ground 16.47  accent/ground 9.62   ground/accent 9.62
 *   calido  ink/ground 15.13  accent/ground 6.83   ground/accent 6.83
 *   ludico  ink/ground 13.93  accent/ground 6.17   ground/accent 6.17
 *   lujo    ink/ground 15.89  accent/ground 7.72   ground/accent 7.72
 *
 * El par `accent` sobre `ink` no se usa en ninguna regla del tema (sale 1.7:1
 * en el sobrio): si algún día se usara, hay que recalcular el tono.
 *
 * Ningún acento cae en la banda violeta/índigo de los generadores (235–295°):
 * sobrio 214° (azul), cálido 20° (teja), lúdico 173° (verde azulado) y lujo 46°
 * (oro). Ese rango prohibido lo comprueba `anti-ia.ts`.
 */
export const TONOS: readonly Tono[] = [
  {
    id: "sobrio",
    name: "Sobrio",
    summary: "Papel cálido, tinta casi negra y un azul de tinta. Sin movimiento.",
    colors: { ground: "#f5f4f1", ink: "#14161a", accent: "#1c3f6e" },
    typography: { family: "moderna", scale: "normal" },
    spacing: { margin: 56, sectionGap: 72 },
    radius: "square",
    // `motion: 0` es el tono que NO se mueve: ni revelado ni hover animado.
    dials: { variance: 3, motion: 0, density: 5 },
  },
  {
    id: "calido",
    name: "Cálido",
    summary: "Fondo marfil, teja tostada y serif de lectura. Movimiento mínimo: revelado y hover.",
    colors: { ground: "#faf1e6", ink: "#241b14", accent: "#8c3b12" },
    typography: { family: "calida", scale: "large" },
    spacing: { margin: 60, sectionGap: 76 },
    radius: "rounded",
    dials: { variance: 4, motion: 3, density: 5 },
  },
  {
    id: "ludico",
    name: "Lúdico",
    summary: "Amarillo de papel, verde azulado y titular redondo. Sí se mueve: marquesina y carrusel.",
    colors: { ground: "#fdf7e3", ink: "#1f2a1c", accent: "#00695c" },
    typography: { family: "rotunda", scale: "large" },
    spacing: { margin: 48, sectionGap: 64 },
    radius: "pill",
    // `motion: 7` es el tramo alto del tema (≥6): marquesina y carrusel.
    dials: { variance: 8, motion: 7, density: 4 },
  },
  {
    id: "lujo",
    name: "Lujo",
    summary: "Casi negro, marfil y oro viejo; serif editorial y aire. Se mueve poco y despacio.",
    colors: { ground: "#141210", ink: "#f2ece1", accent: "#c9a227" },
    typography: { family: "editorial", scale: "large" },
    spacing: { margin: 72, sectionGap: 96 },
    radius: "square",
    // Se mueve, pero por debajo del tramo de marquesina: revelado y hover, no carrusel.
    dials: { variance: 5, motion: 4, density: 6 },
  },
];

/** Las 24 plantillas: base × tono, en el orden de `BASES` × `TONOS`. */
export const PLANTILLAS: readonly Plantilla[] = BASES.flatMap((base) =>
  TONOS.map((tono) => ({
    id: `${base.id}-${tono.id}`,
    baseId: base.id,
    tonoId: tono.id,
    name: `${base.name} · ${tono.name}`,
    summary: `${base.summary} Registro ${tono.name.toLowerCase()}.`,
    keywords: keywordsDePlantilla(base.id, tono.id),
    colors: tono.colors,
    typography: tono.typography,
    spacing: tono.spacing,
    radius: tono.radius,
    dials: tono.dials,
    sections: base.sections,
  })),
);

/**
 * Palabras clave de una plantilla por su base y su tono.
 *
 * La tabla `design_templates` no guarda keywords: salen de aquí para que una
 * plantilla leída de la base tenga las mismas que la del catálogo de código.
 */
export function keywordsDePlantilla(baseId: BaseId, tonoId: TonoId): string[] {
  return [...keywordsDeBase(baseId), ...keywordsDeTono(tonoId)];
}

/**
 * Palabras clave por base: sirven cuando no hay modelo y el tipo de negocio del
 * dueño apunta a una composición («carta de precios», «muestrario»).
 */
function keywordsDeBase(id: BaseId): string[] {
  switch (id) {
    case "editorial":
      return ["historia", "trayectoria", "despacho", "consultoria", "estudio"];
    case "retrato":
      return ["equipo", "quien", "personas", "profesional", "asesoria"];
    case "carta":
      return ["precios", "tarifas", "carta", "servicios", "menu", "presupuesto"];
    case "galeria":
      return ["fotos", "trabajos", "obras", "proyectos", "portafolio", "galeria"];
    case "ficha":
      return ["horario", "direccion", "clinica", "taller", "cita", "como llegar"];
    default:
      return ["marca", "proyecto", "filosofia", "concepto"];
  }
}

/**
 * Palabras clave por tono. No dependen del negocio: describen el registro que
 * pidió el dueño («sencillo», «familiar», «infantil», «premium»).
 */
function keywordsDeTono(id: TonoId): string[] {
  switch (id) {
    case "sobrio":
      return ["sencillo", "serio", "discreto", "formal"];
    case "calido":
      return ["cercano", "familiar", "artesanal", "tradicional"];
    case "ludico":
      return ["infantil", "guarderia", "divertido", "colorido", "joven"];
    case "lujo":
      return ["premium", "exclusivo", "elegante", "alta"];
  }
}

/** Tipos de sección del catálogo, como lista recorrible (guards y validación). */
export const TIPOS_DE_SECCION: readonly TipoDeSeccion[] = [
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

/** ¿Este texto es un tipo de sección del catálogo? */
export function esTipoDeSeccion(id: string): id is TipoDeSeccion {
  return (TIPOS_DE_SECCION as readonly string[]).includes(id);
}

/** Sectores con reglas de compatibilidad. */
export interface ReglasDeSector {
  /** Bases que encajan, en orden de preferencia. */
  bases: readonly BaseId[];
  /** Tonos razonables para el sector. */
  tonos: readonly TonoId[];
  /** Secciones de negocio que entran en este sector. */
  secciones: readonly TipoDeSeccion[];
}

/**
 * REGLAS DE SECTOR.
 *
 * Las tres listas están ordenadas: `bases[0]` es la que mejor encaja y el
 * reparto determinista respeta ese orden cuando hay que elegir sin modelo.
 *
 * Lo que NO puede pasar y por eso no está en la lista: una clínica con tono
 * lúdico (`salud` no lo admite), una guardería con tono sobrio y sin nada que
 * mirar (`belleza`/`hosteleria` son los sectores que sí admiten lúdico, y el
 * diccionario de tonos describe «infantil» en él).
 *
 * T-036: `gallery` está en los SIETE. No es un cambio de criterio de negocio,
 * es poner en el dato lo que ya pasaba: con fotos, todas las portadas llevaban
 * galería, porque la excepción `incluir_galeria_minimo_fotos` la devolvía
 * incluso cuando el sector no la pedía. Al retirar la excepción, el sector tiene
 * que decir la verdad de lo que el producto hace; si no, cinco sectores se
 * quedarían sin galería y volvería la portada de una sola foto (criterio 1 del
 * 29-nov), además de tres anchos iguales seguidos en seis combinaciones.
 */
export const REGLAS_SECTOR: Record<Sector, ReglasDeSector> = {
  despacho: {
    bases: ["editorial", "ficha", "carta"],
    tonos: ["sobrio", "lujo", "calido"],
    secciones: ["pricing", "faq", "metrics", "gallery"],
  },
  hosteleria: {
    bases: ["galeria", "carta", "retrato"],
    tonos: ["calido", "ludico", "lujo"],
    // `metrics` (la nota media, los años abiertos) es la prueba social que un
    // restaurante enseña; sin ella, la base `galeria` declaraba un bloque que
    // ningún sector admitía y nunca se pintaba.
    secciones: ["pricing", "hours", "gallery", "metrics"],
  },
  comercio: {
    bases: ["galeria", "retrato", "editorial"],
    tonos: ["calido", "ludico", "sobrio"],
    secciones: ["pricing", "gallery", "team", "metrics"],
  },
  salud: {
    bases: ["ficha", "retrato", "editorial"],
    tonos: ["sobrio", "calido"],
    secciones: ["hours", "team", "pricing", "gallery"],
  },
  taller: {
    bases: ["ficha", "carta", "manifiesto"],
    tonos: ["sobrio", "calido"],
    secciones: ["pricing", "hours", "team", "gallery"],
  },
  belleza: {
    bases: ["retrato", "galeria", "carta"],
    tonos: ["calido", "lujo", "ludico"],
    secciones: ["pricing", "team", "hours", "metrics", "gallery"],
  },
  neutro: {
    bases: ["editorial", "manifiesto", "ficha"],
    tonos: ["sobrio", "calido", "ludico", "lujo"],
    secciones: ["hours", "team", "gallery"],
  },
};

/** Sectores en el orden de `SECTORS`, para recorrerlos sin depender del mapa. */
export const SECTORES: readonly Sector[] = [
  "despacho",
  "hosteleria",
  "comercio",
  "salud",
  "taller",
  "belleza",
  "neutro",
];

/**
 * Reglas de sector que llegan del catálogo (tabla `design_sector_templates`).
 *
 * Opcionales a propósito: quien no las pase trabaja con `REGLAS_SECTOR`, que es
 * las misma política escrita aquí. Un sector ausente del mapa también cae en la
 * constante, así que una tabla a medias no deja un sector sin reglas.
 */
export type ReglasPorSector = Partial<Record<Sector, ReglasDeSector>>;

/**
 * Reglas que se aplican a un sector: las del catálogo si sirven, si no las de
 * código.
 *
 * «Si sirven» es que produzcan al menos una plantilla compatible. Una fila de
 * `design_sector_templates` con bases o tonos vacíos (o con ids que ya no están
 * en el catálogo) dejaría al sector sin ninguna plantilla y la generación
 * fallaría; en ese caso manda la constante, que es la política probada.
 */
export function reglasDeSector(sector: Sector, porSector?: ReglasPorSector): ReglasDeSector {
  const propias = porSector?.[sector];
  if (propias === undefined) return REGLAS_SECTOR[sector];
  return plantillasCompatibles(sector, propias).length > 0 ? propias : REGLAS_SECTOR[sector];
}

/** Plantilla por id, o `undefined` si el id no está en el catálogo. */
export function plantillaPorId(id: string): Plantilla | undefined {
  return PLANTILLAS.find((p) => p.id === id);
}

/** Base por id. */
export function basePorId(id: string): Base | undefined {
  return BASES.find((b) => b.id === id);
}

/** Tono por id. */
export function tonoPorId(id: string): Tono | undefined {
  return TONOS.find((t) => t.id === id);
}

/** ¿Este id es una base del catálogo? */
export function esBaseId(id: string): id is BaseId {
  return BASES.some((b) => b.id === id);
}

/** ¿Este id es un tono del catálogo? */
export function esTonoId(id: string): id is TonoId {
  return TONOS.some((t) => t.id === id);
}

/**
 * Plantillas compatibles con un sector, en orden de preferencia.
 *
 * El orden no es el del catálogo: se recorre `bases` (preferencia del sector) y,
 * dentro de cada base, `tonos` (preferencia del sector). Así «la que mejor
 * encaja» es `[0]` y el reparto por sitio no depende de cómo esté ordenado
 * `PLANTILLAS`.
 */
export function plantillasCompatibles(sector: Sector, reglas: ReglasDeSector = REGLAS_SECTOR[sector]): Plantilla[] {
  const out: Plantilla[] = [];
  for (const baseId of reglas.bases) {
    for (const tonoId of reglas.tonos) {
      const p = plantillaPorId(`${baseId}-${tonoId}`);
      if (p !== undefined) out.push(p);
    }
  }
  return out;
}

/** ¿Esta plantilla puede usarse con este sector? */
export function esCompatible(
  plantilla: Plantilla,
  sector: Sector,
  reglas: ReglasDeSector = REGLAS_SECTOR[sector],
): boolean {
  return reglas.bases.includes(plantilla.baseId) && reglas.tonos.includes(plantilla.tonoId);
}

/**
 * Firmas estructurales de una composición: por cada tipo de sección, si entra
 * (y con qué variante) o no.
 */
function firmas(sections: readonly SeccionDeBase[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sections) out.set(s.type, s.variant ?? "default");
  return out;
}

/**
 * ¿En cuántas secciones difieren dos bases ESTRUCTURALMENTE?
 *
 * Cuenta un tipo por cada vez que en una entra y en la otra no, o entra con
 * variante distinta. No cuenta el orden a propósito: si dos bases solo se
 * diferencian reordenando las mismas secciones con las mismas variantes, se
 * leen igual y no cuentan como composiciones distintas.
 *
 * Es la medida que exige el catálogo: **todo par de bases ≥ 3**. Con 2 bases se
 * podría colar un cambio de hero y poco más; con tres secciones de diferencia
 * la página cambia de esqueleto, no de color.
 */
export function diferenciaEstructural(a: readonly SeccionDeBase[], b: readonly SeccionDeBase[]): number {
  const fa = firmas(a);
  const fb = firmas(b);
  const tipos = new Set([...fa.keys(), ...fb.keys()]);
  let n = 0;
  for (const tipo of tipos) {
    const va = fa.get(tipo);
    const vb = fb.get(tipo);
    if (va === undefined || vb === undefined) {
      n += 1;
      continue;
    }
    if (va !== vb) n += 1;
  }
  return n;
}

/**
 * Convierte una plantilla en el `Preset` que ya entienden `planSections` y
 * `draftSite`.
 *
 * POR QUÉ SE CONVIERTE Y NO SE CAMBIA EL CONTRATO: el renderer, el editor y los
 * sitios ya publicados trabajan con `Preset`. Una plantilla es un preset con
 * tres cosas más: procedencia (`plantilla`), secciones cerradas (`final: true`)
 * y keywords. Así el camino nuevo no duplica el borrador ni el documento.
 *
 * `final: true` es lo que impide que el planificador complete la página con
 * secciones que la base no declara. El cierre (hero, contacto, CTA) se sigue
 * garantizando: eso es contrato del producto, no composición.
 */
export function presetDePlantilla(plantilla: Plantilla): Preset {
  return {
    id: plantilla.id,
    name: plantilla.name,
    summary: plantilla.summary,
    keywords: [...plantilla.keywords],
    colors: { ...plantilla.colors },
    typography: { ...plantilla.typography },
    spacing: { ...plantilla.spacing },
    radius: plantilla.radius,
    dials: { ...plantilla.dials },
    sections: plantilla.sections.map((s) => (s.variant === undefined ? { type: s.type } : { type: s.type, variant: s.variant })),
    final: true,
    plantilla: { baseId: plantilla.baseId, tonoId: plantilla.tonoId },
  };
}

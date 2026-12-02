// DIRECCIÓN DE ARTE de un sitio (T-040a).
//
// POR QUÉ EXISTE: hasta hoy había UNA hoja de estilos para todos los clientes,
// parametrizada por seis perillas (tres colores, un radio, dos espaciados y una
// familia tipográfica). Por eso todos los sitios publicados parecían hermanos y
// ninguno alcanzaba el nivel de las referencias del operador: la hoja está bien
// escrita, pero seis números no describen una dirección de arte.
//
// QUÉ ES ESTO Y QUÉ NO ES:
//   - ES un paquete coherente de decisiones tipadas: escala tipográfica, rampa
//     de neutros con sus reglas de mezcla, escala de espaciado con densidad,
//     forma, detalle y nivel de movimiento.
//   - NO es CSS libre. Aquí solo hay números, enums y un nombre corto. Quien
//     escribe la hoja es `packages/renderer/src/theme-css.ts`, y sigue siendo el
//     único: la dirección elige y numera, no inyecta cadenas.
//
// DETERMINISTA, COMO `reparto_por_sitio`: misma entrada (sector, tono, paleta,
// palabras del estilo, `siteId`) → misma dirección, sin azar, sin reloj y sin
// estado en memoria. Un contador no sobrevive a un reinicio y el orden de llegada
// no se repite entre procesos; un hash sí.
//
// LO QUE NO HACE: no cambia la tipografía del tono (`cambiar_tipografia` está en
// el `noPuede` de `POLITICA_ADAPTACION`) ni sube el movimiento por encima del
// tono (`bajar_motion` solo baja). La familia que recibe se copia tal cual: la
// dirección decide la ESCALA y el TRATO, no la letra.

import { createHash } from "node:crypto";

import { contrastRatio } from "@webdesign/linter";
import type { DensidadArte, DireccionArte, MediosDireccion, MotivoDireccion } from "@webdesign/site-schema";

import type { Sector } from "./sector.js";
import { MIN_ACCENT_VS_INK, MIN_CONTRAST, ensureContrast } from "./theme.js";

export type { DireccionArte } from "@webdesign/site-schema";
export type { MediosDireccion } from "@webdesign/site-schema";

/**
 * Una dirección del catálogo, como DATO. No lleva `nombre` de más ni prosa: lo
 * que no se puede comprobar en una prueba no entra aquí.
 *
 * El `clamp()`, el `margen` y el `ritmo` no están escritos: se derivan de
 * `basePx`/`razon` y de `densidad` × el espaciado del tono. Escribirlos a mano
 * permitiría una escala no monótona o un ritmo que no case con su densidad.
 */
export interface BaseDireccionArte {
  id: string;
  nombre: string;
  /** Palabras del estilo que piden esta dirección (label + keywords). */
  afin: RegExp;
  /** Tonos con los que encaja. Sin lista, vale en todos. */
  tonos?: readonly string[];
  tipografia: {
    basePx: number;
    razon: number;
    pesos: { h1: number; h2: number; h3: number; cuerpo: number };
    tracking: { h1: number; h2: number; h3: number };
    medidaCh: number;
    interlineado: number;
  };
  color: {
    /** Cómo se construye el croma de esta dirección (ver `construirPaleta`). */
    estrategia: EstrategiaColor;
    mezclas: { superficie: number; filete: number; fileteFuerte: number; textoSuave: number };
  };
  espaciado: { densidad: DensidadArte; escala: number[] };
  forma: { radio: DireccionArte["forma"]["radio"]; radioTarjetaPx: number; radioFotoPx: number; sombra: DireccionArte["forma"]["sombra"]; filete: DireccionArte["forma"]["filete"] };
  detalle: { eyebrow: DireccionArte["detalle"]["eyebrow"]; hero: DireccionArte["detalle"]["hero"] };
  /** Nivel máximo que la dirección pide. El tono manda y solo puede recortarlo. */
  movimiento: { nivel: 0 | 1 | 2 };
}

/**
 * Texto sin acentos y en minúsculas, para que `warm` case con «Warm», `cafetería`
 * con `cafeteria` y `Serif` con `serif`.
 */
function normalizar(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// --- SISTEMA DE COLOR DE LA DIRECCIÓN (T-040a, enmienda del Arquitecto) ------
//
// POR QUÉ YA NO SALE DEL CATÁLOGO: de los 194 productos de
// `design-intelligence.json`, ninguno es de negocio local (son SaaS, fintech y
// agencias). Para un cliente real `productForBrief` no resuelve, `themeTrace`
// cae al respaldo por sector y el espacio de diseño se queda en SIETE paletas:
// eso es lo que el operador ve como «ni los colores cambian».
//
// QUÉ HACE AHORA: el color se CONSTRUYE. Una familia de tono (hue), una
// estrategia de croma y una rampa de neutros TEÑIDA (el gris puro es el color
// más delator de un generador). El hue sale de las palabras del brief; el sector
// es solo la preferencia de partida; `siteId` desempata de forma estable. Si el
// producto del catálogo resuelve (o hay tono de plantilla), su acento aporta el
// tono de partida como SEMILLA y se queda en la traza — nunca es la fuente.
//
// LOS GUARDARRAÍLES MANDAN: `ensureContrast` es la última palabra (4.5:1 en
// texto sobre fondo) y `MIN_ACCENT_VS_INK` impide que el acento se confunda con
// la tinta. Nada de esto lo decide el modelo.

/** Las cuatro formas de usar el croma. */
export type EstrategiaColor = "sobria" | "terrosa" | "viva" | "profunda";

/**
 * Una familia de tono: nombre legible (va al log y a la cabecera del CSS), hue y
 * croma de partida. Ninguna cae en la banda violeta/índigo (235–295°) que el
 * cinturón anti-ia marca como tic de generador.
 */
export interface FamiliaDeTono {
  id: string;
  nombre: string;
  hue: number;
  croma: number;
}

export const FAMILIAS_DE_TONO: readonly FamiliaDeTono[] = [
  { id: "teja", nombre: "Teja tostada", hue: 18, croma: 0.42 },
  { id: "terracota", nombre: "Terracota", hue: 12, croma: 0.45 },
  { id: "madera", nombre: "Madera de nogal", hue: 28, croma: 0.38 },
  { id: "mostaza", nombre: "Mostaza vieja", hue: 44, croma: 0.5 },
  { id: "oliva", nombre: "Verde oliva", hue: 78, croma: 0.32 },
  { id: "salvia", nombre: "Verde salvia", hue: 140, croma: 0.22 },
  { id: "botella", nombre: "Verde botella", hue: 162, croma: 0.4 },
  { id: "cian", nombre: "Cian clínico", hue: 188, croma: 0.42 },
  { id: "cielo", nombre: "Azul cielo", hue: 200, croma: 0.4 },
  { id: "acero", nombre: "Azul acero", hue: 206, croma: 0.32 },
  { id: "tinta", nombre: "Azul tinta", hue: 216, croma: 0.46 },
  { id: "ciruela", nombre: "Ciruela", hue: 318, croma: 0.3 },
  { id: "rosa", nombre: "Rosa empolvado", hue: 344, croma: 0.28 },
  { id: "cobre", nombre: "Cobre", hue: 24, croma: 0.52 },
];

/**
 * Palabra del brief → familia de tono. Es el escalón que hace que dos negocios
 * del mismo sector (una cafetería y una floristería) no compartan paleta.
 * Las palabras van sin acentos: `normalizar` quita las tildes antes de buscar.
 */
const FAMILIA_POR_PALABRA: ReadonlyArray<readonly [RegExp, string]> = [
  [/cafeter|bar\b|cafe\b|tostad|panader|obrador|pasteler|reposter/, "teja"],
  [/restaurant|asador|tapas|pizzer|marisquer|meson|bodega|taberna|cocina/, "terracota"],
  [/carpinter|muebl|madera|nogal|restauracion de muebles/, "madera"],
  [/cervecer|cerveza|birra|cerveceria/, "mostaza"],
  [/florister|flor|jardin|vivero|planta|paisajis/, "salvia"],
  [/herbol|dietetic|natural|eco\b|organico|vegano/, "oliva"],
  [/veterinar|mascota|animal|clinica veterinaria/, "botella"],
  [/dentist|dental|odontolog|clinic|medic|fisioterap|podolog|optica|farmac/, "cian"],
  [/peluquer|barber|estetic|manicur|depilac|spa\b|masaje|belleza/, "rosa"],
  [/modist|costur|sastrer|textil|boutique|tienda de ropa/, "ciruela"],
  [/fontaner|electricis|reformas|obra\b|albanil|cerrajer|climatizacion/, "acero"],
  [/abogad|despacho|asesor|gestor|notari|contab|auditor|consultor/, "tinta"],
  [/gimnasio|entrenad|fitness|crossfit|yoga|pilates|deport/, "cobre"],
  [/inmobiliar|arquitect|interioris|decorac/, "madera"],
  [/informatic|software|datos|tecnolog|digital|sistemas/, "tinta"],
];

/**
 * Preferencia de partida por sector. NO es la fuente: es lo que se usa cuando el
 * brief no dice nada que permita elegir familia.
 */
const FAMILIA_POR_SECTOR: Readonly<Record<Sector, string>> = {
  despacho: "tinta",
  salud: "cian",
  belleza: "rosa",
  hosteleria: "terracota",
  comercio: "mostaza",
  taller: "acero",
  neutro: "salvia",
};

/** HSL → `#rrggbb`. Sin dependencias: son cuatro líneas de aritmética. */
function hslAHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((((h % 360) + 360) % 360) / 60);
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return "#" + [r1!, g1!, b1!].map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, "0")).join("");
}

/** Mezcla lineal en sRGB: la misma que `color-mix(in srgb, a P%, b)`. */
function mezclar(a: string, b: string, t: number): string {
  const canales = (c: string): number[] => {
    const h = c.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const [ca, cb] = [canales(a), canales(b)];
  return (
    "#" +
    [0, 1, 2]
      .map((i) => Math.round(ca[i]! * t + cb[i]! * (1 - t)).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** Entero estable a partir de un texto (para desempatar sin azar). */
function hashDe(texto: string): number {
  return parseInt(createHash("sha256").update(texto).digest("hex").slice(0, 8), 16);
}

/**
 * La paleta que se pinta, construida desde la familia y la estrategia.
 *
 * Los neutros llevan tinte de la familia: `ground` y `ink` comparten hue con el
 * acento, y por eso el conjunto se lee como una decisión y no como un azul de
 * fábrica sobre gris. La saturación de los neutros se queda por debajo de 0.25,
 * que es el umbral con el que `esCromatico` (lint-visual) deja de contar un
 * color como acento: un sitio tiene UN acento y el papel no compite con él.
 */
export function construirPaleta(entrada: {
  familia: FamiliaDeTono;
  estrategia: EstrategiaColor;
  /** Desplazamiento estable de hue/croma por sitio, en grados y factor. */
  desvioHue: number;
  factorCroma: number;
}): { ground: string; ink: string; accent: string; superficie: string } {
  const { familia, estrategia, desvioHue, factorCroma } = entrada;
  const hue = (familia.hue + desvioHue + 360) % 360;
  const croma = Math.min(0.72, Math.max(0.16, familia.croma * factorCroma));

  // Los tres planes de croma. El fondo profundo es el único oscuro, y su tinta
  // es clara: `esCromatico` no cuenta ninguno de los dos como acento (fuera de
  // la banda 0.12–0.88 de luminosidad).
  const plan =
    estrategia === "profunda"
      ? { sGround: 0.16, lGround: 0.07, sInk: 0.12, lInk: 0.93, lAccent: 0.62, cromaAccent: croma * 0.95 }
      : estrategia === "viva"
        ? { sGround: 0.14, lGround: 0.955, sInk: 0.2, lInk: 0.12, lAccent: 0.4, cromaAccent: croma }
        : estrategia === "terrosa"
          ? { sGround: 0.2, lGround: 0.94, sInk: 0.18, lInk: 0.16, lAccent: 0.34, cromaAccent: croma * 0.92 }
          : { sGround: 0.08, lGround: 0.96, sInk: 0.14, lInk: 0.14, lAccent: 0.38, cromaAccent: croma * 0.8 };

  const ground = hslAHex(hue, plan.sGround, plan.lGround);
  const inkBruto = hslAHex(hue, plan.sInk, plan.lInk);
  let accentBruto = hslAHex(hue, plan.cromaAccent, plan.lAccent);

  // EL ACENTO NO SE CONFUNDE CON LA TINTA (MIN_ACCENT_VS_INK) ni con el fondo
  // (AA). Se mueve la luminosidad del acento, en pasos del 2 %, hasta que las
  // dos cosas se cumplen: el hue no se toca, así que el sitio sigue teniendo su
  // color y no uno inventado.
  // Un croma mínimo del 30 %: por debajo, `esCromatico` no cuenta el acento como
  // acento y el sitio se queda sin color (dos neutros y nada más).
  const cromaAcento = Math.min(0.7, Math.max(0.3, plan.cromaAccent));
  const objetivo = plan.lAccent < 0.5 ? -1 : 1;
  for (let paso = 0; paso <= 30; paso += 1) {
    const l = Math.min(0.86, Math.max(0.16, plan.lAccent + objetivo * paso * 0.02));
    accentBruto = hslAHex(hue, cromaAcento, l);
    const lejosDeTinta = contrastRatio(accentBruto, inkBruto) >= MIN_ACCENT_VS_INK;
    if (lejosDeTinta && contrastRatio(accentBruto, ground) >= MIN_CONTRAST) break;
  }

  // `ensureContrast` es la última palabra: si una familia concreta no llega a
  // AA sobre su propio papel, se corrige aquí y no se pregunta.
  const ink = ensureContrast(inkBruto, ground, MIN_CONTRAST).color;
  const accent = ensureContrast(accentBruto, ground, MIN_CONTRAST).color;
  // Superficie elevada: el papel un paso hacia la tinta. No es una tarjeta gris:
  // hereda el tinte de la familia.
  let superficie = mezclar(ink, ground, 0.05);
  for (let i = 0; i < 10 && contrastRatio(ink, superficie) < MIN_CONTRAST; i += 1) {
    superficie = mezclar(ink, ground, 0.05 - i * 0.005);
  }
  return { ground, ink, accent, superficie };
}

/** Familia de tono que piden las palabras del brief, si alguna la pide. */
export function familiaPorPalabras(texto: string): FamiliaDeTono | undefined {
  const limpio = normalizar(texto);
  if (limpio.trim() === "") return undefined;
  for (const [patron, id] of FAMILIA_POR_PALABRA) {
    if (patron.test(limpio)) return FAMILIAS_DE_TONO.find((f) => f.id === id);
  }
  return undefined;
}

/**
 * Familia más próxima a un color de semilla, por distancia circular de hue.
 *
 * La semilla (el acento del producto del catálogo o del tono) no se copia: se
 * busca a qué familia se parece y se sigue desde ahí. Así un producto que SÍ
 * resuelve conserva el aire de su paleta sin arrastrar siete colores fijos.
 */
export function familiaPorSemilla(hex: string): FamiliaDeTono | undefined {
  const h = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (h === null) return undefined;
  const n = parseInt(h[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r!, g!, b!);
  const min = Math.min(r!, g!, b!);
  const d = max - min;
  // Gris: no hay hue que seguir, que decida el sector.
  if (d < 0.06) return undefined;
  let hue: number;
  if (max === r) hue = ((g! - b!) / d) % 6;
  else if (max === g) hue = (b! - r!) / d + 2;
  else hue = (r! - g!) / d + 4;
  hue = (hue * 60 + 360) % 360;
  let mejor = FAMILIAS_DE_TONO[0]!;
  let mejorDist = 361;
  for (const f of FAMILIAS_DE_TONO) {
    const dist = Math.min(Math.abs(f.hue - hue), 360 - Math.abs(f.hue - hue));
    if (dist < mejorDist) {
      mejor = f;
      mejorDist = dist;
    }
  }
  return mejor;
}

/** La preferencia del sector, que solo se usa si el brief no dice nada. */
export function familiaPorSector(sector: Sector | undefined): FamiliaDeTono {
  const id = FAMILIA_POR_SECTOR[sector ?? "neutro"];
  return FAMILIAS_DE_TONO.find((f) => f.id === id)!;
}

/**
 * LAS SEIS DIRECCIONES.
 *
 * Son paquetes cerrados, no perillas: cada una trae su escala, su trato del
 * color, su densidad y su forma, y todas ellas son coherentes entre sí. Dos
 * direcciones no pueden ser la misma decisión con otro nombre, y eso lo comprueba
 * `direccion-arte.test.mjs`.
 *
 * Criterio tipográfico: la razón de escala sube cuando la dirección quiere
 * contraste de cartel (rotunda 1.34) y baja cuando quiere densidad de panel
 * (técnica 1.14). El `clamp()` del h1 sale de `basePx × razon³`, así que la
 * escala es monótona por construcción: cuerpo < h3 < h2 < h1 mínimo ≤ máximo.
 *
 * Criterio de color: `textoSuave` nunca baja del 72 % de tinta (por debajo,
 * ninguna paleta del catálogo llega a 4.5:1) y `fileteFuerte` nunca baja del
 * 55 %, que es el mínimo medido para 3:1 en los doce temas. Las dos cosas las
 * vuelve a exigir la prueba sobre los colores reales, no sobre estos números.
 */
export const DIRECCIONES_ARTE: readonly BaseDireccionArte[] = [
  {
    // Serif de lectura, medida corta y aire: la dirección de una revista.
    id: "editorial-medida",
    nombre: "Editorial medida",
    afin: /editorial|magazine|drop cap|pull quote|broadsheet|academia|scholarly|austere|serif/,
    tipografia: { basePx: 18, razon: 1.25, pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 }, tracking: { h1: -0.02, h2: -0.015, h3: -0.005 }, medidaCh: 62, interlineado: 1.62 },
    color: { estrategia: "sobria", mezclas: { superficie: 3, filete: 14, fileteFuerte: 55, textoSuave: 82 } },
    espaciado: { densidad: "amplia", escala: [4, 8, 16, 24, 40, 64] },
    forma: { radio: "rounded", radioTarjetaPx: 10, radioFotoPx: 8, sombra: "ninguna", filete: "fino" },
    detalle: { eyebrow: "versalitas", hero: "band" },
    movimiento: { nivel: 1 },
  },
  {
    // Retícula suiza: cuerpo pequeño, escala corta, medida larga y filetes
    // gruesos. El sitio se lee como un informe, no como un folleto.
    id: "suizo-denso",
    nombre: "Suizo denso",
    afin: /swiss|dense|dashboard|data-?dense|monitoring|analytics|brutal|monochrome/,
    tipografia: { basePx: 16, razon: 1.16, pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 450 }, tracking: { h1: -0.03, h2: -0.02, h3: -0.01 }, medidaCh: 68, interlineado: 1.5 },
    color: { estrategia: "sobria", mezclas: { superficie: 2, filete: 18, fileteFuerte: 62, textoSuave: 78 } },
    espaciado: { densidad: "compacta", escala: [4, 8, 12, 16, 24, 32, 48] },
    forma: { radio: "square", radioTarjetaPx: 0, radioFotoPx: 0, sombra: "ninguna", filete: "grueso" },
    detalle: { eyebrow: "mayusculas", hero: "graphic" },
    movimiento: { nivel: 0 },
  },
  {
    // Hostelería y bienestar: cuerpo grande, escala amplia y aire entre bloques.
    id: "calido-amplio",
    nombre: "Cálido amplio",
    afin: /warm|organic|earthy|wellness|nature|handmade|cozy|biophilic|terracotta|wood|sand|clay/,
    tipografia: { basePx: 19, razon: 1.28, pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 }, tracking: { h1: -0.015, h2: -0.01, h3: 0 }, medidaCh: 56, interlineado: 1.7 },
    color: { estrategia: "terrosa", mezclas: { superficie: 5, filete: 16, fileteFuerte: 58, textoSuave: 84 } },
    espaciado: { densidad: "amplia", escala: [8, 12, 20, 32, 48, 72, 104] },
    forma: { radio: "rounded", radioTarjetaPx: 12, radioFotoPx: 12, sombra: "suave", filete: "fino" },
    detalle: { eyebrow: "versalitas", hero: "image" },
    movimiento: { nivel: 1 },
  },
  {
    // Cartel: contraste máximo de escala, titular a sangre y filete grueso.
    id: "rotunda-cartel",
    nombre: "Rotunda de cartel",
    afin: /bold|playful|maximalism|chaos|y2k|neon|poster|loud|neubrutalism|brutalism|kinetic|toy/,
    tipografia: { basePx: 18, razon: 1.34, pesos: { h1: 800, h2: 750, h3: 700, cuerpo: 450 }, tracking: { h1: -0.04, h2: -0.03, h3: -0.015 }, medidaCh: 46, interlineado: 1.5 },
    color: { estrategia: "viva", mezclas: { superficie: 6, filete: 20, fileteFuerte: 60, textoSuave: 76 } },
    espaciado: { densidad: "normal", escala: [4, 8, 16, 28, 44, 68] },
    forma: { radio: "pill", radioTarjetaPx: 12, radioFotoPx: 4, sombra: "marcada", filete: "grueso" },
    detalle: { eyebrow: "mayusculas", hero: "full" },
    movimiento: { nivel: 2 },
  },
  {
    // Despacho y administración: sin adornos, sin movimiento y con filete doble
    // (el filete es la única forma que se permite).
    id: "clasica-institucional",
    nombre: "Clásica institucional",
    afin: /trust|authority|legal|law|enterprise|professional|corporate|b2b|executive|compliance/,
    tipografia: { basePx: 17, razon: 1.2, pesos: { h1: 700, h2: 700, h3: 650, cuerpo: 400 }, tracking: { h1: -0.01, h2: 0, h3: 0.005 }, medidaCh: 66, interlineado: 1.58 },
    color: { estrategia: "sobria", mezclas: { superficie: 3, filete: 22, fileteFuerte: 64, textoSuave: 86 } },
    espaciado: { densidad: "normal", escala: [6, 10, 16, 26, 40, 60, 88] },
    forma: { radio: "square", radioTarjetaPx: 0, radioFotoPx: 2, sombra: "ninguna", filete: "fino" },
    detalle: { eyebrow: "ninguno", hero: "offset" },
    movimiento: { nivel: 0 },
  },
  {
    // Panel técnico: cuerpo mínimo legible, medida larga, esquina recta y
    // titular centrado. Nada de adornos.
    id: "tecnica-terminal",
    nombre: "Técnica de terminal",
    afin: /cli\b|hud|cyberpunk|pixel|e-ink|terminal|technical|monospace/,
    tipografia: { basePx: 15, razon: 1.14, pesos: { h1: 700, h2: 650, h3: 600, cuerpo: 400 }, tracking: { h1: -0.02, h2: -0.01, h3: 0 }, medidaCh: 74, interlineado: 1.55 },
    color: { estrategia: "profunda", mezclas: { superficie: 4, filete: 20, fileteFuerte: 66, textoSuave: 80 } },
    espaciado: { densidad: "compacta", escala: [4, 8, 12, 18, 28, 40, 56] },
    forma: { radio: "square", radioTarjetaPx: 0, radioFotoPx: 0, sombra: "ninguna", filete: "fino" },
    detalle: { eyebrow: "mayusculas", hero: "center" },
    movimiento: { nivel: 1 },
  },
];

/** Entrada de la elección. Todo lo que decide y nada más. */
export interface EntradaDireccion {
  sector?: Sector | undefined;
  /** `siteId` del sitio. Es lo que reparte cuando el vocabulario no decide. */
  siteId?: string | undefined;
  /** Id del tono de la plantilla, si el sitio salió de una. */
  tono?: string | undefined;
  /** Familia del tema. Se copia: la dirección NO cambia la tipografía del tono. */
  familia: string;
  /** Palabras del estilo del catálogo (label + keywords), para el escalón 1. */
  estilo?: string | undefined;
  /**
   * Palabras del BRIEF del dueño (tipo de negocio, servicio, descripción). Es la
   * fuente del color: el catálogo no tiene negocios locales y por eso su paleta
   * no puede serlo.
   */
  palabrasDelBrief?: string | undefined;
  /**
   * Semilla OPCIONAL del catálogo: el acento del producto (si resolvió) o del
   * tono. Aporta el tono de partida, nunca el resultado: la dirección construye
   * su paleta y la semilla solo inclina el hue.
   */
  semilla?: { accent: string } | undefined;
  /** Espaciado del tono. La densidad lo modula; no lo sustituye. */
  espaciadoBase: { margin: number; sectionGap: number };
  /** Dial de movimiento del tono (0–10). La dirección nunca lo sube. */
  movimientoDelTono: number;
  /**
   * Fija una dirección del catálogo por su id. Es para pruebas y diagnóstico
   * (`encaje_por_sector` deja de aplicar); el agente nunca lo pasa.
   */
  forzar?: string | undefined;
}

/** Las tres densidades, en orden. El índice es el multiplicador de la tabla. */
const FACTOR_DENSIDAD: Record<DensidadArte, number> = { compacta: 0.85, normal: 1, amplia: 1.18 };

/** Tramo del dial de movimiento: 0 nada, 1 revelado y hover, 2 además carrusel. */
export function tramoDeMovimiento(motion: number): 0 | 1 | 2 {
  if (!Number.isFinite(motion) || motion <= 1) return 0;
  return motion >= 6 ? 2 : 1;
}

/** Redondeo a dos decimales, que es lo máximo que se escribe en la hoja. */
function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

// --- MEDIOS DE LA DIRECCIÓN (T-043a fase 4) --------------------------------
//
// POR QUÉ VIVE AQUÍ Y NO EN LA PLANTILLA: hasta esta fase la variante de la foto
// suelta, el modo de la galería y la proporción de las fotos los elegía la
// plantilla o el documento. La dirección ya decide tipografía, color, forma y
// movimiento; si no decide la composición de las imágenes, la mitad visual del
// sitio queda fuera de su criterio y dos sitios con la misma dirección pueden
// pintar las fotos de formas opuestas.
//
// SIN AZAR, como el resto: son cuatro reglas sobre datos que la dirección ya
// tiene (el hero que pide, su estrategia de color, el tono y el sector). Misma
// entrada → mismos medios, y no hay `siteId` aquí: dos negocios con la misma
// dirección y el mismo tono deben componer las fotos igual.

/** Tonos que NO admiten media fuerte: sobrio no se mueve, lujo no grita. */
const TONOS_SIN_MEDIA_FUERTE: ReadonlySet<string> = new Set(["sobrio", "lujo"]);
/** Sectores donde una foto a sangre es una promesa que el negocio no hace. */
const SECTORES_SIN_MEDIA_FUERTE: ReadonlySet<Sector> = new Set<Sector>(["despacho", "salud"]);
/** Sectores que viven de enseñar trabajo: la galería se abre a mosaico. */
const SECTORES_CON_APETITO_DE_FOTO: ReadonlySet<Sector> = new Set<Sector>(["belleza", "hosteleria", "comercio", "taller"]);

/** Entrada de la derivación de medios. Solo lo que decide. */
export interface EntradaMedios {
  /** La dirección elegida del catálogo: su hero y su estrategia de color. */
  base: BaseDireccionArte;
  /** Id del tono de la plantilla, si el sitio salió de una. */
  tono?: string | undefined;
  sector?: Sector | undefined;
  /** Nivel de movimiento YA recortado por el tono (0–2), no el que pide la base. */
  nivel: 0 | 1 | 2;
}

/**
 * Los medios que pide una dirección, en el orden en que se decide.
 *
 *   1. El HERO de la dirección fija el trato de la foto suelta: `full` e `image`
 *      piden sangre, `band` pide máscara y el resto no pide variante.
 *   2. La ESTRATEGIA DE COLOR solo puede rebajar: una dirección sobria no pide
 *      sangre (sería un gesto de cartel en un sitio medido) y la de fondo
 *      profundo no pide foto grande.
 *   3. El SECTOR puede abrir la galería a mosaico, nunca cerrar una foto a sangre
 *      que la dirección ya pidió.
 *   4. El TONO manda, igual que con el movimiento: puede bajar todo lo anterior,
 *      nunca subirlo. Un tono sobrio no sale a sangre ni se lleva vídeo.
 *
 * El vídeo es movimiento, así que solo se pide donde la dirección llegó a nivel
 * 1: una dirección quieta con vídeo en bucle se contradiría.
 */
export function mediosDeDireccion({ base, tono, sector, nivel }: EntradaMedios): MediosDireccion {
  // 1. El trato de la foto, por el hero que la dirección ya prefiere.
  let imagen: MediosDireccion["imagen"] =
    base.detalle.hero === "full" || base.detalle.hero === "image"
      ? "sangre"
      : base.detalle.hero === "band"
        ? "mascara"
        : "ninguna";

  // 2. El color rebaja el gesto: sobria → máscara; fondo profundo → ninguna.
  if (imagen === "sangre" && base.color.estrategia === "sobria") imagen = "mascara";
  if (imagen === "sangre" && base.color.estrategia === "profunda") imagen = "ninguna";

  // 3. Galería: mosaico donde la foto ya pesa, y también donde el sector vive de
  //    enseñar trabajo. `ninguna` no abre mosaico: no hay foto que repartir.
  let galeria: MediosDireccion["galeria"] = imagen === "sangre" ? "mosaico" : "regular";
  if (galeria === "regular" && imagen !== "ninguna" && SECTORES_CON_APETITO_DE_FOTO.has(sector ?? "neutro")) {
    galeria = "mosaico";
  }

  // 4. El tono veta (misma regla que `bajar_motion`), y hay sectores que vetan
  //    por su cuenta: un despacho con foto a sangre promete otra cosa.
  const vetoDeTono = tono !== undefined && TONOS_SIN_MEDIA_FUERTE.has(tono);
  const vetoDeSector = SECTORES_SIN_MEDIA_FUERTE.has(sector ?? "neutro");
  if (vetoDeTono || vetoDeSector) {
    if (imagen === "sangre") imagen = "mascara";
    galeria = "regular";
  }

  // El vídeo es movimiento: solo con nivel ≥ 1 y con la foto ya a sangre, que es
  // el único sitio donde la dirección pide ese gesto.
  const video = imagen === "sangre" && nivel >= 1 && !vetoDeTono && !vetoDeSector;

  // La proporción dominante sigue al trato, para que el bloque y la foto suelta
  // no cuenten dos historias: sangre → apaisada, máscara → retrato, ninguna →
  // cuadrada (la foto acotada de siempre).
  const proporcion: MediosDireccion["proporcion"] =
    imagen === "sangre" ? "apaisada" : imagen === "mascara" ? "retrato" : "cuadrada";

  return { imagen, video, galeria, proporcion };
}

/**
 * Reparto determinista por sitio, igual que `plantillaPorSitio`: `sha256(siteId)`
 * en entero, módulo el número de candidatas. Mismo sitio → misma dirección al
 * regenerar; dos sitios distintos → dos direcciones distintas con alta
 * probabilidad.
 */
function direccionPorSitio(siteId: string, candidatas: readonly BaseDireccionArte[]): BaseDireccionArte | undefined {
  if (siteId === "") return undefined;
  const n = parseInt(createHash("sha256").update(siteId).digest("hex").slice(0, 8), 16);
  return candidatas[n % candidatas.length];
}

/**
 * Elige la dirección y la devuelve ya completa (con `clamp()`, espaciado y
 * nivel de movimiento resueltos).
 *
 * Los escalones, en orden, y por qué:
 *   1. `forzar`: lo pide la prueba o el diagnóstico. Manda sobre todo.
 *   2. Las palabras del estilo. Es el escalón que hace que dos negocios del
 *      mismo tono con estilos distintos no acaben iguales.
 *   3. El reparto por `siteId` entre las compatibles con el tono.
 *   4. La primera del catálogo (sin sitio, sin tono y sin vocabulario).
 */
export function elegirDireccion(entrada: EntradaDireccion): DireccionArte {
  const { siteId, tono, familia, estilo, espaciadoBase, movimientoDelTono, forzar } = entrada;
  const todas = DIRECCIONES_ARTE;
  // Las compatibles con el tono, en el orden del catálogo (orden estable: es
  // parte del contrato de determinismo, no un detalle de implementación).
  const candidatas = tono === undefined ? todas : todas.filter((d) => d.tonos === undefined || d.tonos.includes(tono));
  const lista = candidatas.length > 0 ? candidatas : todas;

  let base: BaseDireccionArte | undefined;
  let motivo: MotivoDireccion = "encaje_por_sector";
  const pedida = forzar === undefined ? undefined : todas.find((d) => d.id === forzar);
  if (pedida !== undefined) {
    base = pedida;
    motivo = "forzada";
  }
  if (base === undefined) {
    const texto = normalizar(estilo ?? "");
    base = texto === "" ? undefined : lista.find((d) => d.afin.test(texto));
    if (base !== undefined) motivo = "palabras_clave";
  }
  if (base === undefined) {
    base = siteId === undefined ? undefined : direccionPorSitio(siteId, lista);
    if (base !== undefined) motivo = "reparto_por_sitio";
  }
  if (base === undefined) base = lista[0]!;

  const t = base.tipografia;
  // `clamp()` derivado de la escala: el h1 es `basePx × razon³` y el máximo un
  // 50 % por encima del mínimo. Así el mínimo siempre supera al h2 y la escala
  // no puede quedar desordenada por un número escrito a mano.
  const h1MinPx = t.basePx * t.razon ** 3;
  const minRem = r2(h1MinPx / 16);
  const maxRem = r2(minRem * 1.5);
  const vw = r2(minRem * 1.9);

  // --- color: se CONSTRUYE (enmienda del Arquitecto) ------------------------
  //
  // Orden de la fuente del hue, y por qué: 1) lo que dijo el dueño; 2) la semilla
  // del catálogo (producto que resolvió o tono), si la hay; 3) el sector, que es
  // preferencia de partida y no fuente. `siteId` no elige hue: solo desempata con
  // un desvío estable de ±10° y un factor de croma, para que dos negocios iguales
  // del mismo barrio no salgan calcados.
  const familiaDeTono =
    familiaPorPalabras(entrada.palabrasDelBrief ?? "") ??
    (entrada.semilla === undefined ? undefined : familiaPorSemilla(entrada.semilla.accent)) ??
    familiaPorSector(entrada.sector);
  const hash = hashDe(siteId ?? "sin-sitio");
  const desvioHue = (hash % 21) - 10; // -10..10, estable
  const factorCroma = 0.92 + ((hash >>> 8) % 17) / 100; // 0.92..1.08
  const colores = construirPaleta({ familia: familiaDeTono, estrategia: base.color.estrategia, desvioHue, factorCroma });

  const factor = FACTOR_DENSIDAD[base.espaciado.densidad];
  const margen = Math.min(200, Math.max(40, Math.round(espaciadoBase.margin * factor)));
  const ritmo = Math.min(400, Math.max(48, Math.round(espaciadoBase.sectionGap * factor)));

  // El movimiento nunca sube del tono: es la regla `bajar_motion` de la política.
  const nivel = Math.min(base.movimiento.nivel, tramoDeMovimiento(movimientoDelTono)) as 0 | 1 | 2;

  // Los medios salen de la dirección YA elegida y del nivel que de verdad se va a
  // pintar: si el tono recortó el movimiento, el vídeo se cae con él.
  const medios = mediosDeDireccion({ base, tono, sector: entrada.sector, nivel });

  return {
    nombre: base.nombre,
    id: base.id,
    motivo,
    tipografia: {
      familia,
      basePx: t.basePx,
      razon: t.razon,
      clamp: { minRem, vw, maxRem },
      pesos: { ...t.pesos },
      tracking: { ...t.tracking },
      medidaCh: t.medidaCh,
      interlineado: t.interlineado,
    },
    color: {
      familia: familiaDeTono.nombre,
      tonoGrado: Math.round((familiaDeTono.hue + desvioHue + 360) % 360),
      estrategia: base.color.estrategia,
      colores,
      mezclas: { ...base.color.mezclas },
    },
    espaciado: { densidad: base.espaciado.densidad, escala: [...base.espaciado.escala], margen, ritmo },
    forma: { ...base.forma },
    detalle: { ...base.detalle },
    movimiento: { nivel },
    medios,
  };
}

/**
 * Cuerpo de la traza `design_art_direction`, igual que `trazaDePlantilla`.
 *
 * Ni un dato del dueño: el log de diseño se guarda y se comparte. Solo el id y
 * el nombre de la dirección, por qué se eligió y el `runId`.
 */
export interface TrazaDireccion {
  runId: string;
  direccionId: string;
  nombre: string;
  motivo: MotivoDireccion;
}

export function trazaDeDireccion(direccion: DireccionArte, runId: string): TrazaDireccion {
  return { runId, direccionId: direccion.id, nombre: direccion.nombre, motivo: direccion.motivo };
}

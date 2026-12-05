// Frase del cliente → sector. Sin modelos de lenguaje: palabras clave con límite
// de palabra, insensible a mayúsculas y a tildes.
import type { SectorId } from "./tipos.ts";

/** Minúsculas, sin tildes, espacios colapsados. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const CLAVES: { sector: SectorId; palabras: string[] }[] = [
  {
    sector: "belleza",
    palabras: ["belleza", "peluqueria", "estetica", "unas", "manicure", "barberia", "maquillaje"],
  },
  {
    sector: "clinica",
    palabras: ["clinica", "odontolog", "dental", "consultorio", "medic", "fisioterapia", "laboratorio"],
  },
  { sector: "bienestar", palabras: ["yoga", "pilates", "masaje", "spa", "bienestar", "meditacion"] },
  { sector: "taller", palabras: ["taller", "mecanic", "motos", "llantas", "automotriz", "carroceria"] },
  {
    sector: "obra",
    palabras: ["obra", "construccion", "remodelacion", "albanil", "carpinteria", "electricidad"],
  },
  {
    sector: "servicio-tecnico",
    palabras: ["servicio tecnico", "reparacion", "electrodomesticos", "aires acondicionados", "computadores"],
  },
  { sector: "cafeteria", palabras: ["cafeteria", "cafe", "barista", "espresso", "tostaduria"] },
  {
    sector: "restaurante",
    palabras: ["restaurante", "cocina", "almuerzos", "comida", "pizzeria", "asados"],
  },
  { sector: "panaderia", palabras: ["panaderia", "pan", "horno", "pasteleria", "reposteria"] },
  { sector: "artesania", palabras: ["artesania", "artesan", "ceramica", "tejido", "mochilas"] },
];

const OFICIOS: Record<SectorId, string> = {
  cafeteria: "cafetería",
  restaurante: "restaurante",
  panaderia: "panadería",
  artesania: "taller artesanal",
  taller: "taller",
  obra: "obra",
  "servicio-tecnico": "servicio técnico",
  belleza: "estudio de belleza",
  clinica: "consultorio",
  bienestar: "estudio de bienestar",
  "negocio-local": "negocio",
};

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function contiene(frase: string, palabra: string): boolean {
  return new RegExp(`\\b${escaparRegex(palabra)}`, "u").test(frase);
}

/** Primer sector cuyas palabras aparecen en la frase; si no hay, negocio local. */
export function detectarSector(frase: string): SectorId {
  const texto = normalizar(frase);
  for (const { sector, palabras } of CLAVES) {
    if (palabras.some((palabra) => contiene(texto, palabra))) {
      return sector;
    }
  }
  return "negocio-local";
}

export function oficioDe(sector: SectorId): string {
  return OFICIOS[sector];
}

/**
 * Oficios que comparten sector pero no se llaman igual. Una barbería y una
 * peluquería usan el banco de fotos, la dirección y la defensa de `belleza`,
 * pero nadie las llama «estudio de belleza»: el nombre va por la frase.
 */
const OFICIOS_PROPIOS: { oficio: string; palabras: string[] }[] = [
  { oficio: "barbería", palabras: ["barberia", "barbero", "barberos", "barbershop"] },
  { oficio: "peluquería", palabras: ["peluqueria", "peluquero", "peluquera", "corte de pelo"] },
];

/**
 * El oficio que se pinta para esta frase: el propio si la frase lo nombra
 * (barbería, peluquería) y si no el del sector. El sector no cambia.
 */
export function oficioDeFrase(frase: string): string {
  const texto = normalizar(frase);
  for (const { oficio, palabras } of OFICIOS_PROPIOS) {
    if (palabras.some((palabra) => contiene(texto, palabra))) return oficio;
  }
  return oficioDe(detectarSector(frase));
}

const CIUDADES: Record<string, string> = {
  barranquilla: "Barranquilla",
  bogota: "Bogotá",
  medellin: "Medellín",
  cali: "Cali",
  cartagena: "Cartagena",
  "santa marta": "Santa Marta",
  bucaramanga: "Bucaramanga",
  pereira: "Pereira",
  manizales: "Manizales",
  cucuta: "Cúcuta",
  ibague: "Ibagué",
  villavicencio: "Villavicencio",
  monteria: "Montería",
  sincelejo: "Sincelejo",
  valledupar: "Valledupar",
  riohacha: "Riohacha",
  pasto: "Pasto",
  neiva: "Neiva",
  armenia: "Armenia",
  popayan: "Popayán",
  tunja: "Tunja",
  quibdo: "Quibdó",
  yopal: "Yopal",
  "san andres": "San Andrés",
};

/**
 * La ciudad que se usa cuando la frase no nombra ninguna: el país, que no es una
 * ciudad. Sirve para que el nombre deducido («Barbería en Colombia») y el mapa
 * tengan algo, pero no es un dato que el cliente haya dicho.
 */
export const CIUDAD_SIN_NOMBRAR = "Colombia";

/** ¿Es el relleno de `ciudadDe` y no una ciudad que la frase nombrara? */
export function esCiudadGenerica(ciudad: string): boolean {
  return normalizar(ciudad) === normalizar(CIUDAD_SIN_NOMBRAR);
}

/** Ciudad colombiana nombrada en la frase; «Colombia» si no nombra ninguna. */
export function ciudadDe(frase: string): string {
  const texto = normalizar(frase);
  const nombres = Object.keys(CIUDADES).sort((a, b) => b.length - a.length);
  for (const nombre of nombres) {
    if (contiene(texto, nombre)) {
      return CIUDADES[nombre] ?? CIUDAD_SIN_NOMBRAR;
    }
  }
  return CIUDAD_SIN_NOMBRAR;
}

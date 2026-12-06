// Frase del cliente → sector. Sin modelos de lenguaje: palabras clave con límite
// de palabra, insensible a mayúsculas y a tildes.
import type { Arquetipo, SectorId } from "./tipos.ts";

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
  // Los ocho oficios con puerta que antes caían al cajón genérico. Van antes que los
  // sectores cuyas palabras los capturaban por accidente: «medicina veterinaria» caía
  // en `clinica` por «medic», y «colegio de abogados» caería en `educacion` por
  // «colegio». Ninguno tiene banco de fotos (`fotos.ts`): se pintan sin foto.
  { sector: "veterinaria", palabras: ["veterinari", "veterinaria", "veterinario"] },
  {
    sector: "salud-mental",
    palabras: ["psicolog", "psiquiatr", "psicoterapia", "salud mental", "terapia", "terapeuta"],
  },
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
  {
    sector: "despacho",
    palabras: ["abogad", "juridic", "jurista", "litigio", "notaria", "notarial", "derecho"],
  },
  {
    sector: "contaduria",
    palabras: ["contad", "contabl", "contabilid", "auditoria", "tributari", "revisor fiscal"],
  },
  {
    sector: "inmobiliaria",
    palabras: [
      "inmobiliaria",
      "inmueble",
      "bienes raices",
      "finca raiz",
      "venta de casas",
      "arriendo de casas",
      "arriendo de apartamentos",
    ],
  },
  {
    sector: "educacion",
    palabras: [
      "colegio",
      "escuela",
      "academia",
      "instituto",
      "universidad",
      "jardin infantil",
      "preescolar",
      "educacion",
      "clases particulares",
      "profesor",
      "profesora",
      "tutoria",
    ],
  },
  {
    sector: "hoteleria",
    palabras: ["hotel", "hostal", "hosteria", "posada", "alojamiento", "hospedaje", "motel"],
  },
  {
    sector: "tecnologia",
    palabras: [
      "agencia de software",
      "agencia digital",
      "software",
      "desarrollo web",
      "desarrollo de software",
      "startup",
      "tecnologia",
      "informatica",
      "programacion",
      "sistemas informaticos",
      "app movil",
      "aplicacion movil",
    ],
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
  despacho: "despacho de abogados",
  contaduria: "contaduría",
  inmobiliaria: "inmobiliaria",
  educacion: "academia",
  veterinaria: "veterinaria",
  hoteleria: "hotel",
  tecnologia: "agencia de software",
  "salud-mental": "consulta de psicología",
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
 * Palabras que ya nombran un bien o un servicio que se compra sin ir a ningún
 * sitio: una landing, una agencia, un curso, un programa. Ninguna es un oficio
 * con puerta, y por eso no están en `CLAVES`: «agencia» no es un sector, es una
 * forma de vender.
 */
const CLAVES_OFERTA: string[] = [
  "landing",
  "pagina web",
  "paginas web",
  "sitio web",
  "diseno web",
  "agencia",
  "saas",
  "software",
  "aplicacion",
  "app",
  "ecommerce",
  "tienda online",
  "marketing",
  "consultoria",
  "asesoria",
  "curso",
  "cursos",
  "mentoria",
  "coaching",
  "freelance",
  "servicios digitales",
  "vender servicios",
  "venta de servicios",
  "vender por internet",
  "vender online",
  "venta online",
];

/**
 * ¿La frase llega para vender algo que se compra sin ir, o para montar un negocio
 * con puerta? Se decide por intención y no por oficio: «una barbería» y «una
 * agencia» pueden vender lo mismo, pero solo una se visita.
 *
 * «Vende» a secas no basta: una panadería que vende pan es un negocio local. Lo
 * que decide es nombrar lo que se ofrece —un servicio, un curso, un producto
 * digital—, y por eso la lista son nombres y no verbos.
 */
export function detectarArquetipo(frase: string): Arquetipo {
  const texto = normalizar(frase);
  if (texto === "") return "local";
  return CLAVES_OFERTA.some((palabra) => contienePalabraEntera(texto, palabra))
    ? "oferta"
    : "local";
}

/** Como `contiene`, pero exigiendo el final de palabra: «app» no está en «aplicado». */
function contienePalabraEntera(frase: string, palabra: string): boolean {
  return new RegExp(`\\b${escaparRegex(palabra)}\\b`, "u").test(frase);
}

/**
 * Oficios que comparten sector pero no se llaman igual. Una barbería y una
 * peluquería usan el banco de fotos, la dirección y la defensa de `belleza`,
 * pero nadie las llama «estudio de belleza»: el nombre va por la frase.
 */
const OFICIOS_PROPIOS: { oficio: string; palabras: string[] }[] = [
  { oficio: "barbería", palabras: ["barberia", "barbero", "barberos", "barbershop"] },
  { oficio: "peluquería", palabras: ["peluqueria", "peluquero", "peluquera", "corte de pelo"] },
  { oficio: "colegio", palabras: ["colegio", "escuela", "liceo"] },
  { oficio: "jardín infantil", palabras: ["jardin infantil", "preescolar"] },
  { oficio: "universidad", palabras: ["universidad"] },
  { oficio: "psicología", palabras: ["psicolog", "psiquiatr", "psicoterapia"] },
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

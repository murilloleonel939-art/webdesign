// Direcciones de arte: la tabla de docs/ATELIER.md, literal.
// Una dirección es material (tipos, color, retícula, foto), no plantilla.
import type { Direccion, DireccionId, SectorId } from "./tipos.ts";

export const DIRECCIONES: Record<DireccionId, Direccion> = {
  tostado: {
    id: "tostado",
    etiqueta: "Tostado",
    usos: "café, comida, artesanía",
    papel: "#F6F1E8",
    tinta: "#16120F",
    acento: "#A24D22",
    display: { nombre: "Fraunces", respaldo: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif" },
    texto: { nombre: "Work Sans", respaldo: "'Helvetica Neue', Arial, sans-serif" },
    datos: { nombre: "IBM Plex Mono", respaldo: "ui-monospace, 'SFMono-Regular', Menlo, monospace" },
  },
  acero: {
    id: "acero",
    etiqueta: "Acero",
    usos: "taller, obra, servicio técnico",
    papel: "#0E0F11",
    tinta: "#ECEDEF",
    acento: "#C7F04A",
    display: { nombre: "Archivo", respaldo: "'Helvetica Neue', Arial, sans-serif" },
    texto: { nombre: "Work Sans", respaldo: "'Helvetica Neue', Arial, sans-serif" },
    datos: { nombre: "IBM Plex Mono", respaldo: "ui-monospace, 'SFMono-Regular', Menlo, monospace" },
  },
  sala: {
    id: "sala",
    etiqueta: "Sala",
    usos: "belleza, clínica, bienestar",
    papel: "#FBF9F6",
    tinta: "#1B1A18",
    acento: "#6E7F6A",
    display: { nombre: "Newsreader", respaldo: "Georgia, 'Times New Roman', serif" },
    texto: { nombre: "Work Sans", respaldo: "'Helvetica Neue', Arial, sans-serif" },
    datos: { nombre: "IBM Plex Mono", respaldo: "ui-monospace, 'SFMono-Regular', Menlo, monospace" },
  },
};

const POR_SECTOR: Record<SectorId, DireccionId> = {
  cafeteria: "tostado",
  restaurante: "tostado",
  panaderia: "tostado",
  artesania: "tostado",
  taller: "acero",
  obra: "acero",
  "servicio-tecnico": "acero",
  belleza: "sala",
  clinica: "sala",
  bienestar: "sala",
  // Oficios nuevos: sin banco de fotos propio, la dirección es la que aguanta la
  // portada tipográfica. Papel cálido para despacho, contaduría, inmobiliaria,
  // academia y hotel; acero para tecnología; sala para las dos que se leen como
  // consulta (veterinaria y salud mental).
  despacho: "tostado",
  contaduria: "tostado",
  inmobiliaria: "tostado",
  educacion: "tostado",
  hoteleria: "tostado",
  tecnologia: "acero",
  veterinaria: "sala",
  "salud-mental": "sala",
  "negocio-local": "tostado",
};

export function direccionPara(sector: SectorId): Direccion {
  return DIRECCIONES[POR_SECTOR[sector]];
}

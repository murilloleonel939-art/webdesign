// Datos del negocio: limpieza, enlaces y slug. Nada se inventa: lo que no llega
// queda vacío o en null, y el plan decide si la sección se pinta o se omite.
import { normalizar } from "./sectores.ts";
import type { DatosNegocio, EntradaNegocio } from "./tipos.ts";

/** 3002147788 / +57 300 214 7788 / (300) 214-7788 → «+573002147788». */
export function normalizarTelefono(telefono: string | null): string {
  if (telefono === null) return "";
  const digitos = telefono.replace(/\D/g, "");
  if (digitos.length === 10 && digitos.startsWith("3")) return `+57${digitos}`;
  if (digitos.length === 12 && digitos.startsWith("57")) return `+${digitos}`;
  if (digitos.length === 0) return "";
  return `+${digitos}`;
}

/** «+573002147788» → «300 214 7788» para pintarlo. */
export function mostrarTelefono(telefono: string): string {
  const digitos = telefono.replace(/\D/g, "");
  const local = digitos.startsWith("57") && digitos.length > 10 ? digitos.slice(2) : digitos;
  if (local.length === 10) {
    return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }
  return local;
}

export function enlaceWhatsApp(telefono: string): string {
  const digitos = telefono.replace(/\D/g, "");
  return digitos.length > 0 ? `https://wa.me/${digitos}` : "";
}

export function enlaceMapa(direccion: string, ciudad: string): string {
  if (direccion.trim() === "") return "";
  const consulta = [direccion.trim(), ciudad.trim()].filter((parte) => parte !== "").join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}`;
}

/** «Café Matamba» + «Barranquilla» → «cafe-matamba-barranquilla». */
export function crearSlug(nombre: string, ciudad: string): string {
  const partes = [nombre, ciudad].map((parte) =>
    normalizar(parte)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, ""),
  );
  const slug = partes.filter((parte) => parte !== "").join("-");
  return slug === "" ? "sitio" : slug;
}

/**
 * Normaliza la entrada del cliente. El nombre, si no vino, sale del oficio y la
 * ciudad («cafetería en Barranquilla»), que es dato de la frase, no inventado.
 */
export function normalizarDatos(
  entrada: EntradaNegocio,
  oficio: string,
  ciudad: string,
): DatosNegocio {
  const nombre =
    entrada.nombre !== null && entrada.nombre.trim() !== ""
      ? entrada.nombre.trim()
      : `${oficio.charAt(0).toUpperCase()}${oficio.slice(1)} en ${ciudad}`;

  const crudo = normalizarTelefono(entrada.telefono);
  const whatsappCrudo = normalizarTelefono(entrada.whatsapp ?? entrada.telefono);
  const direccion = entrada.direccion !== null ? entrada.direccion.trim() : "";
  const horario = (entrada.horario ?? []).filter((tramo) => tramo.dia.trim() !== "" && tramo.horas.trim() !== "");

  return {
    nombre,
    ciudad,
    telefono: crudo,
    telefonoEnlace: crudo === "" ? "" : `tel:${crudo}`,
    whatsapp: enlaceWhatsApp(whatsappCrudo),
    direccion,
    mapa: enlaceMapa(direccion, ciudad),
    telefonoTexto: mostrarTelefono(crudo),
    horario,
    mesas: entrada.mesas,
    apertura: entrada.apertura,
    testimonio: entrada.testimonio,
    slug: crearSlug(nombre, ciudad),
  };
}

/** Entrada vacía: todo lo que el cliente no dio, en null. */
export function entradaVacia(frase: string): EntradaNegocio {
  return {
    frase,
    nombre: null,
    telefono: null,
    whatsapp: null,
    direccion: null,
    horario: null,
    mesas: null,
    apertura: null,
    testimonio: null,
    carta: null,
  };
}

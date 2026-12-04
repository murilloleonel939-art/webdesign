// Punto de entrada del motor: todo lo que no toca el DOM.
export { detectarSector, oficioDe, ciudadDe, normalizar } from "./sectores.ts";
export { DIRECCIONES, direccionPara } from "./direcciones.ts";
export { cartaPorSector, formatearPrecio, platosDe, totalPlatos } from "./carta.ts";
export {
  crearSlug,
  enlaceMapa,
  enlaceWhatsApp,
  entradaVacia,
  mostrarTelefono,
  normalizarDatos,
  normalizarTelefono,
} from "./datos.ts";
export { redactarCopy } from "./copy.ts";
export { elegirFotos, fotoPorUso } from "./fotos.ts";
export { anclaDe, componerSecciones, crearPlan, ORDEN_ANATOMIA, seccionPresente } from "./plan.ts";
export { acortarTitular, aplicarSugerencia, sugerencias } from "./sugerencias.ts";
export {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  claveAlmacen,
  clavePermitida,
  conMedio,
  conParche,
  esVideo,
  fijarTexto,
  guardarEdiciones,
  leerEdiciones,
  sanearEdiciones,
  urlMedioSegura,
} from "./ediciones.ts";
export { documentoPublicado, escaparHtml } from "./publicacion.ts";
export type * from "./tipos.ts";

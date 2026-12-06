// Punto de entrada del motor: todo lo que no toca el DOM.
export {
  detectarArquetipo,
  detectarSector,
  oficioDe,
  oficioDeFrase,
  ciudadDe,
  normalizar,
} from "./sectores.ts";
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
export { TITULOS_OFERTA, redactarCopy, redactarCopyOferta, titularPorAngulo } from "./copy.ts";
export {
  PROPORCION_POR_USO,
  archivoDe,
  archivosPorDefecto,
  candidatasPorUso,
  elegirFotos,
  fotoPorUso,
  fotosElegidas,
  tieneBanco,
} from "./fotos.ts";
export {
  ASIGNACIONES,
  ORDEN_OFERTA,
  TODAS_LAS_SECCIONES,
  anclaDe,
  anguloDeHueco,
  anatomiaDe,
  componerSecciones,
  crearPlan,
  crearPropuestas,
  indiceActivo,
  imponerAsignacion,
  ORDEN_ANATOMIA,
  seccionPresente,
} from "./plan.ts";
export type { CrearPlanOpciones, Propuesta } from "./plan.ts";
export { IDENTIDAD } from "./identidad.ts";
export {
  aplicarSalida,
  construirMaterial,
  crearDirector,
  extraerJson,
  TRANSPORTE_NULO,
} from "./director.ts";
export type { Director, OpcionesDirector, ResultadoDirector } from "./director.ts";
export {
  contraste,
  distanciaRgb,
  luminancia,
  matizHsl,
  nombreDeArchivo,
  paletaDe,
  primerIncumplimiento,
  rgbDe,
  terminosProhibidos,
  validarSalida,
} from "./validacion.ts";
export type {
  ContextoValidacion,
  Incumplimiento,
  ResultadoValidacion,
} from "./validacion.ts";
export { acortarTitular, aplicarSugerencia, sugerencias } from "./sugerencias.ts";
export {
  SUELO_RELATIVO,
  UMBRAL_SUELO,
  construirPeticionTraduccion,
  textosTraducibles,
  traducirPlan,
  validarTextosEn,
} from "./traduccion.ts";
export type { OpcionesTraduccion, ResultadoTraduccion, TextosEs } from "./traduccion.ts";
export { diasEnIngles, metadatosDe, planEnIdioma } from "./idioma.ts";
export { textosInterfaz } from "./interfaz.ts";
export type { TextosInterfaz } from "./interfaz.ts";
export { esRutaSinTope, textoNoPublicable, textosDelPlan, topeDe } from "./publicable.ts";
export type { TextoNoPublicable, Tope } from "./publicable.ts";
export {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  claveAlmacen,
  clavePermitida,
  conMedio,
  conParche,
  esFotoValida,
  esVideo,
  fijarTexto,
  guardarEdiciones,
  leerEdiciones,
  sanearEdiciones,
  sonCandidatasValidas,
  urlMedioSegura,
} from "./ediciones.ts";
export { documentoPublicado, escaparHtml, urlPublicada } from "./publicacion.ts";
export { urlEnlaceSegura } from "./enlaces.ts";
export type * from "./tipos.ts";

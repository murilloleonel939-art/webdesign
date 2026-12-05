// El texto que se publica, campo a campo: sin caracteres de control y con el tope
// de su contrato. Una tabla de rutas en vez de un `if` por campo: un campo nuevo
// es una línea, y un texto publicado sin regla no se publica (falla cerrado).
//
// La ruta es la del plan separada por puntos y con los índices tal cual:
// `carta.familias.1.platos.2.nombre`. Las reglas los ignoran con `\d+`, así que
// la misma línea cubre todas las familias y todos los platos.

export type Tope = {
  /** Mínimo del contrato, si lo tiene (el titular, la entradilla). */
  min?: number;
  /** Máximo en caracteres de lectura, no bytes. */
  max: number;
};

/**
 * Topes por ruta. Donde el contrato del Director fija la longitud (`docs/DIRECTOR.md`),
 * se usa la suya; donde no, el tope es el de un campo que se lee de un vistazo.
 *
 * `localParrafos` no tiene mínimo: los 80 caracteres son la regla del Director para
 * lo que escribe él, y el motor determinista redacta párrafos de 69 que se publican
 * igual. El máximo sí es el del contrato: 260.
 */
const TOPES: [RegExp, Tope][] = [
  // El Director: la frase del cliente, el oficio y la línea de argumento.
  [/^frase$/, { max: 240 }],
  [/^oficio$/, { max: 60 }],
  [/^defensa$/, { max: 140 }],

  // Reglas 6, 7 y 8 del contrato: titular, entradilla y párrafos.
  [/^copy\.titular$/, { min: 24, max: 68 }],
  [/^copy\.entradilla$/, { min: 40, max: 140 }],
  [/^copy\.localParrafos\.\d+$/, { max: 260 }],

  // El resto del copy: llamadas, títulos de sección y la nota del pie.
  [/^copy\.(llamadaPrimaria|llamadaSecundaria)$/, { max: 60 }],
  [/^copy\.(cartaTitulo|localTitulo|horarioTitulo|testimonioTitulo)$/, { max: 80 }],
  [/^copy\.cierre\.titulo$/, { max: 80 }],
  [/^copy\.(cartaNota|horarioNota)$/, { max: 200 }],
  [/^copy\.cierre\.(texto|accion)$/, { max: 240 }],
  [/^copy\.pie$/, { max: 120 }],
  [/^copy\.navegacion\.\d+\.etiqueta$/, { max: 40 }],

  // El bloque de la oferta: los mismos topes que la regla 16 del Director, para
  // que un bloque que pasa la validación se pueda publicar sin sorpresas.
  [/^oferta\.(tituloIncluye|tituloObjeciones)$/, { max: 80 }],
  [/^oferta\.rotuloPrecio$/, { max: 40 }],
  [/^oferta\.incluye\.\d+$/, { max: 90 }],
  [/^oferta\.cifra$/, { max: 24 }],
  [/^oferta\.condicion$/, { max: 140 }],
  [/^oferta\.objeciones\.\d+\.pregunta$/, { max: 60 }],
  [/^oferta\.objeciones\.\d+\.respuesta$/, { max: 160 }],

  // Los datos comprobables del negocio y el testimonio del cliente.
  [/^datos\.nombre$/, { max: 80 }],
  [/^datos\.ciudad$/, { max: 60 }],
  [/^datos\.direccion$/, { max: 160 }],
  [/^datos\.telefono$/, { max: 40 }],
  [/^datos\.telefonoTexto$/, { max: 40 }],
  [/^datos\.horario\.\d+\.(dia|horas)$/, { max: 40 }],
  [/^datos\.testimonio\.texto$/, { max: 400 }],
  [/^datos\.testimonio\.autor$/, { max: 80 }],

  // La carta: familia, plato y su descripción (la descripción puede ir vacía).
  [/^carta\.familias\.\d+\.nombre$/, { max: 80 }],
  [/^carta\.familias\.\d+\.platos\.\d+\.nombre$/, { max: 80 }],
  [/^carta\.familias\.\d+\.platos\.\d+\.descripcion$/, { max: 200 }],

  // Lo que la página pinta de las secciones y de las fotos.
  [/^secciones\.\d+\.titulo$/, { max: 80 }],
  [/^omitidas\.\d+\.motivo$/, { max: 120 }],
  [/^fotos\.\d+\.alt$/, { max: 160 }],
  [/^candidatas\.(portada|local|detalle)\.\d+\.alt$/, { max: 160 }],
];

/**
 * Rutas que son identificadores, URLs o nombres de archivo, no texto de lectura:
 * no se miden en caracteres porque no se leen como una frase. Los controles sí se
 * les exigen, y las URLs ya pasan por `urlEnlaceSegura`/`urlMedioSegura`.
 */
const SIN_TOPE: RegExp[] = [
  /^datos\.(slug|telefonoEnlace|whatsapp|mapa)$/,
  /^copy\.navegacion\.\d+\.ancla$/,
  /^fotos\.\d+\.(clave|src|poster|proporcion|uso)$/,
  /^candidatas\.(portada|local|detalle)\.\d+\.src$/,
  /^secciones\.\d+\.(id|variante)$/,
  /^omitidas\.\d+\.id$/,
];

/** Listas publicadas con tope de elementos (regla 8: de uno a tres párrafos). */
const CONTEOS: { rama: string; campo: string; tope: Tope }[] = [
  { rama: "copy", campo: "localParrafos", tope: { min: 1, max: 3 } },
];

/**
 * Lo que se recorre del plan: los textos que la página publica y sus listas. El
 * `id`, la paleta de la dirección y las fuentes no se publican como texto; lo que
 * el cliente añada por su cuenta tampoco, y por eso no se mira.
 */
const RAIZ: string[] = [
  "frase",
  "oficio",
  "defensa",
  "copy",
  "oferta",
  "datos",
  "carta",
  "secciones",
  "omitidas",
  "fotos",
  "candidatas",
];

/** Controles ASCII (U+0000–U+001F y U+007F): ninguno tiene sitio en un texto que se pinta. */
const CONTROLES = /[\u0000-\u001f\u007f]/;

/** Caracteres como los cuenta un lector, no bytes. */
function largo(texto: string): number {
  return [...texto].length;
}

/** El tope de una ruta, o null si esa ruta no es texto de lectura. */
export function topeDe(ruta: string): Tope | null {
  for (const [patron, tope] of TOPES) {
    if (patron.test(ruta)) return tope;
  }
  return null;
}

/** ¿La ruta es un identificador, una URL o un nombre de archivo? */
export function esRutaSinTope(ruta: string): boolean {
  return SIN_TOPE.some((patron) => patron.test(ruta));
}

export type TextoNoPublicable = { ruta: string; motivo: string };

/** Todo par (ruta, texto) de las ramas que se publican, en orden de recorrido. */
export function textosDelPlan(crudo: Record<string, unknown>): [string, string][] {
  const salida: [string, string][] = [];
  const andar = (valor: unknown, ruta: string): void => {
    if (typeof valor === "string") {
      salida.push([ruta, valor]);
      return;
    }
    if (Array.isArray(valor)) {
      for (const [indice, item] of valor.entries()) andar(item, `${ruta}.${indice}`);
      return;
    }
    if (typeof valor === "object" && valor !== null) {
      for (const [clave, item] of Object.entries(valor)) andar(item, `${ruta}.${clave}`);
    }
  };
  for (const clave of RAIZ) {
    if (Object.hasOwn(crudo, clave)) andar(crudo[clave], clave);
  }
  return salida;
}

/**
 * El primer texto que no se puede publicar, con la ruta y el motivo. Devuelve null
 * cuando todos los textos publicados pasan el control de caracteres y su tope.
 */
export function textoNoPublicable(crudo: Record<string, unknown>): TextoNoPublicable | null {
  // Los conteos primero: una lista de siete párrafos no se arregla midiendo textos.
  for (const { rama, campo, tope } of CONTEOS) {
    const contenedor = crudo[rama];
    if (typeof contenedor !== "object" || contenedor === null) continue;
    const lista = (contenedor as Record<string, unknown>)[campo];
    if (!Array.isArray(lista)) continue;
    if (lista.length < (tope.min ?? 0) || lista.length > tope.max) {
      return {
        ruta: `${rama}.${campo}`,
        motivo: `trae ${lista.length} y hacen falta entre ${tope.min ?? 0} y ${tope.max}`,
      };
    }
  }

  for (const [ruta, texto] of textosDelPlan(crudo)) {
    if (CONTROLES.test(texto)) {
      return { ruta, motivo: "lleva un carácter de control" };
    }
    const tope = topeDe(ruta);
    if (tope === null) {
      if (esRutaSinTope(ruta)) continue;
      return { ruta, motivo: "no tiene tope declarado: un texto publicado sin regla no se publica" };
    }
    const cuantos = largo(texto.trim());
    const minimo = tope.min ?? 0;
    if (cuantos < minimo || cuantos > tope.max) {
      return {
        ruta,
        motivo: `tiene ${cuantos} caracteres y hacen falta entre ${minimo} y ${tope.max}`,
      };
    }
  }
  return null;
}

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

/**
 * Los caracteres que no se publican, en un solo sitio y en una sola forma: el
 * cuerpo de la clase de una expresión regular. `traduccion.ts` importa esta misma
 * cadena y quita con ella lo mismo que aquí se rechaza, así que las dos listas no
 * pueden separarse ni por descuido.
 *
 * - U+0000–U+001F y U+007F: controles C0, el salto de línea incluido.
 * - U+0080–U+009F: controles C1. El U+0085 es un salto de línea en HTML y nadie lo
 *   escribe a mano: llega colado y parte el texto donde no se ve.
 * - U+00AD y U+061C: el guion blando y el marcador árabe de orden. El primero no se
 *   ve y muda dónde se puede partir una palabra; el segundo reordena como el RLM.
 * - U+200B, U+200C, U+200E, U+200F: espacio de ancho cero, el no-joiner y los
 *   marcadores de izquierda a derecha y de derecha a izquierda. Los dos últimos
 *   reordenan la lectura igual que el U+202E.
 * - U+200D (ZWJ) queda fuera: es el pegamento de los emoji compuestos (👨‍👩‍👧, 🧑‍🍳).
 *   Sin él esos emoji se rompen en sus partes. Los selectores de variación (U+FE0E,
 *   U+FE0F) tampoco entran: son parte del emoji, no invisibles de más.
 * - U+2060: el joiner de palabras, otro espacio de ancho cero.
 * - U+2028 y U+2029: separadores de línea y de párrafo, también saltos.
 * - U+202A–U+202E y U+2066–U+2069: controles de dirección. El U+202E es el override
 *   bidireccional: no se ve, reordena lo que se lee y sirve para que una página de
 *   cliente diga lo contrario de lo que pone.
 * - U+FEFF: BOM. Fuera del principio de un archivo solo estorba.
 *
 * Lo que NO entra: acentos, la eñe, los emoji y el guion largo. El criterio no es
 * «ASCII pelado», es «carácter que no se lee».
 */
export const CARACTERES_NO_PUBLICABLES =
  "\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u200b\\u200c\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2060\\u2066-\\u2069\\ufeff";

/**
 * Un carácter que no se publica. Sin el flag `g` a propósito: una expresión con
 * `g` guarda `lastIndex` entre llamadas y la segunda prueba de la misma cadena
 * empieza donde acabó la primera.
 */
const NO_PUBLICABLE = new RegExp(`[${CARACTERES_NO_PUBLICABLES}]`);

/** ¿Lleva el texto algún carácter de los que no se publican? */
export function tieneNoPublicable(texto: string): boolean {
  return NO_PUBLICABLE.test(texto);
}

/**
 * El texto sin los caracteres que no se publican, para donde se limpia en vez de
 * rechazar: el `alt` de una foto en el estudio y el de la publicada. La expresión se
 * crea aquí, en cada llamada, porque con `g` arrastraría `lastIndex`.
 */
export function limpiarNoPublicables(texto: string): string {
  return texto.replace(new RegExp(`[${CARACTERES_NO_PUBLICABLES}]`, "g"), "");
}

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

/**
 * Los dos topes del recorrido, medidos sobre la página real y no a ojo: el plan de
 * muestra —tres familias con doce platos, siete tramos de horario, siete secciones
 * y tres fotos— son 186 nodos y seis niveles. La ruta más honda que escribe el
 * contrato es `carta.familias.0.platos.0.descripcion`, o sea seis.
 *
 * El tope de profundidad está al doble de esa ruta: una página del contrato no
 * anida más y el recorrido se corta mucho antes de tocar la pila —con 5.000 niveles
 * el proceso moría con `RangeError`, y `/api/publicar` acepta 512 KiB sin auth—.
 * El de nodos deja cien páginas de las nuestras: un plan con 20.000 nodos en los
 * campos que se publican no es una carta ni un horario, es un cuerpo hostil.
 */
export const TOPE_PROFUNDIDAD = 12;
export const TOPE_NODOS = 20_000;

export type Recorrido = {
  /** Todo par (ruta, texto) de las ramas que se publican, en orden de recorrido. */
  textos: [string, string][];
  /** Nodos visitados (textos, objetos y arreglos) y nivel más hondo alcanzado. */
  visitados: number;
  profundidad: number;
  /** El primer tope que se pasó, con su ruta: el recorrido se corta ahí mismo. */
  exceso: TextoNoPublicable | null;
};

/**
 * Todo par (ruta, texto) de las ramas que se publican, en orden de recorrido. La
 * entrada viene del navegador, así que el recorrido lleva sus dos topes: un plan
 * que los pase se corta con un motivo, nunca con una excepción.
 */
export function textosDelPlan(crudo: Record<string, unknown>): Recorrido {
  const textos: [string, string][] = [];
  let visitados = 0;
  let profundidad = 0;
  let exceso: TextoNoPublicable | null = null;

  const andar = (valor: unknown, ruta: string, nivel: number): void => {
    // El corte se mira **antes** de bajar y de contar: así el recorrido nunca llega
    // al nivel que agota la pila, y el primer nodo de más ya devuelve su motivo.
    if (exceso !== null) return;
    if (nivel > TOPE_PROFUNDIDAD) {
      exceso = {
        ruta,
        motivo: `anida más de ${TOPE_PROFUNDIDAD} niveles: un plan que se publica no llega tan hondo`,
      };
      return;
    }
    if (++visitados > TOPE_NODOS) {
      exceso = {
        ruta,
        motivo: `trae más de ${TOPE_NODOS} nodos en los campos que se publican: una página no llega a tantos`,
      };
      return;
    }
    if (nivel > profundidad) profundidad = nivel;
    if (typeof valor === "string") {
      textos.push([ruta, valor]);
      return;
    }
    if (Array.isArray(valor)) {
      for (const [indice, item] of valor.entries()) andar(item, `${ruta}.${indice}`, nivel + 1);
      return;
    }
    if (typeof valor === "object" && valor !== null) {
      for (const [clave, item] of Object.entries(valor)) andar(item, `${ruta}.${clave}`, nivel + 1);
    }
  };
  for (const clave of RAIZ) {
    if (Object.hasOwn(crudo, clave)) andar(crudo[clave], clave, 1);
  }
  return { textos, visitados, profundidad, exceso };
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

  const recorrido = textosDelPlan(crudo);
  // Un plan que no cabe en el recorrido se rechaza con la ruta donde se pasó, sin
  // llegar a medir textos: el motivo del tope ya dice qué pasa.
  if (recorrido.exceso !== null) return recorrido.exceso;

  for (const [ruta, texto] of recorrido.textos) {
    if (NO_PUBLICABLE.test(texto)) {
      // El motivo nombra las tres familias del criterio: un U+202E no es «control»
      // para quien lee el 400, y decir solo «control» lo dejaría sin explicación.
      return {
        ruta,
        motivo: "lleva un carácter de control, de dirección, un separador de línea o un relleno invisible",
      };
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

// El inglés de la página: una traducción del español ya terminado, en una sola
// llamada corta. Nunca se generan los dos idiomas a la vez —dos redacciones
// paralelas acaban contando cosas distintas— y nunca se guarda a medias: si la
// respuesta falla o viene incompleta, `Plan.en` no se pone y la página se queda
// solo en español.
//
// Importa `director.ts` para reaprovechar `extraerJson`, que ya aguanta cercas de
// markdown y charla alrededor. `plan.ts` importa ESTE módulo de forma dinámica,
// así que no hay ciclo estático entre los tres.
import { extraerJson } from "./director.ts";
import type { Objecion, Plan, TextosEn, TransporteDirector } from "./tipos.ts";

/** Tope de salida: es una traducción, no una redacción, y cabe de sobra. */
const MAX_SALIDA = 4000;

/**
 * La identidad del traductor no es la del Director: aquí no se decide nada, solo
 * se pasa un texto aprobado de un idioma a otro. Mandarle la identidad de Vera
 * Ossa la pondría a rediseñar en vez de a traducir.
 */
const SISTEMA_TRADUCCION = [
  "Eres traductor profesional de español a inglés, no redactor.",
  "Traduces el texto que se te da y no cambias lo que dice, cuánto cuesta ni a quién va dirigido.",
  "Contestas solo el objeto JSON que se te pide, sin markdown y sin nada alrededor.",
].join("\n");

/** Sin respuesta en un minuto, la página se queda en español y no espera más. */
const TIMEOUT_MS = 60_000;

/**
 * Cuánto puede separarse la traducción del original, en caracteres. Una frase en
 * inglés suele salir más corta que en español; un 30 % de desvío deja margen a la
 * traducción honesta y corta en seco la que se pone a explicar cosas nuevas.
 */
export const TOLERANCIA_LONGITUD = 0.3;

/** El texto del plan que se traduce: lo que se ve, en la forma que ya tiene. */
export type TextosEs = {
  titular: string;
  entradilla: string;
  llamadaPrimaria: string;
  llamadaSecundaria: string;
  parrafos: string[];
  navegacion: { etiqueta: string }[];
  cartaTitulo: string;
  cartaNota: string;
  localTitulo: string;
  horarioTitulo: string;
  horarioNota: string;
  testimonioTitulo: string;
  cierre: { titulo: string; texto: string; accion: string };
  /** Solo cuando el plan es una oferta: la misma forma que `OfertaPlan`. */
  oferta?: {
    tituloIncluye: string;
    incluye: string[];
    rotuloPrecio: string;
    cifra: string;
    condicion: string;
    tituloObjeciones: string;
    objeciones: Objecion[];
  };
  fotos: { alt: string }[];
};

export type ResultadoTraduccion = {
  textos: TextosEn | null;
  /** Qué impidió dar la página por traducida. `null` cuando salió entera. */
  motivo: string | null;
};

export type OpcionesTraduccion = { timeoutMs?: number };

/** Caracteres como los cuenta un lector, no bytes: una tilde ocupa uno. */
function largo(texto: string): number {
  return [...texto].length;
}

/** El fallo de una traducción concreta, con la ruta que lo rompió. */
class Fallo extends Error {}

/** El texto del plan, listo para mandarlo: mismas claves y mismo orden que `Plan`. */
export function textosTraducibles(plan: Plan): TextosEs {
  const textos: TextosEs = {
    titular: plan.copy.titular,
    entradilla: plan.copy.entradilla,
    llamadaPrimaria: plan.copy.llamadaPrimaria,
    llamadaSecundaria: plan.copy.llamadaSecundaria,
    parrafos: [...plan.copy.localParrafos],
    navegacion: plan.copy.navegacion.map((enlace) => ({ etiqueta: enlace.etiqueta })),
    cartaTitulo: plan.copy.cartaTitulo,
    cartaNota: plan.copy.cartaNota,
    localTitulo: plan.copy.localTitulo,
    horarioTitulo: plan.copy.horarioTitulo,
    horarioNota: plan.copy.horarioNota,
    testimonioTitulo: plan.copy.testimonioTitulo,
    cierre: { ...plan.copy.cierre },
    fotos: plan.fotos.map((foto) => ({ alt: foto.alt })),
  };
  const oferta = plan.oferta;
  if (oferta !== undefined) {
    textos.oferta = {
      tituloIncluye: oferta.tituloIncluye,
      incluye: [...oferta.incluye],
      rotuloPrecio: oferta.rotuloPrecio,
      cifra: oferta.cifra,
      condicion: oferta.condicion,
      tituloObjeciones: oferta.tituloObjeciones,
      objeciones: oferta.objeciones.map((objecion) => ({ ...objecion })),
    };
  }
  return textos;
}

/** La plantilla del contrato: la forma del original, con qué va en cada hueco. */
function esquemaDeTraduccion(original: TextosEs): string {
  const plantilla: Record<string, unknown> = {
    titular: "el titular, en inglés, sin punto final",
    entradilla: "la entradilla, en inglés",
    llamadaPrimaria: "el botón sólido de la portada, en inglés, en dos o tres palabras",
    llamadaSecundaria: "el botón de al lado, en inglés, en dos o tres palabras",
    parrafos: original.parrafos.map(() => "un párrafo, en inglés, el mismo número que el original"),
    navegacion: original.navegacion.map(() => ({ etiqueta: "la etiqueta del enlace, en inglés" })),
    cartaTitulo: "el título de la sección de la carta, en inglés",
    cartaNota: "la nota pequeña de la carta, en inglés",
    localTitulo: "el título de la sección del local, en inglés",
    horarioTitulo: "el título de la sección de horario, en inglés",
    horarioNota: "la nota pequeña del horario, en inglés",
    testimonioTitulo: "el título de la sección del testimonio, en inglés",
    cierre: {
      titulo: "el título del cierre, en inglés",
      texto: "el texto del cierre, en inglés",
      accion: "la llamada a la acción del cierre, en inglés",
    },
  };
  if (original.oferta !== undefined) {
    plantilla.oferta = {
      tituloIncluye: "el título de «qué incluye», en inglés",
      incluye: original.oferta.incluye.map(() => "una línea de lo que incluye, en inglés"),
      rotuloPrecio: "el rótulo del precio, en inglés; la cifra se traduce tal cual",
      cifra: "la misma cifra, con su moneda, sin cambiar un dígito",
      condicion: "la condición del precio, en inglés",
      tituloObjeciones: "el título de las objeciones, en inglés",
      objeciones: original.oferta.objeciones.map(() => ({
        pregunta: "la pregunta, en inglés, terminada en «?»",
        respuesta: "la respuesta, en inglés",
      })),
    };
  }
  plantilla.fotos = original.fotos.map(() => ({ alt: "el alt de la foto, en inglés" }));
  plantilla.metaTitulo = "el <title> de la página en inglés, de 40 a 60 caracteres";
  plantilla.metaDescripcion = "la meta description en inglés, de 80 a 155 caracteres";
  return JSON.stringify(plantilla, null, 2);
}

/**
 * La petición: la orden del contrato y el texto en español. Las tres reglas que
 * de verdad se comprueban después —no reescribir, no inventar datos y respetar
 * la longitud— van escritas tal cual para que el modelo sepa qué se le mide.
 */
export function construirPeticionTraduccion(original: TextosEs): string {
  return [
    "TAREA: traducir al inglés un texto en español que ya está aprobado.",
    "Traduce, no reescribas: no mejores el original ni lo adaptes a otro mercado.",
    "No añadas ni quites datos: mismos nombres propios, precios, cifras, plazos y teléfonos.",
    `Conserva la longitud aproximada: ningún campo puede separarse más de un ${Math.round(
      TOLERANCIA_LONGITUD * 100,
    )} % en caracteres de su original en español.`,
    "Mismas claves, mismas listas y en el mismo orden. Ninguna cadena vacía. Sin markdown.",
    "Los campos `metaTitulo` y `metaDescripcion` no vienen del original: escríbelos en inglés a partir del titular y de la entradilla.",
    "",
    "TEXTO EN ESPAÑOL",
    JSON.stringify(original, null, 2),
    "",
    "CONTRATO DE SALIDA (un solo objeto JSON, sin markdown y sin nada alrededor)",
    esquemaDeTraduccion(original),
    "",
    "RESPUESTA: solo el objeto JSON, compacto, en una línea y sin repetir este material.",
  ].join("\n");
}

function exigirObjeto(valor: unknown, ruta: string): Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw new Fallo(`${ruta}: falta o no es un objeto`);
  }
  return valor as Record<string, unknown>;
}

function exigirLista(valor: unknown, ruta: string): unknown[] {
  if (!Array.isArray(valor)) throw new Fallo(`${ruta}: falta o no es una lista`);
  return valor;
}

/** Un texto traducido: presente, no vacío y sin separarse más de la tolerancia. */
function textoTraducido(valor: unknown, ruta: string, original: string): string {
  if (typeof valor !== "string") throw new Fallo(`${ruta}: falta o no es texto`);
  const limpio = valor.trim();
  if (limpio === "") throw new Fallo(`${ruta}: está vacío`);
  const base = largo(original.trim());
  if (base === 0) return limpio;
  const cuantos = largo(limpio);
  if (Math.abs(cuantos - base) / base > TOLERANCIA_LONGITUD) {
    throw new Fallo(`${ruta}: ${cuantos} caracteres frente a ${base} del original`);
  }
  return limpio;
}

/** Una lista de textos con la misma longitud que la del original, en su orden. */
function listaTraducida(valor: unknown, ruta: string, original: string[]): string[] {
  const lista = exigirLista(valor, ruta);
  if (lista.length !== original.length) {
    throw new Fallo(`${ruta}: trae ${lista.length} elementos y el original ${original.length}`);
  }
  return lista.map((item, indice) => textoTraducido(item, `${ruta}.${indice}`, original[indice] ?? ""));
}

/**
 * El `alt` de una foto. Un alt vacío en español significa «no se sabe», no «no se
 * tradujo»: se queda vacío y no tumba la página, pero tampoco se rellena con algo
 * que nadie escribió.
 */
function altTraducido(valor: unknown, ruta: string, original: string): string {
  if (original.trim() === "") return "";
  return textoTraducido(valor, ruta, original);
}

/** Un metadato: no tiene original en español, así que solo se le pide que exista. */
function metadato(valor: unknown, ruta: string): string {
  if (typeof valor !== "string") throw new Fallo(`${ruta}: falta o no es texto`);
  const limpio = valor.trim();
  if (limpio === "") throw new Fallo(`${ruta}: está vacío`);
  return limpio;
}

function objecionesTraducidas(
  valor: unknown,
  ruta: string,
  original: Objecion[],
): Objecion[] {
  const lista = exigirLista(valor, ruta);
  if (lista.length !== original.length) {
    throw new Fallo(`${ruta}: trae ${lista.length} objeciones y el original ${original.length}`);
  }
  return lista.map((item, indice) => {
    const par = exigirObjeto(item, `${ruta}.${indice}`);
    const suya = original[indice] ?? { pregunta: "", respuesta: "" };
    return {
      pregunta: textoTraducido(par.pregunta, `${ruta}.${indice}.pregunta`, suya.pregunta),
      respuesta: textoTraducido(par.respuesta, `${ruta}.${indice}.respuesta`, suya.respuesta),
    };
  });
}

/** La forma del español, comprobada clave a clave sobre lo que devolvió el modelo. */
function armarTraduccion(salida: unknown, original: TextosEs): TextosEn {
  const raiz = exigirObjeto(salida, "traducción");
  const cierre = exigirObjeto(raiz.cierre, "cierre");

  const navegacionOriginal = original.navegacion;
  const navegacion = exigirLista(raiz.navegacion, "navegacion");
  if (navegacion.length !== navegacionOriginal.length) {
    throw new Fallo(
      `navegacion: trae ${navegacion.length} enlaces y el original ${navegacionOriginal.length}`,
    );
  }

  const fotosOriginal = original.fotos;
  const fotos = exigirLista(raiz.fotos, "fotos");
  if (fotos.length !== fotosOriginal.length) {
    throw new Fallo(`fotos: trae ${fotos.length} fotos y el original ${fotosOriginal.length}`);
  }

  const traducido: TextosEn = {
    titular: textoTraducido(raiz.titular, "titular", original.titular),
    entradilla: textoTraducido(raiz.entradilla, "entradilla", original.entradilla),
    llamadaPrimaria: textoTraducido(raiz.llamadaPrimaria, "llamadaPrimaria", original.llamadaPrimaria),
    llamadaSecundaria: textoTraducido(
      raiz.llamadaSecundaria,
      "llamadaSecundaria",
      original.llamadaSecundaria,
    ),
    parrafos: listaTraducida(raiz.parrafos, "parrafos", original.parrafos),
    navegacion: navegacion.map((item, indice) => {
      const enlace = exigirObjeto(item, `navegacion.${indice}`);
      return {
        etiqueta: textoTraducido(
          enlace.etiqueta,
          `navegacion.${indice}.etiqueta`,
          navegacionOriginal[indice]?.etiqueta ?? "",
        ),
      };
    }),
    cartaTitulo: textoTraducido(raiz.cartaTitulo, "cartaTitulo", original.cartaTitulo),
    cartaNota: textoTraducido(raiz.cartaNota, "cartaNota", original.cartaNota),
    localTitulo: textoTraducido(raiz.localTitulo, "localTitulo", original.localTitulo),
    horarioTitulo: textoTraducido(raiz.horarioTitulo, "horarioTitulo", original.horarioTitulo),
    horarioNota: textoTraducido(raiz.horarioNota, "horarioNota", original.horarioNota),
    testimonioTitulo: textoTraducido(
      raiz.testimonioTitulo,
      "testimonioTitulo",
      original.testimonioTitulo,
    ),
    cierre: {
      titulo: textoTraducido(cierre.titulo, "cierre.titulo", original.cierre.titulo),
      texto: textoTraducido(cierre.texto, "cierre.texto", original.cierre.texto),
      accion: textoTraducido(cierre.accion, "cierre.accion", original.cierre.accion),
    },
    fotos: fotos.map((item, indice) => {
      const foto = exigirObjeto(item, `fotos.${indice}`);
      return { alt: altTraducido(foto.alt, `fotos.${indice}.alt`, fotosOriginal[indice]?.alt ?? "") };
    }),
    metaTitulo: metadato(raiz.metaTitulo, "metaTitulo"),
    metaDescripcion: metadato(raiz.metaDescripcion, "metaDescripcion"),
  };

  // El bloque de la oferta existe si y solo si el español lo tiene: una oferta sin
  // su inglés queda medio traducida, y un negocio con puerta no gana uno de más.
  const ofertaOriginal = original.oferta;
  if (ofertaOriginal === undefined) return traducido;

  const oferta = exigirObjeto(raiz.oferta, "oferta");
  traducido.oferta = {
    tituloIncluye: textoTraducido(oferta.tituloIncluye, "oferta.tituloIncluye", ofertaOriginal.tituloIncluye),
    incluye: listaTraducida(oferta.incluye, "oferta.incluye", ofertaOriginal.incluye),
    rotuloPrecio: textoTraducido(oferta.rotuloPrecio, "oferta.rotuloPrecio", ofertaOriginal.rotuloPrecio),
    cifra: textoTraducido(oferta.cifra, "oferta.cifra", ofertaOriginal.cifra),
    condicion: textoTraducido(oferta.condicion, "oferta.condicion", ofertaOriginal.condicion),
    tituloObjeciones: textoTraducido(
      oferta.tituloObjeciones,
      "oferta.tituloObjeciones",
      ofertaOriginal.tituloObjeciones,
    ),
    objeciones: objecionesTraducidas(oferta.objeciones, "oferta.objeciones", ofertaOriginal.objeciones),
  };
  return traducido;
}

/**
 * La traducción, juzgada contra el original: todas las claves presentes, ninguna
 * vacía y ninguna separada más de un 30 % en caracteres. Un solo fallo tira la
 * traducción entera: media página en inglés no se publica.
 */
export function validarTextosEn(crudo: string, original: TextosEs): ResultadoTraduccion {
  const salida = extraerJson(crudo);
  if (salida === null) return { textos: null, motivo: "la respuesta no traía un objeto JSON" };
  try {
    return { textos: armarTraduccion(salida, original), motivo: null };
  } catch (fallo) {
    return {
      textos: null,
      motivo: fallo instanceof Fallo ? fallo.message : "la respuesta no se pudo leer",
    };
  }
}

/** Una petición al transporte, con tope de tiempo y sin dejar que un fallo suba. */
async function pedir(
  transporte: TransporteDirector,
  usuario: string,
  timeoutMs: number,
): Promise<string> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const corte = new Promise<string>((resolver) => {
    temporizador = setTimeout(() => resolver(""), timeoutMs);
  });
  try {
    // `completo` puede reventar antes de devolver la promesa: un transporte roto
    // no puede llevarse por delante una página que ya estaba terminada en español.
    const respuesta = Promise.resolve()
      .then(() => transporte.completo({ sistema: SISTEMA_TRADUCCION, usuario, maxSalida: MAX_SALIDA }))
      .then((texto) => (typeof texto === "string" ? texto : ""))
      .catch(() => "");
    return await Promise.race([respuesta, corte]);
  } finally {
    if (temporizador !== undefined) clearTimeout(temporizador);
  }
}

/** El plan sin inglés, para cuando la traducción no se puede dar por buena. */
function sinIngles(plan: Plan): Plan {
  if (plan.en === undefined) return plan;
  const { en: _descartado, ...resto } = plan;
  return resto;
}

/**
 * La propuesta ya validada, traducida. Sin transporte no hay a quién preguntar y
 * el plan se devuelve intacto; con transporte, o vuelve con `en` entero o vuelve
 * sin `en`. Esta función nunca lanza: una página en español siempre es publicable.
 */
export async function traducirPlan(
  plan: Plan,
  transporte: TransporteDirector | undefined,
  opciones: OpcionesTraduccion = {},
): Promise<Plan> {
  if (transporte === undefined) return sinIngles(plan);
  const original = textosTraducibles(plan);
  const crudo = await pedir(transporte, construirPeticionTraduccion(original), opciones.timeoutMs ?? TIMEOUT_MS);
  const resultado = validarTextosEn(crudo, original);
  if (resultado.textos === null) {
    console.warn(`[traduccion] la página se queda solo en español · ${resultado.motivo}`);
    return sinIngles(plan);
  }
  return { ...plan, en: resultado.textos };
}

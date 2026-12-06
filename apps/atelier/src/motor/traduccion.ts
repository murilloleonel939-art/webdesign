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
import { topeDe } from "./publicable.ts";
import type {
  FamiliaCartaEn,
  Objecion,
  OfertaEn,
  Plan,
  TextosEn,
  TransporteDirector,
} from "./tipos.ts";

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
 *
 * Solo se mide desde `UMBRAL_PROPORCION`: sobre un botón de diez letras una
 * proporción no significa nada. «Escríbenos» → «Write to us on WhatsApp» sube un
 * 130 % y es la traducción correcta; medirla así descontaba la página inglesa
 * entera por un botón (tres de tres en los logs de producción). Por debajo del
 * umbral solo se exige texto con algo dentro, y el tope absoluto lo pone quien ya
 * lo tiene: `publicable.ts` (60 caracteres para las llamadas, 40 para la
 * navegación, 80 para los títulos).
 */
export const TOLERANCIA_LONGITUD = 0.3;

/**
 * Los caracteres a partir de los cuales el original es texto y no una etiqueta.
 * Un párrafo se mide por proporción; un botón, por su tope.
 */
export const UMBRAL_PROPORCION = 30;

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
  /**
   * La carta sin sus precios: de cada plato solo viajan el nombre y la
   * descripción, porque la cifra no se traduce. Las familias y los platos van en
   * su orden, que es lo que después se valida uno a uno.
   */
  carta: { familias: FamiliaCartaEn[] };
  localTitulo: string;
  horarioTitulo: string;
  horarioNota: string;
  testimonioTitulo: string;
  /**
   * `null` cuando el plan no tiene testimonio: entonces no hay nada que traducir.
   * Del testimonio solo viaja el texto: el autor es un nombre propio y no se le
   * pide al traductor, que lo devolvería con adornos y con otra longitud.
   */
  testimonio: { texto: string } | null;
  cierre: { titulo: string; texto: string; accion: string };
  /**
   * Solo cuando el plan es una oferta: la misma forma que el inglés, o sea sin su
   * cifra. El precio no se le manda al traductor: es un dato del cliente y se
   * queda el español, tal cual.
   */
  oferta?: OfertaEn;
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

/**
 * Los campos que `publicable.ts` mide bajo `copy.`: el mismo texto, con la ruta
 * con la que se publica. La carta, la oferta y los alt de las fotos ya se llaman
 * igual en el plan; el testimonio se publica en `datos.testimonio.texto`.
 */
const CAMPOS_DE_COPY = new Set([
  "titular",
  "entradilla",
  "llamadaPrimaria",
  "llamadaSecundaria",
  "parrafos",
  "navegacion",
  "cartaTitulo",
  "cartaNota",
  "localTitulo",
  "horarioTitulo",
  "horarioNota",
  "testimonioTitulo",
  "cierre",
]);

/**
 * La ruta con la que se publica un texto traducido: la que mide `topeDe`. Sin
 * este paso el tope de un párrafo se buscaría en «parrafos.0» y no hay ninguno:
 * el recorte no se enteraría de que existe un máximo.
 */
function rutaPublicada(ruta: string): string {
  if (ruta === "testimonio.texto") return "datos.testimonio.texto";
  // Los párrafos viajan como `parrafos` y se publican como `copy.localParrafos`.
  if (ruta === "parrafos" || ruta.startsWith("parrafos.")) {
    return `copy.localParrafos${ruta.slice("parrafos".length)}`;
  }
  const campo = ruta.split(".")[0] ?? "";
  return CAMPOS_DE_COPY.has(campo) ? `copy.${ruta}` : ruta;
}

/** Los finales de frase donde se puede cortar sin partir una frase a la mitad. */
const FINAL_DE_FRASE = new Set([".", "!", "?"]);

/** El fallo de una traducción concreta, con la ruta que lo rompió. */
class Fallo extends Error {}

/**
 * Recorta un texto que no cabe en su tope. El máximo sale de `topeDe` —la misma
 * tabla que mata la página en `publicable.ts`, sin copiar ni una cifra—, y el
 * corte, por este orden: el último final de frase antes del tope, el último
 * espacio —nunca a mitad de palabra— o ninguno de los dos, y entonces el texto se
 * rechaza como antes. Un texto que ya cabe se devuelve tal cual, carácter a
 * carácter: no se recorta para «redondear» una frase.
 *
 * Recortar en el último final de frase puede dejar el texto más corto de lo que
 * pide el tope, y por eso el modelo recibe los máximos en la petición: el recorte
 * es la red, no la forma normal de trabajar.
 */
function recortarAlTope(texto: string, ruta: string): string {
  const tope = topeDe(rutaPublicada(ruta));
  if (tope === null) return texto;
  const letras = [...texto];
  if (letras.length <= tope.max) return texto;

  const dentro = letras.slice(0, tope.max);
  let corte = 0;
  for (let i = dentro.length - 1; i >= 0 && corte === 0; i -= 1) {
    if (FINAL_DE_FRASE.has(dentro[i] ?? "")) corte = i + 1;
  }
  if (corte === 0) {
    for (let i = dentro.length - 1; i >= 0 && corte === 0; i -= 1) {
      if (dentro[i] === " ") corte = i;
    }
  }
  const recortado = corte > 0 ? dentro.slice(0, corte).join("").trim() : "";
  if (recortado === "") {
    throw new Fallo(
      `${ruta}: ${letras.length} caracteres con tope ${tope.max} y sin final de frase ni espacio donde cortar`,
    );
  }
  return recortado;
}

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
    carta: {
      familias: plan.carta.familias.map((familia) => ({
        nombre: familia.nombre,
        platos: familia.platos.map((plato) => ({
          nombre: plato.nombre,
          descripcion: plato.descripcion,
        })),
      })),
    },
    localTitulo: plan.copy.localTitulo,
    horarioTitulo: plan.copy.horarioTitulo,
    horarioNota: plan.copy.horarioNota,
    testimonio: plan.datos.testimonio === null ? null : { texto: plan.datos.testimonio.texto },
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
      condicion: oferta.condicion,
      tituloObjeciones: oferta.tituloObjeciones,
      objeciones: oferta.objeciones.map((objecion) => ({ ...objecion })),
    };
  }
  return textos;
}

/**
 * La descripción de un hueco del contrato, con el máximo de su campo pegado. El
 * máximo sale de `topeDe`, la tabla de `publicable.ts`: si mañana cambia un tope,
 * la petición cambia con él. Un campo sin tope en la tabla (los metadatos) se
 * queda con su descripción tal cual.
 */
function hueco(descripcion: string, ruta: string): string {
  const tope = topeDe(rutaPublicada(ruta));
  return tope === null ? descripcion : `${descripcion} (máximo ${tope.max} caracteres)`;
}

/** La plantilla del contrato: la forma del original, con qué va en cada hueco. */
function esquemaDeTraduccion(original: TextosEs): string {
  const plantilla: Record<string, unknown> = {
    titular: hueco("el titular, en inglés, sin punto final", "titular"),
    entradilla: hueco("la entradilla, en inglés", "entradilla"),
    llamadaPrimaria: hueco(
      "el botón sólido de la portada, en inglés, en dos o tres palabras",
      "llamadaPrimaria",
    ),
    llamadaSecundaria: hueco(
      "el botón de al lado, en inglés, en dos o tres palabras",
      "llamadaSecundaria",
    ),
    parrafos: original.parrafos.map((_, indice) =>
      hueco("un párrafo, en inglés, el mismo número que el original", `parrafos.${indice}`),
    ),
    navegacion: original.navegacion.map((_, indice) => ({
      etiqueta: hueco("la etiqueta del enlace, en inglés", `navegacion.${indice}.etiqueta`),
    })),
    cartaTitulo: hueco("el título de la sección de la carta, en inglés", "cartaTitulo"),
    cartaNota: hueco("la nota pequeña de la carta, en inglés", "cartaNota"),
    carta: {
      familias: original.carta.familias.map((familia, f) => ({
        nombre: hueco(
          "el nombre de la familia de la carta, en inglés, tal cual el original",
          `carta.familias.${f}.nombre`,
        ),
        platos: familia.platos.map((_, p) => ({
          nombre: hueco("el nombre del plato, en inglés", `carta.familias.${f}.platos.${p}.nombre`),
          descripcion: hueco(
            "la descripción del plato, en inglés; el precio no se traduce",
            `carta.familias.${f}.platos.${p}.descripcion`,
          ),
        })),
      })),
    },
    localTitulo: hueco("el título de la sección del local, en inglés", "localTitulo"),
    horarioTitulo: hueco("el título de la sección de horario, en inglés", "horarioTitulo"),
    horarioNota: hueco("la nota pequeña del horario, en inglés", "horarioNota"),
    testimonioTitulo: hueco("el título de la sección del testimonio, en inglés", "testimonioTitulo"),
    testimonio:
      original.testimonio === null
        ? null
        : {
            texto: hueco(
              "lo que dice el cliente, en inglés, sin cambiar lo que afirma",
              "testimonio.texto",
            ),
          },
    cierre: {
      titulo: hueco("el título del cierre, en inglés", "cierre.titulo"),
      texto: hueco("el texto del cierre, en inglés", "cierre.texto"),
      accion: hueco("la llamada a la acción del cierre, en inglés", "cierre.accion"),
    },
  };
  if (original.oferta !== undefined) {
    plantilla.oferta = {
      tituloIncluye: hueco("el título de «qué incluye», en inglés", "oferta.tituloIncluye"),
      incluye: original.oferta.incluye.map((_, indice) =>
        hueco("una línea de lo que incluye, en inglés", `oferta.incluye.${indice}`),
      ),
      rotuloPrecio: hueco(
        "el rótulo del precio, en inglés; la cifra no se traduce",
        "oferta.rotuloPrecio",
      ),
      condicion: hueco("la condición del precio, en inglés", "oferta.condicion"),
      tituloObjeciones: hueco("el título de las objeciones, en inglés", "oferta.tituloObjeciones"),
      objeciones: original.oferta.objeciones.map((_, indice) => ({
        pregunta: hueco(
          "la pregunta, en inglés, terminada en «?»",
          `oferta.objeciones.${indice}.pregunta`,
        ),
        respuesta: hueco("la respuesta, en inglés", `oferta.objeciones.${indice}.respuesta`),
      })),
    };
  }
  plantilla.fotos = original.fotos.map((_, indice) => ({
    alt: hueco("el alt de la foto, en inglés", `fotos.${indice}.alt`),
  }));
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
    "Traduce el sentido, no las palabras: un modismo o juego de palabras se resuelve con lo que un redactor inglés escribiría en su lugar, no con su equivalente literal. Ejemplo: «Se entra a las ocho y se sale con la boca cerrada» no es «You come in at eight and leave with your mouth shut» —que en inglés significa que el paciente no puede hablar— sino algo como «In at eight, out with your best smile» o una frase llana con la misma idea de discreción. Si no hay forma natural, escribe una frase llana con la misma idea. Nada de añadir promesas que el español no hace ni de cambiar el tono.",
    "No añadas ni quites datos: mismos nombres propios, precios, cifras, plazos y teléfonos.",
    `Conserva la longitud aproximada: ningún campo puede separarse más de un ${Math.round(
      TOLERANCIA_LONGITUD * 100,
    )} % en caracteres de su original en español.`,
    "Ningún campo puede pasar de su máximo en caracteres: va escrito junto a cada hueco del contrato, y lo que se pase se recorta.",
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

/**
 * Un texto traducido: presente, no vacío y —si el original pasa de etiqueta— sin
 * separarse más de la tolerancia. El original corto no se mide por proporción:
 * solo se le pide algo dentro y que quepa en su tope de `publicable.ts`. Si se
 * pasa del tope se recorta (`recortarAlTope`): una traducción que nace por encima
 * del máximo la mata `TextoNoPublicable` entera y en silencio.
 */
function textoTraducido(valor: unknown, ruta: string, original: string): string {
  if (typeof valor !== "string") throw new Fallo(`${ruta}: falta o no es texto`);
  const limpio = valor.trim();
  if (limpio === "") throw new Fallo(`${ruta}: está vacío`);
  const base = largo(original.trim());
  if (base === 0) return recortarAlTope(limpio, ruta);
  if (base < UMBRAL_PROPORCION) return recortarAlTope(limpio, ruta);
  const cuantos = largo(limpio);
  // La proporción se mide sobre lo que devolvió el modelo, antes de recortar: un
  // texto que se dobla en inglés no se arregla cortándolo, se rechaza.
  if (Math.abs(cuantos - base) / base > TOLERANCIA_LONGITUD) {
    throw new Fallo(`${ruta}: ${cuantos} caracteres frente a ${base} del original`);
  }
  return recortarAlTope(limpio, ruta);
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
 * Un texto que el español puede no tener: el `alt` de una foto y la descripción de
 * un plato. Vacío en español significa «no se sabe», no «no se tradujo»: se queda
 * vacío y no tumba la página, pero tampoco se rellena con algo que nadie escribió.
 */
function textoOpcional(valor: unknown, ruta: string, original: string): string {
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

/**
 * La carta entera, familia a familia y plato a plato: las mismas familias y los
 * mismos platos, en el mismo orden. Una familia o un plato de menos deja la carta
 * medio en español y tumba la traducción, igual que un párrafo de menos. Cuando el
 * español no tiene carta —una landing no la lleva— no hay nada que comprobar.
 */
function cartaTraducida(
  valor: unknown,
  ruta: string,
  original: TextosEs["carta"]["familias"],
): { familias: FamiliaCartaEn[] } {
  if (original.length === 0) return { familias: [] };

  const carta = exigirObjeto(valor, ruta);
  const familias = exigirLista(carta.familias, `${ruta}.familias`);
  if (familias.length !== original.length) {
    throw new Fallo(
      `${ruta}.familias: trae ${familias.length} familias y el original ${original.length}`,
    );
  }
  return {
    familias: familias.map((cruda, f) => {
      const familia = exigirObjeto(cruda, `${ruta}.familias.${f}`);
      const suya = original[f] ?? { nombre: "", platos: [] };
      const platos = exigirLista(familia.platos, `${ruta}.familias.${f}.platos`);
      if (platos.length !== suya.platos.length) {
        throw new Fallo(
          `${ruta}.familias.${f}.platos: trae ${platos.length} platos y el original ${suya.platos.length}`,
        );
      }
      return {
        nombre: textoTraducido(familia.nombre, `${ruta}.familias.${f}.nombre`, suya.nombre),
        platos: platos.map((crudo, p) => {
          const plato = exigirObjeto(crudo, `${ruta}.familias.${f}.platos.${p}`);
          const suyo = suya.platos[p] ?? { nombre: "", descripcion: "" };
          return {
            nombre: textoTraducido(
              plato.nombre,
              `${ruta}.familias.${f}.platos.${p}.nombre`,
              suyo.nombre,
            ),
            descripcion: textoOpcional(
              plato.descripcion,
              `${ruta}.familias.${f}.platos.${p}.descripcion`,
              suyo.descripcion,
            ),
          };
        }),
      };
    }),
  };
}

/**
 * El testimonio. La forma la manda el español: si no lo tiene, el inglés tampoco
 * —y lo que devuelva el modelo en ese hueco se descarta—, y si lo tiene, se
 * traduce lo que dice el cliente. El autor no se pide ni se lee: es un nombre
 * propio, no se traduce, y una vuelta rara del modelo («Marta R., la dueña»)
 * dejaría la página entera sin inglés. `planEnIdioma` lo reutiliza del español.
 */
function testimonioTraducido(
  valor: unknown,
  ruta: string,
  original: { texto: string } | null,
): { texto: string } | null {
  if (original === null) return null;
  const par = exigirObjeto(valor, ruta);
  return { texto: textoTraducido(par.texto, `${ruta}.texto`, original.texto) };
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
    carta: cartaTraducida(raiz.carta, "carta", original.carta.familias),
    localTitulo: textoTraducido(raiz.localTitulo, "localTitulo", original.localTitulo),
    horarioTitulo: textoTraducido(raiz.horarioTitulo, "horarioTitulo", original.horarioTitulo),
    horarioNota: textoTraducido(raiz.horarioNota, "horarioNota", original.horarioNota),
    testimonioTitulo: textoTraducido(
      raiz.testimonioTitulo,
      "testimonioTitulo",
      original.testimonioTitulo,
    ),
    testimonio: testimonioTraducido(raiz.testimonio, "testimonio", original.testimonio),
    cierre: {
      titulo: textoTraducido(cierre.titulo, "cierre.titulo", original.cierre.titulo),
      texto: textoTraducido(cierre.texto, "cierre.texto", original.cierre.texto),
      accion: textoTraducido(cierre.accion, "cierre.accion", original.cierre.accion),
    },
    fotos: fotos.map((item, indice) => {
      const foto = exigirObjeto(item, `fotos.${indice}`);
      return { alt: textoOpcional(foto.alt, `fotos.${indice}.alt`, fotosOriginal[indice]?.alt ?? "") };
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

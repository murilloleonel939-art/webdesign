// La página en cada idioma. El español es el original y el inglés es su
// traducción ya validada (fase 1): aquí solo se elige cuál se pinta. Lo que no
// viaja en la traducción —el ancla de un enlace, la foto, la cifra, los datos
// comprobables— se reutiliza del plan en español.
import type { Idioma, Plan } from "./tipos.ts";

/**
 * La etiqueta de la navegación en inglés, por su ancla. No se toma del plan
 * traducido: `copy.navegacion` lo arma el motor con una lista cerrada de anclas
 * (`copy.ts`), así que su inglés también lo es. Pedírselo al traductor dejaba
 * huecos —una lista más corta, una etiqueta devuelta tal cual— y un hueco en la
 * navegación es una palabra en español en la cabecera.
 */
const NAVEGACION_EN: Record<string, string> = {
  "#carta": "The menu",
  "#local": "The place",
  "#horario": "Hours",
  "#incluye": "What's included",
  "#precio": "Price",
  "#cierre": "Get in touch",
};

/**
 * Los días del horario, en inglés. El horario no es copy: lo escribe el cliente
 * («Lunes a sábado», «6:00 — 13:00») y no pasa por el traductor. Se traduce solo
 * lo que se sabe —los siete días y sus dos conectores— y lo que no se sabe se
 * queda como está: medio día traducido se lee peor que el original.
 */
const DIAS_EN: Record<string, string> = {
  lunes: "Monday",
  martes: "Tuesday",
  miércoles: "Wednesday",
  jueves: "Thursday",
  viernes: "Friday",
  sábado: "Saturday",
  domingo: "Sunday",
  a: "to",
  y: "and",
};

/** Una frase de días («Lunes a sábado») en inglés, o tal cual si no se sabe. */
export function diasEnIngles(frase: string): string {
  const palabras = frase.trim().split(/\s+/);
  const traducidas: string[] = [];
  for (const palabra of palabras) {
    const ingles = DIAS_EN[palabra.toLowerCase()];
    if (ingles === undefined) return frase;
    traducidas.push(ingles);
  }
  return traducidas.length === 0 ? frase : traducidas.join(" ");
}

/**
 * El plan con sus textos visibles en `idioma`, listo para el mismo lienzo. Sin
 * traducción —o pidiendo español— devuelve el plan tal cual: una página medio
 * traducida no existe, así que o está entera o no está.
 *
 * Lo que el inglés no trae se queda como está: el nombre, la dirección y la
 * cifra de cada plato son datos, no copy. El horario se traduce solo en sus días,
 * que se resuelven sin modelo porque son siete palabras.
 */
export function planEnIdioma(plan: Plan, idioma: Idioma): Plan {
  const en = plan.en;
  if (idioma !== "en" || en === undefined) return plan;

  const navegacion = plan.copy.navegacion.map((enlace, indice) => ({
    // El ancla manda: es fija y no depende de que el traductor devuelva la lista
    // entera. Lo que no esté en la tabla (un enlace puesto por el cliente) usa la
    // etiqueta traducida de su posición.
    etiqueta: NAVEGACION_EN[enlace.ancla] ?? en.navegacion[indice]?.etiqueta ?? enlace.etiqueta,
    ancla: enlace.ancla,
  }));

  // La carta: se cambia lo que se lee y se deja el precio donde estaba. Lo que el
  // inglés no traiga de una familia o un plato se queda en español antes que
  // desaparecer: `validarTextosEn` ya no deja llegar aquí una carta a medias.
  const familiasEn = en.carta?.familias ?? [];
  const carta = {
    familias: plan.carta.familias.map((familia, f) => {
      const traducida = familiasEn[f];
      return {
        nombre: traducida?.nombre ?? familia.nombre,
        platos: familia.platos.map((plato, p) => {
          const suyo = traducida?.platos[p];
          return {
            ...plato,
            nombre: suyo?.nombre ?? plato.nombre,
            descripcion: suyo?.descripcion ?? plato.descripcion,
          };
        }),
      };
    }),
  };

  // El testimonio no se inventa: si el español no tiene, el inglés tampoco. Y el
  // autor se queda el del español, carácter a carácter: es un nombre propio, no
  // texto que traducir, y el inglés solo trae lo que dice el cliente.
  const testimonioOriginal = plan.datos.testimonio;
  const testimonio =
    testimonioOriginal === null
      ? null
      : { texto: en.testimonio?.texto ?? testimonioOriginal.texto, autor: testimonioOriginal.autor };

  const traducido: Plan = {
    ...plan,
    datos: {
      ...plan.datos,
      horario: plan.datos.horario.map((tramo) => ({ ...tramo, dia: diasEnIngles(tramo.dia) })),
      testimonio,
    },
    carta,
    copy: {
      ...plan.copy,
      titular: en.titular,
      entradilla: en.entradilla,
      llamadaPrimaria: en.llamadaPrimaria,
      llamadaSecundaria: en.llamadaSecundaria,
      localParrafos: [...en.parrafos],
      navegacion,
      cartaTitulo: en.cartaTitulo,
      cartaNota: en.cartaNota,
      localTitulo: en.localTitulo,
      horarioTitulo: en.horarioTitulo,
      horarioNota: en.horarioNota,
      testimonioTitulo: en.testimonioTitulo,
      cierre: { ...en.cierre },
    },
    fotos: plan.fotos.map((foto, indice) => ({ ...foto, alt: en.fotos[indice]?.alt ?? foto.alt })),
  };

  // El bloque de la oferta se cambia entero: es la parte que más se lee y la que
  // no puede quedar a medias entre dos idiomas. La cifra no viaja en el inglés
  // —es un dato del cliente, no copy— y se reutiliza del español tal cual, sin
  // reformatear: «2.400.000 COP» no se convierte en «2.4 million COP».
  const ofertaOriginal = plan.oferta;
  const oferta = en.oferta;
  if (ofertaOriginal === undefined || oferta === undefined) return traducido;
  return {
    ...traducido,
    oferta: {
      ...oferta,
      cifra: ofertaOriginal.cifra,
      incluye: [...oferta.incluye],
      objeciones: oferta.objeciones.map((objecion) => ({ ...objecion })),
    },
  };
}

/**
 * Los metadatos de la página en `idioma`: lo que va en el `<title>` y en la
 * `description`. Los del inglés no son una traducción de los del español: los
 * escribe la traducción, porque un titular corto no siempre sirve de título.
 */
export function metadatosDe(plan: Plan, idioma: Idioma): { titulo: string; descripcion: string } {
  const en = plan.en;
  if (idioma === "en" && en !== undefined) {
    return { titulo: en.metaTitulo, descripcion: en.metaDescripcion };
  }
  return { titulo: `${plan.datos.nombre} · ${plan.oficio}`, descripcion: plan.copy.entradilla };
}

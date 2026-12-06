// Lo que la página dice en inglés y no viene del plan: los rótulos del lienzo
// —el `aria-label` de la navegación, el título del sitio, el botón del mapa— y
// las dos frases de datos que se arman con una cifra. No pasan por el traductor
// porque no son texto del cliente, y no pueden quedarse en español en una página
// que se anuncia en inglés.
import type { Idioma } from "./tipos.ts";

export type TextosInterfaz = {
  /** `aria-label` de la navegación de la cabecera. */
  secciones: string;
  /** Título de la columna del sitio, junto al horario. */
  dondeEstamos: string;
  /** Botón del mapa. */
  verEnMapa: string;
  /** Lo que se dice cuando el plan no trae ni un tramo de horario. */
  llamaAntes: string;
  /** Los datos del local con una cifra dentro. */
  mesas: (cuantas: number) => string;
  abiertoDesde: (apertura: number) => string;
};

const ES: TextosInterfaz = {
  secciones: "Secciones de la página",
  dondeEstamos: "Dónde estamos",
  verEnMapa: "Ver en el mapa",
  llamaAntes: "Llama antes de venir y te confirmamos.",
  mesas: (cuantas) => `${cuantas} mesas`,
  abiertoDesde: (apertura) => `abierto desde ${apertura}`,
};

const EN: TextosInterfaz = {
  secciones: "Page sections",
  dondeEstamos: "Where we are",
  verEnMapa: "See it on the map",
  llamaAntes: "Call before you come and we will confirm.",
  mesas: (cuantas) => `${cuantas} tables`,
  abiertoDesde: (apertura) => `open since ${apertura}`,
};

/** Los rótulos del lienzo en `idioma`. */
export function textosInterfaz(idioma: Idioma): TextosInterfaz {
  return idioma === "en" ? EN : ES;
}

// Enlaces del plan publicable: el plan llega del navegador y un `javascript:` en
// `mapa` o en un ancla de la navegación acabaría dentro de un `href`. Se valida
// por esquema permitido y, en las anclas, contra las secciones que la página
// tiene de verdad.
import { TODAS_LAS_SECCIONES, anclaDe } from "./plan.ts";

/** Las anclas que existen en la página: una por sección del plan (`#carta`, `#local`…). */
const ANCLAS_REALES = new Set(TODAS_LAS_SECCIONES.map((id) => anclaDe(id)));

/** Los únicos esquemas que se publican: web segura, teléfono y correo. */
const ESQUEMAS = new Set(["https:", "tel:", "mailto:"]);

/**
 * `true` solo si el valor es un enlace que se puede poner en un `href` publicado:
 * `https:`, `tel:`, `mailto:` o un ancla `#` de las reales. `false` para
 * `javascript:`, `data:`, `//host`, rutas relativas, cualquier otro esquema y la
 * cadena vacía (un enlace ausente no es un enlace seguro, es un campo vacío).
 */
export function urlEnlaceSegura(valor: string): boolean {
  if (typeof valor !== "string") return false;
  const limpio = valor.trim();
  if (limpio === "") return false;
  // Controles y espacios en crudo: ningún enlace real los lleva y abren la puerta
  // a `jav\tascript:` y compañía.
  if (/[\u0000-\u001f\u007f]/.test(limpio) || /\s/.test(limpio)) return false;
  if (limpio.startsWith("#")) return ANCLAS_REALES.has(limpio);
  // `//evil.com` es una URL relativa al esquema: hereda el host que la sirve.
  if (limpio.startsWith("//")) return false;
  try {
    return ESQUEMAS.has(new URL(limpio).protocol);
  } catch {
    // Sin esquema (rutas y textos sueltos) `URL` lanza: no es un enlace publicable.
    return false;
  }
}

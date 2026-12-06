// Ejecuta las medidas dentro de la página usando las MISMAS funciones de color
// que prueba tests/contraste.test.mjs: se serializan y se inyectan en el ámbito
// de la expresión, así no hay dos implementaciones de WCAG que puedan divergir.

import {
  parsearColor,
  mezclarSobre,
  luminancia,
  ratioContraste,
  nivelWCAG,
  formatoRgb,
} from './color.mjs';
import { medidasDeLaPagina } from './medidas-en-pagina.mjs';
import { evaluar } from './cdp.mjs';

const AYUDAS = [parsearColor, mezclarSobre, luminancia, ratioContraste, nivelWCAG, formatoRgb];

export function expresionMedidas() {
  const funciones = AYUDAS.map((fn) => fn.toString()).join('\n\n');
  return `(() => {\n${funciones}\n\nreturn (${medidasDeLaPagina.toString()})();\n})()`;
}

// `consentimiento` es el bloque de auditoría del cierre del banner. Se adjunta a
// las medidas para que el cierre quede documentado en el mismo sitio que lo que
// condiciona, y no en un JSON aparte que se puede perder.
export async function medirPagina(cdp, sessionId, { consentimiento = null } = {}) {
  const medidas = await evaluar(cdp, sessionId, expresionMedidas());
  if (!medidas || typeof medidas !== 'object') {
    throw new Error('La página no devolvió medidas (Runtime.evaluate vacío)');
  }
  if (consentimiento) {
    medidas.consentimiento = consentimiento;
    medidas.medicion_contaminada = Boolean(consentimiento.medicion_contaminada);
  }
  return medidas;
}

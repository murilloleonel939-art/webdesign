// ¿Lo que se midió es una página de error del navegador y no un sitio?
//
// Cuando Chromium no puede completar una navegación —certificado autofirmado,
// DNS, TLS— deja la pestaña en chrome-error://chromewebdata/ y pinta su propia
// pantalla. Esa pantalla se puede medir y puntuar como si fuera un sitio real, y
// de ahí salen notas de 5.3 de una página vacía. El predicado es puro: decide con
// la url_final y con las medidas ya tomadas, sin tocar el navegador.
//
// El campo de palabras es el que produce lib/medidas-en-pagina.mjs:
// `palabras_primer_viewport`.

export const ESQUEMAS_DE_ERROR = ['chrome-error:', 'about:', 'data:'];

export const CAMPO_PALABRAS = 'palabras_primer_viewport';

export function esPaginaDeError({ urlFinal, medidas } = {}) {
  const url = String(urlFinal ?? '');
  const esquema = ESQUEMAS_DE_ERROR.find((prefijo) => url.toLowerCase().startsWith(prefijo));

  if (esquema) {
    return {
      esError: true,
      motivo: `Chromium quedó en una página de error (${esquema}) en lugar del sitio: url_final «${url}»`,
    };
  }

  const palabras = medidas?.[CAMPO_PALABRAS];
  if (typeof palabras === 'number' && Number.isFinite(palabras) && palabras === 0) {
    return {
      esError: true,
      motivo: `la página no tiene una sola palabra de texto visible (${CAMPO_PALABRAS} = 0): url_final «${url}»`,
    };
  }

  return { esError: false, motivo: null };
}

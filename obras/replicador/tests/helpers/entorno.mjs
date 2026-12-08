// Utilidades compartidas por las pruebas: correr el replicador sobre la fixture
// una sola vez y dejar el resultado listo para todas las comprobaciones.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { replicar } from '../../replicar.mjs';

export const RAIZ = path.resolve(import.meta.dirname, '..', '..');
export const FIXTURE = path.join(RAIZ, 'tests', 'fixtures', 'pagina-real.html');
export const BRIEF = path.join(RAIZ, 'tests', 'fixtures', 'brief-taller.json');
export const FOTOS = path.join(RAIZ, 'tests', 'fixtures', 'fotos');
export const URL_FIXTURE = `file://${FIXTURE}`;

export function temporal(nombre) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `replicador-${nombre}-`));
}

let promesa = null;

// Corre el replicador una vez y reparte el resultado. Dos corridas completas
// (referencia y réplica medidas en Chromium) tardan; repetirlas por cada prueba
// no aporta nada.
export function correr(entrada = {}) {
  if (promesa) return promesa;
  const salida = temporal('fixture-salida');
  promesa = replicar({
    url: entrada.url || URL_FIXTURE,
    rutaBrief: entrada.brief || BRIEF,
    carpetaFotos: entrada.fotos || FOTOS,
    carpetaSalida: salida,
  }).then(({ informe, escrito }) => {
    const html = fs.readFileSync(escrito.index, 'utf8');
    const css = fs.readFileSync(escrito.estilos, 'utf8');
    return {
      informe,
      escrito,
      dir: salida,
      index: escrito.index,
      html,
      css,
      texto: textoPlano(html),
      textoReferencia: textoPlano(fs.readFileSync(FIXTURE, 'utf8')),
    };
  });
  return promesa;
}

// Texto visible de un HTML: sin etiquetas, sin scripts ni estilos, con los
// espacios colapsados. Sirve para preguntar si una frase de la referencia
// sobrevivió en la réplica.
export function textoPlano(html) {
  return String(html)
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function frases(texto, minimo = 25) {
  return texto
    .split(/(?<=[.!?])\s+|\u2022|\n/)
    .map((f) => f.trim())
    .filter((f) => f.length >= minimo);
}

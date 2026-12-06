// Ayudas sin criterio de negocio: escape, slugs, fechas y lectura de JSON.

import fs from 'node:fs';

export const esc = (valor) =>
  String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const sinAcentos = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Slug para nombres de carpeta y URL: solo a-z0-9 y guiones.
export const slug = (texto) =>
  sinAcentos(texto)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'obra';

export const marcaDeTiempo = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export const esTexto = (valor) => typeof valor === 'string' && valor.trim().length > 0;

export const texto = (valor) => (esTexto(valor) ? valor.trim() : null);

export function leerJson(ruta, porDefecto = null) {
  try {
    return JSON.parse(fs.readFileSync(ruta, 'utf8'));
  } catch {
    return porDefecto;
  }
}

// Primer objeto JSON de un texto. Los modelos envuelven el JSON en ``` o en una
// frase; esto lo rescata sin creer que todo el texto es JSON.
export function primerJson(textoCrudo) {
  const limpio = String(textoCrudo ?? '').replace(/```(?:json)?/gi, '');
  const inicio = limpio.indexOf('{');
  if (inicio === -1) return null;
  let profundidad = 0;
  let enCadena = false;
  let escape = false;
  for (let i = inicio; i < limpio.length; i += 1) {
    const c = limpio[i];
    if (enCadena) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') enCadena = false;
      continue;
    }
    if (c === '"') enCadena = true;
    else if (c === '{') profundidad += 1;
    else if (c === '}') {
      profundidad -= 1;
      if (profundidad === 0) {
        try {
          return JSON.parse(limpio.slice(inicio, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

// Reintento con espera corta: un 429 del proveedor no es un fallo del cliente.
export async function conReintentos(tarea, { intentos = 2, esperaMs = 800 } = {}) {
  let ultimo;
  for (let i = 0; i < intentos; i += 1) {
    try {
      return await tarea(i);
    } catch (error) {
      ultimo = error;
      if (error && error.reintentable === false) throw error;
      if (i < intentos - 1 && esperaMs) await dormir(esperaMs);
    }
  }
  throw ultimo;
}

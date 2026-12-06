// Carga y validación de la rúbrica. Los pesos viven en rubrica.json para que se
// puedan cambiar sin tocar código; aquí solo se comprueba que la tabla es válida.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export const RUTA_RUBRICA = path.join(AQUI, '..', 'rubrica.json');

// Orden y nombres de las 10 dimensiones. Si rubrica.json no las trae todas, es un error.
export const DIMENSIONES_ESPERADAS = [
  'claridad',
  'jerarquia',
  'estetica',
  'consistencia',
  'legibilidad',
  'navegacion',
  'semantica',
  'adaptabilidad',
  'confianza',
  'cta',
];

const TOLERANCIA_PESOS = 1e-6;

export function validarRubrica(datos, origen = 'rubrica.json') {
  if (!datos || typeof datos !== 'object') {
    throw new Error(`Rúbrica inválida (${origen}): el contenido no es un objeto`);
  }
  const dimensiones = datos.dimensiones;
  if (!Array.isArray(dimensiones) || !dimensiones.length) {
    throw new Error(`Rúbrica inválida (${origen}): falta la lista "dimensiones"`);
  }

  const vistos = [];
  let suma = 0;
  for (const [indice, dimension] of dimensiones.entries()) {
    const donde = `${origen} → dimensiones[${indice}]`;
    if (!dimension || typeof dimension !== 'object') {
      throw new Error(`Rúbrica inválida (${donde}): no es un objeto`);
    }
    if (typeof dimension.id !== 'string' || !dimension.id) {
      throw new Error(`Rúbrica inválida (${donde}): falta "id"`);
    }
    if (vistos.includes(dimension.id)) {
      throw new Error(`Rúbrica inválida (${donde}): id repetido "${dimension.id}"`);
    }
    if (typeof dimension.peso !== 'number' || !Number.isFinite(dimension.peso) || dimension.peso <= 0) {
      throw new Error(
        `Rúbrica inválida (${donde} "${dimension.id}"): "peso" debe ser un número mayor que 0`
      );
    }
    vistos.push(dimension.id);
    suma += dimension.peso;
  }

  const faltan = DIMENSIONES_ESPERADAS.filter((id) => !vistos.includes(id));
  const sobran = vistos.filter((id) => !DIMENSIONES_ESPERADAS.includes(id));
  if (faltan.length) {
    throw new Error(`Rúbrica inválida (${origen}): faltan dimensiones: ${faltan.join(', ')}`);
  }
  if (sobran.length) {
    throw new Error(`Rúbrica inválida (${origen}): dimensiones desconocidas: ${sobran.join(', ')}`);
  }

  if (Math.abs(suma - 100) > TOLERANCIA_PESOS) {
    throw new Error(
      `Rúbrica inválida (${origen}): los pesos suman ${redondear(suma, 4)}% y deben sumar exactamente 100% ` +
        `(diferencia: ${redondear(suma - 100, 4)})`
    );
  }

  return {
    ...datos,
    dimensiones: dimensiones.map((d) => ({
      ...d,
      nombre: d.nombre || d.id,
      peso: d.peso,
      fraccion: d.peso / 100,
    })),
  };
}

export function cargarRubrica(ruta = RUTA_RUBRICA) {
  let crudo;
  try {
    crudo = fs.readFileSync(ruta, 'utf8');
  } catch (error) {
    throw new Error(`No pude leer la rúbrica en ${ruta}: ${error.message}`);
  }
  let datos;
  try {
    datos = JSON.parse(crudo);
  } catch (error) {
    throw new Error(`La rúbrica ${ruta} no es JSON válido: ${error.message}`);
  }
  return validarRubrica(datos, path.basename(ruta));
}

function redondear(n, decimales) {
  const f = Math.pow(10, decimales);
  return Math.round((n + Number.EPSILON) * f) / f;
}

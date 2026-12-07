// Juicio visual de la obra publicada.
//
// La nota de la rúbrica es reproducible pero ciega a lo que ve una persona: una
// página plana puede sacar 9.7 mientras una que vende se queda en 7.6. Aquí se
// pide una segunda lectura, con la captura delante, y se guarda APARTE: en
// `informe.json` el campo `juicio` acompaña a la nota, nunca la sustituye.
//
// Si no hay captura, no hay juicio (`null`). Si el juez falla, se guarda su error
// (`{ error }`) y el resto del informe sigue igual.

import fs from 'node:fs';
import path from 'node:path';

// Nombres que el calificador y las corridas manuales ya usan para la captura de
// escritorio de una página.
export const NOMBRES_CAPTURA = ['captura-escritorio.png', 'captura.png', 'captura-hero.png'];

export function capturaDeObra(directorio) {
  if (!directorio) return null;
  for (const nombre of NOMBRES_CAPTURA) {
    const ruta = path.join(directorio, nombre);
    if (fs.existsSync(ruta)) return ruta;
  }
  return null;
}

// El juez vive en el calificador, que es otro proyecto del mismo repo. Se importa
// por ruta en tiempo de ejecución (no en la cabecera) para que el estudio siga
// arrancando aunque el calificador no esté montado.
export async function juezDelCalificador(cfg) {
  const ruta = path.join(cfg.calificador || '', 'lib', 'juez.mjs');
  const modulo = await import(ruta);
  return (captura) => modulo.juzgar(captura);
}

export async function juzgarObra({ directorio, juzgar }) {
  const captura = capturaDeObra(directorio);
  if (!captura) return null;
  if (typeof juzgar !== 'function') return { error: 'No hay juez disponible.' };

  try {
    const resultado = await juzgar(fs.readFileSync(captura));
    return { captura: path.basename(captura), ...resultado };
  } catch (error) {
    return { captura: path.basename(captura), error: error && error.message ? error.message : String(error) };
  }
}

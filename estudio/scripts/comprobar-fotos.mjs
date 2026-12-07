// Comprobación contra la API REAL de Unsplash.
//
// Esto no es una prueba de unidad: pide de verdad, con la clave de verdad, y
// enseña sección por sección qué consulta ganó, cuántos resultados trajo y qué
// alt salió elegido. Sirve para lo que los fixtures no pueden probar: que
// Unsplash tenga inventario para esas palabras.
//
//   node scripts/comprobar-fotos.mjs
//
// La clave se lee de UNSPLASH_ACCESS_KEY o de ~/.unsplash.env. Nunca se imprime.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { conseguirFotos, esAltGenerico, palabraEnAlt, planDeFotos } from '../lib/fotos.mjs';

const AQUI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export const ENCARGOS = [
  {
    titulo: 'taller mecánico en Medellín',
    encargo: {
      negocio: { nombre: 'Taller Los Pinos', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
      areas: [{ titulo: 'Mantenimiento' }, { titulo: 'Diagnóstico' }],
    },
  },
  {
    titulo: 'floristería en Bogotá',
    encargo: {
      negocio: { nombre: 'Floristería La Rosa', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
      areas: [{ titulo: 'Ramos' }, { titulo: 'Eventos' }],
    },
  },
  {
    titulo: 'clínica dental en Cali',
    encargo: {
      negocio: { nombre: 'Clínica Dental Sur', tipo: 'clínica dental', ciudad: 'Cali', pais: 'Colombia' },
      areas: [{ titulo: 'Ortodoncia' }, { titulo: 'Limpieza' }],
    },
  },
];

// La clave, sin imprimirla nunca. Primero el entorno; si no está, el archivo.
export function claveDeEntorno() {
  if (process.env.UNSPLASH_ACCESS_KEY) return process.env.UNSPLASH_ACCESS_KEY.trim();
  try {
    const texto = fs.readFileSync(path.join(os.homedir(), '.unsplash.env'), 'utf8');
    const linea = texto.match(/^\s*UNSPLASH_ACCESS_KEY\s*=\s*(.+)$/m);
    if (linea) return linea[1].trim().replace(/^["']|["']$/g, '');
  } catch {
    // Sin archivo se sigue con el entorno, que ya se miró arriba.
  }
  return null;
}

const recortar = (texto, largo = 72) => {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
  return limpio.length > largo ? `${limpio.slice(0, largo - 1)}…` : limpio;
};

// Corre los encargos contra la API real y devuelve el texto del informe y si
// pasó. No lanza por una sección vacía: lo cuenta y sigue, como haría el
// estudio, para que se vea el cuadro completo de una vez.
export async function comprobar({ encargos = ENCARGOS, clave, fetchImpl = fetch, maxConsultas } = {}) {
  if (!clave) throw new Error('Falta la clave de Unsplash: define UNSPLASH_ACCESS_KEY.');
  const lineas = [];
  const fallos = [];
  let peticiones = 0;

  for (const { titulo, encargo } of encargos) {
    const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'comprobar-fotos-'));
    const plan = planDeFotos(encargo);
    let resultado;
    try {
      resultado = await conseguirFotos({
        encargo,
        cfg: { biblioteca, unsplash: clave },
        fetchImpl,
        maxConsultas,
      });
    } catch (error) {
      lineas.push(`\n### ${titulo}`);
      lineas.push(`  ✖ no se consiguió ninguna foto: ${error.message}`);
      fallos.push(`${titulo}: ${error.message}`);
      continue;
    }

    peticiones += resultado.peticiones ?? 0;
    lineas.push(`\n### ${titulo}`);
    for (const paso of resultado.plan) {
      const alt = paso.alt ? `"${recortar(paso.alt)}"` : '(ninguna)';
      const ganadora = paso.ganadora ? `ganó «${paso.ganadora}»` : 'SIN FOTO';
      lineas.push(`  ${paso.seccion.padEnd(10)} ${ganadora} · ${paso.resultados} resultados · alt: ${alt}`);
      for (const intento of paso.intentos) {
        lineas.push(`  ${''.padEnd(10)} falló «${intento.consulta}»: ${intento.motivo}`);
      }

      const palabras = paso.palabras || [];
      if (!paso.ganadora) fallos.push(`${titulo}/${paso.seccion}: sección sin foto`);
      else if (esAltGenerico(paso.alt)) fallos.push(`${titulo}/${paso.seccion}: alt genérico «${paso.alt}»`);
      else if (!palabraEnAlt(paso.alt, palabras)) fallos.push(`${titulo}/${paso.seccion}: alt sin el oficio «${paso.alt}»`);
    }
    lineas.push(`  peticiones a Unsplash: ${resultado.peticiones ?? '?'} · secciones con foto: ${resultado.fotos.length}/${plan.length}`);
    if (resultado.fotos.length !== plan.length) fallos.push(`${titulo}: ${resultado.fotos.length}/${plan.length} secciones con foto`);
  }

  lineas.push(`\nPeticiones totales: ${peticiones}`);
  const alcance =
    encargos.length === 3
      ? 'los tres encargos'
      : encargos.length === 1
        ? 'el encargo pedido'
        : `los ${encargos.length} encargos`;
  lineas.push(
    fallos.length
      ? `\nNO PASA (${fallos.length} fallos):\n  - ${fallos.join('\n  - ')}`
      : `\nPASA: cinco secciones con foto y todos los alts del oficio en ${alcance}.`
  );
  return { ok: fallos.length === 0, fallos, texto: lineas.join('\n'), peticiones, encargos: encargos.length };
}

const esPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esPrincipal) {
  const clave = claveDeEntorno();
  if (!clave) {
    console.error('No hay clave de Unsplash (UNSPLASH_ACCESS_KEY ni ~/.unsplash.env).');
    process.exit(2);
  }

  // Cuota antes de empezar: la clave gratuita da 50 peticiones a la hora y una
  // corrida de tres encargos gasta unas dieciséis. Si no hay cuota, se dice y se
  // sale limpio en vez de dejar secciones vacías que parecen un defecto del
  // código.
  const cuota = await fetch('https://api.unsplash.com/search/photos?query=probe&per_page=1', {
    headers: { authorization: `Client-ID ${clave}`, 'accept-version': 'v1' },
  });
  const restante = Number(cuota.headers.get('x-ratelimit-remaining'));
  if (!cuota.ok) {
    console.error(`Unsplash respondió ${cuota.status} con ${restante} peticiones restantes: no hay cuota para medir.`);
    process.exit(3);
  }

  // `--solo=1` corre un solo encargo (0 taller, 1 floristería, 2 clínica): con
  // cuota justa, es la forma de tener la corrida completa y literal.
  const solo = process.argv.slice(2).find((a) => a.startsWith('--solo='));
  const indice = solo ? Number(solo.split('=')[1]) : null;
  const encargos = indice === null ? ENCARGOS : [ENCARGOS[indice]];
  if (indice !== null && !encargos[0]) {
    console.error(`No hay encargo ${indice}: hay 0..${ENCARGOS.length - 1}.`);
    process.exit(2);
  }

  const { ok, texto } = await comprobar({ clave, encargos });
  console.log(texto);
  console.log(`Cuota de Unsplash al empezar: ${restante} peticiones disponibles.`);
  console.log(`\nDirectorio del estudio: ${AQUI}`);
  process.exit(ok ? 0 : 1);
}

// Argumentos de línea de comandos. Un fallo de uso sale con código 2 y el texto
// de ayuda: nunca genera media página y luego se queja.

export const USO = `Uso:
  node generar.mjs --brief <ruta> --estructura <nombre> --salida <carpeta>
  node generar.mjs --brief <ruta> --todas [--salida <carpeta>]

Opciones:
  --brief <ruta>        brief JSON del cliente (obligatorio)
  --estructura <nombre> genera solo esa estructura
  --todas               genera todas las estructuras en salida/<nombre>
  --salida <carpeta>    carpeta de destino (por defecto salida/<estructura>)
  --ayuda               muestra esta ayuda
`;

const CON_VALOR = new Set(['--brief', '--estructura', '--salida']);

export class ErrorDeUso extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeUso';
  }
}

export function parsearArgumentos(argv) {
  const opciones = { brief: null, estructura: null, salida: null, todas: false, ayuda: false };

  for (let i = 0; i < argv.length; i += 1) {
    const argumento = argv[i];
    if (argumento === '--ayuda' || argumento === '-h') {
      opciones.ayuda = true;
      continue;
    }
    if (argumento === '--todas') {
      opciones.todas = true;
      continue;
    }
    if (CON_VALOR.has(argumento)) {
      const valor = argv[i + 1];
      if (valor === undefined || valor.startsWith('--')) {
        throw new ErrorDeUso(`falta el valor de ${argumento}`);
      }
      opciones[argumento.slice(2)] = valor;
      i += 1;
      continue;
    }
    throw new ErrorDeUso(`argumento desconocido: ${argumento}`);
  }

  if (opciones.ayuda) return opciones;
  if (!opciones.brief) throw new ErrorDeUso('falta --brief');
  if (opciones.todas && opciones.estructura) {
    throw new ErrorDeUso('--todas y --estructura se excluyen');
  }
  if (!opciones.todas && !opciones.estructura) {
    throw new ErrorDeUso('indica --estructura <nombre> o --todas');
  }

  return opciones;
}

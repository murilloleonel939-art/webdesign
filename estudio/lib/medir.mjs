// Medición de un sitio, delegada al calificador.
//
// Se reutiliza el CLI (`calificar.mjs --json`) en vez de reimplementar la
// medición: un proceso por URL, y al terminar el proceso muere también su
// Chromium. Una URL a la vez, nunca en paralelo: cada navegador se come la
// memoria del contenedor.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { LIMITES } from './config.mjs';
import { primerJson } from './util.mjs';

// Mismo criterio que lib/pagina-error.mjs del calificador, aplicado solo a la
// url_final: el estudio no puede contar como medición buena una pantalla de
// error del navegador. Se repite aquí en vez de importarlo para no acoplar los
// dos proyectos ni exigir que el calificador esté montado al arrancar.
const ESQUEMAS_DE_ERROR = ['chrome-error:', 'about:', 'data:'];

// El CLI del calificador escribe el motivo real de su fallo en stderr. Si solo se
// informa el código de salida, una corrida entera de diez sitios falla con el
// mismo mensaje mudo y no hay forma de saber qué pasó. Se recorta por el final
// —donde está la causa— y se colapsan las líneas repetidas para que quepa en una
// línea de informe.
export function detalleDeError(stderr, limite = 600) {
  const limpio = String(stderr ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
  if (!limpio) return 'El medidor no escribió nada en stderr.';
  return limpio.length > limite ? `…${limpio.slice(-limite)}` : limpio;
}

// Techo para el cierre ordenado del CLI. Su cierre pide Browser.close (hasta 3 s)
// y luego espera la salida real de Chromium (hasta 5 s): 8 s. Cortarlo antes con
// SIGKILL deja a Chromium —que vive en su propio grupo, no en el del CLI— vivo y
// huérfano, y el pid 1 del contenedor no lo recoge: de ahí salían los zombis.
export const ESPERA_CIERRE_ORDENADO = 8_000;
export const ESPERA_TRAS_SIGKILL = 2_000;

// Espera la salida de verdad —el evento `exit`—, no un setTimeout fijo que solo
// diría que pasó el tiempo.
export function esperarSalida(hijo, limiteMs) {
  if (!hijo || hijo.pid === undefined) return Promise.resolve(true);
  if (hijo.exitCode !== null || hijo.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolver) => {
    const temporizador = setTimeout(() => resolver(false), limiteMs);
    hijo.once('exit', () => {
      clearTimeout(temporizador);
      resolver(true);
    });
  });
}

// Matanza de último recurso: el grupo entero, no solo el padre. El hijo se lanza
// con detached, así que -pid alcanza a lo que haya abierto él; matar al padre y
// nada más deja hijos sueltos.
export function matarGrupo(hijo) {
  if (!hijo || hijo.pid === undefined) return false;
  try {
    process.kill(-hijo.pid, 'SIGKILL');
    return true;
  } catch {
    try {
      hijo.kill('SIGKILL');
      return true;
    } catch {
      return false;
    }
  }
}

// Ejecución real del CLI. Aislada para poder inyectar una falsa en los tests.
export function correrCalificador({
  script,
  url,
  cwd,
  env,
  timeoutMs,
  esperaCierreMs = ESPERA_CIERRE_ORDENADO,
  esperaTrasKillMs = ESPERA_TRAS_SIGKILL,
}) {
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, [script, '--json', url], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Grupo de procesos propio: si hay que matar, -pid se lleva también a los
      // hijos que abrió el CLI y no quedan sueltos.
      detached: true,
    });

    let salida = '';
    let errores = '';
    let vencido = false;

    const temporizador = setTimeout(async () => {
      vencido = true;
      // 1. Cierre ordenado: SIGTERM hace que el CLI cierre Chromium por CDP y
      //    salga por su propio pie.
      try {
        hijo.kill('SIGTERM');
      } catch {
        /* ya había muerto */
      }
      // 2. Solo si tras el techo sigue vivo, se mata el grupo completo.
      const salio = await esperarSalida(hijo, esperaCierreMs);
      if (!salio) {
        matarGrupo(hijo);
        await esperarSalida(hijo, esperaTrasKillMs);
      }
    }, timeoutMs);

    hijo.stdout.on('data', (trozo) => {
      salida += trozo;
    });
    hijo.stderr.on('data', (trozo) => {
      errores += trozo;
    });

    hijo.on('error', (error) => {
      clearTimeout(temporizador);
      resolver({ codigo: null, salida, errores: `${errores}${error.message}`, vencido });
    });

    hijo.on('close', (codigo) => {
      clearTimeout(temporizador);
      resolver({ codigo, salida, errores, vencido });
    });
  });
}

// El CLI deja la captura dentro de su cwd, y la corrida borra ese cwd al
// terminar. Si no se copia antes, la captura se pierde y el juicio visual de la
// página —que necesita el PNG— se queda sin nada que mirar.
export const NOMBRE_CAPTURA = 'captura-escritorio.png';

export function capturaDeCorrida(cwd, sitio) {
  const rutas = [];
  const archivo = sitio?.capturas?.escritorio?.archivo;
  if (archivo) rutas.push(path.resolve(cwd, archivo));
  if (sitio?.slug) rutas.push(path.join(cwd, 'informes', 'calificador', sitio.slug, NOMBRE_CAPTURA));

  for (const ruta of rutas) {
    try {
      if (fs.statSync(ruta).size > 0) return ruta;
    } catch {
      /* siguiente candidata */
    }
  }
  return null;
}

// Copia la captura de la corrida al destino pedido. Nunca lanza: la captura es
// control de calidad, no un requisito para que la medición valga.
export function guardarCaptura(cwd, sitio, destino) {
  if (!destino) return { captura: null, captura_error: null };

  const origen = capturaDeCorrida(cwd, sitio);
  if (!origen) return { captura: null, captura_error: 'El medidor no dejó ninguna captura de la página.' };

  try {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(origen, destino);
    return { captura: destino, captura_error: null };
  } catch (error) {
    return { captura: null, captura_error: `No se pudo copiar la captura: ${error.message}` };
  }
}

export async function medirUrl(
  { url, cfg, timeoutMs = LIMITES.sitio_ms, capturaDestino = null, capturaCarpeta = null },
  { ejecutar = correrCalificador } = {}
) {
  const inicio = Date.now();
  // Nombre corto, y corto importa: el cwd de la corrida aloja el perfil de
  // Chromium y, con el esquema anterior (`corrida-<ms>-<6>`), la ruta crecía hasta
  // romper el límite del socket AF_UNIX de instancia única.
  const cwd = path.join(cfg.mediciones, `r-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(cwd, { recursive: true });

  try {
    const resultado = await ejecutar({
      script: path.join(cfg.calificador, 'calificar.mjs'),
      url,
      cwd,
      env: { ...process.env, CALIFICADOR_CHROME: process.env.CALIFICADOR_CHROME || process.env.CHROMIUM_PATH || '' },
      timeoutMs,
    });

    if (resultado.vencido) {
      return {
        url,
        ok: false,
        nota: null,
        error: `Timeout de ${Math.round(timeoutMs / 1000)} s`,
        duracion_ms: Date.now() - inicio,
      };
    }

    const datos = primerJson(resultado.salida);
    const sitio = datos?.sitios?.[0];
    if (!sitio) {
      return {
        url,
        ok: false,
        nota: null,
        error: `El medidor no devolvió informe (código ${resultado.codigo}). ${detalleDeError(resultado.errores)}`,
        duracion_ms: Date.now() - inicio,
      };
    }
    if (!sitio.ok) {
      return {
        url,
        ok: false,
        nota: null,
        error: sitio.error || 'El sitio no se pudo medir.',
        duracion_ms: Date.now() - inicio,
      };
    }

    // Defensa: si el calificador devolviera ok con una url_final de error, no es
    // una medición. Se descarta como fallida y se guarda el motivo.
    const urlFinal = sitio.url_final || url;
    const esquemaDeError = ESQUEMAS_DE_ERROR.find((prefijo) =>
      String(urlFinal).toLowerCase().startsWith(prefijo)
    );
    if (esquemaDeError) {
      return {
        url,
        url_final: urlFinal,
        ok: false,
        nota: null,
        error: `El medidor terminó en una página de error del navegador (${urlFinal}), no en el sitio.`,
        duracion_ms: Date.now() - inicio,
      };
    }

    // La captura va con el nombre que el propio medidor le dio al sitio, salvo
    // que el llamador pida una ruta exacta (la carpeta de la obra).
    const slug = sitio.slug || null;
    const destino = capturaDestino || (capturaCarpeta && slug ? path.join(capturaCarpeta, `${slug}.png`) : null);
    const copia = guardarCaptura(cwd, sitio, destino);

    return {
      url,
      url_final: urlFinal,
      slug,
      ok: true,
      nota: sitio.puntuacion?.nota_final ?? null,
      dimensiones: sitio.puntuacion?.dimensiones
        ? Object.fromEntries(
            Object.entries(sitio.puntuacion.dimensiones).map(([clave, valor]) => [clave, valor?.nota ?? null])
          )
        : null,
      kit: sitio.kit_diseno || null,
      ...copia,
      duracion_ms: Date.now() - inicio,
    };
  } catch (error) {
    return { url, ok: false, nota: null, error: error.message, duracion_ms: Date.now() - inicio };
  } finally {
    // El informe de cada corrida es material de trabajo, no entrega: no se
    // acumula en disco.
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

// Mide en serie, respetando el tope de sitios. Un fallo no detiene la lista.
export async function medirEnSerie(
  urls,
  { cfg, limite = LIMITES.medidos, alMedir = null, ejecutar, capturaCarpeta = null } = {}
) {
  const mediciones = [];
  for (const url of urls.slice(0, limite)) {
    const opciones = { url, cfg, capturaCarpeta };
    const medicion = await medirUrl(opciones, ejecutar ? { ejecutar } : undefined);
    mediciones.push(medicion);
    if (alMedir) alMedir(medicion, mediciones.length);
  }
  return mediciones;
}

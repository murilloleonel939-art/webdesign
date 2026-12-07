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

// Ejecución real del CLI. Aislada para poder inyectar una falsa en los tests.
export function correrCalificador({ script, url, cwd, env, timeoutMs }) {
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, [script, '--json', url], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let salida = '';
    let errores = '';
    let vencido = false;
    let matanza = null;

    const temporizador = setTimeout(() => {
      vencido = true;
      // SIGTERM hace que el CLI cierre Chromium y salga; si a los 5 s sigue, se
      // mata el grupo entero.
      hijo.kill('SIGTERM');
      matanza = setTimeout(() => {
        try {
          process.kill(-hijo.pid, 'SIGKILL');
        } catch {
          hijo.kill('SIGKILL');
        }
      }, 5_000);
    }, timeoutMs);

    hijo.stdout.on('data', (trozo) => {
      salida += trozo;
    });
    hijo.stderr.on('data', (trozo) => {
      errores += trozo;
    });

    hijo.on('error', (error) => {
      clearTimeout(temporizador);
      if (matanza) clearTimeout(matanza);
      resolver({ codigo: null, salida, errores: `${errores}${error.message}`, vencido });
    });

    hijo.on('close', (codigo) => {
      clearTimeout(temporizador);
      if (matanza) clearTimeout(matanza);
      resolver({ codigo, salida, errores, vencido });
    });
  });
}

export async function medirUrl(
  { url, cfg, timeoutMs = LIMITES.sitio_ms },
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
      return { url, ok: false, nota: null, error: 'Timeout de 60 s', duracion_ms: Date.now() - inicio };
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

    return {
      url,
      url_final: urlFinal,
      ok: true,
      nota: sitio.puntuacion?.nota_final ?? null,
      dimensiones: sitio.puntuacion?.dimensiones
        ? Object.fromEntries(
            Object.entries(sitio.puntuacion.dimensiones).map(([clave, valor]) => [clave, valor?.nota ?? null])
          )
        : null,
      kit: sitio.kit_diseno || null,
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
export async function medirEnSerie(urls, { cfg, limite = LIMITES.medidos, alMedir = null, ejecutar } = {}) {
  const mediciones = [];
  for (const url of urls.slice(0, limite)) {
    const medicion = await medirUrl({ url, cfg }, ejecutar ? { ejecutar } : undefined);
    mediciones.push(medicion);
    if (alMedir) alMedir(medicion, mediciones.length);
  }
  return mediciones;
}

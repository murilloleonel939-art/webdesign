// Cliente mínimo de Chrome DevTools Protocol sobre el WebSocket nativo de Node 24.
// No usa Playwright ni Puppeteer: lanza Chromium headless y habla CDP a mano.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Respaldo del entorno de desarrollo. En Docker se define CHROMIUM_PATH.
export const RUTA_CHROMIUM_POR_DEFECTO =
  '/root/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome';

export function dormir(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// Orden de preferencia: la variable propia del calificador, luego la genérica que
// define la imagen Docker, y por último el binario de Playwright del host.
export function rutaChromium() {
  const ruta =
    process.env.CALIFICADOR_CHROME || process.env.CHROMIUM_PATH || RUTA_CHROMIUM_POR_DEFECTO;
  if (!fs.existsSync(ruta)) {
    throw new Error(
      `No encuentro Chromium en ${ruta}. Definí CHROMIUM_PATH o CALIFICADOR_CHROME con la ruta al binario.`
    );
  }
  return ruta;
}

// --- Registro de navegadores vivos -----------------------------------------
// Un Chromium que pierde la conexión CDP sigue vivo y se come la memoria. Todo
// navegador que se lanza queda apuntado aquí para poder matarlo en bloque si el
// proceso termina, o si llega un SIGTERM del orquestador.

const ABIERTOS = new Set();

export function navegadoresAbiertos() {
  return ABIERTOS.size;
}

// Cierre de emergencia, síncrono y sin await: solo sirve para el instante en que
// el proceso ya se está yendo. El cierre ordenado es `navegador.cerrar()`.
function matarGrupoSync(proceso) {
  if (!proceso || proceso.exitCode !== null || proceso.signalCode !== null) return false;
  try {
    // Chromium se lanza en su propio grupo (detached), así que -pid alcanza a
    // zygote, renderers y utility processes, no solo al padre.
    process.kill(-proceso.pid, 'SIGKILL');
    return true;
  } catch {
    try {
      proceso.kill('SIGKILL');
      return true;
    } catch {
      return false;
    }
  }
}

export async function cerrarTodos() {
  await Promise.all([...ABIERTOS].map((navegador) => navegador.cerrar()));
}

let centinelaInstalado = false;

// Si el servidor muere sin pasar por el cierre ordenado, los hijos detached no
// se van solos: el evento `exit` es la última red.
function instalarCentinela() {
  if (centinelaInstalado) return;
  centinelaInstalado = true;
  process.on('exit', () => {
    for (const navegador of ABIERTOS) matarGrupoSync(navegador.proceso);
  });
}

function esperarExit(proceso, limiteMs) {
  if (proceso.exitCode !== null || proceso.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolver) => {
    const temporizador = setTimeout(() => resolver(false), limiteMs);
    proceso.once('exit', () => {
      clearTimeout(temporizador);
      resolver(true);
    });
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.secuencia = 0;
    this.pendientes = new Map();
    this.cerrado = false;
    ws.addEventListener('message', (evento) => this._alRecibir(evento));
    ws.addEventListener('close', () => {
      this.cerrado = true;
      for (const [, pendiente] of this.pendientes) {
        pendiente.rechazar(new Error('La conexión CDP se cerró'));
      }
      this.pendientes.clear();
    });
  }

  _alRecibir(evento) {
    let mensaje;
    try {
      mensaje = JSON.parse(typeof evento.data === 'string' ? evento.data : String(evento.data));
    } catch {
      return;
    }
    if (mensaje.id === undefined) return; // evento, no respuesta: no los usamos
    const pendiente = this.pendientes.get(mensaje.id);
    if (!pendiente) return;
    this.pendientes.delete(mensaje.id);
    if (mensaje.error) {
      pendiente.rechazar(new Error(`CDP ${pendiente.metodo}: ${mensaje.error.message}`));
    } else {
      pendiente.resolver(mensaje.result || {});
    }
  }

  enviar(metodo, params = {}, sessionId) {
    if (this.cerrado) return Promise.reject(new Error('La conexión CDP está cerrada'));
    const id = ++this.secuencia;
    const carga = { id, method: metodo, params };
    if (sessionId) carga.sessionId = sessionId;
    return new Promise((resolver, rechazar) => {
      const temporizador = setTimeout(() => {
        if (this.pendientes.delete(id)) {
          rechazar(new Error(`Timeout de ${metodo} tras ${TIEMPO_ESPERA_CDP} ms`));
        }
      }, TIEMPO_ESPERA_CDP);
      this.pendientes.set(id, {
        metodo,
        resolver: (valor) => {
          clearTimeout(temporizador);
          resolver(valor);
        },
        rechazar: (error) => {
          clearTimeout(temporizador);
          rechazar(error);
        },
      });
      this.ws.send(JSON.stringify(carga));
    });
  }
}

const TIEMPO_ESPERA_CDP = 180_000;
const ESPERA_CIERRE_LIMPIO = 5_000; // Browser.close → salida del proceso
const ESPERA_TRAS_SIGKILL = 2_000;

async function esperarArchivo(ruta, limiteMs) {
  const inicio = Date.now();
  while (Date.now() - inicio < limiteMs) {
    if (fs.existsSync(ruta)) {
      const contenido = fs.readFileSync(ruta, 'utf8').trim();
      if (contenido) return contenido;
    }
    await dormir(100);
  }
  throw new Error(`Chromium no escribió ${ruta} en ${limiteMs} ms`);
}

// Cierre ordenado: pedir Browser.close, esperar a que el proceso salga y, si no
// sale, matarlo. Devuelve un objeto con lo que pasó para poder auditarlo.
async function cerrarNavegador(estado) {
  if (estado.cerrado) return estado.cierre;
  estado.cerrado = true;
  // El registro guarda el envoltorio público, no el estado interno: hay que
  // borrar exactamente el mismo objeto que se añadió.
  if (estado.publico) ABIERTOS.delete(estado.publico);
  estado.publico = null;
  if (estado.quitarCentinela) {
    process.removeListener('exit', estado.quitarCentinela);
    estado.quitarCentinela = null;
  }

  const cierre = { limpio: false, sigkill: false };

  // 1. Cierre limpio por CDP, antes de tocar el WebSocket.
  if (estado.cdp && !estado.cdp.cerrado) {
    try {
      await Promise.race([
        estado.cdp.enviar('Browser.close'),
        new Promise((resolver) => setTimeout(resolver, 3_000)),
      ]);
      cierre.limpio = true;
    } catch {
      /* el navegador ya no escucha: seguimos al plan B */
    }
  }

  // 2. Cerrar el WebSocket para no dejar handles abiertos.
  try {
    estado.ws?.close();
  } catch {
    /* ya estaba cerrado */
  }

  // 3. Esperar la salida real del proceso, no el cierre de la conexión.
  const salio = await esperarExit(estado.proceso, ESPERA_CIERRE_LIMPIO);

  // 4. Si sigue vivo, matar el grupo entero (padre + zygote + renderers).
  if (!salio) {
    cierre.sigkill = matarGrupoSync(estado.proceso);
    await esperarExit(estado.proceso, ESPERA_TRAS_SIGKILL);
  }

  try {
    fs.rmSync(estado.perfil, { recursive: true, force: true });
  } catch {
    /* el perfil temporal lo limpia el sistema */
  }

  estado.cierre = cierre;
  return cierre;
}

// Chromium necesita poder escribir su perfil (historial, caché, DevToolsActivePort).
// En el contenedor el proceso corre como uid 10001 y su HOME no siempre es
// escribible, así que el perfil se crea dentro del cwd de la corrida y se prueba
// escribiendo un archivo: si falla, el error dice exactamente eso y no se lanza
// Chromium para que muera con un mensaje genérico.
export function prepararPerfil({ base = process.cwd() } = {}) {
  const perfil = path.join(base, '.perfil-chromium');
  try {
    fs.mkdirSync(perfil, { recursive: true });
    const prueba = path.join(perfil, '.prueba');
    fs.writeFileSync(prueba, 'ok');
    fs.rmSync(prueba, { force: true });
  } catch (error) {
    throw new Error(
      `No pude crear un directorio de perfil escribible para Chromium en ${perfil}: ${error.message}`
    );
  }
  return perfil;
}

// Prueba de escritura real: `mkdir` puede funcionar y el directorio seguir sin
// admitir archivos. Es lo mismo que necesita Chromium para su perfil.
function esDirectorioEscribible(ruta) {
  try {
    fs.mkdirSync(ruta, { recursive: true });
    const prueba = path.join(ruta, '.prueba');
    fs.writeFileSync(prueba, 'ok');
    fs.rmSync(prueba, { force: true });
    return true;
  } catch {
    return false;
  }
}

// Chromium no hereda el entorno del proceso: heredarlo es lo que lo mataba en el
// contenedor, donde HOME=/app es de root y el proceso corre con un uid que no
// puede escribir ahí. Su crashpad necesita crear la base de datos de fallos bajo
// $HOME y, cuando no puede, aborta antes de abrir CDP con el mensaje
// "chrome_crashpad_handler: --database is required" (el síntoma que se veía en
// producción: nunca aparecía DevToolsActivePort). Todo lo que Chromium escribe
// fuera del perfil —home, config, caché y temporales— se redirige a dentro del
// perfil, que ya está probado como escribible.
export function entornoDeChromium(perfil) {
  const destinos = {
    HOME: path.join(perfil, '.hogar'),
    XDG_CONFIG_HOME: path.join(perfil, '.config'),
    XDG_CACHE_HOME: path.join(perfil, '.cache'),
    TMPDIR: path.join(perfil, '.tmp'),
    fallos: path.join(perfil, '.fallos'),
  };
  const imposibles = Object.values(destinos).filter((destino) => !esDirectorioEscribible(destino));
  if (imposibles.length) {
    throw new Error(
      `No pude preparar el entorno escribible de Chromium dentro de ${perfil}: ${imposibles.join(', ')}`
    );
  }
  const env = { ...process.env };
  for (const clave of ['HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'TMPDIR']) {
    env[clave] = destinos[clave];
  }
  return { env, fallos: destinos.fallos };
}

export async function lanzarNavegador({ chrome, perfil: perfilDado, esperaArranqueMs = 20_000 } = {}) {
  const binario = chrome || rutaChromium();
  // Con perfil explícito se usa tal cual (ya existe: lo preparó quien llama); sin
  // él se cae al temporal del sistema, que sirve para el host de desarrollo.
  const perfil = perfilDado || fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-perfil-'));
  fs.mkdirSync(perfil, { recursive: true });
  const { env, fallos } = entornoDeChromium(perfil);
  const proceso = spawn(
    binario,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--mute-audio',
      // El reportador de fallos necesita un --database escribible: si no lo tiene,
      // Chromium se niega a arrancar. Se apaga y, si algo lo reactivara, sus
      // volcados van dentro del perfil y no a un HOME ajeno.
      '--disable-breakpad',
      '--disable-crash-reporter',
      `--crash-dumps-dir=${fallos}`,
      `--user-data-dir=${perfil}`,
      'about:blank',
    ],
    // detached: Chromium encabeza su propio grupo de procesos para que un
    // SIGKILL a -pid se lleve también a sus hijos.
    // env explícito: nunca el del proceso, que en el contenedor no es escribible.
    { stdio: ['ignore', 'ignore', 'pipe'], detached: true, env }
  );

  const estado = {
    proceso,
    perfil,
    ws: null,
    cdp: null,
    cerrado: false,
    cierre: null,
    quitarCentinela: null,
  };

  let stderr = '';
  proceso.stderr.setEncoding('utf8');
  proceso.stderr.on('data', (trozo) => {
    stderr += trozo;
  });

  // Red de seguridad: si el proceso Node desaparece sin llamar a cerrar(),
  // el handler de `exit` mata el grupo de forma síncrona.
  instalarCentinela();
  estado.quitarCentinela = () => matarGrupoSync(proceso);
  process.on('exit', estado.quitarCentinela);

  const publico = {
    proceso,
    estaCerrado: () => estado.cerrado,
    cerrar: () => cerrarNavegador(estado),
  };
  estado.publico = publico;
  ABIERTOS.add(publico);

  try {
    const puertoTexto = await esperarArchivo(path.join(perfil, 'DevToolsActivePort'), esperaArranqueMs);
    const puerto = parseInt(puertoTexto.split('\n')[0], 10);
    if (!Number.isFinite(puerto)) {
      throw new Error(`Puerto de depuración inválido: ${JSON.stringify(puertoTexto)}`);
    }

    const respuesta = await fetch(`http://127.0.0.1:${puerto}/json/version`);
    if (!respuesta.ok) throw new Error(`/json/version respondió ${respuesta.status}`);
    const info = await respuesta.json();
    const urlWs = info.webSocketDebuggerUrl;
    if (!urlWs) throw new Error('Chromium no publicó webSocketDebuggerUrl');

    const ws = new WebSocket(urlWs);
    await new Promise((resolver, rechazar) => {
      const limite = setTimeout(() => rechazar(new Error('No pude abrir el WebSocket de CDP')), 10_000);
      ws.addEventListener('open', () => {
        clearTimeout(limite);
        resolver();
      });
      ws.addEventListener('error', () => {
        clearTimeout(limite);
        rechazar(new Error('Error abriendo el WebSocket de CDP'));
      });
    });

    const cdp = new Cdp(ws);
    estado.ws = ws;
    estado.cdp = cdp;

    // El mismo objeto que entra en el registro es el que se devuelve, para que
    // borrarlo después sea exactamente el mismo objeto.
    publico.cdp = cdp;
    publico.puerto = puerto;
    publico.stderr = () => stderr;
    return publico;
  } catch (error) {
    // El diagnóstico se arma antes de cerrar: cerrarNavegador borra el perfil y
    // con él la prueba de escritura que se quiere reportar.
    const hogar = env.HOME;
    const escribible = esDirectorioEscribible(hogar);
    const salida = stderr.trim();
    const detalle = salida
      ? `\nstderr de chromium (${salida.length} caracteres):\n${salida}`
      : '\nchromium no escribió nada en stderr.';
    // Un fallo al arrancar no puede dejar un Chromium a medias.
    await cerrarNavegador(estado);
    throw new Error(
      `${error.message}\nHOME de chromium: ${hogar} (escribible: ${escribible ? 'sí' : 'no'})\n` +
        `perfil: ${perfil}${detalle}`
    );
  }
}

// Crea una pestaña nueva y la deja lista para navegar.
export async function abrirPagina(cdp, { ancho, alto }) {
  const { targetId } = await cdp.enviar('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.enviar('Target.attachToTarget', { targetId, flatten: true });
  await cdp.enviar('Page.enable', {}, sessionId);
  await cdp.enviar('Runtime.enable', {}, sessionId);
  await cdp.enviar(
    'Emulation.setDeviceMetricsOverride',
    { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false },
    sessionId
  );
  return { targetId, sessionId };
}

export async function cerrarPagina(cdp, targetId) {
  try {
    await cdp.enviar('Target.closeTarget', { targetId });
  } catch {
    /* la pestaña pudo cerrarse sola */
  }
}

export async function evaluar(cdp, sessionId, expresion, { awaitPromise = false } = {}) {
  const resultado = await cdp.enviar(
    'Runtime.evaluate',
    {
      expression: expresion,
      returnByValue: true,
      awaitPromise,
      userGesture: false,
      timeout: 120_000,
    },
    sessionId
  );
  if (resultado.exceptionDetails) {
    const detalle = resultado.exceptionDetails;
    const texto = detalle.exception?.description || detalle.text || 'excepción sin mensaje';
    throw new Error(`Error evaluando en la página: ${texto}`);
  }
  return resultado.result?.value;
}

export async function navegarYEsperar(cdp, sessionId, url) {
  await cdp.enviar('Page.navigate', { url }, sessionId);

  // Sondeo explícito en vez de escuchar Page.loadEventFired: el evento puede
  // dispararse antes de que empecemos a escuchar y quedaríamos colgados.
  await evaluar(
    cdp,
    sessionId,
    `(async () => {
      const t0 = Date.now();
      while (document.readyState !== 'complete' && Date.now() - t0 < 45000) {
        await new Promise((r) => setTimeout(r, 100));
      }
      try { await document.fonts.ready; } catch {}
      const imagenes = Array.from(document.images);
      await Promise.race([
        Promise.all(imagenes.map((img) => img.complete ? Promise.resolve() : new Promise((r) => {
          img.addEventListener('load', r, { once: true });
          img.addEventListener('error', r, { once: true });
        }))),
        new Promise((r) => setTimeout(r, 8000)),
      ]);
      await new Promise((r) => setTimeout(r, 500));
      return document.readyState;
    })()`,
    { awaitPromise: true }
  );

  const estado = await evaluar(cdp, sessionId, 'document.readyState');
  if (estado !== 'complete') {
    throw new Error(`La página no terminó de cargar (readyState=${estado})`);
  }
}

export async function capturaPantallaCompleta(cdp, sessionId, rutaSalida, { ancho }) {
  const metricas = await cdp.enviar('Page.getLayoutMetrics', {}, sessionId);
  const tamano = metricas.cssContentSize || metricas.contentSize;
  const alturaPx = Math.min(Math.ceil(tamano.height), 20000);
  const anchoPx = ancho;
  const { data } = await cdp.enviar(
    'Page.captureScreenshot',
    {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: anchoPx, height: alturaPx, scale: 1 },
    },
    sessionId
  );
  fs.writeFileSync(rutaSalida, Buffer.from(data, 'base64'));
  return { ancho: anchoPx, alto: alturaPx, recortada: Math.ceil(tamano.height) > 20000 };
}

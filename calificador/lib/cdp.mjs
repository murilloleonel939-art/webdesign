// Cliente mínimo de Chrome DevTools Protocol sobre el WebSocket nativo de Node 24.
// No usa Playwright ni Puppeteer: lanza Chromium headless y habla CDP a mano.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { leerPng } from './png.mjs';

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

// --- Temporales de Chromium -------------------------------------------------
// El socket de instancia única de Chromium es un AF_UNIX: el núcleo no admite
// rutas de más de 107 caracteres y bind() falla con "Socket path too long".
// Chromium lo crea dentro de TMPDIR, con un id de instancia propio:
//   $TMPDIR/org.chromium.Chromium.<id>/SingletonSocket
// Con TMPDIR dentro del perfil —que en el contenedor cuelga del cwd de la
// corrida— la ruta pasaba de 115 caracteres: Chromium moría antes de escribir
// DevToolsActivePort y el CLI salía con 1 y stdout vacío. Por eso el TMPDIR es un
// directorio corto aparte, bajo el temporal del sistema. El perfil puede seguir
// donde estaba: su ruta larga no rompe nada, solo el socket depende de TMPDIR.

// 10 caracteres de margen sobre los 107 del núcleo (y por debajo de 108).
export const LARGO_MAXIMO_SOCKET = 100;
// El id que Chromium añade a la ruta; en la práctica son 6 caracteres y aquí se
// reservan 8, que es el peor caso.
export const ID_INSTANCIA = 'XXXXXXXX';

export function rutaSocketSingleton(tmpdir, id = ID_INSTANCIA) {
  return `${tmpdir}/org.chromium.Chromium.${id}/SingletonSocket`;
}

export function largoDelSocket(tmpdir, id) {
  return rutaSocketSingleton(tmpdir, id).length;
}

// Candidatos cortos: el temporal del sistema y, si ese no sirve, la memoria
// compartida, que también es un tmpfs escribible en Linux.
export function candidatosTemporales() {
  const corto = () => `calc-${crypto.randomBytes(3).toString('hex')}`;
  return [path.join(os.tmpdir(), corto()), path.join('/dev/shm', corto())];
}

// Comprueba un TMPDIR ya elegido: cabe y es escribible. Devuelve su largo para
// poder reportarlo.
export function verificarTemporal(temporal) {
  const largo = largoDelSocket(temporal);
  if (largo > LARGO_MAXIMO_SOCKET) {
    throw new Error(
      `El TMPDIR de Chromium no cabe: el socket quedaría en ${rutaSocketSingleton(temporal)}, ` +
        `que son ${largo} caracteres (máximo ${LARGO_MAXIMO_SOCKET}). Elegí un TMPDIR más corto.`
    );
  }
  if (!esDirectorioEscribible(temporal)) {
    throw new Error(`El TMPDIR de Chromium no es escribible: ${temporal}`);
  }
  return { temporal, largo };
}

// Elige y crea el TMPDIR corto. Se prueba candidato a candidato: el primero que
// quepa y admita archivos gana. Si ninguno sirve, el error dice qué se probó y
// con qué longitud, no un "falló Chromium" genérico.
export function prepararTemporalDeChromium({ candidatos = candidatosTemporales() } = {}) {
  const descartes = [];
  for (const candidato of candidatos) {
    const largo = largoDelSocket(candidato);
    if (largo > LARGO_MAXIMO_SOCKET) {
      descartes.push(`${candidato} (${largo} caracteres)`);
      continue;
    }
    if (!esDirectorioEscribible(candidato)) {
      descartes.push(`${candidato} (no escribible)`);
      continue;
    }
    return { temporal: candidato, largo };
  }
  throw new Error(
    `No hay ningún TMPDIR lo bastante corto para el socket de Chromium: ` +
      `$TMPDIR/org.chromium.Chromium.${ID_INSTANCIA}/SingletonSocket no puede pasar de ` +
      `${LARGO_MAXIMO_SOCKET} caracteres. Probados: ${descartes.join(', ')}.`
  );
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
  // Un spawn que no llegó a ejecutarse (EAGAIN, ENOMEM) no tiene pid ni va a
  // emitir `exit`: esperarlo sería gastar el techo de tiempo en un proceso que
  // nunca existió.
  if (!proceso || proceso.pid === undefined) return Promise.resolve(true);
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

  // El TMPDIR corto es nuestro: si queda, se acumula un directorio por corrida en
  // /tmp. Se borra igual que el perfil.
  if (estado.temporal) {
    try {
      fs.rmSync(estado.temporal, { recursive: true, force: true });
    } catch {
      /* el temporal lo limpia el sistema */
    }
  }

  estado.cierre = cierre;
  return cierre;
}

// Chromium necesita poder escribir su perfil (historial, caché, DevToolsActivePort).
// El perfil NO puede vivir en el árbol del proyecto: cada corrida local dejaba
// .perfil-chromium/ (27 MB de caché e historial) dentro del repositorio, y ahí se
// versionaba por error. Se crea en el temporal del sistema, que es escribible
// para cualquier uid, y se prueba escribiendo un archivo: si falla, el error dice
// exactamente eso y no se lanza Chromium para que muera con un mensaje genérico.
// `base` existe solo para los tests, que quieren el perfil dentro de su temporal.
export function prepararPerfil({ base } = {}) {
  const perfil = base
    ? path.join(base, '.perfil-chromium')
    : fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-perfil-'));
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
// fuera del perfil —home, config, caché y fallos— se redirige a dentro del
// perfil, que ya está probado como escribible.
//
// TMPDIR es la excepción: no puede vivir en el perfil porque Chromium cuelga ahí
// el socket de instancia única y la ruta se pasa del límite de AF_UNIX. Se pasa
// un temporal corto y aparte, ya verificado.
export function entornoDeChromium(perfil, { temporal } = {}) {
  if (!temporal) {
    throw new Error(
      'entornoDeChromium necesita un temporal corto para TMPDIR; usá prepararTemporalDeChromium().'
    );
  }
  verificarTemporal(temporal);
  const destinos = {
    HOME: path.join(perfil, '.hogar'),
    XDG_CONFIG_HOME: path.join(perfil, '.config'),
    XDG_CACHE_HOME: path.join(perfil, '.cache'),
    fallos: path.join(perfil, '.fallos'),
  };
  const imposibles = Object.values(destinos).filter((destino) => !esDirectorioEscribible(destino));
  if (imposibles.length) {
    throw new Error(
      `No pude preparar el entorno escribible de Chromium dentro de ${perfil}: ${imposibles.join(', ')}`
    );
  }
  const env = { ...process.env };
  for (const clave of ['HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME']) {
    env[clave] = destinos[clave];
  }
  env.TMPDIR = temporal;
  return { env, fallos: destinos.fallos };
}

export async function lanzarNavegador({
  chrome,
  perfil: perfilDado,
  temporal: temporalDado,
  esperaArranqueMs = 20_000,
} = {}) {
  const binario = chrome || rutaChromium();
  // Con perfil explícito se usa tal cual (ya existe: lo preparó quien llama); sin
  // él se cae al temporal del sistema, que sirve para el host de desarrollo.
  const perfil = perfilDado || fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-perfil-'));
  const perfilPropio = !perfilDado;
  fs.mkdirSync(perfil, { recursive: true });
  // El TMPDIR se decide y se comprueba antes de lanzar nada: si el socket no cabe,
  // el error dice la ruta y su largo en vez de dejar morir a Chromium en FATAL.
  let temporal = null;
  let env = null;
  let fallos = null;
  try {
    ({ temporal } = temporalDado ? verificarTemporal(temporalDado) : prepararTemporalDeChromium());
    ({ env, fallos } = entornoDeChromium(perfil, { temporal }));
  } catch (error) {
    // Todavía no se lanzó nada: lo creado en este intento se borra antes de
    // propagar, para no dejar directorios sueltos ni en /tmp ni en el cwd.
    for (const ruta of [perfilPropio ? perfil : null, temporal]) {
      if (!ruta) continue;
      try {
        fs.rmSync(ruta, { recursive: true, force: true });
      } catch {
        /* nada que limpiar */
      }
    }
    throw error;
  }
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

  // Un spawn que no llega a ejecutarse —EAGAIN cuando no quedan pids, ENOMEM,
  // EACCES— emite `error` en el hijo y, sin oyente, Node lo convierte en una
  // excepción no capturada: el proceso se cae sin pasar por el cierre. Se captura
  // aquí para que ese fallo siga el camino normal (cerrar y propagar con motivo).
  let falloDeSpawn = null;
  const promesaDeSpawn = new Promise((_resolver, rechazar) => {
    proceso.once('error', (error) => {
      falloDeSpawn = error;
      rechazar(error);
    });
  });
  // Si nadie la espera (el arranque siguió por otro lado), no puede quedar como
  // rechazo sin manejar.
  promesaDeSpawn.catch(() => {});

  const estado = {
    proceso,
    perfil,
    temporal,
    ws: null,
    cdp: null,
    cerrado: false,
    cierre: null,
    quitarCentinela: null,
  };

  let stderr = '';
  let avisadoSocket = false;
  proceso.stderr.setEncoding('utf8');
  proceso.stderr.on('data', (trozo) => {
    stderr += trozo;
    // Cuando el que detecta el socket largo es Chromium, la línea propia se emite
    // en cuanto llega: ruta y longitud, además de su stderr.
    if (!avisadoSocket && /Socket path too long/i.test(stderr)) {
      avisadoSocket = true;
      process.stderr.write(`${lineaSocketLargo(stderr, temporal)}\n`);
    }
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
    // El arranque se espera contra el fallo del propio spawn: si el binario no
    // llegó a ejecutarse, no tiene sentido quedarse 20 s aguardando un archivo
    // que nadie va a escribir.
    const puertoTexto = await Promise.race([
      esperarArchivo(path.join(perfil, 'DevToolsActivePort'), esperaArranqueMs),
      promesaDeSpawn,
    ]);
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
    // Si el socket no cupo, además de la línea ya emitida al vuelo, queda en el
    // error con la ruta y el largo: es la causa concreta, no un fallo genérico.
    if (!avisadoSocket && /Socket path too long/i.test(stderr)) {
      avisadoSocket = true;
      process.stderr.write(`${lineaSocketLargo(stderr, temporal)}\n`);
    }
    const socket = /Socket path too long/i.test(stderr)
      ? `\n${lineaSocketLargo(stderr, temporal)}`
      : '';
    // Un fallo al arrancar no puede dejar un Chromium a medias.
    await cerrarNavegador(estado);
    const arranque = falloDeSpawn
      ? `No pude ejecutar Chromium (${binario}): ${falloDeSpawn.message}\n`
      : '';
    throw new Error(
      `${arranque}${error.message}\nHOME de chromium: ${hogar} (escribible: ${escribible ? 'sí' : 'no'})\n` +
        `perfil: ${perfil}\nTMPDIR de chromium: ${temporal} (socket de ${largoDelSocket(temporal)} caracteres, ` +
        `máximo ${LARGO_MAXIMO_SOCKET})${socket}${detalle}`
    );
  }
}

// Línea propia para el caso en que Chromium reporta el socket largo. Se toma la
// ruta de su propio mensaje (es la real, con su id de instancia) y, si no se
// puede leer, la que se calcula con TMPDIR.
export function lineaSocketLargo(stderr, temporal) {
  const coincidencia = String(stderr ?? '').match(/Socket path too long:?\s*([^\s]+)/i);
  const ruta = coincidencia
    ? coincidencia[1].replace(/[.;,]$/, '')
    : rutaSocketSingleton(temporal);
  return `Chromium: el socket de instancia única no cabe: ${ruta} (${ruta.length} caracteres, máximo ${LARGO_MAXIMO_SOCKET})`;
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

// Cajas de las imágenes en coordenadas del documento. La captura es a escala 1
// y desde (0,0), así que estas coordenadas son también las del PNG.
async function cajasDeImagenes(cdp, sessionId) {
  return (
    (await evaluar(
      cdp,
      sessionId,
      `(() => Array.from(document.images).map((img) => {
        const r = img.getBoundingClientRect();
        return { x: r.left + window.scrollX, y: r.top + window.scrollY, ancho: r.width, alto: r.height };
      }))()`
    )) || []
  );
}

// Espera la decodificación real de todas las imágenes, con tope: `decode()`
// resuelve cuando los píxeles están listos, no cuando llega la respuesta. El
// tope existe porque una imagen rota o una red muerta no pueden colgar la
// captura entera.
async function esperarImagenes(cdp, sessionId, topeMs) {
  await evaluar(
    cdp,
    sessionId,
    `(async () => {
      const fotos = Array.from(document.images);
      const todas = Promise.all(fotos.map((img) => img.decode().catch(() => {})));
      const tope = new Promise((r) => setTimeout(r, ${Math.max(0, Math.round(topeMs))}));
      await Promise.race([todas, tope]);
      return fotos.length;
    })()`,
    { awaitPromise: true }
  );
}

// ¿Hay franjas de un solo color dentro de alguna imagen? Es la firma de una
// foto que no llegó a pintarse: el navegador deja el hueco y se ve el fondo.
// Se mira una de cada `paso` columnas para no recorrer 1440 px por fila.
export function franjasPlanas(png, cajas, { altoMinimo = 400, paso = 4 } = {}) {
  const imagen = leerPng(png);
  if (!imagen) return [];

  const encontradas = [];
  for (const caja of cajas) {
    const x0 = Math.max(0, Math.floor(caja.x));
    const x1 = Math.min(imagen.ancho, Math.ceil(caja.x + caja.ancho));
    const y0 = Math.max(0, Math.floor(caja.y));
    const y1 = Math.min(imagen.alto, Math.ceil(caja.y + caja.alto));
    if (x1 - x0 < 8 || y1 - y0 < altoMinimo) continue;

    let inicio = null;
    for (let y = y0; y <= y1; y += 1) {
      let plana = false;
      if (y < y1) {
        const base = (y * imagen.ancho + x0) * 4;
        const r = imagen.pixeles[base];
        const g = imagen.pixeles[base + 1];
        const b = imagen.pixeles[base + 2];
        plana = true;
        for (let x = x0 + paso * 4; x < x1; x += paso * 4) {
          const i = (y * imagen.ancho + x) * 4;
          if (imagen.pixeles[i] !== r || imagen.pixeles[i + 1] !== g || imagen.pixeles[i + 2] !== b) {
            plana = false;
            break;
          }
        }
      }
      if (plana && inicio === null) inicio = y;
      if (!plana && inicio !== null) {
        if (y - inicio > altoMinimo) encontradas.push({ x: x0, y: inicio, alto: y - inicio });
        inicio = null;
      }
    }
  }
  return encontradas;
}

export async function capturaPantallaCompleta(
  cdp,
  sessionId,
  rutaSalida,
  {
    ancho,
    recorrerDocumento = true,
    // Con `recorrerDocumento: false` se reproduce la captura antigua entera:
    // sin scroll, sin espera de decodificación y sin verificación.
    esperaDecodificacionMs = 5000,
    pausaEntreReintentosMs = 600,
    maxReintentos = 2,
  }
) {
  const metricas = await cdp.enviar('Page.getLayoutMetrics', {}, sessionId);
  const tamano = metricas.cssContentSize || metricas.contentSize;
  const alturaPx = Math.min(Math.ceil(tamano.height), 20000);
  const anchoPx = ancho;

  // Recorre el documento en pasos para forzar la decodificación de imágenes que
  // están fuera del primer viewport. Sin este scroll, las imágenes con
  // decoding="async" no llegan a pintarse y la captura fullPage sale con huecos.
  // `recorrerDocumento` en false reproduce la captura antigua (solo para test).
  if (recorrerDocumento) {
    await evaluar(
      cdp,
      sessionId,
      `(async () => {
        const alturaTotal = document.documentElement.scrollHeight;
        const paso = window.innerHeight || 900;
        for (let y = 0; y < alturaTotal; y += paso) {
          window.scrollTo(0, y);
          // Pausa suficiente para decodificación de imágenes async (lazy o no).
          await new Promise(r => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
        // Segunda pausa: deja que el compositor repinte tras volver al inicio.
        await new Promise(r => setTimeout(r, 300));
      })()`,
      { awaitPromise: true }
    );
    // El scroll fuerza a pedir las imágenes; esto espera a que estén decodificadas
    // de verdad. Sin esta espera, la captura dispara antes de que el compositor
    // tenga los píxeles y el hueco sale gris: la carrera que se vio en producción.
    await esperarImagenes(cdp, sessionId, esperaDecodificacionMs);
  }

  let reintentos = 0;
  let franjas = [];
  for (;;) {
    const { data } = await cdp.enviar(
      'Page.captureScreenshot',
      {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: anchoPx, height: alturaPx, scale: 1 },
      },
      sessionId
    );
    const png = Buffer.from(data, 'base64');

    // Sin verificación (captura antigua) se escribe y se sale.
    if (!recorrerDocumento) {
      fs.writeFileSync(rutaSalida, png);
      return { ancho: anchoPx, alto: alturaPx, recortada: Math.ceil(tamano.height) > 20000, reintentos: 0, franjas: [] };
    }

    const cajas = await cajasDeImagenes(cdp, sessionId);
    franjas = franjasPlanas(png, cajas);
    if (!franjas.length || reintentos >= maxReintentos) {
      fs.writeFileSync(rutaSalida, png);
      return {
        ancho: anchoPx,
        alto: alturaPx,
        recortada: Math.ceil(tamano.height) > 20000,
        reintentos,
        franjas,
      };
    }

    reintentos += 1;
    // Una pausa deja llegar lo que faltaba y se vuelve a esperar la
    // decodificación antes de disparar otra vez.
    await new Promise((listo) => setTimeout(listo, pausaEntreReintentosMs));
    await esperarImagenes(cdp, sessionId, esperaDecodificacionMs);
  }
}

// Cliente mínimo de Chrome DevTools Protocol sobre el WebSocket nativo de Node 24.
// No usa Playwright ni Puppeteer: lanza Chromium headless y habla CDP a mano.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RUTA_CHROMIUM_POR_DEFECTO =
  '/root/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome';

export function dormir(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

export function rutaChromium() {
  const ruta = process.env.CALIFICADOR_CHROME || RUTA_CHROMIUM_POR_DEFECTO;
  if (!fs.existsSync(ruta)) {
    throw new Error(
      `No encuentro Chromium en ${ruta}. Definí CALIFICADOR_CHROME con la ruta al binario.`
    );
  }
  return ruta;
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

export async function lanzarNavegador({ chrome } = {}) {
  const binario = chrome || rutaChromium();
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-perfil-'));
  const proceso = spawn(
    binario,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--mute-audio',
      `--user-data-dir=${perfil}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  let stderr = '';
  proceso.stderr.setEncoding('utf8');
  proceso.stderr.on('data', (trozo) => {
    stderr += trozo;
  });

  const cerrar = () => {
    try {
      proceso.kill('SIGKILL');
    } catch {
      /* ya murió */
    }
    try {
      fs.rmSync(perfil, { recursive: true, force: true });
    } catch {
      /* sin permisos: no importa */
    }
  };

  try {
    const puertoTexto = await esperarArchivo(path.join(perfil, 'DevToolsActivePort'), 20_000);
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
    return {
      cdp,
      puerto,
      cerrar: () => {
        try {
          ws.close();
        } catch {
          /* ya estaba cerrado */
        }
        cerrar();
      },
      stderr: () => stderr,
    };
  } catch (error) {
    cerrar();
    throw new Error(`${error.message}${stderr ? `\nchromium: ${stderr.slice(-500)}` : ''}`);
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

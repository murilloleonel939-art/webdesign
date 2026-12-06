#!/usr/bin/env node
// El estudio: un chat que convierte una frase de cliente en una página publicada.
//
//   node server.mjs
//   PORT=4500 DATA_DIR=/data node server.mjs
//
// Sin dependencias: node:http y las librerías de este proyecto. Las piezas que ya
// existían (medidor y generador) se importan tal cual; aquí solo se orquesta.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { config, describir, exigirMinimos } from './lib/config.mjs';
import {
  avanzar,
  cargarSkill,
  planificarTurno,
  sistemaDe,
  preguntaDeRespaldo,
  preguntaFaltante,
  ErrorDeTurno,
} from './lib/conversacion.mjs';
import { llamarModelo } from './lib/modelo.mjs';
import { paginaChat, paginaError } from './lib/pagina.mjs';
import { cookieDe, crearAlmacen, sidDe } from './lib/sesiones.mjs';
import { dependencias, ejecutarTrabajo, FASES, trabajoNuevo } from './lib/trabajo.mjs';
import { marcaDeTiempo } from './lib/util.mjs';

const MAX_CUERPO = 32 * 1024;
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

// Inserta `<base>` para que los enlaces relativos de la página resuelvan contra
// /obra/<slug>/ aunque se pida sin barra final. Si el documento no trae <head>
// (una página mínima), se pone delante: nunca se sirve una página sin base.
export function conBase(html, slugObra) {
  const base = `<base href="/obra/${encodeURIComponent(slugObra)}/">`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (etiqueta) => `${etiqueta}\n${base}`);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (etiqueta) => `${etiqueta}\n${base}`);
  return `${base}\n${html}`;
}

export function crearServidor({ cfg, deps = null, enTurno = null } = {}) {
  const trabajos = new Map();
  const almacen = crearAlmacen(cfg.sesiones, { activo: (id) => trabajos.has(id) });
  const dependenciasDelTrabajo = deps || dependencias(cfg);
  const skill = cargarSkill(cfg.calificador);
  const sistema = sistemaDe(skill);
  const llamar = (args) => llamarModelo(cfg.modelo, args);

  const responder = (res, estado, cuerpo, cabeceras = {}) => {
    res.writeHead(estado, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...cabeceras });
    res.end(cuerpo);
  };

  const responderJson = (res, estado, datos) => {
    res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`${JSON.stringify(datos)}\n`);
  };

  const redirigir = (res, destino, cabeceras = {}) => {
    res.writeHead(303, { location: destino, 'cache-control': 'no-store', ...cabeceras });
    res.end();
  };

  function leerCuerpo(req) {
    return new Promise((resolver, rechazar) => {
      const trozos = [];
      let total = 0;
      req.on('data', (trozo) => {
        total += trozo.length;
        if (total > MAX_CUERPO) {
          rechazar(new Error('El mensaje es demasiado largo.'));
          req.destroy();
          return;
        }
        trozos.push(trozo);
      });
      req.on('end', () => resolver(Buffer.concat(trozos).toString('utf8')));
      req.on('error', rechazar);
    });
  }

  const mensajeDe = (cuerpo, tipo) => {
    if (tipo.includes('application/json')) {
      try {
        return String(JSON.parse(cuerpo || '{}').mensaje || '').trim();
      } catch {
        return '';
      }
    }
    return String(new URLSearchParams(cuerpo).get('mensaje') || '').trim();
  };

  function sesionActual(req, res) {
    const sid = sidDe(req);
    let sesion = sid ? almacen.leer(sid) : null;
    if (sesion) return sesion;
    sesion = almacen.crear();
    res.setHeader('set-cookie', cookieDe(sesion.id));
    return sesion;
  }

  // --- trabajos en segundo plano -------------------------------------------

  function lanzarTrabajo(sesion) {
    if (trabajos.has(sesion.id)) return trabajos.get(sesion.id);

    sesion.estado = 'trabajando';
    sesion.error = null;
    sesion.trabajo = trabajoNuevo();
    sesion.trabajo.detalle = FASES.encolado;
    almacen.guardar(sesion);

    const promesa = ejecutarTrabajo({ sesion, almacen, cfg, deps: dependenciasDelTrabajo })
      .catch((error) => {
        // ejecutarTrabajo ya atrapa; esto es la red de seguridad.
        sesion.estado = 'error';
        sesion.error = 'El trabajo se detuvo por un error inesperado.';
        sesion.mensajes.push({ rol: 'estudio', texto: sesion.error, en: marcaDeTiempo() });
        almacen.guardar(sesion);
        // La traza se queda en el registro del servidor, no en el navegador.
        process.stderr.write(`[trabajo ${sesion.id}] ${error?.stack || error?.message || error}\n`);
      })
      .finally(() => {
        trabajos.delete(sesion.id);
      });

    trabajos.set(sesion.id, promesa);
    return promesa;
  }

  // --- rutas ----------------------------------------------------------------

  async function servirObra(req, res, resto) {
    const partes = resto.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    if (!partes.length) {
      responder(res, 404, paginaError({ titulo: 'Falta la obra', detalle: 'La dirección necesita el nombre de la obra.', estado: 404 }));
      return;
    }
    const [slugObra, ...archivos] = partes;
    if (archivos.length === 0) {
      archivos.push('index.html');
    }
    // Sin subir por encima de la carpeta de obras, ni por `..`, ni por rutas
    // absolutas.
    const base = path.resolve(cfg.obras, slugObra);
    const destino = path.resolve(base, ...(archivos.length ? archivos : ['index.html']));
    if (!base.startsWith(path.resolve(cfg.obras) + path.sep) || !destino.startsWith(base + path.sep)) {
      responder(res, 403, paginaError({ titulo: 'No se puede servir ese archivo', detalle: 'La ruta pedida sale de la obra.', estado: 403 }));
      return;
    }
    let contenido;
    try {
      contenido = fs.readFileSync(destino);
    } catch {
      responder(
        res,
        404,
        paginaError({
          titulo: 'Esa página no existe',
          detalle: 'Puede que la obra todavía no se haya generado o que el enlace esté mal.',
          estado: 404,
        })
      );
      return;
    }
    // La página del generador enlaza `css/estilos.css` e `img/x.jpg` en relativo.
    // Servida en /obra/<slug> —sin barra final— el navegador resolvería a
    // /obra/css/..., que no existe: se fija la base para que cargue de verdad.
    if (path.basename(destino) === 'index.html') {
      contenido = conBase(String(contenido), slugObra);
    }
    const tipo = TIPOS[path.extname(destino).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'content-type': tipo,
      'content-length': Buffer.byteLength(contenido),
      'cache-control': 'public, max-age=300',
    });
    res.end(req.method === 'HEAD' ? undefined : contenido);
  }

  async function manejar(req, res) {
    const url = new URL(req.url, 'http://estudio.local');
    const ruta = url.pathname;

    if (ruta === '/salud') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('ok');
      return;
    }

    if (ruta === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
      const sesion = sesionActual(req, res);
      responder(res, 200, paginaChat(sesion));
      return;
    }

    if (ruta === '/estado' && req.method === 'GET') {
      const sesion = sesionActual(req, res);
      responderJson(res, 200, {
        estado: sesion.estado,
        fase: sesion.trabajo?.fase || null,
        detalle: sesion.trabajo?.detalle || null,
        obra: sesion.obra?.slug || null,
        error: sesion.error,
        // Qué disparó el rechazo: ruta, motivo y el texto exacto (recortado).
        motivos: sesion.trabajo?.motivos || [],
      });
      return;
    }

    if (ruta === '/mensaje' && req.method === 'POST') {
      const sesion = sesionActual(req, res);
      if (sesion.estado === 'trabajando') {
        redirigir(res, '/');
        return;
      }

      let mensaje = '';
      try {
        mensaje = mensajeDe(await leerCuerpo(req), req.headers['content-type'] || '');
      } catch (error) {
        sesion.error = error.message;
        almacen.guardar(sesion);
        redirigir(res, '/');
        return;
      }

      if (!mensaje) {
        redirigir(res, '/');
        return;
      }
      if (mensaje.length > 4000) mensaje = mensaje.slice(0, 4000);

      try {
        // Qué se hace en este turno lo decide el estudio, no el modelo: cerrar,
        // escribir la última pregunta por el dato que falta, o dejar hablar.
        const plan = planificarTurno(sesion);
        const forzarCierre = plan.accion === 'cerrar';
        let turno = enTurno
          ? await enTurno({ sesion, mensaje, forzarCierre })
          : await avanzar({ sesion, mensaje, sistema, llamar, forzarCierre });

        // Última pregunta disponible: la escribe el estudio, solo por el dato que
        // sigue faltando en el brief ya actualizado, en una frase. El modelo no
        // vuelve a abrir el cuestionario.
        if (plan.accion === 'preguntar' && !turno.listo) {
          const falta = preguntaFaltante(turno.brief);
          if (falta) turno = { ...turno, pregunta: falta, listo: false };
        }

        sesion.encargo = turno.brief;
        if (turno.respuesta) {
          sesion.mensajes.push({ rol: 'estudio', texto: turno.respuesta, pregunta: turno.pregunta, en: marcaDeTiempo() });
        }
        sesion.error = null;

        if (turno.listo) {
          sesion.estado = 'trabajando';
          almacen.guardar(sesion);
          lanzarTrabajo(sesion);
        } else {
          sesion.estado = 'conversando';
          // Si el modelo se quedó sin pregunta, el estudio pregunta por lo que
          // de verdad falta, sin inventar contexto.
          if (!turno.pregunta) {
            const respaldo = preguntaDeRespaldo(turno.brief);
            if (respaldo) sesion.mensajes.push({ rol: 'estudio', texto: '', pregunta: respaldo, en: marcaDeTiempo() });
          }
          almacen.guardar(sesion);
        }
      } catch (error) {
        const esTurno = error instanceof ErrorDeTurno;
        sesion.error = esTurno
          ? 'No pude cerrar el turno sin repetir algo que ya me dijiste. Dime lo que falte en una línea y sigo.'
          : error?.name === 'ErrorDeModelo'
            ? `No pude hablar con el modelo: ${error.message}`
            : 'Algo falló al preparar el turno. Inténtalo otra vez.';
        process.stderr.write(`[turno ${sesion.id}] ${error?.message || error}\n`);
        almacen.guardar(sesion);
      }

      redirigir(res, '/');
      return;
    }

    // El formulario de la página no envía datos a ningún sitio: al enviarlo se
    // vuelve a la misma página en vez de dar un 404.
    if (ruta.startsWith('/obra/') && req.method === 'POST') {
      redirigir(res, ruta.split('/').slice(0, 3).join('/'));
      return;
    }

    // GET /obras/<slug>/informe.json — sirve el informe de la corrida.
    // La ruta usa /obra/ (sin s) igual que el resto del servidor.
    if (ruta.startsWith('/obra/') && ruta.endsWith('/informe.json') && (req.method === 'GET' || req.method === 'HEAD')) {
      const partes = ruta.slice('/obra/'.length).split('/').filter(Boolean).map((p) => decodeURIComponent(p));
      // partes debe ser exactamente ['<slug>', 'informe.json']
      if (partes.length !== 2 || partes[1] !== 'informe.json') {
        responderJson(res, 404, { error: 'Ruta de informe no válida.' });
        return;
      }
      const slugObra = partes[0];
      // Evitar path traversal: el slug no puede contener separadores ni puntos dobles.
      if (slugObra.includes('..') || slugObra.includes('/') || slugObra.includes('\\')) {
        responderJson(res, 403, { error: 'Ruta no permitida.' });
        return;
      }
      const informePath = path.resolve(cfg.obras, slugObra, 'informe.json');
      const obraBase = path.resolve(cfg.obras, slugObra);
      if (!informePath.startsWith(path.resolve(cfg.obras) + path.sep)) {
        responderJson(res, 403, { error: 'Ruta fuera del directorio de obras.' });
        return;
      }
      let contenidoInforme;
      try {
        contenidoInforme = fs.readFileSync(informePath, 'utf8');
      } catch {
        responderJson(res, 404, { error: `No existe el informe para la obra "${slugObra}".` });
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : contenidoInforme);
      return;
    }

    if (ruta.startsWith('/obra/') && (req.method === 'GET' || req.method === 'HEAD')) {
      await servirObra(req, res, ruta.slice('/obra/'.length));
      return;
    }

    if (ruta === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    responder(res, 404, paginaError({ titulo: 'No está', detalle: 'Esa dirección no existe en el estudio.', estado: 404 }));
  }

  const servidor = http.createServer((req, res) => {
    manejar(req, res).catch((error) => {
      process.stderr.write(`[servidor] ${error?.stack || error?.message || error}\n`);
      if (!res.headersSent) {
        responder(res, 500, paginaError({ titulo: 'El estudio falló', detalle: 'El error quedó registrado. Vuelve a intentarlo.' }));
      } else {
        res.end();
      }
    });
  });

  return { servidor, almacen, trabajos };
}

// Solo arranca cuando se ejecuta como programa, no al importarlo desde los tests.
const esPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (esPrincipal) {
  const cfg = exigirMinimos(config());
  const { servidor } = crearServidor({ cfg });
  servidor.listen(cfg.puerto, () => {
    process.stdout.write(`Estudio escuchando en http://0.0.0.0:${cfg.puerto}\n`);
    process.stdout.write(`${JSON.stringify(describir(cfg), null, 2)}\n`);
  });

  const cerrar = (senal) => {
    process.stdout.write(`\n${senal}: cerrando el estudio\n`);
    servidor.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once('SIGTERM', () => cerrar('SIGTERM'));
  process.once('SIGINT', () => cerrar('SIGINT'));
}

// Sesiones en disco: una cookie, un archivo JSON.
//
// Sin base de datos. El archivo es la verdad: si el proceso se reinicia, la
// conversación sigue donde estaba y el trabajo a medias se marca como
// interrumpido en vez de quedarse «trabajando» para siempre.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { marcaDeTiempo } from './util.mjs';

export const COOKIE = 'estudio_sid';
const MAX_MENSAJES = 60;

export function nuevaSesion() {
  return {
    id: crypto.randomUUID(),
    creada_en: marcaDeTiempo(),
    estado: 'conversando',
    mensajes: [],
    encargo: null,
    obra: null,
    trabajo: null,
    error: null,
  };
}

export function crearAlmacen(carpeta, { activo = () => false } = {}) {
  fs.mkdirSync(carpeta, { recursive: true });

  const ruta = (id) => path.join(carpeta, `${id}.json`);

  const valida = (id) => typeof id === 'string' && /^[a-f0-9-]{16,64}$/i.test(id);

  return {
    carpeta,
    valida,

    leer(id) {
      if (!valida(id)) return null;
      try {
        const sesion = JSON.parse(fs.readFileSync(ruta(id), 'utf8'));
        // Un «trabajando» que sobrevivió al proceso no tiene quien lo termine.
        if (sesion.estado === 'trabajando' && !activo(sesion.id)) {
          sesion.estado = 'error';
          sesion.error = 'El trabajo quedó interrumpido por un reinicio del estudio. Vuelve a cerrar el encargo.';
        }
        return sesion;
      } catch {
        return null;
      }
    },

    guardar(sesion) {
      const id = sesion.id;
      if (!valida(id)) throw new Error('Identificador de sesión inválido');
      if (sesion.mensajes.length > MAX_MENSAJES) {
        sesion.mensajes = sesion.mensajes.slice(-MAX_MENSAJES);
      }
      sesion.actualizada_en = marcaDeTiempo();
      // Escritura atómica: un corte a mitad no deja un JSON truncado.
      const temporal = `${ruta(id)}.${process.pid}.tmp`;
      fs.writeFileSync(temporal, `${JSON.stringify(sesion, null, 2)}\n`);
      fs.renameSync(temporal, ruta(id));
      return sesion;
    },

    crear() {
      const sesion = nuevaSesion();
      this.guardar(sesion);
      return sesion;
    },
  };
}

// Cookie: HttpOnly y SameSite=Lax. Sin Secure porque el despliegue se sirve por
// http detrás del proxy; la cookie no lleva nada más que el identificador.
export function cookieDe(sid) {
  return `${COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`;
}

export function sidDe(req) {
  const crudo = req.headers.cookie || '';
  for (const parte of crudo.split(';')) {
    const [nombre, valor] = parte.trim().split('=');
    if (nombre === COOKIE && valor) return valor.trim();
  }
  return null;
}

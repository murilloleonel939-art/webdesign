// Configuración del estudio, leída del entorno.
//
// Una sola función decide de dónde sale cada pieza y falla en voz alta si falta
// algo imprescindible. Los secretos solo viven aquí: nunca se escriben en el HTML
// ni en los logs (ver `describir`).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const AQUI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export const LIMITES = {
  modelo_ms: 90_000,
  sitio_ms: 60_000,
  // Capturar y medir la propia obra cuesta un Chromium más. Tiene el mismo tope
  // que cualquier sitio: si se pasa, se registra el fallo y la obra se entrega.
  juicio_ms: 60_000,
  candidatos: 12,
  medidos: 6,
  fotos: 5,
  // Unsplash cobra por petición: cinco secciones con su cadena de respaldo
  // caben en diez consultas. Con este tope, una obra no puede quedarse sin
  // cuota a mitad de la tarde.
  consultas_fotos: 10,
  max_tokens: 8_000,
  // Una sola pasada del juez no es estable: la misma captura salta de 5.3 a 6.8
  // entre llamadas. El juicio se hace por tres pasadas y se publica la media.
  // Se puede bajar a 1 para pruebas.
  pasadas_juicio: 3,
  // Un encargo publica tres propuestas y se captura y juzga cada una: tres
  // capturas y 3 × 3 = 9 llamadas al modelo por obra. Está aceptado a sabiendas
  // (es el precio de comparar tres prototipos); el número vive aquí para que no
  // se descubra por sorpresa en la factura y para que las pruebas lo bajen.
  propuestas: 3,
  capturas_obra: 3,
  llamadas_juicio_por_obra: 9,
};

export class ErrorDeConfig extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeConfig';
  }
}

const sinBarraFinal = (texto) => String(texto).replace(/\/+$/, '');

// El generador y el calificador viven en otros proyectos del mismo repo. En la
// imagen Docker se copian a /app/generador y /app/calificador; en local se
// resuelven desde la raíz de proyectos. Primero gana lo que diga el entorno.
function primerDirectorio(candidatos, marca) {
  for (const candidato of candidatos) {
    if (!candidato) continue;
    if (fs.existsSync(path.join(candidato, marca))) return path.resolve(candidato);
  }
  return null;
}

export function config(env = process.env) {
  const baseUrl = env.MODEL_BASE_URL ? sinBarraFinal(env.MODEL_BASE_URL) : null;
  const datos = path.resolve(env.DATA_DIR || '/data');

  return {
    puerto: Number(env.PORT || 4500),
    datos,
    sesiones: path.join(datos, 'sesiones'),
    obras: path.join(datos, 'obras'),
    biblioteca: path.join(datos, 'biblioteca'),
    mediciones: path.join(datos, 'mediciones'),
    modelo: {
      url: baseUrl ? `${baseUrl}/messages` : null,
      clave: env.MODEL_API_KEY || null,
      nombre: env.MODEL_NAME || null,
      timeoutMs: LIMITES.modelo_ms,
    },
    busqueda: {
      serper: env.SERPER_API_KEY || null,
      brave: env.BRAVE_API_KEY || null,
    },
    unsplash: env.UNSPLASH_ACCESS_KEY || null,
    generador: primerDirectorio(
      [env.GENERADOR_DIR, '/app/generador', path.join(AQUI, '..', 'obras', 'generador')],
      'estructuras'
    ),
    calificador: primerDirectorio(
      [env.CALIFICADOR_DIR, '/app/calificador', path.join(AQUI, '..', 'calificador')],
      'calificar.mjs'
    ),
    // El replicador es la fuente de las tres propuestas. Si no está, la obra
    // sale con plantilla y el informe lo dice; por eso no es un mínimo.
    replicador: primerDirectorio(
      [env.REPLICADOR_DIR, '/app/replicador', path.join(AQUI, '..', 'obras', 'replicador')],
      'replicar.mjs'
    ),
  };
}

// Lo que se puede contar en el arranque sin filtrar nada: qué piezas hay, no con
// qué clave.
export function describir(cfg) {
  return {
    puerto: cfg.puerto,
    datos: cfg.datos,
    modelo: cfg.modelo.nombre || 'sin MODEL_NAME',
    modelo_configurado: Boolean(cfg.modelo.url && cfg.modelo.clave && cfg.modelo.nombre),
    busqueda: [cfg.busqueda.serper ? 'serper' : null, cfg.busqueda.brave ? 'brave' : null].filter(Boolean),
    unsplash: Boolean(cfg.unsplash),
    generador: cfg.generador,
    calificador: cfg.calificador,
    replicador: cfg.replicador,
  };
}

// El trabajo largo necesita el modelo y el calificador; sin ellos no se arranca.
export function exigirMinimos(cfg) {
  const faltan = [];
  if (!cfg.modelo.url) faltan.push('MODEL_BASE_URL');
  if (!cfg.modelo.clave) faltan.push('MODEL_API_KEY');
  if (!cfg.modelo.nombre) faltan.push('MODEL_NAME');
  if (!cfg.busqueda.serper && !cfg.busqueda.brave) faltan.push('SERPER_API_KEY o BRAVE_API_KEY');
  if (!cfg.generador) faltan.push('GENERADOR_DIR (no encuentro el generador)');
  if (!cfg.calificador) faltan.push('CALIFICADOR_DIR (no encuentro el calificador)');
  if (faltan.length) throw new ErrorDeConfig(`Falta configuración: ${faltan.join(' · ')}`);
  return cfg;
}

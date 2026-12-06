// Cliente del modelo. Endpoint verificado: `${MODEL_BASE_URL}/messages`, que ya
// incluye /v1 en la base. Nunca se registra la clave ni el cuerpo completo.

import { LIMITES } from './config.mjs';

export class ErrorDeModelo extends Error {
  constructor(mensaje, { estado = null, reintentable = true } = {}) {
    super(mensaje);
    this.name = 'ErrorDeModelo';
    this.estado = estado;
    this.reintentable = reintentable;
  }
}

// Mensaje en español, sin trazas: lo que el cliente puede leer y el operador
// puede accionar.
function explicar(estado, cuerpo) {
  if (estado === 401 || estado === 403) return 'El modelo rechazó la credencial del estudio.';
  if (estado === 429) return 'El modelo está limitando las peticiones; conviene reintentar en un momento.';
  if (estado === 404) return 'El endpoint del modelo no existe para el nombre configurado.';
  if (estado >= 500) return 'El modelo no está respondiendo bien ahora mismo.';
  const detalle = typeof cuerpo === 'string' ? cuerpo.slice(0, 200) : '';
  return `El modelo devolvió ${estado}${detalle ? `: ${detalle}` : ''}`;
}

export async function llamarModelo(
  { url, clave, nombre, timeoutMs = LIMITES.modelo_ms },
  { sistema = null, mensajes, maxTokens = LIMITES.max_tokens, temperatura = 1, fetchImpl = fetch }
) {
  if (!url) throw new ErrorDeModelo('Falta MODEL_BASE_URL: no hay a dónde llamar.', { reintentable: false });
  if (!clave) throw new ErrorDeModelo('Falta MODEL_API_KEY: no hay con qué autenticarse.', { reintentable: false });

  const cuerpo = { model: nombre, max_tokens: maxTokens, messages: mensajes };
  if (sistema) cuerpo.system = sistema;
  if (typeof temperatura === 'number') cuerpo.temperature = temperatura;

  let respuesta;
  try {
    respuesta = await fetchImpl(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${clave}`,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const expiro = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new ErrorDeModelo(
      expiro ? 'El modelo tardó más de 90 s en contestar.' : 'No se pudo hablar con el modelo.'
    );
  }

  if (!respuesta.ok) {
    const crudo = await respuesta.text().catch(() => '');
    throw new ErrorDeModelo(explicar(respuesta.status, crudo), {
      estado: respuesta.status,
      reintentable: respuesta.status !== 400 && respuesta.status !== 404,
    });
  }

  let datos;
  try {
    datos = await respuesta.json();
  } catch {
    throw new ErrorDeModelo('El modelo devolvió algo que no es JSON.');
  }

  const texto = (Array.isArray(datos.content) ? datos.content : [])
    .filter((bloque) => bloque && bloque.type === 'text')
    .map((bloque) => bloque.text)
    .join('');

  if (!texto) throw new ErrorDeModelo('El modelo contestó sin texto.');

  return {
    texto,
    uso: {
      entrada: datos.usage?.input_tokens ?? null,
      salida: datos.usage?.output_tokens ?? null,
    },
    parada: datos.stop_reason ?? null,
    truncado: datos.stop_reason === 'max_tokens',
  };
}

// Juez visual.
//
// La rúbrica mide hechos (colores, contraste, palabras, CTA) y su nota es
// reproducible. Esto es lo otro: alguien que mira la captura y dice si la página
// llama la atención, si se entiende qué vende, si parece un negocio real y si dan
// ganas de escribirles. No sustituye a la rúbrica; la acompaña.
//
// Habla con el modelo por `${MODEL_BASE_URL}/messages` (endpoint verificado en el
// estudio) y nunca registra la clave ni el cuerpo completo. Si el modelo falla,
// devuelve `{ error }`: decide quien llama, aquí no se lanza nada.

import { esPng, reducirPng } from './png.mjs';

const MAX_TOKENS = 1500;
const TIMEOUT_MS = 90_000;

// El modelo rechaza imágenes de más de 8000 px por lado ("At least one of the
// image dimensions exceed max allowed size: 8000 pixels"). Una captura de página
// completa pasa de ahí con facilidad, así que se reduce por debajo del límite,
// con margen. Comprobado a mano contra el endpoint real.
export const LADO_MAXIMO = 7900;

// Los cuatro ejes, en el orden en que se piden y se devuelven.
export const EJES = ['impacto', 'promesa', 'confianza', 'contacto'];

export function configModelo(env = process.env) {
  const base = env.MODEL_BASE_URL ? String(env.MODEL_BASE_URL).replace(/\/+$/, '') : null;
  return {
    url: base ? `${base}/messages` : null,
    clave: env.MODEL_API_KEY || null,
    nombre: env.MODEL_NAME || null,
  };
}

// El prompt no nombra marcas ni dice cuál es la buena: describe qué mirar y pide
// números. Con eso el juez puede equivocarse, pero no puede estar de parte.
const INSTRUCCIONES_UNO = `Mira esta captura de una página web como la miraría alguien que llega desde un enlace, sin saber nada del negocio.

Puntúa cada cosa de 0 a 10 con ojo de persona normal, no de diseñador:
- impacto: si en los primeros tres segundos llama la atención y parece una página viva, no una plantilla.
- promesa: si en cinco segundos queda claro qué vende u ofrece y para quién.
- confianza: si parece un negocio real que existe, con caras, direcciones, casos o pruebas detrás.
- contacto: si dan ganas de escribirles, llamarles o dejar los datos.

Responde SOLO con un objeto JSON, sin texto antes ni después:
{"impacto": 0, "promesa": 0, "confianza": 0, "contacto": 0, "veredicto": "una frase", "motivos": ["impacto: …", "promesa: …", "confianza: …", "contacto: …"]}

Cada motivo, una línea, con lo que viste en la imagen. El veredicto, una sola frase que resuma si la página sirve para conseguir clientes.`;

const INSTRUCCIONES_DOS = `Te doy dos capturas de páginas web de negocios del mismo sector. La primera es A y la segunda es B. No sé cuál es mejor y no quiero que lo adivines por el orden.

Para cada uno de estos ejes, puntúa A y B de 0 a 10 con ojo de persona normal y di cuál gana:
- impacto: si en los primeros tres segundos llama la atención.
- promesa: si en cinco segundos queda claro qué vende y para quién.
- confianza: si parece un negocio real que existe.
- contacto: si dan ganas de escribirles.

Responde SOLO con un objeto JSON, sin texto antes ni después:
{"por_eje": {"impacto": {"a": 0, "b": 0, "mejor": "A"}, "promesa": {"a": 0, "b": 0, "mejor": "A"}, "confianza": {"a": 0, "b": 0, "mejor": "A"}, "contacto": {"a": 0, "b": 0, "mejor": "A"}}, "mejor": "A", "veredicto": "una frase"}

En "mejor" de cada eje y en el de fuera usa "A", "B" o "empate". El veredicto, una sola frase con la razón principal por la que una gana.`;

// Convierte la captura en base64 lista para el modelo. Si es un PNG demasiado
// grande se reduce primero: un juicio sobre una captura reducida es mejor que un
// error por tamaño.
const aBase64 = (captura, ladoMaximo = LADO_MAXIMO) => {
  if (typeof captura === 'string') return captura.replace(/^data:image\/[a-z]+;base64,/, '');

  let buffer;
  if (captura instanceof Uint8Array) buffer = Buffer.from(captura);
  else if (captura instanceof ArrayBuffer) buffer = Buffer.from(new Uint8Array(captura));
  else throw new Error('La captura tiene que ser un Buffer, un Uint8Array o base64.');

  if (esPng(buffer)) {
    const reducida = reducirPng(buffer, ladoMaximo);
    if (reducida) return reducida.png.toString('base64');
  }
  return buffer.toString('base64');
};

// Recorta al primer `{` y al último `}` antes de parsear: el modelo devuelve
// ```json, prosa antes o después, o las dos cosas. Si el JSON viene cortado no hay
// nada que rescatar y se devuelve null — quien llama lo convierte en `{ error }`.
export function extraerJson(texto) {
  if (typeof texto !== 'string') return null;
  const inicio = texto.indexOf('{');
  const fin = texto.lastIndexOf('}');
  if (inicio === -1 || fin === -1 || fin <= inicio) return null;
  const recorte = texto.slice(inicio, fin + 1);
  const sinComasFinales = recorte.replace(/,\s*([}\]])/g, '$1');
  for (const candidato of [recorte, sinComasFinales]) {
    try {
      const datos = JSON.parse(candidato);
      if (datos && typeof datos === 'object' && !Array.isArray(datos)) return datos;
    } catch {
      /* siguiente intento */
    }
  }
  return null;
}

const nota = (valor) => {
  const n = typeof valor === 'string' ? Number(valor.replace(',', '.')) : Number(valor);
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
};

const textoPlano = (valor) => (typeof valor === 'string' ? valor.trim() : '');

const MENSAJE_SIN_CONFIGURACION =
  'Falta configuración del modelo: MODEL_BASE_URL y MODEL_API_KEY tienen que estar en el entorno.';

// --- Cuerpos de las peticiones
//
// Separados de la llamada para que se puedan auditar (y para poder probar el
// camino real sin red): el cuerpo que se manda es exactamente este.

export function cuerpoDeJuicio(captura, nombre, ladoMaximo = LADO_MAXIMO) {
  const data = aBase64(captura, ladoMaximo);
  return {
    model: nombre,
    max_tokens: MAX_TOKENS,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: INSTRUCCIONES_UNO },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
        ],
      },
    ],
  };
}

export function cuerpoDeComparacion(capturaA, capturaB, nombre, ladoMaximo = LADO_MAXIMO) {
  const dataA = aBase64(capturaA, ladoMaximo);
  const dataB = aBase64(capturaB, ladoMaximo);
  return {
    model: nombre,
    max_tokens: MAX_TOKENS,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: INSTRUCCIONES_DOS },
          { type: 'text', text: 'Primera captura (A):' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: dataA } },
          { type: 'text', text: 'Segunda captura (B):' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: dataB } },
        ],
      },
    ],
  };
}

// El texto de la respuesta del modelo: los bloques de tipo "text", unidos.
export function textoDeRespuesta(datos) {
  return (Array.isArray(datos && datos.content) ? datos.content : [])
    .filter((bloque) => bloque && bloque.type === 'text')
    .map((bloque) => bloque.text)
    .join('');
}

// Una sola llamada al modelo. `construir` recibe el nombre ya validado y
// devuelve el cuerpo exacto que se manda.
async function pedir({ env, fetchImpl, timeoutMs, construir }) {
  const { url, clave, nombre } = configModelo(env);
  if (!url) return { error: MENSAJE_SIN_CONFIGURACION };
  if (!clave) return { error: MENSAJE_SIN_CONFIGURACION };
  if (!nombre) return { error: 'Falta MODEL_NAME: no sé qué modelo llamar.' };

  const cuerpo = construir(nombre);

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
    return {
      error: expiro
        ? `El juez tardó más de ${Math.round(timeoutMs / 1000)} s en contestar.`
        : `No se pudo hablar con el modelo del juez: ${error && error.message ? error.message : error}`,
    };
  }

  if (!respuesta.ok) {
    const detalle = await respuesta.text().catch(() => '');
    const recorte = typeof detalle === 'string' ? detalle.slice(0, 200) : '';
    return { error: `El modelo del juez devolvió ${respuesta.status}${recorte ? `: ${recorte}` : ''}` };
  }

  let datos;
  try {
    datos = await respuesta.json();
  } catch {
    return { error: 'El modelo del juez devolvió algo que no es JSON.' };
  }

  const texto = textoDeRespuesta(datos);

  if (!textoPlano(texto)) return { error: 'El modelo del juez contestó sin texto.' };

  const json = extraerJson(texto);
  if (!json) return { error: 'El modelo del juez no devolvió un JSON legible.' };
  return { json, texto };
}

// --- Interpretación de la respuesta
//
// Va aparte del transporte: el mismo texto da siempre el mismo juicio, venga de
// fetch, de curl o de un fixture. Todo lo que puede venir mal se comprueba aquí.

export function interpretarJuicio(json) {
  if (!json || typeof json !== 'object') return { error: 'El juez no devolvió un objeto JSON.' };
  const notas = {};
  for (const eje of EJES) {
    const valor = nota(json[eje]);
    if (valor === null) return { error: `El juez no dio una nota válida para "${eje}".` };
    notas[eje] = valor;
  }

  const motivos = (Array.isArray(json.motivos) ? json.motivos : [])
    .map((m) => textoPlano(typeof m === 'string' ? m : m?.motivo || m?.texto || ''))
    .filter(Boolean);

  return {
    ...notas,
    veredicto: textoPlano(json.veredicto) || 'Sin veredicto.',
    motivos,
  };
}

const MEJORES = ['A', 'B', 'empate'];

const ganadorDe = (a, b) => (a > b ? 'A' : b > a ? 'B' : 'empate');

export function interpretarComparacion(json) {
  if (!json || typeof json !== 'object') return { error: 'El juez no devolvió un objeto JSON.' };

  const porEje = {};
  for (const eje of EJES) {
    const entrada = json.por_eje && typeof json.por_eje === 'object' ? json.por_eje[eje] : null;
    if (!entrada || typeof entrada !== 'object') {
      return { error: `El juez no comparó el eje "${eje}".` };
    }
    const a = nota(entrada.a);
    const b = nota(entrada.b);
    if (a === null || b === null) {
      return { error: `El juez no dio notas válidas en el eje "${eje}".` };
    }
    const declarado = typeof entrada.mejor === 'string' ? entrada.mejor.trim().toUpperCase() : '';
    porEje[eje] = { a, b, mejor: MEJORES.includes(declarado) ? declarado : ganadorDe(a, b) };
  }

  // El ganador global sale de los ejes, no de un campo que puede venir mal
  // escrito o no venir. Lo que declaró el modelo se guarda aparte, sin mando.
  const declaradoGlobal = typeof json.mejor === 'string' ? json.mejor.trim().toUpperCase() : '';
  const ganados = { A: 0, B: 0, empate: 0 };
  for (const eje of EJES) ganados[porEje[eje].mejor] += 1;
  const calculado = ganados.A > ganados.B ? 'A' : ganados.B > ganados.A ? 'B' : 'empate';

  return {
    mejor: calculado,
    por_eje: porEje,
    declarado: MEJORES.includes(declaradoGlobal) ? declaradoGlobal : null,
    veredicto: textoPlano(json.veredicto) || 'Sin veredicto.',
  };
}

// --- juzgar una página

export async function juzgar(
  capturaPng,
  { env = process.env, fetchImpl = fetch, timeoutMs = TIMEOUT_MS, ladoMaximo = LADO_MAXIMO } = {}
) {
  let data;
  try {
    data = aBase64(capturaPng, ladoMaximo);
  } catch (error) {
    return { error: error.message };
  }

  const { json, error } = await pedir({
    env,
    fetchImpl,
    timeoutMs,
    construir: (nombre) => cuerpoDeJuicio(data, nombre),
  });
  if (error) return { error };
  return interpretarJuicio(json);
}

// --- comparar dos páginas

export async function comparar(
  capturaA,
  capturaB,
  { env = process.env, fetchImpl = fetch, timeoutMs = TIMEOUT_MS, ladoMaximo = LADO_MAXIMO } = {}
) {
  let dataA;
  let dataB;
  try {
    dataA = aBase64(capturaA, ladoMaximo);
    dataB = aBase64(capturaB, ladoMaximo);
  } catch (error) {
    return { error: error.message };
  }

  const { json, error } = await pedir({
    env,
    fetchImpl,
    timeoutMs,
    construir: (nombre) => cuerpoDeComparacion(dataA, dataB, nombre),
  });
  if (error) return { error };
  return interpretarComparacion(json);
}

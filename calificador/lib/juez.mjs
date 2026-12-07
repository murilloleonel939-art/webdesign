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

// Una sola pasada del juez no es una medida: la misma captura, juzgada dos veces,
// salta de 5.3 a 6.8 sin que cambie un píxel. Por eso se juzga varias veces y se
// publica la media; el coste (una llamada por pasada) está aceptado. Se puede
// bajar a 1 para pruebas.
export const PASADAS_JUICIO = 3;

// A partir de aquí la discrepancia entre pasadas es un aviso, no un matiz: dos
// puntos en un eje de diez cambian si la página es apta o no.
export const UMBRAL_INESTABLE = 2;

// La nota comercial: la misma media ponderada que usa el estudio, con los mismos
// pesos. Vive también en `estudio/lib/juicio.mjs` — los dos proyectos no se
// importan entre sí — y si cambia tiene que cambiar en los dos, o la nota del
// informe no cuadraría con la que se puede recalcular a mano.
export const PESOS_NOTA_COMERCIAL = { impacto: 0.3, promesa: 0.2, confianza: 0.3, contacto: 0.2 };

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

// El reintento: misma captura, misma dureza de la rúbrica, pero se le dice al
// modelo con todas las letras que lo único que se acepta es el objeto. No cambia
// qué se puntúa ni cómo, solo deja de admitir prosa alrededor.
const ORDEN_SOLO_JSON =
  'La respuesta anterior no se pudo leer como el objeto pedido. Responde de nuevo, SOLO el objeto JSON, ' +
  'sin texto antes ni después ni cerca de código, con las claves "impacto", "promesa", "confianza", ' +
  '"contacto", "veredicto" y "motivos". Mismos criterios y el mismo rigor que la vez anterior.';

export function cuerpoDeReintento(captura, nombre, ladoMaximo = LADO_MAXIMO) {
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
          { type: 'text', text: ORDEN_SOLO_JSON },
        ],
      },
    ],
  };
}

// Parser tolerante: cuando no hay objeto que parsear, se buscan los nombres de
// los ejes junto a su número. Sirve para el JSON truncado a la mitad y para la
// respuesta que contesta en prosa ("un 7 en impacto, 6 en promesa…"). No
// inventa: si un eje no tiene número al lado, devuelve null y quien llama
// decide.
export function extraerEjesDeTexto(texto) {
  if (typeof texto !== 'string' || !texto.trim()) return null;
  const numero = '(\\d{1,2}(?:[.,]\\d+)?)';
  const encontrado = {};

  for (const eje of EJES) {
    const nombre = eje.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Tres formas de nombrar un eje, en orden de fiabilidad: como clave JSON
    // ("impacto": 7), como línea de lista (- impacto: 7) y en prosa con el número
    // delante (un 7 en impacto). Leer «el número que venga después del nombre»
    // baraja las notas: en «5 en confianza y 4 en contacto», el 4 es de contacto.
    const comoClave = new RegExp(`"?'?\\b${nombre}\\b"?'?\\s*[:=]\\s*"?${numero}`, 'i');
    const comoLinea = new RegExp(`^[\\s*-]*\\b${nombre}\\b\\s*[:=-]\\s*"?${numero}`, 'im');
    const enProsa = new RegExp(`${numero}\\s*(?:\\/\\s*10\\s*)?(?:en|para|de)?\\s*"?\\b${nombre}\\b`, 'i');
    const m = texto.match(comoClave) || texto.match(comoLinea) || texto.match(enProsa);
    encontrado[eje] = m ? m[1] : null;
  }

  if (EJES.some((eje) => encontrado[eje] === null)) return null;

  const m = texto.match(/veredicto"?\s*(?:es\b|:)?\s*["«]?([^"\n»]+)/i);
  const veredicto = m ? m[1].trim().replace(/[.,;]+$/, '') : 'Sin veredicto.';

  return { ...encontrado, veredicto, motivos: [], rescatado: true };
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
  // `reintentable` marca el único fallo que merece un segundo intento: la
  // respuesta llegó, pero no traía el objeto. Una caída de red o un 500 no se
  // arreglan pidiéndolo otra vez.
  if (!json) return { error: 'El modelo del juez no devolvió un JSON legible.', texto, reintentable: true };
  return { json, texto };
}

// Texto del modelo recortado para el error: sin esto, quien lee el informe no
// sabe qué contestó y no puede distinguir un juez tonto de un juez roto.
const recorte = (texto, maximo = 300) => {
  const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return limpio.length > maximo ? `${limpio.slice(0, maximo)}…` : limpio;
};

// Un texto del modelo convertido en juicio, por dos caminos: el objeto JSON y,
// si no lo hay, los cuatro ejes sueltos. Devuelve `{ juicio }` o `{ error }`.
const desenvolver = (resultado) => (resultado.juicio ? resultado.juicio : resultado);

function interpretarTexto(texto) {
  let detalle = 'El modelo del juez no devolvió un JSON legible.';

  const json = extraerJson(texto);
  if (json) {
    const juicio = interpretarJuicio(json);
    if (!juicio.error) return { juicio };
    detalle = juicio.error;
  }

  const rescatado = extraerEjesDeTexto(texto);
  if (rescatado) {
    const juicio = interpretarJuicio(rescatado);
    if (!juicio.error) return { juicio };
    detalle = juicio.error;
  }

  return { error: `${detalle} Contestó: ${recorte(texto)}` };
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

const unDecimal = (numero) => Math.round(numero * 10) / 10;

// La nota comercial de un juicio, calculada sobre las medias publicadas: así se
// puede recomprobar con una calculadora y da lo mismo que en el informe.
export function notaComercialDeMedias(medias) {
  if (!medias) return null;
  const ejes = Object.keys(PESOS_NOTA_COMERCIAL).map((eje) => medias[eje]);
  if (ejes.some((valor) => typeof valor !== 'number' || Number.isNaN(valor))) return null;
  const suma = Object.entries(PESOS_NOTA_COMERCIAL).reduce((total, [eje, peso]) => total + medias[eje] * peso, 0);
  return unDecimal(suma);
}

// Una pasada completa: la primera petición, el reintento si la respuesta no traía
// el objeto y la interpretación. Devuelve el juicio de un solo tiro o `{ error }`.
async function juzgarUnaVez(data, { env, fetchImpl, timeoutMs }) {
  const primero = await pedir({
    env,
    fetchImpl,
    timeoutMs,
    construir: (nombre) => cuerpoDeJuicio(data, nombre),
  });

  if (!primero.error && primero.json) {
    const juicio = interpretarJuicio(primero.json);
    if (!juicio.error) return juicio;
    // El objeto llegó, pero incompleto: antes de rendirse se mira el texto
    // entero, que puede traer los ejes fuera del JSON.
    return primero.texto ? desenvolver(interpretarTexto(primero.texto)) : { error: juicio.error };
  }

  // Una caída de red o un error del endpoint no se arreglan insistiendo.
  if (primero.error && !primero.reintentable) return { error: primero.error };

  // Un solo reintento: se vuelve a mandar la captura con la orden explícita.
  const segundo = await pedir({
    env,
    fetchImpl,
    timeoutMs,
    construir: (nombre) => cuerpoDeReintento(data, nombre),
  });

  if (!segundo.error && segundo.json) {
    const juicio = interpretarJuicio(segundo.json);
    if (!juicio.error) return juicio;
  }

  const texto = segundo.texto || primero.texto;
  if (texto) return desenvolver(interpretarTexto(texto));
  return { error: segundo.error };
}

// Juntar varias pasadas: media por eje, dispersión por eje y la marca de
// inestabilidad. La media manda para la nota; la dispersión solo se informa.
export function promediarJuicios(juicios) {
  if (!Array.isArray(juicios) || !juicios.length) return { error: 'No hay ninguna pasada del juez que promediar.' };

  const medias = {};
  const dispersion = {};
  for (const eje of EJES) {
    const valores = juicios.map((juicio) => juicio[eje]);
    medias[eje] = unDecimal(valores.reduce((total, valor) => total + valor, 0) / valores.length);
    dispersion[eje] = unDecimal(Math.max(...valores) - Math.min(...valores));
  }

  const ejesInestables = EJES.filter((eje) => dispersion[eje] >= UMBRAL_INESTABLE);
  const primero = juicios[0];

  return {
    ...medias,
    nota_comercial: notaComercialDeMedias(medias),
    // Cuántas pasadas sostienen esta media: con una sola, lo que se lee es una
    // muestra, y el resultado lo dice en vez de disimularlo.
    pasadas_ok: juicios.length,
    dispersion,
    dispersion_maxima: Math.max(...EJES.map((eje) => dispersion[eje])),
    inestable: ejesInestables.length > 0,
    ejes_inestables: ejesInestables,
    // El veredicto es prosa de una sola pasada: se conserva el de la primera que
    // llegó y no se inventa una media de frases.
    veredicto: primero.veredicto,
    motivos: primero.motivos,
    pasadas: juicios.map((juicio) => ({
      impacto: juicio.impacto,
      promesa: juicio.promesa,
      confianza: juicio.confianza,
      contacto: juicio.contacto,
    })),
  };
}

const normalizarPasadas = (pasadas) => {
  const numero = Math.floor(Number(pasadas));
  if (!Number.isFinite(numero) || numero < 1) return PASADAS_JUICIO;
  return numero;
};

export async function juzgar(
  capturaPng,
  {
    env = process.env,
    fetchImpl = fetch,
    timeoutMs = TIMEOUT_MS,
    ladoMaximo = LADO_MAXIMO,
    pasadas = PASADAS_JUICIO,
  } = {}
) {
  let data;
  try {
    data = aBase64(capturaPng, ladoMaximo);
  } catch (error) {
    return { error: error.message };
  }

  // La configuración se comprueba antes de la primera petición: sin clave no se
  // gasta ninguna de las tres pasadas.
  const { url, clave, nombre } = configModelo(env);
  if (!url || !clave) return { error: MENSAJE_SIN_CONFIGURACION };
  if (!nombre) return { error: 'Falta MODEL_NAME: no sé qué modelo llamar.' };

  const total = normalizarPasadas(pasadas);
  const juicios = [];
  let ultimoError = null;

  for (let i = 0; i < total; i += 1) {
    // En serie, no en paralelo: el endpoint limita peticiones y en paralelo se
    // satura; tres llamadas de golpe devuelven más fallos que las mismas tres
    // encadenadas.
    const resultado = await juzgarUnaVez(data, { env, fetchImpl, timeoutMs });
    if (resultado.error) {
      ultimoError = resultado;
      continue;
    }
    juicios.push(resultado);
  }

  // Ninguna pasada llegó: se devuelve el error como antes, con el texto del
  // modelo cuando lo hubo, para que se distinga un juez tonto de un juez roto.
  if (!juicios.length) return { error: ultimoError?.error || 'El juez no dio ninguna pasada.' };

  return promediarJuicios(juicios);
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

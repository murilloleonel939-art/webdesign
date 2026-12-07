// Juicio visual de la obra publicada.
//
// La nota de la rúbrica es reproducible pero ciega a lo que ve una persona: una
// página plana puede sacar 9.7 mientras una que vende se queda en 7.6. Aquí se
// pide una segunda lectura, con la captura delante, y se guarda APARTE: en
// `informe.json` el campo `juicio` acompaña a la nota, nunca la sustituye.
//
// El circuito completo son tres pasos, y los tres se hacen aquí:
//   1. capturar la obra ya servida en /obra/<slug> (con el medidor del calificador);
//   2. juzgarla (cuatro notas y veredicto);
//   3. compararla contra la captura de la referencia mejor puntuada.
//
// Si no hay captura no hay juicio (`null`), pero quien llama guarda el motivo: un
// `null` mudo fue el defecto que dejó todas las obras sin juicio en producción.

import fs from 'node:fs';
import path from 'node:path';

import { LIMITES } from './config.mjs';

// La nota comercial: lo que ve quien va a comprar, con la misma vara para todas
// las obras. Es una media ponderada de los cuatro ejes del juez, no un número
// nuevo: impacto y confianza pesan más porque son lo que decide si alguien se
// queda o se va; promesa y contacto, lo que decide si escribe.
//
// No sustituye a la rúbrica técnica del calificador. Son dos medidas distintas:
// la técnica dice si la página está bien hecha, la comercial si además vende.
export const PESOS_NOTA_COMERCIAL = { impacto: 0.3, promesa: 0.2, confianza: 0.3, contacto: 0.2 };
export const FORMULA_NOTA_COMERCIAL =
  'nota_comercial = impacto*0.3 + promesa*0.2 + confianza*0.3 + contacto*0.2 (redondeada a un decimal)';

const unDecimal = (numero) => Math.round(numero * 10) / 10;

// `null` cuando el juez no dio los cuatro ejes: sin los cuatro no hay nota, y
// no se rellena el hueco con la media de los que haya.
export function notaComercialDe(obra) {
  if (!obra) return null;
  if (typeof obra.nota_comercial === 'number') return obra.nota_comercial;

  const ejes = Object.keys(PESOS_NOTA_COMERCIAL).map((eje) => obra[eje]);
  if (ejes.some((nota) => typeof nota !== 'number' || Number.isNaN(nota))) return null;

  const suma = Object.entries(PESOS_NOTA_COMERCIAL).reduce((total, [eje, peso]) => total + obra[eje] * peso, 0);
  return unDecimal(suma);
}

// Nombres que el calificador y las corridas manuales ya usan para la captura de
// escritorio de una página.
export const NOMBRES_CAPTURA = ['captura-escritorio.png', 'captura.png', 'captura-hero.png'];
export const CAPTURA_DE_OBRA = NOMBRES_CAPTURA[0];

// Cada propuesta tiene su captura, en `capturas/<a|b|c>.png` dentro de la obra:
// la página de opciones las enseña y el juez mira la de cada propuesta.
export const CARPETA_CAPTURAS = 'capturas';

export function capturaDePropuesta(directorio, propuesta) {
  if (!directorio || !propuesta) return null;
  const ruta = path.join(directorio, CARPETA_CAPTURAS, `${propuesta}.png`);
  return existe(ruta) ? ruta : null;
}

export function capturaDeObra(directorio, propuesta = null) {
  if (!directorio) return null;
  if (propuesta) return capturaDePropuesta(directorio, propuesta);
  for (const nombre of NOMBRES_CAPTURA) {
    const ruta = path.join(directorio, nombre);
    if (fs.existsSync(ruta)) return ruta;
  }
  return null;
}

const mensaje = (error) => (error && error.message ? error.message : String(error));

const existe = (ruta) => {
  try {
    return Boolean(ruta) && fs.statSync(ruta).size > 0;
  } catch {
    return false;
  }
};

// --- 1. Capturar la obra publicada -----------------------------------------
//
// El estudio sirve la obra en /obra/<slug>; se mide por 127.0.0.1 porque el que
// captura es el mismo proceso que sirve, y no se sale a la red para verse a sí
// mismo. El PNG se queda en la carpeta de la obra, dentro de /data: así sobrevive
// al redespliegue y el informe puede citarlo.

export function urlDeObra(slug, puerto, propuesta = null) {
  const base = `http://127.0.0.1:${Number(puerto) || 4500}/obra/${encodeURIComponent(slug)}`;
  return propuesta ? `${base}/${encodeURIComponent(propuesta)}` : base;
}

export async function capturarObra({ directorio, slug, puerto, medir, propuesta = null, timeoutMs = LIMITES.juicio_ms }) {
  const url = urlDeObra(slug, puerto, propuesta);
  const destino = propuesta ? path.join(directorio, CARPETA_CAPTURAS, `${propuesta}.png`) : path.join(directorio, CAPTURA_DE_OBRA);
  const resultado = { ok: false, url, captura: null, nota: null, error: null, duracion_ms: 0 };

  if (typeof medir !== 'function') {
    resultado.error = 'No hay medidor disponible para capturar la obra.';
    return resultado;
  }

  const inicio = Date.now();
  try {
    if (propuesta) fs.mkdirSync(path.dirname(destino), { recursive: true });
    // El tope lo aplica el medidor: mata a su Chromium y devuelve `ok: false`.
    // Aquí no se encadena otro temporizador porque un segundo lanzador no cerraría
    // el navegador del primero.
    const medicion = await medir({ url, capturaDestino: destino, timeoutMs });
    resultado.duracion_ms = Date.now() - inicio;
    resultado.nota = medicion?.nota ?? null;

    if (!medicion?.ok) {
      resultado.error = medicion?.error || 'El medidor de la propia obra falló sin motivo.';
      return resultado;
    }
    if (!existe(destino)) {
      resultado.error = 'El medidor no dejó la captura de la obra.';
      return resultado;
    }

    resultado.ok = true;
    resultado.captura = destino;
    return resultado;
  } catch (error) {
    resultado.duracion_ms = Date.now() - inicio;
    resultado.error = mensaje(error);
    return resultado;
  }
}

// --- Dónde está la captura de la referencia --------------------------------
//
// Tres sitios, en orden: la que trajo la medición de este flujo, la caché que el
// estudio guarda al medir referencias y los informes que el calificador dejó en
// sus corridas manuales. La regla del slug se repite aquí en vez de importarla
// para no acoplar los dos proyectos (misma decisión que en medir.mjs).
export function slugDeUrl(url) {
  let base;
  try {
    const u = new URL(url);
    base = `${u.hostname}${u.pathname}`;
  } catch {
    base = String(url);
  }
  const limpio = base
    .replace(/^www\./i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (limpio || 'sitio').slice(0, 60);
}

export function capturaDeReferencia(cfg, referencia) {
  if (!referencia) return null;

  const candidatas = [];
  if (referencia.captura) candidatas.push(referencia.captura);

  const slug = referencia.url ? slugDeUrl(referencia.url) : null;
  if (slug && cfg?.mediciones) candidatas.push(path.join(cfg.mediciones, 'capturas', `${slug}.png`));
  if (slug && cfg?.calificador) {
    candidatas.push(path.join(cfg.calificador, 'informes', 'calificador', slug, CAPTURA_DE_OBRA));
  }

  for (const ruta of candidatas) {
    if (existe(ruta)) return ruta;
  }
  return null;
}

// --- 2 y 3. Juzgar y comparar ----------------------------------------------

async function contraReferencia({ buffer, comparar, referencia, cfg }) {
  if (!referencia || !referencia.url) return null;
  if (typeof comparar !== 'function') return { error: 'No hay comparador disponible.' };
  if (!buffer) return { error: 'No se pudo leer la captura de la obra para compararla.' };

  const ruta = capturaDeReferencia(cfg, referencia);
  if (!ruta) return { error: `No hay captura de la referencia ${referencia.url}.` };

  let referenciaBuffer;
  try {
    referenciaBuffer = fs.readFileSync(ruta);
  } catch (error) {
    return { error: `No se pudo leer la captura de la referencia ${referencia.url}: ${mensaje(error)}` };
  }

  try {
    // La obra va primero (A) y la referencia después (B), siempre en ese orden:
    // así `mejor: "A"` significa que la obra ganó, sin ambigüedad.
    return { ...(await comparar(buffer, referenciaBuffer)), referencia_captura: ruta };
  } catch (error) {
    return { error: mensaje(error) };
  }
}

// `referencia` es `{ url, captura }` (la captura puede ser null: entonces se
// busca en la caché si llega `cfg`). Devuelve siempre la misma forma:
//   { obra: {...}, contra_referencia: {...} | null, referencia_url }
//
// `obra` lleva lo que devuelve el juez, tal cual: las cuatro medias, la nota
// comercial, las pasadas sueltas (`pasadas`), la dispersión por eje y la marca
// `inestable`. Aquí no se recalcula nada: si se recalculara, el informe diría una
// cosa y el juez otra.
export async function juzgarObra({ directorio, juzgar, comparar = null, referencia = null, cfg = null, propuesta = null }) {
  const captura = capturaDeObra(directorio, propuesta);
  if (!captura) return null;

  const nombre = path.basename(captura);
  const salida = { obra: null, contra_referencia: null, referencia_url: referencia?.url || null };

  let buffer = null;
  try {
    buffer = fs.readFileSync(captura);
  } catch (error) {
    salida.obra = { captura: nombre, error: `No se pudo leer la captura: ${mensaje(error)}` };
  }

  // Sin PNG no hay nada que mirar: el error ya está en `obra`.
  if (buffer && typeof juzgar !== 'function') {
    salida.obra = { captura: nombre, error: 'No hay juez disponible.' };
  } else if (buffer) {
    try {
      salida.obra = { captura: nombre, ...(await juzgar(buffer)) };
    } catch (error) {
      salida.obra = { captura: nombre, error: mensaje(error) };
    }
  }

  // La nota comercial va con la fórmula escrita al lado: quien lea el informe no
  // tiene que adivinar de dónde sale ni con qué pesos.
  const notaComercial = notaComercialDe(salida.obra);
  if (notaComercial !== null) {
    salida.obra = { ...salida.obra, nota_comercial: notaComercial, formula: FORMULA_NOTA_COMERCIAL };
  }

  salida.contra_referencia = await contraReferencia({ buffer, comparar, referencia, cfg });
  return salida;
}

// El juez vive en el calificador, que es otro proyecto del mismo repo. Se importa
// por ruta en tiempo de ejecución (no en la cabecera) para que el estudio siga
// arrancando aunque el calificador no esté montado.
export async function juezDelCalificador(cfg, opciones = {}) {
  const ruta = path.join(cfg.calificador || '', 'lib', 'juez.mjs');
  const modulo = await import(ruta);
  return (captura) => modulo.juzgar(captura, opciones);
}

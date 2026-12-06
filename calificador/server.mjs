#!/usr/bin/env node
// Interfaz web mínima sobre el calificador.
//
//   node server.mjs
//   PORT=4500 node server.mjs
//
// No tiene dependencias: node:http, node:fs y la propia medición del CLI.
// Una URL a la vez, un Chromium por URL, y siempre cerrado en `finally`.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { medirUna } from './calificar.mjs';
import { cerrarTodos, navegadoresAbiertos, lanzarNavegador } from './lib/cdp.mjs';
import { tablaComparativa } from './lib/tabla.mjs';
import { cargarRubrica } from './lib/rubrica.mjs';
import { slugDeUrl, normalizarUrl, marcaDeTiempo } from './lib/util.mjs';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const RAIZ_INFORMES_POR_DEFECTO = path.join(RAIZ, 'informes', 'calificador');
const VIEWPORT = { ancho: 1440, alto: 900 };

const MAX_URLS = 10;
const TIMEOUT_URL_MS = 60_000;
const MAX_CUERPO_BYTES = 64 * 1024;

// ---------------------------------------------------------------------------
// Utilidades de entrada
// ---------------------------------------------------------------------------

const esc = (valor) =>
  String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    const trozos = [];
    let total = 0;
    req.on('data', (trozo) => {
      total += trozo.length;
      if (total > MAX_CUERPO_BYTES) {
        rechazar(new Error('El formulario es demasiado grande'));
        req.destroy();
        return;
      }
      trozos.push(trozo);
    });
    req.on('end', () => resolver(Buffer.concat(trozos).toString('utf8')));
    req.on('error', rechazar);
  });
}

function urlsDelCuerpo(cuerpo, tipo) {
  if (tipo.includes('application/json')) {
    try {
      const datos = JSON.parse(cuerpo || '{}');
      if (Array.isArray(datos.urls)) return datos.urls.map(String);
      return String(datos.urls ?? '').split('\n');
    } catch {
      return [];
    }
  }
  const parametros = new URLSearchParams(cuerpo);
  return String(parametros.get('urls') ?? '').split('\n');
}

// Devuelve { urls } o { invalidas, mensaje }. El mensaje está escrito para una
// persona que acaba de pegar algo en una caja de texto.
function validarEntradas(lineas) {
  const limpias = lineas.map((linea) => linea.trim()).filter((linea) => linea.length > 0);

  if (!limpias.length) {
    return { error: 'Pegá al menos una URL, una por línea.' };
  }
  if (limpias.length > MAX_URLS) {
    return {
      error: `Máximo ${MAX_URLS} URLs por envío. Llegaron ${limpias.length}. Dividilas en tandas.`,
    };
  }

  const invalidas = [];
  const validas = [];
  for (const linea of limpias) {
    const pareceUrl = /^https?:\/\/[^\s/]+/i.test(linea);
    let url = null;
    if (pareceUrl) {
      try {
        const u = new URL(linea);
        if (u.protocol === 'http:' || u.protocol === 'https:') url = u.href;
      } catch {
        url = null;
      }
    }
    if (url) validas.push({ original: linea, url });
    else invalidas.push(linea);
  }

  if (invalidas.length) {
    return {
      error:
        invalidas.length === 1
          ? `Esta entrada no es una URL http:// o https://: ${invalidas[0]}`
          : `Estas entradas no son URLs http:// o https://: ${invalidas.join(' · ')}`,
      invalidas,
    };
  }

  const vistas = new Set();
  const sinDuplicados = [];
  for (const entrada of validas) {
    if (vistas.has(entrada.url)) continue;
    vistas.add(entrada.url);
    sinDuplicados.push(entrada);
  }
  return { urls: sinDuplicados };
}

// ---------------------------------------------------------------------------
// Medición: una URL, un navegador, cierre garantizado
// ---------------------------------------------------------------------------

const colaDeMedicion = (() => {
  let cola = Promise.resolve();
  return (tarea) => {
    const resultado = cola.then(tarea, tarea);
    cola = resultado.then(
      () => undefined,
      () => undefined
    );
    return resultado;
  };
})();

export async function medirUrl({ original, url }, rubrica, raizInformes) {
  const slug = slugDeUrl(url);
  const directorio = path.join(raizInformes, slug);
  fs.mkdirSync(directorio, { recursive: true });

  let navegador = null;
  let expirado = false;
  let resumen = null;

  // El tope cubre también el arranque de Chromium. Al vencer no se deja el
  // proceso vivo: se cierra, y la medición pendiente falla sola.
  const temporizador = setTimeout(() => {
    expirado = true;
    navegador?.cerrar();
  }, TIMEOUT_URL_MS);

  try {
    navegador = await lanzarNavegador();
    if (expirado) throw new Error('Timeout de 60 s');

    resumen = await medirUna(navegador, original, rubrica);
    if (expirado) {
      resumen.ok = false;
      resumen.error = 'Timeout de 60 s';
      resumen.medidas = null;
      resumen.puntuacion = null;
      resumen.capturas = {};
    }
  } catch (error) {
    resumen = {
      url,
      slug,
      ok: false,
      error: expirado ? 'Timeout de 60 s' : error.message,
      medidas: null,
      puntuacion: null,
      capturas: {},
      duracion_ms: 0,
    };
  } finally {
    // Cierre en el camino malo también: nada de Chromium sobreviviendo a la URL.
    clearTimeout(temporizador);
    if (navegador) await navegador.cerrar();
  }

  const estado = {
    url,
    url_final: resumen.url_final ?? null,
    slug,
    ok: Boolean(resumen.ok),
    error: resumen.ok ? null : resumen.error,
    capturado_en: resumen.capturado_en ?? null,
    duracion_ms: resumen.duracion_ms ?? 0,
    actualizado_en: marcaDeTiempo(),
  };
  fs.writeFileSync(path.join(directorio, 'resultado.json'), `${JSON.stringify(estado, null, 2)}\n`);

  return resumen;
}

// ---------------------------------------------------------------------------
// Lectura de informes desde disco
// ---------------------------------------------------------------------------

function leerJson(ruta) {
  try {
    return JSON.parse(fs.readFileSync(ruta, 'utf8'));
  } catch {
    return null;
  }
}

function informesEnDisco(raizInformes) {
  let entradas = [];
  try {
    entradas = fs.readdirSync(raizInformes, { withFileTypes: true });
  } catch {
    return [];
  }
  const informes = [];
  for (const entrada of entradas) {
    if (!entrada.isDirectory()) continue;
    const directorio = path.join(raizInformes, entrada.name);
    const medidas = leerJson(path.join(directorio, 'medidas.json'));
    const resultado = leerJson(path.join(directorio, 'resultado.json'));
    if (!medidas && !resultado) continue;
    informes.push({
      id: entrada.name,
      url: medidas?.url || resultado?.url || entrada.name,
      ok: Boolean(medidas) && resultado?.ok !== false,
      error: medidas ? null : resultado?.error || 'sin medidas',
      nota: medidas?.puntuacion?.nota_final ?? null,
      fecha: medidas?.capturado_en || resultado?.actualizado_en || null,
      tieneCaptura: fs.existsSync(path.join(directorio, 'captura-escritorio.png')),
      medidas,
    });
  }
  return informes.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

// ---------------------------------------------------------------------------
// Plantillas
// ---------------------------------------------------------------------------

const CSS = `
:root {
  --papel: #fbfbf9;
  --tinta: #1c1c1a;
  --tinta-suave: #5f5e58;
  --linea: #d8d6cf;
  --linea-fuerte: #b9b7ae;
  --acento: #1d5343;
  --acento-tenue: #eef2ef;
  --alerta-borde: #b08a2e;
  --alerta-fondo: #fbf6e6;
  --alerta-tinta: #6b5310;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--papel);
  color: var(--tinta);
  font-family: ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 14px;
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}
.marco { max-width: 940px; margin: 0 auto; padding: 40px 24px 72px; }
.marco--angosto { max-width: 720px; }
header.barra {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--linea-fuerte);
  margin-bottom: 32px;
}
.barra a { color: var(--tinta); text-decoration: none; }
.marca { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
.marca span { color: var(--tinta-suave); font-weight: 400; }
.barra .nota-uso { font-size: 12.5px; color: var(--tinta-suave); }
h1 { font-size: 22px; line-height: 1.25; letter-spacing: -0.015em; margin: 0 0 8px; font-weight: 600; }
h2 { font-size: 14px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--tinta-suave); margin: 0 0 14px; font-weight: 600; }
p { margin: 0 0 16px; }
p.entradilla { color: var(--tinta-suave); max-width: 62ch; margin-bottom: 28px; }
label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
textarea {
  display: block;
  width: 100%;
  min-height: 168px;
  padding: 14px 16px;
  border: 1px solid var(--linea-fuerte);
  border-radius: 3px;
  background: #fff;
  color: var(--tinta);
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.7;
  resize: vertical;
}
textarea:focus, button:focus-visible, a:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
.acciones { display: flex; align-items: center; gap: 16px; margin-top: 16px; }
button {
  font: inherit;
  font-weight: 600;
  font-size: 14px;
  color: #fff;
  background: var(--acento);
  border: 1px solid var(--acento);
  border-radius: 3px;
  padding: 9px 22px;
  cursor: pointer;
}
button:hover { background: #17453a; }
button[disabled] { opacity: 0.55; cursor: progress; }
.pista { font-size: 12.5px; color: var(--tinta-suave); }
section { margin-top: 44px; }
.aviso {
  border: 1px solid var(--alerta-borde);
  background: var(--alerta-fondo);
  color: var(--alerta-tinta);
  border-radius: 3px;
  padding: 14px 16px;
  margin-bottom: 32px;
}
.aviso strong { display: block; margin-bottom: 4px; }
.lista { border: 1px solid var(--linea); border-radius: 3px; background: #fff; }
.lista__fila {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: baseline;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--linea);
}
.lista__fila:last-child { border-bottom: 0; }
.lista__url { color: var(--tinta); text-decoration: none; font-weight: 500; word-break: break-all; }
.lista__url:hover { text-decoration: underline; }
.lista__fecha { color: var(--tinta-suave); font-size: 12.5px; }
.nota { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; }
.nota--fallo { color: var(--tinta-suave); font-weight: 400; font-size: 12.5px; }
.vacio { padding: 20px 16px; color: var(--tinta-suave); font-size: 13px; }
.resumen {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 20px 0 24px;
  border-bottom: 1px solid var(--linea);
  margin-bottom: 32px;
}
.resumen__url { font-size: 15px; word-break: break-all; margin: 0 0 4px; }
.resumen__meta { font-size: 12.5px; color: var(--tinta-suave); }
.resumen__nota { text-align: right; white-space: nowrap; }
.resumen__nota .cifra {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 38px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}
.resumen__nota .cifra small { font-size: 15px; color: var(--tinta-suave); font-weight: 400; }
.resumen__nota .etiqueta { display: block; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--tinta-suave); margin-top: 6px; }
table { width: 100%; border-collapse: collapse; border: 1px solid var(--linea); background: #fff; }
th, td { text-align: left; padding: 10px 14px; border-bottom: 1px solid var(--linea); vertical-align: top; }
th { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--tinta-suave); font-weight: 600; background: var(--acento-tenue); }
tbody tr:last-child td { border-bottom: 0; }
td.num, th.num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
tfoot td { font-weight: 600; background: var(--acento-tenue); border-top: 1px solid var(--linea-fuerte); }
.peso { color: var(--tinta-suave); font-size: 12.5px; }
.captura { margin-top: 28px; }
.captura img { display: block; width: 100%; height: auto; border: 1px solid var(--linea); border-radius: 3px; background: #fff; }
.captura figcaption { font-size: 12.5px; color: var(--tinta-suave); margin-top: 8px; }
.pie { margin-top: 56px; padding-top: 16px; border-top: 1px solid var(--linea); font-size: 12.5px; color: var(--tinta-suave); }
.volver { font-size: 13px; }
.volver a { color: var(--acento); }
@media (max-width: 620px) {
  .resumen { flex-direction: column; }
  .resumen__nota { text-align: left; }
  .lista__fila { grid-template-columns: 1fr; gap: 4px; }
}
`;

function pagina({ titulo, cuerpo, angosto = false }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)} · Calificador</title>
<style>${CSS}</style>
</head>
<body>
<div class="marco${angosto ? ' marco--angosto' : ''}">
<header class="barra">
  <a class="marca" href="/">Calificador <span>· medición de escritorio 1440×900</span></a>
  <span class="nota-uso">Una URL a la vez</span>
</header>
${cuerpo}
</div>
</body>
</html>
`;
}

function formatearFecha(iso) {
  if (!iso) return '—';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return '—';
  return fecha.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function filaDeInforme(informe) {
  const nota =
    informe.ok && Number.isFinite(informe.nota)
      ? `<span class="nota">${informe.nota.toFixed(1)}</span>`
      : `<span class="nota--fallo">${informe.ok ? 'sin nota' : 'falló'}</span>`;
  return `<div class="lista__fila">
  <a class="lista__url" href="/informe/${encodeURIComponent(informe.id)}">${esc(informe.url)}</a>
  <span class="lista__fecha">${esc(formatearFecha(informe.fecha))}</span>
  ${nota}
</div>`;
}

function vistaInicio(raizInformes, { error = null, valores = '' } = {}) {
  const informes = informesEnDisco(raizInformes);
  const aviso = error
    ? `<div class="aviso" role="alert"><strong>No se pudo calificar</strong>${esc(error)}</div>`
    : '';
  const lista = informes.length
    ? `<div class="lista">${informes.map(filaDeInforme).join('\n')}</div>`
    : '<div class="lista"><p class="vacio">Todavía no hay informes. Pegá la primera URL arriba.</p></div>';

  return pagina({
    titulo: 'Inicio',
    angosto: true,
    cuerpo: `
<h1>Calificar sitios</h1>
<p class="entradilla">Una URL por línea. Se miden de a una, con Chromium a 1440×900, y se guarda una captura de página completa por sitio.</p>
${aviso}
<form method="post" action="/calificar" id="form-calificar">
  <label for="urls">URLs</label>
  <textarea id="urls" name="urls" spellcheck="false" autocomplete="off" placeholder="https://ejemplo.com&#10;https://otro.com">${esc(valores)}</textarea>
  <div class="acciones">
    <button type="submit">Calificar</button>
    <span class="pista">http:// o https:// · hasta 10 por envío · 60 s por sitio</span>
  </div>
</form>
<section>
  <h2>Informes generados</h2>
  ${lista}
</section>
<p class="pie">Las notas salen de reglas con umbral explícito. El detalle de cada una está en el <code>medidas.json</code> del sitio.</p>
<script>
document.getElementById('form-calificar').addEventListener('submit', function () {
  var boton = this.querySelector('button');
  boton.disabled = true;
  boton.textContent = 'Midiendo…';
});
</script>
`,
  });
}

function vistaInforme(ids, raizInformes) {
  const partes = [];
  const faltan = [];

  for (const id of ids) {
    const directorio = path.join(raizInformes, id);
    const medidas = leerJson(path.join(directorio, 'medidas.json'));
    const resultado = leerJson(path.join(directorio, 'resultado.json'));
    if (!medidas && !resultado) {
      faltan.push(id);
      continue;
    }
    partes.push(
      bloqueDeInforme(id, medidas, resultado, {
        tieneCaptura: fs.existsSync(path.join(directorio, 'captura-escritorio.png')),
      })
    );
  }

  if (!partes.length) return null;

  const titulo = ids.length === 1 ? ids[0] : `${ids.length} sitios`;
  return pagina({
    titulo,
    cuerpo: `
<p class="volver"><a href="/">← Volver</a></p>
${partes.join('\n')}
${faltan.length ? `<div class="aviso"><strong>Informes no encontrados</strong>${esc(faltan.join(', '))}</div>` : ''}
`,
  });
}

function bloqueDeInforme(id, medidas, resultado, { tieneCaptura = false } = {}) {
  const ok = Boolean(medidas);
  const url = medidas?.url || resultado?.url || id;
  const nota = medidas?.puntuacion?.nota_final;
  const fecha = medidas?.capturado_en || resultado?.actualizado_en || null;
  const duracion = resultado?.duracion_ms;
  const contaminada =
    Boolean(medidas?.medicion_contaminada) ||
    Boolean(medidas?.consentimiento?.medicion_contaminada);

  const cabecera = `<div class="resumen">
  <div>
    <p class="resumen__url">${esc(url)}</p>
    <p class="resumen__meta">
      ${esc(formatearFecha(fecha))}
      ${Number.isFinite(duracion) ? ` · ${(duracion / 1000).toFixed(1)} s` : ''}
      ${medidas?.url_final && medidas.url_final !== medidas.url ? ` · terminó en ${esc(medidas.url_final)}` : ''}
    </p>
  </div>
  <div class="resumen__nota">
    ${
      ok && Number.isFinite(nota)
        ? `<span class="cifra">${nota.toFixed(1)}<small> / 10</small></span><span class="etiqueta">nota final</span>`
        : '<span class="cifra">—</span><span class="etiqueta">sin medición</span>'
    }
  </div>
</div>`;

  if (!ok) {
    return `${cabecera}
<div class="aviso" role="alert">
  <strong>Este sitio no se pudo medir</strong>
  <p>${esc(resultado?.error || 'No hay medidas guardadas.')}</p>
  <p class="pista">Sin medición no hay número: no se le inventa ninguna nota.</p>
</div>`;
  }

  const advertencias = [];
  if (contaminada) {
    advertencias.push(`<div class="aviso" role="alert">
  <strong>Banner de cookies sin cerrar</strong>
  La medición está contaminada: el overlay seguía en pantalla y tapa parte del primer viewport. Método intentado: ${esc(medidas?.consentimiento?.metodo || 'desconocido')}.
</div>`);
  }
  if (medidas?.capturas?.escritorio?.recortada_a_20000px) {
    advertencias.push(`<div class="aviso" role="alert">
  <strong>Captura recortada</strong>
  La página supera los 20 000 px de alto; la captura corta ahí.
</div>`);
  }

  const dimensiones = medidas?.puntuacion?.dimensiones || {};
  const filas = Object.entries(dimensiones)
    .map(
      ([clave, dim]) => `<tr>
  <td>${esc(dim.nombre || clave)}</td>
  <td class="num peso">${Number.isFinite(dim.peso) ? `${dim.peso} %` : '—'}</td>
  <td class="num">${Number.isFinite(dim.nota) ? dim.nota.toFixed(1) : '—'}</td>
</tr>`
    )
    .join('\n');

  // medidas.json no guarda el bloque de capturas: el archivo es la verdad.
  const captura = tieneCaptura
    ? `<figure class="captura">
  <a href="/captura/${encodeURIComponent(id)}/captura-escritorio.png">
    <img src="/captura/${encodeURIComponent(id)}/captura-escritorio.png" alt="Captura de página completa de ${esc(url)}" loading="lazy">
  </a>
  <figcaption>Captura de escritorio, página completa · <a href="/captura/${encodeURIComponent(id)}/captura-escritorio.png">abrir el PNG</a></figcaption>
</figure>`
    : '';

  return `${cabecera}
${advertencias.join('\n')}
<table>
  <thead>
    <tr><th>Dimensión</th><th class="num">Peso</th><th class="num">Nota</th></tr>
  </thead>
  <tbody>
${filas}
  </tbody>
  <tfoot>
    <tr><td>Nota final ponderada</td><td class="num">100 %</td><td class="num">${Number.isFinite(nota) ? nota.toFixed(1) : '—'}</td></tr>
  </tfoot>
</table>
${captura}`;
}

function vistaError(mensaje, estado = 400) {
  return {
    estado,
    html: pagina({
      titulo: 'Error',
      angosto: true,
      cuerpo: `
<p class="volver"><a href="/">← Volver</a></p>
<div class="aviso" role="alert"><strong>No se pudo calificar</strong>${esc(mensaje)}</div>
<p class="pista">Cada línea tiene que ser una URL que empiece por http:// o https://, y como máximo se aceptan ${MAX_URLS} por envío.</p>
`,
    }),
  };
}

// ---------------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------------

function segmentos(rutaCruda) {
  return rutaCruda
    .split('/')
    .filter((parte) => parte.length > 0)
    .map((parte) => {
      try {
        return decodeURIComponent(parte);
      } catch {
        return null;
      }
    });
}

const ID_VALIDO = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ARCHIVO_VALIDO = /^[a-z0-9][a-z0-9-]*\.png$/;

function enviar(res, estado, tipo, cuerpo, extra = {}) {
  res.writeHead(estado, {
    'content-type': tipo,
    'content-length': Buffer.byteLength(cuerpo),
    'x-content-type-options': 'nosniff',
    ...extra,
  });
  res.end(cuerpo);
}

export function crearServidor({ raizInformes = RAIZ_INFORMES_POR_DEFECTO, ejecutar = medirUrl } = {}) {
  fs.mkdirSync(raizInformes, { recursive: true });

  const servidor = http.createServer(async (req, res) => {
    let rutaCruda;
    try {
      rutaCruda = new URL(req.url, 'http://localhost').pathname;
    } catch {
      enviar(res, 400, 'text/plain; charset=utf-8', 'Petición inválida');
      return;
    }

    const metodo = req.method || 'GET';

    try {
      if (rutaCruda === '/' && metodo === 'GET') {
        enviar(res, 200, 'text/html; charset=utf-8', vistaInicio(raizInformes));
        return;
      }

      if (rutaCruda === '/calificar') {
        if (metodo !== 'POST') {
          enviar(res, 405, 'text/plain; charset=utf-8', 'Método no permitido', { allow: 'POST' });
          return;
        }
        await manejarCalificar(req, res, raizInformes, ejecutar);
        return;
      }

      if (rutaCruda.startsWith('/informe/')) {
        // Varias URLs en un envío → /informe/a,b. Se aceptan comas en un mismo
        // segmento y también segmentos separados.
        const ids = segmentos(rutaCruda.slice('/informe'.length))
          .filter(Boolean)
          .flatMap((parte) => parte.split(','))
          .filter(Boolean);
        if (!ids.length || ids.some((id) => !id || !ID_VALIDO.test(id))) {
          enviar(res, 404, 'text/html; charset=utf-8', vistaError('Ese informe no existe.', 404).html);
          return;
        }
        const html = vistaInforme(ids, raizInformes);
        if (!html) {
          enviar(res, 404, 'text/html; charset=utf-8', vistaError('Ese informe no existe.', 404).html);
          return;
        }
        enviar(res, 200, 'text/html; charset=utf-8', html);
        return;
      }

      if (rutaCruda.startsWith('/captura/')) {
        servirCaptura(res, segmentos(rutaCruda.slice('/captura'.length)), raizInformes);
        return;
      }

      enviar(res, 404, 'text/plain; charset=utf-8', 'No encontrado');
    } catch (error) {
      if (!res.headersSent) {
        enviar(res, 500, 'text/html; charset=utf-8', vistaError(`Error interno: ${error.message}`, 500).html);
      } else {
        res.end();
      }
    }
  });

  // La cola es secuencial: un solo POST mide a la vez. Chromium consume memoria
  // y dos pestañas midiendo al mismo tiempo se pisan las medidas.
  servidor.colaDeMedicion = colaDeMedicion;
  return servidor;
}

async function manejarCalificar(req, res, raizInformes, ejecutar) {
  const cuerpo = await leerCuerpo(req);
  const tipo = String(req.headers['content-type'] || '');
  const entradas = urlsDelCuerpo(cuerpo, tipo);
  const validacion = validarEntradas(entradas);

  if (validacion.error) {
    const { estado, html } = vistaError(validacion.error, 400);
    enviar(res, estado, 'text/html; charset=utf-8', html);
    return;
  }

  const rubrica = cargarRubrica();

  const informes = await colaDeMedicion(async () => {
    const hechos = [];
    for (const entrada of validacion.urls) {
      hechos.push(await ejecutar(entrada, rubrica, raizInformes));
    }
    return hechos;
  });

  // La tabla Markdown se escribe con TODO lo que hay en disco, no solo con el
  // lote: si no, cada envío borraba el trabajo anterior.
  try {
    const todos = informesEnDisco(raizInformes).map((informe) => ({
      url: informe.url,
      slug: informe.id,
      ok: informe.ok,
      error: informe.error,
      directorio_relativo: informe.id,
      // medidas.json envuelve las medidas reales en su campo `medidas`.
      medidas: informe.medidas?.medidas || null,
      puntuacion: informe.medidas?.puntuacion || null,
    }));
    const tabla = tablaComparativa(todos, {
      generadoEn: marcaDeTiempo(),
      viewport: VIEWPORT,
      rubrica,
    });
    fs.writeFileSync(path.join(raizInformes, 'tabla.md'), `${tabla}\n`);
  } catch {
    /* la tabla es un extra: si falla, el informe HTML ya está escrito */
  }

  const ids = informes.map((informe) => informe.slug);
  res.writeHead(303, { location: `/informe/${ids.map(encodeURIComponent).join(',')}` });
  res.end();
}

function servirCaptura(res, partes, raizInformes) {
  // Se validan los segmentos uno a uno antes de tocar el disco: nada de ../,
  // nada de separadores decodificados, nada que no sea un .png con nombre simple.
  if (partes.length !== 2) {
    enviar(res, 404, 'text/plain; charset=utf-8', 'No encontrado');
    return;
  }
  const [id, archivo] = partes;
  if (!id || !archivo || !ID_VALIDO.test(id) || !ARCHIVO_VALIDO.test(archivo)) {
    enviar(res, 400, 'text/plain; charset=utf-8', 'Ruta inválida');
    return;
  }

  const directorio = path.resolve(raizInformes, id);
  const destino = path.resolve(directorio, archivo);
  const dentro = directorio.startsWith(path.resolve(raizInformes) + path.sep);
  if (!dentro || path.dirname(destino) !== directorio) {
    enviar(res, 400, 'text/plain; charset=utf-8', 'Ruta inválida');
    return;
  }

  let datos;
  try {
    datos = fs.readFileSync(destino);
  } catch {
    enviar(res, 404, 'text/plain; charset=utf-8', 'Captura no encontrada');
    return;
  }

  res.writeHead(200, {
    'content-type': 'image/png',
    'content-length': datos.length,
    'cache-control': 'public, max-age=300',
    'x-content-type-options': 'nosniff',
  });
  res.end(datos);
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------

const esEjecutablePrincipal =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (esEjecutablePrincipal) {
  const puerto = Number(process.env.PORT) || 4500;
  const servidor = crearServidor();

  servidor.listen(puerto, '0.0.0.0', () => {
    process.stdout.write(`Calificador escuchando en http://0.0.0.0:${puerto}\n`);
  });

  let cerrando = false;
  const apagar = async (senal) => {
    if (cerrando) return;
    cerrando = true;
    process.stdout.write(`${senal}: cerrando servidor y navegadores …\n`);
    servidor.close();
    await cerrarTodos();
    process.exit(0);
  };

  process.once('SIGTERM', () => apagar('SIGTERM'));
  process.once('SIGINT', () => apagar('SIGINT'));

  process.on('unhandledRejection', (error) => {
    process.stderr.write(`Promesa rechazada sin manejar: ${error?.stack || error}\n`);
  });

  // Diagnóstico barato para ver si algo quedó vivo.
  process.on('exit', () => {
    if (navegadoresAbiertos()) process.stderr.write(`Aviso: quedaban ${navegadoresAbiertos()} navegadores abiertos.\n`);
  });
}

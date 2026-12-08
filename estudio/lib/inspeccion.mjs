// Qué es una candidata, medido en su HTML: tienda o landing, al día o vieja,
// sobria o saturada.
//
// Todo sale del texto y del marcado que la página sirve, sin navegador y sin
// modelo. Es la parte que faltaba: la búsqueda traía sitios del sector, se medía
// su nota técnica y se replicaban los mejores; nadie miraba si eran lo que el
// cliente había pedido. Un catálogo de 30 tarjetas con precio tiene buena nota
// técnica y arruina una landing.
//
// Las señales son binarias y con umbral escrito al lado, para que un descarte se
// pueda discutir con el número en la mano.

export const UMBRALES = {
  // «más de 8 bloques repetidos de la misma forma con precio dentro»
  precios_en_rejilla: 8,
  // «más de 12 enlaces a fichas de producto»
  enlaces_producto: 12,
  // «año de copyright anterior al actual menos uno»
  anio_de_gracia: 1,
};

// Con `g` a propósito: lo que se cuenta no es «¿hay precio?» sino cuántos, y el
// número es el que justifica el descarte («30 precios»).
const precioSuelto = /\$\s?\d|\d\s?\$|€\s?\d|\d\s?€|£\s?\d/gi;

// Texto de compra o de carrito. Basta uno para que la página sea una tienda.
const RX_COMPRA = new RegExp(
  [
    'a[ñn]adir (?:al |a la )?(?:carrito|cesta|bolsa)',
    'agregar (?:al |a la )?(?:carrito|cesta|bolsa)',
    '\\bcomprar(?: ahora)?\\b',
    '\\bfinalizar (?:la )?compra\\b',
    '\\bcarrito(?: de compra)?\\b',
    '\\bmi cesta\\b',
    '\\bir a pagar\\b',
    '\\bcheckout\\b',
    '\\bprecio(?: unitario| final| total)?\\s*:',
    '\\bIVA incluido\\b',
    '\\bdesde\\b[^.]{0,16}[$€]\\s?\\d',
  ].join('|'),
  'gi'
);

// Fichas de producto: solo enlaces de verdad (`<a href>`), y nunca una hoja de
// estilos ni un recurso del CDN. Contar `/cdn/shop/…css` como ficha de producto
// convertiría cualquier tema de Shopify en una tienda, que es justo el error que
// se está corrigiendo.
const RX_ENLACE_PRODUCTO = /\/(?:product|producto|shop|tienda|catalogo|catalog|item|p)\//i;
const RX_RECURSO = /\.(?:css|js|mjs|json|png|jpe?g|webp|svg|woff2?|ttf|ico|xml|txt)(?:\?|#|$)/i;

export function enlacesAProducto(html) {
  const vistos = new Set();
  for (const encontrado of String(html).matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    const href = encontrado[1].trim();
    if (!href || href.startsWith('#') || RX_RECURSO.test(href)) continue;
    if (/\/(?:cdn|assets?)\//i.test(href)) continue;
    if (!RX_ENLACE_PRODUCTO.test(href)) continue;
    vistos.add(href);
  }
  return vistos.size;
}

const RX_COPYRIGHT = /(?:©|&copy;|copyright|derechos reservados)[^\d<]{0,60}((?:19|20)\d{2})|((?:19|20)\d{2})[^\d<]{0,30}(?:©|copyright)/gi;

const RX_VIEWPORT = /<meta[^>]+name\s*=\s*["']?viewport/i;
const RX_TABLA = /<table\b/gi;
const RX_MODERNO = /display\s*:\s*(?:inline-|inline\s+)?grid|grid-template|\bclamp\(|--[a-z0-9-]+\s*:/i;
const RX_H1_TAMANO = /h1[^{}]{0,80}\{[^{}]*font-size\s*:\s*([\d.]+)\s*(px|rem|em)/gi;
const RX_COLOR = /#([0-9a-f]{3}|[0-9a-f]{6})\b|rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/gi;

const sinEtiquetas = (html) =>
  String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const contar = (rx, texto) => (texto ? (texto.match(rx) || []).length : 0);

function unicos(valores, maximo = 6) {
  const vistos = [];
  for (const valor of valores) {
    const limpio = String(valor).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!limpio || vistos.includes(limpio)) continue;
    vistos.push(limpio);
    if (vistos.length >= maximo) break;
  }
  return vistos;
}

// Año del pie. Se toma el más alto de los que la página declara como copyright:
// el más alto es el que la propia página considera su año.
export function anioDeCopyright(textoVisible) {
  let anio = null;
  for (const encontrado of String(textoVisible).matchAll(RX_COPYRIGHT)) {
    const valor = Number(encontrado[1] || encontrado[2]);
    if (!Number.isFinite(valor)) continue;
    if (anio === null || valor > anio) anio = valor;
  }
  return anio;
}

// Saturación máxima de la paleta declarada. Se mide en HSL, como en el kit del
// calificador: un gris no satura, un magenta sí.
function saturacionDe(r, g, b) {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const luz = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return 0;
  return delta / (1 - Math.abs(2 * luz - 1));
}

function hexARgb(hex) {
  const limpio = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  return [
    Number.parseInt(limpio.slice(0, 2), 16),
    Number.parseInt(limpio.slice(2, 4), 16),
    Number.parseInt(limpio.slice(4, 6), 16),
  ];
}

export function saturacionMaxima(html) {
  let maxima = 0;
  for (const encontrado of String(html).matchAll(RX_COLOR)) {
    const [r, g, b] = encontrado[1]
      ? hexARgb(encontrado[1])
      : [Number(encontrado[2]), Number(encontrado[3]), Number(encontrado[4])];
    const sat = saturacionDe(r, g, b);
    if (Number.isFinite(sat) && sat > maxima) maxima = sat;
  }
  return redondear(maxima, 3);
}

// Escala del titular: el font-size más alto declarado para un h1, en píxeles.
export function escalaDelTitular(html) {
  let maxima = 0;
  for (const encontrado of String(html).matchAll(RX_H1_TAMANO)) {
    const valor = Number(encontrado[1]);
    if (!Number.isFinite(valor)) continue;
    const unidad = encontrado[2].toLowerCase();
    const px = unidad === 'px' ? valor : valor * 16;
    if (px > maxima) maxima = px;
  }
  return Math.round(maxima);
}

const redondear = (valor, decimales = 2) => {
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
};

// El tono de la página en una sola cifra de 0 (sobria) a 1 (grita): pesa la
// saturación del color, la densidad de imagen y la escala del titular. No hace
// falta adivinar el ánimo de nadie; lo que hace falta es poder ordenar.
export function tonoDe({ saturacion, densidadImagen, escalaTitular }) {
  const sat = Math.min(1, saturacion / 0.9);
  const densidad = Math.min(1, densidadImagen / 4);
  const escala = Math.min(1, Math.max(0, escalaTitular - 32) / 48);
  return redondear(0.5 * sat + 0.3 * densidad + 0.2 * escala, 3);
}

// La inspección completa. `anioActual` se inyecta para que la prueba no dependa
// del reloj del que corre la suite.
export function inspeccionarHtml(html, { url = null, anioActual = new Date().getFullYear() } = {}) {
  const fuente = String(html ?? '');
  const visible = sinEtiquetas(fuente);
  const palabras = visible ? visible.split(/\s+/).filter(Boolean).length : 0;

  const textosDeCompra = unicos([...visible.matchAll(RX_COMPRA)].map((m) => m[0]));
  const precios = contar(precioSuelto, visible);
  const enlacesProducto = enlacesAProducto(fuente);

  const anioCopyright = anioDeCopyright(visible);
  const viewport = RX_VIEWPORT.test(fuente);
  const tablas = contar(RX_TABLA, fuente);
  const moderno = RX_MODERNO.test(fuente);

  const esTienda =
    textosDeCompra.length > 0 ||
    precios > UMBRALES.precios_en_rejilla ||
    enlacesProducto > UMBRALES.enlaces_producto;

  const anios = [];
  if (anioCopyright !== null && anioCopyright < anioActual - UMBRALES.anio_de_gracia) {
    anios.push(`copyright de ${anioCopyright}`);
  }
  if (!viewport) anios.push('sin meta viewport');
  if (tablas > 0 && !moderno) anios.push(`${tablas} tablas de maquetación y cero CSS moderno`);

  const imagenes =
    (fuente.match(/<img\b/gi) || []).length + (fuente.match(/background-image|url\(\s*['"]?[^)]*\.(?:jpe?g|png|webp)/gi) || []).length;
  const densidadImagen = redondear(imagenes / Math.max(1, palabras / 100), 2);
  const saturacion = saturacionMaxima(fuente);
  const escalaTitular = escalaDelTitular(fuente);

  return {
    ok: true,
    url,
    tienda: {
      esTienda,
      textosDeCompra,
      precios,
      enlacesProducto,
      umbrales: { precios: UMBRALES.precios_en_rejilla, enlaces: UMBRALES.enlaces_producto },
    },
    vigencia: {
      anioCopyright,
      anioActual,
      viewport,
      tablas,
      moderno,
      desactualizada: anios.length > 0,
      motivos: anios,
    },
    tono: {
      saturacion,
      densidadImagen,
      escalaTitular,
      imagenes,
      palabras,
      valor: tonoDe({ saturacion, densidadImagen, escalaTitular }),
    },
  };
}

// Cuánto se parece la página al tono que pidió el cliente: -1 es «lo contrario»
// y +1 es «justo eso». El neutro no ordena nada.
export function coincidenciaDeTono(inspeccion, tono) {
  const valor = Number(inspeccion?.tono?.valor);
  if (!Number.isFinite(valor)) return 0;
  if (tono === 'sobrio') return redondear(1 - 2 * valor, 3);
  if (tono === 'con_fuerza') return redondear(2 * valor - 1, 3);
  return 0;
}

// La decisión, con el motivo y el número. Un descarte sin número no se puede
// discutir, y una lista de descartes sin motivo no se puede auditar.
export function veredictoDeInspeccion(inspeccion, { pedido = null } = {}) {
  if (!inspeccion || inspeccion.ok === false) {
    return { descartar: false, motivo: null, numero: null, senal: null };
  }

  const tienda = inspeccion.tienda || {};
  const vigencia = inspeccion.vigencia || {};

  // 1. No es lo que pidió: para una landing, un catálogo de tienda fuera. Basta
  //    una señal, y se dice cuál y con qué número.
  if (pedido?.clase === 'landing' && tienda.esTienda) {
    const partes = [];
    if (tienda.textosDeCompra?.length) partes.push(`«${tienda.textosDeCompra[0]}»`);
    if (tienda.precios) partes.push(`${tienda.precios} precios`);
    if (tienda.enlacesProducto) partes.push(`${tienda.enlacesProducto} enlaces a fichas`);
    const numero = tienda.precios || tienda.enlacesProducto || tienda.textosDeCompra?.length || 1;
    return {
      descartar: true,
      senal: 'tienda',
      numero,
      motivo: `es una tienda y el encargo pide una landing: ${partes.join(', ')} (${numero})`,
    };
  }

  // 2. Desactualizada: no se replica una página que ya no se mantiene.
  if (vigencia.desactualizada) {
    const numero = vigencia.anioCopyright ?? vigencia.tablas ?? 0;
    const motivo = `desactualizada: ${(vigencia.motivos || []).join(', ')}`;
    return {
      descartar: true,
      senal: vigencia.anioCopyright !== null ? 'antiguedad' : 'maquetacion',
      numero,
      motivo: `${motivo} (${numero})`,
    };
  }

  return { descartar: false, motivo: null, numero: null, senal: null };
}

// Lectura de una candidata por HTTP: una petición por URL, sin navegador. Si no
// se puede leer, se dice y la candidata sigue viva: no se descarta por un fallo
// de red.
export const MAX_BYTES_INSPECCION = 2_000_000;

export async function inspeccionarUrl({
  url,
  fetchImpl = fetch,
  timeoutMs = 10_000,
  anioActual = new Date().getFullYear(),
} = {}) {
  const inicio = Date.now();
  try {
    const respuesta = await fetchImpl(url, {
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'estudio-web/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    const crudo = await respuesta.text();
    const html = crudo.length > MAX_BYTES_INSPECCION ? crudo.slice(0, MAX_BYTES_INSPECCION) : crudo;
    return { ...inspeccionarHtml(html, { url, anioActual }), bytes: html.length, duracion_ms: Date.now() - inicio };
  } catch (error) {
    return {
      ok: false,
      url,
      error: error?.message || String(error),
      duracion_ms: Date.now() - inicio,
    };
  }
}

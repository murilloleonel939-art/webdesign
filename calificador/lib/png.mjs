// PNG en Node, sin dependencias.
//
// Hace falta por una razón concreta: el modelo rechaza imágenes de más de 8000
// px por lado y las capturas de página completa del calificador pasan de esa
// altura con facilidad (1440×8928 no es raro). Para juzgar hay que reducirlas
// antes de mandarlas, y aquí no hay ImageMagick ni sharp.
//
// Cubre lo que produce Chromium en una captura: PNG de 8 bits por canal, color
// tipo 2 (RGB) o 6 (RGBA), sin entrelazar. Cualquier otra cosa devuelve null y
// quien llama decide.
//
// Las funciones son puras sobre Buffer: no tocan el DOM ni la red.

import zlib from 'node:zlib';

const FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC32 de PNG (polinomio 0xEDB88320), calculado una vez.
const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = TABLA_CRC[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function trozo(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length, 0);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo), 0);
  return Buffer.concat([largo, cuerpo, crc]);
}

export function esPng(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 8 && buffer.subarray(0, 8).equals(FIRMA);
}

// Lee un PNG y devuelve { ancho, alto, pixeles } con los píxeles en RGBA.
// null si el formato no es de los que manejamos.
export function leerPng(buffer) {
  if (!esPng(buffer)) return null;

  let ancho = 0;
  let alto = 0;
  let profundidad = 0;
  let tipoColor = 0;
  let entrelazado = 0;
  const datos = [];

  let pos = 8;
  while (pos + 8 <= buffer.length) {
    const largo = buffer.readUInt32BE(pos);
    const tipo = buffer.toString('ascii', pos + 4, pos + 8);
    const inicio = pos + 8;
    const fin = inicio + largo;
    if (fin + 4 > buffer.length) break;

    if (tipo === 'IHDR') {
      ancho = buffer.readUInt32BE(inicio);
      alto = buffer.readUInt32BE(inicio + 4);
      profundidad = buffer[inicio + 8];
      tipoColor = buffer[inicio + 9];
      entrelazado = buffer[inicio + 12];
    } else if (tipo === 'IDAT') {
      datos.push(buffer.subarray(inicio, fin));
    } else if (tipo === 'IEND') {
      break;
    }
    pos = fin + 4;
  }

  if (!ancho || !alto) return null;
  if (profundidad !== 8) return null;
  if (tipoColor !== 2 && tipoColor !== 6) return null;
  if (entrelazado !== 0) return null;
  if (!datos.length) return null;

  const canales = tipoColor === 6 ? 4 : 3;
  const bytesPorPixel = canales;
  const anchoFila = ancho * bytesPorPixel;

  let crudo;
  try {
    crudo = zlib.inflateSync(Buffer.concat(datos));
  } catch {
    return null;
  }
  if (crudo.length < (anchoFila + 1) * alto) return null;

  const lineas = Buffer.alloc(anchoFila * alto);
  let anterior = Buffer.alloc(anchoFila);
  for (let y = 0; y < alto; y += 1) {
    const origen = y * (anchoFila + 1);
    const filtro = crudo[origen];
    const fila = crudo.subarray(origen + 1, origen + 1 + anchoFila);
    const destino = lineas.subarray(y * anchoFila, (y + 1) * anchoFila);
    fila.copy(destino);

    for (let x = 0; x < anchoFila; x += 1) {
      const a = x >= bytesPorPixel ? destino[x - bytesPorPixel] : 0;
      const b = anterior[x];
      const c = x >= bytesPorPixel ? anterior[x - bytesPorPixel] : 0;
      let valor = destino[x];
      switch (filtro) {
        case 0:
          break;
        case 1:
          valor += a;
          break;
        case 2:
          valor += b;
          break;
        case 3:
          valor += (a + b) >> 1;
          break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          valor += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default:
          return null;
      }
      destino[x] = valor & 0xff;
    }
    anterior = destino;
  }

  const pixeles = new Uint8Array(ancho * alto * 4);
  for (let i = 0, j = 0; i < anchoFila * alto; i += bytesPorPixel, j += 4) {
    pixeles[j] = lineas[i];
    pixeles[j + 1] = lineas[i + 1];
    pixeles[j + 2] = lineas[i + 2];
    pixeles[j + 3] = canales === 4 ? lineas[i + 3] : 255;
  }

  return { ancho, alto, pixeles };
}

export function escribirPng({ ancho, alto, pixeles }) {
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera[8] = 8; // 8 bits por canal
  cabecera[9] = 6; // RGBA
  cabecera[10] = 0; // deflate
  cabecera[11] = 0; // filtro adaptativo
  cabecera[12] = 0; // sin entrelazar

  const filas = Buffer.alloc((ancho * 4 + 1) * alto);
  for (let y = 0; y < alto; y += 1) {
    const destino = y * (ancho * 4 + 1);
    filas[destino] = 0; // filtro None: la imagen reducida ya es suave
    Buffer.from(pixeles.buffer, pixeles.byteOffset + y * ancho * 4, ancho * 4).copy(filas, destino + 1);
  }

  return Buffer.concat([
    FIRMA,
    trozo('IHDR', cabecera),
    trozo('IDAT', zlib.deflateSync(filas, { level: 9 })),
    trozo('IEND', Buffer.alloc(0)),
  ]);
}

// Reduce por media de bloques (factor entero) hasta que el lado mayor quepa en
// `maxLado`. Devuelve null si no se pudo leer el PNG.
export function reducirPng(buffer, maxLado = 7800) {
  const imagen = leerPng(buffer);
  if (!imagen) return null;

  const mayor = Math.max(imagen.ancho, imagen.alto);
  if (mayor <= maxLado) return { png: buffer, factor: 1, ancho: imagen.ancho, alto: imagen.alto };

  const factor = Math.ceil(mayor / maxLado);
  const ancho = Math.max(1, Math.floor(imagen.ancho / factor));
  const alto = Math.max(1, Math.floor(imagen.alto / factor));
  const pixeles = new Uint8Array(ancho * alto * 4);

  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let cuantos = 0;
      for (let dy = 0; dy < factor; dy += 1) {
        const fy = Math.min(imagen.alto - 1, y * factor + dy);
        for (let dx = 0; dx < factor; dx += 1) {
          const fx = Math.min(imagen.ancho - 1, x * factor + dx);
          const i = (fy * imagen.ancho + fx) * 4;
          r += imagen.pixeles[i];
          g += imagen.pixeles[i + 1];
          b += imagen.pixeles[i + 2];
          a += imagen.pixeles[i + 3];
          cuantos += 1;
        }
      }
      const j = (y * ancho + x) * 4;
      pixeles[j] = Math.round(r / cuantos);
      pixeles[j + 1] = Math.round(g / cuantos);
      pixeles[j + 2] = Math.round(b / cuantos);
      pixeles[j + 3] = Math.round(a / cuantos);
    }
  }

  return { png: escribirPng({ ancho, alto, pixeles }), factor, ancho, alto };
}

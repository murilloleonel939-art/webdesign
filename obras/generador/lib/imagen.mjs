// Dimensiones reales de una imagen sin dependencias.
//
// Se leen al generar para escribir width/height en el <img> y evitar saltos de
// maqueta. Solo JPEG y PNG: es lo que el brief usa. Devuelve null si no se puede
// determinar, y entonces el render omite los atributos en vez de inventarlos.

import fs from 'node:fs';

export function dimensionesJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buffer.length) {
    if (buffer[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marcador = buffer[i + 1];
    // Marcadores sin longitud (RST, TEM, relleno).
    if (marcador === 0xff || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd8)) {
      i += 2;
      continue;
    }
    if (marcador === 0xd9 || marcador === 0xda) return null;
    const largo = buffer.readUInt16BE(i + 2);
    const esSof =
      marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4 && marcador !== 0xc8 && marcador !== 0xcc;
    if (esSof) {
      if (i + 9 > buffer.length) return null;
      return { alto: buffer.readUInt16BE(i + 5), ancho: buffer.readUInt16BE(i + 7) };
    }
    i += 2 + largo;
  }
  return null;
}

export function dimensionesPng(buffer) {
  const firma = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(firma)) return null;
  return { ancho: buffer.readUInt32BE(16), alto: buffer.readUInt32BE(20) };
}

export function dimensionesDeArchivo(ruta) {
  try {
    const buffer = fs.readFileSync(ruta);
    return dimensionesJpeg(buffer) || dimensionesPng(buffer);
  } catch {
    return null;
  }
}

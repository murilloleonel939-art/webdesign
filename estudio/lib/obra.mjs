// Publicación de la obra.
//
// El generador no se reescribe ni se toca: se importan sus tres estructuras, sus
// hojas de estilo, su validador y sus utilidades de salida. Lo único propio es la
// ruta de las fotos (la biblioteca descargada, no `img/` del generador) y el
// destino (la carpeta de obras del estudio).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const estructuras = new Map();

// --- Contraste y color, del calificador
//
// WCAG ya está resuelto en `calificador/lib/color.mjs` y `calificador/lib/kit.mjs`
// (luminancia, ratio, corrección de tono). El estudio no lo reescribe: carga esos
// módulos del mismo calificador con el que mide. Si no están, se falla en voz
// alta antes de publicar una paleta que no se puede comprobar.
const AQUI_LIB = path.dirname(fileURLToPath(import.meta.url));

function buscarCalificador() {
  const candidatos = [
    process.env.CALIFICADOR_DIR,
    '/app/calificador',
    path.join(AQUI_LIB, '..', '..', 'calificador'),
  ];
  for (const candidato of candidatos) {
    if (!candidato) continue;
    if (fs.existsSync(path.join(candidato, 'lib', 'color.mjs'))) return path.resolve(candidato);
  }
  return null;
}

const RUTA_CALIFICADOR = buscarCalificador();
const color = RUTA_CALIFICADOR ? await import(path.join(RUTA_CALIFICADOR, 'lib', 'color.mjs')) : null;
const kitCal = RUTA_CALIFICADOR ? await import(path.join(RUTA_CALIFICADOR, 'lib', 'kit.mjs')) : null;

async function piezasDe(cfg, nombre) {
  if (estructuras.has(`${cfg.generador}:${nombre}`)) return estructuras.get(`${cfg.generador}:${nombre}`);
  const carpeta = path.join(cfg.generador, 'estructuras', nombre);
  if (!fs.existsSync(path.join(carpeta, 'render.mjs'))) {
    throw new Error(`La estructura "${nombre}" no existe en el generador.`);
  }
  const modulo = await import(path.join(carpeta, 'render.mjs'));
  const css = fs.readFileSync(path.join(carpeta, 'estilos.css'), 'utf8');
  const piezas = { modulo, css };
  estructuras.set(`${cfg.generador}:${nombre}`, piezas);
  return piezas;
}

const libs = async (cfg) => {
  const base = path.join(cfg.generador, 'lib');
  const [jsonld, fotos, salida, html, imagen] = await Promise.all([
    import(path.join(base, 'jsonld.mjs')),
    import(path.join(base, 'fotos.mjs')),
    import(path.join(base, 'salida.mjs')),
    import(path.join(base, 'html.mjs')),
    import(path.join(base, 'imagen.mjs')),
  ]);
  return { jsonld, fotos, salida, html, imagen };
};

// El documento es el mismo que arma el generador (misma cabecera, mismo JSON-LD,
// mismas fuentes): si cambiara, la obra dejaría de ser la del generador.
function documento({ brief, meta, cuerpo, esc, serializarJsonLd, construirJsonLd }) {
  const titulo = brief.seo.titulo || brief.negocio.nombre;
  const descripcion = brief.seo.descripcion || brief.propuesta.entradilla || '';
  const jsonld = serializarJsonLd(construirJsonLd(brief));
  const fuentes = meta.fuentes;

  return `<!DOCTYPE html>
<html lang="${esc(brief.idioma || 'es-CO')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descripcion)}">
${fuentes ? `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${esc(fuentes)}" rel="stylesheet">\n` : ''}<link rel="stylesheet" href="css/estilos.css">
<script type="application/ld+json">
${jsonld}
</script>
</head>
<body>

${cuerpo}

</body>
</html>
`;
}

// Brief final = contenido del modelo + fotos de la biblioteca. Las fotos las pone
// el estudio; el modelo no describe imágenes que no existen.
export function unirBrief(contenido, { fotos, encargo }) {
  return {
    ...contenido,
    idioma: contenido.idioma || 'es-CO',
    negocio: {
      ...contenido.negocio,
      ciudad: contenido.negocio?.ciudad || encargo?.negocio?.ciudad || null,
      pais: contenido.negocio?.pais || encargo?.negocio?.pais || null,
      alcance: contenido.negocio?.alcance || encargo?.negocio?.alcance || null,
      codigo_pais: contenido.negocio?.codigo_pais || null,
    },
    direccion_diseno: contenido.direccion_diseno || encargo?.direccion_diseno || null,
    fotos: fotos.map(({ unsplash, ...resto }) => resto),
  };
}

// La paleta del kit tiene dos semánticas que no se pueden mezclar: tinta es
// color de texto, superficie oscura es fondo de banda. Cuando el único color
// oscuro del kit es su gris de texto (#737373), las bandas a sangre salían
// grises y el texto encima no se leía.
const RATIO_AA = 4.5;
const LUMINANCIA_OSCURA = 0.25;
// Una tinta derivada va por debajo de eso: el gris medio del texto no sirve de
// fondo aunque su luminancia pase el umbral de banda.
const LUMINANCIA_TINTA = 0.1;

const rgbDe = (c) => [c.r, c.g, c.b];

const hexDe = (rgb) =>
  `#${rgb.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('')}`;

// HSL para mover solo la luminosidad de un color: en RGB, aclarar termina
// recortando el canal más alto y el tono se va con él.
function aHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return { h, s, l };
}

function deHsl({ h, s, l }) {
  if (!s) return { r: l * 255, g: l * 255, b: l * 255, a: 1 };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const canal = (t) => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return { r: canal(h + 1 / 3) * 255, g: canal(h) * 255, b: canal(h - 1 / 3) * 255, a: 1 };
}

// Mismo tono y saturación, otra luminosidad.
const conLuminosidad = (hsl, l) => deHsl({ h: hsl.h, s: hsl.s, l: Math.min(1, Math.max(0, l)) });

function exigirColor() {
  if (!color || !kitCal) {
    throw new Error(
      'No encuentro calificador/lib/color.mjs: sin él no se puede comprobar el contraste del kit ' +
        '(CALIFICADOR_DIR apunta al calificador del estudio).'
    );
  }
}

// El verde del botón flotante de WhatsApp no es la marca del negocio. Si el kit
// lo declara (o, en kits viejos sin `acento_origen`, si el color lo delata), la
// página usa el secundario o un tono derivado, y el verde se queda en su botón.
export function acentoDePagina(colores) {
  exigirColor();
  const acento = color.parsearColor(colores.acento);
  const origen =
    colores.acento_origen ||
    (!acento ? 'ninguno' : kitCal.esVerdeWhatsapp(rgbDe(acento)) ? 'whatsapp' : 'marca');
  if (origen !== 'whatsapp' || !acento) return { acento: colores.acento, origen };

  const secundario = color.parsearColor(colores.fondo_secundario);
  if (secundario && !kitCal.esVerdeWhatsapp(rgbDe(secundario))) {
    return { acento: colores.fondo_secundario, origen };
  }
  return { acento: hexDe(kitCal.oscurecerHasta(rgbDe(acento), 0.18)), origen };
}

// El papel tampoco: el color de fondo del kit se descarta si es de la marca del
// widget. Solo se acepta cuando consta que ese color cubre el documento —un
// negocio que de verdad es verde—, y eso lo demuestra el área que midió el
// calificador. Un kit viejo, sin área, no se cree: la estructura conserva su
// propia paleta en vez de publicarse con el verde de un botón.
const CUBRE_DOCUMENTO = 0.5;

export function papelDelKit(colores) {
  exigirColor();
  const rgb = color.parsearColor(colores?.fondo);
  if (!rgb) return null;
  if (!kitCal.esColorDeWhatsapp(rgbDe(rgb))) return colores.fondo;
  const area = Number(colores.fondo_area_px);
  const total = Number(colores.area_documento);
  const cubre = Number.isFinite(area) && Number.isFinite(total) && total > 0 && area / total >= CUBRE_DOCUMENTO;
  return cubre ? colores.fondo : null;
}

// ¿Este color es de la marca del widget flotante?
export function esColorDeWhatsapp(valor) {
  exigirColor();
  const rgb = color.parsearColor(valor);
  return Boolean(rgb) && kitCal.esColorDeWhatsapp(rgbDe(rgb));
}

// Fondo de las bandas oscuras. Orden: el secundario si ya es oscuro, el acento
// oscurecido, y por último una tinta derivada del color de texto. Nunca el gris
// intermedio del kit.
export function superficieOscura(colores, acentoPaginaHex) {
  exigirColor();
  const secundario = color.parsearColor(colores.fondo_secundario);
  if (
    secundario &&
    !kitCal.esColorDeWhatsapp(rgbDe(secundario)) &&
    color.luminancia(secundario) <= LUMINANCIA_OSCURA
  ) {
    return { color: colores.fondo_secundario, origen: 'fondo_secundario' };
  }
  const acento = color.parsearColor(acentoPaginaHex);
  if (acento) {
    return { color: hexDe(kitCal.oscurecerHasta(rgbDe(acento), LUMINANCIA_OSCURA)), origen: 'acento_oscurecido' };
  }
  const texto = color.parsearColor(colores.texto) || { r: 32, g: 32, b: 32 };
  return { color: hexDe(kitCal.oscurecerHasta(rgbDe(texto), LUMINANCIA_TINTA)), origen: 'tinta_derivada' };
}

// El acento tiene que distinguirse de la banda oscura. En la página publicada los
// dos resolvían al mismo azul (#1d4ed8): el acento declarado se descartaba por ser
// el verde de WhatsApp, caía al secundario, y el secundario era justo la banda.
// Un botón con `background: var(--acento)` desaparecía en la banda.
//
// La marca no se toca mientras quede margen: se oscurece la banda hasta 3:1. El
// suelo de luminancia marca el límite —por debajo la banda deja de ser un color
// del kit— y solo entonces se aclara el acento. Se mueve la luminosidad en HSL,
// nunca el tono: el acento sigue siendo el color del negocio.
const RATIO_ACENTO = 3;
const LUMINANCIA_MINIMA_BANDA = 0.02;

export function separarAcentoDeBanda(acentoHex, superficie) {
  exigirColor();
  const acento = color.parsearColor(acentoHex);
  const banda = color.parsearColor(superficie?.color);
  if (!acento || !banda) return { acento: acentoHex, superficie, ratio: null, ajuste: null };

  let ratio = color.ratioContraste(acento, banda);
  if (ratio >= RATIO_ACENTO) return { acento: acentoHex, superficie, ratio, ajuste: null };

  // 1) la banda baja mientras le quede luminancia que gastar
  const hslBanda = aHsl(banda);
  let bandaActual = banda;
  let luzBanda = hslBanda.l;
  while (color.luminancia(bandaActual) > LUMINANCIA_MINIMA_BANDA && luzBanda > 0) {
    luzBanda = Math.max(0, luzBanda - 0.02);
    bandaActual = conLuminosidad(hslBanda, luzBanda);
    ratio = color.ratioContraste(acento, bandaActual);
    if (ratio >= RATIO_ACENTO) {
      return {
        acento: acentoHex,
        superficie: { color: hexDe(rgbDe(bandaActual)), origen: `${superficie.origen}+oscurecida` },
        ratio,
        ajuste: 'banda oscurecida',
      };
    }
  }

  // 2) la banda ya no puede bajar: se aclara el acento, mismo tono y saturación
  const hslAcento = aHsl(acento);
  let acentoActual = acento;
  let luzAcento = hslAcento.l;
  while (ratio < RATIO_ACENTO && luzAcento < 1) {
    luzAcento = Math.min(1, luzAcento + 0.01);
    acentoActual = conLuminosidad(hslAcento, luzAcento);
    ratio = color.ratioContraste(acentoActual, bandaActual);
  }
  return {
    acento: hexDe(rgbDe(acentoActual)),
    superficie: { color: hexDe(rgbDe(bandaActual)), origen: `${superficie.origen}+oscurecida` },
    ratio,
    ajuste: 'acento aclarado',
  };
}

// El texto del kit contra el papel: si no llega a AA se corrige el tono, con la
// misma función que usa el calificador al construir el kit.
export function textoLegible(textoHex, papelHex) {
  exigirColor();
  const texto = color.parsearColor(textoHex);
  const papel = color.parsearColor(papelHex);
  if (!texto || !papel) return textoHex;
  if (color.ratioContraste(texto, papel) >= RATIO_AA) return textoHex;
  return hexDe(kitCal.corregirContraste(rgbDe(texto), rgbDe(papel)));
}

// Convierte el kit de la mejor referencia en un bloque de CSS que sobreescribe
// los tokens de color y tipografía de la estructura. Solo sobreescribe lo que el
// kit trae; el resto de la hoja queda como la escribió la estructura.
// Los tokens de color que salen del kit, sin CSS. Se separan de `cssDelKit` para
// que las tres propuestas puedan declarar en el informe qué colores usaron sin
// tener que volver a analizar su propia hoja de estilos.
export function tokensDelKit(kit) {
  if (!kit?.colores) return { tokens: {}, notas: [] };
  const c = kit.colores;
  const { acento: acentoResuelto, origen: origenAcento } = acentoDePagina(c);
  const { acento, superficie, ratio: ratioAcento, ajuste } = separarAcentoDeBanda(
    acentoResuelto,
    superficieOscura(c, acentoResuelto)
  );
  // El papel y la tinta del kit solo entran si no son la marca del widget. Sin
  // papel honesto no se emite `--papel`: la estructura se queda con el suyo.
  const papel = papelDelKit(c);
  const textoBruto = esColorDeWhatsapp(c.texto) ? null : c.texto;
  const texto = textoBruto && papel ? textoLegible(textoBruto, papel) : textoBruto;

  const tokens = {
    '--papel': papel,
    '--tinta': texto,
    '--tinta-b': texto,
    '--tinta-c': texto,
    // `--papel-b` lo usan las estructuras como color de texto sobre una banda
    // oscura (la franja de pruebas), nunca como fondo: si el kit mete ahí el
    // secundario oscuro, el texto desaparece contra la banda. El papel es papel.
    '--papel-b': papel,
    '--acento': acento,
    '--amarillo': acento,
    '--amarillo-c': acento,
    '--superficie-oscura': superficie.color,
  };

  const notas = [
    ...(papel ? [] : [`papel: ${c.fondo} descartado (marca de WhatsApp sin área que lo respalde)`]),
    `superficie oscura: ${superficie.color} (${superficie.origen})`,
    `acento: ${acento || 'sin acento'} (${origenAcento})`,
  ];
  if (ratioAcento) {
    notas.push(
      `acento/banda: ${color.redondear(ratioAcento, 2)}:1 (objetivo ${RATIO_ACENTO}:1${ajuste ? `, ${ajuste}` : ''})`
    );
  }
  return { tokens, notas };
}

export function cssDelKit(kit, prefijoTokens = {}) {
  if (!kit?.colores) return '';
  const lineas = [];
  const { tokens: delKit, notas } = tokensDelKit(kit);
  const tokens = { ...delKit, ...prefijoTokens };
  for (const [token, valor] of Object.entries(tokens)) {
    if (valor) lineas.push(`  ${token}: ${valor};`);
  }
  if (kit.tipografia?.texto) {
    lineas.push(`  --fuente-texto: ${kit.tipografia.texto};`);
  }
  if (kit.tipografia?.titular) {
    lineas.push(`  --fuente-titular: ${kit.tipografia.titular};`);
    lineas.push(`  --fuente-display: ${kit.tipografia.titular};`);
    lineas.push(`  --fuente-display-b: ${kit.tipografia.titular};`);
    lineas.push(`  --fuente-titular-c: ${kit.tipografia.titular};`);
  }
  if (kit.forma?.radio_mas_usado) {
    lineas.push(`  --radio: ${kit.forma.radio_mas_usado};`);
  }
  return `/* Kit de diseño aplicado desde la mejor referencia medida.\n   Generado por el estudio; auditable en informe.json (kit_diseno).\n   ${notas.join(' · ')} */\n:root {\n${lineas.join('\n')}\n}\n`;
}

// Emite una paleta ya resuelta (la de una propuesta) como bloque de CSS. A
// diferencia de `cssDelKit`, aquí no se decide nada: los colores vienen dados y
// lo único que se toma del kit es la tipografía y el radio, para que las tres
// propuestas de una misma obra sigan pareciendo del mismo negocio.
export function cssDePaleta(paleta, kit = null, prefijoTokens = {}) {
  const tokens = { ...(paleta?.tokens || {}), ...prefijoTokens };
  if (!Object.keys(tokens).length) return '';

  const lineas = [];
  for (const [token, valor] of Object.entries(tokens)) {
    if (valor) lineas.push(`  ${token}: ${valor};`);
  }
  if (kit?.tipografia?.texto) lineas.push(`  --fuente-texto: ${kit.tipografia.texto};`);
  if (kit?.tipografia?.titular) {
    lineas.push(`  --fuente-titular: ${kit.tipografia.titular};`);
    lineas.push(`  --fuente-display: ${kit.tipografia.titular};`);
    lineas.push(`  --fuente-display-b: ${kit.tipografia.titular};`);
    lineas.push(`  --fuente-titular-c: ${kit.tipografia.titular};`);
  }
  if (kit?.forma?.radio_mas_usado) lineas.push(`  --radio: ${kit.forma.radio_mas_usado};`);

  const notas = Array.isArray(paleta?.notas) && paleta.notas.length ? `\n   ${paleta.notas.join(' · ')}` : '';
  return `/* Paleta de la propuesta ${paleta?.letra || ''}: ${paleta?.rol || 'paleta'}.${notas} */\n:root {\n${lineas.join('\n')}\n}\n${ajustesDeRol(paleta)}`;
}

// Cuando la paleta invierte el papel y la banda, dos rótulos y un panel de las
// estructuras dejan de leerse: están escritos a mano dando por hecho que la
// franja de pruebas es oscura y que el formulario va sobre blanco. No se toca el
// generador: se atan esos tres sitios a los tokens de la propia paleta, y solo en
// la propuesta que invierte.
function ajustesDeRol(paleta) {
  if (paleta?.rol !== 'invertida') return '';
  return `/* La propuesta invertida deja el papel oscuro y las bandas claras: los rótulos
   que las estructuras escribían en claro se atan aquí a la paleta. */
.prueba-b__etiqueta,
.prueba__etiqueta { color: var(--papel-suave, var(--papel)); }
.form-c { background: var(--papel); }
`;
}

// Las herramientas de color del calificador, para que las paletas de las tres
// propuestas se calculen aquí y no en un módulo paralelo con otra copia de la
// misma matemática.
export const herramientasDeColor = { color, kitCal, hexDe, aHsl, deHsl };

// `carpetas` permite que una foto viva fuera de la biblioteca —la que sube el
// cliente, que se guarda en la carpeta de imágenes de la obra— sin tocar el
// generador: se busca el archivo en cada carpeta por orden y se copia el que se
// encuentra. Sin el parámetro, todo sale de la biblioteca, como siempre.
export async function componerObra({ brief, estructura, destino, cfg, kit = null, paleta = null, carpetas = null }) {
  const { modulo, css } = await piezasDe(cfg, estructura);
  const { jsonld, fotos, salida, html, imagen } = await libs(cfg);

  const origenes = (
    Array.isArray(carpetas) && carpetas.filter(Boolean).length ? carpetas.filter(Boolean) : [cfg.biblioteca]
  ).map((carpeta) => path.resolve(carpeta));
  const origenDe = (archivo) =>
    origenes.map((carpeta) => path.join(carpeta, archivo)).find((ruta) => fs.existsSync(ruta)) || null;

  // Las dimensiones, del archivo que de verdad se va a copiar: una foto subida no
  // está en la biblioteca y sin esto saldría sin width/height.
  const dimensiones = new Map();
  for (const foto of Array.isArray(brief.fotos) ? brief.fotos : []) {
    if (!foto || dimensiones.has(foto.archivo)) continue;
    const ruta = origenDe(foto.archivo);
    dimensiones.set(foto.archivo, ruta ? imagen.dimensionesDeArchivo(ruta) : null);
  }
  const { cuerpo, archivos, orden } = modulo.render(brief, { dimensiones, ancla: '#' });

  // Una foto que la estructura pide y el brief no trae sería una imagen rota: se
  // avisa antes de escribir la página.
  for (const archivo of archivos) {
    if (!origenDe(archivo)) {
      throw new Error(`La estructura ${estructura} usa ${archivo}, que no está en la biblioteca.`);
    }
  }

  // PARTE C: los colores y tipografías salen del kit de la mejor referencia,
  // no del tema fijo de la estructura. Sin kit, la hoja queda como está. Una
  // propuesta puede traer su paleta ya resuelta: entonces manda esa.
  const bloqueDeColor = paleta ? cssDePaleta(paleta, kit) : kit ? cssDelKit(kit) : '';
  const cssFinal = bloqueDeColor ? `${css}\n${bloqueDeColor}` : css;

  const pagina = documento({
    brief,
    meta: modulo.meta,
    cuerpo,
    esc: html.esc,
    serializarJsonLd: jsonld.serializarJsonLd,
    construirJsonLd: jsonld.construirJsonLd,
  });

  // El generador copia de una sola carpeta; las que no están en la biblioteca se
  // copian aquí, después, al mismo destino.
  const enBiblioteca = archivos.filter((archivo) => fs.existsSync(path.join(cfg.biblioteca, archivo)));
  const fuera = archivos.filter((archivo) => !enBiblioteca.includes(archivo));

  const escritos = salida.escribirPagina({
    destino,
    html: pagina,
    css: cssFinal,
    archivos: enBiblioteca,
    carpetaImg: cfg.biblioteca,
    raizPermitida: cfg.obras,
  });

  for (const archivo of fuera) {
    fs.copyFileSync(origenDe(archivo), path.join(escritos.directorio, 'img', archivo));
  }

  return {
    directorio: escritos.directorio,
    index: escritos.index,
    archivos,
    orden,
    secciones: html.clavesDeSeccion(cuerpo),
    meta: {
      nombre: modulo.meta.nombre,
      rejilla: modulo.meta.rejilla,
      descripcion: modulo.meta.descripcion,
      tipografia: modulo.meta.tipografia,
    },
  };
}

// Nombre de carpeta único: si el cliente repite negocio, no se pisa la anterior.
export function slugDisponible(cfg, base) {
  let candidato = base;
  let n = 2;
  while (fs.existsSync(path.join(cfg.obras, candidato))) {
    candidato = `${base}-${n}`;
    n += 1;
  }
  return candidato;
}

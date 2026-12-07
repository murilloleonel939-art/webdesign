// Las tres paletas de una obra: tres lecturas del mismo kit.
//
// El dueño del producto pidió tres prototipos distintos por encargo para que el
// cliente elija. Cambiar solo la estructura no basta: tres páginas con el mismo
// papel y el mismo acento se leen como la misma plantilla repetida. Así que las
// tres propuestas comparten brief, fotos y estructura del negocio, pero cada una
// usa una paleta derivada del mismo kit:
//
//   A — el kit tal cual: el papel del sitio y su superficie oscura, sin tocar.
//   B — la invertida: la superficie oscura del sitio pasa a dominante y el papel
//       se vuelve texto. La misma marca leída al revés.
//   C — la neutra: papel claro y tinta derivada de la tinta del sitio, con el
//       acento del kit solo en botones y detalles.
//
// Sin kit no se inventa identidad: las tres devuelven cero tokens y cada
// estructura se queda con la paleta que trae escrita en su hoja.
//
// La matemática de color no se reescribe aquí: es la del calificador, la misma
// que decide el contraste de los sitios medidos.

import {
  acentoDePagina,
  esColorDeWhatsapp,
  herramientasDeColor,
  papelDelKit,
  separarAcentoDeBanda,
  superficieOscura,
  tokensDelKit,
} from './obra.mjs';

const { color, kitCal, hexDe, aHsl, deHsl } = herramientasDeColor;

export const ROLES = ['a', 'b', 'c'];

// Qué rol de paleta lleva cada letra. Las letras son del encargo (A, B, C); los
// roles son de color, y no dependen de qué estructura monte cada propuesta.
export const ROL_DE_PROPUESTA = { a: 'kit', b: 'invertida', c: 'neutra' };

export const NOMBRE_DE_ROL = {
  kit: 'el kit del sitio tal cual',
  invertida: 'el kit invertido: superficie oscura dominante y papel como texto',
  neutra: 'neutra: papel claro, tinta derivada y el acento solo en botones y detalles',
};

// Lo que la página de opciones dice de cada paleta. El tono aplicado forma parte
// de lo que la hace distinta: dos propuestas con el mismo kit se leen distinto si
// una va apagada y la otra a plena saturación.
export const NOMBRE_DE_TONO = {
  sobrio: 'sobrio: color apagado y el acento solo en botones y detalles',
  con_fuerza: 'con fuerza: el color del kit a plena saturación',
  neutro: 'neutro: ni apagado ni a gritos',
};

export function fraseDePaleta(rol, tono = null) {
  const base = NOMBRE_DE_ROL[rol] || '';
  if (!tono || !NOMBRE_DE_TONO[tono]) return base;
  return `${base}; tono ${NOMBRE_DE_TONO[tono]}`;
}

const RATIO_AA = 4.5;
const RATIO_BANDA = 3;

// Cuánto hay que moverse para que las tres no se confundan entre sí.
const LUM_SUPERFICIE_INVERTIDA = 0.12;
const LUM_TINTA_NEUTRA = 0.06;
const LUM_SUPERFICIE_NEUTRA = 0.025;
const LUM_PAPEL_NEUTRO = 0.95;
const SATURACION_NEUTRA = 0.08;

// Tono sobrio: el color del sitio no se tira, se apaga. Papel, tinta y
// superficies bajan de saturación; el acento del kit sigue ahí, pero solo en
// botones y detalles, nunca como banda a sangre. En la corrida real el cliente
// no había pedido nada y la página salió en rojo y magenta: cuando pide «sobrio»
// el kit no puede chillar.
export const SATURACION_SOBRIA = { papel: 0.08, tinta: 0.12, superficie: 0.14 };

const array = (hex) => {
  const c = color.parsearColor(hex);
  return c ? [c.r, c.g, c.b] : null;
};

const objeto = (rgb) => ({ r: rgb[0], g: rgb[1], b: rgb[2], a: 1 });

const aHex = (o) => hexDe([o.r, o.g, o.b]);

const redondear = (n) => (typeof n === 'number' ? color.redondear(n, 2) : null);

const luminanciaDe = (hex) => {
  const c = color.parsearColor(hex);
  return c ? color.luminancia(c) : null;
};

// El mismo tono con menos saturación: se apaga el color sin cambiar de familia.
// En los extremos de luminosidad el redondeo a 8 bits vuelve a subir la
// saturación (un papel casi blanco pierde el matiz pero no el dígito), así que si
// tras bajar la saturación sigue por encima del tope se mezcla con su gris.
const apagar = (hexColor, maximo) => {
  const c = color.parsearColor(hexColor);
  if (!c) return hexColor;
  const hsl = aHsl(c);
  if (!(hsl.s > maximo)) return hexColor;
  const gris = deHsl({ h: hsl.h, s: 0, l: hsl.l });
  let intento = aHex(deHsl({ h: hsl.h, s: maximo, l: hsl.l }));
  for (let paso = 1; paso <= 50; paso += 1) {
    if (saturacionDe(intento) <= maximo) return intento;
    const t = paso / 50;
    intento = aHex({
      r: c.r + (gris.r - c.r) * t,
      g: c.g + (gris.g - c.g) * t,
      b: c.b + (gris.b - c.b) * t,
    });
  }
  return aHex(gris);
};

export function saturacionDe(hexColor) {
  const c = color.parsearColor(hexColor);
  return c ? aHsl(c).s : null;
}

export function contraste(aHexColor, bHexColor) {
  const a = color.parsearColor(aHexColor);
  const b = color.parsearColor(bHexColor);
  return a && b ? color.ratioContraste(a, b) : null;
}

// Devuelve el color tal cual si ya llega al contraste pedido y, si no, el mismo
// tono movido en luminosidad hasta alcanzarlo. `corregido` deja constancia en el
// informe: no es lo mismo un color del sitio que uno ajustado para leerse.
export function hastaContraste(hexColor, fondoHex, objetivo = RATIO_AA) {
  if (!hexColor || !fondoHex) return { color: hexColor, corregido: false, ratio: null };
  const actual = contraste(hexColor, fondoHex);
  if (actual !== null && actual >= objetivo) return { color: hexColor, corregido: false, ratio: actual };
  const fondo = array(fondoHex);
  const corregido = hexDe(kitCal.corregirContraste(array(hexColor), fondo, { objetivo }));
  return { color: corregido, corregido: true, ratio: contraste(corregido, fondoHex) };
}

// La superficie oscura tiene que seguir separándose del papel al menos 3:1, o el
// texto de la banda deja de leerse. Apagarla cambia la luminosidad poco, pero se
// comprueba igual y, si hace falta, se mueve hasta el umbral.
export function hastaBanda(superficieHex, papelHex, objetivo = RATIO_BANDA) {
  if (!superficieHex || !papelHex) return superficieHex;
  const actual = contraste(superficieHex, papelHex);
  if (actual !== null && actual >= objetivo) return superficieHex;
  const papelClaro = (luminanciaDe(papelHex) ?? 1) > 0.5;
  let hsl = aHsl(color.parsearColor(superficieHex));
  for (let paso = 0; paso < 40; paso += 1) {
    hsl = { ...hsl, l: Math.min(1, Math.max(0, hsl.l + (papelClaro ? -0.03 : 0.03))) };
    const candidato = aHex(deHsl(hsl));
    const ratio = contraste(candidato, papelHex);
    if (ratio !== null && ratio >= objetivo) return candidato;
  }
  return superficieHex;
}

// Corrige el texto hacia el lado del que viene: si la tinta es más clara que el
// fondo se aclara, y si es más oscura se oscurece. `hastaContraste` mueve el
// color hacia el fondo contrario sin mirar de dónde parte, y en la paleta
// invertida —fondo oscuro, texto claro— oscurecía el texto para «corregirlo»,
// dejando la página ilegible.
function tintaHastaAA(hexColor, fondoHex, objetivo = RATIO_AA) {
  if (!hexColor || !fondoHex) return hexColor;
  const actual = contraste(hexColor, fondoHex);
  if (actual !== null && actual >= objetivo) return hexColor;
  const masClara = (luminanciaDe(hexColor) ?? 0) >= (luminanciaDe(fondoHex) ?? 0);
  let hsl = aHsl(color.parsearColor(hexColor));
  for (let paso = 0; paso < 50; paso += 1) {
    hsl = { ...hsl, l: Math.min(1, Math.max(0, hsl.l + (masClara ? 0.02 : -0.02))) };
    const candidato = aHex(deHsl(hsl));
    if (contraste(candidato, fondoHex) >= objetivo) return candidato;
  }
  return hexColor;
}

// Un color secundario apagado: se acerca al fondo y luego se corrige hasta AA,
// que es lo que hace legible el pie de foto y la fecha.
function apagado(hexColor, fondoHex) {
  const c = color.parsearColor(hexColor);
  const f = color.parsearColor(fondoHex);
  if (!c || !f) return hexColor;
  const mezcla = aHex(color.mezclarSobre({ ...c, a: 0.72 }, f));
  return hastaContraste(mezcla, fondoHex, RATIO_AA).color;
}

const rgbaDe = (hexColor, alfa) => {
  const c = color.parsearColor(hexColor);
  if (!c) return null;
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${alfa})`;
};

// `--amarillo` (y `--amarillo-c`) no es el acento: es el relleno de la celda de
// etiqueta y de la franja de pruebas de bloques-duros, que llevan la TINTA
// encima. Pintarlas con el acento a pelo dejaba texto oscuro sobre azul saturado
// —4,6:1, AA de milagro y feo—. El relleno es un tinte del acento: 18 % de
// acento sobre el papel, corregido hasta AA contra la tinta.
export function rellenoDeDetalle(acentoHex, papelHex, tintaHex) {
  const acento = color.parsearColor(acentoHex);
  const papel = color.parsearColor(papelHex);
  if (!acento || !papel) return acentoHex;
  const tinte = aHex(color.mezclarSobre({ ...acento, a: 0.18 }, papel));
  return hastaContraste(tinte, tintaHex, RATIO_AA).color;
}

const sinKit = (rol) => ({
  rol,
  letra: rol === 'a' ? 'A' : rol === 'b' ? 'B' : 'C',
  tokens: {},
  notas: ['sin kit de diseño: esta propuesta usa la paleta propia de su estructura; no se inventó identidad'],
  contraste: null,
});

// A — el kit tal cual. Los colores salen de `tokensDelKit`, que es exactamente
// lo que el estudio publicaba antes de existir las propuestas: la propuesta A es
// la página de siempre.
function paletaKit(kit) {
  const { tokens, notas } = tokensDelKit(kit);
  const ajustes = [];
  // El papel y la superficie son los del kit tal cual. El relleno de detalle no:
  // pintado con el acento a pelo deja la tinta de la celda ilegible.
  if (tokens['--tinta'] && tokens['--papel'] && tokens['--acento']) {
    const relleno = rellenoDeDetalle(tokens['--acento'], tokens['--papel'], tokens['--tinta']);
    ajustes.push(`relleno de etiqueta: tinte del acento (${relleno}) para leerse bajo la tinta`);
    tokens['--amarillo'] = relleno;
    tokens['--amarillo-c'] = relleno;
  }
  if (tokens['--tinta'] && tokens['--papel']) {
    tokens['--tinta-suave'] = apagado(tokens['--tinta'], tokens['--papel']);
    tokens['--filete'] = rgbaDe(tokens['--tinta'], 0.18);
  }
  return {
    rol: 'kit',
    letra: 'A',
    tokens,
    notas: [...notas, ...ajustes],
    contraste: {
      texto: redondear(contraste(tokens['--tinta'], tokens['--papel'])),
      texto_sobre_banda: redondear(contraste(tokens['--papel'], tokens['--superficie-oscura'])),
      acento_sobre_papel: redondear(contraste(tokens['--acento'], tokens['--papel'])),
    },
  };
}

// B — la invertida. La superficie oscura del kit manda y el papel se vuelve
// tinta. Las bandas dejan de ser oscuras: si el fondo de la página es oscuro, el
// texto que las estructuras pintan con `var(--papel)` tiene que ir sobre claro.
function paletaInvertida(kit) {
  const c = kit.colores;
  const { acento: acentoMarca } = acentoDePagina(c);
  const notas = [];

  const base = superficieOscura(c, acentoMarca);
  let fondo = base.color;
  if (luminanciaDe(fondo) > LUM_SUPERFICIE_INVERTIDA) {
    fondo = hexDe(kitCal.oscurecerHasta(array(fondo), LUM_SUPERFICIE_INVERTIDA));
    notas.push(`superficie del kit ${base.color} oscurecida a ${fondo} para que domine la página`);
  } else {
    notas.push(`fondo dominante: ${fondo} (${base.origen})`);
  }

  // El papel del kit hace de texto. Si el sitio medido ya era oscuro, su papel es
  // oscuro y no sirve de texto sobre otra superficie oscura: no hay contraste que
  // rescatar moviendo la luminosidad 40 pasos. Ahí se usa un claro neutro y se
  // dice, en vez de publicar una página con el texto casi invisible.
  let papelKit = papelDelKit(c) || (c.texto && !esColorDeWhatsapp(c.texto) ? c.texto : null);
  let tinta = papelKit ? hastaContraste(papelKit, fondo, RATIO_AA) : { color: '#f6f6f4', corregido: false, ratio: null };
  if (!papelKit || (tinta.ratio !== null && tinta.ratio < RATIO_AA)) {
    notas.push(`el papel del kit (${papelKit || 'sin papel'}) no da texto legible sobre ${fondo}: se usa un claro neutro`);
    papelKit = '#f6f6f4';
    tinta = hastaContraste(papelKit, fondo, RATIO_AA);
  }
  if (tinta.corregido) notas.push(`el papel ${papelKit} se aclaró a ${tinta.color} para leerse sobre ${fondo}`);

  const banda = hastaContraste(papelKit, fondo, RATIO_AA);
  if (banda.corregido) notas.push(`las bandas usan ${banda.color} para que el texto oscuro se lea encima`);

  const sep = separarAcentoDeBanda(acentoMarca, { color: fondo, origen: 'fondo invertido' });
  const tintaAcento = hastaContraste(sep.acento, fondo, RATIO_AA);
  if (tintaAcento.corregido) notas.push(`acento ${sep.acento} aclarado a ${tintaAcento.color} para leerse sobre el fondo`);

  // Relleno de etiqueta: fondo de celda con la tinta encima.
  const relleno = rellenoDeDetalle(sep.acento, banda.color, tinta.color);

  const tokens = {
    '--papel': fondo,
    '--tinta': tinta.color,
    '--tinta-b': tinta.color,
    '--tinta-c': tinta.color,
    '--papel-b': fondo,
    // `--papel` hace de texto, pero apagado: es lo que lleva el rótulo pequeño de
    // la franja de pruebas sobre la banda clara.
    '--papel-suave': apagado(fondo, banda.color),
    '--acento': tintaAcento.color,
    '--amarillo': relleno,
    '--amarillo-c': relleno,
    '--superficie-oscura': banda.color,
    '--tinta-suave': apagado(tinta.color, fondo),
    '--filete': rgbaDe(tinta.color, 0.22),
  };

  return {
    rol: 'invertida',
    letra: 'B',
    tokens,
    notas: [...notas, 'acento del kit conservado como tono; solo se movió su luminosidad'],
    contraste: {
      texto: redondear(contraste(tokens['--tinta'], tokens['--papel'])),
      texto_sobre_banda: redondear(contraste(tokens['--papel'], tokens['--superficie-oscura'])),
      acento_sobre_papel: redondear(contraste(tokens['--acento'], tokens['--papel'])),
    },
  };
}

// C — la neutra. Papel claro sin el tono del sitio, tinta oscura derivada de la
// tinta medida y superficie oscura derivada de esa misma tinta. El acento no
// pinta superficies: queda para botones, filetes y detalles.
function paletaNeutra(kit) {
  const c = kit.colores;
  const notas = [];

  const papelBase = papelDelKit(c) || '#ffffff';
  const hslPapel = aHsl(color.parsearColor(papelBase));
  const papel = aHex(deHsl({ h: hslPapel.h, s: Math.min(hslPapel.s, SATURACION_NEUTRA), l: LUM_PAPEL_NEUTRO }));
  notas.push(`papel neutro ${papel} derivado de ${papelBase}`);

  const textoBase = c.texto && !esColorDeWhatsapp(c.texto) ? c.texto : '#1c1c1c';
  const hslTexto = aHsl(color.parsearColor(textoBase));
  const tintaBase = aHex(deHsl({ h: hslTexto.h, s: Math.min(hslTexto.s, SATURACION_NEUTRA), l: LUM_TINTA_NEUTRA }));
  const tinta = hastaContraste(tintaBase, papel, RATIO_AA);
  if (tinta.corregido) notas.push(`tinta ${tintaBase} corregida a ${tinta.color} para llegar a AA sobre el papel`);

  const superficie = hexDe(kitCal.oscurecerHasta(array(tintaBase), LUM_SUPERFICIE_NEUTRA));
  notas.push(`superficie oscura ${superficie} derivada de la tinta del sitio`);

  const { acento: acentoMarca, origen } = acentoDePagina(c);
  const acento = hastaContraste(acentoMarca, papel, RATIO_AA);
  if (acento.corregido) notas.push(`acento ${acentoMarca} corregido a ${acento.color} para leerse sobre el papel`);
  const relleno = rellenoDeDetalle(acentoMarca, papel, tinta.color);

  const tokens = {
    '--papel': papel,
    '--tinta': tinta.color,
    '--tinta-b': tinta.color,
    '--tinta-c': tinta.color,
    '--papel-b': papel,
    '--acento': acento.color,
    '--amarillo': relleno,
    '--amarillo-c': relleno,
    '--superficie-oscura': superficie,
    '--tinta-suave': apagado(tinta.color, papel),
    '--filete': rgbaDe(tinta.color, 0.16),
  };

  return {
    rol: 'neutra',
    letra: 'C',
    tokens,
    notas: [...notas, `acento ${tokens['--acento']} reservado a botones, filetes y detalles (origen ${origen})`],
    contraste: {
      texto: redondear(contraste(tokens['--tinta'], tokens['--papel'])),
      texto_sobre_banda: redondear(contraste(tokens['--papel'], tokens['--superficie-oscura'])),
      acento_sobre_papel: redondear(contraste(tokens['--acento'], tokens['--papel'])),
    },
  };
}

// Tono sobrio aplicado a una paleta ya resuelta: papel, tinta y superficie se
// apagan y se vuelven a comprobar (AA en el texto, 3:1 en la banda). Los tres
// roles siguen siendo distintos porque la estructura del color no cambia: A
// sigue siendo el papel del kit, B la invertida y C la neutra.
export function paletaSobria(paleta) {
  if (!paleta?.tokens?.['--papel']) return paleta;
  const tokens = { ...paleta.tokens };
  const notas = [...(paleta.notas || [])];

  const papel = apagar(tokens['--papel'], SATURACION_SOBRIA.papel);
  const tintaColor = tintaHastaAA(apagar(tokens['--tinta'], SATURACION_SOBRIA.tinta), papel, RATIO_AA);
  const superficie = hastaBanda(apagar(tokens['--superficie-oscura'], SATURACION_SOBRIA.superficie), papel);

  if (papel !== tokens['--papel']) notas.push(`tono sobrio: papel ${tokens['--papel']} apagado a ${papel}`);
  if (tintaColor !== tokens['--tinta']) notas.push(`tono sobrio: tinta ${tokens['--tinta']} apagada a ${tintaColor}`);
  if (superficie !== tokens['--superficie-oscura']) {
    notas.push(`tono sobrio: superficie ${tokens['--superficie-oscura']} apagada a ${superficie}`);
  }
  notas.push('tono sobrio: el acento del kit queda en botones y detalles, nunca como banda a sangre');

  tokens['--papel'] = papel;
  tokens['--papel-b'] = papel;
  tokens['--tinta'] = tintaColor;
  tokens['--tinta-b'] = tintaColor;
  tokens['--tinta-c'] = tintaColor;
  tokens['--superficie-oscura'] = superficie;
  tokens['--tinta-suave'] = apagado(tintaColor, papel);
  tokens['--filete'] = rgbaDe(tintaColor, 0.18);
  if (tokens['--acento']) {
    tokens['--amarillo'] = rellenoDeDetalle(tokens['--acento'], papel, tintaColor);
    tokens['--amarillo-c'] = tokens['--amarillo'];
  }

  return {
    ...paleta,
    tono: 'sobrio',
    tokens,
    notas,
    contraste: {
      texto: redondear(contraste(tokens['--tinta'], tokens['--papel'])),
      texto_sobre_banda: redondear(contraste(tokens['--papel'], tokens['--superficie-oscura'])),
      acento_sobre_papel: redondear(contraste(tokens['--acento'], tokens['--papel'])),
    },
  };
}

// Una paleta por propuesta. `kit` es el bloque `colores/tipografia/forma` de la
// mejor referencia medida, o null si no hubo ninguna. `tono` es el ánimo que
// pidió el cliente: con "sobrio" el kit se apaga; con "con_fuerza" o "neutro"
// (o sin tono) se queda como está hoy.
export function paletaDe(kit, rol, { tono = null } = {}) {
  if (!kit?.colores) return sinKit(rol);
  let paleta;
  try {
    if (rol === 'a') paleta = paletaKit(kit);
    else if (rol === 'b') paleta = paletaInvertida(kit);
    else if (rol === 'c') paleta = paletaNeutra(kit);
    else throw new Error(`Rol de paleta desconocido: ${rol}`);
  } catch (error) {
    return {
      ...sinKit(rol),
      notas: [`el kit no permitió derivar la paleta (${error.message}): la estructura usa la suya`],
    };
  }
  if (tono !== 'sobrio') return { ...paleta, tono: paleta.tono || null };
  return paletaSobria(paleta);
}

export function paletasDe(kit, { tono = null } = {}) {
  return Object.fromEntries(ROLES.map((rol) => [rol, paletaDe(kit, rol, { tono })]));
}

// Dos propuestas son la misma página con otro nombre si comparten papel, tinta y
// superficie. Sirve para el informe y para las pruebas: no basta con que el
// objeto cambie, los tres colores que se ven tienen que cambiar.
export function sonDistintas(a, b) {
  const claves = ['--papel', '--tinta', '--superficie-oscura', '--acento'];
  return claves.some((clave) => String(a?.tokens?.[clave] || '').toLowerCase() !== String(b?.tokens?.[clave] || '').toLowerCase());
}

export { RATIO_AA, RATIO_BANDA };

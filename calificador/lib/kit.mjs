// Kit de diseño: convierte las medidas de estética de una página en materia
// prima de diseño (roles de color, familias, radio, sombras).
//
// Función pura sobre el bloque `estetica` de las medidas, para poder testearla
// sin Chromium. El kit alimenta al generador: los colores y tipografías del
// sitio generado salen de aquí, no de un tema fijo.

const hex = (color) => {
  if (!color) return null;
  // color llega como "r,g,b[/alfa]" — el formato de la paleta del medidor.
  const partes = String(color).split('/');
  const [r, g, b] = partes[0].split(',').map((n) => Math.round(Number(n)));
  if ([r, g, b].some((n) => !Number.isFinite(n))) return null;
  const h = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
};

// Saturación aproximada en HSV: qué tan "vivo" es un color, para distinguir
// acento de fondos neutros.
const saturacion = (rgb) => {
  const [r, g, b] = rgb.map((n) => n / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return (max - min) / max;
};

const rgbDe = (color) => {
  const [r, g, b] = String(color).split('/')[0].split(',').map((n) => Number(n));
  return [r, g, b];
};

// Luminancia relativa WCAG 2.1 (misma fórmula que lib/color.mjs, duplicada aquí
// porque este módulo trabaja sobre el resumen ya serializado, no sobre colores
// parseados en vivo).
const luminancia = (rgb) => {
  const lineal = (v) => {
    const s = Math.min(255, Math.max(0, v)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lineal(rgb[0]) + 0.7152 * lineal(rgb[1]) + 0.0722 * lineal(rgb[2]);
};

export const ratioContraste = (a, b) => {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

// Los dos verdes que reparte el botón flotante de WhatsApp: el de su marca
// (#25d366) y el que usan las burbujas de terceros (#08b91e). El medidor los ve
// como un fondo más —el botón es un <a> con background— y sin este filtro el kit
// los corona como color de marca del negocio.
const VERDES_DE_WHATSAPP = [
  [0x25, 0xd3, 0x66],
  [0x08, 0xb9, 0x1e],
];

// Tolerancia pequeña en RGB (distancia euclídea ≤ 32, un 12 % del canal): cubre
// el mismo verde comprimido o con alfa ya compuesto sin admitir un verde de
// planta cualquiera.
const TOLERANCIA_WHATSAPP = 32;

export function esVerdeWhatsapp(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return false;
  return VERDES_DE_WHATSAPP.some((verde) => {
    const d = Math.hypot(rgb[0] - verde[0], rgb[1] - verde[1], rgb[2] - verde[2]);
    return d <= TOLERANCIA_WHATSAPP;
  });
}

// Oscurece un color, sin cambiarle el tono, hasta que su luminancia baje del
// tope. Es la salida cuando el kit no trae ninguna superficie oscura.
export function oscurecerHasta(rgb, tope, factor = 0.82) {
  const actual = [...rgb];
  for (let paso = 0; paso < 60 && luminancia(actual) > tope; paso += 1) {
    for (let i = 0; i < 3; i += 1) actual[i] = Math.max(0, actual[i] * factor);
  }
  return actual.map((n) => Math.round(n));
}

// Endurece o aclara un color hasta alcanzar contraste AA (4.5:1) contra el
// fondo, manteniendo el tono dominante: se mueve solo la luminancia.
export function corregirContraste(texto, fondo, { objetivo = 4.5 } = {}) {
  const rgbTexto = [...texto];
  const lumFondo = luminancia(fondo);
  const oscuro = lumFondo > 0.18; // fondo claro → texto hacia el negro

  for (let paso = 0; paso < 40; paso += 1) {
    if (ratioContraste(rgbTexto, fondo) >= objetivo) break;
    const factor = oscuro ? 0.93 : 1.07;
    for (let i = 0; i < 3; i += 1) {
      rgbTexto[i] = Math.max(0, Math.min(255, rgbTexto[i] * factor));
    }
  }
  return rgbTexto.map((n) => Math.round(n));
}

// Construye el kit a partir de las medidas de una página.
export function kitDeMedidas(medidas) {
  const estetica = medidas?.estetica;
  if (!estetica) return null;

  const colores = estetica.colores || {};
  const fondos = (colores.fondos || []).slice(0, 8);
  const textos = (colores.textos || []).slice(0, 8);
  if (!fondos.length || !textos.length) return null;

  // Fondo dominante: el más usado. Secundario: el segundo más usado que se
  // distinga del dominante. Acento: el fondo restante más saturado.
  const dominante = rgbDe(fondos[0].color);
  const candSecundario = fondos
    .slice(1)
    .find((f) => ratioContraste(rgbDe(f.color), dominante) > 1.4);
  const secundario = candSecundario ? rgbDe(candSecundario.color) : null;

  const usados = new Set([fondos[0].color, candSecundario?.color].filter(Boolean));
  const candAcento = fondos
    .filter((f) => !usados.has(f.color))
    .map((f) => ({ rgb: rgbDe(f.color), sat: saturacion(rgbDe(f.color)), usos: f.usos }))
    .sort((a, b) => b.sat - a.sat || b.usos - a.usos)[0];
  const acento = candAcento && candAcento.sat > 0.15 ? candAcento.rgb : null;
  const detectado = acento ? hex(acento.join(',')) : null;

  // De dónde salió el acento. Por color, no por elemento: la paleta del
  // medidor guarda valores `r,g,b` sin el nodo que los produjo, así que no hay
  // forma de saber si el verde venía de un botón flotante; se decide por su
  // valor y se declara en el kit para que el informe lo muestre.
  const acentoOrigen = !acento ? 'ninguno' : esVerdeWhatsapp(acento) ? 'whatsapp' : 'marca';

  // Un acento de WhatsApp no pinta la página: el botón se queda con su verde y
  // la marca toma el secundario (o un tono derivado del propio verde, más
  // oscuro, si no hay secundario).
  let acentoPagina = acentoOrigen === 'marca' ? detectado : null;
  if (acentoOrigen === 'whatsapp') {
    const secundarioUtil = secundario && !esVerdeWhatsapp(secundario);
    acentoPagina = secundarioUtil
      ? hex(candSecundario.color)
      : hex(oscurecerHasta(acento, 0.18).join(','));
  }

  const texto = rgbDe(textos[0].color);

  const kit = {
    colores: {
      fondo: hex(fondos[0].color),
      fondo_secundario: secundario ? hex(candSecundario.color) : null,
      acento: acentoPagina,
      acento_detectado: detectado,
      acento_origen: acentoOrigen,
      texto: hex(textos[0].color),
    },
    tipografia: {
      titular: (estetica.familias_tipograficas?.valores || [])[0] || null,
      texto: (estetica.familias_tipograficas?.valores || [])[1]
        || (estetica.familias_tipograficas?.valores || [])[0]
        || null,
    },
    forma: {
      radio_mas_usado: estetica.radios_y_sombras?.valores_radios?.[0] ?? null,
      radios_distintos: estetica.radios_y_sombras?.radios_distintos ?? 0,
      tiene_sombras: (estetica.radios_y_sombras?.sombras_distintas ?? 0) > 0,
    },
    contraste: {},
  };

  // C3: el contraste del kit no puede empeorar. Si texto/fondo no alcanza AA,
  // se corrige el tono del texto manteniendo el fondo dominante y se anota.
  const rgbFondo = rgbDe(fondos[0].color);
  const ratio = ratioContraste(texto, rgbFondo);
  if (ratio < 4.5) {
    const corregido = corregirContraste(texto, rgbFondo);
    kit.colores.texto = `#${corregido.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    kit.contraste = {
      ratio_original: Math.round(ratio * 100) / 100,
      ratio_final: Math.round(ratioContraste(corregido, rgbFondo) * 100) / 100,
      corregido: true,
      nota: 'el texto de la referencia no alcanzaba AA contra el fondo dominante; se corrigió el tono del texto manteniendo el color dominante',
    };
  } else {
    kit.contraste = { ratio: Math.round(ratio * 100) / 100, corregido: false };
  }

  return kit;
}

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

// La marca completa del widget: los verdes del botón y los tonos de su interfaz
// (cabecera, texto y fondo de la conversación). Ninguno es identidad del sitio.
// El cuarto valor es la tolerancia en RGB: el beige de la conversación está a un
// paso de cualquier gris claro, así que se exige su valor casi exacto.
const MARCAS_DE_WHATSAPP = [
  [0x25, 0xd3, 0x66, 32],
  [0x12, 0x8c, 0x7e, 24],
  [0x07, 0x5e, 0x54, 20],
  [0x34, 0xb7, 0xf1, 24],
  [0xec, 0xe5, 0xdd, 8],
  [0x08, 0xb9, 0x1e, 32],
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

// Cualquier color de la marca del widget, no solo su verde.
export function esColorDeWhatsapp(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return false;
  return MARCAS_DE_WHATSAPP.some(([r, g, b, tolerancia]) => {
    const d = Math.hypot(rgb[0] - r, rgb[1] - g, rgb[2] - b);
    return d <= tolerancia;
  });
}

// Cuánto del documento pinta un color. Es la única señal honesta de que un color
// es el fondo del sitio y no un control: el área.
const areaDelFondo = (fondo) => (Number.isFinite(fondo?.area) ? fondo.area : null);

const ordenarPorArea = (lista) => {
  const conArea = lista.every((f) => areaDelFondo(f) !== null);
  return [...lista].sort((a, b) =>
    conArea ? b.area - a.area || (b.usos || 0) - (a.usos || 0) : (b.usos || 0) - (a.usos || 0)
  );
};

// Un color de marca de WhatsApp solo puede ser el fondo del sitio si de verdad
// pinta el documento: el área lo demuestra. Un botón de 60 px no llega ni de
// lejos, así que cae y se pasa al siguiente candidato por área.
const CUBRE_DOCUMENTO = 0.5;

const esFondoLegitimo = (fondo, { areaDocumento }) => {
  if (!esColorDeWhatsapp(rgbDe(fondo.color))) return true;
  const area = areaDelFondo(fondo);
  if (area === null || !areaDocumento) return false;
  return area / areaDocumento >= CUBRE_DOCUMENTO;
};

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
  const fondosBrutos = (colores.fondos || []).slice(0, 8);
  const textosBrutos = (colores.textos || []).slice(0, 8);
  if (!fondosBrutos.length || !textosBrutos.length) return null;

  const areaDocumento = Number.isFinite(colores.area_documento) ? colores.area_documento : null;

  // 1) Fuera los colores de la marca del widget flotante. Se pasa al siguiente
  // candidato por área y se deja constancia de lo descartado para que el
  // informe pueda auditarlo.
  // Lo que el medidor ya dejó fuera por ser un widget flotante también consta
  // aquí: si no, el informe diría que el kit nunca vio el verde del botón.
  const descartados = (colores.widgets_excluidos || []).map((w) => ({
    color: hex(w.color),
    motivo: esColorDeWhatsapp(rgbDe(w.color)) ? 'whatsapp' : 'widget-flotante-en-esquina',
    area: null,
    elementos: w.elementos ?? null,
  }));
  // El medidor ya apartó el widget de la paleta: si su color era el vivo de la
  // página, cuenta como candidato descartado para el acento.
  const descartadosRgb = (colores.widgets_excluidos || [])
    .filter((w) => esColorDeWhatsapp(rgbDe(w.color)))
    .map((w) => rgbDe(w.color));
  const fondos = [];
  for (const fondo of ordenarPorArea(fondosBrutos)) {
    if (esFondoLegitimo(fondo, { areaDocumento })) {
      fondos.push(fondo);
    } else {
      descartados.push({
        color: hex(fondo.color),
        motivo: 'whatsapp',
        area: areaDelFondo(fondo),
      });
      descartadosRgb.push(rgbDe(fondo.color));
    }
  }
  // Sin candidato honesto no hay identidad que copiar: mejor la paleta propia de
  // la estructura que una inventada con el verde de un widget.
  if (!fondos.length) return null;

  // El color de texto tampoco puede ser el de la marca del widget: un kit con
  // `texto: #25d366` pinta todo el cuerpo de verde.
  const textos = textosBrutos.filter((t) => !esColorDeWhatsapp(rgbDe(t.color)));
  for (const t of textosBrutos) {
    if (esColorDeWhatsapp(rgbDe(t.color))) {
      descartados.push({ color: hex(t.color), motivo: 'whatsapp', area: null });
    }
  }
  if (!textos.length) return null;

  // Fondo dominante: el de mayor área pintada. Secundario: el siguiente que se
  // distinga del dominante. Acento: el fondo restante más saturado.
  const dominante = rgbDe(fondos[0].color);
  const candSecundario = fondos
    .slice(1)
    .find((f) => ratioContraste(rgbDe(f.color), dominante) > 1.4);
  const secundario = candSecundario ? rgbDe(candSecundario.color) : null;

  // Acento: el color restante más saturado, sin contar el fondo dominante ni el
  // secundario. El verde del widget ya no está en la lista.
  const usados = new Set([fondos[0].color, candSecundario?.color].filter(Boolean));
  const candAcento = fondos
    .filter((f) => !usados.has(f.color))
    .map((f) => ({ rgb: rgbDe(f.color), sat: saturacion(rgbDe(f.color)), usos: f.usos, area: f.area }))
    .sort((a, b) => b.sat - a.sat || b.usos - a.usos)[0];
  const acento = candAcento && candAcento.sat > 0.15 ? candAcento.rgb : null;
  const detectado = acento ? hex(acento.join(',')) : null;

  // De dónde salió el acento. Si no quedó ninguno honesto pero el candidato que
  // se apartó era un color vivo del widget, la página toma el secundario (o un
  // tono derivado del descartado, más oscuro) y se declara de dónde viene.
  let acentoOrigen = !acento ? 'ninguno' : esVerdeWhatsapp(acento) ? 'whatsapp' : 'marca';
  let acentoPagina = acentoOrigen === 'marca' ? detectado : null;
  if (!acento) {
    const vivoDescartado = descartadosRgb.find(
      (rgb) => esVerdeWhatsapp(rgb) && saturacion(rgb) > 0.15
    );
    if (vivoDescartado) {
      acentoOrigen = 'whatsapp';
      const secundarioUtil = secundario && !esVerdeWhatsapp(secundario);
      acentoPagina = secundarioUtil
        ? hex(candSecundario.color)
        : hex(oscurecerHasta(vivoDescartado, 0.18).join(','));
    }
  }

  const texto = rgbDe(textos[0].color);

  const kit = {
    colores: {
      fondo: hex(fondos[0].color),
      fondo_area_px: areaDelFondo(fondos[0]),
      area_documento: areaDocumento,
      fondo_secundario: secundario ? hex(candSecundario.color) : null,
      acento: acentoPagina,
      acento_detectado: detectado,
      acento_origen: acentoOrigen,
      texto: hex(textos[0].color),
    },
    descartados,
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

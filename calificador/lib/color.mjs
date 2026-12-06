// Color y contraste WCAG 2.1.
// Funciones puras (sin DOM) para que las use tanto el navegador como los tests.
// Cada función es una declaración `export function` porque el medidor las
// serializa con Function.prototype.toString() y las inyecta en la página.

export function parsearColor(valor) {
  if (valor === null || valor === undefined) return null;
  const v = String(valor).trim().toLowerCase();
  if (!v || v === 'transparent' || v === 'none') return { r: 0, g: 0, b: 0, a: 0 };

  // rgb(1, 2, 3) / rgba(1, 2, 3, 0.5) / rgb(1 2 3 / 50%)
  const rgb = v.match(
    /^rgba?\(\s*(-?[\d.]+)(?:deg)?[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)(?:[\s,/]+(-?[\d.]+%?))?\s*\)$/
  );
  if (rgb) {
    const alfa = rgb[4] === undefined
      ? 1
      : rgb[4].endsWith('%')
        ? parseFloat(rgb[4]) / 100
        : parseFloat(rgb[4]);
    return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: Number.isFinite(alfa) ? alfa : 1 };
  }

  // color(srgb 0.1 0.2 0.3 / 0.5): Chromium lo emite para colores de gama amplia.
  const srgb = v.match(/^color\(srgb\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/);
  if (srgb) {
    const alfa = srgb[4] === undefined ? 1 : parseFloat(srgb[4]);
    return { r: +srgb[1] * 255, g: +srgb[2] * 255, b: +srgb[3] * 255, a: alfa };
  }

  const hex = v.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    const h = hex[1];
    const exp = (i, ancho) => parseInt(h.slice(i, i + ancho).padEnd(ancho, h[i] || '0'), 16);
    if (h.length === 3 || h.length === 4) {
      return {
        r: exp(0, 1) * 17,
        g: exp(1, 1) * 17,
        b: exp(2, 1) * 17,
        a: h.length === 4 ? exp(3, 1) * 17 / 255 : 1,
      };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: exp(0, 2),
        g: exp(2, 2),
        b: exp(4, 2),
        a: h.length === 8 ? exp(6, 2) / 255 : 1,
      };
    }
  }
  return null;
}

// Composición alfa: pinta `encima` sobre `fondo` (ambos {r,g,b,a}).
export function mezclarSobre(encima, fondo) {
  const aEncima = encima.a === undefined ? 1 : encima.a;
  const aFondo = fondo.a === undefined ? 1 : fondo.a;
  if (aEncima >= 0.999) return { r: encima.r, g: encima.g, b: encima.b, a: 1 };
  const aSalida = aEncima + aFondo * (1 - aEncima);
  if (aSalida === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const canal = (arriba, abajo) => (arriba * aEncima + abajo * aFondo * (1 - aEncima)) / aSalida;
  return {
    r: canal(encima.r, fondo.r),
    g: canal(encima.g, fondo.g),
    b: canal(encima.b, fondo.b),
    a: aSalida,
  };
}

// Luminancia relativa según WCAG 2.1 (capítulo "relative luminance").
export function luminancia(color) {
  const lineal = (v) => {
    const s = Math.min(255, Math.max(0, v)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lineal(color.r) + 0.7152 * lineal(color.g) + 0.0722 * lineal(color.b);
}

// Ratio de contraste WCAG 2.1: (L1 + 0.05) / (L2 + 0.05), L1 = más claro.
export function ratioContraste(a, b) {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Nivel con los umbrales de la especificación: AAA ≥ 7, AA ≥ 4.5, falla < 4.5.
export function nivelWCAG(ratio) {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  return 'falla';
}

export function redondear(n, decimales = 2) {
  const f = Math.pow(10, decimales);
  return Math.round((n + Number.EPSILON) * f) / f;
}

export function formatoRgb(color) {
  const v = (n) => Math.round(Math.min(255, Math.max(0, n)));
  const alfa = color.a === undefined ? 1 : color.a;
  return alfa >= 0.999
    ? `rgb(${v(color.r)}, ${v(color.g)}, ${v(color.b)})`
    : `rgba(${v(color.r)}, ${v(color.g)}, ${v(color.b)}, ${redondear(alfa, 3)})`;
}

import { readFileSync } from "node:fs";

// Los presets y los tonos REALES del catálogo, leídos de las migraciones.
//
// POR QUÉ SE LEEN DE AHÍ Y NO SE ESCRIBEN A MANO: una prueba con tres colores
// inventados mide tres colores inventados. Lo que hay que defender es que los
// tokens que la plataforma promete —los ocho presets de `design_styles` y los
// cuatro tonos de `design_template_tones`— cumplan la regla.

const MIGRACIONES = new URL("../../../packages/db/migrations/", import.meta.url);

/** Los ocho presets de 0009 (mismo lector que las pruebas del catálogo). */
export function presets() {
  const sql = readFileSync(new URL("0009_design_catalog.sql", MIGRACIONES), "utf8");
  const out = new Map();
  const re = /\('([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\w+)'/g;
  for (const m of sql.matchAll(re)) {
    const c = JSON.parse(m[2]);
    out.set(m[1], {
      colors: { ground: c.ground, ink: c.ink, accent: c.accent },
      typography: JSON.parse(m[3]),
      spacing: JSON.parse(m[4]),
      radius: m[5],
    });
  }
  return out;
}

/** Los cuatro tonos de 0028, con la misma forma de tema. */
export function tonos() {
  const sql = readFileSync(new URL("0028_design_templates.sql", MIGRACIONES), "utf8");
  const bloque = sql.slice(sql.indexOf("INSERT INTO design_template_tones"), sql.indexOf("ON CONFLICT (id) DO NOTHING", sql.indexOf("INSERT INTO design_template_tones")));
  const out = new Map();
  const re = /\('([a-z]+)',\s*'[^']*',\s*'[^']*',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\{[^']+\})',\s*'(\w+)'/g;
  for (const m of bloque.matchAll(re)) {
    const c = JSON.parse(m[2]);
    out.set(m[1], {
      colors: { ground: c.ground, ink: c.ink, accent: c.accent },
      typography: JSON.parse(m[3]),
      spacing: JSON.parse(m[4]),
      radius: m[5],
    });
  }
  return out;
}

/** Todos los temas que la plataforma puede pintar: 8 presets + 4 tonos. */
export function temas() {
  return new Map([...presets(), ...tonos()]);
}

/** Los tres canales de un `#rgb` o `#rrggbb`. */
function canales(hex) {
  let h = String(hex).trim().replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Luminancia relativa WCAG 2.1. */
export function aSl(hex) {
  const canal = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = canales(hex);
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}

export function ratio(a, b) {
  const [x, y] = [aSl(a), aSl(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Un color a sus tres canales 0-255. */
export function rgb(hex) {
  return canales(hex);
}

export function hexDe(canales) {
  return `#${canales.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

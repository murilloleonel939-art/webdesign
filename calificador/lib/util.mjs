// Utilidades sin dependencias.

export function slugDeUrl(url) {
  let base;
  try {
    const u = new URL(url);
    base = `${u.hostname}${u.pathname}`;
  } catch {
    base = String(url);
  }
  const limpio = base
    .replace(/^www\./i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (limpio || 'sitio').slice(0, 60);
}

export function normalizarUrl(entrada) {
  const crudo = String(entrada).trim();
  if (!crudo) throw new Error('URL vacía');
  if (/^[a-z][a-z0-9+.-]*:/i.test(crudo)) return crudo;
  return `https://${crudo}`;
}

export function esUrlSoportada(url) {
  return /^(https?|file):/i.test(url);
}

export function marcaDeTiempo(fecha = new Date()) {
  return fecha.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function formatearNota(nota) {
  return Number.isFinite(nota) ? nota.toFixed(1) : '—';
}

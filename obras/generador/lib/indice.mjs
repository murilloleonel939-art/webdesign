// Índice de comparación para --todas.
//
// No forma parte de la entrega al cliente: es la mesa de trabajo donde se ven las
// tres estructuras del mismo brief, una debajo de otra, con lo que las diferencia
// escrito al lado. Enlaces relativos: se abre con doble clic.

import { esc } from './html.mjs';

export function htmlIndice({ brief, resultados }) {
  const filas = resultados
    .map(
      (r) => `<li class="estructura">
      <div class="estructura__nombre">
        <a href="./${esc(r.nombre)}/index.html">${esc(r.nombre)}</a>
        <span class="estructura__meta">${r.secciones} secciones · ${(r.archivos || []).length} fotos</span>
      </div>
      <p class="estructura__desc">${esc(r.meta.descripcion)}</p>
      <dl class="estructura__datos">
        <dt>Rejilla</dt><dd>${esc(r.meta.rejilla || '—')}</dd>
        <dt>Orden</dt><dd>${esc((r.orden || r.meta.orden || []).join(' → '))}</dd>
        <dt>Display</dt><dd>${esc(r.meta.tipografia.display.tratamiento)}</dd>
        <dt>Foto</dt><dd>${esc(r.meta.foto.detalle)}</dd>
      </dl>
    </li>`
    )
    .join('\n    ');

  return `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tres estructuras del mismo brief · ${esc(brief.negocio.nombre)}</title>
<style>
  :root { --tinta: #16130f; --papel: #f7f3ec; --filete: rgba(22, 19, 15, 0.18); --acento: #9e2b12; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 56px 32px 96px;
    background: var(--papel); color: var(--tinta);
    font: 17px/1.6 "Helvetica Neue", Helvetica, Arial, sans-serif;
  }
  .hoja { max-width: 900px; margin: 0 auto; }
  h1 { margin: 0 0 8px; font-size: 34px; line-height: 1.15; letter-spacing: -0.02em; }
  .entradilla { margin: 0 0 40px; color: #4a453f; max-width: 60ch; }
  .lista { list-style: none; margin: 0; padding: 0; }
  .estructura { padding: 26px 0; border-top: 1px solid var(--filete); }
  .estructura__nombre { display: flex; align-items: baseline; gap: 14px; }
  .estructura__nombre a { font-size: 22px; font-weight: 600; color: var(--acento); }
  .estructura__meta { font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: #6b645c; }
  .estructura__desc { margin: 8px 0 14px; max-width: 62ch; }
  .estructura__datos { display: grid; grid-template-columns: 90px 1fr; gap: 4px 16px; margin: 0; font-size: 14.5px; }
  .estructura__datos dt { color: #6b645c; }
  .estructura__datos dd { margin: 0; }
</style>
</head>
<body>
  <div class="hoja">
    <h1>Tres estructuras del mismo brief</h1>
    <p class="entradilla">${esc(brief.negocio.nombre)} — ${esc(
    [brief.negocio.tipo, brief.negocio.ciudad].filter(Boolean).join(', ')
  )}. Mismo contenido, distinta arquitectura. Cada página se abre sola: sin servidor y sin build.</p>
    <ul class="lista">
    ${filas}
    </ul>
  </div>
</body>
</html>
`;
}

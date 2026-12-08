/**
 * Las tres piezas de HTML que comparten el renderizador y las formas del cuerpo:
 * el escapado, la marca de contenido inventado y el campo editable.
 */

export const DEMO = ' data-demo="true"';

export const esc = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function campo(
  nombre: string,
  texto: string,
  opts: { tipo?: string; max?: number; requerido?: string } = {},
): string {
  const tipo = opts.tipo ?? 'text';
  const max = opts.max ? ` data-field-max="${opts.max}"` : '';
  const req = opts.requerido ? ` data-required="${opts.requerido}"` : '';
  return ` data-field="${nombre}" data-field-type="${tipo}"${max}${req}${DEMO}`;
}

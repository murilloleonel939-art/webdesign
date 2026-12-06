// Tabla comparativa en Markdown a partir de los informes de la corrida.

import path from 'node:path';
import { formatearNota } from './util.mjs';

const celda = (valor) => (valor === null || valor === undefined || valor === '' ? '—' : String(valor));

function valor(medidas, ruta) {
  return ruta.split('.').reduce((nodo, clave) => (nodo == null ? undefined : nodo[clave]), medidas);
}

// Cabeceras cortas para que la tabla de 10 dimensiones se lea en el terminal y en Markdown.
const COLUMNAS = [
  ['claridad', 'Clar.'],
  ['jerarquia', 'Jer.'],
  ['estetica', 'Est.'],
  ['consistencia', 'Cons.'],
  ['legibilidad', 'Leg.'],
  ['navegacion', 'Nav.'],
  ['semantica', 'Sem.'],
  ['adaptabilidad', 'Adap.'],
  ['confianza', 'Conf.'],
  ['cta', 'CTA'],
];

// La ruta del informe se arma con la ruta real del directorio del sitio dentro de
// informes/calificador. Si no viene, se cae al slug; nunca a `undefined`.
function enlaceInforme(informe) {
  const relativa =
    informe.directorio_relativo ||
    (informe.capturas && informe.capturas.escritorio
      ? path.dirname(informe.capturas.escritorio.archivo).replace(/^informes\/calificador\//, '')
      : '') ||
    informe.slug;
  if (!relativa || relativa.includes('undefined')) return '—';
  return `[medidas.json](${relativa.split(path.sep).join('/')}/medidas.json)`;
}

export function tablaComparativa(informes, { generadoEn, viewport, rubrica = null }) {
  const filas = informes
    .filter((i) => i.ok)
    .map((i) => {
      const m = i.medidas;
      const p = i.puntuacion;
      return {
        sitio: i.url,
        nota: (id) => formatearNota(p.dimensiones[id] ? p.dimensiones[id].nota : null),
        final: formatearNota(p.nota_final),
        informe: enlaceInforme(i),
        h1: celdaH1(m),
        palabras: celda(m.palabras_primer_viewport),
        contraste: contrasteCelda(m.contraste_wcag && m.contraste_wcag.parrafo),
        caracteres: celda(valor(m, 'legibilidad.caracteres_por_linea.caracteres')),
        telefono: m.telefono_visible && m.telefono_visible.encontrado ? 'sí' : 'no',
        email: m.email_visible && m.email_visible.encontrado ? 'sí' : 'no',
        direccion: m.direccion_visible && m.direccion_visible.encontrado ? 'sí' : 'no',
        ctas: celda(m.ctas_primer_viewport),
        formularios: celda(valor(m, 'formularios.cantidad')),
        schema: celda((m.schema_org && m.schema_org.relevantes && m.schema_org.relevantes[0]) || levantarTipos(m)),
        consentimiento: celdaConsentimiento(m),
        contaminada: Boolean(m.medicion_contaminada || (m.consentimiento && m.consentimiento.medicion_contaminada)),
      };
    });

  const fallidos = informes.filter((i) => !i.ok);

  const pesos = rubrica
    ? rubrica.dimensiones.map((d) => `${d.nombre.split(' (')[0]} ${d.peso}%`).join(' · ')
    : COLUMNAS.map(([id]) => `${id} 10%`).join(' · ');

  const lineas = [];
  lineas.push('# Calificación de sitios web');
  lineas.push('');
  lineas.push(`Generado: ${generadoEn}`);
  lineas.push(`Viewport de escritorio: ${viewport.ancho}x${viewport.alto} · captura fullPage`);
  lineas.push('');
  lineas.push(`Pesos de la rúbrica: ${pesos}`);
  lineas.push('');
  lineas.push(
    'Nota final = media ponderada de las 10 dimensiones (1–10, un decimal). Cada nota sale de reglas explícitas con `id`, `criterio`, `valor`, `umbral` y `puntos`, auditables en el `medidas.json` de cada sitio.'
  );
  lineas.push('');
  lineas.push(`| Sitio | ${COLUMNAS.map(([, corta]) => corta).join(' | ')} | Nota final | Informe |`);
  lineas.push(`|---|${COLUMNAS.map(() => '---').join('|')}|---|---|`);
  for (const fila of filas) {
    lineas.push(
      `| ${fila.sitio} | ${COLUMNAS.map(([id]) => fila.nota(id)).join(' | ')} | **${fila.final}** | ${fila.informe} |`
    );
  }
  lineas.push('');

  lineas.push('## Medidas clave');
  lineas.push('');
  lineas.push('| Sitio | H1 | Palabras 1er viewport | Contraste | Car./línea | Tel. | Email | Dirección | CTAs 1er viewport | Formularios | Schema | Banner |');
  lineas.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const fila of filas) {
    lineas.push(
      `| ${fila.sitio} | ${fila.h1} | ${fila.palabras} | ${fila.contraste} | ${fila.caracteres} | ${fila.telefono} | ${fila.email} | ${fila.direccion} | ${fila.ctas} | ${fila.formularios} | ${fila.schema} | ${fila.consentimiento} |`
    );
  }
  lineas.push('');

  const contaminadas = filas.filter((f) => f.contaminada);
  if (contaminadas.length) {
    lineas.push('## Advertencias');
    lineas.push('');
    lineas.push(
      '`medicion_contaminada: true` — el banner de cookies no se cerró con un clic real. Las medidas y la captura incluyen el overlay.'
    );
    lineas.push('');
    for (const fila of contaminadas) {
      lineas.push(`- ${fila.sitio} — banner: ${fila.consentimiento}`);
    }
    lineas.push('');
  }

  if (fallidos.length) {
    lineas.push('## Sitios que no se pudieron medir');
    lineas.push('');
    for (const fallo of fallidos) {
      lineas.push(`- ${fallo.url} — ${fallo.error}`);
    }
    lineas.push('');
  }

  return lineas.join('\n');
}

// Un contraste indeterminado (texto sobre foto) no es un ratio: se dice tal cual.
function contrasteCelda(bloque) {
  if (!bloque) return '—';
  if (bloque.indeterminado) return 'indet.';
  return celda(bloque.ratio);
}

// H1: se muestra el total con los ocultos entre paréntesis. Un "0" a secas
// ocultaba el caso de un <h1 style="display:none"> de relleno.
function celdaH1(medidas) {
  const visibles = Number.isFinite(medidas.h1_visibles) ? medidas.h1_visibles : medidas.h1_count;
  const total = medidas.h1_total;
  const ocultos = medidas.h1_ocultos;
  if (!Number.isFinite(total) || !Number.isFinite(ocultos) || ocultos === 0) return celda(visibles);
  return `${celda(visibles)} (${ocultos} oculto${ocultos === 1 ? '' : 's'})`;
}

function celdaConsentimiento(medidas) {
  const c = medidas.consentimiento;
  if (!c) return '—';
  if (!c.detectado) return 'no había';
  const completo = c.selector_usado ? String(c.selector_usado) : '';
  const selector = completo ? ` ${completo.length > 30 ? `${completo.slice(0, 30)}…` : completo}` : '';
  const marca = c.medicion_contaminada ? '⚠ ' : '';
  return `${marca}${c.metodo}${selector}`;
}

function levantarTipos(medidas) {
  const tipos = (medidas.schema_org && medidas.schema_org.tipos) || [];
  return tipos.length ? tipos.slice(0, 2).join(', ') : 'no';
}

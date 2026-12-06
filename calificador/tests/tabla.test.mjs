import test from 'node:test';
import assert from 'node:assert/strict';
import { tablaComparativa } from '../lib/tabla.mjs';
import { puntuar } from '../lib/puntuar.mjs';

// Los enlaces de la tabla salen de la ruta real de cada sitio dentro de
// informes/calificador. Un `undefined` en el Markdown es un bug, no un detalle.

function informeFalso({ url = 'https://ejemplo.com', slug = 'ejemplo-com', directorio_relativo = 'ejemplo-com', ok = true } = {}) {
  return {
    url,
    slug,
    ok,
    error: ok ? null : 'timeout',
    directorio_relativo,
    capturas: ok
      ? { escritorio: { archivo: `informes/calificador/${directorio_relativo}/captura-escritorio.png` } }
      : {},
    medidas: ok
      ? { h1_count: 1, palabras_primer_viewport: 80, ctas_primer_viewport: 2, formularios: { cantidad: 1 }, schema_org: { relevantes: ['LegalService'], tipos: [] } }
      : null,
    puntuacion: ok ? puntuar({}) : null,
  };
}

test('el enlace del informe apunta a la ruta real del sitio y nunca a undefined', () => {
  const tabla = tablaComparativa([informeFalso(), informeFalso({ url: 'https://otro.es', slug: 'otro-es', directorio_relativo: 'otro-es' })], {
    generadoEn: '2026-01-01T00:00:00Z',
    viewport: { ancho: 1440, alto: 900 },
  });
  assert.doesNotMatch(tabla, /undefined/);
  assert.match(tabla, /\[medidas\.json\]\(ejemplo-com\/medidas\.json\)/);
  assert.match(tabla, /\[medidas\.json\]\(otro-es\/medidas\.json\)/);
});

test('si el informe no trae directorio relativo, el enlace cae en la ruta de la captura', () => {
  const informe = informeFalso({ directorio_relativo: undefined });
  delete informe.directorio_relativo;
  const tabla = tablaComparativa([informe], { generadoEn: '2026-01-01T00:00:00Z', viewport: { ancho: 1440, alto: 900 } });
  assert.doesNotMatch(tabla, /undefined/);
  assert.match(tabla, /\[medidas\.json\]\(ejemplo-com\/medidas\.json\)/);
});

test('la tabla muestra las 10 dimensiones y la nota final ponderada', () => {
  const tabla = tablaComparativa([informeFalso()], {
    generadoEn: '2026-01-01T00:00:00Z',
    viewport: { ancho: 1440, alto: 900 },
  });
  for (const corta of ['Clar.', 'Jer.', 'Est.', 'Cons.', 'Leg.', 'Nav.', 'Sem.', 'Adap.', 'Conf.', 'CTA']) {
    assert.ok(tabla.includes(corta), `falta la columna ${corta}`);
  }
  assert.match(tabla, /Nota final = media ponderada de las 10 dimensiones/);
});

test('un sitio que falla aparece como fallido, sin inventarle medidas', () => {
  const tabla = tablaComparativa([informeFalso(), informeFalso({ url: 'https://roto.es', slug: 'roto-es', ok: false })], {
    generadoEn: '2026-01-01T00:00:00Z',
    viewport: { ancho: 1440, alto: 900 },
  });
  assert.match(tabla, /## Sitios que no se pudieron medir/);
  assert.match(tabla, /https:\/\/roto\.es — timeout/);
  assert.equal(tabla.split('\n').filter((l) => l.startsWith('| https://roto.es')).length, 0);
});

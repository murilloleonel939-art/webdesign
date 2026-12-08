import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPOS,
  TONOS,
  ctaVerbo,
  generoDe,
  inferirArquetipo,
  slugify,
  temaAncla,
  validarBrief,
} from '../src/brief.ts';
import type { Brief } from '../src/brief.ts';

const BASICO: Brief = {
  negocio: 'Cárdenas & Piedrahíta',
  sector: 'despacho jurídico de familia',
  ciudad: 'Medellín',
  oferta: 'Divorcios, custodia y sucesiones',
  tono: 'austere',
  cta: 'Pedir cita',
  material: 'Nada todavía',
};

test('el brief tiene exactamente los 7 campos del lineamiento', () => {
  assert.deepEqual(
    CAMPOS.map((c) => c.campo),
    ['negocio', 'sector', 'ciudad', 'oferta', 'tono', 'cta', 'material'],
  );
});

test('un brief completo se acepta y devuelve arquetipo y tema ancla', () => {
  const res = validarBrief(BASICO);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.arquetipo, 'autoridad');
  assert.equal(res.tema_ancla, 'editorial');
  assert.equal(res.genero, 'editorial');
  assert.equal(res.cta_verbo, 'pedir cita');
  assert.match(res.para_quien, /confiar/);
});

test('falta cualquier campo y el brief se rechaza nombrando el campo', () => {
  for (const { campo } of CAMPOS) {
    const roto: Record<string, unknown> = { ...BASICO };
    delete roto[campo];
    const res = validarBrief(roto);
    assert.equal(res.ok, false, `sin ${campo} tenía que fallar`);
    if (res.ok) continue;
    assert.ok(res.errores.some((e) => e.campo === campo), `el error tiene que nombrar ${campo}`);
  }
});

test('un tono fuera de los ocho extremos se rechaza', () => {
  const res = validarBrief({ ...BASICO, tono: 'limpio y moderno' });
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.equal(res.errores[0]?.campo, 'tono');
  assert.match(res.errores[0]?.motivo ?? '', /editorial, brutalist/);
});

test('los ocho tonos extremos se aceptan', () => {
  for (const tono of TONOS) {
    const res = validarBrief({ ...BASICO, tono });
    assert.equal(res.ok, true, `el tono ${tono} tenía que pasar`);
  }
});

test('los espacios de más se normalizan y los campos se recortan', () => {
  const res = validarBrief({ ...BASICO, negocio: '  Cárdenas   &  Piedrahíta  ' });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.brief.negocio, 'Cárdenas & Piedrahíta');
});

test('un campo demasiado largo se rechaza', () => {
  const res = validarBrief({ ...BASICO, negocio: 'x'.repeat(61) });
  assert.equal(res.ok, false);
});

test('entradas que no son objeto se rechazan sin explotar', () => {
  for (const entrada of [null, undefined, 'texto', 42, []]) {
    const res = validarBrief(entrada);
    assert.equal(res.ok, false);
  }
});

test('el arquetipo se infiere del sector', () => {
  assert.equal(inferirArquetipo('despacho jurídico'), 'autoridad');
  assert.equal(inferirArquetipo('clínica odontológica'), 'autoridad');
  assert.equal(inferirArquetipo('estudio de arquitectura'), 'autoridad');
  assert.equal(inferirArquetipo('software de conciliación para finanzas'), 'producto');
  assert.equal(inferirArquetipo('SaaS de facturación'), 'producto');
  assert.equal(inferirArquetipo('restaurante de comida de mar'), 'local');
  assert.equal(inferirArquetipo('taller de calzado'), 'local');
  assert.equal(inferirArquetipo('gimnasio de barrio'), 'local');
  // sin coincidencia, editorial: es el género que aguanta más prompts (SKILL.md § 1)
  assert.equal(inferirArquetipo('algo raro que nadie entiende'), 'autoridad');
});

test('arquetipo, tema ancla y género van de la mano', () => {
  assert.equal(temaAncla('autoridad'), 'editorial');
  assert.equal(temaAncla('producto'), 'dusk');
  assert.equal(temaAncla('local'), 'pasteup');
  assert.equal(generoDe('autoridad'), 'editorial');
  assert.equal(generoDe('producto'), 'modern-minimal');
  assert.equal(generoDe('local'), 'playful');
});

test('el verbo de la acción se normaliza, y lo desconocido se respeta', () => {
  assert.equal(ctaVerbo('Reservar'), 'reservar');
  assert.equal(ctaVerbo('pedir presupuesto'), 'pedir presupuesto');
  assert.equal(ctaVerbo('Mandanos un correo'), 'mandanos un correo');
  assert.equal(ctaVerbo('Agendar'), 'agendar');
});

test('el slug sale del nombre del negocio y no arrastra acentos ni símbolos', () => {
  assert.equal(slugify('Cárdenas & Piedrahíta'), 'cardenas-piedrahita');
  assert.equal(slugify('  Ñandú   Café // Bar '), 'nandu-cafe-bar');
  assert.equal(slugify('!!!'), 'cliente');
});

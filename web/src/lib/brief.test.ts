import { describe, expect, it } from 'vitest';
import {
  BRIEF_VACIO,
  CAMPOS,
  EJEMPLOS,
  TONOS,
  aPayload,
  campoVacio,
  etiquetaArquetipo,
  faltantes,
  resumenDeBuild,
} from './brief.ts';
import type { Brief } from './brief.ts';

const COMPLETO: Brief = {
  negocio: 'Piedrahíta Abogados',
  sector: 'despacho jurídico',
  ciudad: 'Cali',
  oferta: 'Divorcios y custodia',
  tono: 'austere',
  cta: 'Pedir cita',
  material: 'Fotos del despacho',
};

describe('el formulario del brief', () => {
  it('pide los siete campos del lineamiento', () => {
    expect(CAMPOS.map((c) => c.campo)).toEqual([
      'negocio',
      'sector',
      'ciudad',
      'oferta',
      'tono',
      'cta',
      'material',
    ]);
  });

  it('arranca con seis campos vacíos y un tono extremo por defecto', () => {
    expect(faltantes(BRIEF_VACIO)).toHaveLength(6);
    expect(faltantes(BRIEF_VACIO).some((f) => f.campo === 'tono')).toBe(false);
    expect(TONOS).toContain(BRIEF_VACIO.tono);
  });

  it('todos los campos de texto arrancan vacíos; el tono trae un extremo', () => {
    for (const { campo } of CAMPOS) {
      expect(campoVacio(BRIEF_VACIO, campo)).toBe(campo !== 'tono');
    }
  });

  it('un brief completo no tiene faltantes', () => {
    expect(faltantes(COMPLETO)).toEqual([]);
  });

  it('un campo con solo espacios cuenta como vacío y se nombra en el aviso', () => {
    const casi = { ...COMPLETO, ciudad: '   ' };
    const faltan = faltantes(casi);
    expect(faltan).toEqual([{ campo: 'ciudad', label: 'Ciudad' }]);
  });

  it('el payload sale recortado y con los espacios internos normalizados', () => {
    const sucio = { ...COMPLETO, negocio: '  Piedrahíta    Abogados  ' };
    expect(aPayload(sucio).negocio).toBe('Piedrahíta Abogados');
    expect(aPayload(sucio).oferta).toBe(COMPLETO.oferta);
  });

  it('los tres ejemplos de la UI son briefs válidos', () => {
    expect(EJEMPLOS).toHaveLength(3);
    for (const ejemplo of EJEMPLOS) {
      expect(faltantes(ejemplo.brief)).toEqual([]);
      expect(TONOS).toContain(ejemplo.brief.tono);
    }
  });
});

describe('las etiquetas del arquetipo', () => {
  it('se leen en castellano', () => {
    expect(etiquetaArquetipo('autoridad')).toBe('Autoridad');
    expect(etiquetaArquetipo('producto')).toBe('Producto');
    expect(etiquetaArquetipo('local')).toBe('Negocio local');
  });

  it('lo desconocido se muestra tal cual, no se inventa', () => {
    expect(etiquetaArquetipo('otro')).toBe('otro');
  });
});

describe('el resumen del build', () => {
  it('cuenta FAIL, datos de ejemplo y datos por pedir', () => {
    expect(
      resumenDeBuild({ demo: [1, 2], faltantes: [1], lint: { fails: 0 } }),
    ).toBe('0 FAIL · 2 datos de ejemplo · 1 datos por pedir al cliente');
  });

  it('sin manifest no inventa un resumen', () => {
    expect(resumenDeBuild(null)).toBe('');
  });
});

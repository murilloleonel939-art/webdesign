import test from 'node:test';
import assert from 'node:assert/strict';
import { puntuarEstetica } from '../lib/puntuar.mjs';

// La estética no puede premiar lo plano. Una página sin paleta, sin acento, sin
// contraste y sin imagen tiene que sacar menos nota que una con paleta con
// intención, acento en la llamada a la acción e imagen a escala.

const buscarRegla = (resultado, id) => {
  const regla = resultado.reglas.find((r) => r.id === id);
  assert.ok(regla, `falta la regla ${id}`);
  return regla;
};

// Todo del mismo gris claro: un solo fondo, un solo color de texto, sin acento,
// sin imagen y con contraste de 1:1. Es el caso que el número premiaba.
function paginaPlana() {
  return {
    estetica: {
      colores: {
        fondos_distintos: 1,
        textos_distintos: 1,
        fondos: [{ color: '245,245,245', usos: 48 }],
        textos: [{ color: '245,245,245', usos: 48 }],
      },
      acento: { hay: false, color: null, usos: 0, en_cta: false },
      contraste: { ratio: 1, nivel: 'falla' },
      imagen_escala: { hay: false, ancho_px: 0, alto_px: 0, pct_ancho_viewport: 0 },
      familias_tipograficas: { cantidad: 1, valores: ['Arial, sans-serif'] },
      radios_y_sombras: { radios_distintos: 1, sombras_distintas: 0 },
      aire: { pct_aire: 60 },
      centrados: { pct: 20 },
    },
  };
}

// Papel claro, tinta oscura, un acento que sale en el botón y una foto a sangre.
function paginaConPaleta() {
  return {
    estetica: {
      colores: {
        fondos_distintos: 3,
        textos_distintos: 2,
        fondos: [
          { color: '250,247,240', usos: 40 },
          { color: '18,22,28', usos: 6 },
          { color: '232,224,210', usos: 2 },
        ],
        textos: [
          { color: '18,22,28', usos: 30 },
          { color: '250,247,240', usos: 4 },
        ],
      },
      acento: { hay: true, color: '200,86,40', usos: 5, en_cta: true },
      contraste: { ratio: 8.6, nivel: 'AAA' },
      imagen_escala: { hay: true, ancho_px: 1440, alto_px: 720, pct_ancho_viewport: 100 },
      familias_tipograficas: { cantidad: 2, valores: ['Fraunces, serif', 'Inter, sans-serif'] },
      radios_y_sombras: { radios_distintos: 2, sombras_distintas: 1 },
      aire: { pct_aire: 58 },
      centrados: { pct: 10 },
    },
  };
}

test('estética: una página plana saca menos nota que una con paleta, acento e imagen', () => {
  const plana = puntuarEstetica(paginaPlana());
  const conPaleta = puntuarEstetica(paginaConPaleta());
  assert.ok(
    conPaleta.nota > plana.nota,
    `la paleta (${conPaleta.nota}) debería superar a lo plano (${plana.nota})`
  );
  assert.ok(
    conPaleta.nota - plana.nota >= 2,
    `la diferencia debería notarse (${conPaleta.nota} vs ${plana.nota})`
  );
});

test('estética: un solo fondo y un solo color de todo no es 10', () => {
  const plana = puntuarEstetica(paginaPlana());
  assert.ok(buscarRegla(plana, 'EST.colores_fondo').puntos < 10);
  assert.ok(buscarRegla(plana, 'EST.paleta').puntos < 10);

  const conPaleta = puntuarEstetica(paginaConPaleta());
  assert.equal(buscarRegla(conPaleta, 'EST.colores_fondo').puntos, 10);
  assert.equal(buscarRegla(conPaleta, 'EST.paleta').puntos, 10);
});

test('estética: el acento tiene que existir y usarse en la llamada a la acción', () => {
  const conPaleta = puntuarEstetica(paginaConPaleta());
  assert.equal(buscarRegla(conPaleta, 'EST.acento').puntos, 10);

  const sinCta = paginaConPaleta();
  sinCta.estetica.acento = { hay: true, color: '200,86,40', usos: 5, en_cta: false };
  assert.equal(buscarRegla(puntuarEstetica(sinCta), 'EST.acento').puntos, 6);

  const sinAcento = puntuarEstetica(paginaPlana());
  assert.equal(buscarRegla(sinAcento, 'EST.acento').puntos, 3);
});

test('estética: el contraste texto/fondo por debajo de AA resta', () => {
  const conPaleta = puntuarEstetica(paginaConPaleta());
  assert.equal(buscarRegla(conPaleta, 'EST.contraste').puntos, 10);

  const flojo = paginaConPaleta();
  flojo.estetica.contraste = { ratio: 3.1, nivel: 'AA grande' };
  assert.ok(buscarRegla(puntuarEstetica(flojo), 'EST.contraste').puntos < 6);

  const sinMedir = paginaConPaleta();
  delete sinMedir.estetica.contraste;
  assert.equal(buscarRegla(puntuarEstetica(sinMedir), 'EST.contraste').puntos, 6);

  // Texto encima de una foto o degradado: no se puede determinar, no se castiga.
  const indeterminado = paginaConPaleta();
  indeterminado.estetica.contraste = { ratio: 1.04, nivel: 'falla', indeterminado: true };
  assert.equal(buscarRegla(puntuarEstetica(indeterminado), 'EST.contraste').puntos, 6);
});

test('estética: la imagen a escala cuenta, los iconos no', () => {
  const conPaleta = puntuarEstetica(paginaConPaleta());
  assert.equal(buscarRegla(conPaleta, 'EST.imagen').puntos, 10);

  const soloIconos = paginaConPaleta();
  soloIconos.estetica.imagen_escala = { hay: true, ancho_px: 48, alto_px: 48, pct_ancho_viewport: 3 };
  assert.equal(buscarRegla(puntuarEstetica(soloIconos), 'EST.imagen').puntos, 3);

  const aMediaAnchura = paginaConPaleta();
  aMediaAnchura.estetica.imagen_escala = { hay: true, ancho_px: 720, alto_px: 480, pct_ancho_viewport: 50 };
  assert.equal(buscarRegla(puntuarEstetica(aMediaAnchura), 'EST.imagen').puntos, 10);

  const justoPorDebajo = paginaConPaleta();
  justoPorDebajo.estetica.imagen_escala = { hay: true, ancho_px: 600, alto_px: 400, pct_ancho_viewport: 42 };
  assert.equal(buscarRegla(puntuarEstetica(justoPorDebajo), 'EST.imagen').puntos, 6);
});

test('estética: una sola familia tipográfica no es jerarquía perfecta', () => {
  const plana = puntuarEstetica(paginaPlana());
  assert.ok(buscarRegla(plana, 'EST.familias').puntos < 10);
});

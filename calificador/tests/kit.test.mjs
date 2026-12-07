// Test unitario para lib/kit.mjs: kit de diseño desde medidas de estética.

import test from 'node:test';
import assert from 'node:assert/strict';

import { kitDeMedidas, corregirContraste, ratioContraste } from '../lib/kit.mjs';

// Medidas de estética mínimas: una paleta con colores inventados, dos familias.
const esteticaEjemplo = {
  colores: {
    fondos_distintos: 3,
    textos_distintos: 2,
    fondos: [
      { color: '245,245,245', usos: 80 },  // fondo dominante: casi blanco
      { color: '30,30,30', usos: 15 },     // secundario: casi negro
      { color: '220,80,30', usos: 5 },     // acento: naranja vivo
    ],
    textos: [
      { color: '20,20,20', usos: 60 },     // texto dominante: casi negro
      { color: '100,100,100', usos: 20 },  // texto secundario
    ],
  },
  familias_tipograficas: {
    cantidad: 2,
    valores: ['"Raleway", sans-serif', '"Open Sans", sans-serif'],
  },
  radios_y_sombras: {
    radios_distintos: 2,
    sombras_distintas: 1,
    valores_radios: ['4px', '8px'],
    valores_sombras: ['0 2px 8px rgba(0,0,0,0.12)'],
  },
};

test('kitDeMedidas extrae colores y tipografía de las medidas', () => {
  const kit = kitDeMedidas({ estetica: esteticaEjemplo });
  assert.ok(kit, 'debe devolver un kit');
  assert.ok(kit.colores.fondo, 'tiene fondo dominante');
  assert.ok(kit.colores.texto, 'tiene color de texto');
  assert.ok(kit.tipografia.titular, 'tiene familia titular');
  assert.ok(kit.tipografia.texto, 'tiene familia de texto');
  assert.equal(kit.tipografia.titular, '"Raleway", sans-serif');
  assert.equal(kit.forma.radio_mas_usado, '4px');
  assert.equal(kit.forma.tiene_sombras, true);
});

test('kitDeMedidas identifica el acento más saturado', () => {
  const kit = kitDeMedidas({ estetica: esteticaEjemplo });
  // El naranja (220,80,30) tiene alta saturación → es el acento
  assert.ok(kit.colores.acento, 'debe haber acento');
  // El hex del acento debe corresponder a algo rojizo/naranja
  assert.ok(kit.colores.acento.startsWith('#'), 'el acento es hex');
});

test('kitDeMedidas devuelve null sin medidas de estética', () => {
  assert.equal(kitDeMedidas(null), null);
  assert.equal(kitDeMedidas({}), null);
  assert.equal(kitDeMedidas({ estetica: { colores: { fondos: [], textos: [] } } }), null);
});

test('corregirContraste mueve el texto hasta alcanzar AA (4.5:1)', () => {
  // Texto gris claro sobre blanco: contraste insuficiente
  const textoGris = [180, 180, 180];
  const fondoBlanco = [255, 255, 255];
  const ratioInicial = ratioContraste(textoGris, fondoBlanco);
  assert.ok(ratioInicial < 4.5, `contraste inicial insuficiente: ${ratioInicial}`);

  const corregido = corregirContraste(textoGris, fondoBlanco);
  const ratioFinal = ratioContraste(corregido, fondoBlanco);
  assert.ok(ratioFinal >= 4.5, `contraste corregido debe alcanzar AA: ${ratioFinal}`);
});

test('corregirContraste no mueve un texto que ya tiene contraste suficiente', () => {
  const textoNegro = [15, 15, 15];
  const fondoBlanco = [255, 255, 255];
  const corregido = corregirContraste(textoNegro, fondoBlanco);
  // No debe alejarse demasiado del original si ya cumple
  const ratioFinal = ratioContraste(corregido, fondoBlanco);
  assert.ok(ratioFinal >= 4.5, `debe seguir siendo AA: ${ratioFinal}`);
});

test('kitDeMedidas anota la corrección de contraste cuando es necesaria', () => {
  // Paleta con texto gris claro sobre fondo blanco: contraste bajo
  const esteticaContrasteInsuficiente = {
    colores: {
      fondos_distintos: 1,
      textos_distintos: 1,
      fondos: [{ color: '255,255,255', usos: 100 }],
      textos: [{ color: '170,170,170', usos: 100 }],
    },
    familias_tipograficas: { cantidad: 1, valores: ['Georgia, serif'] },
    radios_y_sombras: { radios_distintos: 0, sombras_distintas: 0, valores_radios: [], valores_sombras: [] },
  };
  const kit = kitDeMedidas({ estetica: esteticaContrasteInsuficiente });
  assert.ok(kit, 'debe devolver un kit');
  assert.equal(kit.contraste.corregido, true, 'debe anotar que corrigió el contraste');
  assert.ok(kit.contraste.ratio_original < 4.5, 'ratio original era bajo');
  assert.ok(kit.contraste.ratio_final >= 4.5, 'ratio final alcanza AA');
});

test('kitDeMedidas anota que no hubo corrección cuando el contraste es bueno', () => {
  const esteticaContrasteOk = {
    colores: {
      fondos_distintos: 1,
      textos_distintos: 1,
      fondos: [{ color: '255,255,255', usos: 100 }],
      textos: [{ color: '20,20,20', usos: 100 }],
    },
    familias_tipograficas: { cantidad: 1, valores: ['Arial, sans-serif'] },
    radios_y_sombras: { radios_distintos: 0, sombras_distintas: 0, valores_radios: [], valores_sombras: [] },
  };
  const kit = kitDeMedidas({ estetica: esteticaContrasteOk });
  assert.ok(kit, 'debe devolver un kit');
  assert.equal(kit.contraste.corregido, false, 'no debe corregir un contraste suficiente');
  assert.ok(kit.contraste.ratio >= 4.5, 'ratio es bueno');
});

// --- B: acento honesto ----------------------------------------------------
//
// El calificador mide un botón flotante de WhatsApp como si fuera el color de
// marca del negocio, porque su fondo entra en la paleta como cualquier otro. El
// kit tiene que declarar de dónde salió el acento y no dejar que ese verde
// pinte la página.

const esteticaConAcento = (acentoRgb) => ({
  colores: {
    fondos:
      acentoRgb === null
        ? [
            { color: '248,250,252', usos: 80 },
            { color: '29,78,216', usos: 10 },
            { color: '226,232,240', usos: 4 },
          ]
        : [
            { color: '248,250,252', usos: 80 },
            { color: '29,78,216', usos: 10 },
            { color: acentoRgb, usos: 2 },
          ],
    textos: [{ color: '115,115,115', usos: 50 }],
  },
  familias_tipograficas: { valores: ['"Bricolage Grotesque", sans-serif', '"Instrument Sans", sans-serif'] },
  radios_y_sombras: { valores_radios: ['0px'], radios_distintos: 0, sombras_distintas: 0 },
});

test('B: el verde de marca de WhatsApp se descarta y queda anotado en el kit', () => {
  const kit = kitDeMedidas({ estetica: esteticaConAcento('37,211,102') });
  // Ya no se corona como acento ni como nada: se aparta y se deja constancia.
  assert.ok(
    kit.descartados.some((d) => d.color === '#25d366' && d.motivo === 'whatsapp'),
    `el verde no quedó en descartados: ${JSON.stringify(kit.descartados)}`
  );
  assert.notEqual(kit.colores.acento, '#25d366');
  assert.ok(kit.colores.acento, 'la página necesita un acento propio');
});

test('B: el otro verde de botón de WhatsApp (#08b91e) también se descarta', () => {
  const kit = kitDeMedidas({ estetica: esteticaConAcento('8,185,30') });
  assert.ok(kit.descartados.some((d) => d.color === '#08b91e' && d.motivo === 'whatsapp'));
  assert.notEqual((kit.colores.acento || '').toLowerCase(), '#08b91e');
});

test('B: un acento de marca real se usa y se declara "marca"', () => {
  const kit = kitDeMedidas({ estetica: esteticaConAcento('196,71,31') });
  assert.equal(kit.colores.acento_origen, 'marca');
  assert.equal(kit.colores.acento, '#c4471f');
});

test('B: sin acento el origen es "ninguno"', () => {
  const kit = kitDeMedidas({ estetica: esteticaConAcento(null) });
  assert.equal(kit.colores.acento, null);
  assert.equal(kit.colores.acento_origen, 'ninguno');
});

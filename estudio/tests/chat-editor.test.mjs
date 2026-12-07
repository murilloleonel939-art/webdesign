// El chat que edita el contenido de la página.
//
// El cliente escribe («cambia el titular a X», «pon otra foto en la portada»,
// «quita el segundo testimonio») y el estudio lo aplica. El modelo no escribe la
// página: devuelve una operación de una lista cerrada, y lo que no se puede
// validar no toca nada.
//
// El modelo va simulado en todas las pruebas: nunca se llama de verdad.

import assert from 'node:assert/strict';
import test from 'node:test';

import { aplicarEdiciones, fotosDeObra } from '../lib/editor.mjs';
import {
  catalogo,
  deshacerUltima,
  editarConInstruccion,
  leerOperacion,
  validarOperacion,
} from '../lib/chat-editor.mjs';
import { brief } from './fixtures/editor-brief.mjs';

const OBRA = () => brief();

// El modelo simulado: cuenta llamadas y devuelve lo que se le diga.
const modeloQueDevuelve = (objeto) => {
  const llamadas = [];
  const llamar = async (peticion) => {
    llamadas.push(peticion);
    return { texto: typeof objeto === 'string' ? objeto : JSON.stringify(objeto) };
  };
  return { llamar, llamadas };
};

const modeloMudo = () => {
  const llamadas = [];
  return { llamar: async (peticion) => {
    llamadas.push(peticion);
    throw new Error('El modelo no está disponible.');
  }, llamadas };
};

// ─── A: el catálogo de lo que se puede tocar ───────────────────────────────

test('el catálogo ofrece los campos de texto, las fotos de la obra y los testimonios', () => {
  const cat = catalogo(OBRA());
  const rutas = cat.campos.map((c) => c.ruta);
  assert.ok(rutas.includes('propuesta.titular'));
  assert.ok(rutas.includes('contacto.horario'));
  assert.ok(!rutas.includes('fotos'), 'las fotos no son un campo de texto');
  assert.deepEqual(cat.archivos, fotosDeObra(OBRA()).map((f) => f.archivo));
  assert.equal(cat.testimonios.length, OBRA().testimonios.length);
  assert.deepEqual(cat.secciones.includes('hero'), true);
});

// ─── B: una instrucción válida se aplica y se ve ───────────────────────────

test('«cambia el titular» se aplica y se ve en la página', async () => {
  const { llamar, llamadas } = modeloQueDevuelve({ operacion: 'campo', ruta: 'propuesta.titular', valor: 'Su carro, listo el mismo día' });
  const resultado = await editarConInstruccion({ instruccion: 'cambia el titular a Su carro, listo el mismo día', brief: OBRA(), llamar });

  assert.equal(llamadas.length, 1, 'una instrucción es una llamada al modelo');
  assert.equal(resultado.aplicado, true, resultado.mensaje);
  assert.deepEqual(resultado.ediciones.campos, { 'propuesta.titular': 'Su carro, listo el mismo día' });
  // Se ve en la página: el brief compuesto trae el texto nuevo.
  assert.equal(aplicarEdiciones(OBRA(), resultado.ediciones).propuesta.titular, 'Su carro, listo el mismo día');
  assert.match(resultado.mensaje, /Listo/);
});

test('«pon otra foto en la portada» pone una foto que ya está en la obra', async () => {
  const otra = fotosDeObra(OBRA()).find((f) => f.seccion !== 'hero').archivo;
  const { llamar } = modeloQueDevuelve({ operacion: 'foto', seccion: 'hero', archivo: otra });
  const resultado = await editarConInstruccion({ instruccion: `pon ${otra} en la portada`, brief: OBRA(), llamar });

  assert.equal(resultado.aplicado, true, resultado.mensaje);
  assert.deepEqual(resultado.ediciones.fotos, { hero: otra });
});

test('«quita el segundo testimonio» lo quita de verdad', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'quitar_testimonio', indice: 1 });
  const resultado = await editarConInstruccion({ instruccion: 'quita el segundo testimonio', brief: OBRA(), llamar });

  assert.equal(resultado.aplicado, true, resultado.mensaje);
  const compuesto = aplicarEdiciones(OBRA(), resultado.ediciones);
  assert.equal(compuesto.testimonios.length, 2);
  assert.ok(!compuesto.testimonios.some((t) => t.autor === 'Julián P.'), 'el segundo testimonio sigue ahí');
  assert.match(resultado.mensaje, /Julián/);
});

// ─── C: lo que no se entiende no toca nada ─────────────────────────────────

test('una instrucción ambigua no toca nada y lo dice', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'ninguna', motivo: 'No sé qué texto quieres cambiar.' });
  const resultado = await editarConInstruccion({ instruccion: 'hazlo mejor', brief: OBRA(), llamar });

  assert.equal(resultado.aplicado, false);
  assert.deepEqual(resultado.ediciones.campos, {}, 'una instrucción ambigua cambió un campo');
  assert.deepEqual(resultado.ediciones.fotos, {});
  assert.match(resultado.mensaje, /No sé qué texto/);
});

test('si el modelo contesta basura, no se toca nada', async () => {
  const { llamar } = modeloQueDevuelve('no sé');
  const resultado = await editarConInstruccion({ instruccion: 'cambia el titular', brief: OBRA(), llamar });
  assert.equal(resultado.aplicado, false);
  assert.deepEqual(resultado.ediciones.campos, {});
});

test('si el modelo falla, la excepción se explica y no se aplica nada', async () => {
  const { llamar } = modeloMudo();
  await assert.rejects(
    () => editarConInstruccion({ instruccion: 'cambia el titular a otra cosa', brief: OBRA(), llamar }),
    /no está disponible/
  );
});

// ─── D: lo que pide diseño o HTML se rechaza ───────────────────────────────

test('una instrucción que pide HTML se rechaza sin llamar al modelo', async () => {
  const { llamar, llamadas } = modeloQueDevuelve({ operacion: 'campo', ruta: 'propuesta.titular', valor: '<h1>Hola</h1>' });
  const resultado = await editarConInstruccion({ instruccion: 'pon <h1>Hola</h1> de titular', brief: OBRA(), llamar });

  assert.equal(resultado.aplicado, false);
  assert.equal(llamadas.length, 0, 'pedir HTML no gasta una llamada al modelo');
  assert.deepEqual(resultado.ediciones.campos, {});
  assert.match(resultado.mensaje, /texto plano/);
});

test('si el modelo devuelve HTML en el valor, se rechaza igual', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'campo', ruta: 'propuesta.titular', valor: '<b>Su carro</b>' });
  const resultado = await editarConInstruccion({ instruccion: 'pon Su carro en negrita de titular', brief: OBRA(), llamar });
  assert.equal(resultado.aplicado, false);
  assert.match(resultado.mensaje, /texto plano|No entendí/);
  assert.deepEqual(resultado.ediciones.campos, {});
});

test('pedir otra estructura o otra paleta se rechaza con un mensaje claro', async () => {
  for (const instruccion of ['cámbiame la estructura a bloques duros', 'pon la paleta azul', 'cambia los colores a verde']) {
    const { llamar, llamadas } = modeloQueDevuelve({ operacion: 'campo', ruta: 'propuesta.titular', valor: 'x' });
    const resultado = await editarConInstruccion({ instruccion, brief: OBRA(), llamar });
    assert.equal(resultado.aplicado, false, `«${instruccion}» no debería aplicarse`);
    assert.match(resultado.mensaje, /contenido, no el diseño/);
    assert.deepEqual(resultado.ediciones.campos, {});
    assert.equal(llamadas.length, 0);
  }
});

test('si el modelo propone cambiar el diseño, se rechaza con el mismo mensaje', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'cambiar_paleta', valor: 'verde' });
  const resultado = await editarConInstruccion({ instruccion: 'que se vea más alegre', brief: OBRA(), llamar });
  assert.equal(resultado.aplicado, false);
  assert.match(resultado.mensaje, /contenido, no el diseño/);
});

// ─── E: el esquema es cerrado y no se aplica a medias ──────────────────────

test('una operación con datos de más no se aplica', () => {
  const cat = catalogo(OBRA());
  const juicio = validarOperacion(
    { operacion: 'campo', ruta: 'propuesta.titular', valor: 'Su carro', estilo: 'rojo' },
    cat
  );
  assert.equal(juicio.ok, false);
  assert.match(juicio.mensaje, /datos de más/);
});

test('una ruta que no está en la lista cerrada no se aplica', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'campo', ruta: 'propuesta.paleta', valor: 'verde' });
  const resultado = await editarConInstruccion({ instruccion: 'cambia la paleta de la propuesta', brief: OBRA(), llamar });
  assert.equal(resultado.aplicado, false);
});

test('una foto que no está en la obra no se pone', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'foto', seccion: 'hero', archivo: 'inventada.jpg' });
  const resultado = await editarConInstruccion({ instruccion: 'pon inventada.jpg en la portada', brief: OBRA(), llamar });
  assert.equal(resultado.aplicado, false);
  assert.deepEqual(resultado.ediciones.fotos, {});
});

test('un testimonio que no existe no se quita', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'quitar_testimonio', indice: 9 });
  const resultado = await editarConInstruccion({ instruccion: 'quita el noveno testimonio', brief: OBRA(), llamar });
  assert.equal(resultado.aplicado, false);
  assert.deepEqual(resultado.ediciones.campos, {});
});

test('leerOperacion acepta el JSON envuelto en texto y descarta lo que no es JSON', () => {
  assert.deepEqual(leerOperacion('Claro:\n{"operacion":"ninguna","motivo":"x"}\n'), { operacion: 'ninguna', motivo: 'x' });
  assert.equal(leerOperacion('sin json'), null);
  assert.equal(leerOperacion('[1,2]'), null);
});

// ─── F: se puede deshacer ──────────────────────────────────────────────────

test('el cambio del chat se puede deshacer y vuelve a como estaba', async () => {
  const { llamar } = modeloQueDevuelve({ operacion: 'campo', ruta: 'propuesta.titular', valor: 'Su carro, listo el mismo día' });
  const resultado = await editarConInstruccion({ instruccion: 'cambia el titular a Su carro, listo el mismo día', brief: OBRA(), llamar });

  const deshecho = deshacerUltima(resultado.ediciones);
  assert.equal(deshecho.deshecho, true);
  assert.deepEqual(deshecho.ediciones.campos, {});
  assert.equal(aplicarEdiciones(OBRA(), deshecho.ediciones).propuesta.titular, OBRA().propuesta.titular);
});

test('sin nada que deshacer se dice, sin tocar las ediciones', () => {
  const deshecho = deshacerUltima({ campos: { 'propuesta.titular': 'x' } });
  assert.equal(deshecho.deshecho, false);
  assert.match(deshecho.mensaje, /No hay ningún cambio/);
  assert.deepEqual(deshecho.ediciones.campos, { 'propuesta.titular': 'x' });
});

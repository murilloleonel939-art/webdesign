// El teléfono que el cliente escribió en prosa.
//
// En la corrida real el cliente escribió «El WhatsApp es 300 214 5566» y la
// página salió sin ningún teléfono. El número no puede depender de que el modelo
// se acuerde: se extrae del texto libre del cliente, se guarda en
// `contacto.whatsapp` (solo dígitos con indicativo) y en `contacto.telefono`
// (como lo dio), con `origen: "dicho"`.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

import { extraerTelefono } from '../lib/contacto.mjs';
import { pedirContenido } from '../lib/contenido.mjs';

const GENERADOR = path.resolve('..', 'obras', 'generador');
const cfg = { generador: GENERADOR };

const CASOS = [
  { dicho: 'El WhatsApp es 300 214 5566', telefono: '300 214 5566', whatsapp: '573002145566' },
  { dicho: 'mi celular es 300 214 5566', telefono: '300 214 5566', whatsapp: '573002145566' },
  { dicho: 'escríbanme al 300 214 5566', telefono: '300 214 5566', whatsapp: '573002145566' },
  { dicho: 'llámenme al +57 300-214-5566', telefono: '+57 300-214-5566', whatsapp: '573002145566' },
  { dicho: 'el fijo del taller es (601) 508 1120', telefono: '(601) 508 1120', whatsapp: '576015081120' },
  { dicho: 'mi número es 300 214 55 66', telefono: '300 214 55 66', whatsapp: '573002145566' },
];

for (const caso of CASOS) {
  test(`extrae el número de «${caso.dicho}»`, () => {
    const encontrado = extraerTelefono([caso.dicho]);
    assert.ok(encontrado, 'no encontró ningún número');
    assert.equal(encontrado.whatsapp, caso.whatsapp);
    assert.equal(encontrado.telefono, caso.telefono);
    assert.equal(encontrado.origen, 'dicho');
  });
}

test('no se inventa un número que el cliente no dio', () => {
  assert.equal(extraerTelefono(['tengo un taller de motos en Laureles', 'atiendo de lunes a sábado']), null);
});

test('un año o un precio no son un teléfono', () => {
  assert.equal(extraerTelefono(['abrí en 2019 y cobro 50000 por el cambio de aceite']), null);
});

// ─── el número llega al brief aunque el modelo lo olvide ────────────────────

const contenidoSinContacto = {
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia', codigo_pais: 'CO' },
  vende_a: 'personas',
  areas: [{ titulo: 'Mantenimiento', problema: 'Se revisa lo que se gasta antes de cobrar.' }],
};

const sesionCon = (texto) => ({ mensajes: [{ rol: 'cliente', texto }] });

test('el número dicho en la conversación aparece en el brief', async () => {
  const llamar = async () => ({ texto: JSON.stringify(contenidoSinContacto) });
  const { brief } = await pedirContenido(
    {
      encargo: { negocio: contenidoSinContacto.negocio },
      sesion: sesionCon('El WhatsApp es 300 214 5566. Necesito una página para el taller.'),
      estructura: { nombre: 'editorial-asimetrica', razon: 'prueba' },
      fotos: [],
      referencias: [],
      skill: null,
      cfg,
      llamar,
    },
    { validar: null }
  );
  assert.equal(brief.contacto.whatsapp, '573002145566');
  assert.equal(brief.contacto.origen.whatsapp, 'dicho');
  assert.equal(brief.contacto.telefono, '300 214 5566');
  assert.equal(brief.contacto.telefono_visible, '+57 300 214 5566');
});

test('sin número dicho el contacto se inventa, marcado como inventado', async () => {
  const llamar = async () => ({ texto: JSON.stringify(contenidoSinContacto) });
  const { brief } = await pedirContenido(
    {
      encargo: { negocio: contenidoSinContacto.negocio },
      sesion: sesionCon('Necesito una página para el taller.'),
      estructura: { nombre: 'editorial-asimetrica', razon: 'prueba' },
      fotos: [],
      referencias: [],
      skill: null,
      cfg,
      llamar,
    },
    { validar: null }
  );
  assert.equal(brief.contacto.origen.whatsapp, 'inventado');
  assert.match(brief.contacto.whatsapp, /^573\d{9}$/, brief.contacto.whatsapp);
  assert.ok(brief.contacto.direccion, 'la página saldría sin dirección');
  assert.match(brief.contacto.email, /@/, 'la página saldría sin correo');
});

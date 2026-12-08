import assert from 'node:assert/strict';
import test from 'node:test';

import { pedirContenido } from '../lib/contenido.mjs';

const estructura = { nombre: 'editorial-asimetrica', razon: 'vende a personas' };
const fotos = [{ seccion: 'hero', alt: 'Mujer en una ventana' }];
const sesion = { mensajes: [{ rol: 'cliente', texto: 'tengo un buffet de abogados en Bogotá' }] };

const contenidoBueno = {
  negocio: { nombre: 'Buffet Legal', tipo: 'buffet de abogados', ciudad: 'Bogotá', pais: 'Colombia' },
  vende_a: 'personas',
  seo: { titulo: 'Divorcios en Bogotá', descripcion: 'Familia y comercial.' },
  propuesta: { titular: 'Lo que decidas ahora pesa.', entradilla: 'Un divorcio se decide en varios frentes.' },
  areas: [
    {
      id: 'familia',
      rotulo: 'Familia',
      titulo: 'Cuatro cosas se discuten.',
      problema: 'Antes de firmar conviene tener una respuesta para cada punto.',
      puntos: [{ titulo: 'Los bienes', texto: 'Qué entra en la sociedad conyugal.' }],
    },
  ],
  proceso: { titulo: 'Cómo trabajamos', pasos: [{ titulo: 'La conversación', texto: 'Se cuenta qué está pasando.' }] },
};

// El validador real es el del generador; aquí se inyecta uno mínimo para probar
// la lógica de reintento y auditoría sin depender del otro proyecto.
const validador = (datos) => {
  if (!datos?.negocio?.nombre) throw new Error('negocio.nombre es obligatorio');
  return {
    idioma: datos.idioma || 'es-CO',
    negocio: datos.negocio,
    seo: datos.seo || { titulo: null, descripcion: null, url: null },
    propuesta: datos.propuesta || { titular: null, entradilla: null, nota: null },
    areas: (datos.areas || []).map((a) => ({ ...a, puntos: a.puntos || [] })),
    proceso: datos.proceso || null,
    fotos: [],
  };
};

test('un contenido limpio se devuelve a la primera', async () => {
  let llamadas = 0;
  const llamar = async () => {
    llamadas += 1;
    return { texto: JSON.stringify(contenidoBueno) };
  };
  const r = await pedirContenido(
    { encargo: {}, sesion, estructura, fotos, referencias: [], skill: null, cfg: {}, llamar },
    { validar: validador }
  );
  assert.equal(llamadas, 1);
  assert.equal(r.intentos.length, 1);
  assert.equal(r.brief.negocio.nombre, 'Buffet Legal');
});

test('una cifra no-dicha ya no obliga a rehacer: pasa en el primer intento como relleno', async () => {
  const conCifra = structuredClone(contenidoBueno);
  conCifra.propuesta.entradilla = 'Atendemos más de 300 casos al año.';

  const respuestas = [JSON.stringify(conCifra), JSON.stringify(contenidoBueno)];
  const llamadas = [];
  const llamar = async (args) => {
    llamadas.push(args);
    return { texto: respuestas.shift() };
  };

  const r = await pedirContenido(
    { encargo: {}, sesion, estructura, fotos, referencias: [], skill: null, cfg: {}, llamar },
    { validar: validador }
  );

  // Con la nueva regla, cifras no-dichas van a relleno (no bloquean):
  // solo se hace una llamada, el contenido pasa y el relleno queda registrado.
  assert.equal(llamadas.length, 1);
  assert.equal(r.intentos[0].ok, true);
  assert.ok(r.auditoria.relleno.some((m) => /300/.test(m.motivo)), JSON.stringify(r.auditoria.relleno));
});

test('si no valida dos veces no se publica nada', async () => {
  const malo = JSON.stringify({ propuesta: { titular: 'X' } });
  let capturado = null;
  await assert.rejects(async () => {
    try {
      await pedirContenido(
        {
          encargo: {},
          sesion,
          estructura,
          fotos,
          referencias: [],
          skill: null,
          cfg: {},
          llamar: async () => ({ texto: malo }),
        },
        { validar: validador }
      );
    } catch (error) {
      capturado = error;
      throw error;
    }
  });
  assert.match(capturado.message, /no pasó la revisión/);
  assert.ok(capturado.motivos.length >= 1);
  assert.equal(capturado.intentos.length, 2);
});

// El revisor informa, no veta: lo que encuentra se publica con aviso y no se
// vuelve a llamar al modelo para «corregirlo».
test('un testimonio inventado ya no obliga a reintentar: se publica con el aviso', async () => {
  const conTestimonio = structuredClone(contenidoBueno);
  conTestimonio.areas[0].problema = 'Una clienta dice que el trámite fue rápido.';
  let llamadas = 0;
  const r = await pedirContenido(
    {
      encargo: {},
      sesion,
      estructura,
      fotos,
      referencias: [{ url: 'https://ref.com/', nota: 8.1 }],
      skill: null,
      cfg: {},
      llamar: async () => {
        llamadas += 1;
        return { texto: JSON.stringify(conTestimonio) };
      },
    },
    { validar: validador }
  );
  assert.equal(llamadas, 1, 'la revisión no manda a corregir nada');
  assert.equal(r.intentos.length, 1);
  assert.equal(r.intentos[0].ok, true);
  assert.ok(r.auditoria.avisos.some((a) => /testimonio/.test(a.motivo)), JSON.stringify(r.auditoria.avisos));
});

test('el prompt incluye la estructura y las referencias, no los secretos', async () => {
  const capturado = {};
  await pedirContenido(
    {
      encargo: { negocio: { nombre: 'X' } },
      sesion,
      estructura,
      fotos,
      referencias: [{ url: 'https://ref.com/', nota: 8.1 }],
      skill: 'SKILL COMPLETA',
      cfg: {},
      llamar: async (args) => {
        capturado.sistema = args.sistema;
        return { texto: JSON.stringify(contenidoBueno) };
      },
    },
    { validar: validador }
  );
  assert.match(capturado.sistema, /SKILL COMPLETA/);
  assert.match(capturado.sistema, /editorial-asimetrica/);
  assert.match(capturado.sistema, /https:\/\/ref\.com\//);
  assert.match(capturado.sistema, /Nada de cifras/);
  assert.match(capturado.sistema, /no las escribes tú/);
});

test('el esquema pide marcar cada dato de contacto como dicho o inventado', async () => {
  const capturado = {};
  await pedirContenido(
    { encargo: {}, sesion, estructura, fotos, referencias: [], skill: null, cfg: {}, llamar: async (args) => {
      capturado.sistema = args.sistema;
      return { texto: JSON.stringify(contenidoBueno) };
    } },
    { validar: validador }
  );
  // El contrato con el generador: el origen viaja en `contacto.origen`.
  assert.match(capturado.sistema, /"origen"/);
  assert.match(capturado.sistema, /dicho/);
  assert.match(capturado.sistema, /inventado/);
  // La duda se resuelve del lado conservador: antes no enlazar que enlazar a
  // un número ajeno.
  assert.match(capturado.sistema, /[Aa]nte la duda/);
});

test('sin JSON se reintenta una vez con el motivo', async () => {
  const respuestas = ['No puedo ayudarte con eso.', JSON.stringify(contenidoBueno)];
  const r = await pedirContenido(
    {
      encargo: {},
      sesion,
      estructura,
      fotos,
      referencias: [],
      skill: null,
      cfg: {},
      llamar: async () => ({ texto: respuestas.shift() }),
    },
    { validar: validador }
  );
  assert.equal(r.intentos.length, 2);
  assert.equal(r.brief.negocio.nombre, 'Buffet Legal');
});

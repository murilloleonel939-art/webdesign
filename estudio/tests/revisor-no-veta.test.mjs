// El revisor informa, no veta.
//
// El fallo real: un cliente pidió una landing para una floristería, el estudio
// buscó, midió y escribió durante seis minutos, y tiró todo porque dos
// testimonios de ejemplo decían «mejor» —«me explicaron qué flores aguantaban
// mejor esos días»—. `METRICA_EN_TESTIMONIO` trataba «mejor» como superlativo
// comercial y la auditoría bloqueaba la publicación.
//
// Decisión del dueño del producto: lo que se está construyendo es un modelo de la
// página, y los datos inventados se usan para que se vea atractiva. La revisión de
// contenido no puede impedir publicar. Nunca.

import assert from 'node:assert/strict';
import test from 'node:test';

import { auditarContenido, METRICA_EN_TESTIMONIO } from '../lib/auditoria.mjs';
import { pedirContenido } from '../lib/contenido.mjs';

const estructura = { nombre: 'editorial-asimetrica', razon: 'vende a personas' };
const fotos = [{ seccion: 'hero', alt: 'Ramo de flores sobre una mesa' }];
const sesion = { mensajes: [{ rol: 'cliente', texto: 'quiero una landing page para una floristería' }] };

const vale = (texto) => METRICA_EN_TESTIMONIO.test(texto);

// --- El patrón: prosa corriente se acepta, métrica explícita se avisa --------

test('«aguantaban mejor esos días» es habla de cliente, no un superlativo', () => {
  assert.equal(vale('Me explicaron qué flores aguantaban mejor esos días.'), false);
  assert.equal(vale('Lo mejor fue que me llamaron antes de entregar.'), false);
  assert.equal(vale('Me trataron mejor que en la floristería de la esquina.'), false);
});

test('lo que sí es una afirmación medible sigue marcándose', () => {
  for (const texto of [
    'Llevo 4 años comprando aquí.',
    'Me ahorré un 40 % en el ramo.',
    'El ramo costó 80 €.',
    'Pagaron 120 $ y quedó igual.',
    'Son el mejor del barrio.',
    'Dicen que es el número 1 en eventos.',
    'Todo garantizado, sin excusas.',
    'Con resultados asegurados.',
    'Ganaron premios de jardinería.',
  ]) {
    assert.equal(vale(texto), true, `debería marcarse: ${texto}`);
  }
});

// --- El brief de la floristería se publica con avisos -----------------------

const briefFloristeria = () => ({
  negocio: { nombre: 'Floristería La Orquídea', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
  vende_a: 'personas',
  navegacion: 'sin_menu',
  propuesta: {
    titular: 'Un ramo que llega bien.',
    // La cifra suelta que el cliente no dio: se publica con aviso.
    entradilla: 'Llevamos más de 300 ramos entregados en el año.',
  },
  testimonios: [
    {
      texto: 'Me explicaron qué flores aguantaban mejor esos días y por qué.',
      autor: 'Marcela R.',
      detalle: 'Ramos por encargo',
      origen: 'ejemplo',
    },
    {
      texto: 'Lo mejor fue que me avisaron cuando el ramo ya iba en camino.',
      autor: 'Julián O.',
      detalle: 'Flores para eventos',
      origen: 'ejemplo',
    },
    {
      texto: 'Entregaron el domingo, como se lo pedí.',
      autor: 'Sandra P.',
      detalle: 'Domicilio',
      origen: 'ejemplo',
    },
  ],
  areas: [
    {
      id: 'ramos',
      titulo: 'Ramos por encargo',
      problema: 'Un ramo se elige por la ocasión y por el día en que llega.',
      puntos: [{ titulo: 'La temporada', texto: 'Qué flor aguanta mejor en Bogotá.' }],
    },
  ],
  seo: { titulo: 'Floristería en Bogotá', descripcion: 'Ramos por encargo y flores para eventos.' },
});

const validador = (datos) => {
  if (!datos?.negocio?.nombre) throw new Error('negocio.nombre es obligatorio');
  return {
    idioma: datos.idioma || 'es-CO',
    negocio: datos.negocio,
    vende_a: datos.vende_a || null,
    navegacion: datos.navegacion || 'con_menu',
    seo: datos.seo || { titulo: null, descripcion: null, url: null },
    propuesta: datos.propuesta || { titular: null, entradilla: null, nota: null },
    testimonios: datos.testimonios || [],
    areas: (datos.areas || []).map((a) => ({ ...a, puntos: a.puntos || [] })),
    proceso: datos.proceso || null,
    fotos: [],
  };
};

test('dos testimonios con «mejor» y una cifra suelta se publican con sus avisos', async () => {
  let llamadas = 0;
  const r = await pedirContenido(
    {
      encargo: {},
      sesion,
      estructura,
      fotos,
      referencias: [],
      skill: null,
      cfg: {},
      llamar: async () => {
        llamadas += 1;
        return { texto: JSON.stringify(briefFloristeria()) };
      },
    },
    { validar: validador }
  );

  // Una sola llamada: la revisión no manda a corregir nada.
  assert.equal(llamadas, 1);
  assert.equal(r.brief.negocio.nombre, 'Floristería La Orquídea');
  assert.equal(r.intentos.length, 1);
  assert.equal(r.intentos[0].ok, true);

  // Los avisos viajan con ruta y texto; la cifra no-dicha va como relleno.
  assert.ok(Array.isArray(r.auditoria.avisos), 'la auditoría tiene que devolver avisos');
  assert.ok(
    r.auditoria.avisos.some((a) => /300/.test(a.texto || '')) ||
      r.auditoria.relleno.some((m) => /300/.test(m.motivo)),
    JSON.stringify(r.auditoria.avisos)
  );
});

test('los testimonios con «mejor» no generan ni un solo aviso de métrica', () => {
  const r = auditarContenido(briefFloristeria(), { mensajesCliente: [] });
  const deTestimonio = r.avisos.filter((a) => a.ruta?.startsWith('testimonios['));
  assert.deepEqual(deTestimonio, [], JSON.stringify(deTestimonio));
});

test('una promesa de resultado tampoco impide publicar: se anota', async () => {
  const conPromesa = briefFloristeria();
  conPromesa.propuesta.nota = 'Garantizado: si no llega, lo reponemos.';
  const r = await pedirContenido(
    {
      encargo: {},
      sesion,
      estructura,
      fotos,
      referencias: [],
      skill: null,
      cfg: {},
      llamar: async () => ({ texto: JSON.stringify(conPromesa) }),
    },
    { validar: validador }
  );
  assert.equal(r.brief.propuesta.nota, 'Garantizado: si no llega, lo reponemos.');
  assert.ok(r.auditoria.avisos.some((a) => a.ruta === 'propuesta.nota'), JSON.stringify(r.auditoria.avisos));
});

test('sin JSON utilizable tras los intentos sí se para, con el mensaje de siempre', async () => {
  let llamadas = 0;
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
          llamar: async () => {
            llamadas += 1;
            return { texto: 'No puedo ayudarte con eso.' };
          },
        },
        { validar: validador }
      );
    } catch (error) {
      capturado = error;
      throw error;
    }
  });
  assert.equal(llamadas, 2, 'sin JSON se reintenta una vez');
  assert.match(capturado.message, /no pasó la revisión del estudio/);
  assert.ok(capturado.motivos.some((m) => /JSON/.test(m.motivo)), JSON.stringify(capturado.motivos));
});

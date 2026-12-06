import assert from 'node:assert/strict';
import test from 'node:test';

import { buscar, buscarBrave, buscarSerper } from '../lib/busqueda.mjs';
import { EXCLUIDOS, candidatosDe, consultasDe, esExcluido } from '../lib/descubrir.mjs';

const respuestaJson = (datos, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => datos,
  text: async () => JSON.stringify(datos),
});

const fetchSerperOk = async () =>
  respuestaJson({
    organic: [
      { link: 'https://peraltayasociados.com.co/divorcios', title: 'Divorcios' },
      { link: 'https://otro.com.co/', title: 'Otro' },
    ],
  });

const fetchBraveOk = async () =>
  respuestaJson({ web: { results: [{ url: 'https://brave-co.com/', title: 'Brave' }] } });

const fetchFalla = async () => {
  throw new Error('sin red');
};

const fetch404 = async () => respuestaJson({}, false, 404);

test('Serper devuelve resultados normalizados', async () => {
  const r = await buscarSerper({ q: 'x', clave: 'k', fetchImpl: fetchSerperOk });
  assert.equal(r.motor, 'serper');
  assert.deepEqual(r.resultados[0], { url: 'https://peraltayasociados.com.co/divorcios', titulo: 'Divorcios' });
});

test('Brave se usa cuando Serper falla', async () => {
  const r = await buscar({
    q: 'x',
    claves: { serper: 'k', brave: 'k2' },
    fetchImpl: async (url) => (String(url).includes('serper') ? fetchFalla() : fetchBraveOk()),
  });
  assert.equal(r.motor, 'brave');
  assert.equal(r.resultados[0].url, 'https://brave-co.com/');
});

test('Brave entra también cuando Serper responde sin resultados', async () => {
  const r = await buscar({
    q: 'x',
    claves: { serper: 'k', brave: 'k2' },
    fetchImpl: async (url) =>
      String(url).includes('serper') ? respuestaJson({ organic: [] }) : fetchBraveOk(),
  });
  assert.equal(r.motor, 'brave');
});

test('si fallan los dos se dice y no se inventa nada', async () => {
  const r = await buscar({ q: 'x', claves: { serper: 'k', brave: 'k2' }, fetchImpl: fetch404 });
  assert.equal(r.motor, null);
  assert.equal(r.resultados.length, 0);
  assert.match(r.error, /Serper/);
  assert.match(r.error, /Brave/);
});

test('sin claves el error lo dice tal cual', async () => {
  const r = await buscar({ q: 'x', claves: {}, fetchImpl: fetchFalla });
  assert.equal(r.motor, null);
  assert.match(r.error, /sin clave/);
});

test('Brave con clave vacía no llama a la red', async () => {
  const r = await buscarBrave({ q: 'x', clave: '', fetchImpl: fetchBraveOk });
  assert.equal(r.resultados.length, 0);
  assert.match(r.error, /sin clave/);
});

// --- descubrimiento --------------------------------------------------------

const encargo = {
  negocio: { nombre: 'Berrocal & Sierra', tipo: 'despacho de abogados', ciudad: 'Bogotá', pais: 'Colombia', alcance: 'local' },
  areas: [{ id: 'familia', titulo: 'divorcios' }, { id: 'comercial', titulo: 'derecho comercial' }],
};

test('una consulta por área más una general', () => {
  const consultas = consultasDe(encargo);
  assert.equal(consultas.length, 3);
  assert.equal(consultas[0].q, 'divorcios Bogotá');
  assert.equal(consultas[1].q, 'derecho comercial Bogotá');
  assert.equal(consultas[2].etiqueta, 'general');
  assert.equal(consultas[2].q, 'despacho de abogados Bogotá');
});

test('con alcance nacional se busca por país, no por ciudad', () => {
  const consultas = consultasDe({ ...encargo, negocio: { ...encargo.negocio, alcance: 'nacional' } });
  assert.ok(consultas[0].q.includes('Colombia'));
  assert.ok(!consultas[0].q.includes('Bogotá'));
});

test('dos áreas con el mismo texto se buscan una vez', () => {
  const consultas = consultasDe({
    negocio: { ciudad: 'Cali' },
    areas: ['familia', 'familia'],
  });
  assert.equal(consultas.filter((c) => c.q.startsWith('familia')).length, 1);
});

test('los directorios y redes se excluyen', () => {
  for (const marca of EXCLUIDOS.slice(0, 6)) {
    assert.equal(esExcluido(`www.${marca}ejemplo.com`), true, marca);
  }
  assert.equal(esExcluido('despacho-real.com'), false);
  assert.equal(esExcluido(null), true);
});

test('candidatos: sin duplicados por dominio y con tope', () => {
  const respuestas = [
    {
      etiqueta: 'divorcios',
      resultados: [
        { url: 'https://a.com/x', titulo: 'A' },
        { url: 'https://www.a.com/y', titulo: 'A otra página' },
        { url: 'https://facebook.com/abogados', titulo: 'FB' },
        { url: 'https://b.com.co/', titulo: 'B' },
      ],
    },
    {
      etiqueta: 'general',
      resultados: [
        { url: 'https://b.com.co/otra', titulo: 'B otra' },
        { url: 'https://c.com/', titulo: 'C' },
      ],
    },
  ];
  const { candidatos, descartados, total } = candidatosDe(respuestas, { tope: 2 });
  assert.deepEqual(
    candidatos.map((c) => c.dominio),
    ['a.com', 'b.com.co']
  );
  assert.equal(total, 3);
  assert.equal(descartados.length, 1);
  assert.equal(candidatos[0].consulta, 'divorcios');
});

test('el tope por defecto es 12 candidatos', () => {
  const resultados = Array.from({ length: 30 }, (_, i) => ({ url: `https://sitio${i}.com/`, titulo: `${i}` }));
  const { candidatos } = candidatosDe([{ etiqueta: 'general', resultados }]);
  assert.equal(candidatos.length, 12);
});

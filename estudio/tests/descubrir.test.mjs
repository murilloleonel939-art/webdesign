import assert from 'node:assert/strict';
import test from 'node:test';

import { buscar, buscarBrave, buscarSerper } from '../lib/busqueda.mjs';
import { EXCLUIDOS, MAX_CONSULTAS, candidatosDe, consultasDe, esExcluido, tipoConsultable } from '../lib/descubrir.mjs';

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

test('por área, más tipo, referentes y portafolio', () => {
  const consultas = consultasDe(encargo);
  assert.deepEqual(
    consultas.map((c) => c.etiqueta),
    ['divorcios', 'derecho comercial', 'general', 'referentes', 'portafolio', 'estudio']
  );
  assert.equal(consultas[0].q, 'divorcios Bogotá');
  assert.equal(consultas[1].q, 'derecho comercial Bogotá');
  assert.equal(consultas[2].etiqueta, 'general');
  assert.equal(consultas[2].q, 'despacho de abogados Bogotá');
  assert.equal(consultas[3].q, 'mejores despachos de abogados Bogotá');
  assert.equal(consultas[4].q, 'despacho de abogados portafolio Bogotá');
  assert.equal(consultas[5].q, 'despacho de abogados sitio web Bogotá');
});

// El disfraz de abogados venía de tener el sector escrito a mano en el código.
// La comprobación es sobre el código, no sobre un brief legal: dos sectores
// distintos tienen que producir cero rastro de derecho.
test('ningún brief menciona abogados: las consultas salen del brief', () => {
  const agencia = consultasDe({
    negocio: { tipo: 'agencia de diseño web', ciudad: 'Bogotá', pais: 'Colombia', alcance: 'local' },
    areas: [{ titulo: 'branding' }, { titulo: 'tiendas en línea' }],
  });
  assert.ok(agencia.length >= 4);
  for (const c of agencia) assert.doesNotMatch(c.q, /abogad|bufete|despacho|litigio/i, c.q);
  assert.ok(agencia.some((c) => c.q.includes('mejores')), 'falta la consulta de referentes');
  assert.ok(agencia.some((c) => c.q.includes('portafolio')));

  const dental = consultasDe({
    negocio: { tipo: 'clínica dental', ciudad: 'Medellín', pais: 'Colombia', alcance: 'local' },
    areas: [{ titulo: 'ortodoncia' }],
  });
  for (const c of dental) assert.doesNotMatch(c.q, /abogad|bufete|despacho|litigio/i, c.q);
  assert.ok(dental.some((c) => c.q.includes('mejores')));
  assert.ok(dental.some((c) => c.q.includes('clínica dental sitio web')));
});

test('un tipo que ya habla de web no repite "sitio web"', () => {
  const consultas = consultasDe({ negocio: { tipo: 'estudio de diseño web', ciudad: 'Cali' }, areas: [] });
  assert.ok(!consultas.some((c) => c.etiqueta === 'estudio'));
});

// La consulta de referentes salía "mejores despacho de abogados": el adjetivo en
// plural con el sustantivo en singular. Además de sonar mal, la consulta busca
// peor, así que el adjetivo se alinea con el número del tipo.
test('el adjetivo de referentes concuerda con un tipo en singular', () => {
  const consultas = consultasDe({ negocio: { tipo: 'agencia de diseño web', ciudad: 'Bogotá' }, areas: [] });
  assert.equal(
    consultas.find((c) => c.etiqueta === 'referentes').q,
    'mejores agencias de diseño web Bogotá'
  );
});

test('un tipo ya en plural se queda como está', () => {
  const consultas = consultasDe({ negocio: { tipo: 'tiendas en línea', ciudad: 'Medellín' }, areas: [] });
  assert.equal(consultas.find((c) => c.etiqueta === 'referentes').q, 'mejores tiendas en línea Medellín');
});

test('el adjetivo del tipo también pasa a plural', () => {
  const consultas = consultasDe({ negocio: { tipo: 'clínica dental', ciudad: 'Cali' }, areas: [] });
  assert.equal(consultas.find((c) => c.etiqueta === 'referentes').q, 'mejores clínicas dentales Cali');
});

test('un tipo que no se pluraliza usa el adjetivo en singular', () => {
  const consultas = consultasDe({ negocio: { tipo: 'marketing digital', ciudad: 'Cali' }, areas: [] });
  assert.equal(consultas.find((c) => c.etiqueta === 'referentes').q, 'mejor marketing digital Cali');
});

test('las consultas no se repiten y el tope se respeta', () => {
  const areas = Array.from({ length: 20 }, (_, i) => ({ titulo: `área ${i}` }));
  const consultas = consultasDe({ negocio: { tipo: 'clínica dental', ciudad: 'Cali' }, areas });
  assert.equal(consultas.length, MAX_CONSULTAS);
  const vistas = new Set(consultas.map((c) => c.q.toLowerCase()));
  assert.equal(vistas.size, consultas.length);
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

// La lista se ordena por tipo de sitio, no por sector: sus motivos son de clase.
test('la exclusión es por tipo de sitio y no por sector', () => {
  for (const url of [
    'paginasamarillas.com.co',
    'www.facebook.com',
    'www.instagram.com',
    'www.linkedin.com',
    'co.computrabajo.com',
    'www.glassdoor.com',
    'lista.mercadolibre.com.co',
    'www.yelp.com',
    'www.tripadvisor.co',
    'www.doctoralia.co',
    'es.wikipedia.org',
    'www.eltiempo.com',
    'algo.blogspot.com',
    'www.unal.edu.co',
    'www.gov.co',
  ]) {
    assert.equal(esExcluido(url), true, url);
  }
  for (const url of ['clinicadental norte.com'.replace(' ', ''), 'agenciadigital.co', 'taller-bicicletas.com', 'estudio-cocina.co']) {
    assert.equal(esExcluido(url), false, url);
  }
  // Nada de sectores concretos en la lista.
  assert.ok(!EXCLUIDOS.some((marca) => /abogad|bufete|despacho|litigio|juridic/i.test(marca)));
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

// --- el tipo que llegó como frase -------------------------------------------
// Un brief guardado antes de validar la forma trae la frase entera en "tipo".
// Metida en la consulta, el buscador no encuentra nada; recortada, al menos busca
// el sector.
const TIPO_FRASE =
  'estudio de dos personas dedicado a la venta de páginas web; proyectos de 3 a 8 millones de pesos, activo desde 2019';

test('un tipo válido se usa tal cual', () => {
  assert.equal(tipoConsultable('estudio de diseño web'), 'estudio de diseño web');
  assert.equal(tipoConsultable('  clínica dental  '), 'clínica dental');
});

test('un tipo con forma de frase se recorta antes de la consulta', () => {
  assert.equal(tipoConsultable(TIPO_FRASE), 'estudio de dos personas dedicado', 'no queda colgando de una preposición');
  assert.equal(tipoConsultable('diseño web, marketing y branding'), 'diseño web');
  assert.equal(tipoConsultable(''), '');
});

test('consultasDe con la frase no genera la frase entera como consulta', () => {
  const consultas = consultasDe({ negocio: { tipo: TIPO_FRASE, ciudad: 'Bogotá' }, areas: [] });
  const general = consultas.find((c) => c.etiqueta === 'general');
  assert.equal(general.q, 'estudio de dos personas dedicado Bogotá');
  for (const consulta of consultas) {
    assert.ok(!consulta.q.includes(';'), `la consulta conserva el ';': ${consulta.q}`);
    assert.ok(!consulta.q.includes('millones'), `la consulta conserva cifras: ${consulta.q}`);
    assert.ok(!consulta.q.includes('2019'), `la consulta conserva el año: ${consulta.q}`);
  }
});

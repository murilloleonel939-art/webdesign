import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  construirPlan,
  conseguirFotos,
  fotoDeUnsplash,
  ordenarPorRelevancia,
  pistasDe,
  planDeFotos,
  soloRelevantes,
  terminoCorto,
  validarConsulta,
} from '../lib/fotos.mjs';

const encargo = {
  negocio: { nombre: 'Berrocal & Sierra', tipo: 'despacho de abogados', ciudad: 'Bogotá', pais: 'Colombia' },
  areas: [{ titulo: 'divorcios' }, { titulo: 'derecho comercial' }],
};

test('el plan cubre las cinco secciones que piden las tres estructuras', () => {
  const plan = planDeFotos(encargo);
  assert.deepEqual(
    plan.map((p) => p.seccion),
    ['hero', 'familia', 'comercial', 'proceso', 'ciudad']
  );
  assert.deepEqual(
    plan.filter((p) => p.etiqueta).map((p) => p.etiqueta),
    ['hero', 'familia', 'comercial', 'reunión', 'ciudad']
  );
});

test('una descripción larga del negocio se corta en un término buscable', () => {
  const plan = planDeFotos({
    negocio: {
      tipo: 'despacho de abogados («buffet de abogados», en sus palabras): una socia y él, ambos atienden',
      ciudad: 'Bogotá',
    },
    areas: [{ titulo: 'Derecho comercial para empresas pequeñas y socios' }],
  });
  assert.ok(plan.every((p) => !p.consulta.includes('(')));
  assert.ok(plan.every((p) => p.consulta.length < 60));
  // El sector recortado, no la descripción entera, en todas las consultas.
  for (const paso of plan) assert.match(paso.consulta, /despacho de abogados/, paso.seccion);
});

test('terminoCorto corta en coma y paréntesis', () => {
  assert.equal(terminoCorto('uno, dos'), 'uno');
  assert.equal(terminoCorto('(a) b'), '');
  assert.equal(terminoCorto('  cuatro   palabras  aquí  '), 'cuatro palabras aquí');
  assert.equal(terminoCorto('muchas palabras de sobra aquí', 2), 'muchas palabras');
});

test('la sección del lugar lleva el tipo y la ciudad; sin áreas también', () => {
  const plan = planDeFotos({ negocio: { tipo: 'cafetería', ciudad: 'Cali' } });
  const ciudad = plan.find((p) => p.seccion === 'ciudad');
  assert.equal(ciudad.consulta, 'cafetería Cali');
});

// El caso que destapó el defecto: un taller mecánico. La búsqueda pedía
// «family hands», «signing contract» y el nombre de la ciudad, y volvió con
// unas manos de banco de imágenes en mitad de la página. El sector en la
// consulta no basta si lo que se pide es un concepto de estilo de vida.
const taller = {
  negocio: { nombre: 'Taller Los Pinos', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
  areas: [{ titulo: 'Mantenimiento' }, { titulo: 'Diagnóstico' }],
};

// Conceptos que devuelven foto de catálogo, del sector que sea. Ninguno puede
// volver a aparecer en una consulta del plan.
const DE_ESTILO_DE_VIDA = [
  'family hands',
  'team work',
  'teamwork',
  'business meeting',
  'signing contract',
  'happy people',
  'office lifestyle',
  'office life',
  'people smiling',
  'smiling',
];

const SECTORES = [
  { negocio: { nombre: 'Taller Los Pinos', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' }, oficio: /mecánic/ },
  { negocio: { nombre: 'Floristería La Rosa', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' }, oficio: /florista/ },
  { negocio: { nombre: 'Clínica Dental Sur', tipo: 'clínica dental', ciudad: 'Cali', pais: 'Colombia' }, oficio: /odontólog|dental/ },
];

test('tres sectores: ninguna consulta pide un concepto de estilo de vida', () => {
  for (const { negocio } of SECTORES) {
    for (const paso of planDeFotos({ negocio })) {
      const consulta = paso.consulta.toLowerCase();
      for (const generico of DE_ESTILO_DE_VIDA) {
        assert.ok(
          !consulta.includes(generico),
          `${negocio.tipo}/${paso.seccion}: «${paso.consulta}» vuelve a pedir «${generico}», que trae foto de banco de imágenes`
        );
      }
    }
  }
});

test('tres sectores: cada consulta pide lo que esa sección necesita de ese negocio', () => {
  for (const { negocio, oficio } of SECTORES) {
    const plan = planDeFotos({ negocio });
    assert.match(plan[0].consulta, oficio, `${negocio.tipo}: el hero no pide el oficio`);
    // El proceso es el trabajo concreto del oficio, no una reunión de oficina.
    assert.ok(
      plan[3].consulta.split(' ').length >= 3,
      `${negocio.tipo}: el proceso pide «${plan[3].consulta}», demasiado vago`
    );
  }
});

test('tres sectores: todas las consultas contienen el tipo de negocio', () => {
  for (const { negocio } of SECTORES) {
    for (const paso of planDeFotos({ negocio })) {
      assert.match(
        paso.consulta.toLowerCase(),
        new RegExp(negocio.tipo.toLowerCase()),
        `${negocio.tipo}/${paso.seccion}: «${paso.consulta}» no nombra el negocio`
      );
    }
  }
});

test('el taller mecánico pide oficio en acción, no manos anónimas', () => {
  const plan = planDeFotos(taller);
  assert.equal(plan[0].consulta, 'mecánico trabajando taller mecánico');
  assert.equal(plan[3].consulta, 'reparación carro taller mecánico');
  assert.match(plan[1].consulta, /equipo/, 'la sección de confianza pide gente en su oficio');
  assert.doesNotMatch(plan[1].consulta, /manos/);
});

test('la consulta de cada sección contiene el tipo de negocio', () => {
  const plan = planDeFotos(taller);
  assert.equal(plan.length, 5);
  for (const paso of plan) {
    assert.match(
      paso.consulta.toLowerCase(),
      /taller mecánico/,
      `${paso.seccion}: la consulta «${paso.consulta}» no nombra el sector y trae lo que sea`
    );
  }
});

test('la foto del lugar también se busca por el sector, no solo por la ciudad', () => {
  const plan = planDeFotos(taller);
  const ciudad = plan.find((p) => p.seccion === 'ciudad');
  assert.match(ciudad.consulta, /taller mecánico/);
  assert.equal(ciudad.consulta, 'taller mecánico Medellín Colombia');
});

test('cada consulta de fotos lleva el tipo de negocio', () => {
  const plan = planDeFotos(encargo);
  for (const paso of plan) {
    assert.match(paso.consulta, /despacho de abogados/, `${paso.seccion}: «${paso.consulta}»`);
  }
});

// Una consulta sin el sector es un error de programación, no una foto regular:
// si el plan deja de atar la búsqueda al negocio, esto tiene que reventar.
test('una consulta sin el tipo de negocio es un error de programación', () => {
  assert.throws(
    () =>
      construirPlan({
        sector: 'taller mecánico',
        ciudad: 'Medellín',
        oficio: { hero: 'family hands', familia: 'mecánico equipo', comercial: 'entrega carro', proceso: 'reparación' },
      }),
    /error de programación/i
  );
  assert.throws(() => validarConsulta('family hands', 'taller mecánico'), /error de programación/i);
  assert.throws(() => validarConsulta('mecánico trabajando', 'taller mecánico'), /error de programación/i);
  // Y con el sector dentro, la misma consulta pasa.
  assert.equal(validarConsulta('mecánico trabajando taller mecánico', 'taller mecánico'), 'mecánico trabajando taller mecánico');
});

test('una foto de Unsplash llega al brief con etiquetas y crédito', () => {
  const foto = fotoDeUnsplash({
    resultado: {
      id: 'DZpc4UY8ZtY',
      alt_description: 'Woman sitting by a window',
      urls: { raw: 'https://images.unsplash.com/photo-1' },
      user: { name: 'Kelly Sikkema', username: 'kellysikkema', links: { html: 'https://unsplash.com/@kellysikkema' } },
    },
    seccion: 'hero',
    etiqueta: 'hero',
    consulta: 'divorcios Bogotá',
  });
  assert.equal(foto.archivo, 'hero-dzpc4uy8zty.jpg');
  assert.equal(foto.alt, 'Woman sitting by a window');
  assert.equal(foto.seccion, 'hero');
  assert.ok(foto.etiquetas.includes('hero'));
  assert.ok(foto.etiquetas.includes('divorcios'));
  assert.equal(foto.credito.fotografo, 'Kelly Sikkema');
  assert.equal(foto.credito.origen, 'Unsplash');
  assert.equal(foto.credito.licencia, 'Unsplash License');
});

test('sin descripción no hay foto: el alt no se inventa', () => {
  const foto = fotoDeUnsplash({
    resultado: { id: 'x', alt_description: null, description: null, urls: { raw: 'https://x' }, user: {} },
    seccion: 'hero',
    etiqueta: 'hero',
    consulta: 'x',
  });
  assert.equal(foto, null);
});

test('si falta urls.raw tampoco entra', () => {
  const foto = fotoDeUnsplash({
    resultado: { id: 'x', alt_description: 'Algo', urls: {}, user: {} },
    seccion: 'hero',
    etiqueta: 'hero',
    consulta: 'x',
  });
  assert.equal(foto, null);
});

// --- descarga real contra un Unsplash falso -------------------------------

const imagen = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from('JFIF\0'),
  Buffer.alloc(4096, 7),
]);

const fetchFalso = (resultados) => async (url) => {
  if (String(url).startsWith('https://api.unsplash.com/')) {
    return { ok: true, status: 200, json: async () => ({ results: resultados }) };
  }
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'image/jpeg' },
    arrayBuffer: async () => imagen.buffer.slice(imagen.byteOffset, imagen.byteOffset + imagen.byteLength),
  };
};

const resultado = (id, alt) => ({
  id,
  alt_description: alt,
  urls: { raw: `https://images.unsplash.com/${id}` },
  user: { name: `Fotógrafo ${id}`, username: id, links: { html: `https://unsplash.com/@${id}` } },
});

test('las fotos se descargan a la biblioteca y se apuntan en el índice', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const cfg = { biblioteca, unsplash: 'clave' };

  let n = 0;
  const fetchImpl = async (url) => {
    if (String(url).startsWith('https://api.unsplash.com/')) {
      n += 1;
      return { ok: true, status: 200, json: async () => ({ results: [resultado(`id${n}`, `Descripción ${n}`)] }) };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'image/jpeg' },
      arrayBuffer: async () => imagen.buffer.slice(imagen.byteOffset, imagen.byteOffset + imagen.byteLength),
    };
  };

  const { fotos, descartes } = await conseguirFotos({ encargo, cfg, fetchImpl });

  assert.equal(fotos.length, 5, 'una por sección si hay resultados');
  assert.deepEqual(descartes, []);
  for (const foto of fotos) {
    assert.ok(fs.existsSync(path.join(biblioteca, foto.archivo)), foto.archivo);
  }
  const indice = JSON.parse(fs.readFileSync(path.join(biblioteca, 'indice.json'), 'utf8'));
  assert.equal(indice.length, 5);
  assert.ok(indice[0].etiquetas.length > 1);
  assert.ok(indice[0].credito.fotografo);
});

test('una misma foto no se repite en dos secciones', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const cfg = { biblioteca, unsplash: 'clave' };
  const { fotos } = await conseguirFotos({
    encargo,
    cfg,
    fetchImpl: fetchFalso([resultado('unica', 'Solo hay esta')]),
  });
  assert.equal(fotos.length, 1);
  assert.deepEqual([...new Set(fotos.map((f) => f.archivo))], ['hero-unica.jpg']);
});

test('si Unsplash falla en una sección se sigue con las demás', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const cfg = { biblioteca, unsplash: 'clave' };
  let llamadas = 0;
  const fetchImpl = async (url) => {
    llamadas += 1;
    if (llamadas === 2) throw new Error('429 de Unsplash');
    return fetchFalso([resultado(`id${llamadas}`, 'Algo con descripción')])(url);
  };
  const { fotos, descartes } = await conseguirFotos({ encargo, cfg, fetchImpl });
  assert.equal(fotos.length, 4);
  assert.ok(descartes.some((d) => /429/.test(d.motivo)));
});

test('si no hay ninguna foto utilizable se dice, no se publica sin fotos en silencio', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  await assert.rejects(
    () => conseguirFotos({ encargo, cfg: { biblioteca, unsplash: 'clave' }, fetchImpl: fetchFalso([]) }),
    /ninguna foto utilizable/
  );
});

test('sin clave de Unsplash no se intenta', async () => {
  await assert.rejects(
    () => conseguirFotos({ encargo, cfg: { biblioteca: os.tmpdir(), unsplash: null } }),
    /UNSPLASH_ACCESS_KEY/
  );
});

test('la foto que coincide con la consulta va primero', () => {
  const resultados = [
    { id: 'a', alt_description: 'a yellow family parking sign' },
    { id: 'b', alt_description: 'family hands holding each other' },
    { id: 'c', alt_description: 'a building' },
  ];
  const orden = ordenarPorRelevancia(resultados, pistasDe('family hands Bogotá'));
  assert.equal(orden[0].id, 'b');
  assert.equal(orden.at(-1).id, 'c');
});

test('las pistas ignoran palabras vacías y comparan por tallo', () => {
  const pistas = pistasDe('signing contract para empresas');
  assert.ok(pistas.includes('signi'));
  assert.ok(pistas.includes('contr'));
  assert.ok(!pistas.some((p) => p === 'para'));
});

test('sin coincidencias se conserva el orden original', () => {
  const resultados = [{ id: 'a', alt_description: 'x' }, { id: 'b', alt_description: 'y' }];
  assert.deepEqual(ordenarPorRelevancia(resultados, ['zzzz']).map((r) => r.id), ['a', 'b']);
});

test('soloRelevantes descarta lo que no tiene que ver si hay alternativa', () => {
  const resultados = [
    { id: 'edificio', alt_description: 'a city with tall buildings' },
    { id: 'manos', alt_description: 'family hands holding each other' },
  ];
  const pistas = pistasDe('family hands');
  assert.deepEqual(soloRelevantes(resultados, pistas).map((r) => r.id), ['manos']);
});

test('si nada coincide se conservan todos: mejor una foto que ninguna', () => {
  const resultados = [{ id: 'a', alt_description: 'algo' }];
  assert.equal(soloRelevantes(resultados, pistasDe('family hands')).length, 1);
});

// Un sector no puede disfrazarse de otro oficio ni colarse en mayúsculas: la
// consulta tiene que hablar del negocio que es.
test('cada sector conocido pide su propio oficio, no el del vecino', () => {
  const esperado = [
    ['panadería artesanal', /panadero/],
    ['cafetería', /barista/],
    ['restaurante', /cocinero/],
    ['clínica dental', /odontólog/],
    ['floristería', /florista/],
    ['taller mecánico', /mecánic/],
    ['despacho de abogados', /abogado/],
  ];
  for (const [tipo, oficio] of esperado) {
    const hero = planDeFotos({ negocio: { tipo, ciudad: 'Cali', pais: 'Colombia' } })[0];
    assert.match(hero.consulta, oficio, `${tipo}: «${hero.consulta}»`);
  }
});

test('el tipo de negocio se busca en minúsculas aunque el encargo venga en mayúsculas', () => {
  const plan = planDeFotos({ negocio: { tipo: 'TALLER MECÁNICO', ciudad: 'Medellín', pais: 'Colombia' } });
  for (const paso of plan) {
    // El nombre del lugar conserva su mayúscula; el sector, no.
    assert.ok(paso.consulta.includes('taller mecánico'), `«${paso.consulta}» no lleva el tipo en minúsculas`);
    assert.ok(!/TALLER/.test(paso.consulta), `«${paso.consulta}» lleva el sector en mayúsculas`);
  }
});

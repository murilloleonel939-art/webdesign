import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  construirPlan,
  conseguirFotos,
  elegirCandidata,
  esAltGenerico,
  fotoDeUnsplash,
  palabraEnAlt,
  planDeFotos,
  terminoCorto,
  validarConsulta,
} from '../lib/fotos.mjs';

const encargo = {
  negocio: { nombre: 'Berrocal & Sierra', tipo: 'despacho de abogados', ciudad: 'Bogotá', pais: 'Colombia' },
  areas: [{ titulo: 'divorcios' }, { titulo: 'derecho comercial' }],
};

const taller = {
  negocio: { nombre: 'Taller Los Pinos', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
  areas: [{ titulo: 'Mantenimiento' }, { titulo: 'Diagnóstico' }],
};

const SECTORES = [
  {
    negocio: { nombre: 'Taller Los Pinos', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
    oficio: /mecánic/,
  },
  {
    negocio: { nombre: 'Floristería La Rosa', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
    oficio: /florista/,
  },
  {
    negocio: { nombre: 'Clínica Dental Sur', tipo: 'clínica dental', ciudad: 'Cali', pais: 'Colombia' },
    oficio: /odontólog|dental/,
  },
];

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
});

test('terminoCorto corta en coma y paréntesis', () => {
  assert.equal(terminoCorto('uno, dos'), 'uno');
  assert.equal(terminoCorto('(a) b'), '');
  assert.equal(terminoCorto('  cuatro   palabras  aquí  '), 'cuatro palabras aquí');
  assert.equal(terminoCorto('muchas palabras de sobra aquí', 2), 'muchas palabras');
});

test('cada sección lleva tres consultas, y el lugar una cuarta de detalle', () => {
  for (const { negocio } of SECTORES) {
    for (const paso of planDeFotos({ negocio })) {
      // La fachada suma una reserva con el detalle del oficio: los carteles en
      // inglés descartan casi toda foto de local de banco (ver F).
      const esperadas = paso.seccion === 'ciudad' ? 4 : 3;
      assert.equal(paso.cadena.length, esperadas, `${negocio.tipo}/${paso.seccion}: la cadena no tiene ${esperadas} consultas`);
      assert.equal(paso.cadena[0], paso.consulta, `${negocio.tipo}/${paso.seccion}: la primera de la cadena es la consulta`);
      assert.equal(new Set(paso.cadena).size, esperadas, `${negocio.tipo}/${paso.seccion}: la cadena repite consultas`);
    }
  }
});

// Conceptos que devuelven foto de catálogo, del sector que sea. Ninguno puede
// volver a aparecer en una consulta del plan, ni en la cadena de respaldo.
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

test('tres sectores: ninguna consulta de la cadena pide un concepto de estilo de vida', () => {
  for (const { negocio } of SECTORES) {
    for (const paso of planDeFotos({ negocio })) {
      for (const consulta of paso.cadena) {
        const texto = consulta.toLowerCase();
        for (const generico of DE_ESTILO_DE_VIDA) {
          assert.ok(
            !texto.includes(generico),
            `${negocio.tipo}/${paso.seccion}: «${consulta}» pide «${generico}», que trae foto de banco de imágenes`
          );
        }
      }
    }
  }
});

// La consulta que se midió contra Unsplash y devolvió cero resultados. El
// defecto era pegar el tipo de negocio detrás del oficio: Unsplash deja de
// encontrarlo. La consulta tiene que ser corta y del oficio, a secas.
test('tres sectores: ninguna consulta lleva pegado el tipo de negocio', () => {
  for (const { negocio } of SECTORES) {
    for (const paso of planDeFotos({ negocio })) {
      for (const consulta of paso.cadena) {
        assert.ok(
          !consulta.toLowerCase().includes(negocio.tipo.toLowerCase()),
          `${negocio.tipo}/${paso.seccion}: «${consulta}» vuelve a pegar el tipo de negocio`
        );
      }
    }
  }
});

test('tres sectores: cada consulta pide lo que esa sección necesita del oficio', () => {
  for (const { negocio, oficio } of SECTORES) {
    const plan = planDeFotos({ negocio });
    assert.match(plan[0].consulta, oficio, `${negocio.tipo}: el hero no pide el oficio`);
    assert.ok(
      plan[3].consulta.split(' ').length >= 2,
      `${negocio.tipo}: el proceso pide «${plan[3].consulta}», demasiado vago`
    );
  }
});

test('el taller mecánico pide «mecánico trabajando», sin el sector detrás', () => {
  const plan = planDeFotos(taller);
  assert.equal(plan[0].consulta, 'mecánico trabajando');
  assert.match(plan[3].consulta, /reparación/);
  assert.match(plan[1].consulta, /equipo/);
  assert.doesNotMatch(plan[1].consulta, /manos/);
});

test('la foto del lugar pide el local del oficio, no una postal de la ciudad', () => {
  const plan = planDeFotos(taller);
  const ciudad = plan.find((p) => p.seccion === 'ciudad');
  assert.doesNotMatch(ciudad.consulta, /Medellín/i);
  assert.doesNotMatch(ciudad.consulta, /Colombia/i);
  assert.match(ciudad.cadena.join(' '), /taller|repair|garage|shop/i);
});

test('todas las consultas van en minúsculas aunque el encargo venga en mayúsculas', () => {
  const plan = planDeFotos({ negocio: { tipo: 'TALLER MECÁNICO', ciudad: 'Medellín', pais: 'Colombia' } });
  for (const paso of plan) {
    for (const consulta of paso.cadena) assert.equal(consulta, consulta.toLowerCase(), consulta);
  }
});

// Un plan que vuelve a pegar el sector, o que pide un concepto de catálogo, es
// un error de programación: revienta aquí, no tres semanas después mirando la
// página publicada.
test('pegar el tipo de negocio en la consulta es un error de programación', () => {
  assert.throws(
    () =>
      construirPlan({
        sector: 'taller mecánico',
        ciudad: 'Medellín',
        oficio: {
          palabras: ['mechanic'],
          secciones: {
            hero: ['mecánico trabajando taller mecánico', 'mechanic car repair', 'auto repair garage'],
            familia: ['mecánico equipo', 'mechanic team', 'garage team'],
            comercial: ['entrega carro cliente', 'car keys customer', 'car handover'],
            proceso: ['reparación carro', 'mechanic car repair', 'car engine repair'],
            ciudad: ['taller mecánico fachada', 'auto repair garage', 'garage front'],
          },
        },
      }),
    /error de programación/i
  );
});

test('validarConsulta acepta el oficio a secas y rechaza el sector pegado', () => {
  assert.equal(validarConsulta('mecánico trabajando', 'taller mecánico'), 'mecánico trabajando');
  assert.throws(() => validarConsulta('mecánico trabajando taller mecánico', 'taller mecánico'), /error de programación/i);
  assert.throws(() => validarConsulta('family hands', 'taller mecánico'), /error de programación/i);
});

// Un sector de una sola palabra puede ser parte del oficio: la consulta del
// abogado y la del barista la llevan dentro y no son el defecto.
test('un sector de una palabra que ya está en el oficio no dispara el rechazo', () => {
  assert.equal(validarConsulta('abogado trabajando', 'abogado'), 'abogado trabajando');
  assert.equal(validarConsulta('barista preparando café', 'café'), 'barista preparando café');
  const plan = planDeFotos({ negocio: { tipo: 'abogado', ciudad: 'Cali' } });
  assert.equal(plan.length, 5);
});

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

// --- el filtro: la foto entra por su alt, no por llegar primero --------------

test('palabraEnAlt compara por palabra entera, no por trozo', () => {
  assert.equal(palabraEnAlt('A mechanic in a grey uniform', ['mechanic']), true);
  assert.equal(palabraEnAlt('Mechanics working on cars', ['mechanic', 'car']), true);
  assert.equal(palabraEnAlt('a carpet in a room', ['car']), false);
  assert.equal(palabraEnAlt('a scarce landscape', ['car']), false);
  assert.equal(palabraEnAlt('repairing a car engine', ['repair']), true);
});

test('esAltGenerico rechaza ciudad, paisaje, siluetas y manos anónimas', () => {
  assert.equal(esAltGenerico('a city with tall buildings'), true);
  assert.equal(esAltGenerico('a sunset over the mountains'), true);
  assert.equal(esAltGenerico('a mountain landscape with a forest'), true);
  assert.equal(esAltGenerico('silhouettes of people at sunset'), true);
  assert.equal(esAltGenerico('Hands with grease working on a car engine'), true);
  assert.equal(esAltGenerico('A mechanic in a grey uniform inspecting the engine of a car'), false);
  assert.equal(esAltGenerico('A man\'s hands repairing a car engine'), false);
});

test('elegirCandidata prefiere la foto que nombra el oficio y la persona', () => {
  const resultados = [
    resultado('postal', 'a city with mountains in the background'),
    resultado('motor', 'gray and black engine'),
    resultado('mecanico', 'A mechanic in a grey uniform inspecting the engine of a car'),
  ];
  const elegida = elegirCandidata(resultados, { palabras: ['mechanic', 'engine', 'car', 'garage'] });
  assert.equal(elegida.id, 'mecanico');
});

test('elegirCandidata no devuelve nada si ningún alt nombra el oficio', () => {
  const resultados = [
    resultado('uno', 'a group of people standing next to each other'),
    resultado('dos', 'a green cabinet filled with lots of tools'),
  ];
  assert.equal(elegirCandidata(resultados, { palabras: ['mechanic', 'engine', 'car', 'garage'] }), null);
});

test('elegirCandidata salta las fotos ya usadas en otra sección', () => {
  const resultados = [
    resultado('repetida', 'A mechanic inspecting a car engine'),
    resultado('nueva', 'A mechanic working under a lifted car'),
  ];
  const elegida = elegirCandidata(resultados, { palabras: ['mechanic'], usados: new Set(['repetida']) });
  assert.equal(elegida.id, 'nueva');
});

// El soldador en su taller nombra el oficio (workshop) y no es una postal, pero
// no es el mecánico de este negocio ni enseña una cara: en la sección que pide
// persona no entra, y manda la siguiente consulta de la cadena.
test('en las secciones con persona, una foto sin cara no entra aunque nombre el oficio', () => {
  const soldador = resultado('soldador', 'A welder wearing a face shield working on metal in a workshop');
  const mecanico = resultado('mecanico', 'A mechanic in a grey uniform inspecting the engine of a car');
  const palabras = ['mechanic', 'workshop', 'engine', 'car'];
  // Sin el requisito, el soldador sirve (nombra el oficio: workshop).
  assert.equal(elegirCandidata([soldador], { palabras }).id, 'soldador');
  // Con el requisito, no: no hay una cara en su alt, y manda la cadena.
  assert.equal(elegirCandidata([soldador], { palabras, persona: true }), null);
  // Con las dos delante gana el mecánico, con o sin requisito.
  assert.equal(elegirCandidata([soldador, mecanico], { palabras }).id, 'mecanico');
  assert.equal(elegirCandidata([soldador, mecanico], { palabras, persona: true }).id, 'mecanico');
});

test('el plan pide persona en hero, confianza y atención, y no en el proceso ni el local', () => {
  const plan = planDeFotos(taller);
  const pedir = Object.fromEntries(plan.map((p) => [p.seccion, p.persona]));
  assert.deepEqual(pedir, { hero: true, familia: true, comercial: true, proceso: false, ciudad: false });
});

test('en la sección del lugar manda la fachada del local, no el empleado trabajando', () => {
  const resultados = [
    resultado('pulidor', 'A person polishes a dark car with an electric polisher'),
    // Una fachada sin cartel en inglés: la que cita el rótulo («OPEN») se
    // descarta antes de llegar aquí, ver F.
    resultado('fachada', 'Cars parked outside an auto shop on a sunny day'),
  ];
  const palabras = ['mechanic', 'car', 'auto', 'shop'];
  assert.equal(elegirCandidata(resultados, { palabras, preferir: 'lugar' }).id, 'fachada');
  assert.equal(elegirCandidata(resultados, { palabras }).id, 'pulidor');
});

// «ramo flores cliente» devolvió novias con ramo; lo que enseña el trato es el
// alt con cliente dentro, y eso es lo que la sección comercial tiene que preferir.
test('en la sección comercial gana la foto donde se atiende a alguien', () => {
  const resultados = [
    resultado('escaparate', 'A flower shop with flowers displayed outside'),
    resultado('atencion', 'Florist assisting customers with flowers'),
  ];
  const palabras = ['florist', 'flower', 'bouquet', 'shop'];
  // El escaparate nombra más palabras del oficio, pero el trato con el cliente
  // no está en su alt: en la sección comercial manda la atención.
  assert.equal(elegirCandidata(resultados, { palabras, preferir: 'lugar' }).id, 'escaparate');
  assert.equal(elegirCandidata(resultados, { palabras, preferir: 'cliente' }).id, 'atencion');
});

test('el plan dice cómo se juzga cada sección', () => {
  const plan = planDeFotos(taller);
  assert.deepEqual(
    plan.map((p) => p.preferir),
    ['persona', 'persona', 'cliente', 'persona', 'lugar']
  );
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

// --- contra un Unsplash falso, sin red -------------------------------------

const imagen = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from('JFIF\0'),
  Buffer.alloc(4096, 7),
]);

const resultado = (id, alt) => ({
  id,
  alt_description: alt,
  urls: { raw: `https://images.unsplash.com/${id}` },
  user: { name: `Fotógrafo ${id}`, username: id, links: { html: `https://unsplash.com/@${id}` } },
});

const respuestaImagen = {
  ok: true,
  status: 200,
  headers: { get: () => 'image/jpeg' },
  arrayBuffer: async () => imagen.buffer.slice(imagen.byteOffset, imagen.byteOffset + imagen.byteLength),
};

// Unsplash falso que responde por consulta: así se prueba qué pasa cuando la
// primera consulta no trae nada y hay que bajar a la siguiente.
function unsplashFalso(mapa) {
  const consultas = [];
  const fetchImpl = async (url) => {
    if (String(url).startsWith('https://api.unsplash.com/')) {
      const pedida = new URL(String(url)).searchParams.get('query');
      consultas.push(pedida);
      const resultados = mapa[pedida];
      if (resultados instanceof Error) throw resultados;
      if (!resultados) return { ok: true, status: 200, json: async () => ({ results: [] }) };
      return { ok: true, status: 200, json: async () => ({ results: resultados }) };
    }
    return respuestaImagen;
  };
  return { fetchImpl, consultas };
}

const conAlts = (id, alts) => alts.map((alt, i) => resultado(`${id}${i}`, alt));

test('las fotos se descargan a la biblioteca y se apuntan en el índice', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const cfg = { biblioteca, unsplash: 'clave' };
  const plan = planDeFotos(encargo);
  const mapa = {};
  for (const paso of plan) mapa[paso.consulta] = conAlts(paso.seccion, [`A lawyer reviewing documents ${paso.seccion}`]);

  const { fotos, descartes } = await conseguirFotos({ encargo, cfg, fetchImpl: unsplashFalso(mapa).fetchImpl });

  assert.equal(fotos.length, 5, 'una por sección si hay resultados');
  assert.deepEqual(descartes, []);
  for (const foto of fotos) assert.ok(fs.existsSync(path.join(biblioteca, foto.archivo)), foto.archivo);
  const indice = JSON.parse(fs.readFileSync(path.join(biblioteca, 'indice.json'), 'utf8'));
  assert.equal(indice.length, 5);
  assert.ok(indice[0].etiquetas.length > 1);
  assert.ok(indice[0].credito.fotografo);
});

test('una misma foto no se repite en dos secciones', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const cfg = { biblioteca, unsplash: 'clave' };
  const unica = [resultado('unica', 'A lawyer with a contract')];
  const { fotos } = await conseguirFotos({
    encargo,
    cfg,
    fetchImpl: unsplashFalso({ 'abogado trabajando': unica }).fetchImpl,
  });
  assert.equal(fotos.length, 1);
  assert.deepEqual([...new Set(fotos.map((f) => f.archivo))], ['hero-unica.jpg']);
});

test('si la primera consulta no devuelve nada, se prueba la siguiente de la cadena', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const plan = planDeFotos(taller);
  const mapa = {};
  // La consulta del oficio vuelve vacía; la ancha trae dos fotos que sí sirven
  // (hero y proceso comparten la ancha: cada uno se queda con una distinta).
  for (const paso of plan) {
    mapa[paso.cadena[1]] = [
      resultado(`ancha-${paso.seccion}`, 'A mechanic working under a lifted car'),
      resultado(`ancha-${paso.seccion}-b`, 'A mechanic inspecting a car engine in a workshop'),
    ];
  }

  const { fotos, plan: planFinal, descartes } = await conseguirFotos({
    encargo: taller,
    cfg: { biblioteca, unsplash: 'clave' },
    fetchImpl: unsplashFalso(mapa).fetchImpl,
  });

  assert.equal(fotos.length, 5, 'la cadena de respaldo deja la página con foto en todas las secciones');
  for (const paso of planFinal) {
    assert.equal(paso.ganadora, paso.cadena[1], `${paso.seccion}: ganó «${paso.ganadora}»`);
    assert.deepEqual(paso.intentos.map((i) => i.consulta), [paso.cadena[0]], `${paso.seccion}: no consta el fallo`);
    assert.equal(paso.intentos[0].resultados, 0);
  }
  assert.equal(descartes.length, 0, 'ninguna sección se quedó sin foto');
});

test('un alt que no nombra el oficio no entra: se baja a la consulta de reserva', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const plan = planDeFotos(taller);
  const hero = plan[0];
  const mapa = {
    [hero.cadena[0]]: [resultado('a', 'a group of people standing next to each other')],
    [hero.cadena[1]]: [resultado('b', 'a city with mountains in the background')],
    [hero.cadena[2]]: [resultado('c', 'Mechanics working on cars in a bright, spacious workshop')],
    [plan[1].cadena[0]]: [resultado('d', 'A mechanic standing next to a toolbox')],
    [plan[2].cadena[0]]: [resultado('e', 'A mechanic handing car keys to a customer')],
    [plan[3].cadena[0]]: [resultado('f', 'A mechanic rebuilding a car engine')],
    [plan[4].cadena[0]]: [resultado('g', 'Cars parked outside an auto shop on a sunny day')],
  };
  const falso = unsplashFalso(mapa);
  const { fotos, plan: planFinal, descartes } = await conseguirFotos({
    encargo: taller,
    cfg: { biblioteca, unsplash: 'clave' },
    fetchImpl: falso.fetchImpl,
  });

  assert.equal(fotos.length, 5);
  const pasoHero = planFinal.find((p) => p.seccion === 'hero');
  assert.equal(pasoHero.ganadora, hero.cadena[2], 'ganó la reserva, no la postal de la ciudad');
  assert.deepEqual(pasoHero.intentos.map((i) => i.consulta), [hero.cadena[0], hero.cadena[1]]);
  assert.deepEqual(descartes, []);
  assert.ok(fotos.some((f) => f.alt.includes('Mechanics working on cars')));
});

test('una sección solo se queda sin foto si fallan las tres consultas', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const plan = planDeFotos(taller);
  const mapa = {};
  // Todas las secciones menos el proceso encuentran foto.
  for (const paso of plan) {
    if (paso.seccion !== 'proceso') mapa[paso.cadena[0]] = conAlts(paso.seccion, ['A mechanic overhauling a car']);
  }
  const { fotos, plan: planFinal, descartes } = await conseguirFotos({
    encargo: taller,
    cfg: { biblioteca, unsplash: 'clave' },
    fetchImpl: unsplashFalso(mapa).fetchImpl,
  });

  assert.equal(fotos.length, 4);
  const proceso = planFinal.find((p) => p.seccion === 'proceso');
  assert.equal(proceso.ganadora, null);
  assert.equal(proceso.intentos.length, 3, 'constan los tres intentos');
  assert.ok(descartes.some((d) => d.seccion === 'proceso'));
});

test('si Unsplash falla en una sección se sigue con las demás', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const cfg = { biblioteca, unsplash: 'clave' };
  const plan = planDeFotos(encargo);
  let llamadas = 0;
  const fetchImpl = async (url) => {
    if (!String(url).startsWith('https://api.unsplash.com/')) return respuestaImagen;
    llamadas += 1;
    if (llamadas === 2) throw new Error('429 de Unsplash');
    return { ok: true, status: 200, json: async () => ({ results: [resultado(`id${llamadas}`, 'A lawyer with a contract')] }) };
  };
  const { fotos, descartes } = await conseguirFotos({ encargo, cfg, fetchImpl });
  assert.equal(fotos.length, plan.length - 1);
  assert.ok(descartes.some((d) => /429/.test(d.motivo)));
});

test('si no hay ninguna foto utilizable se dice, no se publica sin fotos en silencio', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  await assert.rejects(
    () => conseguirFotos({ encargo, cfg: { biblioteca, unsplash: 'clave' }, fetchImpl: unsplashFalso({}).fetchImpl }),
    /ninguna foto utilizable/
  );
});

test('sin clave de Unsplash no se intenta', async () => {
  await assert.rejects(
    () => conseguirFotos({ encargo, cfg: { biblioteca: os.tmpdir(), unsplash: null } }),
    /UNSPLASH_ACCESS_KEY/
  );
});

// --- el consumo: tope por obra y reutilización ------------------------------

test('la misma consulta no se pide dos veces en la misma obra', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const plan = planDeFotos(taller);
  // La consulta del oficio trae una foto inservible; la ancha, que hero y
  // proceso comparten, se pide una sola vez y sirve a los dos.
  const mapa = {};
  for (const paso of plan) {
    mapa[paso.cadena[0]] = [resultado(`mala-${paso.seccion}`, 'a group of people standing next to each other')];
    mapa[paso.cadena[1]] = [
      resultado(`ancha-${paso.seccion}`, 'A mechanic working under a lifted car'),
      resultado(`ancha-${paso.seccion}-b`, 'A mechanic rebuilding a car engine'),
    ];
  }
  // Hero y proceso comparten la misma consulta ancha: cinco candidatas para los
  // dos, y la consulta se pide una sola vez.
  mapa[plan[0].cadena[1]] = [
    resultado('ancha1', 'A mechanic working under a lifted car'),
    resultado('ancha2', 'A mechanic rebuilding a car engine'),
    resultado('ancha3', 'Mechanics fixing a car in a workshop'),
    resultado('ancha4', 'A mechanic inspecting a car engine'),
    resultado('ancha5', 'A mechanic with a wrench fixing an engine'),
  ];
  const falso = unsplashFalso(mapa);
  const { fotos } = await conseguirFotos({ encargo: taller, cfg: { biblioteca, unsplash: 'clave' }, fetchImpl: falso.fetchImpl });
  assert.equal(fotos.length, 5);
  const repetidas = falso.consultas.filter((c, i) => falso.consultas.indexOf(c) !== i);
  assert.deepEqual(repetidas, [], 'hay consultas pedidas dos veces a Unsplash');
  // Cinco consultas del oficio más cuatro anchas: la quinta es la de hero, que
  // proceso reutiliza en vez de pedirla otra vez.
  assert.equal(falso.consultas.length, 9, `se hicieron ${falso.consultas.length} peticiones para una obra`);
});

test('una obra no hace más peticiones que el tope, y lo dice en el plan', async () => {
  const biblioteca = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-biblioteca-'));
  const plan = planDeFotos(taller);
  const falso = unsplashFalso({
    [plan[0].cadena[0]]: [resultado('a', 'A mechanic working under a lifted car')],
    [plan[1].cadena[0]]: [resultado('b', 'A mechanic rebuilding an engine')],
  });
  const { plan: planFinal } = await conseguirFotos({
    encargo: taller,
    cfg: { biblioteca, unsplash: 'clave' },
    fetchImpl: falso.fetchImpl,
    maxConsultas: 2,
  });
  assert.equal(falso.consultas.length, 2, `se hicieron ${falso.consultas.length} peticiones con tope 2`);
  const frenadas = planFinal.flatMap((p) => p.intentos).filter((i) => /tope/i.test(i.motivo));
  assert.ok(frenadas.length > 0, 'el plan no registra las consultas que no se llegaron a hacer');
});

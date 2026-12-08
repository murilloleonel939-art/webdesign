// La búsqueda y la elección salen del encargo, no del sector.
//
// El fallo que se fija aquí, medido en producción con la obra
// `floristeria-en-chapinero`: el cliente pidió una landing y se le replicaron
// tres catálogos de tienda (daflores, floresdomicilio) porque la búsqueda solo
// miraba el sector y la nota técnica. Lo que se comprueba:
//
//   · las consultas llevan la intención que el cliente dijo («landing», «una
//     sola página», «sin menú») además del sector y la ciudad;
//   · un encargo de landing descarta las candidatas que son tienda, con el
//     motivo y el número escritos;
//   · un encargo de tienda sí las admite;
//   · una candidata desactualizada (copyright viejo, sin meta viewport, tablas
//     de maquetación) se descarta y se dice por qué;
//   · con tono sobrio ordena primero la referencia sobria y con tono con_fuerza
//     la saturada;
//   · todo es determinista y sin modelo: mismas entradas, mismo resultado.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { consultasDe } from '../lib/descubrir.mjs';
import { coincidenciaDeTono, inspeccionarHtml, veredictoDeInspeccion } from '../lib/inspeccion.mjs';
import { pedidoDe } from '../lib/pedido.mjs';
import { crearAlmacen } from '../lib/sesiones.mjs';
import { ejecutarTrabajo, referenciasParaReplicar, trabajoNuevo } from '../lib/trabajo.mjs';

const ANIO = new Date().getFullYear();

// --- fixtures de página ------------------------------------------------------
//
// Tres HTML escritos a mano con lo que de verdad se puede medir: el texto de
// compra, los precios, los enlaces a fichas, el año del pie, el meta viewport y
// la maquetación. Nada de red y nada de navegador.

const cabecera = ({ viewport = true, extra = '' } = {}) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8">` +
  (viewport ? '<meta name="viewport" content="width=device-width, initial-scale=1">' : '') +
  `<style>${extra}</style></head><body>`;

const TARJETA = (i, precio) => `
  <article class="producto">
    <img src="ramo-${i}.jpg" alt="Ramo ${i}">
    <h3 class="producto-titulo">Ramo número ${i}</h3>
    <span class="producto-precio">$ ${precio}</span>
    <button class="boton">Añadir al carrito</button>
    <a href="/producto/ramo-${i}">Ver producto</a>
  </article>`;

// Catálogo de tienda: 30 tarjetas con precio, carrito y ficha de producto.
export const HTML_TIENDA =
  cabecera({ extra: 'body{margin:0}.producto{display:grid}' }) +
  '<header><nav><a href="/">Inicio</a><a href="/tienda/">Tienda</a></nav></header>' +
  '<main><h1>Flores a domicilio en Bogotá</h1>' +
  '<section class="rejilla">' +
  Array.from({ length: 30 }, (_, i) => TARJETA(i + 1, '179.900')).join('') +
  '</section></main>' +
  `<footer><p>© ${ANIO} Flores Ejemplo. Todos los derechos reservados.</p></footer></body></html>`;

// Landing de un taller de barrio: sin precios, sin carrito, sobria.
export const HTML_LANDING =
  cabecera({ extra: 'h1{font-size:34px}body{color:#222222;background:#f7f7f5}' }) +
  '<header><nav><a href="/">Inicio</a><a href="#contacto">Contacto</a></nav></header>' +
  '<main><h1>Arreglos florales para tu casa</h1>' +
  '<p>Trabajamos por encargo, con flores de la semana y entrega en el barrio.</p>' +
  '<section><h2>Qué hacemos</h2><p>Ramos por encargo y flores para eventos.</p></section>' +
  '<section><h2>Cómo trabajamos</h2><p>Se elige la flor, se arma el ramo y se entrega el mismo día.</p></section>' +
  '</main>' +
  `<footer><p>© ${ANIO} Floristería de barrio</p></footer></body></html>`;

// Viva por dentro, muerta por fuera: año viejo y sin viewport.
export const HTML_VIEJA = (extra = {}) =>
  cabecera({ viewport: extra.viewport !== false, extra: 'body{margin:0}' }) +
  '<main><h1>Floristería</h1><p>Ramos y arreglos.</p></main>' +
  `<footer><p>© ${extra.anio ?? ANIO} Floristería Antigua</p></footer></body></html>`;

// Maquetada con tablas y sin una sola línea de CSS moderna.
export const HTML_TABLAS =
  cabecera({ extra: '' }).replace('<style></style>', '') +
  '<table width="900"><tr><td><h1>Floristería de toda la vida</h1>' +
  '<p>Ramos, coronas y arreglos.</p></td></tr></table></body></html>';

// --- 1. lo que el cliente pidió ---------------------------------------------

const encargoFloristeria = {
  negocio: {
    nombre: 'Floristería Chapinera',
    tipo: 'floristería',
    ciudad: 'Bogotá',
    pais: 'Colombia',
    zona: 'Chapinero',
    alcance: 'local',
  },
  areas: [{ id: 'ramos', titulo: 'ramos por encargo' }],
  vende_a: 'personas',
  tono: { valor: 'sobrio', origen: 'dicho' },
};

const MENSAJE_FLORISTERIA =
  'quiero una landing page para mi floristería en Bogotá, en Chapinero. ' +
  'Hacemos ramos por encargo y flores para eventos.';

test('un encargo de landing se lee como landing', () => {
  const pedido = pedidoDe(encargoFloristeria, [{ rol: 'cliente', texto: MENSAJE_FLORISTERIA }]);
  assert.equal(pedido.clase, 'landing');
  assert.equal(pedido.señales.landing, true);
  assert.equal(pedido.señales.tienda, false);
});

test('«una sola página» y «sin menú» también son landing', () => {
  for (const dicho of [
    'quiero una sola página para el taller',
    'algo sencillo, sin menú, una página y ya',
    'una página única con lo importante',
  ]) {
    assert.equal(pedidoDe(encargoFloristeria, [{ rol: 'cliente', texto: dicho }]).clase, 'landing', dicho);
  }
});

test('si pide tienda online, el encargo es de tienda', () => {
  const pedido = pedidoDe(encargoFloristeria, [
    { rol: 'cliente', texto: 'quiero una tienda online para vender ramos con carrito de compras' },
  ]);
  assert.equal(pedido.clase, 'tienda');
});

test('sin intención dicha el encargo es un sitio normal', () => {
  const pedido = pedidoDe(encargoFloristeria, [{ rol: 'cliente', texto: 'necesito la web de la floristería' }]);
  assert.equal(pedido.clase, 'sitio');
});

test('las consultas de una landing nombran lo que el cliente pidió', () => {
  const pedido = pedidoDe(encargoFloristeria, [{ rol: 'cliente', texto: MENSAJE_FLORISTERIA }]);
  const consultas = consultasDe(encargoFloristeria, { pedido }).map((c) => c.q);

  assert.ok(consultas.includes('floristería Bogotá página web'), consultas.join(' | '));
  assert.ok(consultas.includes('floristería Chapinero landing'), consultas.join(' | '));
  assert.ok(consultas.includes('floristería diseño web'), consultas.join(' | '));
  // Y sigue buscando lo del sector: la intención no borra el encargo.
  assert.ok(consultas.some((q) => q.startsWith('ramos por encargo')));
});

test('las consultas de una tienda buscan tiendas', () => {
  const pedido = pedidoDe(encargoFloristeria, [
    { rol: 'cliente', texto: 'quiero una tienda online para vender ramos' },
  ]);
  const consultas = consultasDe(encargoFloristeria, { pedido }).map((c) => c.q);
  assert.ok(consultas.includes('floristería Bogotá tienda online'), consultas.join(' | '));
  assert.ok(consultas.includes('floristería Bogotá catálogo'), consultas.join(' | '));
});

test('sin pedido, las consultas de siempre no cambian', () => {
  const sinPedido = consultasDe(encargoFloristeria).map((c) => c.etiqueta);
  assert.deepEqual(sinPedido, ['ramos por encargo', 'general', 'referentes', 'portafolio', 'estudio']);
});

// --- 2. medir la candidata ---------------------------------------------------

test('un catálogo de tienda se reconoce por sus señales', () => {
  const i = inspeccionarHtml(HTML_TIENDA, { url: 'https://tienda.com', anioActual: ANIO });
  assert.equal(i.ok, true);
  assert.equal(i.tienda.esTienda, true);
  assert.ok(i.tienda.textosDeCompra.some((t) => /carrito/i.test(t)), JSON.stringify(i.tienda));
  assert.ok(i.tienda.precios > 8, `precios ${i.tienda.precios}`);
  assert.ok(i.tienda.enlacesProducto > 12, `enlaces ${i.tienda.enlacesProducto}`);
  assert.equal(i.vigencia.viewport, true);
  assert.equal(i.vigencia.desactualizada, false);
});

test('una landing de barrio no se confunde con una tienda', () => {
  const i = inspeccionarHtml(HTML_LANDING, { url: 'https://barrio.com', anioActual: ANIO });
  assert.equal(i.tienda.esTienda, false);
  assert.deepEqual(i.tienda.textosDeCompra, []);
  assert.equal(i.tienda.precios, 0);
  assert.equal(i.vigencia.desactualizada, false);
});

test('una candidata con copyright viejo o sin viewport está desactualizada', () => {
  assert.equal(
    inspeccionarHtml(HTML_VIEJA({ anio: 2020 }), { anioActual: ANIO }).vigencia.desactualizada,
    true,
    'el año 2020 no la descarta'
  );
  assert.equal(
    inspeccionarHtml(HTML_VIEJA(), { anioActual: ANIO }).vigencia.desactualizada,
    false,
    'la del año en curso no tiene por qué estar desactualizada'
  );
  assert.equal(
    inspeccionarHtml(HTML_VIEJA({ viewport: false }), { anioActual: ANIO }).vigencia.viewport,
    false
  );
  assert.equal(
    inspeccionarHtml(HTML_VIEJA({ viewport: false }), { anioActual: ANIO }).vigencia.desactualizada,
    true,
    'sin meta viewport no se replica'
  );
  assert.equal(
    inspeccionarHtml(HTML_TABLAS, { anioActual: ANIO }).vigencia.desactualizada,
    true,
    'tablas de maquetación y cero CSS moderno'
  );
});

// --- 3. el descarte, con motivo y número ------------------------------------

const veredicto = (html, pedido) =>
  veredictoDeInspeccion(inspeccionarHtml(html, { anioActual: ANIO }), { pedido });

const PEDIDO_LANDING = { clase: 'landing' };
const PEDIDO_TIENDA = { clase: 'tienda' };

test('para una landing, la tienda se descarta con motivo y número', () => {
  const v = veredicto(HTML_TIENDA, PEDIDO_LANDING);
  assert.equal(v.descartar, true);
  assert.match(v.motivo, /tienda/i);
  assert.ok(typeof v.numero === 'number' && v.numero > 0, `falta el número: ${JSON.stringify(v)}`);
  assert.ok(v.motivo.includes(String(v.numero)), `el motivo no lleva el número: ${v.motivo}`);
});

test('para una tienda, la tienda se admite', () => {
  assert.equal(veredicto(HTML_TIENDA, PEDIDO_TIENDA).descartar, false);
});

test('la landing de barrio no se descarta con un encargo de landing', () => {
  assert.equal(veredicto(HTML_LANDING, PEDIDO_LANDING).descartar, false);
});

test('la desactualizada se descarta y el motivo dice por qué', () => {
  const vieja = veredicto(HTML_VIEJA({ anio: 2020 }), PEDIDO_LANDING);
  assert.equal(vieja.descartar, true);
  assert.match(vieja.motivo, /2020/);
  assert.equal(vieja.numero, 2020);

  const sinViewport = veredicto(HTML_VIEJA({ viewport: false }), PEDIDO_LANDING);
  assert.equal(sinViewport.descartar, true);
  assert.match(sinViewport.motivo, /viewport/i);

  const tablas = veredicto(HTML_TABLAS, PEDIDO_LANDING);
  assert.equal(tablas.descartar, true);
  assert.match(tablas.motivo, /tabla/i);
});

test('una candidata que no se pudo inspeccionar no se descarta', () => {
  const v = veredictoDeInspeccion({ ok: false, error: 'sin red' }, { pedido: PEDIDO_LANDING });
  assert.equal(v.descartar, false);
  assert.equal(v.motivo, null);
});

// --- 4. el orden por tono ----------------------------------------------------

const SOBRIA = inspeccionarHtml(
  cabecera({ extra: 'h1{font-size:32px}body{color:#333333;background:#f6f6f4}.x{color:#8a8a86}' }) +
    '<main><h1>Flores de la semana</h1><p>Ramos por encargo, sin ruido.</p></main></body></html>',
  { anioActual: ANIO }
);

const SATURADA = inspeccionarHtml(
  cabecera({
    extra:
      'h1{font-size:96px}body{background:#ff0066}.a{color:#ffdd00}.b{color:#00ff88}.c{color:#ff2200}' +
      'img{display:block}',
  }) +
    '<main><h1>¡FLORES YA!</h1>' +
    '<img src="a.jpg" alt="a"><img src="b.jpg" alt="b"><img src="c.jpg" alt="c"><img src="d.jpg" alt="d">' +
    '<img src="e.jpg" alt="e"><img src="f.jpg" alt="f"><img src="g.jpg" alt="g"><img src="h.jpg" alt="h">' +
    '<p>Ramos.</p></main></body></html>',
  { anioActual: ANIO }
);

const mediciones = [
  { url: 'https://sobria.com/', ok: true, nota: 7.4 },
  { url: 'https://saturada.com/', ok: true, nota: 7.6 },
];

test('la coincidencia de tono distingue la sobria de la saturada', () => {
  assert.ok(SOBRIA.tono.valor < SATURADA.tono.valor, `${SOBRIA.tono.valor} vs ${SATURADA.tono.valor}`);
  assert.ok(coincidenciaDeTono(SOBRIA, 'sobrio') > coincidenciaDeTono(SATURADA, 'sobrio'));
  assert.ok(coincidenciaDeTono(SATURADA, 'con_fuerza') > coincidenciaDeTono(SOBRIA, 'con_fuerza'));
  assert.equal(coincidenciaDeTono(SOBRIA, 'neutro'), 0);
});

test('con tono sobrio va primero la sobria, aunque tenga menos nota', () => {
  const inspecciones = new Map([
    ['https://sobria.com/', SOBRIA],
    ['https://saturada.com/', SATURADA],
  ]);
  const sobrio = referenciasParaReplicar(mediciones, 2, { tono: 'sobrio', inspecciones });
  assert.deepEqual(sobrio.map((r) => r.dominio), ['sobria.com', 'saturada.com']);

  const fuerza = referenciasParaReplicar(mediciones, 2, { tono: 'con_fuerza', inspecciones });
  assert.deepEqual(fuerza.map((r) => r.dominio), ['saturada.com', 'sobria.com']);
});

test('sin tono manda la nota técnica de siempre', () => {
  const inspecciones = new Map([
    ['https://sobria.com/', SOBRIA],
    ['https://saturada.com/', SATURADA],
  ]);
  const neutro = referenciasParaReplicar(mediciones, 2, { tono: 'neutro', inspecciones });
  assert.deepEqual(neutro.map((r) => r.dominio), ['saturada.com', 'sobria.com']);
});

// --- 5. la corrida entera: descartes en la bitácora --------------------------

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-pedido-'));

const cfgDe = (datos) => ({
  datos,
  puerto: 0,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
  calificador: path.join(datos, 'calificador-inexistente'),
  generador: path.join(datos, 'generador-inexistente'),
  replicador: path.join(datos, 'replicador-inexistente'),
  busqueda: { serper: 'k', brave: 'k' },
  unsplash: 'k',
});

// Tres floristerías encontradas: dos son tiendas, una es una landing de barrio.
const ENCONTRADAS = {
  'https://tienda-a.com/': HTML_TIENDA,
  'https://tienda-b.com/': HTML_TIENDA.replace(/Ramo número/g, 'Ramo distinto'),
  'https://barrio.com/': HTML_LANDING,
};

function depsFalsas() {
  const llamadas = { inspeccionadas: [], medidas: [] };
  return {
    llamadas,
    buscar: async ({ q }) => ({
      motor: 'serper',
      resultados: Object.keys(ENCONTRADAS).map((url) => ({ url, titulo: q })),
      error: null,
    }),
    inspeccionarUrl: async ({ url }) => {
      llamadas.inspeccionadas.push(url);
      const html = ENCONTRADAS[url];
      return html ? inspeccionarHtml(html, { anioActual: ANIO }) : { ok: false, error: 'sin respuesta' };
    },
    medirEnSerie: async (urls) => {
      llamadas.medidas.push(...urls);
      // Solo se midió lo que sobrevivió a los descartes.
      return urls.map((url) => ({ url, ok: true, nota: 6 }));
    },
    conseguirFotos: async () => ({
      fotos: [
        { archivo: 'hero-a.jpg', seccion: 'hero', alt: 'Portada', etiquetas: ['hero'], credito: { fotografo: 'A' } },
        { archivo: 'ciudad-b.jpg', seccion: 'ciudad', alt: 'Bogotá', etiquetas: ['ciudad'], credito: { fotografo: 'B' } },
      ],
      descartes: [],
    }),
    pedirContenido: async () => ({
      brief: {
        negocio: { nombre: 'Floristería Chapinera', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
        areas: [{ id: 'ramos', titulo: 'ramos por encargo', puntos: [{ titulo: 'Encargo', texto: 'Se arma a mano.' }] }],
        propuesta: { titular: 'Ramos por encargo', entradilla: 'Flores de la semana, armadas a mano.' },
        seo: { titulo: 'Floristería Chapinera', descripcion: 'Ramos en Chapinero' },
        fotos: [],
      },
      intentos: [{ intento: 1, ok: true }],
    }),
    componerObra: async (args) => {
      fs.mkdirSync(args.destino, { recursive: true });
      fs.writeFileSync(path.join(args.destino, 'index.html'), '<h1>plantilla</h1>');
      return {
        directorio: args.destino,
        index: path.join(args.destino, 'index.html'),
        secciones: ['hero'],
        orden: ['hero'],
        archivos: [],
        meta: { nombre: args.estructura },
      };
    },
    llamarModelo: async () => ({ texto: '{}' }),
  };
}

test('la corrida descarta las tiendas, las anota y mide solo lo que queda', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  fs.mkdirSync(cfg.sesiones, { recursive: true });
  fs.mkdirSync(cfg.biblioteca, { recursive: true });
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, {
    id: sesion.id,
    estado: 'trabajando',
    mensajes: [{ rol: 'cliente', texto: MENSAJE_FLORISTERIA }],
    encargo: encargoFloristeria,
    trabajo: trabajoNuevo(),
  });

  const deps = depsFalsas();
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  // Las tres se abrieron una sola vez para leer las señales.
  assert.deepEqual([...new Set(deps.llamadas.inspeccionadas)].sort(), Object.keys(ENCONTRADAS).sort());

  // Solo se midió la landing de barrio.
  assert.deepEqual([...new Set(deps.llamadas.medidas)], ['https://barrio.com/']);

  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  const descartes = informe.descartes.inspeccion || [];
  assert.equal(descartes.length, 2, JSON.stringify(informe.descartes));
  for (const descarte of descartes) {
    assert.match(descarte.motivo, /tienda/i, JSON.stringify(descarte));
    assert.ok(typeof descarte.numero === 'number' && descarte.numero > 0, JSON.stringify(descarte));
    assert.ok(descarte.url.startsWith('https://tienda-'), JSON.stringify(descarte));
  }

  // Y queda en la bitácora, con su motivo.
  const enBitacora = informe.bitacora.filter((paso) => paso.tipo === 'descarte');
  assert.equal(enBitacora.length, 2, JSON.stringify(informe.bitacora.map((p) => p.tipo)));
  for (const paso of enBitacora) assert.ok(paso.motivo && paso.motivo.length > 5);
});

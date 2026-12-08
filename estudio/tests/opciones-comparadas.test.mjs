// La página de opciones como comparación: la página real que se replicó a la
// izquierda y la propuesta a la derecha, para que decida el cliente y no el que
// la construyó.
//
// Lo que estas pruebas cierran: que cada propuesta replicada lleve DOS capturas
// (referencia y réplica) y la de plantilla una, que los rótulos digan el dominio
// y el alto de cada documento en píxeles, que sin captura de referencia la
// página no se rompa, que esa captura se sirva por la ruta de la obra con 200 y
// que con una propuesta elegida se siga viendo la comparación.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

import { crearServidor } from '../server.mjs';
import { copiarCapturaDeReferencia } from '../lib/trabajo.mjs';

const ABIERTOS = new Set();
test.after(async () => {
  await Promise.all([...ABIERTOS].map((servidor) => new Promise((r) => servidor.close(r))));
});

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-comparacion-'));

const cfgDe = (datos) => ({
  puerto: 0,
  datos,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
  calificador: path.join(datos, 'sin-calificador'),
  generador: path.join(datos, 'sin-generador'),
  busqueda: { serper: 'k', brave: 'k' },
  unsplash: 'k',
  modelo: { url: 'https://x/v1/messages', clave: 'k', nombre: 'm', timeoutMs: 1000 },
});

// Un PNG de verdad, con su firma y su IHDR: lo único que la página lee es el
// ancho y el alto, pero el archivo tiene que ser un PNG para que ese alto
// signifique algo. El IDAT va vacío porque no se dibuja en ninguna prueba.
function png(ancho, alto) {
  const firma = Buffer.from('89504e470d0a1a0a', 'hex');
  const trozo = (tipo, datos) => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length, 0);
    const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(cuerpo) >>> 0, 0);
    return Buffer.concat([largo, cuerpo, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8; // profundidad
  ihdr[9] = 2; // color RGB
  return Buffer.concat([firma, trozo('IHDR', ihdr), trozo('IDAT', Buffer.alloc(0)), trozo('IEND', Buffer.alloc(0))]);
}

const ALTO_REFERENCIA = 8004;
const ALTO_A = 7714;
const ALTO_C = 6132;

const PAGINA = (id) => `<!DOCTYPE html><html lang="es-CO"><head><title>${id}</title></head><body><h1 id="marca-${id}">${id}</h1></body></html>`;

const PROPUESTAS = [
  {
    id: 'a',
    letra: 'A',
    estructura: 'editorial-asimetrica',
    nombre_estructura: 'editorial asimétrica',
    origen: 'replica',
    referencia_url: 'https://multicar.com.co/',
    referencia_dominio: 'multicar.com.co',
    captura: 'capturas/a.png',
    captura_referencia: 'capturas/referencia-a.png',
    nota_tecnica: 8.1,
    nota_comercial: 7.2,
  },
  {
    // Réplica cuya captura de la referencia no llegó a disco: el hueco explicado.
    id: 'b',
    letra: 'B',
    estructura: 'banda-fotografica',
    nombre_estructura: 'banda fotográfica',
    origen: 'replica',
    referencia_url: 'https://floristeriaejemplo.com/',
    referencia_dominio: 'floristeriaejemplo.com',
    captura: 'capturas/b.png',
    captura_referencia: null,
    nota_tecnica: 7.8,
    nota_comercial: 8.4,
  },
  {
    // Cayó a plantilla: no hay referencia que poner al lado.
    id: 'c',
    letra: 'C',
    estructura: 'bloques-duros',
    nombre_estructura: 'bloques duros',
    origen: 'plantilla',
    referencia_url: null,
    referencia_dominio: null,
    captura: 'capturas/c.png',
    captura_referencia: null,
    motivo_origen: 'la réplica de multicar.com.co falló',
    nota_tecnica: 8.4,
    nota_comercial: 7.9,
  },
];

// La obra tal como la deja el trabajo: las tres propuestas, sus capturas y la
// captura de la referencia solo de la A.
function obraComparable(cfg, slug) {
  const directorio = path.join(cfg.obras, slug);
  for (const propuesta of PROPUESTAS) {
    const suya = path.join(directorio, propuesta.id);
    fs.mkdirSync(suya, { recursive: true });
    fs.writeFileSync(path.join(suya, 'index.html'), PAGINA(propuesta.id));
  }
  fs.mkdirSync(path.join(directorio, 'capturas'), { recursive: true });
  fs.writeFileSync(path.join(directorio, 'capturas', 'a.png'), png(1440, ALTO_A));
  fs.writeFileSync(path.join(directorio, 'capturas', 'b.png'), png(1440, 5220));
  fs.writeFileSync(path.join(directorio, 'capturas', 'c.png'), png(1440, ALTO_C));
  fs.writeFileSync(path.join(directorio, 'capturas', 'referencia-a.png'), png(1440, ALTO_REFERENCIA));

  const informe = {
    estado: 'completa',
    encargo: { negocio: { nombre: 'Floristería Chapinero' } },
    propuestas: PROPUESTAS.map((p) => ({ ...p, ruta: `/obra/${slug}/${p.id}` })),
    resumen_propuestas: { mejor: { id: 'b', letra: 'B' }, frase: 'La propuesta B saca la mejor nota comercial: 8,4/10.' },
    elegida: null,
  };
  fs.writeFileSync(path.join(directorio, 'informe.json'), `${JSON.stringify(informe, null, 2)}\n`);
  fs.writeFileSync(path.join(directorio, 'index.html'), '<!DOCTYPE html><html><body>opciones</body></html>');
  return directorio;
}

async function arrancar() {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const { servidor } = crearServidor({ cfg, deps: {} });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  ABIERTOS.add(servidor);
  const { port } = servidor.address();

  const pedir = (ruta, { metodo = 'GET', cuerpo = null } = {}) =>
    new Promise((resolver, rechazar) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: ruta,
          method: metodo,
          headers: cuerpo
            ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(cuerpo) }
            : {},
        },
        (res) => {
          const trozos = [];
          res.on('data', (t) => trozos.push(t));
          res.on('end', () => resolver({ estado: res.statusCode, cabeceras: res.headers, cuerpo: Buffer.concat(trozos) }));
        }
      );
      req.on('error', rechazar);
      if (cuerpo) req.write(cuerpo);
      req.end();
    });

  return { cfg, pedir };
}

// El trozo de HTML de una propuesta, para contar imágenes sin que se mezclen las
// de las otras dos.
function bloqueDe(html, letra) {
  const desde = html.indexOf(`<span class="letra">${letra}</span>`);
  assert.ok(desde >= 0, `no está la propuesta ${letra} en la página`);
  const hasta = html.indexOf('</li>', desde);
  return html.slice(desde, hasta > desde ? hasta : undefined);
}

// --- A: dos capturas por propuesta replicada, una por plantilla ------------

test('la página de opciones muestra dos imágenes por propuesta replicada y una por la de plantilla', async () => {
  const { cfg, pedir } = await arrancar();
  obraComparable(cfg, 'floristeria-en-chapinero');

  const r = await pedir('/obra/floristeria-en-chapinero');
  assert.equal(r.estado, 200);
  const html = r.cuerpo.toString('utf8');

  // A tiene referencia y réplica.
  const a = bloqueDe(html, 'A');
  assert.equal((a.match(/<img\b/g) || []).length, 2, 'la propuesta replicada no lleva dos capturas');
  assert.match(a, /src="capturas\/referencia-a\.png"/);
  assert.match(a, /src="capturas\/a\.png"/);
  // La referencia va primero: izquierda.
  assert.ok(a.indexOf('capturas/referencia-a.png') < a.indexOf('src="capturas/a.png"'), 'la referencia no va a la izquierda');

  // C cayó a plantilla: una sola captura, la suya.
  const c = bloqueDe(html, 'C');
  assert.equal((c.match(/<img\b/g) || []).length, 1, 'la propuesta de plantilla no debería llevar pareja');
  assert.match(c, /src="capturas\/c\.png"/);

  // Las imágenes grandes se cargan sin recomprimir y sin bloquear el dibujado.
  for (const img of html.match(/<img\b[^>]*>/g) || []) {
    assert.match(img, /loading="lazy"/, `imagen sin loading=lazy: ${img}`);
    assert.match(img, /decoding="async"/, `imagen sin decoding=async: ${img}`);
  }
});

// --- B: los rótulos --------------------------------------------------------

test('los rótulos dicen el dominio de la referencia y el alto de cada documento en píxeles', async () => {
  const { cfg, pedir } = await arrancar();
  obraComparable(cfg, 'floristeria-en-chapinero');

  const html = (await pedir('/obra/floristeria-en-chapinero')).cuerpo.toString('utf8');
  const a = bloqueDe(html, 'A');

  assert.match(a, /Referencia · multicar\.com\.co/, 'el rótulo de la referencia no dice el dominio');
  assert.match(a, /Referencia: multicar\.com\.co/, 'la línea de datos no dice el dominio de la referencia');
  assert.match(a, new RegExp(`alto de la referencia 1440 × ${ALTO_REFERENCIA} px`), 'falta el alto de la referencia');
  assert.match(a, new RegExp(`alto de la propuesta A 1440 × ${ALTO_A} px`), 'falta el alto de la propuesta');

  // De plantilla: dice que no salió de una referencia y no inventa dominio.
  const c = bloqueDe(html, 'C');
  assert.match(c, /no salió de una referencia/);
  assert.ok(!/Referencia:/.test(c), 'la de plantilla no tiene referencia y no debe fingirla');
  assert.match(c, new RegExp(`Alto del documento: 1440 × ${ALTO_C} px`));
});

// --- C: sin captura de referencia no se rompe ------------------------------

test('sin captura de la referencia la página no se rompe: deja el hueco y lo explica', async () => {
  const { cfg, pedir } = await arrancar();
  obraComparable(cfg, 'floristeria-en-chapinero');

  const r = await pedir('/obra/floristeria-en-chapinero');
  assert.equal(r.estado, 200, 'la falta de captura tumbó la página');
  const b = bloqueDe(r.cuerpo.toString('utf8'), 'B');

  assert.match(b, /No hay captura de la referencia floristeriaejemplo\.com/, 'el hueco no se explica');
  assert.equal((b.match(/<img\b/g) || []).length, 1, 'la réplica se sigue viendo aunque falte la referencia');
  assert.match(b, /src="capturas\/b\.png"/);
  assert.match(b, /sin captura/);
});

// --- D: la captura de la referencia se sirve por la ruta de la obra --------

test('la captura de la referencia se sirve por la ruta de la obra y llega con 200', async () => {
  const { cfg, pedir } = await arrancar();
  obraComparable(cfg, 'floristeria-en-chapinero');

  const captura = await pedir('/obra/floristeria-en-chapinero/capturas/referencia-a.png');
  assert.equal(captura.estado, 200, 'la captura de la referencia no se sirve');
  assert.match(captura.cabeceras['content-type'], /image\/png/);
  // Llega byte a byte, sin recomprimir.
  assert.deepEqual(
    captura.cuerpo,
    fs.readFileSync(path.join(cfg.obras, 'floristeria-en-chapinero', 'capturas', 'referencia-a.png'))
  );
});

test('copiarCapturaDeReferencia lleva el PNG a la carpeta de la obra y lo deja con su ruta', () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const slug = 'floristeria-en-chapinero';
  const directorioObra = path.join(cfg.obras, slug);
  fs.mkdirSync(directorioObra, { recursive: true });

  // El calificador dejó la captura de la referencia en su carpeta de mediciones.
  const capturasMediciones = path.join(cfg.mediciones, 'capturas');
  fs.mkdirSync(capturasMediciones, { recursive: true });
  const origen = path.join(capturasMediciones, 'multicar-com-co.png');
  fs.writeFileSync(origen, png(1440, ALTO_REFERENCIA));

  const relativa = copiarCapturaDeReferencia({
    cfg,
    directorioObra,
    propuesta: 'a',
    url: 'https://www.multicar.com.co/',
  });

  assert.equal(relativa, 'capturas/referencia-a.png');
  const copia = path.join(directorioObra, relativa);
  assert.ok(fs.existsSync(copia), 'no se copió la captura de la referencia');
  assert.deepEqual(fs.readFileSync(copia), fs.readFileSync(origen), 'la captura se recomprimió al copiarla');

  // Sin captura en origen no inventa un archivo ni una ruta.
  assert.equal(
    copiarCapturaDeReferencia({ cfg, directorioObra, propuesta: 'b', url: 'https://otra.example/' }),
    null
  );
  assert.ok(!fs.existsSync(path.join(directorioObra, 'capturas', 'referencia-b.png')));
});

// --- E: sin JavaScript -----------------------------------------------------

test('la comparación no usa JavaScript', async () => {
  const { cfg, pedir } = await arrancar();
  obraComparable(cfg, 'floristeria-en-chapinero');

  const html = (await pedir('/obra/floristeria-en-chapinero')).cuerpo.toString('utf8');
  assert.ok(!/<script/i.test(html), 'la página de opciones mete script');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'la página de opciones mete un manejador en línea');
  // La comparación son figuras con img y figcaption.
  assert.match(html, /<figure class="comparacion__lado">[\s\S]*?<img[^>]*>[\s\S]*?<figcaption>/);
});

// --- F: con una propuesta elegida ------------------------------------------

test('con una propuesta elegida se sigue viendo la comparación y la marca de elegida', async () => {
  const { cfg, pedir } = await arrancar();
  obraComparable(cfg, 'floristeria-en-chapinero');

  const eleccion = await pedir('/obra/floristeria-en-chapinero/elegir', { metodo: 'POST', cuerpo: 'propuesta=a' });
  assert.equal(eleccion.estado, 303);

  const html = (await pedir('/obra/floristeria-en-chapinero')).cuerpo.toString('utf8');
  const a = bloqueDe(html, 'A');
  assert.match(html, /Elegiste la propuesta A/);
  assert.equal((a.match(/<img\b/g) || []).length, 2, 'al elegir se perdió la comparación');
  assert.match(a, /src="capturas\/referencia-a\.png"/);
  assert.match(a, /class="elegida">Elegida</);
  assert.match(html, /class="opcion opcion--elegida"/, 'la propuesta elegida no queda marcada');
  assert.match(a, /href="final"/);

  // Las otras dos siguen ahí para comparar.
  assert.equal((bloqueDe(html, 'B').match(/<img\b/g) || []).length, 1);
  assert.equal((bloqueDe(html, 'C').match(/<img\b/g) || []).length, 1);
});

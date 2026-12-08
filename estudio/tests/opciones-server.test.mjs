// Las tres propuestas en HTTP: cada una en su carpeta, la obra como página de
// opciones, la elección por formulario y la final servida.
//
// Lo que estas pruebas cierran: que las rutas relativas de cada propuesta
// resuelvan contra SU carpeta (no contra la de la obra), que la elección se
// guarde y redirija, que una obra publicada antes —sin propuestas— siga
// sirviéndose como siempre y que el informe diga cuál está elegida.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { conBase, crearServidor } from '../server.mjs';

const ABIERTOS = new Set();
test.after(async () => {
  await Promise.all([...ABIERTOS].map((servidor) => new Promise((r) => servidor.close(r))));
});

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-opciones-'));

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

const PAGINA = (id) => `<!DOCTYPE html>
<html lang="es-CO">
<head>
<title>Propuesta ${id.toUpperCase()}</title>
<link rel="stylesheet" href="css/estilos.css">
</head>
<body>
<h1 id="marca-${id}">Propuesta ${id.toUpperCase()}</h1>
<img src="img/hero.jpg" alt="Foto de la propuesta ${id}">
</body>
</html>
`;

const PROPUESTAS = [
  { id: 'a', letra: 'A', estructura: 'editorial-asimetrica', nombre_estructura: 'editorial asimétrica', rol_paleta: 'kit', nota_tecnica: 8.1, nota_comercial: 7.2, ejes: { impacto: 8, promesa: 7, confianza: 7, contacto: 6 } },
  { id: 'b', letra: 'B', estructura: 'banda-fotografica', nombre_estructura: 'banda fotográfica', rol_paleta: 'invertida', nota_tecnica: 7.8, nota_comercial: 8.4, ejes: { impacto: 9, promesa: 8, confianza: 8, contacto: 8 } },
  { id: 'c', letra: 'C', estructura: 'bloques-duros', nombre_estructura: 'bloques duros', rol_paleta: 'neutra', nota_tecnica: 8.4, nota_comercial: 7.9, ejes: { impacto: 7, promesa: 8, confianza: 8, contacto: 8 } },
];

// Una obra con tres propuestas ya publicadas, tal como la deja el trabajo.
function obraConPropuestas(cfg, slug) {
  const directorio = path.join(cfg.obras, slug);
  for (const propuesta of PROPUESTAS) {
    const carpetaPropuesta = path.join(directorio, propuesta.id);
    fs.mkdirSync(path.join(carpetaPropuesta, 'css'), { recursive: true });
    fs.mkdirSync(path.join(carpetaPropuesta, 'img'), { recursive: true });
    fs.writeFileSync(path.join(carpetaPropuesta, 'index.html'), PAGINA(propuesta.id));
    fs.writeFileSync(path.join(carpetaPropuesta, 'css', 'estilos.css'), `body{--propuesta:${propuesta.id}}`);
    fs.writeFileSync(path.join(carpetaPropuesta, 'img', 'hero.jpg'), `jpg-${propuesta.id}`);
  }
  fs.mkdirSync(path.join(directorio, 'capturas'), { recursive: true });
  for (const propuesta of PROPUESTAS) {
    fs.writeFileSync(path.join(directorio, 'capturas', `${propuesta.id}.png`), `png-${propuesta.id}`);
  }
  const informe = {
    estado: 'completa',
    encargo: { negocio: { nombre: 'Taller El Progreso' } },
    propuestas: PROPUESTAS.map((p) => ({
      ...p,
      ruta: `/obra/${slug}/${p.id}`,
      captura: `capturas/${p.id}.png`,
      frase_estructura: `Frase de la estructura ${p.estructura}`,
      frase_paleta: `paleta ${p.rol_paleta}`,
      paleta: { rol: p.rol_paleta, notas: ['nota'] },
    })),
    resumen_propuestas: { mejor: { id: 'b', letra: 'B' }, eje: { nombre: 'impacto', valor: 9 }, frase: 'La propuesta B saca la mejor nota comercial: 8,4/10.' },
    elegida: null,
  };
  fs.writeFileSync(path.join(directorio, 'informe.json'), `${JSON.stringify(informe, null, 2)}\n`);
  // La copia estática de la página de opciones: el servidor la recompone al
  // servirla, pero la carpeta queda completa para copiarla sin servidor.
  fs.writeFileSync(path.join(directorio, 'index.html'), '<!DOCTYPE html><html><head><title>opciones</title></head><body>opciones</body></html>');
  return directorio;
}

async function arrancar() {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const { servidor } = crearServidor({ cfg, deps: {} });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  ABIERTOS.add(servidor);
  const { port } = servidor.address();

  const pedir = (ruta, { metodo = 'GET', cuerpo = null, tipo = 'application/x-www-form-urlencoded' } = {}) =>
    new Promise((resolver, rechazar) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: ruta, method: metodo, headers: cuerpo ? { 'content-type': tipo, 'content-length': Buffer.byteLength(cuerpo) } : {} },
        (res) => {
          const trozos = [];
          res.on('data', (t) => trozos.push(t));
          res.on('end', () =>
            resolver({
              estado: res.statusCode,
              cabeceras: res.headers,
              cuerpo: Buffer.concat(trozos).toString('utf8'),
            })
          );
        }
      );
      req.on('error', rechazar);
      if (cuerpo) req.write(cuerpo);
      req.end();
    });

  return { cfg, pedir };
}

// --- A: cada propuesta en su carpeta --------------------------------------

test('cada propuesta sirve su HTML y su CSS desde su propia carpeta', async () => {
  const { cfg, pedir } = await arrancar();
  obraConPropuestas(cfg, 'taller');

  for (const { id } of PROPUESTAS) {
    const pagina = await pedir(`/obra/taller/${id}`);
    assert.equal(pagina.estado, 200, `la propuesta ${id} no responde`);
    assert.match(pagina.cuerpo, new RegExp(`id="marca-${id}"`));
    // La base apunta a la carpeta de la propuesta, no a la de la obra.
    assert.match(pagina.cuerpo, new RegExp(`<base href="/obra/taller/${id}/">`));

    const css = await pedir(`/obra/taller/${id}/css/estilos.css`);
    assert.equal(css.estado, 200);
    assert.match(css.cabeceras['content-type'], /text\/css/);
    assert.match(css.cuerpo, new RegExp(`--propuesta:${id}`), `el CSS servido en /${id} no es el de ${id}`);

    // Las imágenes resuelven desde la carpeta de la propuesta, como las pide el
    // HTML (`img/hero.jpg` con su base).
    const imagen = await pedir(`/obra/taller/${id}/img/hero.jpg`);
    assert.equal(imagen.estado, 200);
    assert.match(imagen.cabeceras['content-type'], /image\/jpeg/);
    assert.equal(imagen.cuerpo, `jpg-${id}`, 'la imagen servida es la de otra propuesta');
  }
});

// --- B: la página de opciones ---------------------------------------------

test('la obra es la página de opciones con las tres propuestas y una captura de cada una', async () => {
  const { cfg, pedir } = await arrancar();
  obraConPropuestas(cfg, 'taller');

  const r = await pedir('/obra/taller');
  assert.equal(r.estado, 200);
  assert.match(r.cuerpo, /Tres propuestas/);
  for (const propuesta of PROPUESTAS) {
    assert.match(r.cuerpo, new RegExp(`href="${propuesta.id}/"`), `falta el enlace a la propuesta ${propuesta.id}`);
    assert.match(r.cuerpo, new RegExp(`src="capturas/${propuesta.id}.png"`), `falta la captura de ${propuesta.id}`);
    assert.match(r.cuerpo, new RegExp(propuesta.estructura), `falta el nombre de la estructura ${propuesta.estructura}`);
  }
  // Las capturas se sirven de la carpeta de la obra.
  const captura = await pedir('/obra/taller/capturas/b.png');
  assert.equal(captura.estado, 200);
  assert.equal(captura.cuerpo, 'png-b');

  // Sin JavaScript en ninguna de las páginas nuevas.
  assert.ok(!/<script/i.test(r.cuerpo), 'la página de opciones mete script');

  // El resumen del juicio se lee al pie, con números; lo que ya no va en la
  // tarjeta es la nota de cada propuesta: la comparación es para que juzgue el
  // cliente, no para que el estudio le diga cuál aprobó.
  assert.match(r.cuerpo, /mejor nota comercial/);
  assert.match(r.cuerpo, /8,4\/10/);
  assert.ok(!/Nota comercial/.test(r.cuerpo), 'la tarjeta vuelve a poner nota');
});

// --- C: la elección -------------------------------------------------------

test('elegir guarda la elección, redirige y la final sirve la propuesta elegida', async () => {
  const { cfg, pedir } = await arrancar();
  obraConPropuestas(cfg, 'taller');

  // Sin elección, /final devuelve a las opciones.
  const sinFinal = await pedir('/obra/taller/final');
  assert.equal(sinFinal.estado, 303);
  assert.equal(sinFinal.cabeceras.location, '/obra/taller');

  const eleccion = await pedir('/obra/taller/elegir', { metodo: 'POST', cuerpo: 'propuesta=b' });
  assert.equal(eleccion.estado, 303);
  assert.equal(eleccion.cabeceras.location, '/obra/taller/final');

  const guardada = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'eleccion.json'), 'utf8'));
  assert.equal(guardada.propuesta, 'b');
  assert.match(guardada.fecha, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(guardada.sha, /^[0-9a-f]{64}$/, 'el sha del contenido elegido tiene que quedar guardado');

  const final = await pedir('/obra/taller/final');
  assert.equal(final.estado, 200);
  assert.match(final.cuerpo, /id="marca-b"/, 'la final no es la propuesta elegida');
  // Y sus rutas relativas siguen apuntando a la carpeta de esa propuesta.
  assert.match(final.cuerpo, /<base href="\/obra\/taller\/b\/">/);
  assert.ok(!/<script/i.test(final.cuerpo), 'la final mete script');

  // La página de opciones dice cuál está elegida y deja ver las tres igual.
  const opciones = await pedir('/obra/taller');
  assert.match(opciones.cuerpo, /Elegiste la propuesta B/);
  assert.match(opciones.cuerpo, /href="final"/);
  for (const { id } of PROPUESTAS) assert.match(opciones.cuerpo, new RegExp(`href="${id}/"`));

  // Se puede cambiar de idea.
  const otra = await pedir('/obra/taller/elegir', { metodo: 'POST', cuerpo: 'propuesta=c' });
  assert.equal(otra.estado, 303);
  const finalC = await pedir('/obra/taller/final');
  assert.match(finalC.cuerpo, /id="marca-c"/);
});

test('una propuesta que no existe no se puede elegir', async () => {
  const { cfg, pedir } = await arrancar();
  obraConPropuestas(cfg, 'taller');

  const invalida = await pedir('/obra/taller/elegir', { metodo: 'POST', cuerpo: 'propuesta=z' });
  assert.equal(invalida.estado, 400);
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'eleccion.json')), 'no se guardó nada con una propuesta inválida');

  const vacia = await pedir('/obra/taller/elegir', { metodo: 'POST', cuerpo: '' });
  assert.equal(vacia.estado, 400);

  const sinObra = await pedir('/obra/no-existe/elegir', { metodo: 'POST', cuerpo: 'propuesta=a' });
  assert.equal(sinObra.estado, 404);
});

// --- D: retrocompatibilidad ----------------------------------------------

test('una obra publicada antes, sin propuestas, sigue sirviéndose en /obra/<slug>', async () => {
  const { cfg, pedir } = await arrancar();
  const vieja = path.join(cfg.obras, 'barberia-el-corte');
  fs.mkdirSync(path.join(vieja, 'css'), { recursive: true });
  fs.writeFileSync(path.join(vieja, 'index.html'), PAGINA('vieja'));
  fs.writeFileSync(path.join(vieja, 'css', 'estilos.css'), 'body{color:#111}');
  fs.writeFileSync(path.join(vieja, 'informe.json'), JSON.stringify({ estado: 'completa', estructura: { nombre: 'editorial-asimetrica' } }));

  const r = await pedir('/obra/barberia-el-corte');
  assert.equal(r.estado, 200);
  assert.match(r.cuerpo, /id="marca-vieja"/, 'la obra vieja no sirve su propia página');
  assert.match(r.cuerpo, /<base href="\/obra\/barberia-el-corte\/">/);

  const css = await pedir('/obra/barberia-el-corte/css/estilos.css');
  assert.equal(css.estado, 200);

  // Sin elección ni propuestas: /final no tiene nada que servir y /elegir tampoco.
  const final = await pedir('/obra/barberia-el-corte/final');
  assert.equal(final.estado, 303);
  assert.equal(final.cabeceras.location, '/obra/barberia-el-corte');
});

// --- E: el informe --------------------------------------------------------

test('el informe trae las tres con sus notas y cuál se eligió', async () => {
  const { cfg, pedir } = await arrancar();
  obraConPropuestas(cfg, 'taller');

  const antes = JSON.parse((await pedir('/obra/taller/informe.json')).cuerpo);
  assert.equal(antes.propuestas.length, 3);
  assert.equal(antes.elegida, null);
  for (const propuesta of antes.propuestas) {
    assert.ok(propuesta.estructura);
    assert.equal(propuesta.ruta, `/obra/taller/${propuesta.id}`);
    assert.equal(typeof propuesta.nota_tecnica, 'number');
    assert.equal(typeof propuesta.nota_comercial, 'number');
  }

  await pedir('/obra/taller/elegir', { metodo: 'POST', cuerpo: 'propuesta=b' });

  const despues = JSON.parse((await pedir('/obra/taller/informe.json')).cuerpo);
  assert.equal(despues.elegida, 'b', 'el informe servido tiene que decir cuál está elegida');
  assert.equal(despues.eleccion.propuesta, 'b');
  assert.match(despues.eleccion.sha, /^[0-9a-f]{64}$/);

  // El archivo en disco no se reescribe: la elección se injerta al servir.
  const enDisco = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'informe.json'), 'utf8'));
  assert.equal(enDisco.elegida, null);
});

// --- F: la base ------------------------------------------------------------

test('conBase respeta la carpeta de la propuesta y la barra final de la obra', () => {
  const html = '<html><head><title>x</title></head><body></body></html>';
  assert.match(conBase(html, 'obra'), /<base href="\/obra\/obra\/">/);
  assert.match(conBase(html, 'obra', 'b/'), /<base href="\/obra\/obra\/b\/">/);
  assert.match(conBase(html, 'obra', 'b'), /<base href="\/obra\/obra\/b\/">/);
});

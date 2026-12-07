// El editor, por HTTP y con el generador de verdad.
//
// Lo que estas pruebas cierran: que guardar un texto se vea en las TRES
// propuestas y en la final, que el brief original quede intacto, que vaciar un
// obligatorio no guarde nada, que una foto subida llegue a la página compuesta y
// que una obra sin elección no se edite a ciegas.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { componerObra } from '../lib/obra.mjs';
import { paletasDe } from '../lib/paletas.mjs';
import { propuestasDe } from '../lib/propuestas.mjs';
import { crearServidor } from '../server.mjs';
import { brief, JPEG } from './fixtures/editor-brief.mjs';

const AQUI = path.dirname(new URL(import.meta.url).pathname);
const GENERADOR = path.resolve(AQUI, '..', '..', 'obras', 'generador');
const CALIFICADOR = path.resolve(AQUI, '..', '..', 'calificador');

const ABIERTOS = new Set();
test.after(async () => {
  await Promise.all([...ABIERTOS].map((servidor) => new Promise((r) => servidor.close(r))));
});

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-editor-http-'));

function cfgDe(datos) {
  return {
    puerto: 0,
    datos,
    sesiones: path.join(datos, 'sesiones'),
    obras: path.join(datos, 'obras'),
    biblioteca: path.join(datos, 'biblioteca'),
    mediciones: path.join(datos, 'mediciones'),
    calificador: CALIFICADOR,
    generador: GENERADOR,
    busqueda: { serper: 'k', brave: 'k' },
    unsplash: null,
    modelo: { url: null, clave: null, nombre: null, timeoutMs: 1000 },
  };
}

// Una obra publicada como la deja el trabajo: brief.json, tres propuestas
// compuestas por el generador y su informe.
async function publicarObra(cfg, { slug = 'taller', eleccion = 'a' } = {}) {
  const directorio = path.join(cfg.obras, slug);
  fs.mkdirSync(path.join(cfg.biblioteca), { recursive: true });
  const datosDelBrief = brief();
  for (const foto of datosDelBrief.fotos) fs.writeFileSync(path.join(cfg.biblioteca, foto.archivo), JPEG);
  fs.mkdirSync(directorio, { recursive: true });
  fs.writeFileSync(path.join(directorio, 'brief.json'), `${JSON.stringify(datosDelBrief, null, 2)}\n`);

  const paletas = paletasDe(null, {});
  const propuestas = propuestasDe('editorial-asimetrica');
  for (const propuesta of propuestas) {
    await componerObra({
      brief: datosDelBrief,
      estructura: propuesta.estructura,
      destino: path.join(directorio, propuesta.id),
      cfg,
      kit: null,
      paleta: paletas[propuesta.id],
    });
  }
  const informe = {
    generado_en: '2026-12-07T12:00:00Z',
    estado: 'completa',
    encargo: { negocio: { nombre: datosDelBrief.negocio.nombre } },
    tono: { valor: 'neutro', aplicado: false },
    kit_diseno: null,
    propuestas: propuestas.map((p) => ({
      id: p.id,
      letra: p.letra,
      estructura: p.estructura,
      nombre_estructura: p.nombre_estructura,
      ruta: `/obra/${slug}/${p.id}`,
      captura: null,
      nota_tecnica: 8,
      nota_comercial: 7.5,
      ejes: { impacto: 7, promesa: 7, confianza: 7, contacto: 7 },
    })),
    elegida: null,
  };
  fs.writeFileSync(path.join(directorio, 'informe.json'), `${JSON.stringify(informe, null, 2)}\n`);
  fs.writeFileSync(path.join(directorio, 'index.html'), '<!DOCTYPE html><html><head><title>opciones</title></head><body>opciones</body></html>');
  if (eleccion) {
    fs.writeFileSync(
      path.join(directorio, 'eleccion.json'),
      `${JSON.stringify({ propuesta: eleccion, fecha: '2026-12-07T12:10:00Z', sha: 'x' }, null, 2)}\n`
    );
  }
  return directorio;
}

async function arrancar({ eleccion = 'a', publicar = true, deps = {} } = {}) {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  if (publicar) await publicarObra(cfg, { eleccion });
  const { servidor } = crearServidor({ cfg, deps });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  ABIERTOS.add(servidor);
  const { port } = servidor.address();

  const pedir = (ruta, { metodo = 'GET', cuerpo = null, tipo = null } = {}) =>
    new Promise((resolver, rechazar) => {
      const datos = cuerpo === null ? null : Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo);
      const cabeceras = datos ? { 'content-type': tipo || 'application/x-www-form-urlencoded', 'content-length': datos.length } : {};
      const req = http.request({ host: '127.0.0.1', port, path: ruta, method: metodo, headers: cabeceras }, (res) => {
        const trozos = [];
        res.on('data', (t) => trozos.push(t));
        res.on('end', () =>
          resolver({
            estado: res.statusCode,
            cabeceras: res.headers,
            cuerpo: Buffer.concat(trozos).toString('utf8'),
            bytes: Buffer.concat(trozos),
          })
        );
      });
      req.on('error', rechazar);
      if (datos) req.write(datos);
      req.end();
    });

  return { cfg, pedir, puerto: port };
}

// Cuerpo multipart con campos de texto y, si hace falta, una foto.
function multipart(campos, archivos = []) {
  const boundary = '----estudioEditorPrueba';
  const partes = [];
  for (const [nombre, valor] of Object.entries(campos)) {
    partes.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${nombre}"\r\n\r\n${valor}\r\n`));
  }
  for (const archivo of archivos) {
    partes.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${archivo.campo}"; filename="${archivo.nombre}"\r\n` +
          `Content-Type: ${archivo.tipo || 'application/octet-stream'}\r\n\r\n`
      )
    );
    partes.push(archivo.datos);
    partes.push(Buffer.from('\r\n'));
  }
  partes.push(Buffer.from(`--${boundary}--\r\n`));
  return { cuerpo: Buffer.concat(partes), tipo: `multipart/form-data; boundary=${boundary}` };
}

// Los campos del formulario tal como los manda el navegador: todos con su valor
// actual. `cambios` pisa lo que haga falta.
function formulario(brief, cambios = {}) {
  const campos = {
    'negocio.nombre': brief.negocio.nombre,
    'propuesta.titular': brief.propuesta.titular,
    'propuesta.entradilla': brief.propuesta.entradilla,
    'contacto.telefono': brief.contacto.telefono,
    'contacto.whatsapp': brief.contacto.whatsapp,
    'contacto.email': brief.contacto.email,
    'contacto.direccion': brief.contacto.direccion,
    'contacto.horario': '',
  };
  brief.areas.forEach((area, i) => {
    campos[`areas.${i}.titulo`] = area.titulo;
    campos[`areas.${i}.problema`] = area.problema;
    (area.puntos || []).forEach((punto, j) => {
      campos[`areas.${i}.puntos.${j}.titulo`] = punto.titulo || '';
      campos[`areas.${i}.puntos.${j}.texto`] = punto.texto || '';
    });
  });
  (brief.proceso?.pasos || []).forEach((paso, i) => {
    campos[`proceso.pasos.${i}.titulo`] = paso.titulo;
    campos[`proceso.pasos.${i}.texto`] = paso.texto;
  });
  (brief.testimonios || []).forEach((testimonio, i) => {
    campos[`testimonios.${i}.texto`] = testimonio.texto;
    campos[`testimonios.${i}.autor`] = testimonio.autor;
    campos[`testimonios.${i}.detalle`] = testimonio.detalle;
  });
  for (const foto of brief.fotos) campos[`foto.${foto.seccion}`] = foto.archivo;
  return { ...campos, ...cambios };
}

const leerPagina = (cfg, slug, sub) => fs.readFileSync(path.join(cfg.obras, slug, sub, 'index.html'), 'utf8');

// --- A: la pantalla -------------------------------------------------------

test('la obra sin elección no se edita a ciegas: /editar pide elegir primero', async () => {
  const { pedir } = await arrancar({ eleccion: null });
  const r = await pedir('/obra/taller/editar');
  assert.equal(r.estado, 409);
  assert.match(r.cuerpo, /Primero elige una propuesta/);
  assert.match(r.cuerpo, /href="\/obra\/taller"/);
  assert.ok(!/name="propuesta\.titular"/.test(r.cuerpo), 'la pantalla no puede enseñar el formulario sin elección');
});

test('la pantalla del editor se sirve con todos los campos y la foto puesta', async () => {
  const { pedir } = await arrancar();
  const r = await pedir('/obra/taller/editar');
  assert.equal(r.estado, 200);
  assert.match(r.cuerpo, /name="propuesta\.titular" value="Su carro, revisado antes de tocar"/);
  assert.match(r.cuerpo, /name="testimonios\.1\.autor" value="Julián P\."/);
  assert.match(r.cuerpo, /name="foto\.hero"/);
  assert.match(r.cuerpo, /\/obra\/taller\/foto\/hero-taller\.jpg/);
  assert.ok(!/<script/i.test(r.cuerpo), 'el editor no lleva JavaScript');

  // La miniatura se sirve de verdad, y sale de la biblioteca si no es una subida.
  const foto = await pedir('/obra/taller/foto/hero-taller.jpg');
  assert.equal(foto.estado, 200);
  assert.match(foto.cabeceras['content-type'], /image\/jpeg/);
  assert.deepEqual(foto.bytes, JPEG);

  // Un nombre con ../ no se sirve.
  const fuera = await pedir('/obra/taller/foto/..%2F..%2Fbrief.json');
  assert.equal(fuera.estado, 403);
});

// --- B: guardar -----------------------------------------------------------

test('guardar un texto cambia la propuesta elegida, la final y las otras dos', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const original = fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8');

  // Antes: el titular viejo en las tres.
  for (const id of ['a', 'b', 'c']) assert.match(leerPagina(cfg, 'taller', id), /Su carro, revisado antes de tocar/);

  const { cuerpo, tipo } = multipart(
    formulario(brief, {
      'propuesta.titular': 'Su carro, listo el mismo día',
      'testimonios.1.texto': '',
      'testimonios.1.autor': '',
      'testimonios.1.detalle': '',
      'foto.hero': 'familia-taller.jpg',
    })
  );
  const guardado = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(guardado.estado, 303);
  assert.equal(guardado.cabeceras.location, '/obra/taller/editar?guardado=1');

  // La página dice en una línea que se guardó.
  const volver = await pedir('/obra/taller/editar?guardado=1');
  assert.match(volver.cuerpo, /Guardado\. Las tres propuestas se compusieron otra vez/);

  // Las tres propuestas y la final, con el titular nuevo y sin el testimonio.
  for (const id of ['a', 'b', 'c']) {
    const html = leerPagina(cfg, 'taller', id);
    assert.match(html, /Su carro, listo el mismo día/, `la propuesta ${id} no tiene el titular nuevo`);
    assert.ok(!html.includes('Su carro, revisado antes de tocar'), `la propuesta ${id} sigue con el titular viejo`);
    assert.ok(!html.includes('Dejaron el carro andando el mismo día.'), `la propuesta ${id} sigue con el testimonio borrado`);
    assert.match(html, /Me explicaron antes de cobrar\./);
    assert.match(html, /Me dijeron qué no hacía falta cambiar\./);
  }
  const final = await pedir('/obra/taller/final');
  assert.equal(final.estado, 200);
  assert.match(final.cuerpo, /Su carro, listo el mismo día/);

  // El brief original no se toca y ediciones.json dice solo lo que cambió.
  assert.equal(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'), original);
  const ediciones = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'ediciones.json'), 'utf8'));
  assert.deepEqual(ediciones.campos, {
    'propuesta.titular': 'Su carro, listo el mismo día',
    'testimonios.1.texto': null,
    'testimonios.1.autor': null,
    'testimonios.1.detalle': null,
  });
  assert.deepEqual(ediciones.fotos, { hero: 'familia-taller.jpg' });

  // La foto de la banda pasó a la portada y la de la portada a la banda.
  const html = leerPagina(cfg, 'taller', 'a');
  const heroe = html.slice(html.indexOf('data-seccion="heroe"'), html.indexOf('area:primera'));
  assert.ok(heroe.includes('img/familia-taller.jpg'), 'la foto de la banda no llegó a la portada');
  assert.ok(heroe.includes('alt="Una familia con su carro"'), 'la portada perdió su pie de foto');
  const banda = html.slice(html.indexOf('data-seccion="banda"'), html.indexOf('area:segunda'));
  assert.ok(banda.includes('img/hero-taller.jpg'), 'la foto de la portada no pasó a la banda');

  // El informe sigue siendo válido y dice qué cambió el cliente.
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'informe.json'), 'utf8'));
  assert.equal(informe.propuestas.length, 3);
  assert.equal(informe.ediciones.campos['propuesta.titular'], 'Su carro, listo el mismo día');
  assert.match(informe.recompuesto_en, /^\d{4}-\d{2}-\d{2}T/);
});

test('vaciar un campo opcional quita el bloque de la página y no lo deja vacío', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  assert.match(leerPagina(cfg, 'taller', 'a'), /hero__entradilla/);

  const { cuerpo, tipo } = multipart(formulario(brief, { 'propuesta.entradilla': '' }));
  const guardado = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(guardado.estado, 303);

  const html = leerPagina(cfg, 'taller', 'a');
  assert.ok(!html.includes('hero__entradilla'), 'la entradilla vacía dejó el bloque puesto');
  assert.ok(!html.includes('Se dice qué tiene y qué cuesta antes de empezar.'));
  assert.match(html, /Su carro, revisado antes de tocar/, 'se llevó por delante el resto de la portada');
});

test('vaciar un obligatorio se rechaza, no guarda nada y no recompone', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const antes = leerPagina(cfg, 'taller', 'a');

  const { cuerpo, tipo } = multipart(
    formulario(brief, { 'negocio.nombre': '', 'propuesta.titular': 'Esto no se puede guardar' })
  );
  const rechazo = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(rechazo.estado, 400);
  assert.match(rechazo.cuerpo, /no puede quedar vacío/);
  assert.match(rechazo.cuerpo, /name="negocio\.nombre"/, 'el formulario tiene que volver para corregirlo');

  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')), 'un rechazo no puede dejar ediciones.json');
  assert.equal(leerPagina(cfg, 'taller', 'a'), antes, 'un rechazo no puede recomponer la página');
});

test('cambiar el teléfono y el WhatsApp se ve en la página, no solo en ediciones.json', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const antes = leerPagina(cfg, 'taller', 'a');
  assert.match(antes, /\+57 300 214 5566/);

  const { cuerpo, tipo } = multipart(
    formulario(brief, { 'contacto.telefono': '+57 310 555 7788', 'contacto.whatsapp': '+57 310 555 7788' })
  );
  const guardado = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(guardado.estado, 303);

  const html = leerPagina(cfg, 'taller', 'a');
  assert.match(html, /\+57 310 555 7788/, 'el número nuevo no llegó a la página');
  assert.ok(!html.includes('+57 300 214 5566'), 'la página sigue enseñando el número viejo');
  // El enlace de WhatsApp se rehace con los dígitos nuevos.
  assert.match(html, /wa\.me\/573105557788/);
});

// --- C: la foto subida ----------------------------------------------------

test('subir un JPEG lo guarda en la obra, se compone en la página y no duplica al repetirlo', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));

  const primera = multipart(formulario(brief), [
    { campo: 'subir.ciudad', nombre: 'mi-medellin.jpg', tipo: 'image/jpeg', datos: JPEG },
  ]);
  const guardado = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo: primera.cuerpo, tipo: primera.tipo });
  assert.equal(guardado.estado, 303);

  const ediciones = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'ediciones.json'), 'utf8'));
  const archivo = ediciones.fotos.ciudad;
  assert.match(archivo, /^[0-9a-f]{32}\.jpg$/);
  assert.equal(ediciones.subidas.length, 1);
  assert.ok(fs.existsSync(path.join(cfg.obras, 'taller', 'img', archivo)));
  assert.match(leerPagina(cfg, 'taller', 'a'), new RegExp(`img/${archivo}`));
  assert.deepEqual(fs.readdirSync(path.join(cfg.obras, 'taller', 'img')), [archivo]);

  // La miniatura de la foto subida se sirve desde la carpeta de la obra.
  const servida = await pedir(`/obra/taller/foto/${archivo}`);
  assert.equal(servida.estado, 200);
  assert.deepEqual(servida.bytes, JPEG);

  // Subir la misma foto otra vez no crea un segundo archivo.
  const segunda = multipart(formulario(brief), [
    { campo: 'subir.hero', nombre: 'otra-vez.jpg', tipo: 'image/jpeg', datos: JPEG },
  ]);
  const otra = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo: segunda.cuerpo, tipo: segunda.tipo });
  assert.equal(otra.estado, 303);
  assert.deepEqual(fs.readdirSync(path.join(cfg.obras, 'taller', 'img')), [archivo]);
});

test('subir un archivo que no es imagen se rechaza y no deja nada escrito', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const { cuerpo, tipo } = multipart(formulario(brief), [
    { campo: 'subir.hero', nombre: 'foto.jpg', tipo: 'image/jpeg', datos: Buffer.from('<?php echo "no"; ?>') },
  ]);
  const r = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo, /no es una imagen/);
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'img')));
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')));
});

test('una sección de foto inventada se rechaza y no toca la obra', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const { cuerpo, tipo } = multipart(formulario(brief, { 'foto.portada': 'hero-taller.jpg' }));
  const r = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo, /no existe/);
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')));
});

test('una foto de fuera de la obra no se puede asignar', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const { cuerpo, tipo } = multipart(formulario(brief, { 'foto.hero': '../brief.json' }));
  const r = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo, /no está en esta obra/);
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')));
});

// --- E: el chat que edita ---------------------------------------------------

// El modelo simulado del chat: una sola respuesta, contada.
const modeloDeJuego = (objeto) => {
  const llamadas = [];
  return {
    llamadas,
    deps: {
      llamarModelo: async (args) => {
        llamadas.push(args);
        return { texto: typeof objeto === 'string' ? objeto : JSON.stringify(objeto) };
      },
    },
  };
};

const instruir = (pedir, texto) =>
  pedir('/obra/taller/editar/chat', {
    metodo: 'POST',
    cuerpo: `instruccion=${encodeURIComponent(texto)}`,
    tipo: 'application/x-www-form-urlencoded',
  });

test('el chat: una instrucción válida se aplica y se ve en la página', async () => {
  const modelo = modeloDeJuego({ operacion: 'campo', ruta: 'propuesta.titular', valor: 'Su carro, listo el mismo día' });
  const { cfg, pedir } = await arrancar({ deps: modelo.deps });
  const original = fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8');

  const aplicado = await instruir(pedir, 'cambia el titular a Su carro, listo el mismo día');
  assert.equal(aplicado.estado, 303, aplicado.cuerpo.slice(0, 400));
  assert.match(aplicado.cabeceras.location, /^\/obra\/taller\/editar\?chat=/);
  assert.equal(modelo.llamadas.length, 1, 'una instrucción es una llamada al modelo');

  // Se ve en las tres propuestas y en la final.
  for (const id of ['a', 'b', 'c']) {
    assert.match(leerPagina(cfg, 'taller', id), /Su carro, listo el mismo día/, `la propuesta ${id} no tiene el titular nuevo`);
  }
  const final = await pedir('/obra/taller/final');
  assert.match(final.cuerpo, /Su carro, listo el mismo día/);

  // Se guarda como la edición a mano: brief intacto y ediciones.json por ruta.
  assert.equal(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'), original);
  const ediciones = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'ediciones.json'), 'utf8'));
  assert.deepEqual(ediciones.campos, { 'propuesta.titular': 'Su carro, listo el mismo día' });

  // Y la pantalla del editor lo cuenta.
  const vuelta = await pedir(aplicado.cabeceras.location);
  assert.equal(vuelta.estado, 200);
  assert.match(vuelta.cuerpo, /Listo: «Titular de la portada» ahora dice/);
  assert.match(vuelta.cuerpo, /Deshacer el último cambio/);
});

test('el chat: una instrucción ambigua no toca nada y lo dice', async () => {
  const modelo = modeloDeJuego({ operacion: 'ninguna', motivo: 'No sé qué texto quieres cambiar.' });
  const { cfg, pedir } = await arrancar({ deps: modelo.deps });

  const respuesta = await instruir(pedir, 'hazlo más bonito');
  assert.equal(respuesta.estado, 200);
  assert.match(respuesta.cuerpo, /No sé qué texto quieres cambiar\./);
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')), 'una instrucción ambigua no puede guardar ediciones');
});

test('el chat: pedir HTML o pedir diseño se rechaza sin tocar la obra', async () => {
  const modelo = modeloDeJuego({ operacion: 'campo', ruta: 'propuesta.titular', valor: 'otra cosa' });
  const { cfg, pedir } = await arrancar({ deps: modelo.deps });

  const conHtml = await instruir(pedir, 'pon <h1>Su carro</h1> de titular');
  assert.equal(conHtml.estado, 200);
  assert.match(conHtml.cuerpo, /texto plano/);

  const conDiseno = await instruir(pedir, 'cámbiame la estructura a bloques duros');
  assert.equal(conDiseno.estado, 200);
  assert.match(conDiseno.cuerpo, /contenido, no el diseño/);

  assert.equal(modelo.llamadas.length, 0, 'ni el HTML ni el diseño gastan una llamada al modelo');
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')));
});

test('el chat: quitar un testimonio y deshacerlo vuelve a como estaba', async () => {
  const modelo = modeloDeJuego({ operacion: 'quitar_testimonio', indice: 1 });
  const { cfg, pedir } = await arrancar({ deps: modelo.deps });
  const antes = leerPagina(cfg, 'taller', 'a');

  const quitado = await instruir(pedir, 'quita el segundo testimonio');
  assert.equal(quitado.estado, 303);
  assert.ok(!leerPagina(cfg, 'taller', 'a').includes('Dejaron el carro andando el mismo día.'), 'el testimonio sigue ahí');

  const deshecho = await pedir('/obra/taller/editar/deshacer', { metodo: 'POST', cuerpo: '', tipo: 'application/x-www-form-urlencoded' });
  assert.equal(deshecho.estado, 303, deshecho.cuerpo.slice(0, 300));
  assert.equal(leerPagina(cfg, 'taller', 'a'), antes, 'deshacer no devolvió la página a como estaba');
});

test('el horario que el cliente escribe en el editor se ve en la página', async () => {
  const { cfg, pedir } = await arrancar();
  const brief = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'brief.json'), 'utf8'));
  const antes = leerPagina(cfg, 'taller', 'a');
  assert.ok(!antes.includes('Lunes a viernes de 8:00 a 16:00'));

  const horario = 'Lunes a viernes de 8:00 a 16:00';
  const { cuerpo, tipo } = multipart(formulario(brief, { 'contacto.horario': horario }));
  const guardado = await pedir('/obra/taller/editar', { metodo: 'POST', cuerpo, tipo });
  assert.equal(guardado.estado, 303, guardado.cuerpo.slice(0, 300));

  // Lo que el cliente escribió se lee en las tres propuestas, en el contacto y
  // en el pie, no solo en ediciones.json.
  for (const id of ['a', 'b', 'c']) {
    const html = leerPagina(cfg, 'taller', id);
    assert.ok(html.includes(horario), `la propuesta ${id} no imprime el horario`);
    assert.ok(html.slice(html.indexOf('<footer')).includes(horario), `el pie de la propuesta ${id} no trae el horario`);
  }

  const ediciones = JSON.parse(fs.readFileSync(path.join(cfg.obras, 'taller', 'ediciones.json'), 'utf8'));
  assert.equal(ediciones.campos['contacto.horario'], horario);
});

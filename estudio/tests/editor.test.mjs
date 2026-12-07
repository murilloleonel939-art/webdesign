// El editor del cliente, pieza por pieza.
//
// Estas pruebas fijan las cuatro cosas que se pueden romper sin que nadie mire:
// que el formulario enseñe el valor que hay puesto, que vaciar un campo opcional
// quite el bloque en vez de dejar un hueco, que un obligatorio vacío no guarde
// nada, y que las fotos se validen por sus bytes y no por su nombre.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  aplicarEdiciones,
  camposDeFormulario,
  editarDesdeFormulario,
  ErrorDeEdicion,
  guardarEdiciones,
  guardarFotoSubida,
  leerEdiciones,
  leerMultipart,
  mapaDeFotos,
  MAX_FOTO,
  paginaEditar,
  tipoDeImagen,
  valorEn,
} from '../lib/editor.mjs';
import { brief, JPEG, PNG } from './fixtures/editor-brief.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-editor-'));


const cfgDe = (datos) => ({
  datos,
  puerto: 0,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
});


// --- A: la pantalla -------------------------------------------------------

test('la pantalla del editor enseña todos los campos con su valor actual', () => {
  const html = paginaEditar({ slug: 'taller', nombre: 'Taller El Progreso', brief: brief(), fotos: brief().fotos });

  // Todos los campos editables, con su valor ya escrito.
  const esperados = [
    ['negocio.nombre', 'Taller El Progreso'],
    ['propuesta.titular', 'Su carro, revisado antes de tocar'],
    ['propuesta.entradilla', 'Se dice qué tiene y qué cuesta antes de empezar.'],
    ['contacto.telefono', '+57 300 214 5566'],
    ['contacto.whatsapp', '573002145566'],
    ['contacto.email', 'taller@elprogreso.co'],
    ['contacto.direccion', 'Calle 45 # 12-30, Laureles'],
    ['areas.0.titulo', 'Carros que vuelven a andar'],
    ['areas.0.problema', 'Un carro que no se revisa a tiempo termina costando el doble.'],
    ['areas.0.puntos.0.titulo', 'Diagnóstico primero'],
    ['areas.0.puntos.1.texto', 'El presupuesto se dice antes de empezar.'],
    ['areas.1.puntos.0.texto', 'Se entrega el mismo día.'],
    ['proceso.pasos.0.titulo', 'Se cuenta el caso'],
    ['proceso.pasos.2.texto', 'Con lo que se hizo por escrito.'],
    ['testimonios.0.texto', 'Me explicaron antes de cobrar.'],
    ['testimonios.0.autor', 'Marcela R.'],
    ['testimonios.2.detalle', 'Revisión, Envigado'],
  ];
  for (const [ruta, valor] of esperados) {
    assert.match(html, new RegExp(`name="${ruta.replace(/\./g, '\\.')}"`), `falta el campo ${ruta}`);
    assert.ok(html.includes(valor.replace(/&/g, '&amp;')), `el campo ${ruta} no enseña su valor actual`);
  }

  // Las cinco secciones con foto, con su miniatura y la opción de cambiarla.
  for (const seccion of ['hero', 'familia', 'comercial', 'proceso', 'ciudad']) {
    assert.match(html, new RegExp(`name="foto\\.${seccion}"`), `falta la sección de foto ${seccion}`);
    assert.match(html, new RegExp(`name="subir\\.${seccion}"`), `falta la subida de la sección ${seccion}`);
    assert.match(html, new RegExp(`type="file"`));
  }
  assert.match(html, /Ahora mismo: <b>hero-taller\.jpg<\/b>/);
  assert.match(html, /\/obra\/taller\/foto\/hero-taller\.jpg/);

  // Sin JavaScript y con multipart, que es lo que permite subir una foto.
  assert.ok(!/<script/i.test(html), 'la pantalla del editor mete script');
  assert.match(html, /enctype="multipart\/form-data"/);
  assert.match(html, /method="post"/);

  // Los testimonios de la obra salen los tres.
  assert.equal((html.match(/name="testimonios\.\d\.texto"/g) || []).length, 3);
});

test('la pantalla dice en una línea que se guardó', () => {
  const html = paginaEditar({ slug: 'taller', nombre: 'Taller', brief: brief(), guardado: true });
  assert.match(html, /Guardado\. Las tres propuestas se compusieron otra vez/);
  const sinGuardar = paginaEditar({ slug: 'taller', nombre: 'Taller', brief: brief() });
  assert.ok(!sinGuardar.includes('Guardado.'));
});

// --- B: aplicar las ediciones --------------------------------------------

test('aplicar una edición de texto cambia el brief aplicado y deja intacto el original', () => {
  const original = brief();
  const antes = JSON.stringify(original);
  const aplicado = aplicarEdiciones(original, { campos: { 'propuesta.titular': 'Su carro, listo el mismo día' } });

  assert.equal(aplicado.propuesta.titular, 'Su carro, listo el mismo día');
  assert.equal(valorEn(aplicado, 'areas.0.puntos.1.texto'), 'El presupuesto se dice antes de empezar.');
  assert.equal(JSON.stringify(original), antes, 'el brief original se modificó al aplicar la edición');
  assert.equal(original.propuesta.titular, 'Su carro, revisado antes de tocar');
});

test('cambiar el teléfono recalcula cómo se lee y el enlace de la llamada', () => {
  const aplicado = aplicarEdiciones(brief(), {
    campos: { 'contacto.telefono': '+57 310 555 7788', 'contacto.whatsapp': '+57 310 555 7788' },
  });
  assert.equal(aplicado.contacto.telefono_visible, '+57 310 555 7788');
  assert.equal(aplicado.contacto.telefono_enlace, '+573105557788');
  // El enlace de WhatsApp sale de los dígitos, no de lo que se escribió.
  assert.equal(aplicado.contacto.whatsapp, '573105557788');
  assert.equal(aplicado.contacto.whatsapp_enlace, 'https://wa.me/573105557788');
  assert.equal(aplicado.contacto.origen.whatsapp, 'dicho');

  // Y vaciarlo quita el número visible en vez de dejarlo con el viejo.
  const vacio = aplicarEdiciones(brief(), { campos: { 'contacto.telefono': null } });
  assert.equal(vacio.contacto.telefono_enlace, undefined);
  assert.equal(vacio.contacto.telefono_visible, undefined);
});

test('vaciar un campo opcional lo quita en vez de dejarlo vacío', () => {
  const aplicado = aplicarEdiciones(brief(), { campos: { 'propuesta.entradilla': null } });
  assert.equal(aplicado.propuesta.entradilla, undefined, 'la entradilla vacía se quedó puesta');
  assert.ok(!('entradilla' in aplicado.propuesta));

  // Un punto sin texto deja de existir: no se imprime un <li> vacío.
  const sinPunto = aplicarEdiciones(brief(), {
    campos: { 'areas.0.puntos.1.titulo': null, 'areas.0.puntos.1.texto': null },
  });
  assert.equal(sinPunto.areas[0].puntos.length, 1);
  assert.equal(sinPunto.areas[0].puntos[0].titulo, 'Diagnóstico primero');

  // Un testimonio sin voz se va de la lista: dejar el autor y un hueco de cita
  // vacío sería peor que no tenerlo.
  const sinTestimonio = aplicarEdiciones(brief(), {
    campos: {
      'testimonios.1.texto': null,
      'testimonios.1.autor': null,
      'testimonios.1.detalle': null,
    },
  });
  assert.equal(sinTestimonio.testimonios.length, 2);
  assert.equal(sinTestimonio.testimonios[1].autor, 'Sara M.');

  // Con vaciar solo el texto basta: el hueco del bloquequote no se imprime.
  const soloTexto = aplicarEdiciones(brief(), { campos: { 'testimonios.1.texto': null } });
  assert.equal(soloTexto.testimonios.length, 2);
  assert.ok(!soloTexto.testimonios.some((t) => t.autor === 'Julián P.'));
});

test('reasignar una foto mueve la que estaba en esa sección, sin perder ninguna', () => {
  const aplicado = aplicarEdiciones(brief(), { fotos: { hero: 'familia-taller.jpg' } });
  const mapa = mapaDeFotos(aplicado);
  assert.equal(mapa.get('hero'), 'familia-taller.jpg');
  assert.equal(mapa.get('familia'), 'hero-taller.jpg');
  assert.equal(aplicado.fotos.length, 5);
  assert.equal(new Set(aplicado.fotos.map((f) => f.seccion)).size, 5);
});

// --- C: del formulario a ediciones.json -----------------------------------

test('guardar sin cambiar nada deja ediciones.json vacío y con solo lo cambiado cuando cambia', () => {
  const campos = Object.fromEntries(camposDeFormulario(brief()).map((c) => [c.ruta, valorEn(brief(), c.ruta)]));
  const igual = editarDesdeFormulario({ brief: brief(), campos });
  assert.deepEqual(igual.ediciones.campos, {}, 'se guardaron campos que no cambiaron');
  assert.deepEqual(igual.ediciones.fotos, {});

  const cambiado = editarDesdeFormulario({
    brief: brief(),
    campos: { ...campos, 'propuesta.titular': 'Otro titular', 'contacto.telefono': '' },
  });
  assert.deepEqual(cambiado.ediciones.campos, {
    'propuesta.titular': 'Otro titular',
    'contacto.telefono': null,
  });
  assert.equal(cambiado.brief.contacto.telefono, undefined, 'el teléfono vacío se quedó puesto');
  assert.equal(cambiado.brief.propuesta.titular, 'Otro titular');
});

test('vaciar un campo obligatorio se rechaza y no se guarda nada', () => {
  const cfg = cfgDe(carpeta());
  fs.mkdirSync(path.join(cfg.obras, 'taller'), { recursive: true });

  assert.throws(
    () => editarDesdeFormulario({ brief: brief(), campos: { 'negocio.nombre': '' } }),
    (error) => error instanceof ErrorDeEdicion && /no puede quedar vacío/.test(error.message)
  );
  assert.throws(
    () => editarDesdeFormulario({ brief: brief(), campos: { 'propuesta.titular': '   ' } }),
    /no puede quedar vacío/
  );
  // Nada escrito en disco: ni ediciones.json ni una foto a medias.
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'taller', 'ediciones.json')));
});

test('ediciones.json guarda solo lo cambiado, aplicado encima del brief', () => {
  const cfg = cfgDe(carpeta());
  fs.mkdirSync(path.join(cfg.obras, 'obra'), { recursive: true });
  const { ediciones } = editarDesdeFormulario({
    brief: brief(),
    campos: { 'areas.1.titulo': 'Motos de barrio' },
  });
  guardarEdiciones(cfg, 'obra', ediciones);

  const leido = leerEdiciones(cfg, 'obra');
  assert.deepEqual(leido.campos, { 'areas.1.titulo': 'Motos de barrio' });
  assert.match(leido.actualizado_en, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(aplicarEdiciones(brief(), leido).areas[1].titulo, 'Motos de barrio');
  assert.equal(brief().areas[1].titulo, 'Motos de todo el día', 'el brief de partida no cambia');
});

// --- D: las fotos ---------------------------------------------------------

test('un JPEG válido se guarda con un nombre hecho de su contenido y se puede asignar', () => {
  const cfg = cfgDe(carpeta());
  fs.mkdirSync(path.join(cfg.obras, 'obra'), { recursive: true });

  const resultado = editarDesdeFormulario({
    brief: brief(),
    campos: {},
    archivos: [{ campo: 'subir.hero', nombre: 'mi-foto.jpg', tipo: 'image/jpeg', datos: JPEG }],
    guardarFoto: ({ datos, nombreOriginal }) => guardarFotoSubida({ cfg, slugObra: 'obra', datos, nombreOriginal }),
  });

  const archivo = resultado.ediciones.fotos.hero;
  assert.match(archivo, /^[0-9a-f]{32}\.jpg$/, 'el nombre no sale del hash del contenido');
  assert.equal(resultado.ediciones.subidas.length, 1);
  assert.equal(resultado.ediciones.subidas[0].tipo, 'image/jpeg');
  const enDisco = path.join(cfg.obras, 'obra', 'img', archivo);
  assert.ok(fs.existsSync(enDisco), 'la foto no se guardó en la carpeta de imágenes de la obra');
  assert.deepEqual(fs.readFileSync(enDisco), JPEG);
  assert.equal(mapaDeFotos(resultado.brief).get('hero'), archivo);
});

test('subir dos veces la misma foto no crea dos archivos', () => {
  const cfg = cfgDe(carpeta());
  fs.mkdirSync(path.join(cfg.obras, 'obra'), { recursive: true });
  const guardar = ({ datos, nombreOriginal }) => guardarFotoSubida({ cfg, slugObra: 'obra', datos, nombreOriginal });

  const una = editarDesdeFormulario({
    brief: brief(),
    campos: {},
    archivos: [{ campo: 'subir.hero', nombre: 'a.jpg', datos: JPEG }],
    guardarFoto: guardar,
  });
  const dos = editarDesdeFormulario({
    brief: brief(),
    campos: {},
    archivos: [{ campo: 'subir.ciudad', nombre: 'b.jpg', datos: JPEG }],
    guardarFoto: guardar,
  });

  assert.equal(una.ediciones.fotos.hero, dos.ediciones.fotos.ciudad, 'el mismo contenido tiene que dar el mismo nombre');
  assert.deepEqual(fs.readdirSync(path.join(cfg.obras, 'obra', 'img')), [una.ediciones.fotos.hero]);
});

test('una foto subida se puede poner después en cualquier otra sección', () => {
  const cfg = cfgDe(carpeta());
  fs.mkdirSync(path.join(cfg.obras, 'obra'), { recursive: true });
  const guardar = ({ datos, nombreOriginal }) => guardarFotoSubida({ cfg, slugObra: 'obra', datos, nombreOriginal });

  const primera = editarDesdeFormulario({
    brief: brief(),
    campos: {},
    archivos: [{ campo: 'subir.hero', nombre: 'a.jpg', datos: JPEG }],
    guardarFoto: guardar,
  });
  const archivo = primera.ediciones.fotos.hero;

  // Segundo guardado: la misma foto, ahora en la ciudad. Sin volver a subirla.
  const segunda = editarDesdeFormulario({
    brief: brief(),
    ediciones: primera.ediciones,
    campos: { 'foto.ciudad': archivo },
    guardarFoto: guardar,
  });
  assert.equal(mapaDeFotos(segunda.brief).get('ciudad'), archivo);
  assert.equal(mapaDeFotos(segunda.brief).get('hero'), 'ciudad-taller.jpg');
  assert.deepEqual(fs.readdirSync(path.join(cfg.obras, 'obra', 'img')), [archivo]);
});

test('subir algo que no es una imagen, o con la extensión mentida, se rechaza', () => {
  const cfg = cfgDe(carpeta());
  assert.throws(
    () => guardarFotoSubida({ cfg, slugObra: 'obra', datos: Buffer.from('<?php echo 1; ?>'), nombreOriginal: 'foto.jpg' }),
    (error) => error instanceof ErrorDeEdicion && /no es una imagen/.test(error.message)
  );
  assert.throws(
    () => guardarFotoSubida({ cfg, slugObra: 'obra', datos: Buffer.from('<html></html>'), nombreOriginal: 'foto.png' }),
    /no es una imagen/
  );
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'obra', 'img')));
  assert.equal(tipoDeImagen(Buffer.from('GIF89a000000')), null, 'un GIF no es JPEG, PNG ni WebP');
  assert.deepEqual(tipoDeImagen(JPEG), { ext: 'jpg', tipo: 'image/jpeg' });
  assert.deepEqual(tipoDeImagen(PNG), { ext: 'png', tipo: 'image/png' });
  // El Content-Type que diga el navegador no manda: manda el contenido.
  assert.throws(
    () =>
      editarDesdeFormulario({
        brief: brief(),
        archivos: [{ campo: 'subir.hero', nombre: 'foto.jpg', tipo: 'image/jpeg', datos: Buffer.from('no soy jpeg') }],
        guardarFoto: ({ datos, nombreOriginal }) => guardarFotoSubida({ cfg, slugObra: 'obra', datos, nombreOriginal }),
      }),
    /no es una imagen/
  );
});

test('una foto de más de 8 MB se rechaza', () => {
  const cfg = cfgDe(carpeta());
  const grande = Buffer.concat([JPEG, Buffer.alloc(MAX_FOTO)]);
  assert.ok(grande.length > MAX_FOTO);
  assert.throws(
    () => guardarFotoSubida({ cfg, slugObra: 'obra', datos: grande, nombreOriginal: 'grande.jpg' }),
    (error) => error instanceof ErrorDeEdicion && error.estado === 413 && /tope/.test(error.message)
  );
  assert.ok(!fs.existsSync(path.join(cfg.obras, 'obra', 'img')));
  assert.equal(MAX_FOTO, 8 * 1024 * 1024);
});

test('una sección inexistente, una foto de fuera o un nombre con ../ se rechazan', () => {
  const cfg = cfgDe(carpeta());
  assert.throws(
    () => editarDesdeFormulario({ brief: brief(), campos: { 'foto.portada': 'hero-taller.jpg' } }),
    /no existe/
  );
  assert.throws(
    () => editarDesdeFormulario({ brief: brief(), campos: { 'foto.../../x': 'hero-taller.jpg' } }),
    /no existe/
  );
  assert.throws(
    () => editarDesdeFormulario({ brief: brief(), campos: { 'foto.hero': '../../etc/passwd' } }),
    /no está en esta obra/
  );
  assert.throws(
    () =>
      editarDesdeFormulario({
        brief: brief(),
        archivos: [{ campo: 'subir.../../hero', nombre: 'x.jpg', datos: JPEG }],
        guardarFoto: ({ datos, nombreOriginal }) => guardarFotoSubida({ cfg, slugObra: 'obra', datos, nombreOriginal }),
      }),
    /no existe/
  );
  // Tampoco un campo que no está en la lista de lo editable.
  assert.throws(() => editarDesdeFormulario({ brief: brief(), campos: { 'estructura': 'bloques-duros' } }), /no se puede editar/);
});

// --- E: multipart, sin dependencias --------------------------------------

test('el lector de multipart separa campos y archivos, y no cree lo que diga el Content-Type', () => {
  const boundary = '----estudioPrueba';
  const cuerpo = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="propuesta.titular"\r\n\r\nOtro titular\r\n`),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="subir.hero"; filename="mentira.png"\r\nContent-Type: image/gif\r\n\r\n`
    ),
    JPEG,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  const { campos, archivos } = leerMultipart(cuerpo, `multipart/form-data; boundary=${boundary}`);
  assert.equal(campos['propuesta.titular'], 'Otro titular');
  assert.equal(archivos.length, 1);
  assert.equal(archivos[0].campo, 'subir.hero');
  assert.equal(archivos[0].nombre, 'mentira.png');
  assert.deepEqual(archivos[0].datos, JPEG);
  assert.equal(tipoDeImagen(archivos[0].datos).ext, 'jpg', 'la extensión del archivo no decide el formato');

  assert.throws(() => leerMultipart(cuerpo, 'multipart/form-data'), /boundary/);
});

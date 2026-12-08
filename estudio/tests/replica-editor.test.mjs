// El editor sobre una réplica.
//
// Las propuestas ya no son solo plantillas: una réplica se compone una vez con
// Chromium y después se rellena desde su esqueleto. Estas pruebas usan el
// replicador de verdad sobre una página real guardada en disco, y comprueban que
// editar un texto o una foto cambia la página sin abrir ningún navegador.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { guardarEdiciones, recomponerObra } from '../lib/editor.mjs';
import { editarConInstruccion } from '../lib/chat-editor.mjs';
import { moduloReplicador, NOMBRE_ESQUELETO } from '../lib/replica.mjs';
import { unirBrief } from '../lib/obra.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const REPLICADOR = path.resolve(AQUI, '..', '..', 'obras', 'replicador');
const FIXTURE = path.join(REPLICADOR, 'tests', 'fixtures', 'pagina-real.html');
const FOTOS = path.join(REPLICADOR, 'tests', 'fixtures', 'fotos');
const SLUG = 'taller-replica';

const contenido = {
  idioma: 'es-CO',
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller', ciudad: 'Medellín', pais: 'Colombia', alcance: 'Laureles' },
  propuesta: {
    titular: 'Carro o moto: primero se revisa, después se arregla',
    entradilla: 'El vehículo entra, se revisa y se dice qué se encontró antes de tocar nada.',
  },
  areas: [
    {
      id: 'carro',
      titulo: 'Mecánica de carro',
      puntos: [{ titulo: 'Diagnóstico primero', texto: 'Se dice qué tiene antes de cobrar.' }],
    },
  ],
  proceso: { pasos: [{ titulo: 'Se revisa', texto: 'Con escáner cuando hace falta.' }] },
  consulta: { boton: 'Pedir cita', opciones: ['Carro', 'Moto'] },
  seo: { titulo: 'Taller El Progreso · Medellín', descripcion: 'Taller en Laureles' },
  contacto: {
    telefono: '+57 300 214 5566',
    email: 'taller@elprogreso.co',
    direccion: 'Calle 45 # 12-30, Laureles',
    ciudad: 'Medellín',
    horario: 'Lunes a viernes, 8:00 a 18:00',
    origen: { telefono: 'inventado', email: 'inventado', direccion: 'inventado', maps: 'inventado' },
  },
  fotos: [
    { archivo: 'hero.jpg', seccion: 'hero', alt: 'Portada del taller' },
    { archivo: 'ciudad.jpg', seccion: 'ciudad', alt: 'Medellín' },
  ],
};

function preparar() {
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-replica-editor-'));
  const cfg = {
    datos,
    puerto: 0,
    sesiones: path.join(datos, 'sesiones'),
    obras: path.join(datos, 'obras'),
    biblioteca: path.join(datos, 'biblioteca'),
    mediciones: path.join(datos, 'mediciones'),
    replicador: REPLICADOR,
  };
  const directorio = path.join(cfg.obras, SLUG);
  fs.mkdirSync(directorio, { recursive: true });
  fs.mkdirSync(cfg.biblioteca, { recursive: true });

  // Dos fotos reales de la biblioteca de prueba, con los nombres del brief.
  const disponibles = fs.readdirSync(FOTOS).filter((n) => /\.(jpe?g|png)$/i.test(n));
  fs.copyFileSync(path.join(FOTOS, disponibles[0]), path.join(cfg.biblioteca, 'hero.jpg'));
  fs.copyFileSync(path.join(FOTOS, disponibles[1]), path.join(cfg.biblioteca, 'ciudad.jpg'));

  const brief = unirBrief(contenido, { fotos: contenido.fotos, encargo: { negocio: contenido.negocio } });
  fs.writeFileSync(path.join(directorio, 'brief.json'), `${JSON.stringify(brief, null, 2)}\n`);
  fs.writeFileSync(
    path.join(directorio, 'informe.json'),
    `${JSON.stringify(
      {
        tono: { valor: 'neutro' },
        kit_diseno: null,
        propuestas: [
          {
            id: 'a',
            letra: 'A',
            estructura: 'editorial-asimetrica',
            origen: 'replica',
            referencia_url: pathToFileURL(FIXTURE).href,
            referencia_dominio: 'local',
          },
        ],
      },
      null,
      2
    )}\n`
  );

  return { cfg, directorio, brief };
}

// El esqueleto se captura una vez, como en la corrida real.
const listo = (async () => {
  const { cfg, directorio, brief } = preparar();
  const { capturarEsqueleto } = await moduloReplicador(cfg);
  await capturarEsqueleto({ url: pathToFileURL(FIXTURE).href, destino: path.join(directorio, 'a', NOMBRE_ESQUELETO) });
  await recomponerObra({ cfg, slugObra: SLUG });
  return { cfg, directorio, brief };
})();

const leerIndex = (directorio) => fs.readFileSync(path.join(directorio, 'a', 'index.html'), 'utf8');

test('la propuesta replicada se recompone sin abrir Chromium', async () => {
  const { cfg, directorio } = await listo;
  // El proceso que recompone no tiene navegador: si lo necesitara, fallaría.
  const antes = process.env.CHROMIUM_PATH;
  process.env.CHROMIUM_PATH = '/nonexistent/chromium';
  try {
    await recomponerObra({ cfg, slugObra: SLUG });
  } finally {
    if (antes === undefined) delete process.env.CHROMIUM_PATH;
    else process.env.CHROMIUM_PATH = antes;
  }

  const html = leerIndex(directorio);
  assert.ok(html.includes(contenido.propuesta.titular), 'la réplica no tiene nuestro titular');
  assert.ok(!/@@rep:/.test(html), 'quedaron marcadores sin rellenar');
  assert.ok(fs.existsSync(path.join(directorio, 'a', NOMBRE_ESQUELETO, 'plantilla.html')), 'el esqueleto se perdió');
});

test('guardar un texto cambia la réplica', async () => {
  const { cfg, directorio } = await listo;
  guardarEdiciones(cfg, SLUG, {
    campos: { 'propuesta.titular': 'Moto o carro: se revisa primero y se dice qué tiene' },
  });
  await recomponerObra({ cfg, slugObra: SLUG });

  const html = leerIndex(directorio);
  assert.ok(html.includes('Moto o carro: se revisa primero y se dice qué tiene'), 'el titular editado no aparece');
  assert.ok(
    !html.includes(contenido.propuesta.titular),
    'el titular viejo sigue en la réplica después de guardar'
  );
});

test('cambiar una foto cambia la réplica', async () => {
  const { cfg, directorio } = await listo;
  const srcs = (html) => [...html.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/gi)].map((m) => m[1]);

  // Cómo estaba antes de tocar nada.
  guardarEdiciones(cfg, SLUG, {});
  await recomponerObra({ cfg, slugObra: SLUG });
  const antes = srcs(leerIndex(directorio));
  assert.ok(antes.length > 0, 'la réplica no tiene imágenes');

  // La portada pasa a ser la otra foto de la biblioteca.
  guardarEdiciones(cfg, SLUG, { fotos: { hero: 'ciudad.jpg' } });
  await recomponerObra({ cfg, slugObra: SLUG });
  const despues = srcs(leerIndex(directorio));

  assert.notDeepEqual(despues, antes, `la foto no cambió: sigue ${antes.join(', ')}`);
  for (const src of despues) {
    assert.ok(fs.existsSync(path.join(directorio, 'a', src)), `la foto ${src} no se copió`);
  }
});

test('el chat aplica sobre la réplica', async () => {
  const { cfg, directorio, brief } = await listo;
  const nuevo = 'Lo revisamos primero y luego decides';
  const llamar = async () => ({
    texto: JSON.stringify({ operacion: 'campo', ruta: 'propuesta.titular', valor: nuevo }),
  });

  const resultado = await editarConInstruccion({ instruccion: `cambia el titular a ${nuevo}`, brief, llamar });
  assert.equal(resultado.aplicado, true, resultado.mensaje);
  guardarEdiciones(cfg, SLUG, resultado.ediciones);
  await recomponerObra({ cfg, slugObra: SLUG });

  assert.ok(leerIndex(directorio).includes(nuevo), 'el chat no llegó a la réplica');
});

test('lo guardado en ediciones.json se vuelve a aplicar al reabrir', async () => {
  const { cfg, directorio } = await listo;
  const texto = 'Queda guardado y vuelve al reabrir';
  guardarEdiciones(cfg, SLUG, { campos: { 'propuesta.entradilla': texto } });

  // «Reabrir»: otra corrida de recomposición lee ediciones.json del disco.
  await recomponerObra({ cfg, slugObra: SLUG });
  const html = leerIndex(directorio);
  assert.ok(html.includes(texto), 'la edición guardada no se aplicó al reabrir');

  const ediciones = JSON.parse(fs.readFileSync(path.join(directorio, 'ediciones.json'), 'utf8'));
  assert.equal(ediciones.campos['propuesta.entradilla'], texto);
});

// --- una obra con las dos clases de propuesta ------------------------------

test('con una propuesta réplica y otra plantilla, el editor recompone las dos', async () => {
  const { brief: briefDelGenerador, JPEG } = await import('./fixtures/editor-brief.mjs');
  const GENERADOR = path.resolve(AQUI, '..', '..', 'obras', 'generador');
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-mixta-'));
  const cfg = {
    datos,
    puerto: 0,
    sesiones: path.join(datos, 'sesiones'),
    obras: path.join(datos, 'obras'),
    biblioteca: path.join(datos, 'biblioteca'),
    mediciones: path.join(datos, 'mediciones'),
    replicador: REPLICADOR,
    generador: GENERADOR,
  };
  const directorio = path.join(cfg.obras, 'mixta');
  fs.mkdirSync(directorio, { recursive: true });
  fs.mkdirSync(cfg.biblioteca, { recursive: true });

  const briefCompleto = briefDelGenerador();
  for (const foto of briefCompleto.fotos) {
    fs.writeFileSync(path.join(cfg.biblioteca, foto.archivo), JPEG);
  }
  fs.writeFileSync(path.join(directorio, 'brief.json'), `${JSON.stringify(briefCompleto, null, 2)}\n`);

  const informe = {
    tono: { valor: 'neutro' },
    kit_diseno: null,
    propuestas: [
      { id: 'a', letra: 'A', estructura: 'editorial-asimetrica', origen: 'replica', referencia_url: pathToFileURL(FIXTURE).href },
      { id: 'b', letra: 'B', estructura: 'banda-fotografica', origen: 'plantilla' },
    ],
  };
  fs.writeFileSync(path.join(directorio, 'informe.json'), `${JSON.stringify(informe, null, 2)}\n`);

  const { capturarEsqueleto } = await moduloReplicador(cfg);
  await capturarEsqueleto({ url: pathToFileURL(FIXTURE).href, destino: path.join(directorio, 'a', NOMBRE_ESQUELETO) });

  const { propuestas } = await recomponerObra({ cfg, slugObra: 'mixta' });
  assert.equal(propuestas.length, 2);

  const replica = fs.readFileSync(path.join(directorio, 'a', 'index.html'), 'utf8');
  const plantilla = fs.readFileSync(path.join(directorio, 'b', 'index.html'), 'utf8');
  assert.ok(replica.includes(briefCompleto.propuesta.titular), 'la réplica no lleva el titular del brief');
  assert.ok(plantilla.includes(briefCompleto.propuesta.titular), 'la plantilla no lleva el titular del brief');
  assert.ok(!/@rep:/.test(replica) && !/@rep:/.test(plantilla), 'quedaron marcadores');
  // Cada una se recompuso con su motor: la réplica no tiene el CSS del generador.
  assert.ok(fs.existsSync(path.join(directorio, 'a', 'css', 'estilo.css')));
  assert.ok(fs.existsSync(path.join(directorio, 'b', 'css', 'estilos.css')));
});

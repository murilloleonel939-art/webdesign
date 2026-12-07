// El circuito del juicio visual, cerrado: el estudio captura su propia obra
// publicada, la juzga y la compara contra la referencia mejor puntuada.
//
// El defecto que cierran estas pruebas: `juzgarObra` existía y estaba probado,
// pero nadie lo llamaba con una captura, así que en producción toda obra nueva
// salía con `"juicio": null` y el juez nunca llegó a mirar una página.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { crearAlmacen } from '../lib/sesiones.mjs';
import { ejecutarTrabajo, trabajoNuevo } from '../lib/trabajo.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-captura-'));

const cfgDe = (datos) => ({
  datos,
  puerto: 4500,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
  calificador: path.join(datos, 'calificador-inexistente'),
  generador: path.join(datos, 'generador-inexistente'),
  busqueda: { serper: 'k', brave: 'k' },
  unsplash: 'k',
});

const encargo = {
  negocio: { nombre: 'Floristería La Orquídea', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia', alcance: 'local' },
  areas: [
    { id: 'ramos', titulo: 'ramos de flores' },
    { id: 'eventos', titulo: 'flores para eventos' },
  ],
  vende_a: 'ambas',
};

const sesionDe = () => ({
  id: 'abc-123-abc-123-abc-123',
  estado: 'trabajando',
  mensajes: [{ rol: 'cliente', texto: 'quiero una web para mi floristería en Bogotá' }],
  encargo,
  obra: null,
  trabajo: trabajoNuevo(),
});

// Dependencias falsas salvo las que la prueba necesita observar.
function depsFalsas({ capturarObra = null, juzgarObra = null, medir = null } = {}) {
  const llamadas = { capturar: [], juzgar: [] };
  return {
    llamadas,
    buscar: async ({ q }) => ({
      motor: 'serper',
      resultados: [{ url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' }],
      error: null,
    }),
    medirEnSerie:
      medir ||
      (async (urls, { alMedir }) => {
        const mediciones = urls.map((url, i) => {
          const m = { url, ok: true, nota: 8 + i / 10, error: null, slug: `ref-${i}`, captura: null };
          if (alMedir) alMedir(m, i + 1);
          return m;
        });
        return mediciones;
      }),
    conseguirFotos: async () => ({
      fotos: [
        { archivo: 'hero.jpg', seccion: 'hero', alt: 'Ramo', etiquetas: ['hero'], credito: { fotografo: 'A' }, unsplash: { id: 'a' } },
      ],
      descartes: [],
    }),
    pedirContenido: async () => ({
      brief: {
        negocio: { nombre: 'Floristería La Orquídea', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
        areas: [{ id: 'ramos', titulo: 'Ramos', puntos: [{ texto: 'x' }] }],
        propuesta: { titular: 'Titular', entradilla: 'Entradilla' },
        seo: { titulo: 'Ramos', descripcion: 'Floristería' },
        fotos: [],
      },
      intentos: [{ intento: 1, ok: true }],
    }),
    componerObra: async ({ brief, destino }) => {
      fs.mkdirSync(destino, { recursive: true });
      fs.writeFileSync(path.join(destino, 'index.html'), `<h1>${brief.negocio.nombre}</h1>`);
      return {
        directorio: destino,
        index: path.join(destino, 'index.html'),
        secciones: ['heroe'],
        orden: ['heroe'],
        archivos: [],
        meta: { nombre: 'editorial-asimetrica' },
      };
    },
    llamarModelo: async () => ({ texto: '{}' }),
    ...(capturarObra
      ? {
          capturarObra: async (args) => {
            llamadas.capturar.push(args);
            return capturarObra(args);
          },
        }
      : {}),
    ...(juzgarObra
      ? {
          juzgarObra: async (args) => {
            llamadas.juzgar.push(args);
            return juzgarObra(args);
          },
        }
      : {}),
  };
}

const sesionLista = (cfg) => {
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });
  return { almacen, sesion };
};

const juicioFalso = {
  obra: { captura: 'captura-escritorio.png', impacto: 7, promesa: 8, confianza: 5, contacto: 6, veredicto: 'Vende.', motivos: [] },
  contra_referencia: { mejor: 'A', por_eje: { impacto: { a: 7, b: 6, mejor: 'A' } } },
  referencia_url: 'https://referencia.com/',
};

test('la obra publicada se captura, se juzga y se compara en el mismo flujo', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);

  const deps = depsFalsas({
    capturarObra: async ({ directorio, slug }) => {
      // El medidor real deja el PNG en la carpeta de la obra.
      const destino = path.join(directorio, 'captura-escritorio.png');
      fs.writeFileSync(destino, 'png-capturado');
      return { ok: true, url: `http://127.0.0.1:4500/obra/${slug}`, captura: destino, nota: 8.4 };
    },
    juzgarObra: async () => juicioFalso,
  });

  const { almacen, sesion } = sesionLista(cfg);
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  // Tres propuestas, tres capturas: la página de opciones necesita la de cada una.
  assert.equal(deps.llamadas.capturar.length, 3, 'se capturan las tres propuestas');
  assert.deepEqual(
    deps.llamadas.capturar.map((c) => c.propuesta),
    ['a', 'b', 'c'],
    'cada captura dice de qué propuesta es'
  );
  const capturada = deps.llamadas.capturar[0];
  assert.equal(capturada.slug, sesion.obra.slug);
  assert.equal(capturada.puerto, 4500);
  assert.ok(fs.existsSync(path.join(capturada.directorio, 'captura-escritorio.png')));

  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.equal(informe.juicio.obra.impacto, 7);
  assert.equal(informe.juicio.obra.promesa, 8);
  assert.equal(informe.juicio.contra_referencia.mejor, 'A');
  assert.deepEqual(informe.juicio.contra_referencia.por_eje.impacto, { a: 7, b: 6, mejor: 'A' });
});

test('el juez recibe la referencia mejor puntuada, no la primera', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);

  let medidas = [];
  const deps = depsFalsas({
    medir: async (urls, { alMedir }) => {
      medidas = urls.slice(0, 3);
      const notas = [6.1, 9.2, 7.4];
      const mediciones = urls.slice(0, 3).map((url, i) => {
        const m = { url, ok: true, nota: notas[i], error: null, slug: `ref-${i}`, captura: `/tmp/ref-${i}.png` };
        if (alMedir) alMedir(m, i + 1);
        return m;
      });
      return mediciones;
    },
    capturarObra: async ({ directorio }) => {
      const destino = path.join(directorio, 'captura-escritorio.png');
      fs.writeFileSync(destino, 'png');
      return { ok: true, captura: destino, nota: 8 };
    },
    juzgarObra: async () => juicioFalso,
  });

  const { almacen, sesion } = sesionLista(cfg);
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  // Tres propuestas × una pasada del juez (las pruebas bajan LIMITES): tres juicios.
  assert.equal(deps.llamadas.juzgar.length, 3);
  assert.equal(
    deps.llamadas.juzgar[0].referencia.url,
    medidas[1],
    `se comparó contra la referencia equivocada: ${JSON.stringify(deps.llamadas.juzgar[0].referencia)}`
  );
});

test('si la captura falla, la obra se publica igual y el informe dice por qué', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);

  const deps = depsFalsas({
    capturarObra: async () => ({ ok: false, nota: null, error: 'Timeout de 60 s' }),
    // El juez real no juzga sin captura: devuelve null.
    juzgarObra: async () => null,
  });

  const { almacen, sesion } = sesionLista(cfg);
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo', 'un fallo del juez no puede impedir la entrega');
  const dir = path.join(cfg.obras, sesion.obra.slug);
  assert.ok(fs.existsSync(path.join(dir, 'index.html')), 'la página del cliente existe');

  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.juicio.obra, null);
  assert.equal(informe.juicio.contra_referencia, null);
  assert.equal(informe.juicio.captura.ok, false);
  assert.match(informe.juicio.captura.error, /Timeout de 60 s/);
  assert.ok(informe.candidatos.some((c) => typeof c.nota === 'number'), 'la nota de la rúbrica sigue igual');
});

test('si capturarObra lanza, la corrida termina lista y el informe lo registra', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);

  const deps = depsFalsas({
    capturarObra: async () => {
      throw new Error('murió el lanzador');
    },
    // Without a capture the real judge returns null; it never invents grades.
    juzgarObra: async () => null,
  });

  const { almacen, sesion } = sesionLista(cfg);
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.equal(informe.juicio.captura.ok, false);
  assert.match(informe.juicio.captura.error, /murió el lanzador/);
});

test('si juzgarObra lanza, el informe guarda el error en su sitio', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);

  const deps = depsFalsas({
    capturarObra: async ({ directorio }) => {
      const destino = path.join(directorio, 'captura-escritorio.png');
      fs.writeFileSync(destino, 'png');
      return { ok: true, captura: destino, nota: 8 };
    },
    juzgarObra: async () => {
      throw new Error('sin juez disponible');
    },
  });

  const { almacen, sesion } = sesionLista(cfg);
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.match(informe.juicio.obra.error, /sin juez/);
  assert.equal(informe.juicio.captura.ok, true);
});

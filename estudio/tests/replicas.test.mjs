// Las tres propuestas salen de tres páginas reales, no de tres plantillas.
//
// Lo que se fija aquí:
//   · la elección de referencias es determinista: mejor nota técnica, sin repetir
//     dominio, y no depende de ningún modelo;
//   · tres referencias utilizables dan tres réplicas con estructura distinta;
//   · con una sola referencia utilizable, las otras dos son plantilla y el
//     informe lo dice con letras y nombres;
//   · ninguna propuesta repite dominio;
//   · cada propuesta del informe lleva `referencia_url` y `origen`.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';

import { crearAlmacen } from '../lib/sesiones.mjs';
import {
  ejecutarTrabajo,
  fraseDeOrigenes,
  referenciasParaReplicar,
  trabajoNuevo,
} from '../lib/trabajo.mjs';
import { dominioDe } from '../lib/replica.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-replicas-'));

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

const encargo = {
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller', ciudad: 'Medellín', pais: 'Colombia', alcance: 'Laureles' },
  areas: [{ id: 'carro', titulo: 'Mecánica de carro' }],
  vende_a: 'personas',
};

const sesionDe = () => ({
  id: 'abc-123-abc-123-abc-123',
  estado: 'trabajando',
  mensajes: [{ rol: 'cliente', texto: 'necesito la web del taller' }],
  encargo,
  obra: null,
  trabajo: trabajoNuevo(),
});

// Seis mediciones como las de una corrida real: notas distintas y un par de
// dominios repetidos, para probar que no se repite dominio.
const MEDICIONES = [
  { url: 'https://vehifrenos.com/mecanica-general', ok: true, nota: 8.2 },
  { url: 'https://autoreel.co/servicio', ok: true, nota: 7.3 },
  { url: 'https://www.mecaires.com/', ok: true, nota: 6.1 },
  { url: 'https://multicar.com.co/servicios', ok: true, nota: 7.6 },
  { url: 'https://www.vehifrenos.com/otra', ok: true, nota: 8.0 },
  { url: 'https://roto.com/', ok: false, nota: null },
];

function depsFalsas({ mediciones = MEDICIONES, replicar = null, componer = null } = {}) {
  const llamadas = { replicar: [], componer: [] };
  return {
    llamadas,
    buscar: async ({ q }) => ({
      motor: 'serper',
      resultados: [{ url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' }],
      error: null,
    }),
    medirEnSerie: async (urls) => mediciones,
    conseguirFotos: async () => ({
      fotos: [
        { archivo: 'hero-a.jpg', seccion: 'hero', alt: 'Portada', etiquetas: ['hero'], credito: { fotografo: 'A' } },
        { archivo: 'ciudad-b.jpg', seccion: 'ciudad', alt: 'Medellín', etiquetas: ['ciudad'], credito: { fotografo: 'B' } },
      ],
      descartes: [],
    }),
    pedirContenido: async () => ({
      brief: {
        negocio: { nombre: 'Taller El Progreso', tipo: 'taller', ciudad: 'Medellín', pais: 'Colombia' },
        areas: [{ id: 'carro', titulo: 'Mecánica de carro', puntos: [{ titulo: 'Diagnóstico', texto: 'Primero se revisa.' }] }],
        propuesta: { titular: 'Carro o moto: primero se revisa', entradilla: 'Se dice qué tiene antes de tocar nada.' },
        seo: { titulo: 'Taller El Progreso', descripcion: 'Taller en Laureles' },
        fotos: [],
      },
      intentos: [{ intento: 1, ok: true }],
    }),
    componerObra: async (args) => {
      llamadas.componer.push(args);
      if (componer) return componer(args);
      fs.mkdirSync(args.destino, { recursive: true });
      fs.writeFileSync(path.join(args.destino, 'index.html'), `<h1>plantilla ${args.estructura}</h1>`);
      return {
        directorio: args.destino,
        index: path.join(args.destino, 'index.html'),
        secciones: ['heroe', 'consulta'],
        orden: ['heroe', 'consulta'],
        archivos: [],
        meta: { nombre: args.estructura },
      };
    },
    llamarModelo: async () => ({ texto: '{}' }),
    ...(replicar ? { replicarPropuesta: async (args) => {
      llamadas.replicar.push(args);
      return replicar(args, llamadas.replicar.length);
    } } : {}),
  };
}

async function correr({ mediciones = MEDICIONES, replicar = null } = {}) {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  fs.mkdirSync(cfg.sesiones, { recursive: true });
  fs.mkdirSync(cfg.biblioteca, { recursive: true });
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    mediciones,
    replicar:
      replicar ||
      ((args, n) => {
        fs.mkdirSync(args.destino, { recursive: true });
        fs.writeFileSync(path.join(args.destino, 'index.html'), `<h1>réplica ${n}</h1>`);
        return {
          directorio: args.destino,
          index: path.join(args.destino, 'index.html'),
          archivos: [],
          secciones: [],
          orden: [],
          meta: { nombre: `replica:${dominioDe(args.url)}` },
          referencia: { url: args.url, dominio: dominioDe(args.url) },
          esqueleto: { huella: 'x' },
        };
      }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  return { cfg, sesion, deps, informe };
}

// --- la elección, sola ------------------------------------------------------

test('las referencias se eligen por nota técnica, sin repetir dominio y sin modelo', () => {
  const elegidas = referenciasParaReplicar(MEDICIONES, 3);
  assert.deepEqual(
    elegidas.map((r) => r.dominio),
    ['vehifrenos.com', 'multicar.com.co', 'autoreel.co'],
    'no son las tres mejores con dominios distintos'
  );
  assert.deepEqual(elegidas.map((r) => r.nota), [8.2, 7.6, 7.3]);

  // Determinista: el mismo conjunto en otro orden da lo mismo.
  const alReves = [...MEDICIONES].reverse();
  assert.deepEqual(referenciasParaReplicar(alReves, 3), elegidas);

  // Y con menos mediciones útiles, menos referencias: no se inventa ninguna.
  assert.equal(referenciasParaReplicar([MEDICIONES[0]], 3).length, 1);
  assert.equal(referenciasParaReplicar([], 3).length, 0);
});

test('la frase del informe nombra cada propuesta y su motivo', () => {
  const frase = fraseDeOrigenes([
    { letra: 'A', origen: 'replica', referencia_dominio: 'vehifrenos.com' },
    { letra: 'B', origen: 'plantilla', motivo_origen: 'no hubo una segunda referencia utilizable' },
  ]);
  assert.match(frase, /A es réplica de vehifrenos\.com/);
  assert.match(frase, /B es plantilla porque no hubo una segunda referencia utilizable/);
});

// --- la corrida completa ----------------------------------------------------

test('tres referencias distintas producen tres réplicas con estructura distinta', async () => {
  const { deps, informe } = await correr();

  assert.equal(deps.llamadas.replicar.length, 3, 'no se replicó una vez por propuesta');
  assert.equal(deps.llamadas.componer.length, 0, 'se cayó a plantilla sin motivo');

  const urls = informe.propuestas.map((p) => p.referencia_url);
  assert.equal(new Set(urls).size, 3, 'alguna propuesta repitió referencia');
  assert.deepEqual(
    informe.propuestas.map((p) => p.origen),
    ['replica', 'replica', 'replica']
  );

  for (const propuesta of informe.propuestas) {
    assert.ok(propuesta.referencia_url, `la propuesta ${propuesta.letra} no trae referencia_url`);
    assert.equal(propuesta.origen, 'replica');
    assert.equal(propuesta.motivo_origen, null);
  }

  // Y la página de opciones las presenta por su referencia.
  const opciones = fs.readFileSync(
    path.join(deps.llamadas.replicar[0].destino, '..', 'informe.json'),
    'utf8'
  );
  assert.ok(opciones.includes('"referencia_url"'));
});

test('con una sola referencia utilizable, dos propuestas son plantilla y el informe lo dice', async () => {
  // Solo una medición buena: las otras dos propuestas se generan con plantilla.
  const una = [{ url: 'https://vehifrenos.com/mecanica-general', ok: true, nota: 8.2 }];
  const { deps, informe } = await correr({ mediciones: una });

  assert.equal(deps.llamadas.replicar.length, 1);
  assert.equal(deps.llamadas.componer.length, 2);

  const porLetra = Object.fromEntries(informe.propuestas.map((p) => [p.letra, p]));
  assert.equal(porLetra.A.origen, 'replica');
  assert.equal(porLetra.B.origen, 'plantilla');
  assert.equal(porLetra.C.origen, 'plantilla');
  assert.match(porLetra.B.motivo_origen, /no hubo una segunda referencia utilizable/);
  assert.match(porLetra.C.motivo_origen, /no hubo una tercera referencia utilizable/);
  assert.match(informe.replicas.frase, /B es plantilla porque no hubo una segunda referencia utilizable/);
  assert.equal(informe.replicas.replicadas, 1);
  assert.equal(informe.replicas.plantillas, 2);
});

test('una réplica que falla cae a plantilla y el informe dice cuál y por qué', async () => {
  let primera = true;
  const { informe } = await correr({
    replicar: (args, n) => {
      if (primera) {
        primera = false;
        throw new Error('no encontré el sitio');
      }
      fs.mkdirSync(args.destino, { recursive: true });
      fs.writeFileSync(path.join(args.destino, 'index.html'), '<h1>réplica</h1>');
      return {
        directorio: args.destino,
        index: path.join(args.destino, 'index.html'),
        archivos: [],
        secciones: [],
        orden: [],
        meta: {},
        referencia: { url: args.url, dominio: dominioDe(args.url) },
      };
    },
  });

  const a = informe.propuestas.find((p) => p.letra === 'A');
  assert.equal(a.origen, 'plantilla');
  assert.match(a.motivo_origen, /la réplica de vehifrenos\.com falló: no encontré el sitio/);
  assert.equal(informe.propuestas.filter((p) => p.origen === 'replica').length, 2);
});

test('ninguna propuesta repite dominio', async () => {
  const { informe } = await correr();
  const dominios = informe.propuestas.map((p) => p.referencia_dominio);
  assert.equal(new Set(dominios).size, dominios.length, `dominios repetidos: ${dominios.join(', ')}`);
});

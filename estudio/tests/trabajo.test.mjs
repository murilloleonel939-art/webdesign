import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { crearAlmacen } from '../lib/sesiones.mjs';
import { ejecutarTrabajo, trabajoNuevo, FASES } from '../lib/trabajo.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-trabajo-'));

const cfgDe = (datos) => ({
  datos,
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
  negocio: { nombre: 'Berrocal & Sierra', tipo: 'despacho de abogados', ciudad: 'Bogotá', pais: 'Colombia', alcance: 'local' },
  areas: [
    { id: 'familia', titulo: 'divorcios' },
    { id: 'comercial', titulo: 'derecho comercial' },
  ],
  vende_a: 'ambas',
};

const sesionDe = () => ({
  id: 'abc-123-abc-123-abc-123',
  estado: 'trabajando',
  mensajes: [{ rol: 'cliente', texto: 'tengo un buffet de abogados en Bogotá y hago divorcios y comercial' }],
  encargo,
  obra: null,
  trabajo: trabajoNuevo(),
});

// Todas las dependencias falsas: ni red, ni modelo, ni Chromium.
function depsFalsas({ buscar = null, componer = null, contenido = null } = {}) {
  const llamadas = { buscar: [], medir: [], fotos: 0, contenido: 0 };
  return {
    llamadas,
    buscar: async ({ q }) => {
      llamadas.buscar.push(q);
      return (
        buscar?.(q) || {
          motor: 'serper',
          resultados: [
            { url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' },
            { url: 'https://indeed.com/x', titulo: 'empleo' },
          ],
          error: null,
        }
      );
    },
    medirEnSerie: async (urls, { alMedir }) => {
      llamadas.medir.push(...urls);
      const mediciones = urls.map((url, i) => {
        const m = { url, ok: true, nota: 8 + i / 10, error: null };
        if (alMedir) alMedir(m, i + 1);
        return m;
      });
      return mediciones;
    },
    conseguirFotos: async () => {
      llamadas.fotos += 1;
      return {
        fotos: [
          { archivo: 'hero-a.jpg', seccion: 'hero', alt: 'Alguien esperando', etiquetas: ['hero'], credito: { fotografo: 'A' }, unsplash: { id: 'a' } },
          { archivo: 'ciudad-b.jpg', seccion: 'ciudad', alt: 'Bogotá', etiquetas: ['ciudad'], credito: { fotografo: 'B' }, unsplash: { id: 'b' } },
        ],
        descartes: [],
      };
    },
    pedirContenido: async () => {
      llamadas.contenido += 1;
      if (typeof contenido === 'function') return contenido();
      return (
        contenido || {
          brief: {
            negocio: { nombre: 'Berrocal & Sierra', tipo: 'despacho', ciudad: 'Bogotá', pais: 'Colombia' },
            areas: [{ id: 'familia', titulo: 'Divorcios', puntos: [{ texto: 'Qué se decide.' }] }],
            propuesta: { titular: 'Un titular', entradilla: 'Una entradilla' },
            seo: { titulo: 'Divorcios', descripcion: 'Despacho' },
            fotos: [],
          },
          intentos: [{ intento: 1, ok: true }],
        }
      );
    },
    componerObra: async ({ brief, estructura, destino }) => {
      if (componer) return componer({ brief, estructura, destino });
      fs.mkdirSync(destino, { recursive: true });
      fs.writeFileSync(path.join(destino, 'index.html'), `<h1>${brief.negocio.nombre}</h1>`);
      return {
        directorio: destino,
        index: path.join(destino, 'index.html'),
        secciones: ['heroe', 'consulta'],
        orden: ['heroe', 'consulta'],
        archivos: ['hero-a.jpg'],
        meta: { nombre: estructura },
      };
    },
    llamarModelo: async () => ({ texto: '{}' }),
  };
}

test('el recorrido completo deja una obra publicada y un informe', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  fs.mkdirSync(cfg.sesiones, { recursive: true });
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas();
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo', sesion.error);
  assert.equal(sesion.trabajo.fase, 'listo');

  // Una consulta por área, la general, los referentes del sector y el portafolio.
  assert.deepEqual(deps.llamadas.buscar, [
    'divorcios Bogotá',
    'derecho comercial Bogotá',
    'despacho de abogados Bogotá',
    'mejores despachos de abogados Bogotá',
    'despacho de abogados portafolio Bogotá',
    'despacho de abogados sitio web Bogotá',
  ]);
  // Los directorios se descartan; cada consulta nueva aporta su dominio, así que
  // quedan seis medibles y se miden todos (el tope de medición es seis).
  assert.equal(sesion.trabajo.referencias.length, 6);
  assert.ok(!sesion.trabajo.referencias.some((r) => r.dominio.includes('indeed')));
  assert.equal(deps.llamadas.medir.length, 6);

  // Estructura: ambas → banda fotográfica, con su razón.
  assert.equal(sesion.obra.estructura, 'banda-fotografica');
  assert.match(sesion.obra.razon, /personas y a empresas/);

  // El mensaje al cliente dice enlace, referencias y estructura.
  const ultimo = sesion.mensajes.at(-1);
  assert.equal(ultimo.rol, 'estudio');
  assert.match(ultimo.texto, new RegExp(`/obra/${sesion.obra.slug}`));
  assert.match(ultimo.texto, /Se midieron 6 referencias/);
  assert.match(ultimo.texto, /banda-fotografica/);

  // La obra y su informe están en disco.
  const dir = path.join(cfg.obras, sesion.obra.slug);
  assert.ok(fs.existsSync(path.join(dir, 'index.html')));
  const brief = JSON.parse(fs.readFileSync(path.join(dir, 'brief.json'), 'utf8'));
  assert.equal(brief.negocio.nombre, 'Berrocal & Sierra');
  assert.equal(brief.fotos.length, 2);
  assert.ok(!('unsplash' in brief.fotos[0]), 'la ficha técnica de Unsplash no se publica');
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.estructura.nombre, 'banda-fotografica');
  assert.equal(informe.candidatos.length, 6);
  assert.ok(informe.bitacora.length > 0);
});

test('si los buscadores fallan se dice y la obra sale sin referencias', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({ buscar: async () => ({ motor: null, resultados: [], error: 'Serper sin clave · Brave sin clave' }) });
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  assert.equal(sesion.obra.referencias_medidas, 0);
  assert.match(sesion.trabajo.aviso, /no hay referencias medidas/);
  assert.match(sesion.mensajes.at(-1).texto, /no hay referencias medidas/);
});

test('sin público declarado se elige la editorial y se explica', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id, encargo: { ...encargo, vende_a: null } });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps: depsFalsas() });
  assert.equal(sesion.obra.estructura, 'editorial-asimetrica');
});

test('si el contenido no pasa la revisión no se publica nada inventado', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const error = new Error('El contenido propuesto no pasó la revisión del estudio.');
  error.motivos = [{ ruta: 'propuesta.titular', motivo: 'la cifra 500 no está en lo que dijo el cliente' }];
  const deps = depsFalsas({
    contenido: async () => {
      throw error;
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'error');
  assert.match(sesion.error, /no pasó la revisión/);
  assert.match(sesion.mensajes.at(-1).texto, /No pude terminar la página/);
  assert.equal(sesion.obra, null);
  // Nada se publicó: no hay carpeta de obra con contenido.
  assert.deepEqual(fs.existsSync(cfg.obras) ? fs.readdirSync(cfg.obras) : [], []);
});

// El rechazo solo decía "no se publicó nada inventado": ni el cliente ni quien
// lee el informe sabían qué lo había disparado.
test('el rechazo deja los motivos en el estado y en el informe de la corrida', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const largo = 'Entre 3 y 8 millones según el alcance del proyecto. '.repeat(12);
  const error = new Error('El contenido propuesto no pasó la revisión del estudio.');
  error.motivos = [
    { ruta: 'propuesta.titular', motivo: 'la cifra 500 no está en lo que dijo el cliente', texto: 'Atendemos más de 500 casos.' },
    { ruta: 'seo.descripcion', motivo: 'promesa de resultado', texto: largo },
  ];
  const deps = depsFalsas({
    contenido: async () => {
      throw error;
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'error');
  const motivos = sesion.trabajo.motivos;
  assert.equal(motivos.length, 2);
  assert.equal(motivos[0].ruta, 'propuesta.titular');
  assert.equal(motivos[0].texto, 'Atendemos más de 500 casos.');
  // Al estado no se le pasa un párrafo entero.
  assert.equal(motivos[1].texto.length, 200);

  // El informe de la corrida se escribe igual, con los motivos completos.
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.datos, 'informes', `${sesion.id}.json`), 'utf8'));
  assert.equal(informe.motivos.length, 2);
  assert.equal(informe.motivos[1].texto, largo);
  // Y nada se publicó en obras.
  assert.deepEqual(fs.existsSync(cfg.obras) ? fs.readdirSync(cfg.obras) : [], []);
});

test('un fallo del generador se cuenta sin traza y deja el estado en error', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    componer: async () => {
      throw new Error('La estructura banda-fotografica usa x.jpg, que no está en la biblioteca.');
    },
  });
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });
  assert.equal(sesion.estado, 'error');
  assert.match(sesion.error, /biblioteca/);
  assert.ok(!session_has_stack(sesion));
});

const session_has_stack = (sesion) => JSON.stringify(sesion).includes('at Object.');

test('dos obras con el mismo nombre no se pisan', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);

  const primera = almacen.crear();
  Object.assign(primera, sesionDe(), { id: primera.id });
  await ejecutarTrabajo({ sesion: primera, almacen, cfg, deps: depsFalsas() });

  const segunda = almacen.crear();
  Object.assign(segunda, sesionDe(), { id: segunda.id });
  await ejecutarTrabajo({ sesion: segunda, almacen, cfg, deps: depsFalsas() });

  assert.notEqual(primera.obra.slug, segunda.obra.slug);
  assert.ok(segunda.obra.slug.endsWith('-2'));
});

test('las fases se anuncian en orden', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const fases = [];
  const guardarOriginal = almacen.guardar.bind(almacen);
  almacen.guardar = (s) => {
    if (s.trabajo?.fase && fases.at(-1) !== s.trabajo.fase) fases.push(s.trabajo.fase);
    return guardarOriginal(s);
  };

  await ejecutarTrabajo({ sesion, almacen, cfg, deps: depsFalsas() });
  const esperadas = ['descubriendo', 'midiendo', 'fotos', 'escribiendo', 'publicando', 'listo'];
  assert.deepEqual(fases.filter((f) => esperadas.includes(f)), esperadas);
  for (const fase of fases) assert.ok(FASES[fase], `fase desconocida: ${fase}`);
});

test('sin nombre declarado la carpeta sale del nombre descriptivo y se avisa', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), {
    id: sesion.id,
    encargo: { ...encargo, negocio: { ...encargo.negocio, nombre: null } },
  });

  const deps = depsFalsas({
    contenido: async () => ({
      brief: {
        negocio: { nombre: 'Despacho de abogados de familia en Bogotá', tipo: 'despacho', ciudad: 'Bogotá', pais: 'Colombia' },
        areas: [{ id: 'familia', titulo: 'Divorcios', puntos: [{ texto: 'Qué se decide.' }] }],
        propuesta: { titular: 'Un titular' },
        seo: { titulo: 'Divorcios', descripcion: 'Despacho' },
        fotos: [],
      },
      intentos: [{ intento: 1, ok: true }],
    }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo', sesion.error);
  assert.equal(sesion.obra.slug, 'despacho-de-abogados-de-familia-en-bogota');
  assert.match(sesion.mensajes.at(-1).texto, /provisional/);

  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.equal(informe.nombre_provisional, true);
});

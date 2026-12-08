// El informe guarda lo que vio la revisión de contenido, y la página se publica.
//
// `avisos_contenido` es un aviso con ruta y texto por cada cosa que la revisión
// encontró: ni bloquea la corrida ni se pierde. Antes el informe solo existía
// cuando la corrida abortaba, y el aborto se llevaba por delante la obra entera.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { crearAlmacen } from '../lib/sesiones.mjs';
import { ejecutarTrabajo, trabajoNuevo } from '../lib/trabajo.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-avisos-'));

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
  negocio: { nombre: 'Floristería La Orquídea', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
  areas: [{ id: 'ramos', titulo: 'ramos de flores' }],
  vende_a: 'personas',
};

const sesionDe = () => ({
  id: 'abc-123-abc-123-abc-123',
  estado: 'trabajando',
  mensajes: [{ rol: 'cliente', texto: 'quiero una landing page para una floristería en Bogotá' }],
  encargo,
  obra: null,
  trabajo: trabajoNuevo(),
});

const briefFloristeria = {
  negocio: { nombre: 'Floristería La Orquídea', tipo: 'floristería', ciudad: 'Bogotá', pais: 'Colombia' },
  areas: [{ id: 'ramos', titulo: 'Ramos', puntos: [{ texto: 'Se elige por la ocasión.' }] }],
  propuesta: { titular: 'Un ramo que llega bien.', entradilla: 'Llevamos más de 300 ramos entregados.' },
  seo: { titulo: 'Floristería en Bogotá', descripcion: 'Ramos por encargo.' },
  testimonios: [
    { texto: 'Me explicaron qué flores aguantaban mejor esos días.', autor: 'Marcela R.', detalle: 'Ramos', origen: 'ejemplo' },
  ],
  fotos: [],
};

const avisos = [
  { ruta: 'propuesta.entradilla', motivo: 'la cifra 300 no está en lo que dijo el cliente', texto: briefFloristeria.propuesta.entradilla, clase: 'relleno' },
];

const depsFalsas = () => ({
  buscar: async ({ q }) => ({
    motor: 'serper',
    resultados: [{ url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' }],
    error: null,
  }),
  medirEnSerie: async (urls) => urls.map((url, i) => ({ url, ok: true, nota: 8 + i / 10, error: null })),
  conseguirFotos: async () => ({ fotos: [], descartes: [] }),
  // Lo que devuelve el contenido real: el brief y la revisión, sin veto.
  pedirContenido: async () => ({ brief: briefFloristeria, intentos: [{ intento: 1, ok: true }], auditoria: { motivos: [], relleno: [], avisos } }),
  componerObra: async ({ destino }) => {
    fs.mkdirSync(destino, { recursive: true });
    fs.writeFileSync(path.join(destino, 'index.html'), '<h1>Floristería</h1>');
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
});

test('el informe lleva los avisos de contenido con su ruta y su texto, y la obra se publica', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = sesionDe();
  almacen.guardar(sesion);

  const resultado = await ejecutarTrabajo({ cfg, sesion, almacen, deps: depsFalsas() });

  assert.equal(resultado.estado, 'listo', resultado.error || '');
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, resultado.obra.slug, 'informe.json'), 'utf8'));
  assert.deepEqual(informe.avisos_contenido, avisos);
  assert.ok(fs.existsSync(path.join(cfg.obras, resultado.obra.slug, 'index.html')), 'la obra se publica igual');
});

test('sin revisión (contenido que no contesta) el informe no inventa avisos', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = sesionDe();
  almacen.guardar(sesion);

  const deps = depsFalsas();
  deps.pedirContenido = async () => ({
    brief: briefFloristeria,
    intentos: [{ intento: 1, ok: true }],
  });

  const resultado = await ejecutarTrabajo({ cfg, sesion, almacen, deps });
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, resultado.obra.slug, 'informe.json'), 'utf8'));
  assert.deepEqual(informe.avisos_contenido, []);
});

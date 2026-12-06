import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { medirEnSerie, medirUrl } from '../lib/medir.mjs';

const cfg = () => {
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-medir-'));
  return {
    mediciones: path.join(datos, 'mediciones'),
    calificador: '/app/calificador',
  };
};

const informe = (nota = 8.5) =>
  JSON.stringify({
    sitios: [{ url: 'https://x.com/', url_final: 'https://x.com/', ok: true, puntuacion: { nota_final: nota, dimensiones: { claridad: { nota: 9 } } } }],
  });

test('una medición buena devuelve la nota', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: 0, salida: informe(7.8), errores: '', vencido: false }) });
  assert.equal(r.ok, true);
  assert.equal(r.nota, 7.8);
  assert.equal(r.dimensiones.claridad, 9);
});

test('el timeout se informa como timeout, no como error del sitio', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: null, salida: '', errores: '', vencido: true }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /Timeout de 60 s/);
});

test('un sitio que el medidor no pudo medir se descarta con su motivo', async () => {
  const salida = JSON.stringify({ sitios: [{ url: 'https://x.com/', ok: false, error: 'net::ERR_NAME_NOT_RESOLVED' }] });
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: 0, salida, errores: '', vencido: false }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /ERR_NAME_NOT_RESOLVED/);
});

test('sin JSON de salida no se inventa una nota', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: 1, salida: 'basura', errores: 'boom', vencido: false }) });
  assert.equal(r.ok, false);
  assert.equal(r.nota, null);
  assert.match(r.error, /no devolvió informe/);
});

test('un fallo del proceso no lanza: se devuelve como medición fallida', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => { throw new Error('ENOENT'); } });
  assert.equal(r.ok, false);
  assert.match(r.error, /ENOENT/);
});

test('la corrida no deja basura en la carpeta de mediciones', async () => {
  const c = cfg();
  fs.mkdirSync(c.mediciones, { recursive: true });
  await medirUrl({ url: 'https://x.com/', cfg: c }, { ejecutar: async () => ({ codigo: 0, salida: informe(), errores: '', vencido: false }) });
  assert.deepEqual(fs.readdirSync(c.mediciones), []);
});

test('se miden como mucho seis sitios y en serie, uno detrás de otro', async () => {
  const urls = Array.from({ length: 9 }, (_, i) => `https://s${i}.com/`);
  const orden = [];
  let vivos = 0;
  let maxVivos = 0;
  const ejecutar = async ({ url }) => {
    vivos += 1;
    maxVivos = Math.max(maxVivos, vivos);
    orden.push(url);
    await new Promise((r) => setTimeout(r, 5));
    vivos -= 1;
    return { codigo: 0, salida: informe(), errores: '', vencido: false };
  };
  const mediciones = await medirEnSerie(urls, { cfg: cfg(), ejecutar });
  assert.equal(mediciones.length, 6);
  assert.equal(maxVivos, 1);
  assert.deepEqual(orden, urls.slice(0, 6));
});

test('al medir se avisa del progreso', async () => {
  const vistos = [];
  await medirEnSerie(['https://a.com/', 'https://b.com/'], {
    cfg: cfg(),
    ejecutar: async () => ({ codigo: 0, salida: informe(), errores: '', vencido: false }),
    alMedir: (medicion, hechas) => vistos.push(hechas),
  });
  assert.deepEqual(vistos, [1, 2]);
});

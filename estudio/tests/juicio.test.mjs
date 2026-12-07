import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NOMBRES_CAPTURA, capturaDeObra, juezDelCalificador, juzgarObra } from '../lib/juicio.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-juicio-'));

test('capturaDeObra: encuentra la captura de escritorio y devuelve null si no hay', () => {
  const dir = carpeta();
  assert.equal(capturaDeObra(dir), null);
  assert.equal(capturaDeObra(null), null);

  const ruta = path.join(dir, NOMBRES_CAPTURA[0]);
  fs.writeFileSync(ruta, Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(capturaDeObra(dir), ruta);
});

test('juzgarObra: sin captura devuelve null sin llamar al juez', async () => {
  let llamado = false;
  const resultado = await juzgarObra({
    directorio: carpeta(),
    juzgar: () => {
      llamado = true;
    },
  });
  assert.equal(resultado, null);
  assert.equal(llamado, false);
});

test('juzgarObra: pasa el PNG al juez y adjunta el nombre del archivo', async () => {
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from('png-de-prueba'));

  let recibido = null;
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async (buffer) => {
      recibido = buffer;
      return { impacto: 5, promesa: 6, confianza: 2, contacto: 3, veredicto: 'Floja.', motivos: [] };
    },
  });

  assert.equal(recibido.toString(), 'png-de-prueba');
  assert.equal(resultado.captura, 'captura-escritorio.png');
  assert.equal(resultado.impacto, 5);
});

test('juzgarObra: nunca lanza; un fallo del juez se guarda como error', async () => {
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from('png'));

  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => {
      throw new Error('se cayó el modelo');
    },
  });
  assert.match(resultado.error, /se cayó el modelo/);
  assert.equal(resultado.captura, 'captura-escritorio.png');
});

test('juzgarObra: sin juez devuelve error en vez de reventar', async () => {
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from('png'));
  const resultado = await juzgarObra({ directorio: dir, juzgar: null });
  assert.equal(typeof resultado.error, 'string');
});

test('juezDelCalificador: falla claro si el calificador no está montado', async () => {
  await assert.rejects(() => juezDelCalificador({ calificador: '/ruta/que/no/existe' }));
});

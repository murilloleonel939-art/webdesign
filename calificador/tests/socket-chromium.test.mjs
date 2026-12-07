// El socket de instancia única de Chromium es un AF_UNIX: el núcleo no admite
// rutas de más de 107 caracteres y bind() falla con "Socket path too long".
// Chromium lo crea dentro de TMPDIR, con un id de instancia propio:
//   $TMPDIR/org.chromium.Chromium.<id>/SingletonSocket
// Con TMPDIR dentro del perfil —que en el contenedor cuelga del cwd de la
// corrida— la ruta pasaba de 115 caracteres: Chromium moría antes de escribir
// DevToolsActivePort y el CLI salía con 1 y stdout vacío.
//
// Estos tests fijan el contrato nuevo: el TMPDIR es un directorio corto aparte,
// se comprueba antes de lanzar nada, se informa con ruta y largo si no cabe y se
// borra al cerrar.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LARGO_MAXIMO_SOCKET,
  largoDelSocket,
  lanzarNavegador,
  prepararTemporalDeChromium,
  rutaChromium,
  rutaSocketSingleton,
  verificarTemporal,
} from '../lib/cdp.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.dirname(AQUI);
const FIXTURE = path.join(AQUI, 'fixtures', 'pagina-conocida.html');

const hayChromium = (() => {
  try {
    rutaChromium();
    return true;
  } catch {
    return false;
  }
})();

const sinChromium = { skip: hayChromium ? false : 'no hay Chromium en este host' };

// (a) Integración: el CLI completo desde un cwd cuya ruta de socket, con el
// esquema viejo (TMPDIR dentro del perfil), supera los 110 caracteres. Se
// reproduce la forma exacta de producción: /tmp/data/mediciones/corrida-<ts>-<6>.
test('el CLI mide desde un cwd cuya ruta de socket pasa de 110 caracteres', sinChromium, () => {
  assert.ok(fs.existsSync(FIXTURE), `falta el fixture ${FIXTURE}`);
  const cwd = path.join(
    os.tmpdir(),
    'data',
    'mediciones',
    `corrida-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  fs.mkdirSync(cwd, { recursive: true });

  // La ruta que fallaba: la del esquema anterior, TMPDIR dentro del perfil.
  const rutaVieja = rutaSocketSingleton(path.join(cwd, '.perfil-chromium', '.tmp'));
  assert.ok(
    rutaVieja.length > 110,
    `el caso debe reproducir producción (>110 caracteres), mide ${rutaVieja.length}: ${rutaVieja}`
  );

  try {
    const resultado = spawnSync(
      process.execPath,
      [path.join(RAIZ, 'calificar.mjs'), '--json', `file://${FIXTURE}`],
      { cwd, encoding: 'utf8', timeout: 180_000 }
    );

    assert.equal(
      resultado.status,
      0,
      `el CLI falló con un cwd profundo (ruta de socket de ${rutaVieja.length}):\n${resultado.stderr}\n${resultado.stdout.slice(0, 2000)}`
    );
    assert.notEqual(resultado.stdout.trim(), '', 'stdout vacío');
    const informe = JSON.parse(resultado.stdout);
    assert.equal(informe.sitios[0].ok, true, `no midió: ${informe.sitios[0].error}`);
    assert.ok(informe.sitios[0].medidas, 'sin medidas');
    assert.equal(informe.sitios[0].medidas.errores_medicion.length, 0);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

// (b) El TMPDIR elegido es corto, existe, es escribible y se borra al cerrar.
test('el TMPDIR corto de Chromium existe, es escribible y se borra al cerrar', sinChromium, async () => {
  const { temporal, largo } = prepararTemporalDeChromium();

  assert.ok(largo <= LARGO_MAXIMO_SOCKET, `el socket no cabe: ${largo} caracteres`);
  assert.ok(temporal.length < 40, `el TMPDIR debe ser corto, mide ${temporal.length}: ${temporal}`);
  assert.ok(largoDelSocket(temporal) <= LARGO_MAXIMO_SOCKET);
  assert.ok(fs.statSync(temporal).isDirectory(), `no existe ${temporal}`);
  // Escribir de verdad: es lo único que dice si Chromium podrá usarlo.
  const prueba = path.join(temporal, '.prueba');
  fs.writeFileSync(prueba, 'ok');
  fs.rmSync(prueba, { force: true });
  assert.ok(fs.readdirSync(temporal).length === 0, 'el temporal debe quedar vacío');

  let navegador = null;
  try {
    navegador = await lanzarNavegador({ temporal });
    assert.ok(navegador.puerto > 0);
    assert.ok(fs.existsSync(temporal), 'el temporal debe existir mientras el navegador vive');
    await navegador.cerrar();
    navegador = null;
    assert.equal(fs.existsSync(temporal), false, `el temporal no se borró: ${temporal}`);
    assert.equal(largoDelSocket(os.tmpdir()) > 0, true);
  } finally {
    if (navegador) await navegador.cerrar();
    fs.rmSync(temporal, { recursive: true, force: true });
  }
});

// (c) Un TMPDIR imposible de acortar: el error dice la ruta y su longitud, no
// un mensaje genérico.
test('sin TMPDIR utilizable el error dice la ruta del socket y su longitud', () => {
  const imposible = path.join(os.tmpdir(), 'x'.repeat(140));
  const largo = largoDelSocket(imposible);

  assert.throws(
    () => prepararTemporalDeChromium({ candidatos: [imposible] }),
    (error) => {
      assert.ok(error.message.includes(imposible), `falta la ruta: ${error.message}`);
      assert.ok(error.message.includes(String(largo)), `falta la longitud ${largo}: ${error.message}`);
      assert.match(error.message, /socket/i);
      return true;
    }
  );
});

// Si el primer candidato no sirve (no escribible), se prueba el segundo antes de
// rendirse.
test('si el primer TMPDIR no sirve se usa el segundo candidato', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-fb-'));
  const archivo = path.join(base, 'no-es-un-directorio');
  fs.writeFileSync(archivo, 'soy un archivo\n');

  const segundo = path.join(os.tmpdir(), `calc-${crypto.randomBytes(3).toString('hex')}`);
  try {
    const { temporal, largo } = prepararTemporalDeChromium({
      candidatos: [path.join(archivo, 'calc-abc'), segundo],
    });
    assert.equal(temporal, segundo);
    assert.ok(largo <= LARGO_MAXIMO_SOCKET);
    assert.ok(fs.statSync(temporal).isDirectory());
  } finally {
    fs.rmSync(segundo, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('un TMPDIR explícito demasiado largo se rechaza antes de lanzar Chromium', async () => {
  const imposible = path.join(os.tmpdir(), 'y'.repeat(140));
  const largo = largoDelSocket(imposible);

  assert.throws(
    () => verificarTemporal(imposible),
    (error) => error.message.includes(imposible) && error.message.includes(String(largo))
  );

  // Con un binario falso: si la comprobación fuera después del spawn, el error
  // sería otro (el de Chromium) y el test caería aquí.
  await assert.rejects(
    lanzarNavegador({ chrome: '/bin/false', temporal: imposible, esperaArranqueMs: 300 }),
    (error) => error.message.includes(imposible) && error.message.includes(String(largo))
  );
});

// (6) Si Chromium es quien reporta el socket largo, el arranque deja su propia
// línea en stderr con la ruta y el largo, además del stderr de Chromium.
test('el arranque deja en stderr una línea propia con la ruta y el largo del socket', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-socket-'));
  const falso = path.join(base, 'chromium-socket-largo.sh');
  fs.writeFileSync(
    falso,
    '#!/bin/sh\n' +
      'echo "[1:1:1207/001057.919095:FATAL:chrome/browser/process_singleton_posix.cc:313] Socket path too long: $TMPDIR/org.chromium.Chromium.XcUfvJ/SingletonSocket." >&2\n' +
      'exit 3\n',
    { mode: 0o755 }
  );

  const original = process.stderr.write.bind(process.stderr);
  let escrito = '';
  process.stderr.write = (trozo, ...resto) => {
    escrito += String(trozo);
    return original(trozo, ...resto);
  };

  let error = null;
  try {
    const navegador = await lanzarNavegador({
      chrome: falso,
      perfil: path.join(base, 'perfil'),
      esperaArranqueMs: 500,
    });
    await navegador.cerrar();
  } catch (e) {
    error = e;
  } finally {
    process.stderr.write = original;
  }

  assert.ok(error, 'debía fallar');
  // La línea propia: ruta del socket y su largo, más el stderr de Chromium.
  const linea = escrito.split('\n').find((l) => /socket de instancia única/i.test(l));
  assert.ok(linea, `no hay línea propia en stderr:\n${escrito}`);
  assert.match(linea, /SingletonSocket/);
  assert.match(linea, /\(\d+ caracteres/);
  assert.match(error.message, /Socket path too long/);
  fs.rmSync(base, { recursive: true, force: true });
});

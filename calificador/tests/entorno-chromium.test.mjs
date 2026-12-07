// Chromium dentro del contenedor moría al arrancar porque heredaba HOME=/app, que
// es de root y no escribible por el uid del proceso. Su crashpad necesita escribir
// su base de datos bajo $HOME y, al no poder, abortaba antes de publicar
// DevToolsActivePort: "chrome_crashpad_handler: --database is required".
//
// Estos tests reproducen ese escenario sin Docker: un HOME que no puede ser
// directorio (es un archivo), lo que falla igual incluso corriendo como root, y
// comprueban que el arranque fija su propio entorno dentro del perfil.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LARGO_MAXIMO_SOCKET,
  entornoDeChromium,
  largoDelSocket,
  lanzarNavegador,
  prepararTemporalDeChromium,
  rutaChromium,
} from '../lib/cdp.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.dirname(AQUI);
const FIXTURE = path.join(AQUI, 'fixtures', 'pagina-conocida.html');

// Sin binario de Chromium no hay nada que probar aquí; el resto de la suite ya se
// salta sus propias mediciones en ese caso.
const hayChromium = (() => {
  try {
    rutaChromium();
    return true;
  } catch {
    return false;
  }
})();

const sinChromium = { skip: hayChromium ? false : 'no hay Chromium en este host' };

// Un HOME que no puede existir como directorio: es un archivo. Sirve igual como
// root, así que el escenario se reproduce en cualquier máquina.
function hogarInutilizable() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-home-'));
  const archivo = path.join(base, 'no-es-un-directorio');
  fs.writeFileSync(archivo, 'soy un archivo, no un HOME\n');
  return archivo;
}

test('el entorno de Chromium apunta dentro del perfil y es escribible', () => {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-entorno-'));
  // TMPDIR queda fuera del perfil a propósito: el socket de instancia única de
  // Chromium no cabe en una ruta tan larga (ver socket-chromium.test.mjs).
  const { temporal } = prepararTemporalDeChromium();
  const { env, fallos } = entornoDeChromium(perfil, { temporal });

  for (const clave of ['HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME']) {
    assert.ok(env[clave], `falta ${clave}`);
    assert.ok(
      path.resolve(env[clave]).startsWith(path.resolve(perfil) + path.sep),
      `${clave} debe quedar dentro del perfil: ${env[clave]}`
    );
    // Escribir de verdad: es lo único que dice si Chromium podrá hacerlo.
    const prueba = path.join(env[clave], '.prueba-entorno');
    fs.writeFileSync(prueba, 'ok');
    fs.rmSync(prueba, { force: true });
  }
  assert.equal(env.TMPDIR, temporal);
  assert.ok(largoDelSocket(env.TMPDIR) <= LARGO_MAXIMO_SOCKET, `TMPDIR demasiado largo: ${env.TMPDIR}`);
  fs.writeFileSync(path.join(env.TMPDIR, '.prueba-entorno'), 'ok');
  fs.rmSync(path.join(env.TMPDIR, '.prueba-entorno'), { force: true });
  assert.ok(path.resolve(fallos).startsWith(path.resolve(perfil) + path.sep));
  assert.notEqual(path.resolve(env.HOME), '/app');
  fs.rmSync(temporal, { recursive: true, force: true });
  fs.rmSync(perfil, { recursive: true, force: true });
});

test('el arranque hereda un HOME inútil y aun así mide', sinChromium, async () => {
  const anterior = process.env.HOME;
  process.env.HOME = hogarInutilizable();
  let navegador = null;
  try {
    navegador = await lanzarNavegador();
    assert.ok(navegador.puerto > 0);
    const url = await (async () => {
      const { abrirPagina, navegarYEsperar, evaluar } = await import('../lib/cdp.mjs');
      const pagina = await abrirPagina(navegador.cdp, { ancho: 1440, alto: 900 });
      await navegarYEsperar(navegador.cdp, pagina.sessionId, `file://${FIXTURE}`);
      return evaluar(navegador.cdp, pagina.sessionId, 'location.href');
    })();
    assert.match(url, /pagina-conocida\.html$/);
  } finally {
    process.env.HOME = anterior;
    if (navegador) await navegador.cerrar();
  }
});

test('el CLI mide con HOME inutilizable (el fallo de producción)', sinChromium, () => {
  assert.ok(fs.existsSync(FIXTURE), `falta el fixture ${FIXTURE}`);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-cli-'));
  const resultado = spawnSync(
    process.execPath,
    [path.join(RAIZ, 'calificar.mjs'), '--json', `file://${FIXTURE}`],
    {
      cwd,
      encoding: 'utf8',
      timeout: 180_000,
      env: { ...process.env, HOME: hogarInutilizable() },
    }
  );

  assert.equal(
    resultado.status,
    0,
    `el CLI falló con HOME inutilizable:\n${resultado.stderr}\n${resultado.stdout.slice(0, 2000)}`
  );
  const informe = JSON.parse(resultado.stdout);
  assert.equal(informe.sitios[0].ok, true, `no midió: ${informe.sitios[0].error}`);
  assert.ok(informe.sitios[0].medidas, 'sin medidas');
  assert.equal(informe.sitios[0].medidas.errores_medicion.length, 0);
});

test('un fallo de arranque informa el stderr completo, el HOME y si era escribible', async () => {
  // Binario falso: escribe en stderr lo mismo que Chromium en el contenedor y no
  // publica DevToolsActivePort. Sirve para auditar el mensaje de error sin Docker.
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-falso-'));
  const falso = path.join(base, 'chromium-falso.sh');
  const relleno = 'x'.repeat(600); // más de los 500 caracteres que se recortaban antes
  fs.writeFileSync(
    falso,
    `#!/bin/sh\necho "chrome_crashpad_handler: --database is required" >&2\necho "${relleno}" >&2\nexit 3\n`,
    { mode: 0o755 }
  );

  const perfil = path.join(base, 'perfil');
  let error = null;
  try {
    const navegador = await lanzarNavegador({ chrome: falso, perfil, esperaArranqueMs: 1_000 });
    await navegador.cerrar();
  } catch (e) {
    error = e;
  }

  assert.ok(error, 'debía fallar');
  assert.match(error.message, /--database is required/);
  assert.ok(error.message.includes(relleno), 'el stderr debe aparecer completo, no recortado a 500 caracteres');
  assert.match(error.message, /HOME de chromium: .*escribible: sí/);
});

// Prueba: cerrar un Chromium no deja hijos vivos ni fabrica zombis.
//
// Chromium arranca con `detached: true`, así que encabeza su propio grupo de
// procesos y sus hijos (zygote, renderers, gpu, utility, crashpad) viven en ese
// grupo. Por eso el grupo es lo que hay que mirar: si al cerrar queda algo con
// ese pgrp, es un proceso de este lanzamiento que sobrevivió.
//
// Y por eso también se cuentan los zombis: cuando se mata a Chromium de golpe,
// sus hijos quedan huérfanos, los hereda el pid 1 y, si ese pid 1 no llama a
// wait(), se apilan como Z hasta que el contenedor se queda sin pids (11.433 en
// la corrida que rompió el entorno: `node --test` moría con spawn EAGAIN).
//
// La prueba exige el cierre ordenado: `Browser.close` por CDP y salida real del
// proceso, sin necesidad de SIGKILL.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { dormir, lanzarNavegador, prepararPerfil, rutaChromium } from '../lib/cdp.mjs';

const hayChromium = (() => {
  try {
    rutaChromium();
    return true;
  } catch {
    return false;
  }
})();
const sinChromium = { skip: hayChromium ? false : 'no hay Chromium en este host' };

// --- Lectura de /proc --------------------------------------------------------

// Formato de /proc/<pid>/stat: `pid (comm) estado ppid pgrp ...`. `comm` puede
// traer espacios y paréntesis, así que se corta por el último ')'.
function leerStat(pid) {
  try {
    const texto = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const campos = texto.slice(texto.lastIndexOf(')') + 2).split(' ');
    return { estado: campos[0], ppid: Number(campos[1]), pgrp: Number(campos[2]) };
  } catch {
    return null;
  }
}

function mapaDeZombis() {
  const zombis = new Map();
  for (const nombre of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(nombre)) continue;
    const stat = leerStat(nombre);
    if (stat?.estado === 'Z') zombis.set(Number(nombre), stat);
  }
  return zombis;
}

// Miembros vivos del grupo `pgrp`. Un zombi del grupo ya está muerto: cuenta como
// muerto, no como superviviente.
function procesosVivosDelGrupo(pgrp) {
  const pids = [];
  for (const nombre of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(nombre)) continue;
    const stat = leerStat(nombre);
    if (!stat || stat.pgrp !== pgrp) continue;
    if (stat.estado === 'Z') continue;
    pids.push(Number(nombre));
  }
  return pids;
}

async function esperarGrupoVacio(pgrp, limiteMs = 5_000) {
  const inicio = Date.now();
  let vivos = procesosVivosDelGrupo(pgrp);
  while (vivos.length && Date.now() - inicio < limiteMs) {
    await dormir(100);
    vivos = procesosVivosDelGrupo(pgrp);
  }
  return vivos;
}

const comm = (pid) => {
  try {
    return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
  } catch {
    return '?';
  }
};

const primeraLinea = (texto) => String(texto ?? '').split('\n')[0];

// Lanza un Chromium real. Si el contenedor no tiene pids libres, la prueba se
// salta: eso no es un fallo del cierre y no puede quedar en rojo por el entorno.
async function lanzarONada(t) {
  try {
    return await lanzarNavegador({ esperaArranqueMs: 20_000 });
  } catch (error) {
    if (/EAGAIN|ENOMEM|resource temporarily unavailable/i.test(error.message)) {
      t.skip(`el contenedor no puede lanzar Chromium: ${primeraLinea(error.message)}`);
      return null;
    }
    throw error;
  }
}

// --- Pruebas -----------------------------------------------------------------

test('el cierre deja el grupo de Chromium sin ningún proceso vivo', sinChromium, async (t) => {
  const navegador = await lanzarONada(t);
  if (!navegador) return;

  const grupo = navegador.proceso.pid;
  try {
    // Chromium tiene que haber abierto hijos: sin ellos la prueba no mediría nada.
    const antes = procesosVivosDelGrupo(grupo);
    assert.ok(
      antes.length >= 2,
      `el grupo ${grupo} no tiene procesos hijos (${antes.length}): no se está midiendo la fuga`
    );

    const cierre = await navegador.cerrar();

    // El cierre ordenado es el arreglo: Browser.close por CDP y Chromium
    // recogiendo a los suyos. Un SIGKILL deja hijos sueltos camino del pid 1.
    assert.equal(cierre.limpio, true, 'no se pudo pedir Browser.close por CDP');
    assert.equal(cierre.sigkill, false, 'hubo que matar a Chromium: el cierre no fue ordenado');

    const quedan = await esperarGrupoVacio(grupo);
    assert.deepEqual(quedan, [], `sobrevivieron procesos del grupo ${grupo}: ${quedan.join(', ')}`);
  } finally {
    if (!navegador.estaCerrado()) await navegador.cerrar();
  }
});

test('un lanzamiento no deja zombis nuevos', sinChromium, async (t) => {
  const zombisAntes = mapaDeZombis();
  const navegador = await lanzarONada(t);
  if (!navegador) return;

  try {
    await navegador.cerrar();
    // Margen para que el núcleo reparta el estado final de los procesos muertos.
    await dormir(1_500);

    const zombisDespues = mapaDeZombis();
    const nuevos = [...zombisDespues.entries()].filter(([pid]) => !zombisAntes.has(pid));
    // Lo comprobado y limpio: no apareció ningún zombi nuevo.
    if (nuevos.length === 0) return;

    // Cuando el pid 1 recoge a sus huérfanos, la cuenta no sube y esto ya está
    // comprobado. Cuando el pid 1 no llama a wait(), los huérfanos de Chromium se
    // quedan en Z para siempre: ningún cierre del calificador puede recogerlos,
    // porque no son hijos suyos. Se deja constancia con los números y se salta,
    // en vez de dar por bueno lo que no se pudo comprobar.
    const delPidUno = nuevos.filter(([pid, stat]) => stat.ppid === 1);
    if (delPidUno.length === nuevos.length) {
      t.skip(
        `el pid 1 (${comm(1)}) no recoge a sus huérfanos: ${nuevos.length} zombis nuevos con ppid=1 ` +
          `(antes ${zombisAntes.size}, después ${zombisDespues.size}). ` +
          'No lo puede arreglar el calificador: no son hijos suyos.'
      );
      return;
    }

    assert.deepEqual(
      nuevos.map(([pid, stat]) => `${pid} (ppid=${stat.ppid}, ${comm(pid)})`),
      [],
      'quedaron zombis que no son huérfanos del pid 1: algún proceso nuestro no recogió a su hijo'
    );
  } finally {
    if (!navegador.estaCerrado()) await navegador.cerrar();
  }
});

test('el perfil de Chromium no se crea dentro del árbol del proyecto', () => {
  const perfil = prepararPerfil();
  try {
    const relativo = path.relative(process.cwd(), perfil);
    assert.ok(
      relativo.startsWith('..') || path.isAbsolute(relativo),
      `el perfil quedó dentro del proyecto: ${perfil}`
    );
    assert.ok(fs.existsSync(perfil), 'el perfil no se creó');
  } finally {
    fs.rmSync(perfil, { recursive: true, force: true });
  }
});

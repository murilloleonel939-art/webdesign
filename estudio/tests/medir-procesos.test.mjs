// Prueba: cuando el CLI del calificador se cuelga, el estudio no deja procesos
// vivos sueltos.
//
// El calificador falso de esta prueba se niega a atender SIGTERM y abre un hijo
// que también se niega. Al vencer el tiempo, `correrCalificador` tiene que
// cerrarlo: primero con SIGTERM, y si no sale, matando el grupo entero.
//
// Antes se lanzaba el CLI sin `detached`, así que `process.kill(-pid)` fallaba con
// ESRCH (el hijo no era líder de su grupo) y el respaldo mataba solo al padre. El
// nieto quedaba huérfano, lo heredaba el pid 1 del contenedor —que no llama a
// wait()— y se convertía en zombi. Eso es lo que mide esta prueba.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { correrCalificador } from '../lib/medir.mjs';

// Vivo de verdad: existe en /proc y no está en estado Z. Un zombi ya está muerto
// (solo falta que su padre lo recoja) y no se puede confundir con un proceso que
// sigue trabajando.
function estaVivo(pid) {
  try {
    const texto = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const estado = texto.slice(texto.lastIndexOf(')') + 2).split(' ')[0];
    return estado !== 'Z';
  } catch {
    return false;
  }
}

async function esperarMuerto(pid, limiteMs = 3_000) {
  const inicio = Date.now();
  while (Date.now() - inicio < limiteMs) {
    if (!estaVivo(pid)) return true;
    await new Promise((resolver) => setTimeout(resolver, 50));
  }
  return !estaVivo(pid);
}

const GUION_COLGADO = `
import fs from 'node:fs';
import { spawn } from 'node:child_process';

// El nieto: lo que antes quedaba huérfano y acababa de zombi bajo el pid 1.
const nieto = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], {
  stdio: 'ignore',
});

// El CLI se niega a cerrar: solo la matanza del grupo puede con él.
process.on('SIGTERM', () => {});

fs.writeFileSync(process.env.PIDS_DE_LA_PRUEBA, JSON.stringify({ padre: process.pid, nieto: nieto.pid }));
setInterval(() => {}, 1000);
`;

test('un CLI colgado se cierra con su nieto, no se deja huérfano', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-procesos-'));
  const guion = path.join(base, 'calificador-colgado.mjs');
  const rutaPids = path.join(base, 'pids.json');
  fs.writeFileSync(guion, GUION_COLGADO);

  const resultado = await correrCalificador({
    script: guion,
    url: 'https://x.com/',
    cwd: base,
    env: { ...process.env, PIDS_DE_LA_PRUEBA: rutaPids },
    timeoutMs: 300,
    // Se acortan los techos: lo que se prueba es el orden (SIGTERM → espera →
    // grupo), no cuánto dura el cierre ordenado real.
    esperaCierreMs: 400,
    esperaTrasKillMs: 1_500,
  });

  assert.equal(resultado.vencido, true, 'el timeout no se informó como vencido');

  const pids = JSON.parse(fs.readFileSync(rutaPids, 'utf8'));
  assert.ok(pids.padre > 0 && pids.nieto > 0, 'el CLI falso no dejó sus pids');

  // El padre y el nieto salieron con la matanza del grupo.
  assert.equal(await esperarMuerto(pids.padre), true, `el CLI (${pids.padre}) sigue vivo`);
  assert.equal(
    await esperarMuerto(pids.nieto),
    true,
    `el nieto (${pids.nieto}) sobrevivió: se mató solo al padre y quedó huérfano`
  );

  fs.rmSync(base, { recursive: true, force: true });
});

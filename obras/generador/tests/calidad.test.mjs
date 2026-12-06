// Prueba de calidad con el medidor del proyecto.
//
// Es lenta (lanza Chromium, mide y captura tres páginas), así que no corre en la
// suite normal: se activa con MEDIR_CALIDAD=1.
//
//   MEDIR_CALIDAD=1 node --test tests/calidad.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const CALIFICADOR = '/root/proyectos/calificador';
const ESTRUCTURAS = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const activo = process.env.MEDIR_CALIDAD === '1';

test(
  'las tres estructuras generadas llegan a 9,0 con jerarquía y claridad en 10',
  { skip: activo ? false : 'define MEDIR_CALIDAD=1 para medir con Chromium', timeout: 180_000 },
  () => {
    execFileSync(process.execPath, ['generar.mjs', '--brief', 'briefs/abogados-bogota.json', '--todas'], {
      cwd: RAIZ,
      stdio: 'ignore',
    });

    for (const nombre of ESTRUCTURAS) {
      const url = pathToFileURL(path.join(RAIZ, 'salida', nombre, 'index.html')).href;
      const crudo = execFileSync(
        process.execPath,
        [path.join(CALIFICADOR, 'calificar.mjs'), '--json', url],
        { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const informe = JSON.parse(crudo);
      const sitio = informe.sitios[0];

      assert.ok(sitio.ok, `${nombre}: la medición falló (${sitio.error})`);
      const { nota_final: nota, dimensiones } = sitio.puntuacion;
      assert.ok(nota >= 9, `${nombre}: nota ${nota}, por debajo de 9,0`);
      assert.equal(dimensiones.claridad.nota, 10, `${nombre}: claridad ${dimensiones.claridad.nota}`);
      assert.equal(dimensiones.jerarquia.nota, 10, `${nombre}: jerarquía ${dimensiones.jerarquia.nota}`);
    }
  }
);

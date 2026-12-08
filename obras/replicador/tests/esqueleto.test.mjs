// Pruebas de las dos fases: el esqueleto que sale del navegador y la aplicación
// que lo rellena sin él.
//
// Lo que se comprueba, en el orden del encargo:
//   · el esqueleto no guarda ni una palabra del cliente;
//   · aplicar dos veces el mismo brief da el mismo hash (byte a byte);
//   · aplicar dos briefs distintos da páginas distintas;
//   · aplicar funciona sin Chromium (se lanza con un binario que no existe).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { aplicar, aplicarEnCarpeta, capturarEsqueleto, textoPlano } from '../lib/esqueleto.mjs';
import { cargarBrief } from '../lib/brief.mjs';
import { temporal, BRIEF, FOTOS, URL_FIXTURE } from './helpers/entorno.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIEF_CRUDO = JSON.parse(fs.readFileSync(BRIEF, 'utf8'));

let capturado = null;
async function esqueleto() {
  if (!capturado) {
    capturado = await capturarEsqueleto({ url: URL_FIXTURE, destino: temporal('esqueleto') });
  }
  return capturado;
}

test('el esqueleto no contiene ni un texto del cliente', async () => {
  const { directorio } = await esqueleto();
  const plantilla = fs.readFileSync(path.join(directorio, 'plantilla.html'), 'utf8');
  const css = fs.readFileSync(path.join(directorio, 'css', 'estilo.css'), 'utf8');
  const todo = `${plantilla}\n${css}`;

  const textos = [
    BRIEF_CRUDO.negocio.nombre,
    BRIEF_CRUDO.propuesta.titular,
    BRIEF_CRUDO.propuesta.entradilla,
    BRIEF_CRUDO.accion.texto,
    ...BRIEF_CRUDO.areas.map((a) => a.titulo),
    ...BRIEF_CRUDO.areas.flatMap((a) => (a.puntos || []).map((p) => (typeof p === 'string' ? p : p.titulo))),
  ].filter((t) => typeof t === 'string' && t.trim().length >= 4);

  assert.ok(textos.length >= 5, 'el brief de prueba debe traer textos que buscar');
  for (const texto of textos) {
    assert.ok(!todo.includes(texto), `el esqueleto guardó un texto del cliente: «${texto}»`);
  }

  // Y lo que sí tiene: marcadores donde iba cada cosa y ninguna foto del cliente.
  assert.match(plantilla, /@@rep:titulo@@/);
  assert.match(plantilla, /@@rep:foto:resto:0@@/);
  assert.match(plantilla, /@@rep:foto:alt:resto:0@@/);
  assert.ok(css.length > 100, 'el esqueleto se guardó sin su hoja de estilos');
  assert.ok(!/img\//.test(plantilla), 'el esqueleto apunta a fotos que todavía no existen');
});

test('aplicar dos veces el mismo brief da el mismo hash', async () => {
  const { directorio } = await esqueleto();
  const brief = cargarBrief(BRIEF);

  const a = aplicar(directorio, brief, FOTOS);
  const b = aplicar(directorio, brief, FOTOS);
  assert.equal(a.huella, b.huella, 'dos aplicaciones del mismo brief no coinciden');

  // Byte a byte también en la carpeta: mismo html, mismo css, mismas fotos.
  const salidaA = aplicarEnCarpeta({ esqueleto: directorio, brief, fotos: FOTOS, destino: temporal('salida-a') });
  const salidaB = aplicarEnCarpeta({ esqueleto: directorio, brief, fotos: FOTOS, destino: temporal('salida-b') });
  assert.equal(salidaA.huella, salidaB.huella, 'las dos carpetas aplicadas no son iguales');
  assert.deepEqual(
    salidaA.archivos.map((a) => a.ruta),
    salidaB.archivos.map((a) => a.ruta)
  );
  for (const archivo of salidaA.archivos) {
    const otro = salidaB.archivos.find((a) => a.ruta === archivo.ruta);
    assert.equal(otro.sha256, archivo.sha256, `${archivo.ruta} cambió entre dos aplicaciones`);
  }
});

test('aplicar dos briefs distintos da páginas distintas', async () => {
  const { directorio } = await esqueleto();
  const uno = cargarBrief(BRIEF);
  const dos = { ...uno, titular: 'Moto o carro, da igual: se revisa primero', entradilla: 'Otra manera de contarlo, con otras palabras.', id: 'otro' };

  const a = aplicar(directorio, uno, FOTOS);
  const b = aplicar(directorio, dos, FOTOS);
  assert.notEqual(a.huella, b.huella, 'dos briefs distintos dieron la misma página');
  assert.ok(a.html.includes(uno.titular));
  assert.ok(b.html.includes(dos.titular));
  assert.ok(!b.html.includes(uno.titular), 'la página nueva conservó el titular viejo');
});

test('la página aplicada no deja marcadores ni textos de la referencia', async () => {
  const { directorio } = await esqueleto();
  const brief = cargarBrief(BRIEF);
  const aplicado = aplicar(directorio, brief, FOTOS);

  assert.ok(!/@@rep:/.test(aplicado.html), 'quedaron marcadores sin rellenar en el HTML');
  assert.ok(!/@@rep:/.test(aplicado.css), 'quedaron marcadores sin rellenar en el CSS');

  const texto = textoPlano(aplicado.html);
  assert.ok(texto.includes(brief.titular), 'falta el titular del brief');
  assert.ok(texto.includes(brief.marca), 'falta la marca del brief');
  assert.ok(!texto.includes('Taller Aranauto'), 'sobrevivió el nombre de la referencia');
});

test('el esqueleto se aplica sin Chromium', async () => {
  const { directorio } = await esqueleto();
  const destino = temporal('sin-navegador');
  const script = path.join(temporal('script'), 'aplicar.mjs');
  fs.writeFileSync(
    script,
    `import { aplicarEnCarpeta } from ${JSON.stringify(path.join(RAIZ, 'lib', 'esqueleto.mjs'))};
import { cargarBrief } from ${JSON.stringify(path.join(RAIZ, 'lib', 'brief.mjs'))};
const salida = aplicarEnCarpeta({
  esqueleto: ${JSON.stringify(directorio)},
  brief: cargarBrief(${JSON.stringify(BRIEF)}),
  fotos: ${JSON.stringify(FOTOS)},
  destino: ${JSON.stringify(destino)},
});
process.stdout.write(salida.huella);
`,
    'utf8'
  );

  // Sin PATH y con los binarios de Chromium apuntando a la nada: si la fase de
  // aplicación los necesitara, esto falla. Es el equivalente a borrar el
  // navegador del sistema.
  const huella = execFileSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: '',
      CHROMIUM_PATH: '/nonexistent/chromium',
      CALIFICADOR_CHROME: '/nonexistent/chromium',
    },
  });

  assert.match(huella, /^[0-9a-f]{64}$/);
  assert.ok(fs.existsSync(path.join(destino, 'index.html')), 'no se escribió la página');
});

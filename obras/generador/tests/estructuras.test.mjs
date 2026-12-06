// El test que decide si las tres estructuras son de verdad independientes.
//
// Genera las tres páginas del mismo brief en memoria y falla si dos comparten:
//   1. la clase tipográfica de display,
//   2. el orden de secciones,
//   3. el tratamiento de foto,
//   4. el HTML normalizado de una sección equivalente.
//
// Las comparaciones se hacen sobre la salida, no sobre lo que las estructuras
// declaran de sí mismas: una promesa no es un test.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cargarBrief } from '../lib/brief.mjs';
import { documento } from '../generar.mjs';
import {
  seccionesDe,
  ordenDeSecciones,
  esqueleto,
  etiquetasDeDisplay,
  reglasDeClase,
  firmaDeFoto,
  paresDelistas,
} from './helpers/analisis.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const brief = cargarBrief(path.join(RAIZ, 'briefs', 'abogados-bogota.json'));

const generadas = [];
for (const nombre of NOMBRES) {
  const modulo = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
  const css = fs.readFileSync(path.join(RAIZ, 'estructuras', nombre, 'estilos.css'), 'utf8');
  const render = modulo.render(brief, { dimensiones: new Map(), ancla: '#' });
  const html = documento({ brief, estructura: modulo, cuerpo: render.cuerpo });
  generadas.push({ nombre, meta: modulo.meta, css, html, orden: ordenDeSecciones(html), render });
}

const pares = paresDelistas(generadas);

test('hay tres estructuras y las tres generan página', () => {
  assert.equal(generadas.length, 3);
  for (const pagina of generadas) {
    assert.match(pagina.html, /<main\b/, `${pagina.nombre}: sin <main>`);
    assert.ok(pagina.orden.length >= 4, `${pagina.nombre}: muy pocas secciones`);
  }
});

test('cada estructura tiene su propia clase tipográfica de display', () => {
  for (const [a, b] of pares) {
    const clasesA = new Set(etiquetasDeDisplay(a.html));
    const clasesB = new Set(etiquetasDeDisplay(b.html));
    const compartidas = [...clasesA].filter(
      (clase) => clasesB.has(clase) && (clase === a.meta.tipografia.display.clase || clase === b.meta.tipografia.display.clase)
    );
    assert.deepEqual(
      compartidas,
      [],
      `${a.nombre} y ${b.nombre} comparten clase de display: ${compartidas.join(', ')}`
    );

    // Además del nombre, la receta tipográfica declarada tiene que ser distinta.
    const familiaA = a.meta.tipografia.display.familia;
    const familiaB = b.meta.tipografia.display.familia;
    assert.notEqual(familiaA, familiaB, `${a.nombre} y ${b.nombre} usan la misma familia de display`);

    const reglasA = reglasDeClase(a.css, a.meta.tipografia.display.clase).replace(/\s+/g, ' ');
    const reglasB = reglasDeClase(b.css, b.meta.tipografia.display.clase).replace(/\s+/g, ' ');
    assert.ok(reglasA.length > 0, `${a.nombre}: no hay regla para ${a.meta.tipografia.display.clase}`);
    assert.ok(reglasB.length > 0, `${b.nombre}: no hay regla para ${b.meta.tipografia.display.clase}`);
    assert.notEqual(reglasA, reglasB, `${a.nombre} y ${b.nombre} aplican la misma receta de display`);
  }
});

test('el orden declarado es el orden que se imprime', () => {
  for (const pagina of generadas) {
    assert.deepEqual(
      pagina.orden,
      pagina.meta.orden,
      `${pagina.nombre}: la estructura declara un orden que no es el que pinta`
    );
  }
});

test('ninguna estructura comparte el orden de secciones con otra', () => {
  for (const [a, b] of pares) {
    assert.notDeepEqual(
      a.orden,
      b.orden,
      `${a.nombre} y ${b.nombre} ordenan las secciones igual: ${a.orden.join(' → ')}`
    );
  }
});

test('cada estructura trata la foto de una forma distinta', () => {
  const firmas = generadas.map((pagina) => ({
    nombre: pagina.nombre,
    declarado: pagina.meta.foto.tratamiento,
    ...firmaDeFoto(pagina.html, pagina.css, 'heroe'),
  }));

  for (const fila of firmas) {
    assert.ok(fila.figura, `${fila.nombre}: el hero no tiene figura`);
    assert.ok(fila.firma.length > 0);
  }

  // 1. Lo declarado no se repite.
  const declarados = new Set(firmas.map((f) => f.declarado));
  assert.equal(declarados.size, 3, `tratamiento de foto repetido: ${[...declarados].join(', ')}`);

  // 2. Y lo que de verdad pinta el CSS tampoco.
  for (const [a, b] of paresDelistas(firmas)) {
    assert.notEqual(
      a.firma,
      b.firma,
      `${a.nombre} y ${b.nombre} pintan la foto igual: ${a.firma}`
    );
  }

  // 3. Los marcadores que la estructura declara tienen que estar en su CSS: no
  //    vale describir un tratamiento que el código no aplica.
  for (const pagina of generadas) {
    for (const marcador of pagina.meta.foto.marcadores) {
      assert.ok(
        pagina.css.includes(marcador),
        `${pagina.nombre}: declara «${marcador}» pero no aparece en estilos.css`
      );
    }
  }
});

test('las secciones equivalentes no producen el mismo HTML normalizado', () => {
  const claves = generadas.flatMap((pagina) => pagina.orden);
  const comunes = [...new Set(claves)].filter((clave) =>
    generadas.every((pagina) => pagina.orden.includes(clave))
  );

  assert.ok(comunes.length >= 4, `hacen falta al menos 4 secciones comunes, hay ${comunes.length}`);

  for (const clave of comunes) {
    const esqueletos = generadas.map((pagina) => ({
      nombre: pagina.nombre,
      clave,
      esqueleto: esqueleto(seccionesDe(pagina.html).find((s) => s.clave === clave).html),
    }));

    for (const [a, b] of paresDelistas(esqueletos)) {
      assert.notEqual(
        a.esqueleto,
        b.esqueleto,
        `«${clave}» sale con el mismo esqueleto en ${a.nombre} y ${b.nombre}`
      );
    }
  }
});

test('el mismo brief produce la misma página, byte a byte', () => {
  for (const pagina of generadas) {
    const modulo = pagina.meta;
    const primera = documento({
      brief,
      estructura: { meta: modulo },
      cuerpo: pagina.render.cuerpo,
    });
    const segunda = documento({
      brief,
      estructura: { meta: modulo },
      cuerpo: pagina.render.cuerpo,
    });
    assert.equal(primera, segunda, `${pagina.nombre}: dos corridas dan HTML distinto`);
    assert.equal(primera, pagina.html);
  }
});

test('cada estructura usa sus propias clases: no hay hoja compartida', () => {
  // Si dos estructuras repitieran los nombres de sus bloques principales, la
  // «independencia» sería un detalle de nombres, no de maquetación.
  const prefijos = generadas.map((pagina) => {
    const clases = new Set(
      [...pagina.html.matchAll(/class="([^"]+)"/g)]
        .flatMap((m) => m[1].split(/\s+/))
        .filter((c) => c && !['boton', 'campo', 'marca', 'pie', 'menu', 'form', 'lista', 'rotulo'].includes(c))
    );
    return { nombre: pagina.nombre, clases };
  });

  for (const [a, b] of paresDelistas(prefijos)) {
    const compartidas = [...a.clases].filter(
      (clase) => b.clases.has(clase) && !/^(titular|boton|campo|pie|marca|menu|form|lista|rotulo|cabecera|seccion|banda)/.test(clase)
    );
    const genericas = compartidas.filter((clase) => !/[-_]/.test(clase));
    assert.deepEqual(genericas, [], `${a.nombre} y ${b.nombre} comparten clases propias: ${genericas.join(', ')}`);
  }
});

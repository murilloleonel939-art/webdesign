// Reglas de contenido y de HTML sobre las tres páginas generadas.
//
// Lo que se comprueba aquí no depende del diseño: encabezados, landmarks, alt,
// JSON-LD, datos de contacto tomados del brief y ausencia de relleno inventado.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cargarBrief } from '../lib/brief.mjs';
import { dimensionesDeFotos } from '../lib/fotos.mjs';
import { documento } from '../generar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const brief = cargarBrief(path.join(RAIZ, 'briefs', 'abogados-bogota.json'));
const minimo = cargarBrief(path.join(RAIZ, 'briefs', 'minimo.json'));

const dimensiones = dimensionesDeFotos(brief, path.join(RAIZ, 'img'));

const paginas = [];
for (const nombre of NOMBRES) {
  const modulo = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
  const construir = (fuente) =>
    documento({
      brief: fuente,
      estructura: modulo,
      cuerpo: modulo.render(fuente, { dimensiones, ancla: '#' }).cuerpo,
    });
  paginas.push({
    nombre,
    modulo,
    html: construir(brief),
    conMinimo: construir(minimo),
  });
}

const encabezados = (html) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => ({
    nivel: Number(m[1]),
    texto: m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  }));

for (const pagina of paginas) {
  test(`${pagina.nombre}: HTML semántico y accesible`, () => {
    assert.equal((pagina.html.match(/<h1\b/g) || []).length, 1, 'tiene que haber un solo h1');
    assert.equal((pagina.html.match(/<main\b/g) || []).length, 1, 'un solo main');
    for (const etiqueta of ['<header', '<nav', '<main', '<footer']) {
      assert.ok(pagina.html.includes(etiqueta), `falta ${etiqueta}>`);
    }

    // Sin saltos de nivel: h1 → h2 → h3, nunca h2 → h4.
    const titulos = encabezados(pagina.html);
    assert.ok(titulos.length >= 5);
    assert.equal(titulos[0].nivel, 1, 'el primer encabezado tiene que ser el h1');
    let anterior = titulos[0].nivel;
    for (const titulo of titulos.slice(1)) {
      assert.ok(
        titulo.nivel <= anterior + 1,
        `salto de nivel: h${anterior} → h${titulo.nivel} en «${titulo.texto}»`
      );
      assert.ok(titulo.texto.length > 0, 'encabezado vacío');
      anterior = titulo.nivel;
    }

    // Toda imagen trae alt escrito en el brief y existe en disco.
    const imagenes = [...pagina.html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    assert.ok(imagenes.length >= 3, 'hacen falta fotos');
    for (const img of imagenes) {
      const alt = (img.match(/alt="([^"]*)"/) || [])[1];
      const src = (img.match(/src="([^"]*)"/) || [])[1];
      assert.ok(alt && alt.trim().length > 3, `imagen sin alt: ${img.slice(0, 60)}`);
      assert.ok(img.includes('width=') && img.includes('height='), `imagen sin medidas: ${src}`);
      assert.ok(fs.existsSync(path.join(RAIZ, 'img', src.replace(/^img\//, ''))), `no existe ${src}`);
      const delBrief = brief.fotos.some((foto) => foto.alt === alt);
      assert.ok(delBrief, 'el alt no sale del brief: se estaría inventando una descripción');
    }
  });

  test(`${pagina.nombre}: datos estructurados y contacto salen del brief`, () => {
    const jsonld = pagina.html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(jsonld, 'falta JSON-LD');
    const datos = JSON.parse(jsonld[1]);
    assert.equal(datos['@type'], 'LegalService');
    assert.equal(datos.name, brief.negocio.nombre);
    assert.equal(datos.telephone, brief.contacto.telefono);
    assert.equal(datos.email, brief.contacto.email);
    assert.equal(datos.address.streetAddress, brief.contacto.direccion);
    assert.deepEqual(datos.knowsAbout, brief.areas.map((a) => a.titulo));

    // Los datos duros aparecen escritos tal cual, sin reformatear.
    assert.ok(pagina.html.includes(brief.contacto.telefono));
    assert.ok(pagina.html.includes(brief.contacto.email));
    assert.ok(pagina.html.includes(brief.contacto.direccion));
    assert.ok(pagina.html.includes(`tel:${brief.contacto.telefono_enlace}`));
    assert.ok(pagina.html.includes(`mailto:${brief.contacto.email}`));
  });

  test(`${pagina.nombre}: sin datos inventados ni relleno`, () => {
    const texto = pagina.html
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');

    const prohibido = [
      /lorem ipsum/i,
      /\bTODO\b/,
      /certificad[oa]s? por/i,
      /\d+\s*años de experiencia/i,
      /\+\s*\d+\s*casos/i,
      /testimonios? de clientes/i,
      /\bgarantizado\b/i,
      /\d+\s*%\s*de (éxito|casos ganados)/i,
    ];
    for (const patron of prohibido) {
      assert.doesNotMatch(texto, patron, `aparece contenido prohibido: ${patron}`);
    }

    // Todo el texto del cuerpo tiene que venir del brief: las únicas cadenas
    // propias permitidas son las de interfaz (rótulos, botones, créditos).
    const propias = (frase) => !texto.includes(frase);
    assert.ok(propias('un despacho líder'), 'no se pueden inventar calificativos');
  });

  test(`${pagina.nombre}: los anclas internas existen`, () => {
    const enlaces = [...pagina.html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    for (const ancla of new Set(enlaces)) {
      assert.ok(
        new RegExp(`id="${ancla}"`).test(pagina.html),
        `el enlace #${ancla} no tiene destino`
      );
    }
  });

  test(`${pagina.nombre}: con un brief mínimo no se rellena nada`, () => {
    const html = pagina.conMinimo;
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.match(html, /Taller Mínimo/);
    assert.ok(!html.includes('id="consulta"'), 'sin datos de consulta no debe haber consulta');
    assert.ok(!html.includes('<form'), 'sin opciones de consulta no debe haber formulario');
    assert.ok(!html.includes('id="proceso"'), 'sin pasos no debe haber proceso');
    assert.ok(!html.includes('id="aviso-legal"'), 'sin texto de aviso no debe haber aviso');
    assert.ok(!/class="[^"]*figcaption/.test(html));
    assert.doesNotMatch(html, /<p[^>]*>\s*<\/p>/, 'no puede haber párrafos vacíos');
    assert.doesNotMatch(html, /<h2[^>]*>\s*<\/h2>/, 'no puede haber h2 vacíos');
    assert.ok(!html.includes('tel:'), 'sin teléfono en el brief no se imprime un teléfono');
  });
}

test('la consulta imprime solo los campos que el brief permite', () => {
  for (const pagina of paginas) {
    const campos = [...pagina.html.matchAll(/<(input|select|textarea)\b[^>]*>/g)].length;
    assert.ok(campos >= 3 && campos <= 7, `${pagina.nombre}: ${campos} campos en el formulario`);
    assert.match(pagina.html, /<button[^>]*type="submit"/);
  }
});

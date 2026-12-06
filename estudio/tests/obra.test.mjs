import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { componerObra, slugDisponible, unirBrief } from '../lib/obra.mjs';

const GENERADOR = path.resolve('..', 'obras', 'generador');
const IMG = path.join(GENERADOR, 'img');
const HAY_GENERADOR = fs.existsSync(path.join(GENERADOR, 'estructuras', 'editorial-asimetrica', 'render.mjs'));

const preparar = () => {
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-obra-'));
  const biblioteca = path.join(datos, 'biblioteca');
  fs.mkdirSync(biblioteca, { recursive: true });
  for (const archivo of fs.readdirSync(IMG)) {
    if (archivo.endsWith('.jpg')) fs.copyFileSync(path.join(IMG, archivo), path.join(biblioteca, archivo));
  }
  return {
    datos,
    biblioteca,
    obras: path.join(datos, 'obras'),
    generador: GENERADOR,
  };
};

const briefReferencia = () => JSON.parse(fs.readFileSync(path.join(GENERADOR, 'briefs', 'abogados-bogota.json'), 'utf8'));

test('el brief final lleva las fotos de la biblioteca y no la ficha de Unsplash', () => {
  const brief = unirBrief(
    { negocio: { nombre: 'X' }, fotos: [] },
    {
      encargo: { negocio: { ciudad: 'Bogotá', pais: 'Colombia', alcance: 'local' }, direccion_diseno: { frase: 'F' } },
      fotos: [
        {
          archivo: 'hero-a.jpg',
          alt: 'Algo',
          seccion: 'hero',
          etiquetas: ['hero'],
          credito: { fotografo: 'A' },
          unsplash: { id: 'a', descarga: 'https://api.unsplash.com/photos/a/download' },
        },
      ],
    }
  );
  assert.equal(brief.fotos.length, 1);
  assert.ok(!('unsplash' in brief.fotos[0]));
  assert.equal(brief.negocio.ciudad, 'Bogotá');
  assert.equal(brief.direccion_diseno.frase, 'F');
});

test('slugDisponible no repite carpeta', () => {
  const cfg = preparar();
  fs.mkdirSync(path.join(cfg.obras, 'obra'), { recursive: true });
  assert.equal(slugDisponible(cfg, 'obra'), 'obra-2');
  assert.equal(slugDisponible(cfg, 'otra'), 'otra');
});

for (const estructura of ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros']) {
  test(`la estructura ${estructura} del generador publica la obra completa`, { skip: !HAY_GENERADOR }, async () => {
    const cfg = preparar();
    const bruto = briefReferencia();
    // El validador real del generador decide si el brief sirve.
    const { validarBrief } = await import(path.join(GENERADOR, 'lib', 'brief.mjs'));
    const brief = validarBrief(bruto, 'prueba');

    const destino = path.join(cfg.obras, estructura);
    const obra = await componerObra({ brief, estructura, destino, cfg });

    const html = fs.readFileSync(path.join(destino, 'index.html'), 'utf8');
    assert.match(html, /Berrocal &amp; Sierra/);
    assert.match(html, /application\/ld\+json/);
    assert.match(html, /<link rel="stylesheet" href="css\/estilos.css">/);

    assert.ok(fs.existsSync(path.join(destino, 'css', 'estilos.css')));
    assert.ok(obra.archivos.length > 0);
    for (const archivo of obra.archivos) {
      assert.ok(fs.existsSync(path.join(destino, 'img', archivo)), archivo);
    }
    assert.ok(obra.secciones.length >= 4);
    assert.equal(obra.meta.nombre, estructura);
  });
}

test('la página generada no lleva rutas del generador ni del disco', { skip: !HAY_GENERADOR }, async () => {
  const cfg = preparar();
  const { validarBrief } = await import(path.join(GENERADOR, 'lib', 'brief.mjs'));
  const brief = validarBrief(briefReferencia(), 'prueba');
  const destino = path.join(cfg.obras, 'editorial-asimetrica');
  await componerObra({ brief, estructura: 'editorial-asimetrica', destino, cfg });

  const html = fs.readFileSync(path.join(destino, 'index.html'), 'utf8');
  assert.ok(!html.includes(GENERADOR));
  assert.ok(!html.includes('/data/'));
});

test('una foto ausente en la biblioteca se avisa antes de escribir la página', { skip: !HAY_GENERADOR }, async () => {
  const cfg = preparar();
  fs.rmSync(path.join(cfg.biblioteca, 'hero-ventana.jpg'));
  const { validarBrief } = await import(path.join(GENERADOR, 'lib', 'brief.mjs'));
  const brief = validarBrief(briefReferencia(), 'prueba');
  await assert.rejects(
    () => componerObra({ brief, estructura: 'editorial-asimetrica', destino: path.join(cfg.obras, 'x'), cfg }),
    /biblioteca/
  );
});

test('una estructura que no existe falla con un mensaje claro', { skip: !HAY_GENERADOR }, async () => {
  const cfg = preparar();
  await assert.rejects(
    () => componerObra({ brief: {}, estructura: 'inventada', destino: path.join(cfg.obras, 'x'), cfg }),
    /no existe en el generador/
  );
});

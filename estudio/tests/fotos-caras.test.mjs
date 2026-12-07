// C y F sobre la búsqueda de fotos: el recorte de caras y las fotos que delatan
// otro país.
//
// Nada de esto sale a la red: la respuesta de Unsplash se simula con la misma
// forma que devuelve la API (`urls.raw`, `alt_description`, `user`).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALTO_BANDA,
  ANCHO_FOTO,
  descargarFoto,
  fotoDeUnsplash,
  mencionaPersonas,
  urlDeDescarga,
} from '../lib/fotos.mjs';

const resultado = (id, alt) => ({
  id,
  alt_description: alt,
  description: alt,
  urls: { raw: `https://images.unsplash.com/photo-${id}` },
  links: { download_location: `https://api.unsplash.com/photos/${id}/download` },
  user: { name: 'Fotógrafo', username: 'foto', links: { html: 'https://unsplash.com/@foto' } },
});

const MECANICO = 'A mechanic in a grey uniform inspecting the engine of a car';
const FACHADA = 'The storefront of an auto repair shop on a quiet street';

// --- C: caras completas ---------------------------------------------------

test('C: una foto de personas pide el recorte centrado en caras', () => {
  const url = urlDeDescarga(resultado('mecanico', MECANICO), { personas: true });
  assert.match(url, /[?&]crop=faces(&|$)/);
  assert.match(url, /[?&]fit=crop(&|$)/);
  assert.match(url, new RegExp(`[?&]w=${ANCHO_FOTO}(&|$)`));
  assert.match(url, new RegExp(`[?&]h=${ALTO_BANDA}(&|$)`));
});

test('C: una foto de fachada no se recorta por caras', () => {
  const url = urlDeDescarga(resultado('fachada', FACHADA), { personas: false });
  assert.doesNotMatch(url, /crop=faces/);
  assert.match(url, /[?&]fit=max(&|$)/);
});

test('C: el alt decide, y entiende el castellano además del inglés', () => {
  assert.equal(mencionaPersonas('Mecánico trabajando en el taller'), true);
  assert.equal(mencionaPersonas('Manos cambiando una llanta'), true);
  assert.equal(mencionaPersonas('Retrato de la dentista en su consulta'), true);
  assert.equal(mencionaPersonas('Equipo de la floristería'), true);
  assert.equal(mencionaPersonas(MECANICO), true);
  assert.equal(mencionaPersonas(FACHADA), false);
  assert.equal(mencionaPersonas('Auto repair shop exterior'), false);
});

test('C: la URL pedida queda en el registro de la foto', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-caras-'));
  const foto = fotoDeUnsplash({
    resultado: resultado('mecanico', MECANICO),
    seccion: 'hero',
    etiqueta: 'hero',
    consulta: 'mecánico trabajando',
  });

  const pedidas = [];
  const fetchImpl = async (url) => {
    pedidas.push(url);
    return {
      ok: true,
      headers: { get: () => 'image/jpeg' },
      arrayBuffer: async () => new Uint8Array(2048).buffer,
    };
  };

  await descargarFoto({ foto, resultado: resultado('mecanico', MECANICO), carpeta, fetchImpl });

  assert.equal(pedidas.length, 1);
  assert.match(pedidas[0], /crop=faces/);
  assert.equal(foto.unsplash.url_pedida, pedidas[0]);
  assert.equal(foto.unsplash.recorte, 'caras');
  assert.ok(fs.existsSync(path.join(carpeta, foto.archivo)));
  fs.rmSync(carpeta, { recursive: true, force: true });
});

test('C: una fachada se baja entera y también deja constancia', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-caras-'));
  const foto = fotoDeUnsplash({
    resultado: resultado('fachada', FACHADA),
    seccion: 'ciudad',
    etiqueta: 'ciudad',
    consulta: 'auto repair shop exterior',
  });
  const pedidas = [];
  const fetchImpl = async (url) => {
    pedidas.push(url);
    return {
      ok: true,
      headers: { get: () => 'image/jpeg' },
      arrayBuffer: async () => new Uint8Array(2048).buffer,
    };
  };

  await descargarFoto({ foto, resultado: resultado('fachada', FACHADA), carpeta, fetchImpl });
  assert.doesNotMatch(pedidas[0], /crop=faces/);
  assert.equal(foto.unsplash.url_pedida, pedidas[0]);
  assert.equal(foto.unsplash.recorte, 'completo');
  fs.rmSync(carpeta, { recursive: true, force: true });
});

// --- F: la foto no puede delatar otro país --------------------------------
//
// La foto publicada en `taller-el-progreso-2` era un garaje de Ontario bajo un
// titular que decía Laureles: el alt citaba un cartel («OPEN») y el filtro lo
// aceptó porque nombraba el oficio.

import {
  citaRotuloExtranjero,
  conseguirFotos,
  elegirCandidata,
  esAltGenerico,
  palabraEnAlt,
} from '../lib/fotos.mjs';

const CON_CARTEL = 'Cars parked in front of an auto service garage with a sign reading "OPEN"';

test('F: un alt que cita un cartel se descarta', () => {
  assert.equal(citaRotuloExtranjero(CON_CARTEL), true);
  assert.equal(citaRotuloExtranjero('A & A GARAGE · OPEN 7 DAYS A WEEK'), true);
  assert.equal(citaRotuloExtranjero('AUTO SERVICE · SINCE 1971'), true);
  assert.equal(citaRotuloExtranjero('Tires and rims displayed outside the shop'), true);
});

test('F: un alt que solo describe el oficio no se descarta', () => {
  assert.equal(citaRotuloExtranjero(MECANICO), false);
  assert.equal(citaRotuloExtranjero('Mechanic working on a car engine in a workshop'), false);
  assert.equal(citaRotuloExtranjero('A set of wrenches on a workbench'), false);
});

test('F: la candidata con cartel no se elige aunque nombre el oficio', () => {
  const palabras = ['mechanic', 'garage', 'repair', 'car', 'auto', 'tires'];
  const candidata = elegirCandidata([resultado('cartel', CON_CARTEL)], { palabras, preferir: 'lugar' });
  assert.equal(candidata, null);
});

test('F: si toda la cadena de la fachada lleva cartel, queda una foto de detalle', async () => {
  // La fachada de `garage shop front` decía antes solo «garage doors», que ya no
  // cuenta como rótulo (en minúscula describe la escena): lleva el cartel escrito
  // para que la cadena tenga, de verdad, las tres fachadas con letrero.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-detalle-'));
  const cfg = { unsplash: 'clave-de-prueba', biblioteca: tmp };

  const porConsulta = {
    'mecánico trabajando': [resultado('m1', MECANICO)],
    'mecánico equipo': [resultado('m2', 'Two mechanics working together in a workshop')],
    'car handover customer': [resultado('m3', 'A mechanic handing car keys to a customer')],
    'reparación carro': [resultado('m4', 'A mechanic rebuilding an engine on a bench')],
    'auto repair shop exterior': [resultado('c1', CON_CARTEL)],
    'garage shop front': [resultado('c2', 'A beige building with garage doors and a sign reading "OPEN"')],
    'car workshop building': [resultado('c3', 'AUTO SERVICE · SINCE 1971')],
    'mechanic tools workbench': [resultado('c4', 'A set of wrenches on a workbench in a workshop')],
  };

  const fetchImpl = async (url) => {
    if (String(url).includes('/search/photos')) {
      const consulta = new URL(url).searchParams.get('query');
      const resultados = porConsulta[consulta] || [];
      return { ok: true, status: 200, json: async () => ({ results: resultados }) };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'image/jpeg' },
      arrayBuffer: async () => new Uint8Array(2048).buffer,
    };
  };

  const { fotos, plan } = await conseguirFotos({
    encargo: { negocio: { nombre: 'Taller', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' } },
    cfg,
    fetchImpl,
  });

  const ciudad = fotos.find((f) => f.seccion === 'ciudad');
  assert.ok(ciudad, 'la sección ciudad se quedó sin foto');
  assert.doesNotMatch(ciudad.alt, /garage|OPEN|AUTO SERVICE/i);
  assert.match(ciudad.alt, /tools|wrenches/i);
  const paso = plan.find((p) => p.seccion === 'ciudad');
  assert.equal(paso.ganadora, 'mechanic tools workbench');
  fs.rmSync(tmp, { recursive: true, force: true });
});

// --- F: el filtro de rótulos no se come la foto buena ----------------------
//
// Los diez alts que Unsplash devolvió de verdad para `mechanic car repair`
// (tests/fixtures/unsplash-mechanic-car-repair.json, pedidos el 2026-12-07 y
// guardados sin retocar). Con la lista aplicada a cualquier caja se caían cuatro
// —entre ellos el del hero que se publicó—, que solo dicen «repair»/«open»/
// «garage» describiendo la escena, no citando un cartel.

const AQUI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const LOTE_REAL = JSON.parse(
  fs.readFileSync(path.join(AQUI, 'tests', 'fixtures', 'unsplash-mechanic-car-repair.json'), 'utf8')
).alts;

const HERO_PUBLICADO =
  'Mechanics working on cars in a bright, spacious automotive repair workshop';

// El oficio del taller, tal como lo pide el plan del sector.
const OFICIO_TALLER = [
  'mechanic',
  'mechanics',
  'mecanic',
  'engine',
  'car',
  'auto',
  'vehicle',
  'tire',
  'wrench',
  'technician',
  'motor',
];

// Lo que la cadena deja pasar para el hero: ni postal genérica, ni fachada de
// otro país, y que el alt nombre el oficio (si no, `elegirCandidata` la salta).
const utilizables = (alts) =>
  alts.filter(
    (alt) => !esAltGenerico(alt) && !citaRotuloExtranjero(alt) && palabraEnAlt(alt, OFICIO_TALLER)
  );

test('F: el lote real de `mechanic car repair` deja al menos 4 alts utilizables', () => {
  const sirven = utilizables(LOTE_REAL);
  assert.ok(
    sirven.length >= 4,
    `solo ${sirven.length} de ${LOTE_REAL.length} alts sirven: ${JSON.stringify(sirven)}`
  );
});

test('F: la foto del hero publicado vuelve a ser aceptada', () => {
  assert.equal(citaRotuloExtranjero(HERO_PUBLICADO), false);
  assert.ok(utilizables(LOTE_REAL).includes(HERO_PUBLICADO));
});

test('F: del lote real se elige la foto del hero', () => {
  const candidatos = LOTE_REAL.map((alt, i) => resultado(`r${i}`, alt));
  const elegida = elegirCandidata(candidatos, {
    palabras: ['mechanic', 'repair', 'car', 'workshop', 'engine'],
    preferir: 'lugar',
  });
  // El último alt empata en puntaje; el empate lo rompe el orden del lote.
  assert.equal(elegida?.alt_description, HERO_PUBLICADO);
});

test('F: un cartel entre comillas se descarta siempre', () => {
  assert.equal(citaRotuloExtranjero(CON_CARTEL), true);
  assert.equal(citaRotuloExtranjero('Mecánico trabajando bajo un cartel que dice "OPEN"'), true);
  assert.equal(citaRotuloExtranjero('Un taller con el cartel «ABIERTO» en la puerta'), true);
});

test('F: OPEN, REPAIR y GARAGE solo son rótulo en mayúsculas', () => {
  assert.equal(citaRotuloExtranjero('A & A GARAGE'), true);
  assert.equal(citaRotuloExtranjero('AUTO REPAIR SHOP'), true);
  assert.equal(citaRotuloExtranjero('Mechanic with hood OPEN'), true);
  assert.equal(citaRotuloExtranjero('A mechanic opening the hood of a car'), false);
  assert.equal(citaRotuloExtranjero('man holding open-wide car trunk'), false);
  assert.equal(citaRotuloExtranjero('a man working on a car in a garage'), false);
  assert.equal(citaRotuloExtranjero('Car body repair in progress'), false);
});

test('F: detrás de «sign reading» / «reads» la palabra ya es rótulo', () => {
  assert.equal(citaRotuloExtranjero('A garage with a sign reading open'), true);
  assert.equal(citaRotuloExtranjero('A shop with a sign that reads repair'), true);
  assert.equal(citaRotuloExtranjero('A door that reads garage'), true);
});

test('F: «auto service», «since» y compañía cuentan siempre, en cualquier caja', () => {
  for (const alt of [
    'AUTO SERVICE',
    'auto service · since 1971',
    'Oil change every 7 days',
    'Mon-Fri oil change',
    'Tires and rims displayed outside the shop',
    'Import motors from Japan',
  ]) {
    assert.equal(citaRotuloExtranjero(alt), true, `no se descartó: ${alt}`);
  }
});

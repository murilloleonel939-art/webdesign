// CLI, validación del brief y archivos que quedan en disco.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { validarBrief, ErrorDeBrief } from '../lib/brief.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const CLI = path.join(RAIZ, 'generar.mjs');
const BRIEF = path.join(RAIZ, 'briefs', 'abogados-bogota.json');

const correr = (argumentos) => {
  try {
    const salida = execFileSync(process.execPath, [CLI, ...argumentos], {
      cwd: RAIZ,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { codigo: 0, salida };
  } catch (error) {
    return {
      codigo: error.status ?? 1,
      salida: `${error.stdout || ''}${error.stderr || ''}`,
    };
  }
};

const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-'));
const escribirBrief = (nombre, contenido) => {
  const ruta = path.join(temporal, nombre);
  fs.writeFileSync(ruta, JSON.stringify(contenido));
  return ruta;
};

test('--todas genera las tres estructuras y el índice', () => {
  const { codigo, salida } = correr(['--brief', BRIEF, '--todas']);
  assert.equal(codigo, 0, salida);

  for (const nombre of ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros']) {
    const carpeta = path.join(RAIZ, 'salida', nombre);
    assert.ok(fs.existsSync(path.join(carpeta, 'index.html')), `falta ${nombre}/index.html`);
    assert.ok(fs.existsSync(path.join(carpeta, 'css', 'estilos.css')), `falta ${nombre}/css`);
    const fotos = fs.readdirSync(path.join(carpeta, 'img'));
    assert.ok(fotos.length >= 3, `${nombre}: no copió las fotos`);
    for (const foto of fotos) {
      assert.equal(
        fs.readFileSync(path.join(carpeta, 'img', foto)).length,
        fs.readFileSync(path.join(RAIZ, 'img', foto)).length,
        `${nombre}: ${foto} quedó a medias`
      );
    }
  }

  const indice = fs.readFileSync(path.join(RAIZ, 'salida', 'indice.html'), 'utf8');
  for (const nombre of ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros']) {
    assert.ok(indice.includes(`./${nombre}/index.html`), `el índice no enlaza ${nombre}`);
  }
});

test('dos corridas producen bytes idénticos', () => {
  correr(['--brief', BRIEF, '--todas']);
  const lectura = () =>
    ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'].map((nombre) =>
      fs.readFileSync(path.join(RAIZ, 'salida', nombre, 'index.html'), 'utf8')
    );
  const primera = lectura();
  correr(['--brief', BRIEF, '--todas']);
  const segunda = lectura();
  assert.deepEqual(segunda, primera, 'el render no es determinista');
});

test('--estructura escribe solo la carpeta pedida, en la ruta indicada', () => {
  const destino = path.join(RAIZ, 'salida', 'prueba-cli');
  fs.rmSync(destino, { recursive: true, force: true });
  const { codigo, salida } = correr([
    '--brief',
    BRIEF,
    '--estructura',
    'editorial-asimetrica',
    '--salida',
    destino,
  ]);
  assert.equal(codigo, 0, salida);
  assert.ok(fs.existsSync(path.join(destino, 'index.html')));
  fs.rmSync(destino, { recursive: true, force: true });
});

test('los errores de uso salen con código 2 y explican qué falta', () => {
  const sinBrief = correr(['--todas']);
  assert.equal(sinBrief.codigo, 2);
  assert.match(sinBrief.salida, /falta --brief/);

  const dosModos = correr(['--brief', BRIEF, '--todas', '--estructura', 'editorial-asimetrica']);
  assert.equal(dosModos.codigo, 2);
  assert.match(dosModos.salida, /se excluyen/);

  const desconocida = correr(['--brief', BRIEF, '--estructura', 'no-existe']);
  assert.equal(desconocida.codigo, 2);
  assert.match(desconocida.salida, /no existe la estructura/);

  const argRaro = correr(['--brief', BRIEF, '--estructura', 'editorial-asimetrica', '--turbo']);
  assert.equal(argRaro.codigo, 2);
  assert.match(argRaro.salida, /argumento desconocido/);

  const ayuda = correr(['--ayuda']);
  assert.equal(ayuda.codigo, 0);
  assert.match(ayuda.salida, /--estructura/);
});

test('el brief se valida antes de generar nada', () => {
  assert.throws(() => validarBrief({}), ErrorDeBrief);
  assert.throws(() => validarBrief({ negocio: {} }), /negocio\.nombre/);
  assert.throws(
    () => validarBrief({ negocio: { nombre: 'X' }, areas: [{ problema: 'algo' }] }),
    /areas\[0\]\.titulo/
  );
  assert.throws(
    () =>
      validarBrief({
        negocio: { nombre: 'X' },
        areas: [
          { id: 'a', titulo: 'A', puntos: ['uno'] },
          { id: 'a', titulo: 'B', puntos: ['dos'] },
        ],
      }),
    /repetido/
  );
  assert.throws(
    () => validarBrief({ negocio: { nombre: 'X' }, areas: [{ titulo: 'A' }] }),
    /sin problema ni puntos/
  );
  assert.throws(
    () => validarBrief({ negocio: { nombre: 'X' }, fotos: [{ archivo: 'a.jpg' }] }),
    /alt es obligatorio/
  );
  assert.throws(
    () => validarBrief({ negocio: { nombre: 'X' }, fotos: [{ archivo: '../a.jpg', alt: 'x' }] }),
    /dentro de img/
  );
});

test('un brief inválido en disco detiene la corrida con código 2', () => {
  const ruta = escribirBrief('sin-nombre.json', { areas: [] });
  const { codigo, salida } = correr(['--brief', ruta, '--estructura', 'editorial-asimetrica']);
  assert.equal(codigo, 2);
  assert.match(salida, /negocio/);
});

test('una foto que el brief pide y no existe es un error, no una imagen rota', () => {
  const ruta = escribirBrief('foto-faltante.json', {
    negocio: { nombre: 'X' },
    fotos: [{ archivo: 'no-existe.jpg', alt: 'Una foto que no está', seccion: 'hero' }],
  });
  const { codigo, salida } = correr(['--brief', ruta, '--estructura', 'editorial-asimetrica']);
  assert.equal(codigo, 1);
  assert.match(salida, /no está en/);
});

test('el generador no llama a ningún modelo ni a la red', () => {
  const archivos = [
    path.join(RAIZ, 'generar.mjs'),
    ...fs.readdirSync(path.join(RAIZ, 'lib')).map((archivo) => path.join(RAIZ, 'lib', archivo)),
    ...['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'].map((nombre) =>
      path.join(RAIZ, 'estructuras', nombre, 'render.mjs')
    ),
  ];
  for (const archivo of archivos) {
    const codigo = fs.readFileSync(archivo, 'utf8');
    assert.doesNotMatch(codigo, /\bfetch\s*\(/, `${archivo}: usa fetch`);
    assert.doesNotMatch(codigo, /https:\/\/api\./, `${archivo}: apunta a una API`);
    assert.doesNotMatch(codigo, /process\.env\.[A-Z_]*(KEY|TOKEN|SECRET)/, `${archivo}: pide credenciales`);
    assert.doesNotMatch(codigo, /openai|anthropic|gemini/i, `${archivo}: nombra un proveedor de modelos`);
  }
});

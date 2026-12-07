import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { COOKIE, cookieDe, crearAlmacen, nuevaSesion, sidDe } from '../lib/sesiones.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-sesiones-'));

test('una sesión nueva nace conversando y sin encargo', () => {
  const s = nuevaSesion();
  assert.equal(s.estado, 'conversando');
  assert.equal(s.encargo, null);
  assert.deepEqual(s.mensajes, []);
  assert.match(s.id, /^[a-f0-9-]{36}$/);
});

test('se guarda y se vuelve a leer igual', () => {
  const almacen = crearAlmacen(carpeta());
  const s = almacen.crear();
  s.mensajes.push({ rol: 'cliente', texto: 'hola' });
  almacen.guardar(s);
  const leida = almacen.leer(s.id);
  assert.equal(leida.mensajes[0].texto, 'hola');
  assert.equal(leida.id, s.id);
});

test('un id inventado no lee nada', () => {
  const almacen = crearAlmacen(carpeta());
  assert.equal(almacen.leer('../../etc/passwd'), null);
  assert.equal(almacen.leer(''), null);
  assert.equal(almacen.leer(null), null);
});

test('no se puede guardar con un id que no es un id', () => {
  const almacen = crearAlmacen(carpeta());
  assert.throws(() => almacen.guardar({ id: '../x', mensajes: [] }), /Identificador/);
});

test('el historial se recorta para que el archivo no crezca sin fin', () => {
  const almacen = crearAlmacen(carpeta());
  const s = almacen.crear();
  for (let i = 0; i < 100; i += 1) s.mensajes.push({ rol: 'estudio', texto: `m${i}` });
  almacen.guardar(s);
  assert.equal(almacen.leer(s.id).mensajes.length, 60);
  assert.equal(almacen.leer(s.id).mensajes.at(-1).texto, 'm99');
});

// Lo que dijo el cliente no se tira: de ahí salen el teléfono, el correo y la
// dirección, y el número suele estar en el primer mensaje de la conversación.
test('el recorte conserva el primer mensaje del cliente y el último', () => {
  const almacen = crearAlmacen(carpeta());
  const s = almacen.crear();
  for (let i = 0; i < 100; i += 1) {
    s.mensajes.push({ rol: 'cliente', texto: `c${i}` });
    s.mensajes.push({ rol: 'estudio', texto: `e${i}` });
  }
  almacen.guardar(s);
  const guardados = almacen.leer(s.id).mensajes;
  const dichos = guardados.filter((m) => m.rol === 'cliente').map((m) => m.texto);
  assert.equal(dichos[0], 'c0', 'el encargo inicial se perdió');
  assert.equal(dichos.at(-1), 'c99');
  assert.ok(guardados.length <= 60, `la sesión creció a ${guardados.length} mensajes`);
  assert.ok(
    guardados.some((m) => m.rol === 'estudio'),
    'también se conserva el hilo del estudio'
  );
});

test('un trabajo que sobrevivió al proceso se marca interrumpido', () => {
  const dir = carpeta();
  const almacen = crearAlmacen(dir);
  const s = almacen.crear();
  s.estado = 'trabajando';
  s.trabajo = { fase: 'midiendo' };
  almacen.guardar(s);

  const mismoProceso = crearAlmacen(dir);
  const leida = mismoProceso.leer(s.id);
  assert.equal(leida.estado, 'error');
  assert.match(leida.error, /interrumpido/);
});

test('si el trabajo sigue vivo en memoria no se marca interrumpido', () => {
  const dir = carpeta();
  const almacen = crearAlmacen(dir);
  const s = almacen.crear();
  s.estado = 'trabajando';
  almacen.guardar(s);

  const conActivo = crearAlmacen(dir, { activo: (id) => id === s.id });
  assert.equal(conActivo.leer(s.id).estado, 'trabajando');
});

test('la cookie es HttpOnly, SameSite y con caducidad', () => {
  const c = cookieDe('abc-123');
  assert.match(c, new RegExp(`^${COOKIE}=abc-123`));
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Lax/);
  assert.match(c, /Max-Age=/);
  assert.ok(!/Secure/.test(c));
});

test('la cookie se lee entre otras cookies', () => {
  const req = { headers: { cookie: `otra=1; ${COOKIE}=xyz; otra2=3` } };
  assert.equal(sidDe(req), 'xyz');
  assert.equal(sidDe({ headers: {} }), null);
});

test('la escritura es atómica: no queda ningún temporal', () => {
  const dir = carpeta();
  const almacen = crearAlmacen(dir);
  const s = almacen.crear();
  almacen.guardar(s);
  const archivos = fs.readdirSync(dir);
  assert.equal(archivos.length, 1);
  assert.ok(archivos[0].endsWith('.json'));
});

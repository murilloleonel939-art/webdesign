// El teléfono que dictó el cliente tiene que llegar a la página publicada.
//
// En la corrida real el cliente escribió «El WhatsApp es 300 214 5566» y la
// página salió con `+57 304 512 8890` —inventado— y sin enlace. La extracción
// funcionaba en aislamiento: el fallo estaba en el flujo, que no recibía la
// conversación completa y se quedaba con lo que el modelo había propuesto.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { crearAlmacen } from '../lib/sesiones.mjs';
import { pedirContenido } from '../lib/contenido.mjs';
import { componerObra } from '../lib/obra.mjs';

const AQUI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GENERADOR = path.join(AQUI, '..', 'obras', 'generador');
const cfg = { generador: GENERADOR };

const NEGOCIO = {
  nombre: 'Taller El Progreso',
  tipo: 'taller mecánico',
  ciudad: 'Medellín',
  pais: 'Colombia',
  codigo_pais: 'CO',
};

// Lo que respondió el modelo en la corrida real: un WhatsApp inventado y con
// origen equivocado, para colmo.
const contenidoDelModelo = (whatsapp) => ({
  negocio: NEGOCIO,
  vende_a: 'personas',
  areas: [{ titulo: 'Mantenimiento', problema: 'Se revisa lo que se gasta antes de cobrar.' }],
  contacto: {
    telefono: '+57 304 512 8890',
    whatsapp,
    email: 'contacto@tallerelprogreso.com.co',
    direccion: 'Carrera 78 # 34-12, Laureles',
    origen: {
      telefono: 'inventado',
      whatsapp: 'inventado',
      email: 'inventado',
      maps: 'inventado',
      redes: 'inventado',
    },
  },
});

const pedir = async (mensajes, whatsapp = '573045128890') => {
  const llamar = async () => ({ texto: JSON.stringify(contenidoDelModelo(whatsapp)) });
  return pedirContenido(
    {
      encargo: { negocio: NEGOCIO },
      sesion: { mensajes },
      estructura: { nombre: 'editorial-asimetrica', razon: 'prueba' },
      fotos: [],
      referencias: [],
      skill: null,
      cfg,
      llamar,
    },
    { validar: null }
  );
};

test('el número dictado manda sobre el que inventó el modelo', async () => {
  const { brief } = await pedir([
    { rol: 'cliente', texto: 'El WhatsApp es 300 214 5566. Necesito una página para el taller.' },
  ]);
  assert.equal(brief.contacto.whatsapp, '573002145566');
  assert.equal(brief.contacto.origen.whatsapp, 'dicho');
  assert.equal(brief.contacto.telefono, '300 214 5566');
  assert.equal(brief.contacto.telefono_visible, '+57 300 214 5566');
});

test('el número con guiones y con indicativo también manda', async () => {
  const { brief } = await pedir([
    { rol: 'cliente', texto: 'Estoy en Laureles. llámenme al +57 300-214-5566' },
  ]);
  assert.equal(brief.contacto.whatsapp, '573002145566');
  assert.equal(brief.contacto.origen.whatsapp, 'dicho');
  assert.equal(brief.contacto.telefono, '+57 300-214-5566');
  assert.equal(brief.contacto.telefono_visible, '+57 300 214 5566');
});

test('la bitácora anota que se reemplazó el número del modelo', async () => {
  const { intentos } = await pedir([
    { rol: 'cliente', texto: 'El WhatsApp es 300 214 5566' },
  ]);
  const reemplazo = (intentos[0].reemplazos || []).find((r) => r.campo === 'whatsapp');
  assert.ok(reemplazo, `no consta el reemplazo: ${JSON.stringify(intentos)}`);
  assert.equal(reemplazo.del_modelo, '573045128890');
  assert.equal(reemplazo.del_cliente, '573002145566');
});

test('si el cliente no dicta número, se inventa y se marca', async () => {
  const { brief } = await pedir([{ rol: 'cliente', texto: 'Tengo un taller de motos en Laureles' }]);
  assert.equal(brief.contacto.origen.whatsapp, 'inventado');
  assert.equal(brief.contacto.origen.telefono, 'inventado');
});

test('el mensaje del cliente sobrevive a una conversación larga', () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-sesion-'));
  const almacen = crearAlmacen(carpeta);
  const sesion = almacen.crear();
  sesion.mensajes.push({ rol: 'cliente', texto: 'El WhatsApp es 300 214 5566' });
  for (let i = 0; i < 80; i += 1) {
    sesion.mensajes.push({ rol: 'estudio', texto: `Pregunta ${i}` });
  }
  almacen.guardar(sesion);

  const guardada = almacen.leer(sesion.id);
  const dichos = guardada.mensajes.filter((m) => m.rol === 'cliente').map((m) => m.texto);
  assert.deepEqual(dichos, ['El WhatsApp es 300 214 5566'], 'el recorte tiró lo que dijo el cliente');
  assert.ok(guardada.mensajes.length <= 60, 'la sesión no puede crecer sin tope');
});

test('con la sesión recortada, el número dictado sigue llegando al brief', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-sesion-'));
  const almacen = crearAlmacen(carpeta);
  const sesion = almacen.crear();
  sesion.mensajes.push({ rol: 'cliente', texto: 'El WhatsApp es 300 214 5566' });
  for (let i = 0; i < 80; i += 1) {
    sesion.mensajes.push({ rol: 'estudio', texto: `Pregunta ${i}` });
  }
  almacen.guardar(sesion);
  const { brief } = await pedir(almacen.leer(sesion.id).mensajes);
  assert.equal(brief.contacto.whatsapp, '573002145566');
  assert.equal(brief.contacto.origen.whatsapp, 'dicho');
});

test('si el brief acaba con otro número, la corrida falla en voz alta', async () => {
  const llamar = async () => ({ texto: JSON.stringify(contenidoDelModelo('573045128890')) });
  // Un validador que se queda con otro número: el defecto que no puede pasar.
  const validar = (datos) => ({
    ...datos,
    contacto: { ...datos.contacto, whatsapp: '573045128890', origen: { ...datos.contacto.origen } },
  });
  await assert.rejects(
    () =>
      pedirContenido(
        {
          encargo: { negocio: NEGOCIO },
          sesion: { mensajes: [{ rol: 'cliente', texto: 'El WhatsApp es 300 214 5566' }] },
          estructura: { nombre: 'editorial-asimetrica', razon: 'prueba' },
          fotos: [],
          referencias: [],
          skill: null,
          cfg,
          llamar,
        },
        { validar }
      ),
    /300 ?214 ?5566|573002145566/
  );
});

test('el número dictado se imprime en las tres estructuras', async () => {
  const { validarBrief } = await import(path.join(GENERADOR, 'lib', 'brief.mjs'));
  const bruto = JSON.parse(fs.readFileSync(path.join(GENERADOR, 'briefs', 'abogados-bogota.json'), 'utf8'));
  const brief = validarBrief(
    {
      ...bruto,
      contacto: {
        ...bruto.contacto,
        telefono: '300 214 5566',
        telefono_enlace: '573002145566',
        whatsapp: '573002145566',
        origen: { ...bruto.contacto.origen, telefono: 'dicho', whatsapp: 'dicho' },
      },
    },
    'prueba'
  );
  assert.equal(brief.contacto.telefono_visible, '+57 300 214 5566');

  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-telefono-'));
  const biblioteca = path.join(datos, 'biblioteca');
  fs.mkdirSync(biblioteca, { recursive: true });
  const IMG = path.join(GENERADOR, 'img');
  for (const archivo of fs.readdirSync(IMG)) {
    if (archivo.endsWith('.jpg')) fs.copyFileSync(path.join(IMG, archivo), path.join(biblioteca, archivo));
  }
  const cfgObra = { datos, biblioteca, obras: path.join(datos, 'obras'), generador: GENERADOR };

  for (const estructura of ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros']) {
    const destino = path.join(cfgObra.obras, estructura);
    await componerObra({ brief, estructura, destino, cfg: cfgObra });
    const html = fs.readFileSync(path.join(destino, 'index.html'), 'utf8');
    assert.ok(
      html.includes('+57 300 214 5566'),
      `${estructura} no imprime el número dictado`
    );
    assert.ok(!html.includes('304 512 8890'), `${estructura} sigue imprimiendo el número inventado`);
  }
});

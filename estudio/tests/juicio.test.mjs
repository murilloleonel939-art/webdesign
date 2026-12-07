import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  FORMULA_NOTA_COMERCIAL,
  NOMBRES_CAPTURA,
  capturaDeObra,
  capturaDeReferencia,
  capturarObra,
  juezDelCalificador,
  juzgarObra,
  notaComercialDe,
} from '../lib/juicio.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-juicio-'));

test('capturaDeObra: encuentra la captura de escritorio y devuelve null si no hay', () => {
  const dir = carpeta();
  assert.equal(capturaDeObra(dir), null);
  assert.equal(capturaDeObra(null), null);

  const ruta = path.join(dir, NOMBRES_CAPTURA[0]);
  fs.writeFileSync(ruta, Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(capturaDeObra(dir), ruta);
});

test('juzgarObra: sin captura devuelve null sin llamar al juez', async () => {
  let llamado = false;
  const resultado = await juzgarObra({
    directorio: carpeta(),
    juzgar: () => {
      llamado = true;
    },
  });
  assert.equal(resultado, null);
  assert.equal(llamado, false);
});

test('juzgarObra: pasa el PNG al juez y devuelve las cuatro notas en "obra"', async () => {
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from('png-de-prueba'));

  let recibido = null;
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async (buffer) => {
      recibido = buffer;
      return { impacto: 5, promesa: 6, confianza: 2, contacto: 3, veredicto: 'Floja.', motivos: [] };
    },
  });

  assert.equal(recibido.toString(), 'png-de-prueba');
  assert.equal(resultado.obra.captura, 'captura-escritorio.png');
  assert.equal(resultado.obra.impacto, 5);
  assert.equal(resultado.obra.promesa, 6);
  assert.equal(resultado.obra.confianza, 2);
  assert.equal(resultado.obra.contacto, 3);
  assert.equal(resultado.obra.veredicto, 'Floja.');
  // Sin referencia no hay con qué comparar, y se dice que no la hay.
  assert.equal(resultado.contra_referencia, null);
  assert.equal(resultado.referencia_url, null);
});

test('juzgarObra: nunca lanza; un fallo del juez se guarda como error', async () => {
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from('png'));

  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => {
      throw new Error('se cayó el modelo');
    },
  });
  assert.match(resultado.obra.error, /se cayó el modelo/);
  assert.equal(resultado.obra.captura, 'captura-escritorio.png');
});

test('juzgarObra: sin juez devuelve error en vez de reventar', async () => {
  const dir = carpeta();
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from('png'));
  const resultado = await juzgarObra({ directorio: dir, juzgar: null });
  assert.equal(typeof resultado.obra.error, 'string');
});

test('juezDelCalificador: falla claro si el calificador no está montado', async () => {
  await assert.rejects(() => juezDelCalificador({ calificador: '/ruta/que/no/existe' }));
});

// ─── Comparación contra la referencia que sirve de vara ──────────────────────

const capturaEn = (dir, contenido) => {
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), Buffer.from(contenido));
  return path.join(dir, 'captura-escritorio.png');
};

test('juzgarObra: compara contra la referencia y guarda mejor y por_eje', async () => {
  const dir = carpeta();
  capturaEn(dir, 'obra-png');
  const refDir = carpeta();
  const ref = capturaEn(refDir, 'referencia-png');

  let recibidas = null;
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => ({ impacto: 6, promesa: 7, confianza: 4, contacto: 5, veredicto: 'Sirve.', motivos: [] }),
    comparar: async (a, b) => {
      recibidas = [a.toString(), b.toString()];
      return {
        mejor: 'B',
        por_eje: { impacto: { a: 6, b: 8, mejor: 'B' }, promesa: { a: 7, b: 7, mejor: 'empate' } },
        veredicto: 'La referencia gana por el hero.',
      };
    },
    referencia: { url: 'https://referencia.com/', captura: ref },
  });

  assert.deepEqual(recibidas, ['obra-png', 'referencia-png'], 'la obra es A y la referencia es B');
  assert.equal(resultado.obra.impacto, 6);
  assert.equal(resultado.contra_referencia.mejor, 'B');
  assert.deepEqual(resultado.contra_referencia.por_eje.impacto, { a: 6, b: 8, mejor: 'B' });
  assert.equal(resultado.referencia_url, 'https://referencia.com/');
});

test('juzgarObra: referencia anunciada sin captura se dice con su error, no con null mudo', async () => {
  const dir = carpeta();
  capturaEn(dir, 'obra-png');

  let comparado = false;
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => ({ impacto: 6, promesa: 7, confianza: 4, contacto: 5, veredicto: 'Sirve.', motivos: [] }),
    comparar: async () => {
      comparado = true;
      return { mejor: 'A', por_eje: {} };
    },
    referencia: { url: 'https://referencia.com/', captura: null },
  });

  assert.equal(comparado, false, 'sin captura de referencia no se compara');
  assert.equal(resultado.referencia_url, 'https://referencia.com/');
  assert.equal(typeof resultado.contra_referencia.error, 'string');
  assert.match(resultado.contra_referencia.error, /referencia/i);
  assert.equal(resultado.obra.impacto, 6, 'la nota de la obra no se pierde');
});

test('juzgarObra: si el comparador falla, el juicio de la obra se conserva', async () => {
  const dir = carpeta();
  capturaEn(dir, 'obra-png');
  const ref = capturaEn(carpeta(), 'referencia-png');

  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => ({ impacto: 6, promesa: 7, confianza: 4, contacto: 5, veredicto: 'Sirve.', motivos: [] }),
    comparar: async () => {
      throw new Error('el modelo cortó la comparación');
    },
    referencia: { url: 'https://referencia.com/', captura: ref },
  });

  assert.equal(resultado.obra.impacto, 6);
  assert.match(resultado.contra_referencia.error, /cortó la comparación/);
});

test('juzgarObra: si el juez falla, la comparación se intenta igual', async () => {
  const dir = carpeta();
  capturaEn(dir, 'obra-png');
  const ref = capturaEn(carpeta(), 'referencia-png');

  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => {
      throw new Error('503 del modelo');
    },
    comparar: async () => ({ mejor: 'A', por_eje: { impacto: { a: 7, b: 3, mejor: 'A' } } }),
    referencia: { url: 'https://referencia.com/', captura: ref },
  });

  assert.match(resultado.obra.error, /503/);
  assert.equal(resultado.contra_referencia.mejor, 'A');
});

// ─── Capturar la propia obra publicada ───────────────────────────────────────

test('capturarObra: mide la URL servida de la obra y guarda la captura en su carpeta', async () => {
  const dir = carpeta();
  let visto = null;

  const resultado = await capturarObra({
    directorio: dir,
    slug: 'mi-obra',
    puerto: 4500,
    medir: async (opciones) => {
      visto = opciones;
      fs.writeFileSync(opciones.capturaDestino, 'png');
      return { ok: true, nota: 8.1, captura: opciones.capturaDestino };
    },
  });

  assert.equal(visto.url, 'http://127.0.0.1:4500/obra/mi-obra');
  assert.equal(visto.capturaDestino, path.join(dir, 'captura-escritorio.png'));
  assert.equal(visto.timeoutMs, 60_000, 'la captura de la propia obra no puede crecer sin tope');
  assert.equal(resultado.ok, true);
  assert.equal(resultado.nota, 8.1);
  assert.equal(resultado.captura, path.join(dir, 'captura-escritorio.png'));
});

test('capturarObra: un medidor que no deja archivo cuenta como fallo con motivo', async () => {
  const resultado = await capturarObra({
    directorio: carpeta(),
    slug: 'mi-obra',
    puerto: 4500,
    medir: async (opciones) => ({ ok: true, nota: 8, captura: opciones.capturaDestino }),
  });

  assert.equal(resultado.ok, false);
  assert.match(resultado.error, /no dejó|captura/i);
});

test('capturarObra: un fallo del medidor se devuelve con su motivo y no lanza', async () => {
  const resultado = await capturarObra({
    directorio: carpeta(),
    slug: 'mi-obra',
    puerto: 4500,
    medir: async () => {
      throw new Error('ENOENT al lanzar el calificador');
    },
  });

  assert.equal(resultado.ok, false);
  assert.match(resultado.error, /ENOENT/);
});

test('capturarObra: un timeout se registra como timeout, no como éxito', async () => {
  const resultado = await capturarObra({
    directorio: carpeta(),
    slug: 'mi-obra',
    puerto: 4500,
    medir: async () => ({ ok: false, nota: null, error: 'Timeout de 60 s' }),
  });

  assert.equal(resultado.ok, false);
  assert.match(resultado.error, /Timeout de 60 s/);
});

// ─── Dónde está la captura de la referencia ──────────────────────────────────

test('capturaDeReferencia: prefiere la captura guardada junto a la medición', () => {
  const c = carpeta();
  const propia = path.join(c, 'medicion.png');
  fs.writeFileSync(propia, 'ref');

  const ruta = capturaDeReferencia(
    { mediciones: path.join(c, 'mediciones'), calificador: path.join(c, 'calificador') },
    { url: 'https://referencia.com/', captura: propia }
  );
  assert.equal(ruta, propia);
});

test('capturaDeReferencia: busca en la caché del estudio y en los informes del calificador', () => {
  const c = carpeta();
  const cache = path.join(c, 'mediciones', 'capturas');
  fs.mkdirSync(cache, { recursive: true });
  const enCache = path.join(cache, 'referencia-com.png');
  fs.writeFileSync(enCache, 'ref');

  const cfg = { mediciones: path.join(c, 'mediciones'), calificador: path.join(c, 'calificador') };
  assert.equal(capturaDeReferencia(cfg, { url: 'https://referencia.com/' }), enCache);

  const delCalificador = path.join(c, 'calificador', 'informes', 'calificador', 'otra-com', 'captura-escritorio.png');
  fs.mkdirSync(path.dirname(delCalificador), { recursive: true });
  fs.writeFileSync(delCalificador, 'ref');
  assert.equal(capturaDeReferencia(cfg, { url: 'https://otra.com/' }), delCalificador);
});

test('capturaDeReferencia: sin nada en disco devuelve null', () => {
  const c = carpeta();
  const ruta = capturaDeReferencia(
    { mediciones: path.join(c, 'mediciones'), calificador: path.join(c, 'calificador') },
    { url: 'https://no-existe.com/' }
  );
  assert.equal(ruta, null);
});

// ─── Nota comercial: lo que ve un comprador, con la fórmula a la vista ──────

test('notaComercialDe: media ponderada exacta de los cuatro ejes', () => {
  // 5*0.3 + 8*0.2 + 4*0.3 + 6*0.2 = 1.5 + 1.6 + 1.2 + 1.2
  assert.equal(notaComercialDe({ impacto: 5, promesa: 8, confianza: 4, contacto: 6 }), 5.5);
  // 8*0.3 + 8*0.2 + 7*0.3 + 8*0.2 = 2.4 + 1.6 + 2.1 + 1.6
  assert.equal(notaComercialDe({ impacto: 8, promesa: 8, confianza: 7, contacto: 8 }), 7.7);
  // Los extremos de la escala se quedan en un decimal.
  assert.equal(notaComercialDe({ impacto: 10, promesa: 10, confianza: 10, contacto: 10 }), 10);
  assert.equal(notaComercialDe({ impacto: 0, promesa: 0, confianza: 0, contacto: 0 }), 0);
});

test('notaComercialDe: sin los cuatro ejes no se inventa la nota', () => {
  assert.equal(notaComercialDe(null), null);
  assert.equal(notaComercialDe({ impacto: 5, promesa: 8 }), null);
  assert.equal(notaComercialDe({ impacto: 5, promesa: 8, confianza: 4, contacto: null }), null);
  assert.equal(notaComercialDe({ error: 'Sin juez disponible.' }), null);
});

test('notaComercialDe: si ya viene calculada, no se recalcula a espaldas del juez', () => {
  assert.equal(notaComercialDe({ impacto: 5, promesa: 8, confianza: 4, contacto: 6, nota_comercial: 5.5 }), 5.5);
});

test('juzgarObra: guarda la nota comercial y su fórmula dentro del juicio de la obra', async () => {
  const dir = carpeta();
  capturaEn(dir, 'png');
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => ({ impacto: 5, promesa: 8, confianza: 4, contacto: 6, veredicto: 'Cumple, no vende.', motivos: [] }),
  });
  assert.equal(resultado.obra.nota_comercial, 5.5);
  assert.equal(resultado.obra.formula, FORMULA_NOTA_COMERCIAL);
  assert.match(resultado.obra.formula, /impacto/);
  assert.match(resultado.obra.formula, /0\.3/);
  assert.equal(resultado.obra.impacto, 5, 'los cuatro ejes siguen ahí');
});

test('juzgarObra: sin ejes (error del juez) no hay nota comercial', async () => {
  const dir = carpeta();
  capturaEn(dir, 'png');
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => {
      throw new Error('503 del modelo');
    },
  });
  assert.equal(resultado.obra.nota_comercial, undefined);
  assert.match(resultado.obra.error, /503/);
});

test('juzgarObra: devuelve las pasadas y la dispersión tal como las da el juez', async () => {
  const dir = carpeta();
  capturaEn(dir, 'png');
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => ({
      impacto: 5.7,
      promesa: 7.7,
      confianza: 4.7,
      contacto: 7,
      nota_comercial: 6.1,
      pasadas_ok: 3,
      dispersion: { impacto: 1, promesa: 1, confianza: 2, contacto: 2 },
      dispersion_maxima: 2,
      inestable: true,
      ejes_inestables: ['confianza', 'contacto'],
      veredicto: 'Parece un taller de verdad.',
      motivos: [],
      pasadas: [
        { impacto: 5, promesa: 7, confianza: 4, contacto: 6 },
        { impacto: 6, promesa: 8, confianza: 4, contacto: 7 },
        { impacto: 6, promesa: 8, confianza: 6, contacto: 8 },
      ],
    }),
  });

  assert.equal(resultado.obra.pasadas.length, 3);
  assert.deepEqual(resultado.obra.dispersion, { impacto: 1, promesa: 1, confianza: 2, contacto: 2 });
  assert.equal(resultado.obra.inestable, true);
  assert.deepEqual(resultado.obra.ejes_inestables, ['confianza', 'contacto']);
  // La nota que ya viene calculada sobre las medias no se recalcula aquí.
  assert.equal(resultado.obra.nota_comercial, 6.1);
});

test('juzgarObra: una sola pasada se guarda como una sola pasada', async () => {
  const dir = carpeta();
  capturaEn(dir, 'png');
  const resultado = await juzgarObra({
    directorio: dir,
    juzgar: async () => ({
      impacto: 7,
      promesa: 6,
      confianza: 5,
      contacto: 4,
      pasadas_ok: 1,
      dispersion: { impacto: 0, promesa: 0, confianza: 0, contacto: 0 },
      dispersion_maxima: 0,
      inestable: false,
      ejes_inestables: [],
      veredicto: 'Muestra única.',
      motivos: [],
      pasadas: [{ impacto: 7, promesa: 6, confianza: 5, contacto: 4 }],
    }),
  });

  assert.equal(resultado.obra.pasadas_ok, 1);
  assert.equal(resultado.obra.pasadas.length, 1);
  assert.equal(resultado.obra.inestable, false);
});

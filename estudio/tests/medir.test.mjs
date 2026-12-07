import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { detalleDeError, medirEnSerie, medirUrl } from '../lib/medir.mjs';

const cfg = () => {
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-medir-'));
  return {
    mediciones: path.join(datos, 'mediciones'),
    calificador: '/app/calificador',
  };
};

const informe = (nota = 8.5) =>
  JSON.stringify({
    sitios: [{ url: 'https://x.com/', url_final: 'https://x.com/', ok: true, puntuacion: { nota_final: nota, dimensiones: { claridad: { nota: 9 } } } }],
  });

test('una medición buena devuelve la nota', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: 0, salida: informe(7.8), errores: '', vencido: false }) });
  assert.equal(r.ok, true);
  assert.equal(r.nota, 7.8);
  assert.equal(r.dimensiones.claridad, 9);
});

test('el timeout se informa como timeout, no como error del sitio', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: null, salida: '', errores: '', vencido: true }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /Timeout de 60 s/);
});

test('un sitio que el medidor no pudo medir se descarta con su motivo', async () => {
  const salida = JSON.stringify({ sitios: [{ url: 'https://x.com/', ok: false, error: 'net::ERR_NAME_NOT_RESOLVED' }] });
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: 0, salida, errores: '', vencido: false }) });
  assert.equal(r.ok, false);
  assert.match(r.error, /ERR_NAME_NOT_RESOLVED/);
});

test('sin JSON de salida no se inventa una nota', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => ({ codigo: 1, salida: 'basura', errores: 'boom', vencido: false }) });
  assert.equal(r.ok, false);
  assert.equal(r.nota, null);
  assert.match(r.error, /no devolvió informe/);
});

// El fallo mudo —diez sitios con el mismo mensaje sin motivo— fue el bug real:
// el stderr del calificador decía por qué y se tiraba a la basura.
test('el stderr del medidor acaba dentro del error', async () => {
  const errores = 'Fallo la corrida: No pude crear un directorio de perfil escribible\n    at lanzarNavegador (/app/calificador/lib/cdp.mjs:230:11)';
  const r = await medirUrl(
    { url: 'https://x.com/', cfg: cfg() },
    { ejecutar: async () => ({ codigo: 1, salida: '', errores, vencido: false }) }
  );
  assert.equal(r.ok, false);
  assert.match(r.error, /código 1/);
  assert.match(r.error, /directorio de perfil escribible/);
  assert.match(r.error, /cdp\.mjs:230/);
});

test('un stderr vacío se dice distinto que uno con motivo', async () => {
  const ejecutar = async (errores) => ({ codigo: 1, salida: '', errores, vencido: false });
  const vacio = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: () => ejecutar('') });
  const conTexto = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: () => ejecutar('boom') });
  assert.equal(vacio.ok, false);
  assert.match(vacio.error, /no escribió nada en stderr/);
  assert.doesNotMatch(vacio.error, /boom/);
  assert.notEqual(vacio.error, conTexto.error);
  // Ninguno de los dos se queda sin decir el código de salida.
  assert.match(vacio.error, /código 1/);
  assert.match(conTexto.error, /código 1/);
});

test('el stderr se recorta por el final y sin líneas en blanco repetidas', () => {
  const basura = Array.from({ length: 400 }, (_, i) => `línea ${i}`).join('\n\n\n');
  const detalle = detalleDeError(`${basura}\n\nLA CAUSA`);
  assert.ok(detalle.length <= 601, `no se recortó: ${detalle.length}`);
  assert.match(detalle, /^…/);
  assert.match(detalle, /LA CAUSA$/);
  assert.doesNotMatch(detalle, /\n{2,}/);
});

test('un fallo del proceso no lanza: se devuelve como medición fallida', async () => {
  const r = await medirUrl({ url: 'https://x.com/', cfg: cfg() }, { ejecutar: async () => { throw new Error('ENOENT'); } });
  assert.equal(r.ok, false);
  assert.match(r.error, /ENOENT/);
});

test('la corrida no deja basura en la carpeta de mediciones', async () => {
  const c = cfg();
  fs.mkdirSync(c.mediciones, { recursive: true });
  await medirUrl({ url: 'https://x.com/', cfg: c }, { ejecutar: async () => ({ codigo: 0, salida: informe(), errores: '', vencido: false }) });
  assert.deepEqual(fs.readdirSync(c.mediciones), []);
});

// El cwd de la corrida aloja el perfil de Chromium: cuanto más corto, mejor. El
// nombre anterior (`corrida-<ms>-<6>`) hacía crecer la ruta hasta romper el socket
// de instancia única de Chromium.
test('el directorio de corrida se llama r-<8 hex> y es único', async () => {
  const c = cfg();
  const vistos = [];
  const ejecutar = async ({ cwd }) => {
    vistos.push(path.basename(cwd));
    return { codigo: 0, salida: informe(), errores: '', vencido: false };
  };
  await medirUrl({ url: 'https://x.com/', cfg: c }, { ejecutar });
  await medirUrl({ url: 'https://x.com/', cfg: c }, { ejecutar });
  assert.equal(vistos.length, 2);
  for (const nombre of vistos) assert.match(nombre, /^r-[0-9a-f]{8}$/);
  assert.notEqual(vistos[0], vistos[1]);
});

test('se miden como mucho seis sitios y en serie, uno detrás de otro', async () => {
  const urls = Array.from({ length: 9 }, (_, i) => `https://s${i}.com/`);
  const orden = [];
  let vivos = 0;
  let maxVivos = 0;
  const ejecutar = async ({ url }) => {
    vivos += 1;
    maxVivos = Math.max(maxVivos, vivos);
    orden.push(url);
    await new Promise((r) => setTimeout(r, 5));
    vivos -= 1;
    return { codigo: 0, salida: informe(), errores: '', vencido: false };
  };
  const mediciones = await medirEnSerie(urls, { cfg: cfg(), ejecutar });
  assert.equal(mediciones.length, 6);
  assert.equal(maxVivos, 1);
  assert.deepEqual(orden, urls.slice(0, 6));
});

test('al medir se avisa del progreso', async () => {
  const vistos = [];
  await medirEnSerie(['https://a.com/', 'https://b.com/'], {
    cfg: cfg(),
    ejecutar: async () => ({ codigo: 0, salida: informe(), errores: '', vencido: false }),
    alMedir: (medicion, hechas) => vistos.push(hechas),
  });
  assert.deepEqual(vistos, [1, 2]);
});

// Defecto C: el calificador puede devolver ok:true con un url_final que es una
// pantalla de error de Chromium. El estudio no puede contar eso como medición.
test('un ok:true con url_final de error de Chromium es medición fallida', async () => {
  const salida = JSON.stringify({
    sitios: [
      {
        url: 'https://autofirmado.local/',
        url_final: 'chrome-error://chromewebdata/',
        ok: true,
        puntuacion: { nota_final: 5.3, dimensiones: { claridad: { nota: 5 } } },
      },
    ],
  });
  const r = await medirUrl(
    { url: 'https://autofirmado.local/', cfg: cfg() },
    { ejecutar: async () => ({ codigo: 0, salida, errores: '', vencido: false }) }
  );
  assert.equal(r.ok, false, 'una página de error no es una medición buena');
  assert.equal(r.nota, null, 'no se le inventa nota');
  assert.match(r.error, /chrome-error:\/\/chromewebdata\//);
});

// ─── Captura de la página medida ──────────────────────────────────────────────
//
// El CLI del calificador escribe la captura dentro de su cwd, y la corrida borra
// ese cwd al terminar. Si no se copia antes, la captura se pierde: eso es lo que
// dejaba `juicio: null` en el informe de una obra nueva.

const salidaConCaptura = (slug) =>
  JSON.stringify({
    sitios: [
      {
        url: 'https://x.com/',
        url_final: 'https://x.com/',
        slug,
        ok: true,
        puntuacion: { nota_final: 7.2, dimensiones: { claridad: { nota: 7 } } },
        capturas: { escritorio: { archivo: `informes/calificador/${slug}/captura-escritorio.png` } },
      },
    ],
  });

const dejarCaptura = (cwd, slug, contenido = 'png-de-verdad') => {
  const dir = path.join(cwd, 'informes', 'calificador', slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'captura-escritorio.png'), contenido);
};

test('la captura del calificador se copia al destino pedido', async () => {
  const c = cfg();
  const destino = path.join(c.mediciones, 'obras', 'mi-obra', 'captura-escritorio.png');
  const r = await medirUrl(
    { url: 'https://x.com/', cfg: c, capturaDestino: destino },
    {
      ejecutar: async ({ cwd }) => {
        dejarCaptura(cwd, 'x-com');
        return { codigo: 0, salida: salidaConCaptura('x-com'), errores: '', vencido: false };
      },
    }
  );

  assert.equal(r.ok, true);
  assert.equal(r.slug, 'x-com');
  assert.equal(r.captura, destino);
  assert.equal(fs.readFileSync(destino, 'utf8'), 'png-de-verdad');
  assert.equal(r.captura_error, null);
});

test('un medidor que no deja captura no invalida la medición, pero lo dice', async () => {
  const c = cfg();
  const destino = path.join(c.mediciones, 'obras', 'mi-obra', 'captura-escritorio.png');
  const r = await medirUrl(
    { url: 'https://x.com/', cfg: c, capturaDestino: destino },
    { ejecutar: async () => ({ codigo: 0, salida: salidaConCaptura('x-com'), errores: '', vencido: false }) }
  );

  assert.equal(r.ok, true, 'la nota sigue siendo válida sin captura');
  assert.equal(r.nota, 7.2);
  assert.equal(r.captura, null);
  assert.match(r.captura_error, /no dejó|captura/i);
  assert.equal(fs.existsSync(destino), false);
});

test('capturaCarpeta guarda la captura con el slug del sitio', async () => {
  const c = cfg();
  const carpeta = path.join(c.mediciones, 'capturas');
  const r = await medirUrl(
    { url: 'https://x.com/', cfg: c, capturaCarpeta: carpeta },
    {
      ejecutar: async ({ cwd }) => {
        dejarCaptura(cwd, 'x-com', 'ref');
        return { codigo: 0, salida: salidaConCaptura('x-com'), errores: '', vencido: false };
      },
    }
  );

  assert.equal(r.captura, path.join(carpeta, 'x-com.png'));
  assert.equal(fs.readFileSync(r.captura, 'utf8'), 'ref');
});

test('si no se puede copiar la captura, la medición sigue buena y guarda el motivo', async () => {
  const c = cfg();
  // El padre del destino es un archivo, así que mkdir falla.
  const padre = path.join(c.mediciones, 'no-es-carpeta');
  fs.mkdirSync(c.mediciones, { recursive: true });
  fs.writeFileSync(padre, 'archivo');
  const destino = path.join(padre, 'captura-escritorio.png');

  const r = await medirUrl(
    { url: 'https://x.com/', cfg: c, capturaDestino: destino },
    {
      ejecutar: async ({ cwd }) => {
        dejarCaptura(cwd, 'x-com');
        return { codigo: 0, salida: salidaConCaptura('x-com'), errores: '', vencido: false };
      },
    }
  );

  assert.equal(r.ok, true);
  assert.equal(r.captura, null);
  assert.equal(typeof r.captura_error, 'string');
  assert.ok(r.captura_error.length > 0);
});

test('con capturaDestino la corrida tampoco deja su carpeta temporal', async () => {
  const c = cfg();
  await medirUrl(
    { url: 'https://x.com/', cfg: c, capturaDestino: path.join(c.mediciones, 'obras', 'o', 'captura-escritorio.png') },
    {
      ejecutar: async ({ cwd }) => {
        dejarCaptura(cwd, 'x-com');
        return { codigo: 0, salida: salidaConCaptura('x-com'), errores: '', vencido: false };
      },
    }
  );

  const restos = fs.readdirSync(c.mediciones).filter((n) => n.startsWith('r-'));
  assert.deepEqual(restos, [], 'quedaron carpetas de corrida sueltas');
});

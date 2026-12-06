import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { crearServidor } from '../server.mjs';

// El servidor es una capa fina sobre el calificador. Lo que se prueba aquí es
// la superficie HTTP: validación de entrada, pintado del formulario y, sobre
// todo, que /captura no sirva nada fuera de informes/.

function raizTemporal() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'calificador-web-'));
}

async function arrancar(t) {
  const raizInformes = raizTemporal();
  const servidor = crearServidor({ raizInformes });
  await new Promise((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  const { port } = servidor.address();
  t.after(() => {
    servidor.close();
    fs.rmSync(raizInformes, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${port}`, raizInformes };
}

// fetch() normaliza el path y se come los ../ antes de enviarlos. Para probar
// el traversal de verdad hay que escribir la petición cruda en el socket.
function peticionCruda(port, lineaDePeticion) {
  return new Promise((resolver, rechazar) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`${lineaDePeticion}\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
    });
    let datos = '';
    socket.setEncoding('utf8');
    socket.on('data', (trozo) => {
      datos += trozo;
    });
    socket.on('end', () => resolver(datos));
    socket.on('error', rechazar);
    socket.setTimeout(5000, () => {
      socket.destroy();
      rechazar(new Error('la petición cruda no respondió en 5 s'));
    });
  });
}

test('GET / responde 200 y trae el formulario', async (t) => {
  const { base } = await arrancar(t);
  const respuesta = await fetch(`${base}/`);
  assert.equal(respuesta.status, 200);
  assert.match(respuesta.headers.get('content-type') || '', /text\/html/);
  const html = await respuesta.text();
  assert.match(html, /<textarea/i);
  assert.match(html, /name="urls"|name=urls/);
  assert.match(html, /Calificar/);
  assert.match(html, /method="?post/i);
});

test('GET / lista los informes ya generados', async (t) => {
  const { base, raizInformes } = await arrancar(t);
  const directorio = path.join(raizInformes, 'ejemplo-com');
  fs.mkdirSync(directorio, { recursive: true });
  fs.writeFileSync(
    path.join(directorio, 'medidas.json'),
    JSON.stringify({
      url: 'https://ejemplo.com',
      capturado_en: '2026-01-01T00:00:00Z',
      puntuacion: { nota_final: 7.4, dimensiones: {} },
      medidas: {},
    })
  );
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /ejemplo\.com/);
  assert.match(html, /7\.4/);
  assert.match(html, /href="\/informe\/ejemplo-com"/);
});

test('POST /calificar con una URL inválida responde con error claro y no genera informe', async (t) => {
  const { base, raizInformes } = await arrancar(t);
  const respuesta = await fetch(`${base}/calificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ urls: 'ftp://x' }).toString(),
    redirect: 'manual',
  });
  assert.equal(respuesta.status, 400);
  const html = await respuesta.text();
  assert.match(html, /ftp:\/\/x/);
  assert.match(html, /http:\/\/ o https:\/\//i);
  assert.deepEqual(fs.readdirSync(raizInformes), []);
});

test('POST /calificar rechaza más de 10 URLs sin medir nada', async (t) => {
  const { base, raizInformes } = await arrancar(t);
  const urls = Array.from({ length: 11 }, (_, i) => `https://sitio${i}.test`).join('\n');
  const respuesta = await fetch(`${base}/calificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ urls }).toString(),
    redirect: 'manual',
  });
  assert.equal(respuesta.status, 400);
  assert.match(await respuesta.text(), /10/);
  assert.deepEqual(fs.readdirSync(raizInformes), []);
});

test('POST /calificar con el campo vacío no lanza el calificador', async (t) => {
  const { base, raizInformes } = await arrancar(t);
  const respuesta = await fetch(`${base}/calificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ urls: '   \n  \n' }).toString(),
    redirect: 'manual',
  });
  assert.equal(respuesta.status, 400);
  assert.match(await respuesta.text(), /al menos una URL/i);
  assert.deepEqual(fs.readdirSync(raizInformes), []);
});

test('GET /captura con ../ no devuelve el archivo pedido', async (t) => {
  const { base } = await arrancar(t);
  const puerto = Number(new URL(base).port);
  for (const linea of [
    'GET /captura/../../etc/passwd HTTP/1.1',
    'GET /captura/..%2f..%2fetc%2fpasswd HTTP/1.1',
    'GET /captura/%2e%2e%2f%2e%2e%2fetc%2fpasswd HTTP/1.1',
    'GET /captura/sitio/../../../etc/passwd HTTP/1.1',
  ]) {
    const respuesta = await peticionCruda(puerto, linea);
    assert.doesNotMatch(respuesta, /root:x:0:0/, `${linea} sirvió /etc/passwd`);
    const estado = Number(respuesta.split(' ')[1]);
    assert.ok(estado >= 400 && estado < 500, `${linea} respondió ${estado}`);
  }
});

test('GET /captura sirve el PNG del informe y rechaza nombres raros', async (t) => {
  const { base, raizInformes } = await arrancar(t);
  const directorio = path.join(raizInformes, 'ejemplo-com');
  fs.mkdirSync(directorio, { recursive: true });
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
  fs.writeFileSync(path.join(directorio, 'captura-escritorio.png'), png);

  const buena = await fetch(`${base}/captura/ejemplo-com/captura-escritorio.png`);
  assert.equal(buena.status, 200);
  assert.equal(buena.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await buena.arrayBuffer()), png);

  const inexistente = await fetch(`${base}/captura/ejemplo-com/otra.png`);
  assert.equal(inexistente.status, 404);

  const rara = await peticionCruda(Number(new URL(base).port), 'GET /captura/ejemplo-com/captura-escritorio.png.sh HTTP/1.1');
  assert.notEqual(Number(rara.split(' ')[1]), 200);
});

test('GET /informe/<id> inexistente responde 404', async (t) => {
  const { base } = await arrancar(t);
  const respuesta = await fetch(`${base}/informe/no-existe`);
  assert.equal(respuesta.status, 404);
});

test('GET /informe/<id> pinta las 10 dimensiones, la nota y la advertencia de banner', async (t) => {
  const { base, raizInformes } = await arrancar(t);
  const directorio = path.join(raizInformes, 'ejemplo-com');
  fs.mkdirSync(directorio, { recursive: true });
  const dimensiones = {};
  for (const id of ['claridad', 'jerarquia', 'estetica', 'consistencia', 'legibilidad', 'navegacion', 'semantica', 'adaptabilidad', 'confianza', 'cta']) {
    dimensiones[id] = { nombre: `Dim ${id}`, peso: 10, nota: 6.5, reglas: [] };
  }
  fs.writeFileSync(
    path.join(directorio, 'medidas.json'),
    JSON.stringify({
      url: 'https://ejemplo.com',
      url_final: 'https://ejemplo.com/',
      capturado_en: '2026-01-01T00:00:00Z',
      consentimiento: { metodo: 'boton', medicion_contaminada: true },
      medicion_contaminada: true,
      medidas: {},
      puntuacion: { nota_final: 6.5, dimensiones },
    })
  );
  fs.writeFileSync(path.join(directorio, 'captura-escritorio.png'), Buffer.from('89504e470d0a1a0a', 'hex'));

  const respuesta = await fetch(`${base}/informe/ejemplo-com`);
  assert.equal(respuesta.status, 200);
  const html = await respuesta.text();
  assert.match(html, /6\.5/);
  for (const id of ['claridad', 'jerarquia', 'estetica', 'consistencia', 'legibilidad', 'navegacion', 'semantica', 'adaptabilidad', 'confianza', 'cta']) {
    assert.match(html, new RegExp(`Dim ${id}`), `falta la dimensión ${id}`);
  }
  assert.match(html, /banner/i);
  assert.match(html, /\/captura\/ejemplo-com\/captura-escritorio\.png/);
});

test('el HTML no usa degradados, Inter ni sombras flotantes', async (t) => {
  const { base } = await arrancar(t);
  const html = await (await fetch(`${base}/`)).text();
  assert.doesNotMatch(html, /linear-gradient|radial-gradient/i);
  assert.doesNotMatch(html, /font-family:[^;]*\bInter\b/i);
  assert.doesNotMatch(html, /font-family:[^;]*Geist/i);
  assert.doesNotMatch(html, /box-shadow:\s*0\s+[1-9]/i);
});

// --- Procesos del navegador --------------------------------------------------
// Un Chromium que queda vivo tras medir se come la memoria del contenedor. Este
// bloque lo comprueba sobre /proc, que es lo único fiable dentro de Docker.

const PATRON_NAVEGADOR = /chrom|chrome/i;

function tablaDeProcesos() {
  const procesos = new Map();
  for (const entrada of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entrada)) continue;
    let comm;
    try {
      comm = fs.readFileSync(`/proc/${entrada}/comm`, 'utf8').trim();
    } catch {
      continue;
    }
    let ppid = null;
    try {
      const stat = fs.readFileSync(`/proc/${entrada}/stat`, 'utf8');
      // El campo 4 es el ppid, pero comm puede tener espacios y paréntesis:
      // se parte desde el último ")".
      ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    } catch {
      continue;
    }
    procesos.set(Number(entrada), { ppid, comm });
  }
  return procesos;
}

function descendientesDe(pid) {
  const procesos = tablaDeProcesos();
  const hijos = new Map();
  for (const [id, info] of procesos) {
    if (!hijos.has(info.ppid)) hijos.set(info.ppid, []);
    hijos.get(info.ppid).push(id);
  }
  const vistos = new Set();
  const pila = [...(hijos.get(pid) || [])];
  while (pila.length) {
    const actual = pila.pop();
    if (vistos.has(actual)) continue;
    vistos.add(actual);
    pila.push(...(hijos.get(actual) || []));
  }
  return [...vistos].map((id) => ({ pid: id, ...procesos.get(id) }));
}

function navegadoresVivos() {
  return descendientesDe(process.pid).filter((proceso) => PATRON_NAVEGADOR.test(proceso.comm));
}

async function esperarSinNavegadores(limiteMs = 8000) {
  const inicio = Date.now();
  let vivos = navegadoresVivos();
  while (vivos.length && Date.now() - inicio < limiteMs) {
    await new Promise((resolver) => setTimeout(resolver, 100));
    vivos = navegadoresVivos();
  }
  return vivos;
}

test('tras medir una URL no queda ningún proceso Chromium hijo del servidor', async (t) => {
  const { medirUrl } = await import('../server.mjs');
  const { cargarRubrica } = await import('../lib/rubrica.mjs');

  assert.deepEqual(navegadoresVivos(), [], 'había navegadores antes de empezar');

  const raizInformes = raizTemporal();
  t.after(() => fs.rmSync(raizInformes, { recursive: true, force: true }));

  const fixture = new URL('./fixtures/pagina-conocida.html', import.meta.url);
  const informe = await medirUrl({ original: fixture.href, url: fixture.href }, cargarRubrica(), raizInformes);
  assert.equal(informe.ok, true, `la medición falló: ${informe.error}`);

  const vivos = await esperarSinNavegadores();
  assert.deepEqual(
    vivos.map((p) => `${p.pid}:${p.comm}`),
    [],
    'quedaron procesos del navegador vivos después de medir'
  );
});

// --- Flujo completo del POST, sin Chromium ----------------------------------

function ejecutarFalso() {
  const llamadas = [];
  const ejecutar = async (entrada, rubrica, raiz) => {
    llamadas.push(entrada.url);
    const slug = entrada.url
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    fs.mkdirSync(path.join(raiz, slug), { recursive: true });
    const dimensiones = {};
    for (const d of rubrica.dimensiones) {
      dimensiones[d.id] = { nombre: d.nombre, peso: d.peso, nota: 6, reglas: [] };
    }
    fs.writeFileSync(
      path.join(raiz, slug, 'medidas.json'),
      JSON.stringify({
        url: entrada.url,
        capturado_en: '2026-01-01T00:00:00Z',
        medidas: {},
        puntuacion: { nota_final: 6, dimensiones },
      })
    );
    return {
      url: entrada.url,
      slug,
      ok: true,
      error: null,
      medidas: {},
      puntuacion: { nota_final: 6, dimensiones },
    };
  };
  return { ejecutar, llamadas };
}

test('POST /calificar con varias URLs mide en serie y redirige a todos los informes', async (t) => {
  const raizInformes = raizTemporal();
  const { ejecutar, llamadas } = ejecutarFalso();
  const servidor = crearServidor({ raizInformes, ejecutar });
  await new Promise((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  t.after(() => {
    servidor.close();
    fs.rmSync(raizInformes, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;

  const respuesta = await fetch(`${base}/calificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ urls: 'https://uno.test\nhttps://dos.test' }).toString(),
    redirect: 'manual',
  });

  assert.equal(respuesta.status, 303);
  assert.equal(respuesta.headers.get('location'), '/informe/uno-test,dos-test');
  assert.deepEqual(llamadas, ['https://uno.test/', 'https://dos.test/'], 'no se midió en serie y en orden');

  const html = await (await fetch(`${base}/informe/uno-test,dos-test`)).text();
  assert.match(html, /https:\/\/uno\.test/);
  assert.match(html, /https:\/\/dos\.test/);

  // La tabla Markdown se escribe con todo lo que hay en disco, no solo el lote.
  const tabla = fs.readFileSync(path.join(raizInformes, 'tabla.md'), 'utf8');
  assert.match(tabla, /https:\/\/uno\.test/);
  assert.match(tabla, /https:\/\/dos\.test/);
});

test('un sitio que falla se muestra como fallido y sin nota inventada', async (t) => {
  const raizInformes = raizTemporal();
  const ejecutar = async (entrada, rubrica, raiz) => {
    const slug = 'roto-test';
    fs.mkdirSync(path.join(raiz, slug), { recursive: true });
    fs.writeFileSync(
      path.join(raiz, slug, 'resultado.json'),
      JSON.stringify({ url: entrada.url, slug, ok: false, error: 'Timeout de 60 s' })
    );
    return { url: entrada.url, slug, ok: false, error: 'Timeout de 60 s', medidas: null, puntuacion: null };
  };
  const servidor = crearServidor({ raizInformes, ejecutar });
  await new Promise((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  t.after(() => {
    servidor.close();
    fs.rmSync(raizInformes, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;

  await fetch(`${base}/calificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ urls: 'https://roto.test' }).toString(),
    redirect: 'manual',
  });

  const html = await (await fetch(`${base}/informe/roto-test`)).text();
  assert.match(html, /no se pudo medir/i);
  assert.match(html, /Timeout de 60 s/);
  assert.doesNotMatch(html, /etiqueta">nota final/, 'le puso una nota a un sitio sin medidas');
});

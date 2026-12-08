import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { conBase, crearServidor } from '../server.mjs';

const ABIERTOS = new Set();
test.after(async () => {
  await Promise.all([...ABIERTOS].map((servidor) => new Promise((r) => servidor.close(r))));
});

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-server-'));

const cfgDe = (datos) => ({
  puerto: 0,
  datos,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
  calificador: path.join(datos, 'sin-calificador'),
  generador: path.join(datos, 'sin-generador'),
  busqueda: { serper: 'k', brave: 'k' },
  unsplash: 'k',
  modelo: { url: 'https://x/v1/messages', clave: 'k', nombre: 'm', timeoutMs: 1000 },
});

const depsFalsas = () => ({
  buscar: async ({ q }) => ({ motor: 'serper', resultados: [{ url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' }], error: null }),
  medirEnSerie: async (urls) => urls.map((url) => ({ url, ok: true, nota: 8.2, error: null })),
  conseguirFotos: async () => ({ fotos: [{ archivo: 'hero-x.jpg', seccion: 'hero', alt: 'Algo', etiquetas: ['hero'], credito: {} }], descartes: [] }),
  pedirContenido: async () => ({
    brief: {
      negocio: { nombre: 'Buffet Legal', tipo: 'buffet', ciudad: 'Bogotá', pais: 'Colombia' },
      areas: [{ id: 'familia', titulo: 'Divorcios', puntos: [{ texto: 'Qué se decide.' }] }],
      propuesta: { titular: 'Un titular', entradilla: 'Una entradilla' },
      seo: { titulo: 'Divorcios', descripcion: 'Despacho' },
      fotos: [],
    },
    intentos: [{ intento: 1, ok: true }],
  }),
  componerObra: async ({ brief, destino }) => {
    fs.mkdirSync(path.join(destino, 'css'), { recursive: true });
    fs.writeFileSync(
      path.join(destino, 'index.html'),
      `<!DOCTYPE html>\n<html lang="es-CO">\n<head>\n<title>x</title>\n<link rel="stylesheet" href="css/estilos.css">\n</head>\n<body>\n<h1>${brief.negocio.nombre}</h1>\n</body>\n</html>\n`
    );
    fs.writeFileSync(path.join(destino, 'css', 'estilos.css'), 'body{}');
    return { directorio: destino, index: path.join(destino, 'index.html'), secciones: ['heroe'], orden: ['heroe'], archivos: [], meta: {} };
  },
  llamarModelo: async () => ({ texto: '{}' }),
});

async function arrancar({ enTurno = null, deps = null } = {}) {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const { servidor, almacen } = crearServidor({ cfg, deps: deps || depsFalsas(), enTurno });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  ABIERTOS.add(servidor);
  const { port } = servidor.address();

  const pedir = (ruta, { metodo = 'GET', cuerpo = null, cookie = null, tipo = 'application/x-www-form-urlencoded' } = {}) =>
    new Promise((resolver, rechazar) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: ruta, method: metodo, headers: { ...(cookie ? { cookie } : {}), ...(cuerpo ? { 'content-type': tipo } : {}) } },
        (res) => {
          let datos = '';
          res.on('data', (t) => (datos += t));
          res.on('end', () => resolver({ estado: res.statusCode, cabeceras: res.headers, cuerpo: datos }));
        }
      );
      req.on('error', rechazar);
      if (cuerpo) req.write(cuerpo);
      req.end();
    });

  return {
    pedir,
    almacen,
    cfg,
    cerrar: () => new Promise((r) => { ABIERTOS.delete(servidor); servidor.close(r); }),
  };
}

const cookieDeRespuesta = (res) => (res.cabeceras['set-cookie'] || [])[0]?.split(';')[0] || null;

test('/salud contesta 200 ok', async () => {
  const s = await arrancar();
  const r = await s.pedir('/salud');
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo, 'ok');
  await s.cerrar();
});

test('/ pinta el chat y entrega la cookie de sesión', async () => {
  const s = await arrancar();
  const r = await s.pedir('/');
  assert.equal(r.estado, 200);
  assert.match(r.cuerpo, /<form method="post" action="\/mensaje">/);
  assert.match(r.cuerpo, /Cuéntame qué negocio es/);
  const cookie = cookieDeRespuesta(r);
  assert.match(cookie, /^estudio_sid=/);
  await s.cerrar();
});

test('una cookie inválida no rompe: se crea sesión nueva', async () => {
  const s = await arrancar();
  const r = await s.pedir('/', { cookie: 'estudio_sid=../../etc/passwd' });
  assert.equal(r.estado, 200);
  assert.ok(cookieDeRespuesta(r));
  await s.cerrar();
});

test('POST /mensaje guarda el turno y redirige a /', async () => {
  const turnos = [];
  const s = await arrancar({
    enTurno: async ({ sesion, mensaje }) => {
      turnos.push({ mensaje });
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      return {
        brief: { negocio: { nombre: 'Buffet Legal', tipo: 'buffet' }, areas: [] },
        respuesta: 'Entendido: un buffet de abogados.',
        pregunta: '¿Qué áreas atiende?',
        listo: false,
      };
    },
  });

  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);

  const r = await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=tengo un buffet de abogados', cookie });
  assert.equal(r.estado, 303);
  assert.equal(r.cabeceras.location, '/');
  assert.equal(turnos[0].mensaje, 'tengo un buffet de abogados');

  const pagina = await s.pedir('/', { cookie });
  assert.match(pagina.cuerpo, /Entendido: un buffet de abogados/);
  // El brief trae el sector pero no la ciudad: la pregunta del turno la escribe
  // el estudio, no el modelo, aunque el modelo preguntara por otra cosa. Y el
  // WhatsApp no se pregunta nunca: se rellena de ejemplo.
  assert.match(pagina.cuerpo, /¿En qué ciudad está el negocio\?/);
  assert.doesNotMatch(pagina.cuerpo, /¿Qué áreas atiende\?/);
  assert.doesNotMatch(pagina.cuerpo, /WhatsApp/i);

  const estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  assert.equal(estado.estado, 'conversando');
  await s.cerrar();
});

// Preguntar lo mínimo, de punta a punta: aunque el modelo insista en preguntar,
// el cliente recibe dos preguntas —el negocio y el tono—, las dos escritas por
// el estudio, y en el turno siguiente el encargo se cierra. El WhatsApp no se
// pregunta: se pone de ejemplo y se cambia en el editor.
test('un cliente que no da número ni tono recibe dos preguntas y el encargo se cierra', async () => {
  const turnos = [];
  const s = await arrancar({
    enTurno: async ({ sesion, mensaje, forzarCierre }) => {
      turnos.push({ mensaje, forzarCierre });
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      const brief = {
        negocio: { nombre: 'Negocio sin lugar', tipo: 'clínica dental' },
        areas: [{ id: 'ortodoncia', titulo: 'Ortodoncia' }],
      };
      // Un modelo que siempre quiere preguntar: el estudio es quien manda.
      if (forzarCierre) return { brief, respuesta: 'Con esto empiezo.', pregunta: null, listo: true };
      return { brief, respuesta: 'Entendido.', pregunta: '¿A quién le vende?', listo: false };
    },
  });

  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);

  const preguntas = (html) => (html.match(/class="pregunta"/g) || []).length;

  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=necesito una página', cookie });
  const tras1 = await s.pedir('/', { cookie });
  assert.equal(preguntas(tras1.cuerpo), 1);
  // El brief trae el sector pero no la ciudad: la pregunta la escribe el estudio
  // —qué vende y dónde— y sustituye a la del modelo.
  assert.match(tras1.cuerpo, /¿En qué ciudad está el negocio\?/);
  assert.doesNotMatch(tras1.cuerpo, /¿A quién le vende\?/);
  assert.doesNotMatch(tras1.cuerpo, /WhatsApp/i);

  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=atendemos ortodoncia en Bogotá', cookie });
  const tras2 = await s.pedir('/', { cookie });
  // El negocio ya está dicho: la pregunta del turno 2 es el tono, con sus tres
  // caminos y la salida «decide tú».
  assert.equal(preguntas(tras2.cuerpo), 2);
  assert.equal((tras2.cuerpo.match(/WhatsApp/gi) || []).length, 0);
  assert.match(tras2.cuerpo, /¿Cómo quieres que se sienta la página\?/);
  assert.match(tras2.cuerpo, /1\. Limpio y sobrio/);
  assert.match(tras2.cuerpo, /3\. Con fuerza/);
  assert.match(tras2.cuerpo, /Decide t[uú]/i);

  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=para familias', cookie });
  const tras3 = await s.pedir('/', { cookie });
  // Nunca una tercera pregunta.
  assert.equal(preguntas(tras3.cuerpo), 2);
  // Se cerró: el turno 3 no lleva pregunta y el encargo pasó a trabajar.
  assert.equal(turnos.length, 3);
  assert.equal(turnos[2].forzarCierre, true);
  const estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  // La conversación se cerró: o está trabajando o el trabajo (falso, rápido) ya
  // terminó. Lo que no puede es seguir preguntando.
  assert.notEqual(estado.estado, 'conversando');
  await s.cerrar();
});

// El fallo de la corrida real, de punta a punta: el modelo quiso cerrar sin
// preguntar nada, y el estudio no arranca la obra hasta preguntar el tono. El
// WhatsApp no se pregunta: se rellena de ejemplo, se dice en el informe y el
// cliente lo cambia en el editor. Si contesta «lo que sea», se aplica el tono del
// arquetipo y queda dicho.
test('un modelo que cierra sin preguntar no arranca la obra: faltan el número y el tono', async () => {
  const deps = depsFalsas();
  deps.pedirContenido = async () => ({
    brief: {
      negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
      areas: [{ id: 'carro', titulo: 'Carros', puntos: [{ texto: 'Se revisa antes de cobrar.' }] }],
      propuesta: { titular: 'Carro o moto', entradilla: 'Se revisa antes de tocar.' },
      seo: { titulo: 'Taller en Medellín', descripcion: 'Taller mecánico' },
      fotos: [],
      // El contenido inventa el contacto para que la página no salga vacía.
      contacto: {
        telefono: '+57 312 408 7651',
        whatsapp: '573124087651',
        email: 'contacto@tallerelprogreso.com.co',
        direccion: 'Carrera 78 # 34-12, Laureles',
        origen: { telefono: 'inventado', whatsapp: 'inventado', email: 'inventado', direccion: 'inventado', maps: 'inventado' },
        redes: [],
      },
      testimonios: [{ texto: 'Me explicaron antes de cobrar.', autor: 'Marcela R.', detalle: 'Frenos', origen: 'ejemplo' }],
    },
    intentos: [{ intento: 1, ok: true }],
  });

  const s = await arrancar({
    deps,
    enTurno: async ({ sesion, mensaje }) => {
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      return {
        brief: {
          negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
          areas: [{ id: 'carro', titulo: 'Carros' }],
          vende_a: 'personas',
        },
        respuesta: 'Entendido: taller mecánico en Medellín.',
        pregunta: null,
        listo: true,
      };
    },
  });

  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);

  await s.pedir('/mensaje', {
    metodo: 'POST',
    cuerpo: 'mensaje=tengo un taller mecánico en Medellín, quiero que me escriban por WhatsApp y pida cita',
    cookie,
  });
  const tras1 = await s.pedir('/', { cookie });
  // El cliente ya dijo qué vende y dónde: la única pregunta es el tono.
  assert.match(tras1.cuerpo, /¿Cómo quieres que se sienta la página\?/);
  // La única pregunta es el tono: ni una mención al contacto. (El «WhatsApp» que
  // aparece en la página es el mensaje del propio cliente, no una pregunta.)
  assert.doesNotMatch(tras1.cuerpo, /class="pregunta">[^<]*(whats|wsp|celular|tel[eé]fono)/i);
  assert.match(tras1.cuerpo, /1\. Limpio y sobrio/);
  assert.match(tras1.cuerpo, /Decide t[uú]/i);
  assert.equal(JSON.parse((await s.pedir('/estado', { cookie })).cuerpo).estado, 'conversando', 'no puede empezar la obra sin preguntar el tono');

  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=lo que sea', cookie });
  let estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  for (let i = 0; i < 100 && estado.estado === 'trabajando'; i += 1) {
    await new Promise((r) => setTimeout(r, 20));
    estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  }
  assert.equal(estado.estado, 'listo', estado.error);

  // Lo inventado se dice en la página de opciones y en el informe, no en la
  // página publicada.
  const informe = JSON.parse((await s.pedir(`/obra/${estado.obra}/informe.json`)).cuerpo);
  assert.deepEqual(informe.datos_de_ejemplo.campos, ['teléfono', 'correo', 'dirección', 'testimonios']);
  // «Lo que sea» es la salida «decide tú»: se aplica el tono del arquetipo —un
  // taller mecánico pide fuerza— y queda dicho de dónde salió.
  assert.equal(informe.tono.valor, 'con_fuerza');
  assert.equal(informe.tono.aplicado, true);
  assert.equal(informe.tono.origen, 'inferido');

  const opciones = await s.pedir(`/obra/${estado.obra}`);
  assert.match(opciones.cuerpo, /Datos de ejemplo/);
  const propuesta = await s.pedir(`/obra/${estado.obra}/a`);
  assert.doesNotMatch(propuesta.cuerpo, /Datos de ejemplo/);

  await s.cerrar();
});

test('sin respuesta del modelo se muestra un error claro y nada más', async () => {
  const s = await arrancar({
    enTurno: async () => {
      const error = new Error('No se pudo hablar con el modelo.');
      error.name = 'ErrorDeModelo';
      throw error;
    },
  });
  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);
  const r = await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=hola', cookie });
  assert.equal(r.estado, 303);
  const pagina = await s.pedir('/', { cookie });
  assert.match(pagina.cuerpo, /No pude hablar con el modelo/);
  assert.ok(!/at Object\./.test(pagina.cuerpo));
  await s.cerrar();
});

test('un mensaje vacío no gasta un turno', async () => {
  let llamados = 0;
  const s = await arrancar({
    enTurno: async () => {
      llamados += 1;
      return { brief: {}, respuesta: 'x', pregunta: null, listo: false };
    },
  });
  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);
  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=', cookie });
  assert.equal(llamados, 0);
  await s.cerrar();
});

// Un rechazo de la auditoría tiene que poder explicarse: /estado lleva los
// motivos y la página los cuenta en palabras normales, sin rutas internas.
test('el estado de un rechazo incluye los motivos y la página los explica', async () => {
  const error = new Error('El contenido propuesto no pasó la revisión del estudio.');
  error.motivos = [
    { ruta: 'propuesta.titular', motivo: 'la cifra 500 no está en lo que dijo el cliente', texto: 'Atendemos más de 500 casos.' },
  ];

  const s = await arrancar({
    deps: {
      ...depsFalsas(),
      pedirContenido: async () => {
        throw error;
      },
    },
    enTurno: async ({ sesion, mensaje }) => {
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      return {
        brief: {
          negocio: { nombre: 'Estudio Norte', tipo: 'agencia de diseño web', ciudad: 'Bogotá', pais: 'Colombia' },
          areas: [{ id: 'marca', titulo: 'branding' }],
          vende_a: 'empresas',
          tono: { valor: 'sobrio', origen: 'dicho' },
          contacto: { telefono: '300 214 5566', whatsapp: '573002145566' },
        },
        respuesta: 'Con eso ya puedo empezar.',
        pregunta: null,
        listo: true,
      };
    },
  });

  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);
  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=vendo páginas web', cookie });

  let estado = { estado: 'trabajando' };
  for (let i = 0; i < 100 && estado.estado === 'trabajando'; i += 1) {
    await new Promise((r) => setTimeout(r, 20));
    estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  }

  assert.equal(estado.estado, 'error');
  assert.equal(estado.motivos.length, 1);
  assert.equal(estado.motivos[0].ruta, 'propuesta.titular');
  assert.match(estado.motivos[0].texto, /500/);

  const pagina = await s.pedir('/', { cookie });
  assert.match(pagina.cuerpo, /una cifra que no nos diste \(500\)/);
  assert.match(pagina.cuerpo, /En la propuesta/);
  assert.ok(!/propuesta\.titular/.test(pagina.cuerpo), 'la página no enseña rutas internas');
  await s.cerrar();
});

test('cuando el encargo está listo el trabajo corre en segundo plano y la obra se sirve', async () => {
  const s = await arrancar({
    enTurno: async ({ sesion, mensaje }) => {
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      return {
        brief: {
          negocio: { nombre: 'Buffet Legal', tipo: 'buffet de abogados', ciudad: 'Bogotá', pais: 'Colombia' },
          areas: [{ id: 'familia', titulo: 'divorcios' }],
          vende_a: 'personas',
          tono: { valor: 'sobrio', origen: 'dicho' },
          contacto: { telefono: '300 214 5566', whatsapp: '573002145566' },
        },
        respuesta: 'Con eso ya puedo empezar.',
        pregunta: null,
        listo: true,
      };
    },
  });

  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);
  const respuesta = await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=divorcios en Bogotá, Colombia', cookie });
  assert.equal(respuesta.estado, 303);

  // El POST no espera al trabajo: contesta antes de que la página exista.
  const durante = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  assert.ok(['trabajando', 'listo'].includes(durante.estado));

  let estado = durante;
  for (let i = 0; i < 100 && estado.estado === 'trabajando'; i += 1) {
    await new Promise((r) => setTimeout(r, 20));
    estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  }
  assert.equal(estado.estado, 'listo', estado.error);

  const obra = await s.pedir(`/obra/${estado.obra}`);
  assert.equal(obra.estado, 200);
  assert.match(obra.cuerpo, /Buffet Legal/);

  // La página se sirve en /obra/<slug> sin barra final: la base evita que el CSS
  // se resuelva contra /obra/css/estilos.css.
  assert.match(obra.cuerpo, new RegExp(`<base href="/obra/${estado.obra}/">`));

  // Desde que un encargo publica tres propuestas, la hoja de cada una vive en su
  // propia carpeta: /obra/<slug>/a/css/estilos.css. La raíz de la obra es la
  // página de opciones.
  const css = await s.pedir(`/obra/${estado.obra}/a/css/estilos.css`);
  assert.equal(css.estado, 200);
  assert.match(css.cabeceras['content-type'], /text\/css/);

  const pagina = await s.pedir('/', { cookie });
  assert.match(pagina.cuerpo, new RegExp(`/obra/${estado.obra}`));
  await s.cerrar();
});

test('el formulario de la obra vuelve a la página en vez de romperse', async () => {
  const s = await arrancar();
  const r = await s.pedir('/obra/x', { metodo: 'POST', cuerpo: '' });
  assert.equal(r.estado, 303);
  assert.equal(r.cabeceras.location, '/obra/x');
  await s.cerrar();
});

test('no se puede salir de la carpeta de la obra', async () => {
  const s = await arrancar();
  const r = await s.pedir('/obra/../sesiones');
  assert.ok([403, 404].includes(r.estado));
  const r2 = await s.pedir('/obra/..%2F..%2Fetc%2Fpasswd');
  assert.ok([403, 404].includes(r2.estado));
  await s.cerrar();
});

test('una obra que no existe da 404 con página clara', async () => {
  const s = await arrancar();
  const r = await s.pedir('/obra/no-existe');
  assert.equal(r.estado, 404);
  assert.match(r.cuerpo, /no existe/);
  await s.cerrar();
});

test('una ruta desconocida da 404', async () => {
  const s = await arrancar();
  const r = await s.pedir('/loquesea');
  assert.equal(r.estado, 404);
  await s.cerrar();
});

test('mientras trabaja el formulario queda deshabilitado', async () => {
  const s = await arrancar({
    enTurno: async ({ sesion, mensaje }) => {
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      return {
        brief: {
          negocio: { nombre: 'X', ciudad: 'Bogotá', pais: 'Colombia' },
          areas: [{ id: 'a', titulo: 'a' }],
          vende_a: 'personas',
          tono: { valor: 'sobrio', origen: 'dicho' },
          contacto: { telefono: '300 214 5566', whatsapp: '573002145566' },
        },
        respuesta: 'Vamos.',
        pregunta: null,
        listo: true,
      };
    },
  });
  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);
  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=listo', cookie });

  const bloqueado = await s.almacen.leer(cookie.split('=')[1]);
  assert.equal(bloqueado.estado === 'trabajando' || bloqueado.estado === 'listo', true);
  await s.cerrar();
});

test('conBase respeta un documento mínimo', () => {
  assert.equal(conBase('<h1>x</h1>', 'obra-1'), '<base href="/obra/obra-1/">\n<h1>x</h1>');
  assert.match(conBase('<html><body>x</body></html>', 'obra-2'), /<html>\n<base href="\/obra\/obra-2\/">/);
  assert.match(conBase('<head></head>', 'o'), /<head>\n<base href="\/obra\/o\/">/);
});

test('conBase escapa el slug', () => {
  assert.match(conBase('<h1>x</h1>', 'a b'), /a%20b/);
});

// ─── GET /obra/<slug>/informe.json ────────────────────────────────────────────

test('GET /obra/<slug>/informe.json devuelve 200 y JSON cuando existe', async () => {
  const s = await arrancar({
    enTurno: async ({ sesion, mensaje }) => {
      sesion.mensajes.push({ rol: 'cliente', texto: mensaje, en: '' });
      return {
        brief: {
          negocio: { nombre: 'Informe Test', tipo: 'despacho', ciudad: 'Bogotá', pais: 'Colombia' },
          areas: [{ id: 'familia', titulo: 'divorcios' }],
          vende_a: 'personas',
          tono: { valor: 'sobrio', origen: 'dicho' },
          contacto: { telefono: '300 214 5566', whatsapp: '573002145566' },
        },
        respuesta: 'Listo.',
        pregunta: null,
        listo: true,
      };
    },
  });

  const inicio = await s.pedir('/');
  const cookie = cookieDeRespuesta(inicio);
  await s.pedir('/mensaje', { metodo: 'POST', cuerpo: 'mensaje=divorcios', cookie });

  // Esperar a que termine el trabajo
  let estado = { estado: 'trabajando' };
  for (let i = 0; i < 100 && estado.estado === 'trabajando'; i++) {
    await new Promise((r) => setTimeout(r, 20));
    estado = JSON.parse((await s.pedir('/estado', { cookie })).cuerpo);
  }
  assert.equal(estado.estado, 'listo', estado.error);

  const slug = estado.obra;
  const r = await s.pedir(`/obra/${slug}/informe.json`);
  assert.equal(r.estado, 200);
  assert.match(r.cabeceras['content-type'], /application\/json/);
  const informe = JSON.parse(r.cuerpo);
  assert.ok('estado' in informe, 'informe debe tener campo estado');
  assert.ok('candidatos' in informe, 'informe debe tener campo candidatos');

  await s.cerrar();
});

test('GET /obra/<slug>/informe.json devuelve 404 JSON cuando no existe la obra', async () => {
  const s = await arrancar();
  const r = await s.pedir('/obra/no-existe-nunca/informe.json');
  assert.equal(r.estado, 404);
  assert.match(r.cabeceras['content-type'], /application\/json/);
  const cuerpo = JSON.parse(r.cuerpo);
  assert.ok(cuerpo.error, 'cuerpo 404 debe tener campo error');
  await s.cerrar();
});

test('GET /obra/../informe.json no puede salir del directorio de obras', async () => {
  const s = await arrancar();
  const r = await s.pedir('/obra/..%2F..%2Fetc/informe.json');
  assert.ok([403, 404].includes(r.estado));
  await s.cerrar();
});

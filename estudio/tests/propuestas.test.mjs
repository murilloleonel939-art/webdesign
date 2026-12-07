// Un encargo, tres propuestas.
//
// El dueño del producto lo pidió así: del análisis salen tres prototipos para que
// el cliente elija cuál (o ninguno), y las tres tienen que distinguirse. Estas
// pruebas fijan las tres cosas que se pueden romper sin que nadie mire: que salgan
// tres estructuras distintas con el MISMO contenido, que las tres paletas no sean
// la misma repetida y que el informe diga qué sacó cada una y cuál ganó.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { LIMITES } from '../lib/config.mjs';
import { crearAlmacen } from '../lib/sesiones.mjs';
import { componerObra } from '../lib/obra.mjs';
import { ESTRUCTURAS, propuestasDe, resumenPropuestas } from '../lib/propuestas.mjs';
import { contraste, paletasDe, saturacionDe, sonDistintas } from '../lib/paletas.mjs';
import { ejecutarTrabajo, trabajoNuevo } from '../lib/trabajo.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-propuestas-'));

const cfgDe = (datos) => ({
  datos,
  puerto: 4500,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
  calificador: path.join(datos, 'calificador-inexistente'),
  generador: path.join(datos, 'generador-inexistente'),
  busqueda: { serper: 'k', brave: 'k' },
  unsplash: 'k',
});

// El kit que publicó la corrida 4: papel casi blanco, secundario azul, acento
// verde de WhatsApp y un gris medio como tinta. Es el caso difícil: el verde no
// es la marca y el gris no da para fondo.
const KIT_REAL = {
  colores: { fondo: '#f8fafc', fondo_secundario: '#1d4ed8', acento: '#25d366', texto: '#737373' },
  tipografia: { titular: 'Inter, sans-serif', texto: 'Inter, sans-serif' },
  forma: { radio_mas_usado: '9999px' },
};

const encargo = {
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia', alcance: 'global' },
  areas: [
    { id: 'carro', titulo: 'carros' },
    { id: 'moto', titulo: 'motos' },
  ],
  vende_a: 'ambas',
};

const sesionDe = () => ({
  id: 'abc-123-abc-123-abc-123',
  estado: 'trabajando',
  mensajes: [{ rol: 'cliente', texto: 'quiero una web para mi taller en Medellín' }],
  encargo,
  obra: null,
  trabajo: trabajoNuevo(),
});

// Dependencias falsas: ni red, ni modelo, ni Chromium. `componerObra` apunta lo
// que recibe para poder comparar las tres llamadas.
function depsFalsas({ notasComerciales = [8.2, 7.4, 6.1], capturar = true, juzgar = true } = {}) {
  const llamadas = { componer: [], capturar: [], juzgar: [] };
  let indiceJuicio = 0;

  const deps = {
    llamadas,
    buscar: async ({ q }) => ({
      motor: 'serper',
      resultados: [{ url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' }],
      error: null,
    }),
    // La primera medición es la mejor puntuada y trae el kit, así que es la que
    // alimenta las tres paletas.
    medirEnSerie: async (urls, { alMedir }) =>
      urls.map((url, i) => {
        const m = { url, ok: true, nota: 8.6 - i / 10, error: null, kit: i === 0 ? KIT_REAL : null, captura: null };
        if (alMedir) alMedir(m, i + 1);
        return m;
      }),
    conseguirFotos: async () => ({
      fotos: [
        { archivo: 'hero.jpg', seccion: 'hero', alt: 'Un carro en el taller', etiquetas: ['hero'], credito: { fotografo: 'A' }, unsplash: { id: 'a' } },
      ],
      descartes: [],
      plan: [{ seccion: 'hero', cadena: ['taller'], ganadora: 'taller', resultados: 3, alt: 'Un carro', intentos: [] }],
    }),
    pedirContenido: async () => ({
      brief: {
        negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
        areas: [{ id: 'carro', titulo: 'Carros', puntos: [{ texto: 'Se revisa primero.' }] }],
        propuesta: { titular: 'Carro o moto', entradilla: 'Se revisa antes de tocar.' },
        seo: { titulo: 'Taller en Medellín', descripcion: 'Taller mecánico' },
        fotos: [],
      },
      intentos: [{ intento: 1, ok: true }],
    }),
    componerObra: async (args) => {
      llamadas.componer.push(args);
      fs.mkdirSync(path.join(args.destino, 'css'), { recursive: true });
      fs.writeFileSync(path.join(args.destino, 'index.html'), `<h1>${args.brief.negocio.nombre}</h1>`);
      fs.writeFileSync(path.join(args.destino, 'css', 'estilos.css'), 'body{}');
      return {
        directorio: args.destino,
        index: path.join(args.destino, 'index.html'),
        secciones: ['heroe', 'consulta'],
        orden: ['heroe', 'consulta'],
        archivos: ['hero.jpg'],
        meta: { nombre: args.estructura },
      };
    },
    llamarModelo: async () => ({ texto: '{}' }),
  };

  if (capturar) {
    deps.capturarObra = async (args) => {
      llamadas.capturar.push(args);
      const destino = path.join(args.directorio, 'capturas', `${args.propuesta}.png`);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, `png-${args.propuesta}`);
      return { ok: true, url: `http://127.0.0.1:4500/obra/${args.slug}/${args.propuesta}`, captura: destino, nota: 8.1 };
    };
  }
  if (juzgar) {
    deps.juzgarObra = async (args) => {
      llamadas.juzgar.push(args);
      // Como el juez de verdad: sin PNG no hay nada que mirar.
      if (!fs.existsSync(path.join(args.directorio, 'capturas', `${args.propuesta}.png`))) return null;
      const nota = notasComerciales[indiceJuicio % notasComerciales.length];
      indiceJuicio += 1;
      return {
        obra: {
          captura: `capturas/${args.propuesta}.png`,
          impacto: nota,
          promesa: nota - 1,
          confianza: nota - 0.5,
          contacto: nota,
          pasadas_ok: LIMITES.pasadas_juicio,
          dispersion: { impacto: 0.4 },
          inestable: false,
          veredicto: 'Vende.',
          motivos: [],
        },
        contra_referencia: null,
        referencia_url: null,
      };
    };
  }
  return deps;
}

const sesionLista = (cfg) => {
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });
  return { almacen, sesion };
};

// --- A: tres propuestas, un solo análisis ---------------------------------

test('un encargo publica tres propuestas con estructuras distintas y el mismo contenido', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const deps = depsFalsas();
  const { almacen, sesion } = sesionLista(cfg);

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo', sesion.error);
  assert.equal(deps.llamadas.componer.length, 3, 'tres propuestas, no una');

  const estructuras = deps.llamadas.componer.map((c) => c.estructura);
  assert.equal(new Set(estructuras).size, 3, `estructuras repetidas: ${estructuras.join(', ')}`);
  assert.deepEqual([...estructuras].sort(), [...ESTRUCTURAS].sort());

  // Cada propuesta en su carpeta, con rutas que no se pisan.
  const carpetas = deps.llamadas.componer.map((c) => path.basename(c.destino));
  assert.deepEqual(carpetas, ['a', 'b', 'c']);

  // El mismo brief para las tres: mismo texto, mismas fotos, mismos datos de
  // contacto. Lo que cambia es la composición, no el contenido.
  const [briefA, briefB, briefC] = deps.llamadas.componer.map((c) => c.brief);
  assert.deepEqual(briefA, briefB);
  assert.deepEqual(briefB, briefC);
  assert.equal(briefA.negocio.nombre, 'Taller El Progreso');

  // Y tres paletas distintas, no la misma tres veces.
  const paletas = deps.llamadas.componer.map((c) => c.paleta);
  assert.ok(paletas.every((p) => p && p.rol), 'cada propuesta declara su paleta');
  assert.equal(new Set(paletas.map((p) => p.rol)).size, 3);
  assert.deepEqual(
    paletas.map((p) => p.rol),
    ['kit', 'invertida', 'neutra']
  );
  assert.ok(sonDistintas(paletas[0], paletas[1]));
  assert.ok(sonDistintas(paletas[1], paletas[2]));
  assert.ok(sonDistintas(paletas[0], paletas[2]));

  // La sesión y el disco dicen lo mismo.
  assert.equal(sesion.obra.propuestas.length, 3);
  // Cada propuesta explica en qué se diferencia su paleta, no solo cuál es.
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.ok(
    informe.propuestas.every((p) => p.frase_paleta && p.frase_paleta.length > 10),
    'la página de opciones necesita una frase por paleta'
  );
  assert.equal(new Set(informe.propuestas.map((p) => p.frase_paleta)).size, 3, 'las tres paletas dicen lo mismo');
  assert.deepEqual(
    sesion.obra.propuestas.map((p) => p.id),
    ['a', 'b', 'c']
  );

  for (const id of ['a', 'b', 'c']) {
    assert.ok(fs.existsSync(path.join(cfg.obras, sesion.obra.slug, id, 'index.html')), `falta la propuesta ${id}`);
    assert.ok(fs.existsSync(path.join(cfg.obras, sesion.obra.slug, id, 'css', 'estilos.css')), `falta el CSS de ${id}`);
  }
});

// El tono que pidió el cliente llega hasta el final: apaga las tres paletas, se
// dice en la página de opciones y en el informe, y los datos que puso el estudio
// se listan fuera de la página publicada.
test('con tono sobrio el informe y la página de opciones lo dicen, y lo inventado se lista', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const deps = depsFalsas();
  deps.pedirContenido = async () => ({
    brief: {
      negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
      areas: [{ id: 'carro', titulo: 'Carros', puntos: [{ texto: 'Se revisa primero.' }] }],
      propuesta: { titular: 'Carro o moto', entradilla: 'Se revisa antes de tocar.' },
      seo: { titulo: 'Taller en Medellín', descripcion: 'Taller mecánico' },
      fotos: [],
      contacto: {
        telefono: '+57 312 408 7651',
        whatsapp: '573124087651',
        email: 'contacto@tallerelprogreso.com.co',
        direccion: 'Carrera 78 # 34-12, Laureles',
        origen: { telefono: 'inventado', whatsapp: 'inventado', email: 'inventado', direccion: 'inventado', maps: 'inventado' },
        redes: [{ red: 'instagram', url: 'https://instagram.com/tallerelprogreso', origen: 'inventado' }],
      },
      testimonios: [{ texto: 'Me explicaron antes de cobrar.', autor: 'Marcela R.', detalle: 'Mantenimiento', origen: 'ejemplo' }],
    },
    intentos: [{ intento: 1, ok: true }],
  });

  const { almacen, sesion } = sesionLista(cfg);
  sesion.encargo = { ...encargo, tono: { valor: 'sobrio', origen: 'dicho' } };

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });
  assert.equal(sesion.estado, 'listo', sesion.error);

  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.equal(informe.tono.valor, 'sobrio');
  assert.equal(informe.tono.origen, 'dicho');

  // Las tres paletas aplicadas son sobrias: nada chillón en papel, tinta ni
  // superficie, y el acento sigue disponible para botones y detalles.
  for (const propuesta of informe.propuestas) {
    const tokens = propuesta.paleta.colores;
    assert.equal(propuesta.paleta.rol && tokens['--papel'] ? 'ok' : 'no', 'ok', `la propuesta ${propuesta.id} no publicó paleta`);
    for (const token of ['--papel', '--tinta', '--superficie-oscura']) {
      const saturacion = saturacionDe(tokens[token]);
      assert.ok(saturacion <= 0.2, `propuesta ${propuesta.id}: ${token} ${tokens[token]} sigue saturado (${saturacion})`);
    }
    assert.match(propuesta.frase_paleta, /tono sobrio/i);
  }

  // Lo inventado se dice, en una línea, y fuera de la página publicada.
  assert.deepEqual(informe.datos_de_ejemplo.campos, ['teléfono', 'correo', 'dirección', 'redes', 'testimonios']);
  assert.match(informe.resumen, /Datos de ejemplo/);

  const opciones = fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'index.html'), 'utf8');
  assert.match(opciones, /Tono aplicado: <strong>sobrio<\/strong>/);
  assert.match(opciones, /Datos de ejemplo/);
  assert.match(opciones, /teléfono, correo, dirección, redes, testimonios/);

  // El brief que recibe la página no lleva el aviso: se imprime una página
  // comercial, no una maqueta disculpándose.
  const briefPublicado = deps.llamadas.componer[0].brief;
  assert.ok(!JSON.stringify(briefPublicado).includes('Datos de ejemplo'));
});

test('sin kit las tres propuestas se quedan con la paleta de su estructura y lo dicen', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const deps = depsFalsas();
  // Ninguna referencia con nota: no hay kit que aplicar.
  deps.medirEnSerie = async (urls, { alMedir }) =>
    urls.map((url, i) => {
      const m = { url, ok: true, nota: 7, error: null, kit: null, captura: null };
      if (alMedir) alMedir(m, i + 1);
      return m;
    });
  const { almacen, sesion } = sesionLista(cfg);

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  for (const llamada of deps.llamadas.componer) {
    assert.equal(llamada.kit, null);
    assert.deepEqual(llamada.paleta.tokens, {}, 'sin kit no se inventan colores');
    assert.match(llamada.paleta.notas.join(' '), /sin kit/i);
  }
});

// --- B: las tres paletas ---------------------------------------------------

test('las tres paletas son distintas entre sí y cada una llega a AA en su texto', () => {
  const paletas = paletasDe(KIT_REAL);
  const roles = ['a', 'b', 'c'];
  for (const rol of roles) {
    const { tokens } = paletas[rol];
    assert.ok(tokens['--papel'] && tokens['--tinta'] && tokens['--superficie-oscura'], `paleta ${rol} incompleta`);
    const texto = contraste(tokens['--tinta'], tokens['--papel']);
    assert.ok(texto >= 4.5, `paleta ${rol}: tinta/papel da ${texto.toFixed(2)}:1`);
    const banda = contraste(tokens['--papel'], tokens['--superficie-oscura']);
    assert.ok(banda >= 4.5, `paleta ${rol}: papel/superficie da ${banda.toFixed(2)}:1`);
    // El relleno de etiqueta lleva la tinta encima (celda y franja de pruebas de
    // bloques-duros): también tiene que llegar a AA.
    const relleno = contraste(tokens['--amarillo'], tokens['--tinta']);
    assert.ok(relleno >= 4.5, `paleta ${rol}: relleno/tinta da ${relleno.toFixed(2)}:1`);
    // Y no es el acento a pelo: es un tinte, para que la celda no parezca un
    // bloque de marca con texto oscuro encima.
    assert.notEqual((tokens['--amarillo'] || '').toLowerCase(), (tokens['--acento'] || '').toLowerCase());
  }

  for (const [x, y] of [
    ['a', 'b'],
    ['a', 'c'],
    ['b', 'c'],
  ]) {
    assert.ok(sonDistintas(paletas[x], paletas[y]), `las paletas ${x} y ${y} son la misma`);
    assert.notEqual(
      paletas[x].tokens['--papel'].toLowerCase(),
      paletas[y].tokens['--papel'].toLowerCase(),
      `${x} y ${y} comparten el papel`
    );
  }

  // La B es la invertida de verdad: superficie dominante oscura con texto claro.
  assert.ok(contraste(paletas.b.tokens['--papel'], '#ffffff') > 4, 'B tiene que ser la versión oscura');
  // La C es neutra: el papel es casi blanco y la tinta casi negra.
  assert.ok(contraste(paletas.c.tokens['--tinta'], '#ffffff') > 10, 'C tiene que ser la neutra, con tinta oscura');
});

test('la paleta sobrevive a un kit oscuro y a un kit sin colores utilizables', () => {
  const oscuro = paletasDe({ colores: { fondo: '#0d0d0e', texto: '#f3f2ef', fondo_secundario: '#1d4ed8', acento: '#e8c341' } });
  for (const rol of ['a', 'b', 'c']) {
    const { tokens } = oscuro[rol];
    const texto = contraste(tokens['--tinta'], tokens['--papel']);
    assert.ok(texto >= 4.5, `kit oscuro, paleta ${rol}: ${texto.toFixed(2)}:1`);
  }

  const vacio = paletasDe(null);
  for (const rol of ['a', 'b', 'c']) assert.deepEqual(vacio[rol].tokens, {});
  // Un kit sin colores no puede derivar nada: tampoco inventa.
  assert.deepEqual(paletasDe({ tipografia: {} }).a.tokens, {});
});

test('con el generador de verdad, cada propuesta publica su paleta en su hoja', { skip: !fs.existsSync(path.resolve('..', 'obras', 'generador', 'estructuras', 'banda-fotografica', 'render.mjs')) }, async () => {
  const GENERADOR = path.resolve('..', 'obras', 'generador');
  const IMG = path.join(GENERADOR, 'img');
  const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-propuestas-obra-'));
  const biblioteca = path.join(datos, 'biblioteca');
  fs.mkdirSync(biblioteca, { recursive: true });
  for (const archivo of fs.readdirSync(IMG)) {
    if (archivo.endsWith('.jpg')) fs.copyFileSync(path.join(IMG, archivo), path.join(biblioteca, archivo));
  }
  const cfg = { ...cfgDe(datos), biblioteca, generador: GENERADOR };

  const { validarBrief } = await import(path.join(GENERADOR, 'lib', 'brief.mjs'));
  const brief = validarBrief(JSON.parse(fs.readFileSync(path.join(GENERADOR, 'briefs', 'abogados-bogota.json'), 'utf8')), 'prueba');

  const paletas = paletasDe(KIT_REAL);
  const papeles = [];
  // El emparejamiento real: la letra no elige estructura, la pone la regla del
  // público. Aquí, «ambas» → banda fotográfica primero.
  for (const propuesta of propuestasDe('banda-fotografica')) {
    const id = propuesta.id;
    const estructura = propuesta.estructura;
    const destino = path.join(cfg.obras, id);
    await componerObra({ brief, estructura, destino, cfg, kit: KIT_REAL, paleta: paletas[id] });
    const css = fs.readFileSync(path.join(destino, 'css', 'estilos.css'), 'utf8');
    assert.ok(css.includes(`--papel: ${paletas[id].tokens['--papel']}`), `la propuesta ${id} no publicó su papel`);
    assert.ok(css.includes(`--tinta: ${paletas[id].tokens['--tinta']}`), `la propuesta ${id} no publicó su tinta`);
    // Solo la invertida arrastra el ajuste de los rótulos que las estructuras
    // escriben a mano en claro; las otras dos no se tocan.
    if (paletas[id].rol === 'invertida') {
      assert.ok(css.includes('--papel-suave'), 'la invertida tiene que publicar el texto apagado sobre banda');
    } else {
      assert.ok(!css.includes('--papel-suave'), `la propuesta ${id} no debe arrastrar el ajuste de la invertida`);
    }
    papeles.push(paletas[id].tokens['--papel'].toLowerCase());
    // Cada propuesta lleva sus propias fotos: no comparte carpeta con nadie.
    assert.ok(fs.readdirSync(path.join(destino, 'img')).length > 0, `la propuesta ${id} salió sin fotos`);
  }
  assert.equal(new Set(papeles).size, 3, `las tres publicaron el mismo papel: ${papeles.join(', ')}`);

  // La invertida tiene que servir con CUALQUIERA de las tres estructuras: la letra
  // no la elige, la pone el público. Se comprueba que el ajuste de los rótulos y
  // del panel del formulario sale en las tres.
  for (const estructura of ESTRUCTURAS) {
    const destino = path.join(cfg.obras, `invertida-${estructura}`);
    await componerObra({ brief, estructura, destino, cfg, kit: KIT_REAL, paleta: paletas.b });
    const css = fs.readFileSync(path.join(destino, 'css', 'estilos.css'), 'utf8');
    assert.ok(css.includes('--papel-suave'), `la invertida con ${estructura} no ató los rótulos`);
    assert.ok(css.includes('.form-c { background: var(--papel); }'), `la invertida con ${estructura} no ató el formulario`);
  }
});

// --- C: capturas, informe y resumen ---------------------------------------

test('se captura y se juzga cada propuesta: tres capturas y nueve llamadas al modelo por obra', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const deps = depsFalsas();
  const { almacen, sesion } = sesionLista(cfg);

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.deepEqual(
    deps.llamadas.capturar.map((c) => c.propuesta),
    ['a', 'b', 'c']
  );
  assert.deepEqual(
    deps.llamadas.juzgar.map((c) => c.propuesta),
    ['a', 'b', 'c']
  );

  // El número de llamadas al modelo por obra no es un accidente: 3 propuestas ×
  // las pasadas del juez, y está escrito en LIMITES.
  assert.equal(LIMITES.propuestas, 3);
  assert.equal(LIMITES.llamadas_juicio_por_obra, LIMITES.propuestas * LIMITES.pasadas_juicio);

  const dir = path.join(cfg.obras, sesion.obra.slug);
  for (const id of ['a', 'b', 'c']) {
    assert.ok(fs.existsSync(path.join(dir, 'capturas', `${id}.png`)), `falta la captura de ${id}`);
  }

  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.propuestas.length, 3);
  for (const propuesta of informe.propuestas) {
    assert.ok(propuesta.estructura);
    assert.equal(propuesta.ruta, `/obra/${sesion.obra.slug}/${propuesta.id}`);
    assert.equal(propuesta.captura, `capturas/${propuesta.id}.png`);
    assert.equal(typeof propuesta.nota_comercial, 'number');
    assert.equal(typeof propuesta.nota_tecnica, 'number');
    assert.ok(propuesta.paleta.rol, `la propuesta ${propuesta.id} no declara paleta`);
    assert.ok(propuesta.paleta.notas.length, `la propuesta ${propuesta.id} no explica su paleta`);
  }
});

// Las pruebas no llaman al modelo: bajan las pasadas a 1 y el juicio se simula.
// Lo que se comprueba aquí es que el tope está escrito y que baja con el número
// que se le dé, no que sea 9 por casualidad.
test('el tope de juicios por obra está en LIMITES y baja a 1 pasada en pruebas', () => {
  assert.equal(LIMITES.propuestas, 3);
  assert.equal(LIMITES.pasadas_juicio, 3, 'en producción el juez da tres pasadas');
  assert.equal(LIMITES.llamadas_juicio_por_obra, 9, '3 propuestas × 3 pasadas');

  const guardado = LIMITES.pasadas_juicio;
  try {
    LIMITES.pasadas_juicio = 1;
    assert.equal(LIMITES.propuestas * LIMITES.pasadas_juicio, 3, 'con una pasada son tres llamadas por obra');
  } finally {
    LIMITES.pasadas_juicio = guardado;
  }
});

test('el informe dice cuál sacó mejor nota comercial y por qué eje, con números', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  // La B gana con claridad en impacto; el resto de ejes, parejos.
  const deps = depsFalsas({ notasComerciales: [6.2, 8.6, 6.4] });
  const { almacen, sesion } = sesionLista(cfg);

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  const resumen = informe.resumen_propuestas;
  assert.ok(resumen, 'falta el resumen de las propuestas');
  assert.equal(resumen.mejor.id, 'b');
  assert.equal(typeof resumen.mejor.nota_comercial, 'number');
  assert.ok(resumen.eje, 'el resumen tiene que decir por qué eje gana');
  assert.equal(typeof resumen.eje.valor, 'number');
  assert.match(resumen.frase, /propuesta B/);
  assert.match(resumen.frase, /impacto/);
  assert.match(resumen.frase, /\d/);
  assert.equal(resumen.ninguna_apta, false);
  // La mejor de las tres es la B también en la sesión.
  assert.equal(sesion.obra.mejor_propuesta, 'b');
});

test('si las tres quedan por debajo del umbral, el resumen lo dice', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const deps = depsFalsas({ notasComerciales: [5.1, 4.3, 6.0] });
  const { almacen, sesion } = sesionLista(cfg);

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  assert.equal(informe.resumen_propuestas.ninguna_apta, true);
  assert.match(informe.resumen_propuestas.frase, /ninguna es apta todavía/i);
  assert.deepEqual(informe.resumen_propuestas.aptas, []);
  // Y la página se entrega igual: el veredicto no bloquea la publicación.
  assert.equal(sesion.estado, 'listo');
});

test('sin captura no hay juicio por propuesta, pero la obra se publica y se dice por qué', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const deps = depsFalsas({ capturar: false, juzgar: true });
  const { almacen, sesion } = sesionLista(cfg);

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  const informe = JSON.parse(fs.readFileSync(path.join(cfg.obras, sesion.obra.slug, 'informe.json'), 'utf8'));
  for (const propuesta of informe.propuestas) {
    assert.equal(propuesta.captura, null);
    assert.equal(propuesta.juicio.obra, null, 'sin captura no hay juicio que inventar');
    assert.equal(propuesta.juicio.captura.ok, false);
    assert.match(propuesta.juicio.captura.error, /No se intentó capturar/);
    assert.equal(propuesta.nota_comercial, null);
  }
  assert.equal(informe.resumen_propuestas.ninguna_apta, null, 'sin juicio no se declara ninguna apta ni inapta');
  assert.match(informe.resumen_propuestas.frase, /no hay comparación/i);
});

// --- D: el resumen, en frío -----------------------------------------------

test('el resumen no inventa una ganadora cuando ninguna propuesta tiene nota', () => {
  const resumen = resumenPropuestas([{ id: 'a', letra: 'A' }, { id: 'b', letra: 'B' }]);
  assert.equal(resumen.mejor, null);
  assert.equal(resumen.ninguna_apta, null);
  assert.match(resumen.frase, /no hay comparación/i);
});

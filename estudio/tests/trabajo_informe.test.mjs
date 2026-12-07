// Tests para los cuatro estados de medición y el informe siempre escrito.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { crearAlmacen } from '../lib/sesiones.mjs';
import { UMBRAL_APTO, aptitud, ejecutarTrabajo, fraseDePuntuacion, trabajoNuevo, estadoMedicion } from '../lib/trabajo.mjs';

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-informe-'));

const cfgDe = (datos) => ({
  datos,
  sesiones: path.join(datos, 'sesiones'),
  obras: path.join(datos, 'obras'),
  biblioteca: path.join(datos, 'biblioteca'),
  mediciones: path.join(datos, 'mediciones'),
  calificador: path.join(datos, 'calificador-inexistente'),
  generador: path.join(datos, 'generador-inexistente'),
  busqueda: { serper: 'k', brave: 'k' },
  unsplash: 'k',
});

const encargo = {
  negocio: { nombre: 'Firma Test', tipo: 'despacho', ciudad: 'Bogotá', pais: 'Colombia', alcance: 'local' },
  areas: [{ id: 'familia', titulo: 'divorcios' }],
  vende_a: 'personas',
};

const sesionDe = () => ({
  id: 'abc-123-abc-123-abc-123',
  estado: 'trabajando',
  mensajes: [{ rol: 'cliente', texto: 'quiero una web' }],
  encargo,
  obra: null,
  trabajo: trabajoNuevo(),
});

function depsFalsas({ buscar = null, medir = null, componer = null, contenido = null, juzgarObra = null, capturarObra = null } = {}) {
  return {
    buscar: buscar || (async ({ q }) => ({
      motor: 'serper',
      resultados: [{ url: `https://${q.replace(/\s+/g, '-')}.com/`, titulo: 'R' }],
      error: null,
    })),
    medirEnSerie: medir || (async (urls, { alMedir }) => {
      const mediciones = urls.map((url, i) => {
        const m = { url, ok: true, nota: 8 + i / 10, error: null };
        if (alMedir) alMedir(m, i + 1);
        return m;
      });
      return mediciones;
    }),
    conseguirFotos: async () => ({
      fotos: [{ archivo: 'hero.jpg', seccion: 'hero', alt: 'Alt', etiquetas: ['hero'], credito: { fotografo: 'A' }, unsplash: { id: 'a' } }],
      descartes: [],
    }),
    pedirContenido: contenido || (async () => ({
      brief: {
        negocio: { nombre: 'Firma Test', tipo: 'despacho', ciudad: 'Bogotá', pais: 'Colombia' },
        areas: [{ id: 'familia', titulo: 'Divorcios', puntos: [{ texto: 'x' }] }],
        propuesta: { titular: 'Titular', entradilla: 'Entradilla' },
        seo: { titulo: 'Divorcios', descripcion: 'Despacho' },
        fotos: [],
      },
      intentos: [{ intento: 1, ok: true }],
    })),
    componerObra: componer || (async ({ brief, destino }) => {
      fs.mkdirSync(destino, { recursive: true });
      fs.writeFileSync(path.join(destino, 'index.html'), `<h1>${brief.negocio.nombre}</h1>`);
      return {
        directorio: destino,
        index: path.join(destino, 'index.html'),
        secciones: ['heroe'],
        orden: ['heroe'],
        archivos: [],
        meta: { nombre: 'editorial-asimetrica' },
      };
    }),
    llamarModelo: async () => ({ texto: '{}' }),
    // Sin juez inyectado, el trabajo no debe inventar un juicio.
    ...(juzgarObra ? { juzgarObra } : {}),
    ...(capturarObra ? { capturarObra } : {}),
  };
}

// ─── Unidad: estadoMedicion ───────────────────────────────────────────────────

test('estadoMedicion: sin_candidatos cuando hay 0 candidatos', () => {
  const r = estadoMedicion(0, 0, 0);
  assert.equal(r.estado, 'sin_candidatos');
  assert.match(r.frase, /no hay referencias medidas/);
  assert.doesNotMatch(r.frase, /fall/i, 'sin candidatos no hay nada que pueda fallar');
});

test('estadoMedicion: candidatos_sin_medicion cuando hay candidatos pero 0 ok', () => {
  const r = estadoMedicion(3, 3, 0);
  assert.equal(r.estado, 'candidatos_sin_medicion');
  assert.match(r.frase, /3 candidatos/);
  assert.match(r.frase, /ninguno se pudo medir/);
});

test('estadoMedicion: medicion_parcial cuando solo algunos se midieron', () => {
  const r = estadoMedicion(4, 4, 2);
  assert.equal(r.estado, 'medicion_parcial');
  assert.match(r.frase, /4 candidatos/);
  assert.match(r.frase, /2 se midieron/);
  assert.match(r.frase, /2 fallaron/);
});

test('estadoMedicion: completa cuando todos se midieron', () => {
  const r = estadoMedicion(3, 3, 3);
  assert.equal(r.estado, 'completa');
  assert.match(r.frase, /3 candidatos/);
});

// El defecto real: con 12 candidatos y tope de 6, los 6 que ni se intentaron
// contaban como fallidos. La frase no puede hablar de fallos que no ocurrieron.
test('estadoMedicion: 12 candidatos, 6 intentados y 6 bien no inventa fallos', () => {
  const r = estadoMedicion(12, 6, 6);
  assert.equal(r.estado, 'medicion_parcial');
  assert.match(r.frase, /12 candidatos/);
  assert.match(r.frase, /6 se midieron correctamente/);
  assert.match(r.frase, /6 no se intentaron por el tope de 6/, 'falta decir que 6 quedaron fuera por el tope');
  assert.doesNotMatch(r.frase, /fall/i, `la frase habla de fallos: "${r.frase}"`);
});

test('estadoMedicion: 12 candidatos, 6 intentados y 4 bien distingue fallos de no intentados', () => {
  const r = estadoMedicion(12, 6, 4);
  assert.equal(r.estado, 'medicion_parcial');
  assert.match(r.frase, /2 fallaron/, 'los intentados que fallaron se cuentan');
  assert.match(r.frase, /6 no se intentaron por el tope de 6/, 'los no intentados se cuentan aparte');
});

test('estadoMedicion: 3 candidatos, 3 intentados y 3 bien es completa', () => {
  const r = estadoMedicion(3, 3, 3);
  assert.equal(r.estado, 'completa');
  assert.match(r.frase, /3 candidatos/);
  assert.doesNotMatch(r.frase, /fall/i);
});

// ─── Integración: estado candidatos_sin_medicion ─────────────────────────────

test('estado candidatos_sin_medicion: aviso correcto y informe guardado', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    medir: async (urls, { alMedir }) => {
      const mediciones = urls.map((url) => {
        const m = { url, ok: false, nota: null, error: 'Connection refused' };
        if (alMedir) alMedir(m, 1);
        return m;
      });
      return mediciones;
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  // El aviso debe reflejar candidatos_sin_medicion
  assert.match(sesion.trabajo.aviso, /candidatos.*ninguno se pudo medir|ninguno se pudo medir/);

  // El informe debe existir y tener estado candidatos_sin_medicion
  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.estado, 'candidatos_sin_medicion');
  assert.ok(informe.candidatos.length > 0, 'candidatos no debe estar vacío');
  // Todos los candidatos fallaron: ok=false y motivo real
  for (const c of informe.candidatos) {
    assert.equal(c.ok, false);
    assert.equal(c.motivo, 'Connection refused');
  }
});

// ─── Integración: estado medicion_parcial ────────────────────────────────────

test('estado medicion_parcial: algunos fallan, otros pasan, informe lo refleja', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  // Usar encargo con dos áreas para tener más candidatos
  Object.assign(sesion, sesionDe(), {
    id: sesion.id,
    encargo: {
      ...encargo,
      areas: [
        { id: 'familia', titulo: 'divorcios' },
        { id: 'comercial', titulo: 'derecho comercial' },
      ],
    },
  });

  let idx = 0;
  const deps = depsFalsas({
    medir: async (urls, { alMedir }) => {
      const mediciones = urls.map((url) => {
        idx += 1;
        // Primera URL ok, el resto falla
        const m = idx === 1
          ? { url, ok: true, nota: 7.5, error: null }
          : { url, ok: false, nota: null, error: 'Timeout de 60 s' };
        if (alMedir) alMedir(m, idx);
        return m;
      });
      return mediciones;
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.estado, 'medicion_parcial');
  assert.ok(informe.mediciones_ok >= 1);
  // Los que fallaron están en el informe, no desaparecen
  const fallidos = informe.candidatos.filter((c) => !c.ok);
  assert.ok(fallidos.length >= 1);
  for (const f of fallidos) {
    assert.ok(f.motivo && f.motivo !== 'sin_error', `motivo debe ser el error real, fue: ${f.motivo}`);
  }
});

// ─── Integración: estado completa ────────────────────────────────────────────

test('estado completa: todas las mediciones ok, informe con estado completa', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps: depsFalsas() });

  assert.equal(sesion.estado, 'listo');
  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.estado, 'completa');
  for (const c of informe.candidatos) {
    assert.equal(c.ok, true);
    assert.equal(c.motivo, 'sin_error');
  }
});

// ─── Integración: estado sin_candidatos ──────────────────────────────────────

test('estado sin_candidatos: buscadores fallan, aviso e informe correctos', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    buscar: async () => ({ motor: null, resultados: [], error: 'Serper sin clave · Brave sin clave' }),
  });
  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  assert.match(sesion.trabajo.aviso, /no hay referencias medidas/);

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.estado, 'sin_candidatos');
  assert.equal(informe.candidatos.length, 0);
  assert.equal(informe.mediciones_ok, 0);
});

// ─── Integración: informe se escribe aunque aborte ───────────────────────────

test('informe se escribe aunque el generador aborte', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    componer: async ({ destino }) => {
      // La carpeta ya fue creada por trabajo.mjs antes de llamar a componer
      throw new Error('La estructura falla por prueba');
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'error');
  // Debe existir una carpeta de obra con informe.json
  const obrasDir = fs.existsSync(cfg.obras) ? fs.readdirSync(cfg.obras) : [];
  assert.ok(obrasDir.length > 0, 'debe haber al menos una carpeta de obra');
  const obraSlug = obrasDir[0];
  const informePath = path.join(cfg.obras, obraSlug, 'informe.json');
  assert.ok(fs.existsSync(informePath), 'informe.json debe existir aunque haya abortado');
  const informe = JSON.parse(fs.readFileSync(informePath, 'utf8'));
  assert.ok(informe.error, 'informe debe tener campo error');
  assert.match(informe.resumen, /abortó/);
});

// ─── Integración: informe incluye campos mínimos ─────────────────────────────

test('informe incluye estado, consultas, buscadores, candidatos, mediciones_ok y resumen', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps: depsFalsas() });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));

  assert.ok('estado' in informe, 'falta estado');
  assert.ok('consultas_ejecutadas' in informe, 'falta consultas_ejecutadas');
  assert.ok('buscadores_usados' in informe, 'falta buscadores_usados');
  assert.ok('candidatos' in informe, 'falta candidatos');
  assert.ok('mediciones_ok' in informe, 'falta mediciones_ok');
  assert.ok('resumen' in informe, 'falta resumen');
  assert.ok(typeof informe.resumen === 'string' && informe.resumen.length > 0, 'resumen vacío');
  // Cada candidato tiene url, ok, motivo, nota
  for (const c of informe.candidatos) {
    assert.ok('url' in c, 'falta url en candidato');
    assert.ok('ok' in c, 'falta ok en candidato');
    assert.ok('motivo' in c, 'falta motivo en candidato');
    assert.ok('nota' in c, 'falta nota en candidato');
  }
});

// ─── Integración: 12 candidatos con el tope de 6 ────────────────────────────

test('informe: los candidatos que no se intentaron no cuentan como fallidos', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    buscar: async () => ({
      motor: 'serper',
      resultados: Array.from({ length: 12 }, (_, i) => ({ url: `https://sitio${i}.com/`, titulo: `Sitio ${i}` })),
      error: null,
    }),
    // Igual que medirEnSerie: corta en el tope y devuelve un resultado por intento.
    medir: async (urls, { alMedir, limite }) => {
      const lote = urls.slice(0, limite);
      return lote.map((url, i) => {
        const m = { url, ok: true, nota: 8, error: null };
        if (alMedir) alMedir(m, i + 1);
        return m;
      });
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));

  assert.equal(informe.estado, 'medicion_parcial');
  assert.equal(informe.candidatos_intentados, 6, 'se intentaron 6');
  assert.equal(informe.candidatos_no_intentados, 6, '6 quedaron fuera por el tope');
  assert.equal(informe.mediciones_ok, 6);
  assert.equal(informe.mediciones_fallidas, 0, 'no falló ninguno');
  assert.equal(informe.candidatos.length, 6, 'el informe detalla los intentados, no los 12');
  assert.doesNotMatch(informe.resumen, /fall/i, `el resumen habla de fallos: "${informe.resumen}"`);
  assert.match(informe.resumen, /6 no se intentaron por el tope de 6/);
});

// ─── Juicio visual: acompaña a la nota, no la sustituye ─────────────────────

test('informe: sin captura de la obra el juicio dice por qué y la nota sigue igual', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    // El juez de verdad devuelve null cuando no hay captura en la carpeta.
    juzgarObra: async () => null,
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  // `null` mudo era el defecto: el informe tiene que decir que no hubo juicio.
  assert.notEqual(informe.juicio, null);
  assert.equal(informe.juicio.obra, null);
  assert.equal(informe.juicio.contra_referencia, null);
  assert.equal(typeof informe.juicio.captura.error, 'string');
  assert.ok(informe.candidatos.some((c) => typeof c.nota === 'number'), 'la nota de la rúbrica no se toca');
});

test('informe: el juicio visual se guarda aparte de la nota', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  // La forma que devuelve juzgarObra: la obra por un lado y la referencia por otro.
  const juicio = {
    obra: {
      captura: 'captura-escritorio.png',
      impacto: 4,
      promesa: 6,
      confianza: 3,
      contacto: 2,
      veredicto: 'Se entiende qué ofrece, pero no parece un negocio que exista.',
      motivos: ['impacto: hero sin foto', 'confianza: ni una cara'],
    },
    contra_referencia: {
      mejor: 'B',
      por_eje: { impacto: { a: 4, b: 7, mejor: 'B' } },
      veredicto: 'La referencia gana de calle.',
    },
    referencia_url: 'https://referencia.com/',
  };

  const deps = depsFalsas({ juzgarObra: async () => juicio });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  const { captura, ...sinCaptura } = informe.juicio;
  assert.deepEqual(sinCaptura, juicio);
  // La captura va aparte: qué pasó con ella, siempre.
  assert.equal(typeof captura.ok, 'boolean');
  assert.equal(informe.estado, 'completa');
  // La nota de la rúbrica de los candidatos sigue donde estaba.
  assert.ok(informe.candidatos.every((c) => 'nota' in c));
});

test('informe: si el juez falla se guarda el error y el resto del informe sigue', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    juzgarObra: async () => ({
      obra: { error: 'El modelo del juez devolvió 503' },
      contra_referencia: null,
      referencia_url: null,
    }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  assert.equal(sesion.estado, 'listo');
  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.juicio.obra.error, 'El modelo del juez devolvió 503');
  assert.equal(informe.estado, 'completa');
  assert.ok(informe.candidatos.length > 0);
});

test('informe: un juez que lanza no tumba la corrida', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    juzgarObra: async () => {
      throw new Error('sin juez disponible');
    },
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.match(informe.juicio.obra.error, /sin juez/);
  assert.equal(sesion.estado, 'listo');
});

// ─── Aptitud: la nota que ve un comprador, junto a la nota técnica ──────────

test('informe: nota técnica 9.2 con juez 5/8/4/6 sale no apta con nota comercial 5.5', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    capturarObra: async () => ({ ok: true, intentada: true, nota: 9.2, captura: 'captura-escritorio.png' }),
    juzgarObra: async () => ({
      obra: {
        captura: 'captura-escritorio.png',
        impacto: 5,
        promesa: 8,
        confianza: 4,
        contacto: 6,
        veredicto: 'La foto del hero parece de banco de imágenes.',
        motivos: [],
      },
      contra_referencia: null,
      referencia_url: null,
    }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));

  assert.equal(informe.apto, false, 'un 9.2 técnico con confianza 4 no puede leerse como apta');
  assert.equal(informe.puntuacion.nota_tecnica, 9.2);
  assert.equal(informe.puntuacion.nota_comercial, 5.5);
  assert.equal(informe.puntuacion.apto, false);
  assert.equal(informe.puntuacion.umbral, 6.5);
  assert.match(informe.puntuacion.formula, /impacto/);
  // La rúbrica no se toca: el 9.2 sigue donde estaba.
  assert.equal(informe.juicio.captura.nota, 9.2);
  // Y la contradicción se lee en el texto, no hay que adivinar.
  assert.match(informe.resumen, /9\.2/);
  assert.match(informe.resumen, /5\.5/);
  assert.match(informe.resumen, /no es apta|no apta/i);
});

test('informe: juez 8/8/7/8 sale apto con nota comercial 7.7', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    capturarObra: async () => ({ ok: true, intentada: true, nota: 9.2 }),
    juzgarObra: async () => ({
      obra: { captura: 'captura-escritorio.png', impacto: 8, promesa: 8, confianza: 7, contacto: 8, veredicto: 'Vende.', motivos: [] },
      contra_referencia: null,
      referencia_url: null,
    }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.apto, true);
  assert.equal(informe.puntuacion.nota_comercial, 7.7);
  assert.match(informe.resumen, /7\.7/);
  assert.match(informe.resumen, /apta/i);
  // La entrega no se bloquea: la página está publicada igual.
  assert.equal(sesion.estado, 'listo');
  assert.ok(fs.existsSync(path.join(dir, 'index.html')));
});

test('informe: sin juicio la aptitud es null con su motivo, no un apto falso', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    capturarObra: async () => ({ ok: false, intentada: true, error: 'Timeout de 60 s' }),
    juzgarObra: async () => null,
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.apto, null);
  assert.equal(informe.puntuacion.nota_comercial, null);
  assert.equal(informe.puntuacion.nota_tecnica, null);
  assert.equal(typeof informe.puntuacion.motivo, 'string');
  assert.ok(informe.puntuacion.motivo.length > 0);
  assert.equal(sesion.estado, 'listo', 'sin juicio la página se entrega igual');
});

test('informe: si el juez falla, la aptitud es null y el motivo es el del juez', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas({
    capturarObra: async () => ({ ok: true, intentada: true, nota: 8.4 }),
    juzgarObra: async () => ({
      obra: { error: 'El modelo del juez devolvió 503' },
      contra_referencia: null,
      referencia_url: null,
    }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.apto, null);
  assert.match(informe.puntuacion.motivo, /503/);
  assert.equal(informe.puntuacion.nota_tecnica, 8.4, 'la nota técnica se informa aunque no haya juicio');
});

// ─── Unidad: aptitud en el borde del umbral ─────────────────────────────────

test('aptitud: el umbral es inclusivo y no se redondea a favor', () => {
  assert.equal(UMBRAL_APTO, 6.5);
  assert.equal(aptitud({ notaComercial: 6.5 }).apto, true);
  assert.equal(aptitud({ notaComercial: 6.6 }).apto, true);
  assert.equal(aptitud({ notaComercial: 6.4 }).apto, false);
  assert.equal(aptitud({ notaComercial: 6.45 }).apto, false);
  assert.equal(aptitud({ notaComercial: 0 }).apto, false);
  assert.equal(aptitud({ notaComercial: 10 }).apto, true);
});

test('aptitud: sin nota comercial no hay veredicto, y el motivo no se pierde', () => {
  const sinJuicio = aptitud({ notaTecnica: 9.2, motivo: 'Timeout de 60 s' });
  assert.equal(sinJuicio.apto, null);
  assert.equal(sinJuicio.nota_comercial, null);
  assert.equal(sinJuicio.nota_tecnica, 9.2);
  assert.match(sinJuicio.motivo, /Timeout/);
  // Un dato que no es número tampoco inventa nota.
  assert.equal(aptitud({ notaComercial: '5.5' }).nota_comercial, null);
  assert.equal(aptitud({ notaComercial: NaN }).apto, null);
  // La fórmula viaja con la nota: nadie tiene que adivinarla.
  assert.match(aptitud({}).formula, /impacto/);
});

test('fraseDePuntuacion: las dos notas y el veredicto en la misma frase', () => {
  const noApta = fraseDePuntuacion(aptitud({ notaTecnica: 9.2, notaComercial: 5.5 }));
  assert.match(noApta, /9\.2/);
  assert.match(noApta, /5\.5/);
  assert.match(noApta, /no es apta/);
  assert.match(noApta, /6\.5/);

  const apta = fraseDePuntuacion(aptitud({ notaTecnica: 9.2, notaComercial: 7.7 }));
  assert.match(apta, /es apta/);
  assert.doesNotMatch(apta, /no es apta/);

  const sinJuicio = fraseDePuntuacion(aptitud({ notaTecnica: 8, motivo: 'sin captura' }));
  assert.match(sinJuicio, /sin nota comercial/);
  assert.match(sinJuicio, /sin captura/);
});

// ─── Unidad: la nota comercial dice de dónde sale ───────────────────────────

const conPasadas = (extra = {}) =>
  aptitud({
    notaTecnica: 8.4,
    notaComercial: 6.1,
    pasadasOk: 3,
    dispersion: { impacto: 1, promesa: 1, confianza: 2, contacto: 2 },
    inestable: true,
    ejesInestables: ['confianza', 'contacto'],
    ...extra,
  });

test('fraseDePuntuacion: dice en cuántas pasadas se midió y la dispersión máxima', () => {
  const frase = fraseDePuntuacion(conPasadas());
  assert.match(frase, /nota comercial 6\.1\/10 en 3 pasadas/);
  assert.match(frase, /dispersión máxima 2 en confianza, contacto/);
});

test('fraseDePuntuacion: con una sola pasada avisa de que es una muestra', () => {
  const frase = fraseDePuntuacion(
    aptitud({
      notaTecnica: 8,
      notaComercial: 7.2,
      pasadasOk: 1,
      dispersion: { impacto: 0, promesa: 0, confianza: 0, contacto: 0 },
    })
  );
  assert.match(frase, /en 1 pasada \(muestra única\)/);
  assert.doesNotMatch(frase, /dispersión/);
});

test('fraseDePuntuacion: una nota a menos de 0.3 del umbral se declara en el borde', () => {
  const justoArriba = fraseDePuntuacion(aptitud({ notaTecnica: 8, notaComercial: 6.6, pasadasOk: 3 }));
  assert.match(justoArriba, /es apta/);
  assert.match(justoArriba, /en el borde/);

  const justoAbajo = fraseDePuntuacion(aptitud({ notaTecnica: 8, notaComercial: 6.2, pasadasOk: 3 }));
  assert.match(justoAbajo, /no es apta/);
  assert.match(justoAbajo, /en el borde/);

  // Fuera del margen no se matiza: el veredicto es tajante.
  const lejos = fraseDePuntuacion(aptitud({ notaTecnica: 8, notaComercial: 7.0, pasadasOk: 3 }));
  assert.doesNotMatch(lejos, /en el borde/);

  // El borde viaja también en el dato, no solo en la frase.
  assert.equal(aptitud({ notaComercial: 6.6 }).en_el_borde, true);
  assert.equal(aptitud({ notaComercial: 7.0 }).en_el_borde, false);
});

test('fraseDePuntuacion: dispersión de 2 o más avisa de que el veredicto es inestable', () => {
  const frase = fraseDePuntuacion(conPasadas());
  assert.match(frase, /veredicto es inestable/);
  assert.match(frase, /repetir el juicio/);

  const estable = fraseDePuntuacion(
    conPasadas({ inestable: false, ejesInestables: [], dispersion: { impacto: 0, promesa: 0, confianza: 0, contacto: 0 } })
  );
  assert.doesNotMatch(estable, /inestable/);
  assert.match(estable, /sin dispersión/);
});

test('aptitud: la dispersión y la marca de inestabilidad viajan con la nota', () => {
  const dato = conPasadas();
  assert.equal(dato.pasadas_ok, 3);
  assert.equal(dato.dispersion_maxima, 2);
  assert.deepEqual(dato.dispersion, { impacto: 1, promesa: 1, confianza: 2, contacto: 2 });
  assert.equal(dato.inestable, true);
  assert.deepEqual(dato.ejes_inestables, ['confianza', 'contacto']);
  // Sin juez no hay pasadas que contar.
  assert.equal(aptitud({ motivo: 'sin captura' }).pasadas_ok, null);
});

// ─── Integración: el informe guarda las pasadas ─────────────────────────────

test('el informe guarda las tres pasadas del juicio, la dispersión y la inestabilidad', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  // Lo que devuelve el juez promediado: las tres pasadas de la captura real de
  // taller-el-progreso-4 y sus medias (5.7 / 7.7 / 4.7 / 7.0).
  const obra = {
    captura: 'captura-escritorio.png',
    impacto: 5.7,
    promesa: 7.7,
    confianza: 4.7,
    contacto: 7,
    veredicto: 'Parece un taller de verdad, pero no empuja a escribir.',
    motivos: [],
    pasadas_ok: 3,
    dispersion: { impacto: 1, promesa: 1, confianza: 2, contacto: 2 },
    dispersion_maxima: 2,
    inestable: true,
    ejes_inestables: ['confianza', 'contacto'],
    pasadas: [
      { impacto: 5, promesa: 7, confianza: 4, contacto: 6 },
      { impacto: 6, promesa: 8, confianza: 4, contacto: 7 },
      { impacto: 6, promesa: 8, confianza: 6, contacto: 8 },
    ],
  };

  const deps = depsFalsas({
    capturarObra: async () => ({ ok: true, intentada: true, nota: 8.4, captura: 'captura-escritorio.png' }),
    juzgarObra: async () => ({ obra, contra_referencia: null, referencia_url: null }),
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));

  assert.equal(informe.juicio.obra.pasadas.length, 3);
  assert.deepEqual(informe.juicio.obra.pasadas[1], { impacto: 6, promesa: 8, confianza: 4, contacto: 7 });
  assert.equal(informe.juicio.obra.dispersion.confianza, 2);
  assert.equal(informe.juicio.obra.inestable, true);
  assert.deepEqual(informe.juicio.obra.ejes_inestables, ['confianza', 'contacto']);
  // La nota comercial sale de las medias: 6.06 → 6.1, por debajo del umbral 6.5.
  assert.equal(informe.puntuacion.nota_comercial, 6.1);
  assert.equal(informe.apto, false);
  assert.match(informe.resumen, /en 3 pasadas/);
  assert.match(informe.resumen, /inestable/);
});

// ─── Integración: el informe dice de dónde salió cada foto ──────────────────

test('el informe guarda qué consulta ganó cada foto y cuáles fallaron antes', async () => {
  const datos = carpeta();
  const cfg = cfgDe(datos);
  const almacen = crearAlmacen(cfg.sesiones);
  const sesion = almacen.crear();
  Object.assign(sesion, sesionDe(), { id: sesion.id });

  const deps = depsFalsas();
  deps.conseguirFotos = async () => ({
    fotos: [
      {
        archivo: 'hero-a.jpg',
        seccion: 'hero',
        alt: 'A mechanic in a grey uniform inspecting the engine of a car',
        etiquetas: ['hero'],
        credito: { fotografo: 'A' },
        unsplash: {
          id: 'a',
          consulta: 'mechanic car repair',
          url_pedida: 'https://images.unsplash.com/photo-abc?w=1600&q=80&fm=jpg&h=620&fit=crop&crop=faces',
          recorte: 'caras',
        },
      },
    ],
    descartes: [],
    plan: [
      {
        seccion: 'hero',
        cadena: ['mecánico trabajando', 'mechanic car repair', 'auto mechanic workshop'],
        ganadora: 'mechanic car repair',
        resultados: 10,
        alt: 'A mechanic in a grey uniform inspecting the engine of a car',
        intentos: [{ consulta: 'mecánico trabajando', motivo: 'ningún alt del oficio entre 10 resultados', resultados: 10 }],
      },
    ],
  });

  await ejecutarTrabajo({ sesion, almacen, cfg, deps });

  const dir = path.join(cfg.obras, sesion.obra.slug);
  const informe = JSON.parse(fs.readFileSync(path.join(dir, 'informe.json'), 'utf8'));
  assert.equal(informe.plan_fotos.length, 1);
  assert.equal(informe.plan_fotos[0].ganadora, 'mechanic car repair');
  assert.deepEqual(
    informe.plan_fotos[0].fallidas.map((f) => f.consulta),
    ['mecánico trabajando']
  );
  assert.equal(informe.fotos[0].consulta, 'mechanic car repair');
  // La URL pedida queda en el informe: se audita el recorte, no solo el archivo.
  assert.match(informe.fotos[0].url_pedida, /crop=faces/);
  assert.equal(informe.fotos[0].recorte, 'caras');
  assert.ok(
    informe.bitacora.some((b) => b.tipo === 'foto-elegida' && b.consulta === 'mechanic car repair'),
    'la bitácora no dice qué consulta ganó'
  );
  assert.ok(
    informe.bitacora.some((b) => b.tipo === 'foto-descartada' && b.consulta === 'mecánico trabajando'),
    'la bitácora no dice qué consulta falló'
  );
});

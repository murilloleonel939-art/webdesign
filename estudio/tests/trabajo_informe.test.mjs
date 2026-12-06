// Tests para los cuatro estados de medición y el informe siempre escrito.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { crearAlmacen } from '../lib/sesiones.mjs';
import { ejecutarTrabajo, trabajoNuevo, estadoMedicion } from '../lib/trabajo.mjs';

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

function depsFalsas({ buscar = null, medir = null, componer = null, contenido = null } = {}) {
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
  };
}

// ─── Unidad: estadoMedicion ───────────────────────────────────────────────────

test('estadoMedicion: sin_candidatos cuando hay 0 candidatos', () => {
  const r = estadoMedicion(0, 0);
  assert.equal(r.estado, 'sin_candidatos');
  assert.match(r.frase, /no hay referencias medidas/);
});

test('estadoMedicion: candidatos_sin_medicion cuando hay candidatos pero 0 ok', () => {
  const r = estadoMedicion(3, 0);
  assert.equal(r.estado, 'candidatos_sin_medicion');
  assert.match(r.frase, /3 candidatos/);
  assert.match(r.frase, /ninguno se pudo medir/);
});

test('estadoMedicion: medicion_parcial cuando solo algunos se midieron', () => {
  const r = estadoMedicion(4, 2);
  assert.equal(r.estado, 'medicion_parcial');
  assert.match(r.frase, /4 candidatos/);
  assert.match(r.frase, /2 se midieron/);
  assert.match(r.frase, /2 fallaron/);
});

test('estadoMedicion: completa cuando todos se midieron', () => {
  const r = estadoMedicion(3, 3);
  assert.equal(r.estado, 'completa');
  assert.match(r.frase, /3 candidatos/);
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

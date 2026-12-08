#!/usr/bin/env node
// replicar.mjs — abre una página real, la reproduce con nuestro contenido y las
// nuestras fotos, y la deja como carpeta estática.
//
//   node replicar.mjs --url <url|file://…> --brief <brief.json> \
//                     --fotos <carpeta> --salida <carpeta>
//
// Lo que sale no es una plantilla nueva: es la misma composición que la
// referencia pinta en Chrome —mismas secciones, mismas columnas, mismos huecos
// de imagen— con otro texto y otras fotos. La sustitución es determinista; el
// navegador solo hace falta para leer el DOM ya renderizado.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  abrirPagina,
  capturaPantallaCompleta,
  cerrarPagina,
  evaluar,
  lanzarNavegador,
  navegarYEsperar,
} from '../../calificador/lib/cdp.mjs';

import { cargarBrief, ErrorDeBrief, planDeFotos } from './lib/brief.mjs';
import {
  recolectarHojas,
  resolverHojas,
  reescribirCss,
  CSS_PROPIO,
  CSS_SCROLL_SUELTO,
} from './lib/css.mjs';
import { transformarEnPagina } from './lib/en-pagina.mjs';
import { medirEnPagina } from './lib/medir-en-pagina.mjs';
import { escribirSalida, sha256 } from './lib/salida.mjs';

const escaparHtml = (valor) =>
  String(valor == null ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Espera la carga real: fuentes listas e imágenes decodificadas. Sin esto se
// mide un esqueleto y la réplica copia un esqueleto.
async function esperarDeVerdad(cdp, sessionId) {
  await evaluar(
    cdp,
    sessionId,
    `(async () => {
      try { await document.fonts.ready; } catch {}
      const fotos = Array.from(document.images);
      await Promise.race([
        Promise.all(fotos.map((img) => img.decode().catch(() => {}))),
        new Promise((r) => setTimeout(r, 8000)),
      ]);
      await new Promise((r) => setTimeout(r, 250));
      return fotos.length;
    })()`,
    { awaitPromise: true }
  );
}

async function medir(cdp, sessionId) {
  return evaluar(cdp, sessionId, `(${medirEnPagina.toString()})()`);
}

function resumirMedidas(medidas) {
  if (!medidas) return null;
  return {
    titulo: medidas.titulo,
    secciones: medidas.secciones.length,
    columnas: medidas.secciones.map((s) => s.columnas),
    altos: medidas.secciones.map((s) => s.alto),
    // El orden de los bloques y las cajas de imagen de cada sección: es lo que
    // se compara para decir que la réplica conserva la composición.
    orden: medidas.secciones.map((s) => s.orden),
    imagenes: medidas.secciones.map((s) => s.imagenes),
    huecos: medidas.huecos,
    altoDocumento: medidas.altoDocumento,
  };
}

export async function replicar({
  url,
  rutaBrief,
  carpetaFotos,
  carpetaSalida,
  ancho = 1440,
  alto = 900,
  captura = null,
  registrar = () => {},
}) {
  const brief = cargarBrief(rutaBrief);
  const plan = planDeFotos(brief, carpetaFotos);
  const fotos = {
    heroe: {
      archivo: plan.heroe.archivo,
      src: `img/${plan.heroe.archivo}`,
      alt: plan.heroe.alt,
    },
    resto: plan.resto.map((f) => ({ archivo: f.archivo, src: `img/${f.archivo}`, alt: f.alt })),
  };

  const cfg = {
    marca: brief.marca,
    titular: brief.titular,
    entradilla: brief.entradilla,
    nav: brief.nav,
    secciones: brief.secciones,
    pools: brief.pools,
    contacto: brief.contacto,
    accion: brief.accion,
    copyright: [brief.marca, brief.contacto.ciudad].filter(Boolean).join(' · '),
    formulario: { html: brief.formulario.html },
    fotos,
  };

  const navegador = await lanzarNavegador();
  let registro = null;
  let cuerpo = '';
  let atributosHtml = '';
  let atributosBody = '';
  let hojas = [];
  let medidasAntes = null;
  let idiomaDocumento = '';

  try {
    const { targetId, sessionId } = await abrirPagina(navegador.cdp, { ancho, alto });
    try {
      await navegarYEsperar(navegador.cdp, sessionId, url);
      await esperarDeVerdad(navegador.cdp, sessionId);

      // La medida de la referencia se toma antes de tocar nada: es la que hay que
      // igualar.
      medidasAntes = await medir(navegador.cdp, sessionId);
      hojas = await recolectarHojas(navegador.cdp, sessionId, evaluar);

      registro = await evaluar(
        navegador.cdp,
        sessionId,
        `(${transformarEnPagina.toString()})(${JSON.stringify(cfg)})`
      );

      const serializado = await evaluar(
        navegador.cdp,
        sessionId,
        `(() => {
          const html = document.documentElement;
          const attrs = (el) => Array.from(el.attributes)
            .filter((a) => !/^data-|^xmlns/.test(a.name))
            .map((a) => [a.name, a.value]);
          return {
            cuerpo: document.body.innerHTML,
            html: attrs(html).filter(([n]) => n !== 'lang'),
            body: attrs(document.body),
            lang: html.getAttribute('lang') || '',
          };
        })()`
      );
      cuerpo = serializado.cuerpo;
      atributosHtml = serializado.html
        .filter(([nombre]) => nombre === 'class')
        .map(([nombre, valor]) => `${nombre}="${escaparHtml(valor)}"`)
        .join(' ');
      atributosBody = serializado.body
        .map(([nombre, valor]) => `${nombre}="${escaparHtml(valor)}"`)
        .join(' ');
      idiomaDocumento = serializado.lang || '';
    } finally {
      await cerrarPagina(navegador.cdp, targetId);
    }
  } finally {
    await navegador.cerrar();
  }

  const idioma = idiomaDocumento || brief.idioma;

  // CSS: se reúne lo que la referencia sirve y se reescribe para que no quede
  // ninguna URL de su dominio, ni fuente que no podamos entregar.
  const textos = resolverHojas(hojas, url, { registrar });
  const cssReunido = textos.join('\n\n');

  const usadasCss = [];
  let iFondo = 0;
  const tomarFoto = () => {
    const foto = fotos.resto[iFondo++ % fotos.resto.length];
    if (!foto) return null;
    if (!usadasCss.includes(foto.archivo)) usadasCss.push(foto.archivo);
    return foto.src;
  };

  const quitadoCss = [];
  const registrarCss = (motivo, detalle) => {
    quitadoCss.push({ motivo, ejemplo: String(detalle || '').slice(0, 100) });
  };
  const cssReescrito = reescribirCss(cssReunido, { tomarFoto, registrar: registrarCss });

  const html =
    `<!doctype html>\n<html lang="${escaparHtml(idioma)}"${atributosHtml ? ` ${atributosHtml}` : ''}>\n` +
    `<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escaparHtml(brief.seo.titulo)}</title>\n` +
    `<meta name="description" content="${escaparHtml(brief.seo.descripcion)}">\n` +
    `<link rel="stylesheet" href="css/estilo.css">\n` +
    `</head>\n<body${atributosBody ? ` ${atributosBody}` : ''}>${cuerpo}</body>\n</html>\n`;

  const fotosUsadas = [
    ...new Set([...(registro?.usadas || []), ...usadasCss]),
  ].filter((archivo) => plan.todas.some((f) => f.archivo === archivo));

  const escrito = escribirSalida({
    destino: carpetaSalida,
    html,
    css: `${cssReescrito}\n\n${CSS_PROPIO}${registro?.scroll?.atrapado ? CSS_SCROLL_SUELTO : ''}`,
    fotos: fotosUsadas,
    carpetaFotos,
  });

  // Medida de la réplica ya escrita: se abre desde el disco, con sus fotos, así
  // que lo que se mide es lo que el usuario va a ver.
  let medidasDespues = null;
  {
    const navegador2 = await lanzarNavegador();
    try {
      const { targetId, sessionId } = await abrirPagina(navegador2.cdp, { ancho, alto });
      try {
        await navegarYEsperar(navegador2.cdp, sessionId, pathToFileURL(escrito.index).href);
        await esperarDeVerdad(navegador2.cdp, sessionId);
        medidasDespues = await medir(navegador2.cdp, sessionId);
        if (captura) await capturaPantallaCompleta(navegador2.cdp, sessionId, captura, { ancho });
      } finally {
        await cerrarPagina(navegador2.cdp, targetId);
      }
    } finally {
      await navegador2.cerrar();
    }
  }

  const comparacion = {
    mismasSecciones: medidasAntes?.secciones.length === medidasDespues?.secciones.length,
    mismasColumnas:
      JSON.stringify(medidasAntes?.secciones.map((s) => s.columnas)) ===
      JSON.stringify(medidasDespues?.secciones.map((s) => s.columnas)),
    mismosHuecos: medidasAntes?.huecos === medidasDespues?.huecos,
  };

  const informe = {
    replicador: '1.0',
    referencia: { url, dominio: dominioDe(url) },
    brief: { id: brief.id, marca: brief.marca, archivo: path.basename(rutaBrief) },
    medidas: {
      antes: resumirMedidas(medidasAntes),
      despues: resumirMedidas(medidasDespues),
      comparacion,
    },
    sustituciones: registro?.conteo || {},
    limpieza: registro?.limpieza || null,
    recorte: registro?.recorte || null,
    imagenes: registro?.imagenes || [],
    scroll: registro?.scroll || null,
    fotos: escrito.fotos,
    css: {
      hojas: (hojas || []).length,
      bytes: escrito.archivos.find((a) => a.ruta === 'css/estilo.css')?.bytes || 0,
      quitado: quitadoCss,
    },
    quitado: registro?.quitado || [],
    salida: {
      directorio: escrito.directorio,
      huella: escrito.huella,
      archivos: escrito.archivos,
      index: sha256(html),
    },
  };

  fs.writeFileSync(
    path.join(escrito.directorio, 'informe.json'),
    `${JSON.stringify(informe, null, 2)}\n`,
    'utf8'
  );

  return { informe, escrito };
}

function dominioDe(url) {
  try {
    return new URL(url).hostname || '(local)';
  } catch {
    return '(local)';
  }
}

// --- CLI ---------------------------------------------------------------------

function leerArgumentos(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const pieza = argv[i];
    if (!pieza.startsWith('--')) continue;
    const clave = pieza.slice(2);
    const siguiente = argv[i + 1];
    if (!siguiente || siguiente.startsWith('--')) args[clave] = true;
    else {
      args[clave] = siguiente;
      i += 1;
    }
  }
  return args;
}

const esEjecutable = (() => {
  const entrada = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
  return import.meta.url === entrada;
})();

if (esEjecutable) {
  const args = leerArgumentos(process.argv.slice(2));
  if (!args.url || !args.brief || !args.fotos || !args.salida) {
    process.stderr.write(
      'uso: node replicar.mjs --url <url> --brief <brief.json> --fotos <carpeta> --salida <carpeta>\n'
    );
    process.exit(2);
  }
  try {
    const { informe } = await replicar({
      url: args.url,
      rutaBrief: args.brief,
      carpetaFotos: args.fotos,
      carpetaSalida: args.salida,
      ancho: args.ancho ? Number(args.ancho) : 1440,
      alto: args.alto ? Number(args.alto) : 900,
      captura: args.captura || null,
    });
    const m = informe.medidas;
    process.stdout.write(
      [
        `referencia ${informe.referencia.url}`,
        `secciones ${m.antes?.secciones} → ${m.despues?.secciones}`,
        `columnas ${JSON.stringify(m.antes?.columnas)} → ${JSON.stringify(m.despues?.columnas)}`,
        `huecos de imagen ${m.antes?.huecos} → ${m.despues?.huecos}`,
        `sustituciones ${JSON.stringify(informe.sustituciones)}`,
        `quitado ${informe.quitado.length + informe.css.quitado.length}`,
        `salida ${informe.salida.directorio} (huella ${informe.salida.huella.slice(0, 12)})`,
        '',
      ].join('\n')
    );
  } catch (error) {
    if (error instanceof ErrorDeBrief) {
      process.stderr.write(`brief inválido: ${error.message}\n`);
      process.exit(3);
    }
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exit(1);
  }
}

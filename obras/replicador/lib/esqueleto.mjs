// El esqueleto y su aplicación.
//
// Replicar una página tiene dos fases y aquí están separadas a propósito:
//
//   1. Captura (una vez por referencia, con Chromium). Se abre la página real,
//      se le quitan scripts, carruseles y lo que no se puede reproducir, y cada
//      texto y cada foto se cambia por un marcador. Lo que se guarda —el
//      esqueleto— es composición y CSS, sin una sola palabra del cliente.
//
//   2. Aplicación (sin navegador, todas las veces que haga falta). `aplicar`
//      rellena los marcadores con el brief y las fotos y escribe la página. Es
//      determinista: mismo esqueleto y mismo brief dan el mismo hash, byte a
//      byte. Por eso el editor puede recomponer al instante sin abrir Chromium.
//
// La sustitución en la fase 1 reutiliza `transformarEnPagina` con un brief falso
// cuyos valores SON los marcadores: si cada texto del brief es `@@rep:clave@@`,
// el mismo recorrido del DOM que sustituye por contenido deja marcadores en su
// sitio. No hay dos copias de la lógica de sustitución.

import fs from 'node:fs';
import path from 'node:path';
import {
  abrirPagina,
  cerrarPagina,
  evaluar,
  lanzarNavegador,
  navegarYEsperar,
} from '../../../calificador/lib/cdp.mjs';

import { normalizarBrief, planDeFotos } from './brief.mjs';
import {
  recolectarHojas,
  resolverHojas,
  reescribirCss,
  CSS_PROPIO,
  CSS_SCROLL_SUELTO,
} from './css.mjs';
import { transformarEnPagina } from './en-pagina.mjs';
import { medirEnPagina } from './medir-en-pagina.mjs';
import { escribirSalida, sha256 } from './salida.mjs';

export const VERSION_ESQUELETO = 1;

// Un marcador es `@@rep:clave@@`. Las claves son minúsculas, dígitos, dos puntos
// y guion: nada que el HTML tenga que escapar y nada que pueda venir de un texto
// del cliente.
export const MARCADOR = /@@rep:([a-z0-9:_.-]+)@@/g;

export const marca = (clave) => `@@rep:${clave}@@`;

const HASTA = (n) => Array.from({ length: n }, (_, i) => i);

// Suficientes para cualquier página del sector: 24 secciones, 64 ítems por
// sección, 64 enlaces de menú. `ciclo` recorre la lista con módulo, así que las
// claves que sobran no se usan nunca.
export function configEsqueleto() {
  const secciones = HASTA(24).map((k) => ({
    rotulo: marca(`sec:${k}:rotulo`),
    titulo: marca(`sec:${k}:titulo`),
    items: HASTA(64).map((j) => ({
      titulo: marca(`sec:${k}:punto:${j}:titulo`),
      texto: marca(`sec:${k}:punto:${j}:texto`),
    })),
    parrafos: HASTA(64).map((n) => marca(`sec:${k}:parrafo:${n}`)),
    etiquetas: HASTA(64).map((n) => marca(`sec:${k}:lista:${n}`)),
  }));

  return {
    marca: marca('marca'),
    titular: marca('titulo'),
    entradilla: marca('entradilla'),
    copyright: marca('copyright'),
    nav: HASTA(64).map((i) => marca(`nav:${i}`)),
    secciones,
    pools: {
      titulos: HASTA(256).map((i) => marca(`pool:titulos:${i}`)),
      parrafos: HASTA(256).map((i) => marca(`pool:parrafos:${i}`)),
      rotulos: HASTA(256).map((i) => marca(`pool:rotulos:${i}`)),
      acciones: HASTA(256).map((i) => marca(`pool:acciones:${i}`)),
      cifras: HASTA(256).map((i) => marca(`pool:cifras:${i}`)),
    },
    contacto: {
      telefono: marca('contacto:telefono'),
      telefonoEnlace: marca('href:telefono'),
      email: marca('contacto:email'),
      emailEnlace: marca('href:email'),
      direccion: marca('contacto:direccion'),
      horario: marca('contacto:horario'),
      maps: marca('href:maps'),
    },
    accion: { texto: marca('accion'), destino: '#consulta' },
    formulario: {
      html:
        '<form class="replicador-formulario" id="consulta" method="get" action="#consulta">' +
        `${marca('formulario')}</form>`,
      opciones: [],
    },
    fotos: {
      heroe: { archivo: 'portada', src: marca('foto:portada'), alt: marca('foto:alt:portada') },
      resto: HASTA(64).map((i) => ({
        archivo: `resto-${i}`,
        src: marca(`foto:resto:${i}`),
        alt: marca(`foto:alt:resto:${i}`),
      })),
    },
  };
}

const escaparHtml = (valor) =>
  String(valor == null ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function dominioDe(url) {
  try {
    return new URL(url).hostname || '(local)';
  } catch {
    return '(local)';
  }
}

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

function resumirMedidas(medidas) {
  if (!medidas) return null;
  return {
    titulo: medidas.titulo,
    secciones: medidas.secciones.length,
    columnas: medidas.secciones.map((s) => s.columnas),
    altos: medidas.secciones.map((s) => s.alto),
    orden: medidas.secciones.map((s) => s.orden),
    imagenes: medidas.secciones.map((s) => s.imagenes),
    huecos: medidas.huecos,
    altoDocumento: medidas.altoDocumento,
  };
}

// --- Fase 1: capturar el esqueleto ------------------------------------------

export async function capturarEsqueleto({
  url,
  destino,
  ancho = 1440,
  alto = 900,
  registrar = () => {},
}) {
  const cfg = configEsqueleto();
  const navegador = await lanzarNavegador();
  let registro = null;
  let cuerpo = '';
  let atributosHtml = '';
  let atributosBody = '';
  let hojas = [];
  let medidasAntes = null;

  try {
    const { targetId, sessionId } = await abrirPagina(navegador.cdp, { ancho, alto });
    try {
      await navegarYEsperar(navegador.cdp, sessionId, url);
      await esperarDeVerdad(navegador.cdp, sessionId);

      medidasAntes = await evaluar(navegador.cdp, sessionId, `(${medirEnPagina.toString()})()`);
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
          const attrs = (el) => Array.from(el.attributes)
            .filter((a) => !/^data-|^xmlns/.test(a.name))
            .map((a) => [a.name, a.value]);
          return {
            cuerpo: document.body.innerHTML,
            html: attrs(document.documentElement).filter(([n]) => n !== 'lang'),
            body: attrs(document.body),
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
    } finally {
      await cerrarPagina(navegador.cdp, targetId);
    }
  } finally {
    await navegador.cerrar();
  }

  // CSS de la referencia, con un marcador en cada imagen de fondo: qué foto cae
  // en cada hueco se decide al aplicar, no al capturar.
  const textos = resolverHojas(hojas, url, { registrar });
  const cssReunido = textos.join('\n\n');
  let iFondo = 0;
  const quitadoCss = [];
  const registrarCss = (motivo, detalle) =>
    quitadoCss.push({ motivo, ejemplo: String(detalle || '').slice(0, 100) });
  const cssMarcado = reescribirCss(cssReunido, {
    tomarFoto: () => marca(`foto:css:${iFondo++}`),
    registrar: registrarCss,
  });

  const plantilla =
    `<!doctype html>\n<html lang="${marca('idioma')}"${atributosHtml ? ` ${atributosHtml}` : ''}>\n` +
    `<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${marca('seo:titulo')}</title>\n` +
    `<meta name="description" content="${marca('seo:descripcion')}">\n` +
    `<link rel="stylesheet" href="css/estilo.css">\n` +
    `</head>\n<body${atributosBody ? ` ${atributosBody}` : ''}>${cuerpo}</body>\n</html>\n`;

  const escrito = escribirSalida({
    destino,
    html: plantilla,
    css: `${cssMarcado}\n\n${CSS_PROPIO}${registro?.scroll?.atrapado ? CSS_SCROLL_SUELTO : ''}`,
    fotos: [],
    carpetaFotos: null,
    nombreHtml: 'plantilla.html',
  });

  const huella = sha256(
    `${plantilla}\n${cssMarcado}\n${JSON.stringify(medidasAntes ? resumirMedidas(medidasAntes) : null)}`
  );

  const esqueleto = {
    esqueleto: VERSION_ESQUELETO,
    referencia: { url, dominio: dominioDe(url) },
    capturado_en: null,
    medidas: resumirMedidas(medidasAntes),
    plantilla: 'plantilla.html',
    estilos: 'css/estilo.css',
    huella,
    sustituciones: registro?.conteo || {},
    quitado: registro?.quitado || [],
    // Precios y compras que se quitaron, y bloques repetidos que se recortaron:
    // el esqueleto dice qué se limpió, no solo qué se sustituyó.
    limpieza: registro?.limpieza || null,
    recorte: registro?.recorte || null,
    scroll: registro?.scroll || null,
    css: { hojas: (hojas || []).length, quitado: quitadoCss },
    marcadores: contarMarcadores(plantilla, cssMarcado),
  };

  fs.writeFileSync(
    path.join(escrito.directorio, 'esqueleto.json'),
    `${JSON.stringify(esqueleto, null, 2)}\n`,
    'utf8'
  );

  return { directorio: escrito.directorio, esqueleto, escrito, plantilla, css: cssMarcado };
}

function contarMarcadores(...piezas) {
  const claves = new Set();
  for (const pieza of piezas) {
    for (const encontrado of String(pieza).matchAll(MARCADOR)) claves.add(encontrado[1]);
  }
  return claves.size;
}

// --- Fase 2: aplicar --------------------------------------------------------

const ciclo = (lista, i) => (Array.isArray(lista) && lista.length ? lista[i % lista.length] : '');

function cuerpoDelFormulario(brief) {
  const html = String(brief?.formulario?.html || '');
  const abierto = html.indexOf('>');
  const cierre = html.lastIndexOf('</form>');
  if (abierto === -1 || cierre === -1) return html;
  return html.slice(abierto + 1, cierre);
}

// El resolver es lo único que sabe qué texto es cada marcador. Devuelve texto
// plano; `formulario` es la excepción y se inserta como HTML.
function resolverDe(brief, plan, usadas) {
  const resto = plan.resto && plan.resto.length ? plan.resto : [plan.heroe];
  const fotoResto = (i) => {
    const foto = resto[i % resto.length];
    if (foto) usadas.add(foto);
    return foto ? `img/${foto.archivo}` : '';
  };
  const fotoHeroe = () => {
    usadas.add(plan.heroe);
    return `img/${plan.heroe.archivo}`;
  };

  return (clave) => {
    if (clave === 'titulo') return brief.titular;
    if (clave === 'entradilla') return brief.entradilla;
    if (clave === 'marca') return brief.marca;
    if (clave === 'accion') return brief.accion.texto;
    if (clave === 'idioma') return brief.idioma;
    if (clave === 'seo:titulo') return brief.seo.titulo;
    if (clave === 'seo:descripcion') return brief.seo.descripcion;
    if (clave === 'copyright') return [brief.marca, brief.contacto.ciudad].filter(Boolean).join(' · ');
    if (clave === 'formulario') return cuerpoDelFormulario(brief);
    if (clave === 'foto:portada') return fotoHeroe();
    if (clave === 'foto:alt:portada') return plan.heroe.alt || '';

    let m;
    if ((m = /^nav:(\d+)$/.exec(clave))) return ciclo(brief.nav, Number(m[1]));
    if ((m = /^pool:(titulos|parrafos|rotulos|acciones|cifras):(\d+)$/.exec(clave))) {
      return ciclo(brief.pools[m[1]], Number(m[2]));
    }
    if ((m = /^sec:(\d+):(titulo|rotulo)$/.exec(clave))) {
      const seccion = ciclo(brief.secciones, Number(m[1]));
      return seccion ? seccion[m[2]] : '';
    }
    if ((m = /^sec:(\d+):punto:(\d+):(titulo|texto)$/.exec(clave))) {
      const seccion = ciclo(brief.secciones, Number(m[1]));
      const punto = seccion ? ciclo(seccion.items, Number(m[2])) : null;
      return punto ? punto[m[3]] || '' : '';
    }
    if ((m = /^sec:(\d+):(parrafo|lista):(\d+)$/.exec(clave))) {
      const seccion = ciclo(brief.secciones, Number(m[1]));
      if (!seccion) return '';
      return ciclo(m[2] === 'parrafo' ? seccion.parrafos : seccion.etiquetas, Number(m[3]));
    }
    if ((m = /^contacto:(telefono|email|direccion|horario)$/.exec(clave))) return brief.contacto[m[1]] || '';
    if (clave === 'href:telefono') return brief.contacto.telefonoEnlace || '';
    if (clave === 'href:email') return brief.contacto.emailEnlace || '';
    if (clave === 'href:maps') return brief.contacto.maps || '';
    if ((m = /^foto:resto:(\d+)$/.exec(clave))) return fotoResto(Number(m[1]));
    if ((m = /^foto:alt:resto:(\d+)$/.exec(clave))) {
      const foto = resto[Number(m[1]) % resto.length];
      return foto ? foto.alt || '' : '';
    }
    if ((m = /^foto:css:(\d+)$/.exec(clave))) return fotoResto(Number(m[1]));
    return undefined;
  };
}

// Rellena los marcadores de un texto (HTML o CSS) y cuenta los que no conoce.
// `crudo` contiene las claves que se insertan sin escapar (solo el formulario).
function rellenar(texto, resolver, { crudo = new Set(), escapar, desconocidos = new Map() } = {}) {
  return String(texto).replace(MARCADOR, (completo, clave) => {
    const valor = resolver(clave);
    if (valor == null) {
      desconocidos.set(clave, (desconocidos.get(clave) || 0) + 1);
      return '';
    }
    return crudo.has(clave) ? String(valor) : escapar(valor);
  });
}

// `fotos` puede ser una carpeta, una lista de carpetas o un plan ya resuelto.
function planDe(fotos, brief) {
  if (fotos && typeof fotos === 'object' && fotos.heroe && Array.isArray(fotos.todas)) return fotos;
  return planDeFotos(brief, fotos);
}

export function aplicar(esqueleto, brief, fotos) {
  const dir = path.resolve(esqueleto);
  const plantilla = fs.readFileSync(path.join(dir, 'plantilla.html'), 'utf8');
  const cssPlantilla = fs.readFileSync(path.join(dir, 'css', 'estilo.css'), 'utf8');
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'esqueleto.json'), 'utf8'));

  const normalizado = brief && brief.secciones && brief.pools ? brief : normalizarBrief(brief);
  const plan = planDe(fotos, normalizado);
  const usadas = new Set();
  const resolver = resolverDe(normalizado, plan, usadas);

  const desconocidosHtml = new Map();
  const desconocidosCss = new Map();
  const html = rellenar(plantilla, resolver, {
    crudo: new Set(['formulario']),
    escapar: escaparHtml,
    desconocidos: desconocidosHtml,
  });
  // En CSS no se escapa: `url("…")` no lleva caracteres de HTML.
  const css = rellenar(cssPlantilla, resolver, { escapar: (v) => String(v), desconocidos: desconocidosCss });

  const fotosUsadas = [...usadas].map((f) => f.archivo);

  return {
    html,
    css,
    fotos: fotosUsadas,
    plan,
    esqueleto: meta,
    marcadores_desconocidos: {
      html: Object.fromEntries(desconocidosHtml),
      css: Object.fromEntries(desconocidosCss),
    },
    huella: sha256(`${html}\n${css}`),
  };
}

// Aplica y escribe la carpeta final: index.html, css/estilo.css, img/ y
// replica.json. No abre nada: ni red, ni navegador.
export function aplicarEnCarpeta({ esqueleto, brief, fotos, destino, rutaBrief = null }) {
  const normalizado = brief && brief.secciones && brief.pools ? brief : normalizarBrief(brief, { ruta: rutaBrief });
  const plan = planDe(fotos, normalizado);
  const aplicado = aplicar(esqueleto, normalizado, plan);

  const origenDe = (archivo) => {
    const foto = plan.todas.find((f) => f.archivo === archivo);
    return foto?.origen ? path.join(foto.origen, archivo) : null;
  };

  // El esqueleto puede vivir dentro de la carpeta que se escribe (el estudio lo
  // guarda en la propuesta): entonces no se borra al vaciar la salida.
  const relativo = path.relative(path.resolve(destino), path.resolve(esqueleto));
  const dentro = relativo && !relativo.startsWith('..') && !path.isAbsolute(relativo);
  const preservar = dentro ? [relativo.split(path.sep)[0]] : [];

  const escrito = escribirSalida({
    destino,
    html: aplicado.html,
    css: aplicado.css,
    fotos: aplicado.fotos,
    origenDe,
    preservar,
  });

  const replica = {
    origen: 'replica',
    esqueleto: {
      directorio: path.resolve(esqueleto),
      huella: aplicado.esqueleto?.huella || null,
      referencia_url: aplicado.esqueleto?.referencia?.url || null,
      dominio: aplicado.esqueleto?.referencia?.dominio || null,
    },
    brief: { id: normalizado.id, marca: normalizado.marca },
    fotos: escrito.fotos,
    marcadores_desconocidos: aplicado.marcadores_desconocidos,
    salida: { huella: escrito.huella, index: sha256(aplicado.html), archivos: escrito.archivos },
  };
  fs.writeFileSync(
    path.join(escrito.directorio, 'replica.json'),
    `${JSON.stringify(replica, null, 2)}\n`,
    'utf8'
  );

  return { ...escrito, replica, aplicado };
}

// --- utilidades de comprobación --------------------------------------------

export function textoPlano(html) {
  return String(html)
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export { sha256 };

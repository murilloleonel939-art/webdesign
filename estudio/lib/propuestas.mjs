// Las tres propuestas de una obra: qué se publica, cómo se ve la página de
// opciones y cómo se guarda lo que elige el cliente.
//
// El encargo produce tres prototipos, no uno. Se comparten el análisis, las
// fotos, el contenido y el kit; cambian la estructura y la paleta. El cliente
// entra en /obra/<slug>, ve las tres con su captura y elige; la elegida se
// sirve en /obra/<slug>/final.
//
// Todo esto es HTML de enlaces y formularios POST: nada de JavaScript.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { fraseDePaleta, NOMBRE_DE_TONO, ROL_DE_PROPUESTA, ROLES } from './paletas.mjs';
import { esc, leerJson, marcaDeTiempo } from './util.mjs';

// El orden en que el generador presenta las estructuras cuando no hay motivo
// para poner otra primero.
export const ESTRUCTURAS = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

// El nombre de la estructura en castellano, para la página de opciones. El
// nombre interno (`bloques-duros`) es un identificador, no una frase.
export const NOMBRE_ESTRUCTURA = {
  'editorial-asimetrica': 'editorial asimétrica',
  'banda-fotografica': 'banda fotográfica',
  'bloques-duros': 'bloques duros',
};

export const FRASE_ESTRUCTURA = {
  'editorial-asimetrica':
    'Columna de texto estrecha contra fotografía grande, filetes en vez de cajas y serif para los titulares: se lee como un texto, no como una ficha.',
  'banda-fotografica':
    'La foto ocupa la pantalla entera y el texto va montado encima; las secciones se separan con bandas de color llenas, no con filetes.',
  'bloques-duros':
    'Rejilla visible con reglas gruesas, tipografía condensada en caja alta y cero redondeo: se escanea en bloques, como una señalización.',
};

// La estructura que la regla del estudio recomienda va primera (`a`): el cliente
// ve primero lo que el análisis dice que mejor le sienta, y las otras dos al
// lado para comparar. Las paletas no dependen de la estructura: A es el kit tal
// cual, B la versión invertida y C la neutra, sea cual sea la estructura que
// cada una monte.
export function propuestasDe(recomendada, { tono = null } = {}) {
  const primera = ESTRUCTURAS.includes(recomendada) ? recomendada : ESTRUCTURAS[0];
  const orden = [primera, ...ESTRUCTURAS.filter((nombre) => nombre !== primera)];
  return orden.map((estructura, indice) => ({
    id: ROLES[indice],
    letra: ROLES[indice].toUpperCase(),
    estructura,
    rol: ROLES[indice],
    nombre_estructura: NOMBRE_ESTRUCTURA[estructura] || estructura,
    frase_estructura: FRASE_ESTRUCTURA[estructura] || '',
    rol: ROL_DE_PROPUESTA[ROLES[indice]],
    frase_paleta: fraseDePaleta(ROL_DE_PROPUESTA[ROLES[indice]], tono),
  }));
}

export const rutaDePropuesta = (slugObra, id) => `/obra/${encodeURIComponent(slugObra)}/${id}`;

export const rutaDeCaptura = (slugObra, id) => `/obra/${encodeURIComponent(slugObra)}/capturas/${id}.png`;

// La captura de la página real que se replicó. El calificador la deja en
// `/data/mediciones/capturas/<slug>.png` al medir la referencia; el trabajo la
// copia a la carpeta de la obra con este nombre para poder servirla junto a la
// de la propuesta. El nombre anterior a la comparación no existía: hasta ahora
// la página de opciones solo enseñaba la captura de la réplica.
export const NOMBRE_CAPTURA_REFERENCIA = (id) => `referencia-${id}.png`;

export const rutaDeCapturaDeReferencia = (id) => `capturas/${NOMBRE_CAPTURA_REFERENCIA(id)}`;

// Ancho y alto de un PNG, leídos de su cabecera (firma de 8 bytes + IHDR). Son
// 24 bytes: no hay que decodificar la imagen ni cargarla en memoria, y la
// captura del calificador es de página completa, así que su alto ES el alto del
// documento en píxeles. Devuelve null si el archivo no es un PNG legible.
export function dimensionesDePng(ruta) {
  if (!ruta) return null;
  let fd = null;
  try {
    fd = fs.openSync(ruta, 'r');
    const cabecera = Buffer.alloc(24);
    if (fs.readSync(fd, cabecera, 0, 24, 0) < 24) return null;
    if (cabecera.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
    if (cabecera.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
    const ancho = cabecera.readUInt32BE(16);
    const alto = cabecera.readUInt32BE(20);
    return ancho && alto ? { ancho, alto } : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Cerrado ya o sin descriptor: nada que hacer.
      }
    }
  }
}

// --- Elección del cliente --------------------------------------------------
//
// `eleccion.json` vive en la carpeta de la obra, al lado de las propuestas. Lleva
// la fecha y el sha del contenido elegido: si alguien recompone la obra después,
// el sha deja de coincidir y se sabe que lo elegido ya no es lo que se entregó.

export const NOMBRE_ELECCION = 'eleccion.json';

export const shaDeArchivo = (ruta) => {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(ruta)).digest('hex');
  } catch {
    return null;
  }
};

// El sha de una propuesta: su HTML y su hoja, que es lo que decide cómo se ve.
export function shaDePropuesta(directorio) {
  const hash = crypto.createHash('sha256');
  let algo = false;
  for (const relativa of [
    'index.html',
    path.join('css', 'estilos.css'),
    path.join('css', 'estilo.css'),
  ]) {
    try {
      hash.update(fs.readFileSync(path.join(directorio, relativa)));
      algo = true;
    } catch {
      // Si falta una de las dos, el sha cubre la que haya; si no hay ninguna,
      // no hay sha que dar.
    }
  }
  return algo ? hash.digest('hex') : null;
}

export function leerEleccion(cfg, slugObra) {
  const eleccion = leerJson(path.join(cfg.obras, slugObra, NOMBRE_ELECCION), null);
  return eleccion && ROLES.includes(eleccion.propuesta) ? eleccion : null;
}

export function guardarEleccion(cfg, slugObra, { propuesta, actualizada_en = marcaDeTiempo() } = {}) {
  if (!ROLES.includes(propuesta)) throw new Error(`propuesta inválida: ${propuesta}`);
  const directorio = path.join(cfg.obras, slugObra);
  const eleccion = {
    propuesta,
    fecha: actualizada_en,
    sha: shaDePropuesta(path.join(directorio, propuesta)),
  };
  fs.writeFileSync(path.join(directorio, NOMBRE_ELECCION), `${JSON.stringify(eleccion, null, 2)}\n`);
  return eleccion;
}

// --- Resumen del juicio de las tres ---------------------------------------

export const PESOS_EJES = { impacto: 0.3, promesa: 0.2, confianza: 0.3, contacto: 0.2 };

const unDecimal = (n) => Math.round(n * 10) / 10;

// Cuál sacó mejor nota comercial y por qué eje, con números. El eje no es el que
// más puntúa en abstracto: es donde la ganadora se separa más de la media de las
// otras dos, que es lo que de verdad la distingue.
export function resumenPropuestas(propuestas, { umbral = 6.5 } = {}) {
  const lista = Array.isArray(propuestas) ? propuestas : [];
  const conNota = lista.filter((p) => typeof p?.nota_comercial === 'number');
  if (!conNota.length) {
    return {
      umbral,
      mejor: null,
      eje: null,
      ninguna_apta: null,
      frase: 'Ninguna propuesta tiene nota comercial, así que no hay comparación: o no hubo captura o no hubo juez.',
    };
  }

  const ordenadas = [...conNota].sort((a, b) => b.nota_comercial - a.nota_comercial);
  const mejor = ordenadas[0];
  const otras = ordenadas.slice(1);
  const media = (nota) => (otras.length ? otras.reduce((total, p) => total + nota(p), 0) / otras.length : null);

  let eje = null;
  let ventaja = null;
  let ejeMedia = null;
  if (otras.length) {
    for (const nombre of Object.keys(PESOS_EJES)) {
      const valor = mejor.ejes?.[nombre];
      const promedio = media((p) => p.ejes?.[nombre]);
      if (typeof valor !== 'number' || typeof promedio !== 'number') continue;
      const diferencia = valor - promedio;
      if (ventaja === null || diferencia > ventaja) {
        eje = nombre;
        ventaja = diferencia;
        ejeMedia = promedio;
      }
    }
  }

  const aptas = conNota.filter((p) => p.nota_comercial >= umbral);
  const diferenciaMejor = Math.abs(mejor.nota_comercial - umbral);
  const partes = [`La propuesta ${mejor.letra} (${mejor.nombre_estructura || mejor.estructura}) saca la mejor nota comercial: ${unDecimal(mejor.nota_comercial)}/10`];

  if (otras.length) {
    const promedioOtras = unDecimal(media((p) => p.nota_comercial));
    partes[0] += `, contra ${promedioOtras}/10 de media de las otras dos`;
  }
  if (eje) {
    partes[0] += `, y sobre todo en ${eje} (${unDecimal(mejor.ejes[eje])} frente a ${unDecimal(ejeMedia)})`;
  }
  partes[0] += '.';

  if (!aptas.length) {
    partes.push(
      `Las tres quedan por debajo del umbral ${umbral} (la mejor, a ${unDecimal(diferenciaMejor)} de distancia): ninguna es apta todavía.`
    );
  } else if (aptas.length === conNota.length) {
    partes.push(`Las ${conNota.length} superan el umbral ${umbral} y se pueden entregar.`);
  } else {
    partes.push(
      `Superan el umbral ${umbral} ${aptas.length} de ${conNota.length}: ${aptas.map((p) => p.letra).join(', ')}.`
    );
  }

  return {
    umbral,
    mejor: { id: mejor.id, letra: mejor.letra, estructura: mejor.estructura, nota_comercial: mejor.nota_comercial },
    eje: eje ? { nombre: eje, valor: mejor.ejes[eje], media_otras: unDecimal(ejeMedia) } : null,
    ninguna_apta: !aptas.length,
    aptas: aptas.map((p) => p.letra),
    frase: partes.join(' '),
  };
}

// --- Página de opciones ----------------------------------------------------

const CSS_OPCIONES = `:root{--papel:#f6f1e7;--tinta:#17150f;--suave:#5b554a;--oxblood:#7a1f2b;--linea:#d9d1c1;--verde:#2f5d43}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--papel);color:var(--tinta);font:16px/1.6 "Archivo",-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:1080px;margin:0 auto;padding:48px 24px 96px}
header.cabecera{display:flex;align-items:baseline;justify-content:space-between;gap:16px;border-bottom:2px solid var(--tinta);padding-bottom:12px;margin-bottom:28px}
.marca{font:600 20px/1.1 "Newsreader",Georgia,serif}
.marca span{display:block;font:400 12px/1.4 "Archivo",sans-serif;color:var(--suave);letter-spacing:.14em;text-transform:uppercase;margin-top:6px}
h1{font:600 30px/1.2 "Newsreader",Georgia,serif;margin:0 0 8px}
.entrada{color:var(--suave);margin:0 0 28px;max-width:70ch}
.eleccion{margin:0 0 28px;padding:16px 18px;background:#fff;border:1px solid var(--linea);border-left:4px solid var(--verde);font-size:15px}
.eleccion a{color:var(--verde);font-weight:600}
.opciones{display:grid;grid-template-columns:1fr;gap:28px;margin:0;padding:0;list-style:none}
.opcion{display:flex;flex-direction:column;background:#fff;border:1px solid var(--linea)}
.opcion--elegida{border-color:var(--verde);border-width:2px}
.opcion__cabecera{padding:16px 16px 0;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.letra{display:inline-block;margin-right:8px;padding:2px 9px;background:var(--tinta);color:var(--papel);font:600 13px/1.5 "Archivo",sans-serif;letter-spacing:.08em}
.estructura{font:600 18px/1.3 "Newsreader",Georgia,serif}
/* La comparación: la referencia a la izquierda, la réplica a la derecha. Las dos
   capturas se tomaron al mismo ancho (1440), así que a la misma anchura de
   columna van a la misma escala y su alto crece en proporción: nada de recortar
   ni de forzar altura, que es lo que falsearía la comparación. Alineadas arriba. */
.comparacion{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;margin:16px 0 0;padding:16px;border-top:1px solid var(--linea);border-bottom:1px solid var(--linea);background:#efeadf}
.comparacion--sola{grid-template-columns:1fr}
.comparacion figure{margin:0;background:#fff;border:1px solid var(--linea)}
.comparacion img{display:block;width:100%;height:auto}
.comparacion figcaption{padding:8px 10px;font-size:12px;color:var(--suave);border-top:1px solid var(--linea);overflow-wrap:anywhere}
.comparacion__rotulo{display:block;color:var(--tinta);font-weight:600}
.comparacion__hueco{display:flex;align-items:center;justify-content:center;min-height:220px;padding:16px;background:#fff;border:1px dashed var(--linea);color:var(--suave);font-size:13px;text-align:center}
.comparacion__hueco p{margin:0}
.comparacion__datos{margin:0;padding:10px 16px 0;font-size:12px;color:var(--suave)}
.opcion__texto{padding:14px 16px 0;font-size:14px;margin:0}
.opcion__texto + .opcion__texto{color:var(--suave)}
.opcion__acciones{margin-top:auto;padding:16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.boton{display:inline-block;padding:11px 18px;background:var(--tinta);color:var(--papel);border:0;font:600 13px/1.2 "Archivo",sans-serif;letter-spacing:.04em;text-decoration:none;cursor:pointer}
.boton--linea{background:transparent;color:var(--tinta);border:1px solid var(--tinta)}
.boton:hover{background:var(--oxblood)}
.boton--linea:hover{background:var(--tinta);color:var(--papel)}
.opcion__acciones form{margin:0}
.elegida{font-size:13px;color:var(--verde);font-weight:600}
.pie{margin-top:40px;border-top:1px solid var(--linea);padding-top:14px;font-size:12px;color:var(--suave)}
.pie + .pie{margin-top:10px;border-top:0;padding-top:0}
.pie strong{color:var(--tinta)}
@media (max-width:820px){.comparacion{grid-template-columns:1fr}}`;

// Un PNG sin cabecera legible se dice, no se inventa un número.
const altoDe = (dimensiones) => (dimensiones ? `${dimensiones.ancho} × ${dimensiones.alto} px` : 'alto sin medir');

// Lo que el cliente lee de una propuesta, sin adjetivos: de qué página real es
// réplica, o que es plantilla y por qué. Nada de «moderna», «limpia» ni «con
// fuerza»: eso no se puede comprobar.
function origenDePropuesta(propuesta) {
  if (propuesta.origen === 'replica') {
    const dominio = propuesta.referencia_dominio || propuesta.referencia_url || 'la referencia';
    return {
      titulo: `Réplica de ${dominio}`,
      pie: `réplica de ${dominio}`,
      lineas: [`Misma composición que ${dominio}, con nuestro texto y nuestras fotos.`],
    };
  }
  const nombre = propuesta.nombre_estructura || propuesta.estructura || 'plantilla';
  const motivo = propuesta.motivo_origen ? ` porque ${propuesta.motivo_origen}` : '';
  return {
    titulo: `Plantilla ${nombre}`,
    pie: `plantilla ${propuesta.estructura || nombre}`,
    lineas: [`Plantilla nuestra${motivo}.`],
  };
}

// La captura que se sirve desde la carpeta de la obra, con su alto leído del
// archivo. Si el PNG no está, se devuelve null: la página enseña el hueco y
// sigue entera, que es lo que no puede romperse.
function capturaEn(directorio, relativa) {
  // La ruta viene del informe, que es nuestro; aun así no se deja salir de la
  // carpeta de la obra ni pintar una ruta absoluta en el `src`.
  if (!relativa || path.isAbsolute(relativa) || relativa.split(/[\\/]/).includes('..')) return null;
  const ruta = directorio ? path.join(directorio, relativa) : null;
  let hay = false;
  try {
    hay = Boolean(ruta) && fs.statSync(ruta).size > 0;
  } catch {
    hay = false;
  }
  return hay ? { src: relativa, dimensiones: dimensionesDePng(ruta) } : null;
}

function tarjeta(propuesta, { elegida, directorio }) {
  const id = propuesta.id;
  const ruta = `${id}/`;
  const esElegida = elegida === id;
  const origen = origenDePropuesta(propuesta);
  const esReplica = propuesta.origen === 'replica';
  const dominio = propuesta.referencia_dominio || propuesta.referencia_url || null;

  const replica = capturaEn(directorio, propuesta.captura || `capturas/${id}.png`);
  const referencia = esReplica
    ? capturaEn(directorio, propuesta.captura_referencia || rutaDeCapturaDeReferencia(id))
    : null;

  const ladoReplica = replica
    ? `<figure class="comparacion__lado">
        <img src="${esc(replica.src)}" alt="Captura de la propuesta ${esc(propuesta.letra)}, ${esc(origen.pie)}" loading="lazy" decoding="async">
        <figcaption><span class="comparacion__rotulo">Propuesta ${esc(propuesta.letra)}</span>${esc(
          propuesta.nombre_estructura || propuesta.estructura || ''
        )}</figcaption>
      </figure>`
    : `<div class="comparacion__hueco"><p>No hay captura de la propuesta ${esc(propuesta.letra)}.</p></div>`;

  let comparacion;
  let datos;
  if (!esReplica) {
    // Cayó a plantilla: no hay referencia que enseñar al lado. Se dice con esas
    // palabras y la captura de la propuesta va sola, sin inventar una pareja.
    comparacion = `<div class="comparacion comparacion--sola">
      ${ladoReplica}
    </div>`;
    const motivo = propuesta.motivo_origen ? ` porque ${propuesta.motivo_origen}` : '';
    datos = `<p class="comparacion__datos">Esta propuesta no salió de una referencia${esc(motivo)}.${
      replica ? ` Alto del documento: ${esc(altoDe(replica.dimensiones))}.` : ''
    }</p>`;
  } else if (!referencia) {
    // Réplica sin captura de la referencia en disco: hueco explicado, no página
    // rota.
    comparacion = `<div class="comparacion">
      <div class="comparacion__hueco"><p>No hay captura de la referencia${dominio ? ` ${esc(dominio)}` : ''}.</p></div>
      ${ladoReplica}
    </div>`;
    datos = `<p class="comparacion__datos">Referencia${dominio ? `: ${esc(dominio)}` : ''} sin captura.${
      replica ? ` Alto de la propuesta ${esc(propuesta.letra)}: ${esc(altoDe(replica.dimensiones))}.` : ''
    }</p>`;
  } else {
    comparacion = `<div class="comparacion">
      <figure class="comparacion__lado">
        <img src="${esc(referencia.src)}" alt="Captura de la página de referencia ${esc(dominio || 'replicada')}" loading="lazy" decoding="async">
        <figcaption><span class="comparacion__rotulo">Referencia${dominio ? ` · ${esc(dominio)}` : ''}</span>La página real que se replicó</figcaption>
      </figure>
      ${ladoReplica}
    </div>`;
    datos = `<p class="comparacion__datos">Referencia: ${esc(dominio || 'sin dominio')} · alto de la referencia ${esc(
      altoDe(referencia.dimensiones)
    )}${
      replica ? ` · alto de la propuesta ${esc(propuesta.letra)} ${esc(altoDe(replica.dimensiones))}` : ''
    }.</p>`;
  }

  return `<li class="opcion${esElegida ? ' opcion--elegida' : ''}">
      <div class="opcion__cabecera">
        <span class="letra">${esc(propuesta.letra)}</span><span class="estructura">${esc(origen.titulo)}</span>
      </div>
      ${comparacion}
      ${datos}
      ${origen.lineas.map((linea) => `<p class="opcion__texto">${esc(linea)}</p>`).join('\n      ')}
      <div class="opcion__acciones">
        <a class="boton boton--linea" href="${esc(ruta)}">Verla entera</a>
        ${
          esElegida
            ? `<span class="elegida">Elegida</span> <a class="boton" href="final">Ver la final</a>`
            : `<form method="post" action="elegir"><input type="hidden" name="propuesta" value="${esc(id)}"><button class="boton" type="submit">Elegir la ${esc(propuesta.letra)}</button></form>`
        }
      </div>
    </li>`;
}

const ETIQUETA_TONO = {
  sobrio: 'sobrio',
  con_fuerza: 'con fuerza',
  neutro: 'neutro',
};

export function paginaOpciones({
  slug,
  nombre,
  propuestas = [],
  eleccion = null,
  resumen = null,
  tono = null,
  datos = null,
  directorio = null,
}) {
  const elegida = eleccion?.propuesta || null;
  const aviso = elegida
    ? `<p class="eleccion">Elegiste la propuesta ${esc(elegida.toUpperCase())}${
        eleccion?.fecha ? ` el ${esc(String(eleccion.fecha).slice(0, 10))}` : ''
      }. <a href="final">Ver la página final</a> · <a href="editar">Editar textos y fotos</a> · las tres siguen disponibles aquí para comparar.</p>`
    : `<p class="eleccion">Ninguna propuesta está elegida todavía. Mira las tres y elige una: la elegida pasa a ser la página final de ${esc(
        nombre || 'la obra'
      )}.</p>`;
  const lineaTono =
    tono && ETIQUETA_TONO[tono]
      ? `<p class="pie">Tono aplicado: <strong>${esc(ETIQUETA_TONO[tono])}</strong> — ${esc(NOMBRE_DE_TONO[tono] || '')}. Las tres propuestas lo respetan.</p>`
      : '';
  const campos = Array.isArray(datos?.campos) ? datos.campos.filter((c) => typeof c === 'string' && c.trim()) : [];
  const lineaDatos = campos.length
    ? `<p class="pie"><strong>Datos de ejemplo</strong>, para reemplazar por los tuyos antes de publicar: ${esc(campos.join(', '))}.</p>`
    : datos
      ? '<p class="pie">Ningún dato de la página es de ejemplo: todo lo escribió el cliente.</p>'
      : '';
  return `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tres propuestas · ${esc(nombre || slug)}</title>
<style>${CSS_OPCIONES}</style>
</head>
<body>
<main>
  <header class="cabecera">
    <div class="marca">Estudio<span>opciones del encargo</span></div>
    <p class="marca">${esc(nombre || slug)}</p>
  </header>
  <h1>Tres propuestas para ${esc(nombre || slug)}</h1>
  <p class="entrada">Cada propuesta va al lado de la página real de la que sale, a la misma escala: a la izquierda la referencia, a la derecha la propuesta. Mismo contenido, mismas fotos, mismo análisis: cambia la composición y el color. Se puede elegir una, verla entera y volver aquí las veces que haga falta; si ninguna convence, se rehace el encargo.</p>
  ${aviso}
  <ul class="opciones">
    ${propuestas.map((p) => tarjeta(p, { elegida, directorio })).join('\n    ')}
  </ul>
  ${lineaTono}
  ${lineaDatos}
  ${resumen?.frase ? `<p class="pie">${esc(resumen.frase)}</p>` : ''}
  <p class="pie">Sin JavaScript: enlaces y formularios. Cada propuesta vive en su carpeta con su CSS y sus imágenes.</p>
</main>
</body>
</html>
`;
}

// El informe que se sirve lleva la elección al día. El archivo en disco es el
// informe de la publicación; `elegida` cambia cuando el cliente elige, así que se
// injerta al servir para que /informe.json no mienta.
export function informeConEleccion(informe, eleccion) {
  if (!informe || typeof informe !== 'object') return informe;
  const propuestas = Array.isArray(informe.propuestas) ? informe.propuestas : null;
  if (!propuestas) return informe;
  return {
    ...informe,
    elegida: eleccion?.propuesta || null,
    eleccion: eleccion
      ? { propuesta: eleccion.propuesta, fecha: eleccion.fecha || null, sha: eleccion.sha || null }
      : null,
  };
}

// La página de opciones, compuesta al servirla: así enseña la elección en cuanto
// existe, sin volver a generar nada y sin JavaScript. Devuelve null cuando la
// obra no tiene propuestas (una obra publicada antes de que existieran): en ese
// caso el servidor sirve su index.html de siempre.
export function paginaDeOpcionesDeObra({ cfg, slugObra }) {
  const informe = leerJson(path.join(cfg.obras, slugObra, 'informe.json'), null);
  if (!informe || !Array.isArray(informe.propuestas) || !informe.propuestas.length) return null;
  return paginaOpciones({
    slug: slugObra,
    nombre: informe.encargo?.negocio?.nombre || informe.brief?.negocio?.nombre || slugObra,
    propuestas: informe.propuestas,
    eleccion: leerEleccion(cfg, slugObra),
    resumen: informe.resumen_propuestas || null,
    tono: informe.tono?.valor || informe.tono || null,
    datos: informe.datos_de_ejemplo || null,
    // Las capturas se leen de la carpeta de la obra al componer: así el alto de
    // cada documento es el del PNG que se sirve, no un número guardado que puede
    // haber quedado viejo.
    directorio: path.join(cfg.obras, slugObra),
  });
}

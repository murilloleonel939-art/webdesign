// El editor del cliente: los textos y las fotos de su página, a mano y sin
// JavaScript.
//
// Lo que el dueño del producto pidió: «cuando él ya elige una debe permitir que el
// cliente comience a editar su página como él quiere: cambiar fotos, cambiar
// textos». Hasta aquí el cliente elegía una de las tres propuestas y ahí se
// acababa.
//
// Tres decisiones que sostienen todo lo demás:
//
//   1. El brief original NO se toca. Las ediciones viven en `ediciones.json` y se
//      aplican encima al componer, así que siempre se puede auditar qué cambió el
//      cliente y deshacerlo.
//   2. Se guarda solo lo que cambió, por ruta (`areas.0.titulo`), no la copia
//      entera del brief: un archivo de ediciones legible y comparable.
//   3. Recompone el generador de siempre, determinista y sin modelo. Esta pantalla
//      no sabe de HTML ni de CSS: escribe datos.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { componerObra } from './obra.mjs';
import { aplicarReplica, hayEsqueleto } from './replica.mjs';
import { paletasDe } from './paletas.mjs';
import { esc, leerJson, marcaDeTiempo } from './util.mjs';

export const NOMBRE_EDICIONES = 'ediciones.json';
export const NOMBRE_BRIEF = 'brief.json';

// La carpeta de imágenes de la obra. El generador copia de ahí lo que cada
// propuesta publica, y es donde se guardan las fotos que sube el cliente.
export const CARPETA_SUBIDAS = 'img';

// Las cinco secciones con foto que piden las tres estructuras del generador.
export const SECCIONES_FOTO = ['hero', 'familia', 'comercial', 'proceso', 'ciudad'];

export const ETIQUETA_SECCION = {
  hero: 'Portada',
  familia: 'Banda entre áreas',
  comercial: 'Área comercial',
  proceso: 'Proceso',
  ciudad: 'Ciudad / alcance',
};

// Ocho megas, como se pidió. Es el tope del archivo, no del formulario.
export const MAX_FOTO = 8 * 1024 * 1024;

// Los tres formatos aceptados, por los bytes de cabecera. Ni por la extensión ni
// por el Content-Type, que los pone quien sube el archivo.
export const IMAGENES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export class ErrorDeEdicion extends Error {
  constructor(mensaje, estado = 400) {
    super(mensaje);
    this.name = 'ErrorDeEdicion';
    this.estado = estado;
  }
}

// --- el archivo de ediciones ----------------------------------------------

const objeto = (valor) => (valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : {});

export function normalizarEdiciones(crudo) {
  const base = objeto(crudo);
  const campos = {};
  for (const [ruta, valor] of Object.entries(objeto(base.campos))) {
    if (typeof ruta !== 'string' || !ruta.trim()) continue;
    if (valor === null) campos[ruta] = null;
    else if (typeof valor === 'string' || typeof valor === 'number') campos[ruta] = String(valor);
  }
  const fotos = {};
  for (const [seccion, archivo] of Object.entries(objeto(base.fotos))) {
    if (!SECCIONES_FOTO.includes(seccion)) continue;
    if (typeof archivo === 'string' && archivo.trim()) fotos[seccion] = archivo.trim();
  }
  const subidas = (Array.isArray(base.subidas) ? base.subidas : [])
    .filter((s) => s && typeof s.archivo === 'string' && s.archivo.trim())
    .map((s) => ({
      archivo: s.archivo.trim(),
      tipo: typeof s.tipo === 'string' ? s.tipo : null,
      bytes: Number.isFinite(s.bytes) ? s.bytes : null,
      subida_en: typeof s.subida_en === 'string' ? s.subida_en : null,
    }));
  // El estado anterior de la última edición del chat, para poder deshacerla. No
  // se imprime en la página: es la huella de lo que había antes.
  const anterior =
    base.anterior && typeof base.anterior === 'object' && !Array.isArray(base.anterior)
      ? normalizarEdiciones({ campos: base.anterior.campos, fotos: base.anterior.fotos, subidas: base.anterior.subidas })
      : null;
  return {
    actualizado_en: typeof base.actualizado_en === 'string' ? base.actualizado_en : null,
    campos,
    fotos,
    subidas,
    ...(anterior ? { anterior: { campos: anterior.campos, fotos: anterior.fotos, subidas: anterior.subidas } } : {}),
  };
}

export function leerEdiciones(cfg, slugObra) {
  return normalizarEdiciones(leerJson(path.join(cfg.obras, slugObra, NOMBRE_EDICIONES), null));
}

export function guardarEdiciones(cfg, slugObra, ediciones) {
  const limpio = { ...normalizarEdiciones(ediciones), actualizado_en: marcaDeTiempo() };
  fs.writeFileSync(
    path.join(cfg.obras, slugObra, NOMBRE_EDICIONES),
    `${JSON.stringify(limpio, null, 2)}\n`
  );
  return limpio;
}

export const hayEdiciones = (ediciones) =>
  Boolean(
    ediciones &&
      (Object.keys(objeto(ediciones.campos)).length ||
        Object.keys(objeto(ediciones.fotos)).length ||
        (Array.isArray(ediciones.subidas) && ediciones.subidas.length))
  );

// --- aplicar las ediciones encima del brief --------------------------------

export const partesDeRuta = (ruta) => String(ruta ?? '').split('.').filter(Boolean);

const esIndice = (clave) => /^\d+$/.test(String(clave));

// Lee una ruta con puntos sin crear nada: `areas.0.puntos.1.texto`.
export function valorEn(raiz, ruta) {
  let actual = raiz;
  for (const parte of partesDeRuta(ruta)) {
    if (actual === null || actual === undefined) return undefined;
    actual = actual[parte];
  }
  return actual;
}

function borrarEn(raiz, ruta) {
  const partes = partesDeRuta(ruta);
  if (!partes.length) return;
  const padre = valorEn(raiz, partes.slice(0, -1).join('.'));
  if (padre === null || typeof padre !== 'object') return;
  const clave = partes[partes.length - 1];
  if (Array.isArray(padre) && esIndice(clave)) {
    const indice = Number(clave);
    if (indice >= 0 && indice < padre.length) padre.splice(indice, 1);
    return;
  }
  delete padre[clave];
}

function escribirEn(raiz, ruta, valor) {
  const partes = partesDeRuta(ruta);
  if (!partes.length) return;
  let actual = raiz;
  for (let i = 0; i < partes.length - 1; i += 1) {
    const clave = partes[i];
    const siguiente = partes[i + 1];
    const contenedor = actual[clave];
    if (contenedor === null || typeof contenedor !== 'object') {
      actual[clave] = esIndice(siguiente) ? [] : {};
    }
    actual = actual[clave];
  }
  const ultima = partes[partes.length - 1];
  if (Array.isArray(actual) && esIndice(ultima)) {
    actual[Number(ultima)] = valor;
    return;
  }
  actual[ultima] = valor;
}

// Las entradas de lista que se quedan sin lo que las hace ser lo que son dejan
// de imprimirse: la estructura envuelve cada una en un <li>, y un <li> vacío es
// un hueco en la página. Un testimonio sin texto no es un testimonio; un paso o
// un punto aguantan con el título o con el texto, pero no sin ninguno de los dos.
// `origen` no cuenta: no se imprime.
const CAMPOS_DE_LISTA = {
  testimonios: ['texto'],
  puntos: ['titulo', 'texto'],
  pasos: ['titulo', 'texto'],
};
const LISTAS_PODABLES = new Set(Object.keys(CAMPOS_DE_LISTA));
const sinTexto = (valor) =>
  valor === null ||
  valor === undefined ||
  (typeof valor === 'string' && !valor.trim()) ||
  (Array.isArray(valor) && !valor.length);

function podar(raiz) {
  if (!raiz || typeof raiz !== 'object') return;
  for (const [clave, valor] of Object.entries(raiz)) {
    if (Array.isArray(valor)) {
      for (let i = valor.length - 1; i >= 0; i -= 1) {
        const entrada = valor[i];
        if (entrada === null || entrada === undefined) {
          valor.splice(i, 1);
          continue;
        }
        if (entrada && typeof entrada === 'object') {
          podar(entrada);
          if (LISTAS_PODABLES.has(clave)) {
            const propios = CAMPOS_DE_LISTA[clave];
            if (propios.every((campo) => sinTexto(entrada[campo]))) valor.splice(i, 1);
          }
        }
      }
      if (!valor.length) delete raiz[clave];
      continue;
    }
    if (valor && typeof valor === 'object') {
      podar(valor);
      if (!Object.keys(valor).length) delete raiz[clave];
    }
  }
}

// Aplica las ediciones sobre una copia del brief. El original no se modifica
// nunca: es el que se audita.
export function aplicarEdiciones(brief, ediciones = null) {
  if (!brief || typeof brief !== 'object') return brief;
  const copia = structuredClone(brief);
  const limpio = normalizarEdiciones(ediciones);

  // Primero los valores, después las bajas: quitar de una lista corre los
  // índices, y hay que hacerlo de atrás adelante para no mover lo que falta.
  const bajas = [];
  for (const [ruta, valor] of Object.entries(limpio.campos)) {
    if (valor === null || !String(valor).trim()) {
      bajas.push(ruta);
      continue;
    }
    escribirEn(copia, ruta, valor);
  }
  bajas.sort((a, b) => {
    const ia = Number(partesDeRuta(a).slice(-1)[0]);
    const ib = Number(partesDeRuta(b).slice(-1)[0]);
    if (Number.isFinite(ia) && Number.isFinite(ib) && ia !== ib) return ib - ia;
    return 0;
  });
  for (const ruta of bajas) borrarEn(copia, ruta);

  aplicarFotos(copia, limpio.fotos);
  derivarContacto(copia, limpio.campos);
  podar(copia);
  return copia;
}

const soloDigitos = (valor) => String(valor ?? '').replace(/\D+/g, '');

// El brief guarda, además del número, cómo se lee y el enlace del que cuelga el
// botón. Si el cliente cambia el teléfono y no se recalculan, la página seguiría
// enseñando el viejo. El dato editado pasa a ser «dicho»: lo escribió él.
function derivarContacto(brief, campos) {
  const contacto = brief?.contacto;
  if (!contacto || typeof contacto !== 'object') return;
  const tocado = (ruta) => Object.prototype.hasOwnProperty.call(objeto(campos), ruta);
  const origen = objeto(contacto.origen);

  if (tocado('contacto.telefono')) {
    const escrito = typeof contacto.telefono === 'string' ? contacto.telefono.trim() : '';
    const digitos = soloDigitos(escrito);
    if (escrito && digitos.length >= 7) {
      contacto.telefono = escrito;
      contacto.telefono_visible = escrito;
      contacto.telefono_enlace = `+${digitos}`;
      origen.telefono = 'dicho';
    } else {
      delete contacto.telefono_visible;
      delete contacto.telefono_enlace;
      origen.telefono = 'inventado';
    }
  }

  if (tocado('contacto.whatsapp')) {
    const escrito = typeof contacto.whatsapp === 'string' ? contacto.whatsapp.trim() : '';
    const digitos = soloDigitos(escrito);
    if (escrito && digitos.length >= 7) {
      contacto.whatsapp = digitos;
      contacto.whatsapp_visible = escrito;
      contacto.whatsapp_enlace = `https://wa.me/${digitos}`;
      origen.whatsapp = 'dicho';
    } else {
      delete contacto.whatsapp_visible;
      delete contacto.whatsapp_enlace;
      origen.whatsapp = 'inventado';
    }
  }

  if (tocado('contacto.email')) origen.email = 'dicho';
  if (tocado('contacto.direccion')) origen.direccion = 'dicho';
  if (Object.keys(origen).length) contacto.origen = origen;
}

// Las fotos del brief, sección por sección.
export function mapaDeFotos(brief) {
  const mapa = new Map();
  for (const foto of Array.isArray(brief?.fotos) ? brief.fotos : []) {
    if (!foto || typeof foto.archivo !== 'string') continue;
    if (!mapa.has(foto.seccion)) mapa.set(foto.seccion, foto.archivo);
  }
  return mapa;
}

// Reasignar una foto mueve la que estaba. Si se pone la foto de la banda en la
// portada, la de la portada pasa a la banda: ninguna sección se queda sin foto y
// ninguna foto se pierde por el camino.
function aplicarFotos(brief, asignaciones) {
  if (!brief || typeof brief !== 'object') return;
  const claves = Object.keys(objeto(asignaciones));
  if (!claves.length) return;
  if (!Array.isArray(brief.fotos)) brief.fotos = [];
  const fotos = brief.fotos;

  for (const seccion of claves) {
    const archivo = asignaciones[seccion];
    const desplazada = fotos.find((f) => f && f.seccion === seccion && f.archivo !== archivo) || null;
    const elegida = fotos.find((f) => f && f.archivo === archivo);

    if (!elegida) {
      // Una foto que acaba de subir el cliente no estaba en el brief: entra con
      // la sección pedida y la que ocupaba esa sección se queda sin sitio fijo.
      fotos.push({ archivo, seccion, alt: 'Foto subida por el cliente', etiquetas: [] });
      if (desplazada) desplazada.seccion = null;
      continue;
    }
    const anterior = elegida.seccion;
    if (anterior === seccion) continue;
    elegida.seccion = seccion;
    // Si ya había una foto en esa sección, las dos se cambian de sitio: ninguna
    // sección se queda sin foto y ninguna foto se pierde.
    if (desplazada) desplazada.seccion = anterior || null;
  }
}

// --- los campos del formulario --------------------------------------------

// La lista cerrada de lo que el cliente puede editar. Todo lo que no esté aquí se
// rechaza: ni una ruta inventada del formulario puede escribir fuera del brief.
export function camposDeFormulario(brief) {
  const campos = [];
  const sumar = (ruta, etiqueta, { tipo = 'texto', obligatorio = false, grupo = 'negocio' } = {}) => {
    campos.push({ ruta, etiqueta, tipo, obligatorio, grupo });
  };

  sumar('negocio.nombre', 'Nombre del negocio', { obligatorio: true });
  sumar('propuesta.titular', 'Titular de la portada', { obligatorio: true, grupo: 'portada' });
  sumar('propuesta.entradilla', 'Entradilla', { tipo: 'parrafo', grupo: 'portada' });
  sumar('contacto.telefono', 'Teléfono', { grupo: 'contacto' });
  sumar('contacto.whatsapp', 'WhatsApp (solo dígitos con indicativo)', { grupo: 'contacto' });
  sumar('contacto.email', 'Correo', { grupo: 'contacto' });
  sumar('contacto.direccion', 'Dirección', { grupo: 'contacto' });
  sumar('contacto.horario', 'Horario', { grupo: 'contacto' });

  const areas = Array.isArray(brief?.areas) ? brief.areas : [];
  areas.forEach((area, i) => {
    const nombre = area?.titulo || area?.id || `área ${i + 1}`;
    sumar(`areas.${i}.titulo`, `Título del área ${i + 1}`, { grupo: `area:${i}` });
    sumar(`areas.${i}.problema`, `Problema del área ${i + 1}`, { tipo: 'parrafo', grupo: `area:${i}` });
    const puntos = Array.isArray(area?.puntos) ? area.puntos : [];
    puntos.forEach((punto, j) => {
      sumar(`areas.${i}.puntos.${j}.titulo`, `Punto ${j + 1} de «${nombre}» — título`, { grupo: `area:${i}` });
      sumar(`areas.${i}.puntos.${j}.texto`, `Punto ${j + 1} de «${nombre}» — texto`, {
        tipo: 'parrafo',
        grupo: `area:${i}`,
      });
    });
  });

  const pasos = Array.isArray(brief?.proceso?.pasos) ? brief.proceso.pasos : [];
  pasos.forEach((paso, i) => {
    sumar(`proceso.pasos.${i}.titulo`, `Paso ${i + 1} — título`, { grupo: 'proceso' });
    sumar(`proceso.pasos.${i}.texto`, `Paso ${i + 1} — texto`, { tipo: 'parrafo', grupo: 'proceso' });
  });

  const testimonios = Array.isArray(brief?.testimonios) ? brief.testimonios : [];
  testimonios.forEach((testimonio, i) => {
    sumar(`testimonios.${i}.texto`, `Testimonio ${i + 1} — texto`, { tipo: 'parrafo', grupo: 'testimonios' });
    sumar(`testimonios.${i}.autor`, `Testimonio ${i + 1} — autor`, { grupo: 'testimonios' });
    sumar(`testimonios.${i}.detalle`, `Testimonio ${i + 1} — detalle`, { grupo: 'testimonios' });
  });

  return campos;
}

// El valor que el formulario enseña: el del brief ya con las ediciones puestas.
export const valorVisible = (brief, ruta) => {
  const valor = valorEn(brief, ruta);
  return typeof valor === 'string' ? valor : valor === null || valor === undefined ? '' : String(valor);
};

// --- fotos: cabecera, subida y deduplicado ---------------------------------

const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// El formato se decide por los primeros bytes. Una extensión mentida no cambia
// lo que hay dentro del archivo.
export function tipoDeImagen(datos) {
  if (!Buffer.isBuffer(datos) || datos.length < 12) return null;
  if (datos[0] === 0xff && datos[1] === 0xd8 && datos[2] === 0xff) return { ext: 'jpg', tipo: IMAGENES.jpg };
  if (datos.subarray(0, 8).equals(FIRMA_PNG)) return { ext: 'png', tipo: IMAGENES.png };
  if (datos.subarray(0, 4).toString('ascii') === 'RIFF' && datos.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', tipo: IMAGENES.webp };
  }
  return null;
}

// El nombre sale del contenido: subir dos veces la misma foto no duplica nada.
export function guardarFotoSubida({ cfg, slugObra, datos, nombreOriginal = null }) {
  if (!Buffer.isBuffer(datos) || !datos.length) {
    throw new ErrorDeEdicion('El archivo llegó vacío: no hay foto que guardar.');
  }
  if (datos.length > MAX_FOTO) {
    throw new ErrorDeEdicion(
      `La foto pesa ${(datos.length / (1024 * 1024)).toFixed(1)} MB y el tope es ${MAX_FOTO / (1024 * 1024)} MB.`,
      413
    );
  }
  const formato = tipoDeImagen(datos);
  if (!formato) {
    throw new ErrorDeEdicion(
      `«${nombreOriginal || 'el archivo'}» no es una imagen que se pueda publicar: solo JPEG, PNG o WebP, ` +
        'comprobados por sus primeros bytes y no por la extensión.'
    );
  }
  const hash = crypto.createHash('sha256').update(datos).digest('hex');
  const archivo = `${hash.slice(0, 32)}.${formato.ext}`;
  const carpeta = path.join(cfg.obras, slugObra, CARPETA_SUBIDAS);
  fs.mkdirSync(carpeta, { recursive: true });
  const destino = path.join(carpeta, archivo);
  const yaEstaba = fs.existsSync(destino);
  if (!yaEstaba) fs.writeFileSync(destino, datos);
  return { archivo, tipo: formato.tipo, bytes: datos.length, ya_estaba: yaEstaba };
}

// Las fotos que esta obra puede poner en una sección: las del brief y las que el
// cliente subió. Ninguna otra.
export function fotosDeObra(brief, ediciones = null) {
  const fotos = [];
  for (const foto of Array.isArray(brief?.fotos) ? brief.fotos : []) {
    if (!foto || typeof foto.archivo !== 'string') continue;
    fotos.push({
      archivo: foto.archivo,
      seccion: foto.seccion || null,
      alt: foto.alt || '',
      subida: false,
    });
  }
  const vistas = new Set(fotos.map((f) => f.archivo));
  for (const subida of normalizarEdiciones(ediciones).subidas) {
    if (vistas.has(subida.archivo)) continue;
    vistas.add(subida.archivo);
    fotos.push({ archivo: subida.archivo, seccion: null, alt: 'Foto subida por el cliente', subida: true });
  }
  return fotos;
}

// --- del formulario a ediciones.json --------------------------------------

const textosIguales = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

function valorEfectivo(brief, ediciones, ruta) {
  const valor = Object.prototype.hasOwnProperty.call(ediciones.campos, ruta)
    ? ediciones.campos[ruta]
    : valorEn(brief, ruta);
  return valor === null || valor === undefined ? '' : String(valor);
}

// Toma lo que llegó del formulario y devuelve las ediciones nuevas. No escribe
// nada: el servidor decide si hay algo que guardar.
//
// `guardarFoto` es la función que escribe el archivo (inyectable para probar sin
// disco) y devuelve `{ archivo }`.
export function editarDesdeFormulario({ brief, ediciones = null, campos = {}, archivos = [], guardarFoto = null }) {
  const actual = normalizarEdiciones(ediciones);
  const nuevo = { actualizado_en: actual.actualizado_en, campos: { ...actual.campos }, fotos: { ...actual.fotos }, subidas: [...actual.subidas] };

  // 1) ninguna ruta fuera de la lista cerrada
  const permitidos = new Set(camposDeFormulario(aplicarEdiciones(brief, actual)).map((c) => c.ruta));
  for (const nombre of Object.keys(campos)) {
    if (nombre.startsWith('foto.') || nombre.startsWith('subir.')) {
      const seccion = nombre.slice(nombre.indexOf('.') + 1);
      if (!SECCIONES_FOTO.includes(seccion)) {
        throw new ErrorDeEdicion(`La sección «${seccion}» no existe: las que tienen foto son ${SECCIONES_FOTO.join(', ')}.`);
      }
      continue;
    }
    if (!permitidos.has(nombre)) {
      throw new ErrorDeEdicion(`El campo «${nombre}» no se puede editar desde aquí.`);
    }
  }
  for (const archivo of archivos) {
    const nombre = String(archivo?.campo || '');
    if (!nombre.startsWith('subir.')) {
      throw new ErrorDeEdicion(`El archivo llegó en un campo que no es de subida («${nombre}»).`);
    }
    const seccion = nombre.slice('subir.'.length);
    if (!SECCIONES_FOTO.includes(seccion)) {
      throw new ErrorDeEdicion(`La sección «${seccion}» no existe: las que tienen foto son ${SECCIONES_FOTO.join(', ')}.`);
    }
  }

  // 2) los textos: solo lo que de verdad cambió
  for (const campo of camposDeFormulario(aplicarEdiciones(brief, actual))) {
    if (!Object.prototype.hasOwnProperty.call(campos, campo.ruta)) continue;
    const enviado = String(campos[campo.ruta] ?? '').trim();
    if (textosIguales(enviado, valorEn(brief, campo.ruta))) delete nuevo.campos[campo.ruta];
    else nuevo.campos[campo.ruta] = enviado || null;
  }
  // 3) los obligatorios, al final y sobre el valor efectivo
  for (const campo of camposDeFormulario(aplicarEdiciones(brief, actual))) {
    if (!campo.obligatorio) continue;
    if (valorEfectivo(brief, nuevo, campo.ruta).trim()) continue;
    throw new ErrorDeEdicion(`«${campo.etiqueta}» no puede quedar vacío: es lo primero que se lee en la página.`);
  }
  if (!valorEfectivo(brief, nuevo, 'negocio.nombre').trim() || !valorEfectivo(brief, nuevo, 'propuesta.titular').trim()) {
    throw new ErrorDeEdicion('El nombre del negocio y el titular de la portada no pueden quedar vacíos.');
  }

  // 4) las fotos
  const originales = mapaDeFotos(brief);
  const disponibles = new Set(fotosDeObra(brief, nuevo).map((f) => f.archivo));
  const actuales = mapaDeFotos(aplicarEdiciones(brief, nuevo));

  for (const seccion of SECCIONES_FOTO) {
    let elegida = Object.prototype.hasOwnProperty.call(campos, `foto.${seccion}`)
      ? String(campos[`foto.${seccion}`] ?? '').trim()
      : null;

    const subida = archivos.find(
      (a) => a?.campo === `subir.${seccion}` && a?.datos?.length && String(a?.nombre || '').trim()
    );
    if (subida) {
      if (typeof guardarFoto !== 'function') throw new ErrorDeEdicion('No hay dónde guardar la foto que subiste.');
      const guardada = guardarFoto({ datos: subida.datos, nombreOriginal: subida.nombre, seccion });
      elegida = guardada.archivo;
      disponibles.add(guardada.archivo);
      if (!nuevo.subidas.some((s) => s.archivo === guardada.archivo)) {
        nuevo.subidas.push({
          archivo: guardada.archivo,
          tipo: guardada.tipo ?? null,
          bytes: guardada.bytes ?? null,
          subida_en: marcaDeTiempo(),
        });
      }
    }

    if (!elegida) elegida = actuales.get(seccion) || null;
    if (!elegida) continue;
    if (!disponibles.has(elegida)) {
      throw new ErrorDeEdicion(`La foto «${elegida}» no está en esta obra.`);
    }
    if (elegida === (originales.get(seccion) || null)) delete nuevo.fotos[seccion];
    else nuevo.fotos[seccion] = elegida;
  }

  // Se quitan las asignaciones que ya no dicen nada: `ediciones.json` refleja
  // solo lo que cambia la página. Las fotos subidas se quedan en la lista aunque
  // hoy no estén puestas: el cliente las subió y tiene que poder volver a
  // ponerlas en cualquier sección.
  for (const [seccion, archivo] of Object.entries(nuevo.fotos)) {
    if (archivo === (originales.get(seccion) || null)) delete nuevo.fotos[seccion];
  }

  return { ediciones: nuevo, brief: aplicarEdiciones(brief, nuevo) };
}

// --- recomponer las tres propuestas ---------------------------------------

// Vuelve a componer las tres propuestas con el generador de siempre, sobre el
// brief original con las ediciones encima. La elegida se sirve desde su propia
// carpeta, así que queda al día sin tocar nada más.
export async function recomponerObra({ cfg, slugObra, capturar = null }) {
  const directorio = path.join(cfg.obras, slugObra);
  const informe = leerJson(path.join(directorio, 'informe.json'), null);
  const briefOriginal = leerJson(path.join(directorio, NOMBRE_BRIEF), null);
  if (!briefOriginal) throw new ErrorDeEdicion(`La obra "${slugObra}" no tiene brief.json: no hay nada que editar.`, 404);
  if (!Array.isArray(informe?.propuestas) || !informe.propuestas.length) {
    throw new ErrorDeEdicion(`La obra "${slugObra}" no tiene propuestas: es anterior al editor.`, 404);
  }

  const ediciones = leerEdiciones(cfg, slugObra);
  const brief = aplicarEdiciones(briefOriginal, ediciones);
  const kit = informe.kit_diseno || null;
  const tono = informe.tono?.valor && informe.tono.valor !== 'neutro' ? informe.tono.valor : null;
  const paletas = paletasDe(kit, { tono });
  const carpetas = [path.join(directorio, CARPETA_SUBIDAS), cfg.biblioteca];

  const compuestas = [];
  for (const propuesta of informe.propuestas) {
    if (!propuesta || !ROLES_VALIDOS.has(propuesta.id)) continue;
    const destino = path.join(directorio, propuesta.id);
    // Una propuesta replicada se vuelve a rellenar desde su esqueleto: misma
    // composición, texto y fotos nuevas, sin abrir Chromium. La plantilla sigue
    // usándose para las propuestas que se publicaron con ella.
    const esReplica = propuesta.origen === 'replica' && hayEsqueleto(destino) && Boolean(cfg.replicador);
    const compuesta = esReplica
      ? await aplicarReplica({ cfg, destino, brief, carpetas })
      : await componerObra({
          brief,
          estructura: propuesta.estructura,
          destino,
          cfg,
          kit,
          paleta: paletas[propuesta.id] || null,
          carpetas,
        });
    compuestas.push({ id: propuesta.id, ...compuesta, origen: esReplica ? 'replica' : 'plantilla' });
  }

  // Las capturas de la página de opciones, si el estudio ya sabe capturarlas. Un
  // fallo de Chromium no puede tumbar una edición: se deja la captura anterior.
  const capturas = [];
  if (typeof capturar === 'function') {
    for (const propuesta of compuestas) {
      try {
        await capturar({ directorio, slug: slugObra, puerto: cfg.puerto, propuesta: propuesta.id });
        capturas.push({ propuesta: propuesta.id, ok: true });
      } catch (error) {
        capturas.push({ propuesta: propuesta.id, ok: false, error: error?.message || String(error) });
      }
    }
  }

  // El informe sigue siendo el de la publicación; se le añade qué cambió el
  // cliente para que quede la traza.
  if (informe && typeof informe === 'object') {
    const actualizado = {
      ...informe,
      ediciones: {
        actualizado_en: ediciones.actualizado_en,
        campos: ediciones.campos,
        fotos: ediciones.fotos,
        subidas: ediciones.subidas.map((s) => ({ archivo: s.archivo, tipo: s.tipo, bytes: s.bytes })),
      },
      recompuesto_en: marcaDeTiempo(),
    };
    fs.writeFileSync(path.join(directorio, 'informe.json'), `${JSON.stringify(actualizado, null, 2)}\n`);
  }

  return { brief, ediciones, propuestas: compuestas, capturas };
}

const ROLES_VALIDOS = new Set(['a', 'b', 'c']);

// --- la pantalla -----------------------------------------------------------

const CSS = `:root{--papel:#f6f1e7;--tinta:#17150f;--suave:#5b554a;--oxblood:#7a1f2b;--linea:#d9d1c1;--verde:#2f5d43}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--papel);color:var(--tinta);font:16px/1.6 "Archivo",-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:900px;margin:0 auto;padding:48px 24px 96px}
header.cabecera{display:flex;align-items:baseline;justify-content:space-between;gap:16px;border-bottom:2px solid var(--tinta);padding-bottom:12px;margin-bottom:24px}
.marca{font:600 20px/1.1 "Newsreader",Georgia,serif}
.marca span{display:block;font:400 12px/1.4 "Archivo",sans-serif;color:var(--suave);letter-spacing:.14em;text-transform:uppercase;margin-top:6px}
h1{font:600 30px/1.2 "Newsreader",Georgia,serif;margin:0 0 8px}
.entrada{color:var(--suave);margin:0 0 24px;max-width:70ch}
.aviso{margin:0 0 24px;padding:14px 16px;border:1px solid var(--linea);border-left:4px solid var(--verde);background:#fff;font-size:15px}
.aviso--error{border-left-color:var(--oxblood)}
.aviso--chat{border-left-color:var(--verde)}
.chat{display:grid;gap:10px;margin:0 0 28px;padding:20px;border:1px solid var(--linea);background:#fff}
.chat label{display:block;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--suave)}
.chat textarea{width:100%;padding:11px 12px;border:1px solid var(--linea);background:var(--papel);color:var(--tinta);font:inherit;font-size:15px}
.chat .pista{font-size:12px;color:var(--suave)}
fieldset{margin:0 0 28px;padding:20px;border:1px solid var(--linea);background:#fff}
legend{font:600 17px/1.3 "Newsreader",Georgia,serif;padding:0 8px}
.campo{margin:0 0 18px}
.campo:last-child{margin-bottom:0}
.campo label{display:block;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--suave);margin-bottom:6px}
.campo input[type=text],.campo textarea{width:100%;padding:11px 12px;border:1px solid var(--linea);background:var(--papel);color:var(--tinta);font:inherit;font-size:15px}
.campo textarea{min-height:92px;resize:vertical}
.campo input[type=file]{font-size:14px}
.campo .pista{display:block;margin-top:6px;font-size:12px;color:var(--suave)}
.fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px;margin:0 0 18px;padding:0;list-style:none}
.foto{display:block;border:1px solid var(--linea);background:var(--papel);padding:8px;font-size:12px;cursor:pointer}
.foto img{display:block;width:100%;height:96px;object-fit:cover;background:#e7e0d2;margin-bottom:6px}
.foto input{margin-right:6px}
.foto--puesta{border-color:var(--verde);border-width:2px}
.foto b{display:block;font-weight:600;word-break:break-all}
.foto span{color:var(--suave)}
.actual{display:flex;gap:12px;align-items:center;margin:0 0 14px;font-size:13px;color:var(--suave)}
.actual img{width:120px;height:80px;object-fit:cover;border:1px solid var(--linea);background:#e7e0d2}
.acciones{background:var(--papel);border-top:1px solid var(--linea);padding:16px 0;display:flex;gap:12px;align-items:center}
.boton{display:inline-block;padding:12px 20px;background:var(--tinta);color:var(--papel);border:0;font:600 13px/1.2 "Archivo",sans-serif;letter-spacing:.04em;text-decoration:none;cursor:pointer}
.boton--linea{background:transparent;color:var(--tinta);border:1px solid var(--tinta)}
.boton:hover{background:var(--oxblood)}
.pie{margin-top:32px;border-top:1px solid var(--linea);padding-top:14px;font-size:12px;color:var(--suave)}
.pie a{color:var(--verde)}`;

const GRUPOS = [
  ['negocio', 'El negocio'],
  ['portada', 'La portada'],
  ['contacto', 'Contacto'],
];

const ETIQUETA_GRUPO = {
  proceso: 'El proceso',
  testimonios: 'Los testimonios',
  fotos: 'Las fotos',
};

const grupoDeArea = (i) => `area:${i}`;

function campoHtml(campo, brief) {
  const valor = valorVisible(brief, campo.ruta);
  const id = `c-${campo.ruta.replace(/\./g, '-')}`;
  const obligatorio = campo.obligatorio ? ' required' : '';
  const control =
    campo.tipo === 'parrafo'
      ? `<textarea id="${esc(id)}" name="${esc(campo.ruta)}"${obligatorio}>${esc(valor)}</textarea>`
      : `<input id="${esc(id)}" type="text" name="${esc(campo.ruta)}" value="${esc(valor)}"${obligatorio}>`;
  return `<div class="campo">
      <label for="${esc(id)}">${esc(campo.etiqueta)}${campo.obligatorio ? ' (obligatorio)' : ''}</label>
      ${control}
    </div>`;
}

function bloqueFotos({ slug, fotos, actuales, seccion }) {
  const lista = fotos.length
    ? `<ul class="fotos">${fotos
        .map((foto) => {
          const puesta = actuales.get(seccion) === foto.archivo;
          return `<li>
          <label class="foto${puesta ? ' foto--puesta' : ''}">
            <img src="/obra/${encodeURIComponent(slug)}/foto/${encodeURIComponent(foto.archivo)}" alt="${esc(foto.alt || foto.archivo)}" loading="lazy">
            <input type="radio" name="foto.${esc(seccion)}" value="${esc(foto.archivo)}"${puesta ? ' checked' : ''}>
            <b>${esc(foto.archivo)}</b>
            <span>${foto.seccion ? `en ${esc(ETIQUETA_SECCION[foto.seccion] || foto.seccion)}` : 'subida por ti'}</span>
          </label>
        </li>`;
        })
        .join('\n        ')}</ul>`
    : '<p class="pista">Esta obra no tiene fotos: sube una para ponerla en esta sección.</p>';
  return lista;
}

export function paginaEditar({ slug, nombre, brief, ediciones = null, fotos = [], guardado = false, error = null, mensajeChat = null, hayDeshacer = false }) {
  const campos = camposDeFormulario(brief);
  const porGrupo = new Map();
  for (const campo of campos) {
    const grupo = campo.grupo || 'negocio';
    if (!porGrupo.has(grupo)) porGrupo.set(grupo, []);
    porGrupo.get(grupo).push(campo);
  }

  const areas = Array.isArray(brief?.areas) ? brief.areas : [];
  const actuales = mapaDeFotos(brief);

  const bloques = [];
  const bloque = (titulo, contenido) =>
    bloques.push(`  <fieldset>\n    <legend>${esc(titulo)}</legend>\n    ${contenido}\n  </fieldset>`);

  const orden = [
    ...GRUPOS.map(([clave, titulo]) => [clave, titulo]),
    ...areas.map((area, i) => [grupoDeArea(i), `Área ${i + 1}: ${area?.titulo || area?.id || 'sin título'}`]),
    ['proceso', ETIQUETA_GRUPO.proceso],
    ['testimonios', ETIQUETA_GRUPO.testimonios],
  ];

  for (const [clave, titulo] of orden) {
    const lista = porGrupo.get(clave);
    if (!lista || !lista.length) continue;
    bloque(titulo, lista.map((campo) => campoHtml(campo, brief)).join('\n    '));
  }

  // Una sección por cada sección con foto de las estructuras.
  const seccionesFotos = SECCIONES_FOTO.map((seccion) => {
    const archivo = actuales.get(seccion) || null;
    const miniatura = archivo
      ? `<div class="actual"><img src="/obra/${encodeURIComponent(slug)}/foto/${encodeURIComponent(archivo)}" alt="${esc(seccion)}" loading="lazy"><span>Ahora mismo: <b>${esc(archivo)}</b></span></div>`
      : '<div class="actual"><span>Esta sección está sin foto: la página la imprime sin imagen.</span></div>';
    return `<div class="campo">
      <label>${esc(ETIQUETA_SECCION[seccion] || seccion)}</label>
      ${miniatura}
      ${bloqueFotos({ slug, fotos, actuales, seccion })}
      <label for="subir-${esc(seccion)}">Subir una foto nueva para esta sección</label>
      <input id="subir-${esc(seccion)}" type="file" name="subir.${esc(seccion)}" accept="image/jpeg,image/png,image/webp">
      <span class="pista">JPEG, PNG o WebP; hasta 8 MB. Se comprueba por el contenido del archivo, no por su nombre.</span>
    </div>`;
  });
  bloque(ETIQUETA_GRUPO.fotos, seccionesFotos.join('\n    '));

  const lineaGuardado = guardado
    ? '<p class="aviso">Guardado. Las tres propuestas se compusieron otra vez con tus cambios.</p>'
    : '';
  const lineaError = error ? `<p class="aviso aviso--error">${esc(error)}</p>` : '';

  // La caja de texto: el cliente escribe lo que quiere cambiar y el estudio lo
  // aplica. Es otro formulario, con su propio botón, para que no se mezcle con
  // el guardado de los campos de abajo.
  const lineaChat = mensajeChat
    ? `<p class="aviso aviso--chat">${esc(mensajeChat)}</p>`
    : '';
  const chat = `<form class="chat" method="post" action="/obra/${esc(slug)}/editar/chat">
    <label for="instruccion">O dímelo escribiendo: «cambia el titular a…», «pon otra foto en la portada», «quita el segundo testimonio».</label>
    <textarea id="instruccion" name="instruccion" rows="3" placeholder="Escribe el cambio y el estudio lo aplica" required></textarea>
    <div class="acciones">
      <button class="boton" type="submit">Aplicar el cambio</button>
      ${
        hayDeshacer
          ? `<button class="boton boton--linea" type="submit" formaction="/obra/${esc(slug)}/editar/deshacer" formnovalidate>Deshacer el último cambio</button>`
          : ''
      }
    </div>
    <span class="pista">El estudio solo cambia el contenido: textos, una foto que ya esté en la obra y los testimonios. La estructura y los colores no se tocan aquí.</span>
  </form>`;

  return `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Editar la página · ${esc(nombre || slug)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="cabecera">
    <div class="marca">Editar<span>textos y fotos</span></div>
    <p class="marca">${esc(nombre || slug)}</p>
  </header>
  <h1>Tu página, como tú quieras</h1>
  <p class="entrada">Cambia los textos y las fotos y guarda: las tres propuestas se vuelven a componer con lo que escribas. Lo que dejes en blanco no se imprime. La composición y los colores no se tocan aquí.</p>
  ${lineaGuardado}
  ${lineaError}
  ${lineaChat}
  ${chat}
  <form method="post" action="/obra/${esc(slug)}/editar" enctype="multipart/form-data">
${bloques.join('\n')}
    <div class="acciones">
      <button class="boton" type="submit">Guardar y recomponer</button>
      <a class="boton boton--linea" href="/obra/${esc(slug)}/final">Ver la página final</a>
      <a class="boton boton--linea" href="/obra/${esc(slug)}">Volver a las propuestas</a>
    </div>
  </form>
  <p class="pie">Sin JavaScript: un formulario y un botón. El brief original queda intacto y tus cambios se guardan aparte, en <code>${esc(NOMBRE_EDICIONES)}</code>, para poder auditarlos y deshacerlos.</p>
</main>
</body>
</html>
`;
}

export function paginaPideElegir({ slug, nombre }) {
  return `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Primero elige una propuesta · ${esc(nombre || slug)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="cabecera">
    <div class="marca">Editar<span>textos y fotos</span></div>
    <p class="marca">${esc(nombre || slug)}</p>
  </header>
  <h1>Primero elige una propuesta</h1>
  <p class="entrada">El editor cambia la página que ya es tuya. Todavía no has elegido entre las tres propuestas de ${esc(nombre || slug)}, así que no hay nada que editar: elige una y vuelve aquí.</p>
  <p><a class="boton" href="/obra/${esc(slug)}">Ver las tres propuestas</a></p>
  <p class="pie">Cuando elijas, la página final tendrá su editor de textos y fotos.</p>
</main>
</body>
</html>
`;
}

// --- multipart, sin dependencias ------------------------------------------

// Lector de multipart/form-data. Devuelve los campos de texto y los archivos con
// sus bytes, sin interpretar nada más: validar es cosa de quien llama.
export function leerMultipart(cuerpo, tipoContenido) {
  if (!Buffer.isBuffer(cuerpo)) throw new ErrorDeEdicion('El formulario llegó vacío.');
  const encontrado = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(tipoContenido || ''));
  const boundary = (encontrado?.[1] || encontrado?.[2] || '').trim();
  if (!boundary) throw new ErrorDeEdicion('El formulario no declara el límite de las partes (boundary).');

  const separador = Buffer.from(`--${boundary}`);
  const campos = {};
  const archivos = [];
  let posicion = cuerpo.indexOf(separador);
  if (posicion === -1) throw new ErrorDeEdicion('El formulario no tiene partes legibles.');

  while (posicion !== -1) {
    let inicio = posicion + separador.length;
    // "--" después del separador cierra el cuerpo.
    if (cuerpo[inicio] === 0x2d && cuerpo[inicio + 1] === 0x2d) break;
    if (cuerpo[inicio] === 0x0d && cuerpo[inicio + 1] === 0x0a) inicio += 2;
    const fin = cuerpo.indexOf(separador, inicio);
    if (fin === -1) break;
    let bloque = cuerpo.subarray(inicio, fin);
    if (bloque.length >= 2 && bloque[bloque.length - 2] === 0x0d && bloque[bloque.length - 1] === 0x0a) {
      bloque = bloque.subarray(0, bloque.length - 2);
    }
    const corte = bloque.indexOf('\r\n\r\n');
    if (corte !== -1) {
      const cabecera = bloque.subarray(0, corte).toString('utf8');
      const datos = bloque.subarray(corte + 4);
      const nombre = /name="([^"]*)"/i.exec(cabecera)?.[1];
      const conNombre = /filename="([^"]*)"/i.test(cabecera);
      const nombreArchivo = /filename="([^"]*)"/i.exec(cabecera)?.[1] || '';
      if (nombre) {
        if (conNombre) {
          archivos.push({
            campo: nombre,
            nombre: nombreArchivo,
            tipo: /content-type:\s*([^\r\n;]+)/i.exec(cabecera)?.[1]?.trim() || null,
            datos,
          });
        } else {
          campos[nombre] = datos.toString('utf8');
        }
      }
    }
    posicion = fin;
  }
  return { campos, archivos };
}

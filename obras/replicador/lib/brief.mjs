// Lectura del brief.
//
// El replicador no inventa contenido: todo lo que se escribe en la página sale
// de este archivo. Por eso el brief se normaliza aquí, una sola vez, y de aquí
// salen también los tres depósitos de texto (títulos, párrafos, rótulos) con los
// que se sustituye lo que la referencia tenga de más. La sustitución es
// determinista: mismos depósitos, mismo recorrido del DOM, mismo resultado.

import fs from 'node:fs';
import path from 'node:path';

export class ErrorDeBrief extends Error {}

const texto = (valor) => (typeof valor === 'string' ? valor.trim() : '');

function exigir(condicion, mensaje) {
  if (!condicion) throw new ErrorDeBrief(mensaje);
}

function normalizarPunto(punto, donde) {
  if (typeof punto === 'string') return { titulo: punto.trim(), texto: '' };
  exigir(punto && typeof punto === 'object', `${donde} debe ser texto u objeto`);
  return { titulo: texto(punto.titulo) || texto(punto.rotulo), texto: texto(punto.texto) };
}

// Un área es una sección con h2: título, rótulo, problema y puntos. Los puntos
// pueden venir como cadena suelta (el brief de abogados los usa así), y en ese
// caso no hay texto de apoyo y el título del punto es toda la información.
function normalizarArea(area, i) {
  const donde = `areas[${i}]`;
  exigir(area && typeof area === 'object', `${donde} debe ser un objeto`);
  const titulo = texto(area.titulo) || texto(area.rotulo);
  exigir(titulo, `${donde}.titulo es obligatorio (o rotulo)`);
  const puntos = (Array.isArray(area.puntos) ? area.puntos : []).map((p, j) =>
    normalizarPunto(p, `${donde}.puntos[${j}]`)
  );
  const problema = texto(area.problema);
  return {
    id: texto(area.id),
    rotulo: texto(area.rotulo) || titulo,
    menu: texto(area.menu) || texto(area.rotulo) || titulo,
    titulo,
    problema,
    puntos,
    // Lo que un párrafo de la referencia puede recibir de esta área: el problema
    // primero, y después cada punto como "título. texto". Nada se repite hasta
    // que se agota la lista.
    parrafos: [
      problema,
      ...puntos.map((p) => (p.texto ? `${p.titulo}. ${p.texto}` : p.titulo)),
    ].filter(Boolean),
  };
}

// El formulario propio. La referencia puede traer uno que envía a un endpoint
// ajeno (o no traer ninguno); en los dos casos la página termina con este.
export function formularioDelBrief(brief) {
  const consulta = brief.consulta || {};
  const opciones = (consulta.opciones || []).map(texto).filter(Boolean);
  const boton = texto(consulta.boton) || texto(brief.accion?.texto) || 'Enviar';
  const pregunta = texto(consulta.pregunta) || '¿De qué se trata?';
  const etiquetaMensaje = texto(consulta.etiqueta_mensaje) || 'Mensaje';

  const selects = opciones.length
    ? `<label class="replicador-campo"><span>${escapar(pregunta)}</span>` +
      `<select name="tema" required>${opciones
        .map((o) => `<option value="${escapar(o)}">${escapar(o)}</option>`)
        .join('')}</select></label>`
    : `<input type="hidden" name="tema" value="${escapar(pregunta)}">`;

  const html =
    `<form class="replicador-formulario" id="consulta" method="get" action="#consulta">` +
    `<label class="replicador-campo"><span>Nombre</span>` +
    `<input name="nombre" type="text" autocomplete="name" required></label>` +
    `<label class="replicador-campo"><span>Teléfono</span>` +
    `<input name="telefono" type="tel" autocomplete="tel" required></label>` +
    selects +
    `<label class="replicador-campo"><span>${escapar(etiquetaMensaje)}</span>` +
    `<textarea name="mensaje" rows="3"></textarea></label>` +
    `<button type="submit">${escapar(boton)}</button>` +
    `</form>`;

  return {
    html,
    titulo: texto(consulta.titulo),
    bajada: texto(consulta.bajada),
    boton,
    opciones,
  };
}

function escapar(valor) {
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function cargarBrief(ruta) {
  exigir(ruta, 'falta --brief');
  let crudo;
  try {
    crudo = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  } catch (error) {
    throw new ErrorDeBrief(`no pude leer el brief ${ruta}: ${error.message}`);
  }
  return normalizarBrief(crudo, { ruta });
}

// El mismo brief, ya en memoria: la fase de aplicación no toca el disco para
// leerlo, porque el estudio lo tiene cargado y editado.
export function normalizarBrief(crudo, { ruta = null, id = null } = {}) {
  exigir(crudo && typeof crudo === 'object', 'el brief debe ser un objeto JSON');

  const negocio = crudo.negocio || {};
  const marca = texto(negocio.nombre);
  exigir(marca, 'negocio.nombre es obligatorio: es la marca que sustituye al nombre y al logo');

  const propuesta = crudo.propuesta || {};
  const titular = texto(propuesta.titular);
  const entradilla = texto(propuesta.entradilla);
  exigir(titular, 'propuesta.titular es obligatorio: sustituye al h1');
  exigir(entradilla, 'propuesta.entradilla es obligatoria: sustituye al párrafo del h1');

  const areas = (Array.isArray(crudo.areas) ? crudo.areas : []).map(normalizarArea);
  exigir(areas.length, 'areas no puede estar vacío: sin áreas no hay secciones que rellenar');

  const proceso = crudo.proceso || {};
  const alcance = crudo.alcance || {};
  const consulta = crudo.consulta || {};
  const aviso = crudo.aviso || {};
  const pruebas = (Array.isArray(crudo.pruebas) ? crudo.pruebas : []).map((p) => ({
    cifra: texto(p.cifra),
    etiqueta: texto(p.etiqueta),
  }));
  const pasos = (Array.isArray(proceso.pasos) ? proceso.pasos : []).map((p) => ({
    titulo: texto(p.titulo),
    texto: texto(p.texto),
  }));

  // Contacto: el brief dice de dónde sale cada dato. Un dato «dicho» enlaza; uno
  // «inventado» se imprime como texto y no enlaza a ningún sitio, igual que en el
  // generador. El horario no se inventa nunca: si no viene, el bloque se quita.
  const contactoCrudo = crudo.contacto || {};
  const origen = contactoCrudo.origen || {};
  const dicho = (campo) => (origen[campo] || 'inventado') === 'dicho';
  const contacto = {
    telefono: texto(contactoCrudo.telefono),
    telefonoEnlace: dicho('telefono')
      ? `tel:${(texto(contactoCrudo.telefono_enlace) || texto(contactoCrudo.telefono)).replace(/[^\d+]/g, '')}`
      : '',
    whatsapp: texto(contactoCrudo.whatsapp),
    email: texto(contactoCrudo.email),
    emailEnlace:
      dicho('email') && texto(contactoCrudo.email) ? `mailto:${texto(contactoCrudo.email)}` : '',
    direccion: texto(contactoCrudo.direccion),
    ciudad: texto(contactoCrudo.ciudad) || texto(negocio.ciudad),
    horario: texto(contactoCrudo.horario),
    maps: dicho('maps') ? texto(contactoCrudo.maps) : '',
  };

  const accion = {
    texto: texto(crudo.accion?.texto) || texto(consulta.boton) || 'Escríbenos',
    destino: '#consulta',
  };

  // Depósitos de texto para el barrido final. Se ordenan por cercanía al negocio:
  // primero lo que el cliente pidió decir literalmente, después el material de
  // apoyo. Ninguno repite al anterior.
  const unicos = (lista) => {
    const vistos = new Set();
    const salida = [];
    for (const valor of lista) {
      const limpio = texto(valor);
      if (!limpio) continue;
      const llave = limpio.toLowerCase();
      if (vistos.has(llave)) continue;
      vistos.add(llave);
      salida.push(limpio);
    }
    return salida;
  };

  const pools = {
    titulos: unicos([
      titular,
      ...areas.map((a) => a.titulo),
      ...areas.flatMap((a) => a.puntos.map((p) => p.titulo)),
      texto(proceso.titulo),
      texto(alcance.titulo),
      texto(consulta.titulo),
      texto(aviso.titulo),
    ]),
    parrafos: unicos([
      entradilla,
      ...areas.flatMap((a) => a.parrafos),
      ...pasos.map((p) => (p.texto ? `${p.titulo}. ${p.texto}` : p.titulo)),
      texto(alcance.parrafo),
      texto(consulta.bajada),
      texto(aviso.parrafo),
      texto(propuesta.nota),
    ]),
    rotulos: unicos([
      ...areas.map((a) => a.rotulo),
      texto(proceso.rotulo),
      texto(alcance.rotulo),
      texto(consulta.rotulo),
      texto(aviso.rotulo),
      ...pruebas.map((p) => p.etiqueta || p.cifra),
      ...areas.map((a) => a.menu),
      texto(negocio.ciudad),
    ]),
    acciones: unicos([accion.texto, texto(consulta.boton), texto(aviso.rotulo)]),
    cifras: unicos([...pruebas.map((p) => p.cifra), marca]),
  };

  const seo = crudo.seo || {};

  const brief = {
    ruta: ruta || null,
    id: texto(id) || texto(crudo.id) || (ruta ? path.basename(ruta, '.json') : 'brief'),
    idioma: texto(crudo.idioma) || 'es',
    marca,
    titular,
    entradilla,
    areas,
    pasos,
    pruebas,
    contacto,
    accion,
    pools,
    seo: {
      titulo: texto(seo.titulo) || `${titular} · ${marca}`,
      descripcion: texto(seo.descripcion) || entradilla,
    },
    fotos: (Array.isArray(crudo.fotos) ? crudo.fotos : []).map((f, i) => ({
      archivo: texto(f.archivo),
      seccion: texto(f.seccion).toLowerCase(),
      alt: texto(f.alt) || `Foto del taller ${i + 1}`,
    })),
  };
  brief.formulario = formularioDelBrief(crudo);

  // Secciones de contenido en el orden en que se van a asignar: primero las
  // áreas, y si la referencia tiene más secciones con h2, se sigue con el
  // proceso, el alcance, la consulta y el aviso antes de repetir.
  const extra = [
    {
      rotulo: texto(proceso.rotulo) || 'Proceso',
      titulo: texto(proceso.titulo) || 'Cómo se trabaja',
      parrafos: pasos.map((p) => (p.texto ? `${p.titulo}. ${p.texto}` : p.titulo)),
      etiquetas: pasos.map((p) => p.titulo),
    },
    {
      rotulo: texto(alcance.rotulo) || 'Alcance',
      titulo: texto(alcance.titulo) || 'Dónde se atiende',
      parrafos: [texto(alcance.parrafo)].filter(Boolean),
      etiquetas: [],
    },
    {
      rotulo: texto(consulta.rotulo) || 'Consulta',
      titulo: texto(consulta.titulo) || 'Cuéntanos qué está pasando',
      parrafos: [texto(consulta.bajada)].filter(Boolean),
      etiquetas: brief.formulario.opciones,
    },
    {
      rotulo: texto(aviso.rotulo) || 'Aviso',
      titulo: texto(aviso.titulo) || 'Tratamiento de los datos',
      parrafos: [texto(aviso.parrafo)].filter(Boolean),
      etiquetas: [],
    },
  ];

  brief.secciones = [
    ...areas.map((a) => ({
      rotulo: a.rotulo,
      titulo: a.titulo,
      parrafos: a.parrafos,
      // Una rejilla de tarjetas pide más puntos que los que el área declara. Los
      // pasos del proceso sirven de relleno coherente; repetir el mismo punto en
      // cuatro tarjetas se nota demasiado.
      items: a.puntos.length >= 4 ? a.puntos : [...a.puntos, ...pasos],
      etiquetas: unicos([
        ...a.puntos.map((p) => p.titulo),
        ...pruebas.map((p) => p.etiqueta || p.cifra),
        ...pasos.map((p) => p.titulo),
        ...areas.flatMap((x) => x.puntos.map((p) => p.titulo)),
        ...areas.map((x) => x.titulo),
      ]),
    })),
    ...extra,
  ].filter((s) => s.parrafos.length || s.etiquetas.length || (s.items || []).length);

  brief.nav = unicos([
    ...areas.map((a) => a.menu),
    texto(proceso.menu) || texto(proceso.rotulo),
    texto(alcance.menu) || texto(alcance.rotulo),
    texto(consulta.menu) || texto(consulta.rotulo),
    texto(aviso.rotulo),
    'Inicio',
  ]);

  return brief;
}

// Resuelve las fotos: el orden del brief manda; lo que falte en disco se avisa y
// se descarta. Si el brief no declara fotos, se toman las imágenes de la carpeta
// en orden alfabético (determinista). La carpeta puede ser una lista: el estudio
// guarda las fotos subidas por el cliente fuera de la biblioteca, y se buscan en
// el orden dado. De cada foto se sabe en qué carpeta está (`origen`), para
// copiarla de ahí.
export function planDeFotos(brief, carpeta) {
  const carpetas = (Array.isArray(carpeta) ? carpeta : [carpeta]).filter(Boolean).map((c) => path.resolve(c));
  const disponibles = new Map();
  for (const dir of carpetas) {
    if (!fs.existsSync(dir)) continue;
    for (const nombre of fs.readdirSync(dir).sort()) {
      if (!/\.(jpe?g|png|webp|avif)$/i.test(nombre)) continue;
      if (!disponibles.has(nombre)) disponibles.set(nombre, dir);
    }
  }
  const declaradas = brief.fotos
    .map((f) => ({ ...f, archivo: path.basename(f.archivo) }))
    .filter((f) => f.archivo && disponibles.has(f.archivo));
  const base = declaradas.length
    ? declaradas
    : [...disponibles.keys()]
        .sort()
        .map((archivo) => ({ archivo, seccion: '', alt: `Foto de ${brief.marca}` }));

  exigir(base.length, `no hay fotos que usar en ${carpetas.join(' · ')}`);

  const conOrigen = base.map((f) => ({ ...f, origen: disponibles.get(f.archivo) || null }));

  const heroe =
    conOrigen.find((f) => f.seccion === 'hero' || f.seccion === 'heroe' || f.seccion === 'portada') ||
    conOrigen[0];
  const resto = conOrigen.filter((f) => f.archivo !== heroe.archivo);
  return { todas: conOrigen, heroe, resto: resto.length ? resto : conOrigen, carpetas };
}

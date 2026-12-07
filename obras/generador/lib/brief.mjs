// Lectura y validación del brief.
//
// El brief es la única fuente de contenido: lo que no trae, no se imprime. Por eso
// la validación es estricta con lo obligatorio (nombre del negocio, títulos de las
// áreas, alt de cada foto) y tolerante con lo opcional, que se normaliza a una
// forma predecible para que las tres estructuras lean lo mismo.

import fs from 'node:fs';

const esTexto = (valor) => typeof valor === 'string' && valor.trim().length > 0;

const textoOpcional = (valor) => (esTexto(valor) ? valor.trim() : null);

const listaSegura = (valor) => (Array.isArray(valor) ? valor : []);

const objetoOpcional = (valor) =>
  valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : null;

export class ErrorDeBrief extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorDeBrief';
  }
}

// Los ids de área se usan en anclas y en data-seccion: tienen que ser slugs.
export const normalizarId = (crudo) =>
  String(crudo ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// Los datos de contacto se guardan en una sola forma: el render antepone el
// prefijo (https://wa.me/, tel:, mailto:) y, si el modelo devolvió ya el enlace
// completo donde se esperaba el número, el href saldría duplicado. Se normaliza
// aquí, al entrar.
export const soloDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

const sinPrefijo = (valor, prefijo) => {
  const limpio = textoOpcional(valor);
  if (!limpio) return null;
  return limpio.replace(new RegExp(`^${prefijo}`, 'i'), '').trim() || null;
};

// ── De quién es cada dato de contacto ──────────────────────────────────────
//
// La página que se le enseña al cliente es un prototipo: se ve como la final,
// pero solo enlaza lo que el cliente escribió de verdad. Un número, un correo o
// un perfil que se añadió para que la página no saliera vacía es «inventado» y
// se imprime sin destino. Ante la duda manda lo conservador: sin declaración de
// origen, el dato es inventado. Antes no enlazar que enlazar a un número ajeno.

export const ORIGENES = ['dicho', 'inventado'];
export const ORIGEN_POR_DEFECTO = 'inventado';

// Indicativos de los países que aparecen en los encargos: se usan para que el
// número de relleno hable el mismo idioma telefónico que el cliente.
const INDICATIVOS = {
  AR: '54', BO: '591', BR: '55', CL: '56', CO: '57', CR: '506', CU: '53', DO: '1809',
  EC: '593', ES: '34', GT: '502', HN: '504', MX: '52', NI: '505', PA: '507', PE: '51',
  PR: '1787', PY: '595', SV: '503', US: '1', UY: '598', VE: '58',
};

const INDICATIVOS_POR_NOMBRE = {
  argentina: '54', bolivia: '591', brasil: '55', brazil: '55', chile: '56', colombia: '57',
  'costa rica': '506', cuba: '53', ecuador: '593', 'el salvador': '503', espana: '34',
  'estados unidos': '1', guatemala: '502', honduras: '504', mexico: '52', nicaragua: '505',
  panama: '507', paraguay: '595', peru: '51', 'puerto rico': '1787', 'republica dominicana': '1809',
  uruguay: '598', venezuela: '58',
};

const sinTildes = (valor) =>
  String(valor ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// El indicativo sale del país del negocio —el que usaría el cliente—, después
// de los dígitos que ya trajera el número y, si no hay nada, de Colombia, que
// es el idioma y el mercado por defecto del proyecto.
const indicativoDe = (negocio, crudo) => {
  const porCodigo = INDICATIVOS[sinTildes(negocio?.codigo_pais).toUpperCase()];
  if (porCodigo) return porCodigo;
  const porPais = INDICATIVOS_POR_NOMBRE[sinTildes(negocio?.pais)];
  if (porPais) return porPais;
  const digitos = soloDigitos(crudo);
  const conocido = Object.values(INDICATIVOS)
    .filter((codigo) => codigo.length >= 2)
    .sort((a, b) => b.length - a.length)
    .find((codigo) => digitos.startsWith(codigo));
  return conocido || INDICATIVOS.CO;
};

// Relleno evidente: el indicativo del país y el resto en cero. Un número así no
// puede pertenecer a nadie, ni por error.
export const numeroFicticio = (indicativo) => `${indicativo}3000000000`;
export const numeroFicticioVisible = (indicativo) => `+${indicativo} 300 000 0000`;
export const EMAIL_FICTICIO = 'contacto@ejemplo.com';

const normalizarPunto = (punto, donde) => {
  if (typeof punto === 'string') {
    if (!punto.trim()) throw new ErrorDeBrief(`${donde}: cada punto necesita texto`);
    return { titulo: null, texto: punto.trim() };
  }
  if (punto && typeof punto === 'object' && !Array.isArray(punto)) {
    const titulo = textoOpcional(punto.titulo);
    const texto = textoOpcional(punto.texto);
    if (!titulo && !texto) throw new ErrorDeBrief(`${donde}: cada punto necesita titulo o texto`);
    return { titulo, texto };
  }
  throw new ErrorDeBrief(`${donde}: los puntos son cadenas o { titulo, texto }`);
};

const normalizarBloque = (bloque) => {
  if (!bloque) return null;
  const objeto = objetoOpcional(bloque);
  if (!objeto) return null;
  const titulo = textoOpcional(objeto.titulo);
  const parrafo = textoOpcional(objeto.parrafo);
  const rotulo = textoOpcional(objeto.rotulo);
  const bajada = textoOpcional(objeto.bajada);
  if (!titulo && !parrafo && !bajada) return null;
  return { rotulo, menu: textoOpcional(objeto.menu), titulo, parrafo, bajada };
};

const normalizarArea = (area, indice) => {
  const donde = `areas[${indice}]`;
  const objeto = objetoOpcional(area);
  if (!objeto) throw new ErrorDeBrief(`${donde}: cada área es un objeto`);
  if (!esTexto(objeto.titulo)) throw new ErrorDeBrief(`${donde}.titulo es obligatorio`);
  const id = normalizarId(objeto.id ?? objeto.titulo);
  if (!id) throw new ErrorDeBrief(`${donde}.id no produce un slug válido`);
  const puntos = listaSegura(objeto.puntos).map((p, i) => normalizarPunto(p, `${donde}.puntos[${i}]`));
  const parrafo = textoOpcional(objeto.problema) ?? textoOpcional(objeto.parrafo);
  if (!parrafo && !puntos.length) {
    throw new ErrorDeBrief(`${donde}: sin problema ni puntos no hay nada que imprimir`);
  }
  return {
    id,
    rotulo: textoOpcional(objeto.rotulo),
    menu: textoOpcional(objeto.menu),
    titulo: objeto.titulo.trim(),
    problema: parrafo,
    puntos,
  };
};

const normalizarFoto = (foto, indice) => {
  const donde = `fotos[${indice}]`;
  const objeto = objetoOpcional(foto);
  if (!objeto) throw new ErrorDeBrief(`${donde}: cada foto es un objeto`);
  if (!esTexto(objeto.archivo)) throw new ErrorDeBrief(`${donde}.archivo es obligatorio`);
  const archivo = objeto.archivo.trim().replace(/^\.?\//, '');
  if (archivo.includes('..') || archivo.includes('/')) {
    throw new ErrorDeBrief(`${donde}.archivo debe ser un nombre de archivo dentro de img/`);
  }
  // El alt no se inventa: sin descripción en el brief, la foto no entra.
  if (!esTexto(objeto.alt)) throw new ErrorDeBrief(`${donde}.alt es obligatorio (no se inventa)`);
  return {
    archivo,
    alt: objeto.alt.trim(),
    descripcion: textoOpcional(objeto.descripcion),
    seccion: textoOpcional(objeto.seccion),
    pie: textoOpcional(objeto.pie),
    etiquetas: listaSegura(objeto.etiquetas).filter(esTexto).map((e) => e.trim()),
    credito: objetoOpcional(objeto.credito) || null,
  };
};

export function validarBrief(datos, nombre = 'brief') {
  const fallo = (mensaje) => {
    throw new ErrorDeBrief(`${nombre}: ${mensaje}`);
  };
  const raiz = objetoOpcional(datos);
  if (!raiz) fallo('la raíz debe ser un objeto JSON');

  const negocio = objetoOpcional(raiz.negocio);
  if (!negocio) fallo('negocio es obligatorio');
  if (!esTexto(negocio.nombre)) fallo('negocio.nombre es obligatorio');

  const vendeA = textoOpcional(raiz.vende_a);
  if (vendeA && !['personas', 'empresas', 'ambas'].includes(vendeA)) {
    fallo('vende_a debe ser personas, empresas o ambas');
  }

  const areas = listaSegura(raiz.areas).map(normalizarArea);
  const ids = new Set();
  for (const area of areas) {
    if (ids.has(area.id)) fallo(`el id de área "${area.id}" está repetido`);
    ids.add(area.id);
  }

  const contactoCrudo = objetoOpcional(raiz.contacto) || {};
  // De dónde sale cada dato: de lo que el cliente escribió («dicho») o del
  // relleno que el modelo añadió («inventado»). Cada campo lo declara por su
  // cuenta; el que no lo declara es inventado.
  const origenCrudo = objetoOpcional(contactoCrudo.origen) || {};
  const leerOrigen = (valor, donde) => {
    const declarado = textoOpcional(valor);
    if (!declarado) return ORIGEN_POR_DEFECTO;
    const limpio = declarado.toLowerCase();
    if (!ORIGENES.includes(limpio)) {
      throw new ErrorDeBrief(`${donde} debe ser "dicho" o "inventado": llegó "${declarado}"`);
    }
    return limpio;
  };
  const origen = {
    telefono: leerOrigen(origenCrudo.telefono, 'contacto.origen.telefono'),
    whatsapp: leerOrigen(origenCrudo.whatsapp, 'contacto.origen.whatsapp'),
    email: leerOrigen(origenCrudo.email, 'contacto.origen.email'),
    maps: leerOrigen(origenCrudo.maps, 'contacto.origen.maps'),
    redes: leerOrigen(origenCrudo.redes, 'contacto.origen.redes'),
  };

  // Un dato inventado se imprime, porque el prototipo tiene que enseñar cómo se
  // ve la página, pero no puede llevar a ningún sitio: el teléfono se escribe
  // en ceros y el correo en un dominio de ejemplo, que no son de nadie.
  const indicativo = indicativoDe(negocio, contactoCrudo.telefono ?? contactoCrudo.whatsapp);
  const telefonoFicticio = numeroFicticioVisible(indicativo);

  // El teléfono se imprime tal cual, pero sin un "tel:" que el modelo haya
  // puesto por su cuenta: el href lo añade el render.
  const telefonoCrudo = sinPrefijo(contactoCrudo.telefono, 'tel:');
  const telefono =
    origen.telefono === 'inventado' ? (telefonoCrudo ? telefonoFicticio : null) : telefonoCrudo;

  // WhatsApp: solo dígitos con indicativo de país. Se acepta el número suelto,
  // con "+", espacios, guiones o paréntesis, y también el enlace wa.me entero;
  // lo que se guarda es lo único que puede ir detrás de https://wa.me/.
  const whatsappCrudo = textoOpcional(contactoCrudo.whatsapp);
  let whatsapp = null;
  if (whatsappCrudo) {
    if (origen.whatsapp === 'inventado') {
      whatsapp = numeroFicticio(indicativo);
    } else {
      whatsapp = soloDigitos(whatsappCrudo);
      if (whatsapp.length < 8) {
        throw new ErrorDeBrief(
          `contacto.whatsapp necesita al menos 8 dígitos con indicativo de país: llegaron ${whatsapp.length}` +
            `${whatsapp ? ` (${whatsapp})` : ''} tras quitar espacios, signos y enlaces`
        );
      }
    }
  }
  // Redes sociales del negocio: red en el catálogo cerrado, url http(s).
  // Cada red declara su origen; si no lo hace, hereda el general.
  const REDES = ['instagram', 'facebook', 'linkedin', 'tiktok', 'x', 'youtube'];
  const redes = listaSegura(contactoCrudo.redes)
    .map((red, i) => {
      const objeto = objetoOpcional(red);
      if (!objeto) return null;
      const nombre = textoOpcional(objeto.red);
      const url = textoOpcional(objeto.url);
      if (!nombre || !url) return null;
      const normalizada = nombre.trim().toLowerCase();
      if (!REDES.includes(normalizada)) {
        throw new ErrorDeBrief(`contacto.redes[${i}]: red desconocida "${normalizada}" (válidas: ${REDES.join(', ')})`);
      }
      if (!/^https?:\/\//.test(url)) {
        throw new ErrorDeBrief(`contacto.redes[${i}].url debe empezar por http:// o https://`);
      }
      // Una red puede declarar su propio origen; si no, hereda el de «redes».
      const propio = textoOpcional(objeto.origen);
      return {
        red: normalizada,
        url,
        origen: propio ? leerOrigen(propio, `contacto.redes[${i}].origen`) : origen.redes,
      };
    })
    .filter(Boolean);
  // El enlace de llamada sale de los dígitos, con el "+" delante: un valor que
  // ya traiga "tel:", espacios o paréntesis no acaba en «href="tel:tel:…"».
  const telefonoDigitos = !telefono
    ? ''
    : origen.telefono === 'inventado'
      ? soloDigitos(telefonoFicticio)
      : soloDigitos(textoOpcional(contactoCrudo.telefono_enlace) ?? telefono);

  const emailCrudo = sinPrefijo(contactoCrudo.email, 'mailto:');
  const email = origen.email === 'inventado' ? (emailCrudo ? EMAIL_FICTICIO : null) : emailCrudo;

  const contacto = {
    telefono,
    telefono_enlace: telefonoDigitos ? `+${telefonoDigitos}` : null,
    // Sin "mailto:" si venía puesto: el render añade el prefijo.
    email,
    direccion: textoOpcional(contactoCrudo.direccion),
    ciudad: textoOpcional(contactoCrudo.ciudad),
    whatsapp,
    // Enlace derivado de los dígitos, nunca del texto que llegó.
    whatsapp_enlace: whatsapp ? `https://wa.me/${whatsapp}` : null,
    maps: textoOpcional(contactoCrudo.maps),
    redes,
    origen,
  };

  // Pruebas verificables del negocio: cifra grande + etiqueta debajo.
  const pruebas = listaSegura(raiz.pruebas)
    .map((prueba, i) => {
      const objeto = objetoOpcional(prueba);
      if (!objeto) return null;
      const cifra = textoOpcional(objeto.cifra);
      const etiqueta = textoOpcional(objeto.etiqueta);
      if (!cifra || !etiqueta) {
        throw new ErrorDeBrief(`pruebas[${i}]: cada prueba necesita cifra y etiqueta`);
      }
      return { cifra, etiqueta };
    })
    .filter(Boolean);

  const propuestaCruda = objetoOpcional(raiz.propuesta) || {};
  const propuesta = {
    titular: textoOpcional(propuestaCruda.titular),
    entradilla: textoOpcional(propuestaCruda.entradilla),
    nota: textoOpcional(propuestaCruda.nota),
  };

  const procesoCrudo = objetoOpcional(raiz.proceso) || {};
  const pasos = listaSegura(procesoCrudo.pasos)
    .map((paso, i) => {
      const objeto = objetoOpcional(paso);
      if (!objeto) throw new ErrorDeBrief(`proceso.pasos[${i}]: cada paso es un objeto`);
      const titulo = textoOpcional(objeto.titulo);
      const texto = textoOpcional(objeto.texto);
      if (!titulo || !texto) throw new ErrorDeBrief(`proceso.pasos[${i}]: titulo y texto son obligatorios`);
      return { titulo, texto };
    });
  const proceso =
    pasos.length && esTexto(procesoCrudo.titulo)
      ? {
          rotulo: textoOpcional(procesoCrudo.rotulo),
          menu: textoOpcional(procesoCrudo.menu),
          titulo: procesoCrudo.titulo.trim(),
          pasos,
        }
      : null;

  const consultaCruda = objetoOpcional(raiz.consulta) || {};
  const consulta = {
    rotulo: textoOpcional(consultaCruda.rotulo),
    menu: textoOpcional(consultaCruda.menu),
    titulo: textoOpcional(consultaCruda.titulo),
    bajada: textoOpcional(consultaCruda.bajada),
    boton: textoOpcional(consultaCruda.boton),
    pregunta: textoOpcional(consultaCruda.pregunta),
    etiqueta_mensaje: textoOpcional(consultaCruda.etiqueta_mensaje),
    opciones: listaSegura(consultaCruda.opciones).filter(esTexto).map((o) => o.trim()),
  };
  const hayConsulta = Boolean(consulta.titulo || consulta.bajada || consulta.opciones.length);

  const accionCruda = objetoOpcional(raiz.accion) || {};
  const accion = {
    texto: textoOpcional(accionCruda.texto),
    destino: textoOpcional(accionCruda.destino) ?? '#consulta',
    alterno: textoOpcional(accionCruda.alterno),
  };

  const seoCrudo = objetoOpcional(raiz.seo) || {};

  const brief = {
    negocio: {
      nombre: negocio.nombre.trim(),
      tipo: textoOpcional(negocio.tipo),
      // Tipo de schema.org, si el brief lo trae: jsonld lo prefiere a deducirlo
      // del tipo de negocio.
      tipo_esquema: textoOpcional(negocio.tipo_esquema),
      ciudad: textoOpcional(negocio.ciudad),
      pais: textoOpcional(negocio.pais),
      alcance: textoOpcional(negocio.alcance),
      codigo_pais: textoOpcional(negocio.codigo_pais),
      region: textoOpcional(negocio.region),
      codigo_postal: textoOpcional(negocio.codigo_postal),
    },
    areas,
    vende_a: vendeA,
    contacto,
    pruebas,
    propuesta,
    proceso,
    alcance: normalizarBloque(raiz.alcance),
    consulta: hayConsulta ? consulta : null,
    aviso: normalizarBloque(raiz.aviso),
    accion,
    direccion_diseno: objetoOpcional(raiz.direccion_diseno) || null,
    seo: {
      titulo: textoOpcional(seoCrudo.titulo),
      descripcion: textoOpcional(seoCrudo.descripcion),
      url: textoOpcional(seoCrudo.url),
    },
    fotos: listaSegura(raiz.fotos).map(normalizarFoto),
  };

  return brief;
}

export function cargarBrief(ruta) {
  let crudo;
  try {
    crudo = fs.readFileSync(ruta, 'utf8');
  } catch {
    throw new ErrorDeBrief(`no se pudo leer el brief: ${ruta}`);
  }
  let datos;
  try {
    datos = JSON.parse(crudo);
  } catch (error) {
    throw new ErrorDeBrief(`el brief no es JSON válido (${ruta}): ${error.message}`);
  }
  return validarBrief(datos, ruta.split('/').pop());
}

// El contacto que el cliente escribió de puño y letra.
//
// En la corrida real el cliente escribió «El WhatsApp es 300 214 5566» y la
// página salió sin un solo teléfono: el número se perdió entre la conversación y
// el contenido. Extraerlo aquí, del texto libre, es lo que hace que no dependa
// de que el modelo se acuerde de copiarlo.
//
// Lo que el cliente escribió es «dicho» y se enlaza. Lo que se completa para que
// la página no salga vacía es «inventado»: se imprime igual, pero no lleva a
// ningún sitio.

const ETIQUETA =
  /(whats?app|wsp|celular|cel\b|tel[eé]fonos?|n[uú]mero|m[oó]vil|escr[ií]ban(?:me|os)|ll[aá]men(?:me|os)|llamar|comunicarse|contacto)/i;

// Un número con separadores humanos: «300 214 5566», «+57 300-214-5566»,
// «(601) 508 1120».
const CANDIDATO = /\+?\(?\d[\d\s().-]{5,17}\d/g;

const soloDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

const textos = (mensajes) =>
  (Array.isArray(mensajes) ? mensajes : [])
    .map((mensaje) => (typeof mensaje === 'string' ? mensaje : mensaje?.texto))
    .filter((texto) => typeof texto === 'string' && texto.trim());

const pareceTelefono = (crudo) => {
  const digitos = soloDigitos(crudo);
  return digitos.length >= 7 && digitos.length <= 13;
};

// El número que va pegado a una etiqueta («mi celular es …», «escríbanme al …»):
// es la señal más fuerte de que el cliente está dando un teléfono y no una cifra
// de su negocio.
function numeroTrasEtiqueta(texto) {
  const etiquetas = new RegExp(ETIQUETA.source, 'gi');
  let etiqueta;
  while ((etiqueta = etiquetas.exec(texto))) {
    const desde = etiqueta.index + etiqueta[0].length;
    const ventana = texto.slice(desde, desde + 60);
    const candidato = new RegExp(CANDIDATO.source, 'g').exec(ventana);
    if (candidato && pareceTelefono(candidato[0])) return candidato[0].trim();
  }
  return null;
}

// Sin etiqueta se exige un número largo y con separadores —un año o un precio no
// pasan— para no confundir «abrí en 2019» con un teléfono.
function numeroSuelto(texto) {
  const candidato = new RegExp(CANDIDATO.source, 'g');
  let encontrado;
  while ((encontrado = candidato.exec(texto))) {
    const crudo = encontrado[0].trim();
    const digitos = soloDigitos(crudo);
    if (digitos.length < 8 || digitos.length > 13) continue;
    if (!/[\s().-]/.test(crudo) && !crudo.startsWith('+')) continue;
    return crudo;
  }
  return null;
}

// Devuelve el número en las dos formas que guarda el brief: `telefono` como lo
// dio el cliente y `whatsapp` en dígitos con el indicativo del país.
export function extraerTelefono(mensajes, { indicativo = '57' } = {}) {
  const lista = textos(mensajes);
  const codigo = String(indicativo || '57');
  const crudo = lista.map(numeroTrasEtiqueta).find(Boolean) || lista.map(numeroSuelto).find(Boolean);
  if (!crudo) return null;

  const digitos = soloDigitos(crudo).replace(/^0+/, '');
  if (digitos.length < 7 || digitos.length > 13) return null;
  const whatsapp = digitos.startsWith(codigo) ? digitos : `${codigo}${digitos}`;

  return { telefono: crudo, whatsapp, origen: 'dicho' };
}

const MAPA = /https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)\S*/i;

const escrito = (mensajes, valor) => {
  if (!valor) return false;
  return textos(mensajes).some((texto) => texto.toLowerCase().includes(String(valor).toLowerCase()));
};

// Completa el contacto antes de validar el brief: lo que el cliente dijo queda
// marcado «dicho», y lo que no —teléfono, correo, dirección o perfiles— queda
// marcado «inventado» para que se imprima sin destino. Los valores inventados
// los rellena el generador, con datos plausibles del país del negocio.
export function completarContacto(crudo, { mensajes = [], indicativo = '57' } = {}) {
  const contacto = crudo && typeof crudo === 'object' && !Array.isArray(crudo) ? { ...crudo } : {};
  const origen = contacto.origen && typeof contacto.origen === 'object' ? { ...contacto.origen } : {};

  const dicho = extraerTelefono(mensajes, { indicativo });
  if (dicho) {
    contacto.telefono = dicho.telefono;
    contacto.whatsapp = dicho.whatsapp;
    origen.telefono = 'dicho';
    origen.whatsapp = 'dicho';
  } else {
    origen.telefono = 'inventado';
    origen.whatsapp = 'inventado';
  }

  const email = typeof contacto.email === 'string' ? contacto.email.trim() : '';
  origen.email = escrito(mensajes, email) ? 'dicho' : 'inventado';

  // Una dirección solo es del cliente si la escribió tal cual; un mapa, solo si
  // pegó el enlace. Lo demás se inventa y se imprime sin abrir nada.
  origen.direccion = escrito(mensajes, contacto.direccion) ? 'dicho' : 'inventado';
  origen.maps = MAPA.test(textos(mensajes).join(' ')) && escrito(mensajes, contacto.maps) ? 'dicho' : 'inventado';

  origen.redes = 'inventado';
  contacto.redes = (Array.isArray(contacto.redes) ? contacto.redes : []).map((red) => ({
    ...red,
    origen: escrito(mensajes, red?.url) ? 'dicho' : 'inventado',
  }));

  contacto.origen = origen;
  return contacto;
}

// Qué datos de la página no son del cliente. El dueño del producto permite
// inventarlos para que la página no salga vacía, pero entonces se dice: es lo
// único que el cliente tiene que reemplazar antes de publicar. Va en la página de
// opciones y en el informe, nunca dentro de la página publicada.
export const NOMBRE_DEL_DATO = {
  telefono: 'teléfono',
  email: 'correo',
  direccion: 'dirección',
  redes: 'redes',
  testimonios: 'testimonios',
};

export function datosDeEjemplo(brief) {
  const origen = brief?.contacto?.origen || {};
  const campos = [];
  if (origen.telefono === 'inventado' || origen.whatsapp === 'inventado') campos.push(NOMBRE_DEL_DATO.telefono);
  if (origen.email === 'inventado') campos.push(NOMBRE_DEL_DATO.email);
  if (origen.direccion === 'inventado') campos.push(NOMBRE_DEL_DATO.direccion);
  if ((Array.isArray(brief?.contacto?.redes) ? brief.contacto.redes : []).some((red) => red?.origen === 'inventado')) {
    campos.push(NOMBRE_DEL_DATO.redes);
  }
  if ((Array.isArray(brief?.testimonios) ? brief.testimonios : []).some((testimonio) => testimonio?.origen === 'ejemplo')) {
    campos.push(NOMBRE_DEL_DATO.testimonios);
  }

  const frase = campos.length
    ? `Datos de ejemplo, para reemplazar por los tuyos antes de publicar: ${campos.join(', ')}.`
    : 'Ningún dato de la página es de ejemplo: todo lo escribió el cliente.';

  return { campos, frase };
}

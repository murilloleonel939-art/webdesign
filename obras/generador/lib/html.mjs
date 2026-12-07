// Utilidades de cadena y de escape. Sin criterio visual: aquí no se decide nada
// sobre rejillas, jerarquías ni proporciones.

const ENTIDADES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const esc = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);

// Defensa final de los enlaces de contacto. El brief ya normaliza al entrar,
// pero el render no se fía: si un número llegara con el enlace entero puesto
// («https://wa.me/573001234567»), anteponer el prefijo lo duplicaría.
export const soloDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

// Quita un prefijo que venga ya escrito: «tel:tel:+57…» y «mailto:mailto:…».
export const sinPrefijo = (valor, prefijo) =>
  String(valor ?? '')
    .trim()
    .replace(new RegExp(`^${prefijo}`, 'i'), '')
    .trim();

// Un teléfono de href no lleva espacios ni paréntesis.
export const valorTelefono = (valor) => sinPrefijo(valor, 'tel:').replace(/[\s()]/g, '');

export const palabras = (texto) =>
  String(texto ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

export const lista = (valor) => (Array.isArray(valor) ? valor : []);

// Un `puntos` del brief puede ser una cadena suelta o un par título/texto.
export const comoPunto = (punto) => {
  if (typeof punto === 'string') return { titulo: null, texto: punto };
  if (punto && typeof punto === 'object') {
    return {
      titulo: typeof punto.titulo === 'string' ? punto.titulo : null,
      texto: typeof punto.texto === 'string' ? punto.texto : null,
    };
  }
  return { titulo: null, texto: null };
};

export const puntosValidos = (puntos) =>
  lista(puntos)
    .map(comoPunto)
    .filter((p) => p.titulo || p.texto);

// Claves data-seccion en orden de documento: es lo que se pinta, no lo que se
// declara.
export const clavesDeSeccion = (html) =>
  [...String(html ?? '').matchAll(/data-seccion="([^"]+)"/g)].map((coincidencia) => coincidencia[1]);

// Número de dos dígitos para rótulos de orden. Determinista y sin locale.
export const dosDigitos = (n) => String(n).padStart(2, '0');

// Devuelve « class="x" alt="y"» con el espacio inicial, para escribir
// `<img${atributos(...)}>` sin que el nombre del atributo se pegue a la etiqueta.
export const atributos = (mapa) => {
  const pares = Object.entries(mapa || {})
    .filter(([, valor]) => valor !== null && valor !== undefined && valor !== false && valor !== '')
    .map(([clave, valor]) => (valor === true ? clave : `${clave}="${esc(valor)}"`));
  return pares.length ? ` ${pares.join(' ')}` : '';
};

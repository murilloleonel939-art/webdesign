// Lo que el cliente pidió, no lo que su sector suele tener.
//
// El fallo que esto corrige está medido: un encargo que decía «quiero una landing
// page para mi floristería» acabó con tres catálogos de tienda replicados, porque
// la búsqueda solo miraba el sector y la nota técnica. El cliente no pidió una
// tienda, y una tienda replicada sin productos es una pared de tarjetas iguales.
//
// Aquí se lee la intención de lo que escribió —mensajes del cliente y la frase de
// dirección de diseño— y se clasifica en tres clases cerradas:
//
//   landing  una sola página, sin menú, sin catálogo;
//   tienda   catálogo, carrito, «para vender»;
//   sitio    lo demás: no se estrecha la búsqueda.
//
// Sin modelo y sin listas de sectores: solo expresiones sobre el texto del
// encargo. La misma frase da siempre la misma clase.

export const CLASES = ['landing', 'tienda', 'sitio'];

// Tienda: se pide catálogo o carrito. El sustantivo suelto «tienda» no basta
// —«mi tienda de flores» es el local, no la web—, así que cuenta cuando es el
// objeto del encargo («quiero una tienda», «necesito mi tienda») o cuando lleva
// el adjetivo que la hace online.
const RX_TIENDA = new RegExp(
  [
    '\\btienda (?:online|en l[ií]nea|virtual|electr[oó]nica|con carrito)\\b',
    '\\be-?commerce\\b',
    '\\bcomercio electr[oó]nico\\b',
    '\\bcarrito(?: de compra)?s?\\b',
    '\\bcat[aá]logo(?: de productos)?\\b',
    '\\bpara vender\\b',
    '\\bvender (?:online|en l[ií]nea|por internet|por la web)\\b',
    '\\bventa online\\b',
    '\\bpasarela de pago\\b',
    '\\bcheckout\\b',
    '\\b(?:quiero|necesito|quisiera|hace falta|ser[ií]a|es) (?:una|mi|la) tienda\\b',
  ].join('|'),
  'i'
);

// Landing: una sola página, sin menú, sin catálogo.
const RX_LANDING = new RegExp(
  [
    '\\blanding(?: page)?\\b',
    '\\buna sola p[aá]gina\\b',
    '\\bp[aá]gina [uú]nica\\b',
    '\\bsin men[uú]\\b',
    '\\bone ?page\\b',
    '\\buna sola secci[oó]n\\b',
    '\\bp[aá]gina y ya\\b',
  ].join('|'),
  'i'
);

const texto = (valor) => String(valor ?? '').trim();

// Todo lo que el cliente escribió, en orden. Los mensajes del estudio no cuentan:
// son contexto nuestro, no palabras del cliente.
export function textoDelCliente(encargo, mensajes = []) {
  const piezas = [];
  for (const mensaje of Array.isArray(mensajes) ? mensajes : []) {
    if (mensaje?.rol !== 'cliente') continue;
    const dicho = texto(mensaje.texto);
    if (dicho) piezas.push(dicho);
  }
  const direccion = texto(encargo?.direccion_diseno?.frase);
  if (direccion) piezas.push(direccion);
  return piezas.join('\n');
}

// La clase del encargo. Tienda gana a landing: si pidió las dos cosas, lo que
// manda es lo que hay que construir, y una tienda admite una portada.
export function pedidoDe(encargo, mensajes = []) {
  const dicho = textoDelCliente(encargo, mensajes);
  const senales = {
    tienda: RX_TIENDA.test(dicho),
    landing: RX_LANDING.test(dicho),
  };

  let clase = 'sitio';
  if (senales.tienda) clase = 'tienda';
  else if (senales.landing) clase = 'landing';

  const motivos = [];
  if (senales.tienda) motivos.push('pidió tienda, catálogo o vender online');
  if (senales.landing) motivos.push('pidió una sola página, sin menú');

  return { clase, señales: senales, motivos, texto: dicho.slice(0, 600) };
}

// La zona que el cliente nombró dentro de la ciudad —«en Chapinero»—, si el
// encargo la guardó. Se acepta `zona`/`barrio` y también un alcance escrito con
// palabras, que es como llega a veces: «Laureles y el área metropolitana».
const ALCANCES_CERRADOS = new Set(['local', 'nacional', 'internacional']);
export const MAX_PALABRAS_ZONA = 4;

export function zonaDe(encargo) {
  const negocio = encargo?.negocio || {};
  for (const candidato of [negocio.zona, negocio.barrio, negocio.alcance]) {
    const limpio = texto(candidato);
    if (!limpio) continue;
    if (ALCANCES_CERRADOS.has(limpio.toLowerCase())) continue;
    const palabras = limpio.split(/\s+/).filter(Boolean);
    if (palabras.length > MAX_PALABRAS_ZONA) continue;
    return limpiarZona(limpio);
  }
  return '';
}

// «Chapinero, Bogotá» o «en Chapinero» no son un nombre de zona: se recorta a la
// primera pieza y se le quita la preposición.
function limpiarZona(valor) {
  const primera = String(valor).split(/[,;(]/)[0].trim();
  return primera.replace(/^(en|por|de|del)\s+/i, '').trim();
}

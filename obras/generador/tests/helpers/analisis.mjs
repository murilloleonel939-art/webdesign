// Lectura de la salida generada para poder compararla.
//
// Nada de esto juzga diseño: extrae del HTML y del CSS los datos que los tests
// necesitan para comprobar que dos estructuras no comparten esqueleto.

const escapado = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Fragmento completo del elemento que arranca en `inicio`, contando anidamiento.
export function fragmentoDesde(html, inicio, etiqueta) {
  const re = new RegExp(`<${etiqueta}\\b|</${etiqueta}>`, 'g');
  re.lastIndex = inicio;
  let profundidad = 0;
  let coincidencia;
  while ((coincidencia = re.exec(html))) {
    if (coincidencia[0].startsWith('</')) {
      profundidad -= 1;
      if (profundidad === 0) return html.slice(inicio, coincidencia.index + coincidencia[0].length);
    } else {
      profundidad += 1;
    }
  }
  return html.slice(inicio);
}

// Secciones del <main> en orden de documento, con su HTML.
export function seccionesDe(html) {
  const re = /<([a-zA-Z0-9]+)\b[^>]*data-seccion="([^"]+)"[^>]*>/g;
  const secciones = [];
  let coincidencia;
  while ((coincidencia = re.exec(html))) {
    secciones.push({
      clave: coincidencia[2],
      etiqueta: coincidencia[1],
      html: fragmentoDesde(html, coincidencia.index, coincidencia[1]),
    });
  }
  return secciones;
}

export const ordenDeSecciones = (html) => seccionesDe(html).map((s) => s.clave);

// Esqueleto de etiquetas y texto, sin atributos: dos estructuras distintas no
// pueden producir el mismo esqueleto para la misma sección del brief.
export function esqueleto(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<([a-zA-Z0-9]+)(\s[^>]*)?>/g, '<$1>')
    .replace(/<\/([a-zA-Z0-9]+)\s*>/g, '</$1>')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim();
}

export function etiquetasDeDisplay(html) {
  const etiquetas = [];
  const reH1 = /<h1\b[^>]*class="([^"]*)"/g;
  const reH2 = /<h2\b[^>]*class="([^"]*)"/g;
  let coincidencia;
  while ((coincidencia = reH1.exec(html))) etiquetas.push(coincidencia[1].split(/\s+/));
  while ((coincidencia = reH2.exec(html))) etiquetas.push(coincidencia[1].split(/\s+/));
  return etiquetas.flat().filter(Boolean);
}

// Devuelve el texto de todas las reglas cuyo selector menciona la clase dada.
export function reglasDeClase(css, clase) {
  const re = new RegExp(`([^{}]*\\.${escapado(clase)}[^{}]*)\\{([^}]*)\\}`, 'g');
  const trozos = [];
  let coincidencia;
  while ((coincidencia = re.exec(css))) trozos.push(coincidencia[2]);
  return trozos.join('\n');
}

export function claseDe(html, etiqueta) {
  const re = new RegExp(`<${etiqueta}\\b[^>]*class="([^"]+)"`);
  const coincidencia = html.match(re);
  return coincidencia ? coincidencia[1].split(/\s+/)[0] : null;
}

// Firma del tratamiento de foto, leída del CSS y del HTML generados:
// cómo se posiciona, si lleva borde grueso y si hay pie de foto en algún sitio.
export function firmaDeFoto(html, css, claveSeccion) {
  const seccion = seccionesDe(html).find((s) => s.clave === claveSeccion);
  const figura = seccion
    ? (seccion.html.match(/<figure\b[^>]*class="([^"]+)"/) || [])[1] || null
    : null;
  const reglas = figura ? reglasDeClase(css, figura.split(/\s+/)[0]) : '';

  const posicionada = /position:\s*absolute/.test(reglas) ? 'absoluta' : 'en-flujo';
  const conBorde = /border(?:-[a-z]+)?:\s*[2-9]px/.test(reglas) ? 'con-borde' : 'sin-borde';
  const conPie = /<figcaption/.test(html) ? 'con-pie' : 'sin-pie';

  return {
    figura,
    firma: `${posicionada}|${conBorde}|${conPie}`,
    posicionada,
    conBorde,
    conPie,
  };
}

// Pares únicos a partir de una lista, para comparar todos contra todos.
export function paresDelistas(lista) {
  const pares = [];
  for (let i = 0; i < lista.length; i += 1) {
    for (let j = i + 1; j < lista.length; j += 1) pares.push([lista[i], lista[j]]);
  }
  return pares;
}

// Lectura de la maqueta generada: reglas CSS por selector y texto que ve el
// visitante.
//
// Estos ayudantes existen para las pruebas de los defectos que solo se ven
// mirando la página: un bloque de foto que reserva alto de más, un título que cae
// en la columna estrecha de la rejilla, un crédito de banco de imágenes que no
// debe leerse. No juzgan diseño: extraen datos.

const sinComentariosCss = (css) => String(css ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

// Devuelve todas las reglas del CSS como { selectores, selector, decls }.
// Las reglas que viven dentro de un @media salen sueltas: para comprobar la
// maqueta lo que importa es la declaración, no en qué ancho se aplica.
export function reglasDe(css) {
  const limpio = sinComentariosCss(css);
  const reglas = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let coincidencia;
  while ((coincidencia = re.exec(limpio))) {
    const selector = coincidencia[1].trim().replace(/\s+/g, ' ');
    if (!selector) continue;
    const decls = {};
    for (const trozo of coincidencia[2].split(';')) {
      const dosPuntos = trozo.indexOf(':');
      if (dosPuntos < 0) continue;
      const propiedad = trozo.slice(0, dosPuntos).trim().toLowerCase();
      const valor = trozo.slice(dosPuntos + 1).trim();
      if (propiedad) decls[propiedad] = valor;
    }
    reglas.push({ selector, selectores: selector.split(',').map((s) => s.trim()), decls });
  }
  return reglas;
}

// Declaraciones efectivas de un selector exacto, con la última regla mandando.
export function declaracionesDe(css, selector) {
  const buscado = selector.trim().replace(/\s+/g, ' ');
  const salida = {};
  for (const regla of reglasDe(css)) {
    if (regla.selector !== buscado) continue;
    Object.assign(salida, regla.decls);
  }
  return salida;
}

// Texto que lee el visitante: sin comentarios, sin scripts, sin etiquetas.
export function textoVisible(html) {
  const sinOculto = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  return sinOculto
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

// Contenido de todos los comentarios HTML de la página.
export function comentariosDe(html) {
  return [...String(html ?? '').matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1].trim());
}

const VACIAS = ['p', 'div', 'span', 'figure', 'a', 'li', 'section', 'strong', 'em', 'h3'];

// Contenedores que ocupan sitio y no tienen nada dentro: el hueco que se ve como
// «aquí iba una imagen» o «aquí iba un teléfono».
export function contenedoresVacios(html) {
  const vacios = [];
  for (const etiqueta of VACIAS) {
    const re = new RegExp(`<${etiqueta}\\b[^>]*>((?:\\s|<!--[\\s\\S]*?-->)*)</${etiqueta}>`, 'g');
    let coincidencia;
    while ((coincidencia = re.exec(String(html ?? '')))) {
      vacios.push({ etiqueta, html: coincidencia[0].slice(0, 160) });
    }
  }
  return vacios;
}

const SIN_HIJOS = new Set(['img', 'br', 'input', 'meta', 'link', 'hr', 'source', 'area', 'col']);

// Recorre un fragmento y devuelve sus elementos en orden de documento, con su
// padre y el puesto que ocupan entre sus hermanos: sirve para saber si un título
// es hijo directo de su lista o va envuelto en otra cosa.
export function anatomia(html) {
  const elementos = [];
  const pila = [];
  const re = /<(\/?)([a-zA-Z0-9]+)\b([^>]*)>/g;
  let coincidencia;
  while ((coincidencia = re.exec(String(html ?? '')))) {
    const cierre = coincidencia[1] === '/';
    const etiqueta = coincidencia[2].toLowerCase();
    const atributos = coincidencia[3] || '';
    if (cierre) {
      for (let i = pila.length - 1; i >= 0; i -= 1) {
        if (pila[i].etiqueta === etiqueta) {
          pila.length = i;
          break;
        }
      }
      continue;
    }
    const padre = pila[pila.length - 1] || null;
    const hermanos = elementos.filter((e) => e.padre === padre);
    const clases = (atributos.match(/class="([^"]*)"/) || [null, ''])[1].split(/\s+/).filter(Boolean);
    const elemento = {
      etiqueta,
      clases,
      padre,
      indiceEntreHermanos: hermanos.length,
      posicion: coincidencia.index,
    };
    elementos.push(elemento);
    if (!SIN_HIJOS.has(etiqueta) && !atributos.trim().endsWith('/')) pila.push(elemento);
  }
  return elementos;
}

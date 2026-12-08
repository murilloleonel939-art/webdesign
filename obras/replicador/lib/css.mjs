// El CSS de la referencia, traído a casa.
//
// Se lee el texto real de las hojas (no la regla ya aplicada), porque al
// serializar el DOM las hojas externas no viajan con el HTML. Después se
// reescribe lo que no puede sobrevivir fuera del sitio original: fuentes,
// imágenes de fondo, @import y cualquier URL de su dominio.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const EXT_FUENTE = /\.(woff2?|ttf|eot|otf)(\?|#|$)/i;

// Pila del sistema: la familia de la referencia no se puede servir, así que se
// reescribe el nombre en la hoja a esta lista. Ni un archivo de fuera.
export const PILA_SISTEMA = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const EXT_IMAGEN = /\.(jpe?g|png|webp|avif|gif|svg)(\?|#|$)/i;

// Recolecta en la página, en orden de documento: una hoja externa y un <style>
// no valen lo mismo y el orden decide quién gana en la cascada.
export async function recolectarHojas(cdp, sessionId, evaluar) {
  return evaluar(
    cdp,
    sessionId,
    `(async () => {
      const salida = [];
      for (const el of Array.from(document.querySelectorAll('link[rel~="stylesheet"], style'))) {
        if (el.tagName === 'STYLE') {
          salida.push({ tipo: 'inline', href: null, texto: el.textContent || '' });
          continue;
        }
        const href = el.getAttribute('href') || '';
        if (!href) continue;
        const absoluta = el.href || href;
        let texto = null;
        try {
          const respuesta = await fetch(absoluta);
          if (respuesta.ok) texto = await respuesta.text();
        } catch {}
        salida.push({ tipo: 'externa', href: absoluta, texto });
      }
      return salida;
    })()`,
    { awaitPromise: true }
  );
}

// Deja cada hoja con su texto: lo que la página no pudo traer porque el
// documento es un archivo local se lee del disco; lo que es de otro dominio se
// descarta, porque no se puede reproducir sin pedirle permiso a un tercero.
export function resolverHojas(hojas, urlDocumento, { registrar = () => {} } = {}) {
  const origen = (() => {
    try {
      return new URL(urlDocumento).origin;
    } catch {
      return null;
    }
  })();

  const textos = [];
  for (const hoja of hojas || []) {
    if (hoja.tipo === 'inline') {
      if (hoja.texto && hoja.texto.trim()) textos.push(hoja.texto);
      continue;
    }
    const href = hoja.href || '';
    if (hoja.texto && hoja.texto.trim()) {
      textos.push(hoja.texto);
      continue;
    }
    if (href.startsWith('file:')) {
      try {
        textos.push(fs.readFileSync(fileURLToPath(href), 'utf8'));
        continue;
      } catch (error) {
        registrar('hoja local ilegible', `${href}: ${error.message}`);
        continue;
      }
    }
    const mismoOrigen = origen && href.startsWith(origen);
    registrar(mismoOrigen ? 'hoja sin texto' : 'hoja de otro dominio', href);
  }
  return textos;
}

// Reescribe la hoja ya reunida. `tomarFoto` devuelve la ruta de una foto nuestra
// para cada imagen de la referencia; si no quedan fotos, la declaración se cae.
export function reescribirCss(css, { tomarFoto, registrar = () => {} } = {}) {
  let salida = String(css || '');

  // @import: trae hojas de fuera, y ninguna se puede servir desde la carpeta.
  salida = salida.replace(/@import\s+(?:url\()?[^;]+;/gi, (fragmento) => {
    registrar('@import eliminado', fragmento.trim().slice(0, 90));
    return '';
  });

  // @font-face: los archivos de fuente viven en el servidor de la referencia y no
  // se pueden traer. Se guarda el nombre de la familia para sustituirla después
  // por una pila del sistema, que es lo que el navegador haría si no la
  // encontrara, pero escrito para que la copia no dependa de la suerte.
  const familias = [];
  salida = salida.replace(/@font-face\s*\{[^}]*\}/gi, (fragmento) => {
    const familia = (fragmento.match(/font-family\s*:\s*([^;]+)/i) || [])[1] || '';
    const limpia = familia.replace(/['"]/g, '').trim();
    if (limpia) familias.push(limpia);
    registrar('@font-face eliminada', limpia || 'sin nombre');
    return '';
  });

  for (const familia of familias) {
    const escapada = familia.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    salida = salida
      .replace(new RegExp(`(['"])${escapada}\\1`, 'gi'), PILA_SISTEMA)
      .replace(new RegExp(`(font-family\\s*:\\s*)${escapada}(\\s*[;}])`, 'gi'), `$1${PILA_SISTEMA}$2`);
  }

  // Declaraciones cuyo url() apunta a un archivo de fuente: fuera la declaración
  // entera, porque dejarla vacía rompe el bloque.
  salida = salida.replace(/[^;{}]*url\(\s*['"]?[^)]*\.(?:woff2?|ttf|eot|otf)[^)]*\)[^;{}]*;?/gi, (frag) => {
    registrar('declaración con fuente eliminada', frag.trim().slice(0, 80));
    return '';
  });

  // El resto de url(): data: se queda; una imagen se cambia por una nuestra; una
  // URL remota sin extensión se cae, porque no sabemos qué es.
  salida = salida.replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (fragmento, _c, destino) => {
    const limpio = String(destino || '').trim();
    if (!limpio) return 'none';
    if (limpio.startsWith('data:')) return fragmento;
    if (EXT_FUENTE.test(limpio)) return 'none';
    if (EXT_IMAGEN.test(limpio)) {
      const ruta = tomarFoto(limpio);
      if (ruta) return `url("${ruta}")`;
      registrar('imagen de fondo sin foto', limpio.slice(0, 90));
      return 'none';
    }
    registrar('url sin extensión eliminada', limpio.slice(0, 90));
    return 'none';
  });

  return salida.trim();
}

// Solo cuando la referencia atrapaba el scroll: una página que mide la ventana y
// lo que sobra lo mueve su script se queda en la primera pantalla en cuanto se
// quitan los scripts. Aquí recupera el alto de su contenido. Va con `!important`
// porque la hoja de la referencia suele declarar `100vh` y `overflow:hidden` con
// esa misma fuerza. Cuando la página ya se desplazaba sola, esto no se escribe.
export const CSS_SCROLL_SUELTO = `
/* ── Scroll atrapado, suelto ───────────────────────────────────────────── */
html, body {
  height: auto !important;
  max-height: none !important;
  overflow: visible !important;
}
`;

// Añade lo que trae el replicador: la marca compuesta, el formulario propio y el
// respeto a `prefers-reduced-motion`. Va al final para que gane en la cascada sin
// depender de la especificidad de la referencia.
export const CSS_PROPIO = `
/* ── Añadido por el replicador ─────────────────────────────────────────── */
.replicador-marca {
  display: inline-flex;
  align-items: center;
  font: 700 1.0625rem/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  letter-spacing: 0.01em;
  color: inherit;
  white-space: nowrap;
}
.replicador-formulario {
  display: grid;
  gap: 0.85rem;
  max-width: 34rem;
  margin-top: 1.75rem;
  font: inherit;
  color: inherit;
}
.replicador-campo {
  display: grid;
  gap: 0.35rem;
  font: 600 0.75rem/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  opacity: 0.9;
}
.replicador-campo input,
.replicador-campo select,
.replicador-campo textarea {
  font: 400 1rem/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  letter-spacing: normal;
  text-transform: none;
  padding: 0.6rem 0.75rem;
  border: 1px solid currentColor;
  border-radius: 0.4rem;
  background: transparent;
  color: inherit;
  opacity: 0.95;
}
.replicador-campo textarea {
  resize: vertical;
  min-height: 4.5rem;
}
.replicador-formulario button {
  justify-self: start;
  margin-top: 0.25rem;
  padding: 0.75rem 1.5rem;
  border: 1px solid currentColor;
  border-radius: 0.4rem;
  background: transparent;
  color: inherit;
  font: 700 0.9375rem/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  cursor: pointer;
}
.replicador-formulario button:hover {
  opacity: 0.85;
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }
}
`;

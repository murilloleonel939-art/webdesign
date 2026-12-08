// Pruebas de la reescritura del CSS, sin navegador: es una función pura y lo que
// se comprueba es que nada de la referencia sobreviva en la hoja de la copia.

import assert from 'node:assert/strict';
import test from 'node:test';

import { reescribirCss, resolverHojas } from '../lib/css.mjs';

test('el CSS no conserva fuentes, imágenes ni importaciones de la referencia', () => {
  const original = `
@import url("https://fuentes.ejemplo.com/tipografia.css");
@font-face { font-family: "Zilla Slab"; src: url("/fuentes/zilla.woff2") format("woff2"); }
body { font-family: "Zilla Slab", Georgia, serif; }
.hero { background-image: url("/img/portada.jpg"); }
.icono { background-image: url("data:image/svg+xml;base64,AAAA"); }
.fondo-raro { background-image: url(https://cdn.ejemplo.com/foto.png); }
`;

  const registro = [];
  const css = reescribirCss(original, {
    tomarFoto: () => 'img/nuestra-foto.jpg',
    registrar: (motivo, detalle) => registro.push({ motivo, detalle }),
  });

  assert.ok(!/@import/.test(css), 'quedó el @import');
  assert.ok(!/@font-face/.test(css), 'quedó el @font-face');
  assert.ok(!/Zilla Slab/.test(css), 'la familia de la referencia sobrevivió');
  assert.ok(/system-ui/.test(css), 'no se puso la pila del sistema');
  assert.ok(!/https?:/.test(css), 'quedó una URL remota');
  assert.ok(css.includes('url("img/nuestra-foto.jpg")'), 'la imagen no se sustituyó');
  assert.ok(css.includes('data:image/svg+xml'), 'se perdió un data: que sí se puede conservar');
  assert.ok(registro.some((r) => /@font-face/.test(r.motivo)));
  assert.ok(registro.some((r) => /@import/.test(r.motivo)));
});

test('las hojas de otro dominio se descartan y las locales se leen del disco', () => {
  const registro = [];
  const textos = resolverHojas(
    [
      { tipo: 'inline', href: null, texto: 'body{color:red}' },
      { tipo: 'externa', href: 'https://otro-dominio.test/x.css', texto: null },
      { tipo: 'externa', href: 'file:///no/existe/hoja.css', texto: null },
      { tipo: 'externa', href: 'https://midominio.test/mia.css', texto: 'p{margin:0}' },
    ],
    'https://midominio.test/pagina/',
    { registrar: (motivo) => registro.push(motivo) }
  );

  assert.deepEqual(textos, ['body{color:red}', 'p{margin:0}']);
  assert.ok(registro.includes('hoja de otro dominio'));
  assert.ok(registro.includes('hoja local ilegible'));
});

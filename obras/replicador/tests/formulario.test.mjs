// El formulario de la referencia envía a un endpoint ajeno. La salida tiene que
// llevar el nuestro: nombre, teléfono, tema y mensaje, sin action remota.
//
// La página real guardada como fixture no trae formulario (cotiza por WhatsApp),
// así que esta regla se prueba con una página reducida que sí lo trae.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { replicar } from '../replicar.mjs';
import { escribirFixtureConFormulario } from './helpers/formulario-fixture.mjs';
import { BRIEF, FOTOS, temporal, textoPlano } from './helpers/entorno.mjs';

const BRIEF_JSON = JSON.parse(fs.readFileSync(BRIEF, 'utf8'));

let resultado = null;

test('el formulario es el nuestro', async () => {
  const pagina = escribirFixtureConFormulario(temporal('form'));
  const salida = temporal('form-salida');
  const corrida = await replicar({
    url: `file://${pagina}`,
    rutaBrief: BRIEF,
    carpetaFotos: FOTOS,
    carpetaSalida: salida,
  });
  resultado = { ...corrida, html: fs.readFileSync(corrida.escrito.index, 'utf8') };

  const formularios = [...resultado.html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((m) => m[0]);
  assert.equal(formularios.length, 1, 'debe quedar exactamente un formulario');
  const form = formularios[0];

  // Los campos son los nuestros, con sus nombres.
  for (const campo of ['nombre', 'telefono', 'tema', 'mensaje']) {
    assert.match(form, new RegExp(`name="${campo}"`), `falta el campo ${campo}`);
  }
  assert.ok(!/name="correo"/.test(form), 'quedó el campo de correo de la referencia');
  assert.ok(!/formsubmit\.example\.com/i.test(resultado.html), 'el formulario sigue enviando a un endpoint ajeno');
  assert.match(form, /action="#consulta"/);

  // Y el resto de la página tampoco conserva el endpoint ni el formulario viejo.
  assert.ok(!/action="https?:/i.test(resultado.html), 'quedó un action remoto');

  // El texto del formulario no lo pisó el barrido general.
  const texto = textoPlano(resultado.html);
  assert.ok(texto.includes('Nombre') && texto.includes('Teléfono'), 'las etiquetas del formulario se perdieron');
  assert.ok(texto.includes(BRIEF_JSON.consulta.boton), 'falta el botón del brief');
});

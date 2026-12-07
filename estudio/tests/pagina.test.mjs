// El panel de la corrida cuenta lo que de verdad se midió. Un sitio que falló no
// es un sitio medido: decir lo contrario mientras se trabaja es la misma
// mentira que la frase del informe.
import assert from 'node:assert/strict';
import test from 'node:test';

import { paginaChat } from '../lib/pagina.mjs';

const sesion = (trabajo) => ({
  id: 'abc-123',
  estado: 'trabajando',
  mensajes: [],
  encargo: null,
  obra: null,
  trabajo: { fase: 'midiendo', detalle: 'Midiendo los sitios encontrados', ...trabajo },
});

test('el panel no cuenta como medido un sitio que falló', () => {
  const html = paginaChat(
    sesion({
      mediciones: [
        { url: 'https://a.com/', ok: true, nota: 8 },
        { url: 'https://b.com/', ok: false, nota: null, error: 'Timeout de 60 s' },
      ],
    })
  );
  assert.match(html, /1 de 2 sitios medidos/);
  assert.doesNotMatch(html, /<li>2 sitios medidos<\/li>/, 'cuenta el intento como medición buena');
});

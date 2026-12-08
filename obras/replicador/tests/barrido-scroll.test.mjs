// Pruebas de los dos defectos del replicador:
//
//   1. el barrido final no puede rellenar nodos que viven dentro de un bloque ya
//      sustituido (el `span` de color de un titular recibía otro texto y quedaba
//      pegado detrás del nuestro);
//   2. una referencia que atrapa el scroll (`height:100vh; overflow:hidden` y un
//      script que mueve el contenido) no puede quedarse en la primera pantalla
//      cuando se le quitan los scripts.
//
// La fixture `pagina-atrapada.html` trae las dos cosas: la ventana atrapada con
// un titular que lleva un `span` dentro, y secciones detrás.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { replicar } from '../replicar.mjs';
import { cargarBrief } from '../lib/brief.mjs';
import {
  abrirPagina,
  cerrarPagina,
  evaluar,
  lanzarNavegador,
  navegarYEsperar,
} from '../../../calificador/lib/cdp.mjs';
import { BRIEF, FOTOS, RAIZ, frases, temporal, textoPlano } from './helpers/entorno.mjs';

const FIXTURE = path.join(RAIZ, 'tests', 'fixtures', 'pagina-atrapada.html');
const URL_FIXTURE = `file://${FIXTURE}`;

let corrida = null;

// Una sola corrida para todas las comprobaciones: cada corrida abre dos veces el
// navegador (la referencia y la réplica).
function correr() {
  if (!corrida) {
    const salida = temporal('atrapada');
    corrida = replicar({
      url: URL_FIXTURE,
      rutaBrief: BRIEF,
      carpetaFotos: FOTOS,
      carpetaSalida: salida,
    }).then(({ informe, escrito }) => {
      const html = fs.readFileSync(escrito.index, 'utf8');
      const css = fs.readFileSync(escrito.estilos, 'utf8');
      return {
        informe,
        escrito,
        dir: salida,
        index: escrito.index,
        html,
        css,
        texto: textoPlano(html),
        textoReferencia: textoPlano(fs.readFileSync(FIXTURE, 'utf8')),
      };
    });
  }
  return corrida;
}

// Abre la réplica escrita y mide lo que ve el usuario: alto del documento y si
// de verdad se puede desplazar.
async function medirReplica(index) {
  const navegador = await lanzarNavegador();
  try {
    const { targetId, sessionId } = await abrirPagina(navegador.cdp, { ancho: 1440, alto: 900 });
    try {
      await navegarYEsperar(navegador.cdp, sessionId, pathToFileURL(index).href);
      return await evaluar(
        navegador.cdp,
        sessionId,
        `(() => {
          window.scrollTo(0, 600);
          const desplazado = window.scrollY;
          window.scrollTo(0, 0);
          const h1 = document.querySelector('h1');
          const pantalla = document.querySelector('.pantalla');
          return {
            ventana: window.innerHeight,
            alto: document.documentElement.scrollHeight,
            desplazado,
            h1: h1 ? h1.textContent.replace(/\\s+/g, ' ').trim() : '',
            h1Alto: h1 ? Math.round(h1.getBoundingClientRect().height) : 0,
            pantallaRecorta: pantalla ? pantalla.scrollHeight > pantalla.clientHeight + 2 : null,
            overflowHtml: getComputedStyle(document.documentElement).overflowY,
          };
        })()`
      );
    } finally {
      await cerrarPagina(navegador.cdp, targetId);
    }
  } finally {
    await navegador.cerrar();
  }
}

const soloTexto = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('el scroll atrapado se suelta: el documento crece y se desplaza', async () => {
  const { informe, css, index } = await correr();

  assert.equal(informe.scroll.atrapado, true, 'no vio que la referencia atrapaba el scroll');
  assert.ok(
    informe.scroll.soltados.some((s) => /pantalla/.test(s.clase)),
    'no anotó el contenedor que recortaba'
  );
  assert.match(css, /height: auto !important/, 'la hoja no suelta el alto de la ventana');

  const antes = informe.medidas.antes.altoDocumento;
  const despues = informe.medidas.despues.altoDocumento;
  assert.ok(despues > antes + 200, `la réplica sigue midiendo la ventana: ${antes} → ${despues}`);

  // Y abierta de verdad: más alta que la ventana y con desplazamiento real.
  const medida = await medirReplica(index);
  assert.ok(medida.alto > medida.ventana + 200, `el documento mide ${medida.alto} en una ventana de ${medida.ventana}`);
  assert.ok(medida.desplazado > 0, 'la página no se desplaza: scrollY se queda en 0');
  assert.equal(medida.overflowHtml, 'visible', 'el html sigue recortando');
});

test('el contenido que estaba dentro del contenedor atrapado sigue presente', async () => {
  const { texto, index } = await correr();
  const brief = cargarBrief(BRIEF);

  assert.ok(texto.includes(brief.titular), 'falta el titular que vivía dentro de la ventana');
  assert.ok(texto.includes(brief.secciones[0].titulo), 'falta la primera área');

  const medida = await medirReplica(index);
  assert.ok(medida.h1Alto > 0, 'el titular se quedó sin caja');
  assert.equal(medida.pantallaRecorta, false, 'el contenedor atrapado sigue recortando su contenido');
});

test('un titular sustituido no recibe texto añadido después', async () => {
  const { html } = await correr();
  const brief = cargarBrief(BRIEF);

  const encontrado = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  assert.ok(encontrado, 'la página quedó sin titular');

  // Sin etiquetas dentro: el `span` que la referencia metía en el titular ya no
  // está, y no hay texto nuestro pegado detrás del titular.
  assert.ok(!/<[a-z]/i.test(encontrado[1]), `el titular conserva marcado dentro: ${encontrado[1]}`);
  assert.equal(soloTexto(encontrado[1]), brief.titular, 'el titular no es exactamente el del brief');
});

test('un párrafo sustituido tampoco recibe texto añadido después', async () => {
  const { html } = await correr();
  const brief = cargarBrief(BRIEF);

  const encontrado = /<p class="intro"[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  assert.ok(encontrado, 'la portada quedó sin entradilla');
  assert.ok(!/<[a-z]/i.test(encontrado[1]), `la entradilla conserva marcado dentro: ${encontrado[1]}`);

  const nuestros = new Set([brief.entradilla, ...brief.pools.parrafos].filter(Boolean).map(soloTexto));
  assert.ok(
    nuestros.has(soloTexto(encontrado[1])),
    `la entradilla no es un párrafo nuestro: «${soloTexto(encontrado[1])}»`
  );
});

test('el barrido sigue rellenando lo que de verdad quedó sin sustituir', async () => {
  const { texto, html, textoReferencia } = await correr();
  const brief = cargarBrief(BRIEF);

  // El pie no lo toca ninguna otra pasada: lo rellena el barrido o se queda con
  // el texto de la referencia.
  assert.ok(texto.includes(`${brief.marca} · ${brief.contacto.ciudad}`), 'el copyright del pie no se sustituyó');

  // Ni huecos vacíos ni frases de la referencia: se rellena, no se vacía.
  const vacios = [...html.matchAll(/<([a-z0-9]+)[^>]*\sdata-replicado[^>]*>\s*<\/\1>/gi)].map((m) => m[0]);
  assert.deepEqual(vacios, [], 'quedaron bloques replicados y vacíos');

  const enMinusculas = texto.toLowerCase();
  const sobreviven = frases(textoReferencia).filter((frase) => enMinusculas.includes(frase.toLowerCase()));
  assert.deepEqual(sobreviven, [], 'quedaron frases de la referencia');
});

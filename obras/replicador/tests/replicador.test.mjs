// Pruebas del replicador sobre la fixture local (una página real del sector
// guardada con su CSS y sus fotos). No tocan la red.
//
// La comparación de composición se hace con el mismo código que midió la
// referencia: `medirEnPagina` corre en las dos páginas.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { replicar } from '../replicar.mjs';
import { cargarBrief } from '../lib/brief.mjs';
import { correr, FOTOS, frases, temporal, URL_FIXTURE } from './helpers/entorno.mjs';

const BRIEF = JSON.parse(fs.readFileSync(new URL('./fixtures/brief-taller.json', import.meta.url)));
const RUTA_BRIEF = new URL('./fixtures/brief-taller.json', import.meta.url).pathname;

// La réplica no puede *añadir* bloques ni reordenarlos; sí puede perder alguno,
// porque lo que no se puede reproducir se quita a propósito y queda en el
// informe. Por eso se compara como subsecuencia y cuánto se perdió se cuenta.
function esSubsecuencia(menor, mayor) {
  let i = 0;
  for (const pieza of mayor) {
    if (i < menor.length && menor[i] === pieza) i += 1;
  }
  return i === menor.length;
}

test('reproduce secciones y columnas', async () => {
  const { informe } = await correr();
  const antes = informe.medidas.antes;
  const despues = informe.medidas.despues;

  assert.equal(despues.secciones, antes.secciones, 'el número de secciones cambió');
  assert.deepEqual(despues.columnas, antes.columnas, 'la estructura de columnas por sección cambió');
  assert.equal(despues.huecos, antes.huecos, 'cambió el número de huecos de imagen');

  // Mismo orden de bloques, salvo lo que el informe dice haber quitado.
  const quitados = informe.quitado.filter((q) => /incrustado|iframe|envoltorio/.test(q.motivo)).length;
  assert.ok(quitados > 0, 'la fixture tiene un incrustado y el informe debe registrarlo');
  for (const [i, antesSeccion] of antes.orden.entries()) {
    const despuesSeccion = despues.orden[i];
    assert.ok(
      esSubsecuencia(despuesSeccion, antesSeccion),
      `la sección ${i} cambió el orden de bloques: ${antesSeccion} → ${despuesSeccion}`
    );
    assert.ok(
      antesSeccion.length - despuesSeccion.length <= quitados,
      `la sección ${i} perdió más bloques de los que el informe declara`
    );
  }

  // Las imágenes conservan caja y ajuste: mismo ancho y mismo object-fit por
  // hueco. El alto puede crecer si nuestro texto es más largo que el original,
  // porque la columna manda.
  for (const [i, antesSeccion] of antes.imagenes.entries()) {
    const despuesSeccion = despues.imagenes[i];
    assert.equal(despuesSeccion.length, antesSeccion.length, `la sección ${i} cambió de número de imágenes`);
    for (const [j, antesImagen] of antesSeccion.entries()) {
      const despuesImagen = despuesSeccion[j];
      assert.ok(
        Math.abs(despuesImagen.ancho - antesImagen.ancho) <= 1,
        `la imagen ${j} de la sección ${i} cambió de ancho: ${antesImagen.ancho} → ${despuesImagen.ancho}`
      );
      assert.equal(despuesImagen.ajuste, antesImagen.ajuste, `la imagen ${j} de la sección ${i} cambió de object-fit`);
    }
  }
});

test('sustituye todos los textos', async () => {
  const { texto, textoReferencia } = await correr();
  const enMinusculas = texto.toLowerCase();

  const sobreviven = frases(textoReferencia).filter((frase) => enMinusculas.includes(frase.toLowerCase()));
  assert.deepEqual(sobreviven, [], 'quedaron frases literales de la referencia');

  // Y lo nuestro está, en los sitios que le toca.
  assert.ok(texto.includes(BRIEF.propuesta.titular), 'falta nuestro titular');
  assert.ok(texto.includes(BRIEF.propuesta.entradilla), 'falta nuestra entradilla');
  for (const area of BRIEF.areas) {
    assert.ok(texto.includes(area.titulo), `falta el título del área ${area.id}`);
  }
  assert.ok(texto.includes(BRIEF.accion.texto), 'falta el texto de nuestra llamada');
  assert.ok(texto.includes(BRIEF.negocio.nombre), 'falta el nombre del negocio');
});

test('sustituye todas las imágenes', async () => {
  const { html, informe, dir } = await correr();

  const fuentes = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/gi)].map((m) => m[1]);
  assert.ok(fuentes.length > 0, 'la página quedó sin imágenes');
  for (const src of fuentes) {
    assert.match(src, /^img\/[\w.-]+\.(jpe?g|png|webp|avif)$/i, `imagen no sustituida: ${src}`);
    assert.ok(fs.existsSync(path.join(dir, src)), `la imagen ${src} no se copió a la salida`);
  }
  assert.ok(!/srcset=/i.test(html), 'quedaron srcset apuntando a la referencia');
  assert.ok(!/logo\.webp|servicio\.jpeg/i.test(html), 'quedaron imágenes de la referencia');

  // Los huecos son los mismos que en la referencia y cada img lleva nuestro alt.
  assert.equal(informe.imagenes.length, fuentes.length);
  const alts = new Set(BRIEF.fotos.map((f) => f.alt));
  for (const alt of [...html.matchAll(/<img\b[^>]*\balt="([^"]*)"/gi)].map((m) => m[1])) {
    assert.ok(alts.has(alt), `alt ajeno: ${alt}`);
  }
});

test('no deja scripts', async () => {
  const { html } = await correr();
  assert.ok(!/<script\b/i.test(html), 'quedó un <script>');
  assert.ok(!/<noscript\b/i.test(html), 'quedó un <noscript>');
  assert.ok(!/<iframe\b/i.test(html), 'quedó un <iframe>');
  assert.ok(!/javascript:/i.test(html), 'quedó un enlace javascript:');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'quedó un manejador en línea');
  assert.ok(!/data-cf-beacon|googletagmanager|google-analytics/i.test(html), 'quedó un píxel de analítica');
});

test('no deja URLs del dominio original', async () => {
  const { html, css, informe } = await correr();
  const dominio = informe.referencia.dominio;

  for (const [nombre, contenido] of [
    ['index.html', html],
    ['css/estilo.css', css],
  ]) {
    assert.ok(!contenido.includes(dominio), `${nombre} menciona ${dominio}`);
    assert.ok(!/aranautos\/|talleraranautooswg|cloudflareinsights|wa\.me/i.test(contenido), `${nombre} conserva una URL del sitio original`);
    assert.ok(!/url\(\s*['"]?https?:/i.test(contenido), `${nombre} conserva un url() remoto`);
  }

  // Todo lo que enlaza o carga apunta a dentro de la carpeta o a un ancla.
  const destinos = [...html.matchAll(/\b(?:src|href)="([^"]*)"/gi)].map((m) => m[1]);
  for (const destino of destinos) {
    assert.ok(
      destino === '' || destino.startsWith('#') || /^(img|css)\//.test(destino),
      `enlace fuera de la carpeta: ${destino}`
    );
  }
});

test('quita lo que no puede reproducir y lo informa', async () => {
  const { informe, html } = await correr();
  const motivos = informe.quitado.map((q) => q.motivo);

  assert.ok(motivos.some((m) => /iframe|incrustado/.test(m)), 'no informa del incrustado que quitó');
  assert.ok(motivos.some((m) => /script/.test(m)), 'no informa de los scripts que quitó');
  assert.ok(
    motivos.some((m) => /horario/.test(m)),
    'el brief no trae horario: el bloque había que quitarlo y decirlo'
  );
  assert.ok(informe.quitado.every((q) => typeof q.motivo === 'string' && q.motivo.length > 3));
  assert.ok(!/iframe/i.test(html), 'informa que quitó el incrustado pero el incrustado sigue');
});

test('determinista: dos corridas, mismo hash', async () => {
  const primera = await correr();
  const salida = temporal('fixture-determinismo');
  const { escrito } = await replicar({
    url: URL_FIXTURE,
    rutaBrief: new URL('./fixtures/brief-taller.json', import.meta.url).pathname,
    carpetaFotos: FOTOS,
    carpetaSalida: salida,
  });

  assert.equal(escrito.huella, primera.informe.salida.huella, 'la huella de la salida cambió entre corridas');
  assert.deepEqual(
    escrito.archivos.map((a) => `${a.ruta}:${a.sha256}`),
    primera.informe.salida.archivos.map((a) => `${a.ruta}:${a.sha256}`)
  );
  assert.equal(fs.readFileSync(path.join(salida, 'index.html'), 'utf8'), primera.html);
  assert.equal(fs.readFileSync(path.join(salida, 'css', 'estilo.css'), 'utf8'), primera.css);
});

test('el barrido no pega texto detrás de lo ya sustituido', async () => {
  const { html } = await correr();
  const brief = cargarBrief(RUTA_BRIEF);

  // Todo titular de la réplica es UN texto nuestro. Si el barrido hubiera
  // rellenado un nodo dentro de un bloque ya sustituido, aquí aparecería una
  // mezcla —el «… se arregla: Motos Mecánica general …» de la propuesta B—.
  const nuestros = new Set(
    [
      brief.titular,
      brief.entradilla,
      brief.marca,
      brief.accion.texto,
      ...brief.pools.titulos,
      ...brief.pools.rotulos,
      ...brief.pools.parrafos,
      ...brief.pools.acciones,
      ...brief.pools.cifras,
      ...brief.secciones.flatMap((s) => [
        s.titulo,
        s.rotulo,
        ...(s.items || []).map((p) => (p && p.titulo) || p),
        ...(s.etiquetas || []),
      ]),
    ]
      .filter(Boolean)
      .map((t) => String(t).replace(/\s+/g, ' ').trim())
  );

  const titulos = [...html.matchAll(/<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi)];
  assert.ok(titulos.length >= 3, 'la réplica quedó sin titulares');
  for (const [, tag, dentro] of titulos) {
    const texto = dentro.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    assert.ok(nuestros.has(texto), `el ${tag} mezcla nuestro texto con otro: «${texto}»`);
  }
});

test('una página que ya se desplazaba no se toca', async () => {
  const { informe, css } = await correr();

  assert.equal(informe.scroll.atrapado, false, 'marcó como atrapada una página que scrollea sola');
  assert.ok(!/Scroll atrapado, suelto/.test(css), 'metió la neutralización del scroll donde no hace falta');

  const antes = informe.medidas.antes.altoDocumento;
  const despues = informe.medidas.despues.altoDocumento;
  assert.ok(despues > 1800, `la página del taller se acortó: ${despues}`);
  assert.ok(
    Math.abs(despues - antes) / antes < 0.2,
    `el alto del taller cambió más de lo que cambia el texto: ${antes} → ${despues}`
  );
});

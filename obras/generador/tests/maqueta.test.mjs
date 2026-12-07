// Los defectos que se vieron mirando una obra publicada, fijados como pruebas.
//
// El brief es el de un taller mecánico en Medellín, sin datos de contacto: es el
// caso que destapó los cuatro. Cada prueba falla por la razón que se describe en
// su nombre, no por «el HTML cambió».
//
// Lo que aquí se comprueba es la maqueta de las tres estructuras generada en
// este contenedor. Ninguna de estas pruebas abre un navegador: la obra real se
// verifica después del despliegue.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cargarBrief } from '../lib/brief.mjs';
import { documento } from '../generar.mjs';
import { seccionesDe } from './helpers/analisis.mjs';
import {
  reglasDe,
  declaracionesDe,
  textoVisible,
  comentariosDe,
  contenedoresVacios,
  anatomia,
} from './helpers/maqueta.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const NOMBRES = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

const brief = cargarBrief(path.join(RAIZ, 'tests', 'fixtures', 'taller-mecanico.json'));

const paginas = [];
for (const nombre of NOMBRES) {
  const modulo = await import(path.join(RAIZ, 'estructuras', nombre, 'render.mjs'));
  const css = fs.readFileSync(path.join(RAIZ, 'estructuras', nombre, 'estilos.css'), 'utf8');
  const render = modulo.render(brief, { dimensiones: new Map(), ancla: '#' });
  paginas.push({
    nombre,
    css,
    cuerpo: render.cuerpo,
    html: documento({ brief, estructura: modulo, cuerpo: render.cuerpo }),
  });
}

const de = (nombre) => paginas.find((p) => p.nombre === nombre);

// ─── A. el bloque de foto que se estira y deja un hueco vacío ───────────────

test('A: ningún bloque de foto reserva más alto que la proporción que declara', () => {
  // El <img> sale con width/height del archivo. Si la hoja declara aspect-ratio
  // y no fija height, el atributo height manda: un 1600x1067 se pinta a 1067 px
  // de alto en una caja de 904 y el bloque queda como un rectángulo vacío del
  // tamaño de la foto, que es lo que se ve como «una imagen que no cargó».
  let revisados = 0;

  for (const pagina of paginas) {
    for (const figura of [...pagina.html.matchAll(/<figure\b[^>]*class="([^"]*)"[^>]*>/g)]) {
      const clases = figura[1].split(/\s+/).filter(Boolean);

      // Un bloque de foto sin imagen es el mismo hueco con otro origen.
      const resto = pagina.html.slice(figura.index);
      const cierre = resto.indexOf('</figure>');
      assert.ok(
        /<img\b/.test(resto.slice(0, cierre)),
        `${pagina.nombre}: la figura «${figura[1]}» se emite sin imagen`
      );

      for (const clase of clases) {
        const reglas = declaracionesDe(pagina.css, `.${clase} img`);
        if (!reglas['aspect-ratio']) continue;
        revisados += 1;
        assert.ok(
          reglas.height,
          `${pagina.nombre}: «.${clase} img» declara aspect-ratio (${reglas['aspect-ratio']}) sin fijar height, ` +
            'así que el alto lo pone el atributo height del <img> y el bloque se estira hasta el tamaño del archivo'
        );
      }
    }
  }

  assert.ok(
    revisados >= 3,
    `solo se revisaron ${revisados} bloques de foto con proporción declarada: la prueba se quedaría corta`
  );
});

// ─── B. los pasos apilados en la columna del icono ─────────────────────────

test('B: en los pasos, el título ocupa la columna ancha y no se apila palabra por palabra', () => {
  // La fila del paso es una rejilla de dos pistas: la estrecha para el icono y la
  // ancha para el texto. Con más hijos que columnas, la rejilla coloca la
  // colocación automática el tercero en la pista estrecha de la fila siguiente:
  // ese hijo se queda con el ancho de la pista y el título se apila palabra por
  // palabra en lo que sobra. Por eso, en cuanto la fila tiene más hijos que
  // pistas, cada hijo que no es el primero se declara en la columna 2.
  const estrecha = (pista) => {
    const valor = String(pista || '').trim();
    if (!valor) return false;
    if (valor === 'auto' || valor === 'min-content' || valor === 'max-content') return true;
    const pixeles = valor.match(/^(\d+(?:\.\d+)?)px$/);
    return pixeles ? Number(pixeles[1]) <= 150 : false;
  };

  let filasRevisadas = 0;

  for (const pagina of paginas) {
    const seccion = seccionesDe(pagina.html).find((s) => s.clave === 'proceso');
    assert.ok(seccion, `${pagina.nombre}: no hay sección de proceso`);

    const lista = seccion.html.match(/<(ol|ul)\b[^>]*class="([^"]+)"[^>]*>/);
    assert.ok(lista, `${pagina.nombre}: los pasos no van en una lista con clase`);

    const claseLista = lista[2].split(/\s+/)[0];
    const items = [...seccion.html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
    assert.ok(items.length >= 2, `${pagina.nombre}: hacen falta al menos dos pasos, hay ${items.length}`);

    // Los pasos son hermanos de una misma lista: si cada uno fuera su propio
    // contenedor, no habría rejilla que compartir.
    assert.equal(
      [...seccion.html.matchAll(/<(ol|ul)\b[^>]*>/g)].length,
      1,
      `${pagina.nombre}: los pasos están repartidos en más de una lista`
    );

    const rejilla = declaracionesDe(pagina.css, `.${claseLista} li`);
    if (!/grid/.test(rejilla.display || '')) continue;

    const pistas = String(rejilla['grid-template-columns'] || '').match(/(?:minmax\([^)]*\)|[\w%.]+)/g) || [];
    if (!estrecha(pistas[0])) continue;

    filasRevisadas += 1;

    const elementos = anatomia(`<li>${items[0]}</li>`);
    const fila = elementos[0];
    assert.equal(fila.etiqueta, 'li', `${pagina.nombre}: el paso no es un <li>`);
    const hijos = elementos.filter((e) => e.padre === fila);
    const dentro = (elemento) => {
      for (let padre = elemento.padre; padre; padre = padre.padre) if (padre === fila) return true;
      return false;
    };
    const titulo = elementos.find((e) => (e.etiqueta === 'h3' || e.etiqueta === 'h2') && dentro(e));
    assert.ok(titulo, `${pagina.nombre}: el paso no tiene título`);

    // Con una pista por hijo no hay desbordamiento posible: la rejilla reparte
    // una columna a cada uno.
    if (hijos.length <= pistas.length) continue;

    const reglas = reglasDe(pagina.css).filter(
      (regla) => regla.decls['grid-column'] && /^2\b/.test(regla.decls['grid-column'].trim())
    );
    const pinado = (hijo) =>
      reglas.some((regla) =>
        regla.selectores.some(
          (selector) =>
            selector.includes(`.${claseLista}`) &&
            (new RegExp(`\\b${hijo.etiqueta}\\b`).test(selector) ||
              hijo.clases.some((clase) => clase && selector.includes(`.${clase}`)))
        )
      );

    const sueltos = hijos.slice(1).filter((hijo) => !pinado(hijo));
    assert.deepEqual(
      sueltos.map((hijo) => `${hijo.etiqueta}.${hijo.clases.join('.')}`),
      [],
      `${pagina.nombre}: en «.${claseLista} li» (pistas: ${rejilla['grid-template-columns']}) estos hijos no se declaran en la ` +
        'columna ancha; el que cae en la pista estrecha se queda sin ancho y su texto se apila vertical'
    );
  }

  assert.ok(filasRevisadas >= 3, `solo se revisaron ${filasRevisadas} filas de paso: la prueba se quedaría corta`);
});

// ─── D. el crédito de banco de imágenes en el pie ──────────────────────────

test('D: el crédito de la biblioteca no se lee en la página, pero queda en el fuente', () => {
  for (const pagina of paginas) {
    const visible = textoVisible(pagina.html);
    assert.ok(
      !/unsplash/i.test(visible),
      `${pagina.nombre}: el texto visible nombra a Unsplash: «${(visible.match(/.{0,60}unsplash.{0,40}/i) || [''])[0]}»`
    );
    assert.ok(
      !/fotograf[íi]as de/i.test(visible),
      `${pagina.nombre}: el pie se lee como un banco de imágenes`
    );

    // La licencia exige atribución: se cumple en el fuente, no en la cara del
    // visitante. Si se borrara del todo, la página quedaría sin atribución.
    const atribucion = comentariosDe(pagina.html).some(
      (comentario) => /unsplash/i.test(comentario) && /Mike Schmidt/.test(comentario)
    );
    assert.ok(atribucion, `${pagina.nombre}: no queda la atribución de las fotos en un comentario del fuente`);
  }
});

// ─── E. sin datos de contacto ─────────────────────────────────────────────

test('E: sin datos de contacto no queda un hueco ni se promete un canal que no existe', () => {
  const PROMESA_DE_CANAL = /hablar con|escr[íi]benos|cont[áa]ctanos|ll[áa]manos|llamar al/i;

  for (const pagina of paginas) {
    assert.deepEqual(
      contenedoresVacios(pagina.html).map((v) => v.html),
      [],
      `${pagina.nombre}: hay contenedores sin contenido`
    );

    const visible = textoVisible(pagina.html);
    assert.ok(
      !PROMESA_DE_CANAL.test(visible),
      `${pagina.nombre}: la página anuncia un canal de contacto que el encargo no dio`
    );

    // Ni un mapa ni un teléfono vacíos: un href sin destino es el hueco con
    // forma de enlace.
    for (const enlace of pagina.html.matchAll(/<a\b[^>]*href="([^"]*)"/g)) {
      assert.ok(
        enlace[1].trim() && enlace[1].trim() !== '#',
        `${pagina.nombre}: enlace sin destino («${enlace[1]}»)`
      );
    }
    assert.ok(!/href="tel:/i.test(pagina.html), `${pagina.nombre}: se emite un teléfono que no consta`);
    assert.ok(!/wa\.me/i.test(pagina.html), `${pagina.nombre}: se emite un WhatsApp que no consta`);

    // El formulario sigue siendo el canal: existe, apunta a la consulta y tiene
    // su botón con texto.
    assert.match(pagina.html, /<form\b[^>]*action="#consulta"/, `${pagina.nombre}: falta el formulario`);
    const boton = pagina.html.match(/<button\b[^>]*>([\s\S]*?)<\/button>/);
    assert.ok(boton && boton[1].replace(/<[^>]+>/g, '').trim(), `${pagina.nombre}: el botón del formulario sale vacío`);
  }
});

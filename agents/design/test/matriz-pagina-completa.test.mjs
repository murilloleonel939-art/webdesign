import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import {
  PLANTILLAS,
  SECTORES,
  adaptarPlantilla,
  draftSite,
  esCompatible,
  normalizeBrief,
} from "../dist/index.js";
import { renderPage } from "@webdesign/renderer";

// LA MATRIZ COMPLETA, MEDIDA. NO ARREGLA NADA.
//
// 7 sectores × 24 plantillas = 168 combinaciones. Por cada una se compone la
// portada SIN modelo (se llama a `draftSite` sin `copy`, así que el texto sale
// de `genericCopy`, que solo dice lo que el brief sabe) y se renderiza el HTML
// de verdad. Sobre ese HTML se miden cuatro invariantes:
//
//   1. el hero lleva foto (se ve un `<img>` dentro de la sección del hero);
//   2. el HERO y el CIERRE llaman: cada uno lleva un enlace con destino real
//      —`tel:` con dígitos o `wa.me`—, no un `#contacto` ni un `href` vacío;
//   3. hay al menos 6 servicios con nombre (fase 2b: de 6 a 9 tratamientos
//      concretos, no de 3 a 6 categorías);
//   4. ninguna sección de texto queda vacía.
//
// FASE 2b: las cuatro se EXIGEN. (b) ya se exigía desde la fase 2a; (a), (c) y
// (d) pasan de medición a `assert` con el mismo objetivo: 168 de 168 en las
// cuatro. El resumen se sigue imprimiendo para ver el detalle de cada fallo.
//
// `jsdom` se carga del paquete `quality`, que es quien lo declara, igual que en
// `plantillas-anti-ia.test.mjs`: este paquete no añade dependencias por una prueba.

const require = createRequire(new URL("../../../packages/quality/package.json", import.meta.url));
const { JSDOM } = require("jsdom");

/**
 * Datos por sector para componer la página de ejemplo.
 *
 * Los mismos que usa `plantillas-anti-ia.test.mjs` y por la misma razón: cinco
 * campos de brief, un contacto y dos pruebas sociales para que existan las
 * secciones que solo salen con datos del dueño. Son datos de PRUEBA.
 */
const NEGOCIO = {
  despacho: { businessType: "despacho de abogados", name: "Oficina Norte", city: "Bilbao", service: "derecho de empresa" },
  hosteleria: { businessType: "restaurante", name: "Mesa del Prado", city: "Madrid", service: "menú del día" },
  comercio: { businessType: "tienda de ropa", name: "Almacén Sur", city: "Sevilla", service: "moda de segunda mano" },
  salud: { businessType: "clínica dental", name: "Gabinete Centro", city: "Zaragoza", service: "revisiones" },
  taller: { businessType: "taller mecánico", name: "Nave Oeste", city: "Vigo", service: "mantenimiento" },
  belleza: { businessType: "peluquería", name: "Sala Norte", city: "Granada", service: "corte y color" },
  neutro: { businessType: "estudio de datos", name: "Estudio Base", city: "Madrid", service: "analítica" },
};

/** Fotos de ejemplo: hero + tres de galería, como las inyecta el llamador. */
const PHOTOS = {
  hero: { assetId: "asset-hero", alt: "Taller del negocio" },
  gallery: [
    { assetId: "asset-g1", alt: "Detalle del trabajo" },
    { assetId: "asset-g2", alt: "Mesa de trabajo" },
    { assetId: "asset-g3", alt: "Fachada del local" },
  ],
};
const resolveAsset = (id) => ({ src: `/assets/image/${id}.png`, alt: "Foto del negocio" });

/** El brief del sector, con contacto y dos datos de prueba social. */
function briefDe(sector) {
  const n = NEGOCIO[sector];
  return normalizeBrief({
    ...n,
    contact: "600000000",
    description: `${n.businessType} en ${n.city}`,
    metrics: [{ value: "12 años", label: "En el mismo barrio" }],
    testimonials: [{ quote: "Respondieron el mismo día y explicaron todo.", name: "Rosa" }],
  });
}

/**
 * Compone la portada de una combinación. SIN MODELO: el tercer argumento de
 * `draftSite` (el `copy`) va `undefined`, así que el texto es el genérico.
 *
 * No se exige `esCompatible`: la matriz es el producto completo (7 × 24), y una
 * combinación incompatible también se compone —la adaptación solo mira las
 * reglas del sector— para que el recuento sea de las 168, no de las 60 que el
 * catálogo declara válidas. La compatibilidad se anota en la fila, sin filtrar.
 */
function componer(plantilla, sector) {
  const brief = briefDe(sector);
  const adaptada = adaptarPlantilla({ plantilla, sector, brief, hasGallery: true, hasHeroPhoto: true });
  const doc = draftSite(brief, adaptada.preset, undefined, PHOTOS);
  return renderPage(doc, "p_home", resolveAsset);
}

// ---------------------------------------------------------------------------
// Los cuatro detectores, sobre un documento ya parseado.
//
// Se miden sobre el DOM (una sola vez por combinación: parsear 168 páginas
// cuatro veces cada una multiplicaba el tiempo por cuatro sin medir nada más) y
// son funciones puras sobre `doc`, así que los controles del final pueden
// demostrar que distinguen, sin depender del catálogo.
// ---------------------------------------------------------------------------

/** ¿El hero pinta foto? Se mira el `<img>` real, no el prop del documento. */
function heroLlevaFoto(doc) {
  const hero = doc.querySelector("section.hero");
  return hero !== null && hero.querySelector("img") !== null;
}

/** Un CTA con destino real: teléfono marcable o WhatsApp. `#` y vacío no cuentan. */
const TEL = /^tel:\+?[\d\s().-]{6,}$/;
const WHATSAPP = /^https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/|^whatsapp:\/\//i;

const esDestinoReal = (href) => TEL.test(href) || WHATSAPP.test(href);

/** Todos los enlaces de la página con destino real (teléfono o WhatsApp). */
function destinosReales(doc) {
  return [...doc.querySelectorAll("a[href]")]
    .map((a) => a.getAttribute("href") ?? "")
    .filter(esDestinoReal);
}

/**
 * ¿LLAMAN el hero y el cierre? Es la invariante (b) desde la fase 2a.
 *
 * Se mira DENTRO de las dos secciones, no en la página entera: el teléfono de la
 * sección de contacto ya existía y contaba como «la página tiene un destino
 * real» aunque los dos botones siguieran apuntando a `#contacto`. Lo que se mide
 * aquí es que el botón de arriba y el de abajo llamen de verdad.
 */
function llamanHeroYCierre(doc) {
  const llama = (seccion) =>
    seccion !== null &&
    [...seccion.querySelectorAll("a[href]")].some((a) => esDestinoReal(a.getAttribute("href") ?? ""));
  return llama(doc.querySelector("section.hero")) && llama(doc.querySelector("section.cta-block"));
}

/** ¿Algún enlace de la página es de WhatsApp? (Se mide aparte del teléfono.) */
function conWhatsApp(doc) {
  return [...doc.querySelectorAll("a[href]")].some((a) => WHATSAPP.test(a.getAttribute("href") ?? ""));
}

/**
 * Servicios con nombre. Se cuentan los `<h3>` de los bloques `features` cuyo id
 * es el de servicios (`s_features`). El bloque del proceso (`s_process`) va
 * aparte: son PASOS, no servicios, y sumarlos inflaría la cuenta.
 */
function nombresEn(doc, prefijo) {
  let total = 0;
  for (const s of doc.querySelectorAll(`section[data-section-id^='${prefijo}']`)) {
    total += [...s.querySelectorAll("h3")].filter((h) => h.textContent.trim() !== "").length;
  }
  return total;
}

/**
 * Secciones sin texto.
 *
 * La galería y la foto suelta NO se cuentan: son bloques de imagen por diseño y
 * su `textContent` siempre está vacío, así que incluirlas suspendería las 168
 * por una decisión de diseño, no por un defecto. El resto de secciones (hero,
 * text, features, pricing, team, hours, faq, testimonials, metrics, contact y
 * cta) tienen que pintar algo: se mira el texto de la sección y, además, que no
 * haya títulos ni párrafos vacíos dentro.
 */
function seccionesSinTexto(doc) {
  const vacias = [];
  for (const s of doc.querySelectorAll("section")) {
    if (/\bgallery\b|\bimage\b/.test(s.className)) continue;
    const nombre = s.getAttribute("data-section-id") ?? s.className;
    if (s.textContent.trim() === "") {
      vacias.push(nombre);
      continue;
    }
    const huerfano = [...s.querySelectorAll("h1,h2,h3,p,li,dt,dd,figcaption")].some(
      (el) => el.children.length === 0 && el.textContent.trim() === "",
    );
    if (huerfano) vacias.push(`${nombre} (con hueco de texto vacío)`);
  }
  return vacias;
}

/** Los cuatro detectores, sobre el HTML crudo (es lo que usan los controles). */
const conDom = (html, f) => f(new JSDOM(html).window.document);

// ---------------------------------------------------------------------------
// Medición de las 168
// ---------------------------------------------------------------------------

/**
 * Compone y mide las 168 combinaciones una sola vez.
 *
 * Se memoiza porque la matriz cuesta (168 renders + 168 parseos) y los dos
 * tests que la miran —la medición y el control de compatibilidad— tienen que
 * ver exactamente los mismos números.
 */
let matrizCache;
function matriz() {
  if (matrizCache !== undefined) return matrizCache;
  const filas = [];
  for (const sector of SECTORES) {
    for (const plantilla of PLANTILLAS) {
      const html = componer(plantilla, sector);
      const doc = new JSDOM(html).window.document;
      const vacias = seccionesSinTexto(doc);
      const heroFoto = heroLlevaFoto(doc);
      const llaman = llamanHeroYCierre(doc);
      const whatsapp = conWhatsApp(doc);
      const servicios = nombresEn(doc, "s_features");
      const pasos = nombresEn(doc, "s_process");
      filas.push({
        plantilla: plantilla.id,
        sector,
        compatible: esCompatible(plantilla, sector),
        heroFoto,
        llaman,
        whatsapp,
        servicios,
        pasos,
        seccionesVacias: vacias,
        // Cuántas de las cuatro cumple, y cuáles no.
        fallos: [
          heroFoto ? undefined : "hero_sin_foto",
          llaman ? undefined : "hero_o_cierre_sin_llamada",
          servicios >= 6 ? undefined : "menos_de_6_servicios",
          vacias.length === 0 ? undefined : "seccion_sin_texto",
        ].filter((f) => f !== undefined),
      });
    }
  }
  matrizCache = filas;
  return filas;
}

/** Cuántas fallan cada invariante, por su clave. */
function porInvariante(filas) {
  return {
    hero_sin_foto: filas.filter((f) => !f.heroFoto).length,
    hero_o_cierre_sin_llamada: filas.filter((f) => !f.llaman).length,
    menos_de_6_servicios: filas.filter((f) => f.servicios < 6).length,
    seccion_sin_texto: filas.filter((f) => f.seccionesVacias.length > 0).length,
  };
}

/**
 * Las peores combinaciones, ordenadas por gravedad:
 *   1. más invariantes incumplidas;
 *   2. menos servicios con nombre (0 servicios es peor que 3 de 5);
 *   3. hero sin foto;
 *   4. orden de catálogo, para que el resultado sea estable entre ejecuciones.
 *
 * Se queda SOLO la peor combinación de cada plantilla: sin eso, la lista se
 * llena de «la misma plantilla en siete sectores» y no informa de qué plantilla
 * es la que falla.
 */
function peores(filas, n) {
  const ordenadas = [...filas]
    .filter((f) => f.fallos.length > 0)
    .sort(
      (a, b) =>
        b.fallos.length - a.fallos.length ||
        a.servicios - b.servicios ||
        Number(a.heroFoto) - Number(b.heroFoto) ||
        a.plantilla.localeCompare(b.plantilla) ||
        a.sector.localeCompare(b.sector),
    );
  const vistas = new Set();
  const peores = [];
  for (const fila of ordenadas) {
    if (vistas.has(fila.plantilla)) continue;
    vistas.add(fila.plantilla);
    peores.push(fila);
    if (peores.length === n) break;
  }
  return peores;
}

test("las 168 combinaciones (7 sectores × 24 plantillas) se componen sin modelo", () => {
  const filas = matriz();
  // Lo único que se exige: que la matriz exista entera. Si una combinación no
  // compusiera, el fallo sería del arnés, no del catálogo.
  assert.equal(filas.length, 168, `se compusieron ${filas.length} combinaciones, no 168`);
  assert.equal(new Set(filas.map((f) => `${f.plantilla}/${f.sector}`)).size, 168, "hay combinaciones repetidas");
  assert.equal(SECTORES.length * PLANTILLAS.length, 168, "el producto no es 7 × 24");
});

test("resumen: cuántas pasan y cuántas fallan cada invariante", () => {
  const filas = matriz();
  const cuenta = porInvariante(filas);
  const pasanLasCuatro = filas.filter((f) => f.fallos.length === 0).length;
  const fallanLasCuatro = filas.filter((f) => f.fallos.length === 4).length;
  const serviciosMax = Math.max(...filas.map((f) => f.servicios));
  const conProceso = filas.filter((f) => f.pasos > 0).length;
  const llaman = filas.filter((f) => f.llaman).length;
  const peoresCinco = peores(filas, 5);

  const lineas = [
    "",
    "=== MATRIZ PÁGINA COMPLETA · 7 sectores × 24 plantillas = 168 combinaciones ===",
    `pasan las cuatro ......................... ${pasanLasCuatro} de ${filas.length}`,
    `fallan las cuatro ........................ ${fallanLasCuatro}`,
    "fallos por invariante:",
    `  a) hero sin foto ....................... ${cuenta.hero_sin_foto}`,
    `  b) hero o cierre sin tel:/wa.me ........ ${cuenta.hero_o_cierre_sin_llamada}`,
    `  c) menos de 6 servicios con nombre ..... ${cuenta.menos_de_6_servicios}`,
    `  d) alguna sección sin texto ............ ${cuenta.seccion_sin_texto}`,
    `servicios con nombre: máximo ${serviciosMax} por página; el bloque de proceso existe en ${conProceso} de ${filas.length}`,
    `servicios + pasos (dato de apoyo): fallarían ${filas.filter((f) => f.servicios + f.pasos < 6).length}`,
    `hero y cierre con tel:/wa.me: ${llaman} de ${filas.length}`,
    `páginas con enlace de WhatsApp: ${filas.filter((f) => f.whatsapp).length} de ${filas.length}`,
    "las 5 peores (invariantes incumplidas · servicios · hero con foto):",
    ...peoresCinco.map(
      (f) => `  · ${f.plantilla} · ${f.sector} → ${f.fallos.length} (${f.fallos.join(", ")}) · ${f.servicios} servicios · hero foto: ${f.heroFoto}`,
    ),
    "plantillas que nunca pintan foto en el hero:",
    `  ${[...new Set(filas.filter((f) => !f.heroFoto).map((f) => f.plantilla))].join(", ") || "(ninguna)"}`,
    "plantillas sin bloque de servicios:",
    `  ${[...new Set(filas.filter((f) => f.servicios === 0).map((f) => f.plantilla))].join(", ") || "(ninguna)"}`,
    "=== fin del resumen ===",
    "",
  ];
  console.log(lineas.join("\n"));

  // Se deja constancia de que esto es una medición: los números se imprimen y
  // no se exigen. Lo que sí se comprueba es que el recuento cuadre consigo
  // mismo: las que pasan más las que fallan algo son las 168.
  assert.equal(pasanLasCuatro + filas.filter((f) => f.fallos.length > 0).length, filas.length);
  assert.deepEqual(Object.keys(cuenta).sort(), [
    "hero_o_cierre_sin_llamada",
    "hero_sin_foto",
    "menos_de_6_servicios",
    "seccion_sin_texto",
  ]);
});

// FASE 2b: las tres que faltaban se exigen, igual que (b) desde la fase 2a.
test("invariante (a): el hero lleva foto en las 168 combinaciones", () => {
  const filas = matriz();
  const sinFoto = filas.filter((f) => !f.heroFoto).map((f) => `${f.plantilla}/${f.sector}`);
  assert.deepEqual(sinFoto, [], `${sinFoto.length} combinaciones con el hero sin foto`);
  assert.equal(filas.filter((f) => f.heroFoto).length, 168, "el objetivo de la fase es 168 de 168");
});

test("invariante (c): hay 6 o más servicios con nombre en las 168 combinaciones", () => {
  const filas = matriz();
  const pocos = filas.filter((f) => f.servicios < 6).map((f) => `${f.plantilla}/${f.sector}: ${f.servicios}`);
  assert.deepEqual(pocos, [], `${pocos.length} combinaciones con menos de 6 servicios`);
  assert.equal(filas.filter((f) => f.servicios >= 6).length, 168, "el objetivo de la fase es 168 de 168");
});

test("invariante (d): ninguna sección se queda sin texto en las 168 combinaciones", () => {
  const filas = matriz();
  const vacias = filas.filter((f) => f.seccionesVacias.length > 0).map((f) => `${f.plantilla}/${f.sector}: ${f.seccionesVacias.join(", ")}`);
  assert.deepEqual(vacias, [], `${vacias.length} combinaciones con secciones sin texto`);
  assert.equal(filas.filter((f) => f.seccionesVacias.length === 0).length, 168, "el objetivo de la fase es 168 de 168");
});

test("invariante (b): el hero y el cierre llaman en las 168 combinaciones", () => {
  const filas = matriz();
  const sinLlamada = filas.filter((f) => !f.llaman).map((f) => `${f.plantilla}/${f.sector}`);
  assert.deepEqual(sinLlamada, [], `${sinLlamada.length} combinaciones sin tel:/wa.me en hero y cierre`);
  assert.equal(filas.filter((f) => f.llaman).length, 168, "el objetivo de la fase es 168 de 168");
});

test("el catálogo declara válidas solo una parte de las 168 (dato de contexto)", () => {
  const filas = matriz();
  const compatibles = filas.filter((f) => f.compatible).length;
  // Dato de contexto: la matriz mide las 168, pero el catálogo solo declara
  // válidas estas. Si el número cambia, es que cambió el catálogo.
  console.log(`combinaciones declaradas compatibles por el catálogo: ${compatibles} de ${filas.length}`);
  assert.ok(compatibles > 0 && compatibles < filas.length, `compatibles = ${compatibles}`);
});

// ---------------------------------------------------------------------------
// Controles: los detectores no son decorativos
// ---------------------------------------------------------------------------

test("controles: los cuatro detectores distinguen el caso bueno del malo", () => {
  const conFoto = '<section class="hero hero--image"><h1>Hola</h1><img src="/a.png" alt="Foto"></section>';
  const sinFoto = '<section class="hero hero--graphic"><h1>Hola</h1></section>';
  assert.equal(conDom(conFoto, heroLlevaFoto), true);
  assert.equal(conDom(sinFoto, heroLlevaFoto), false);
  assert.equal(conDom("<main></main>", heroLlevaFoto), false);

  const bueno = '<a href="tel:+34600000000">600 000 000</a>';
  const whatsapp = '<a href="https://wa.me/34600000000">WhatsApp</a>';
  const malo = '<a href="#contacto">Escribir</a><a href="">Vacío</a><a href="#">Arriba</a>';
  assert.equal(conDom(bueno, destinosReales).length, 1);
  assert.equal(conDom(whatsapp, destinosReales).length, 1);
  assert.deepEqual(conDom(malo, destinosReales), []);
  assert.equal(conDom(whatsapp, conWhatsApp), true);

  // Invariante (b): el hero Y el cierre tienen que llamar.
  const portadaQueLlama =
    '<section class="hero"><a class="cta" href="tel:+34600000000">Contactar</a><a class="cta" href="https://wa.me/34600000000">WhatsApp</a></section>' +
    '<section class="cta-block"><a class="cta" href="tel:+34600000000">Llamar</a></section>';
  assert.equal(conDom(portadaQueLlama, llamanHeroYCierre), true);
  const anclaMuerta =
    '<section class="hero"><a class="cta" href="#contacto">Contactar</a></section>' +
    '<section class="cta-block"><a class="cta" href="#contacto">Escribir</a></section>';
  assert.equal(conDom(anclaMuerta, llamanHeroYCierre), false);
  // Con solo uno de los dos llamando, la invariante NO se cumple.
  const soloHero =
    '<section class="hero"><a class="cta" href="tel:600000000">Contactar</a></section>' +
    '<section class="cta-block"><a class="cta" href="#contacto">Escribir</a></section>';
  assert.equal(conDom(soloHero, llamanHeroYCierre), false);
  // Y el teléfono de la sección de contacto no la hace pasar desde fuera.
  const soloContacto =
    '<section class="hero"><a class="cta" href="#contacto">Contactar</a></section>' +
    '<section class="cta-block"><a class="cta" href="#contacto">Escribir</a></section>' +
    '<section class="contact"><a href="tel:600000000">600 000 000</a></section>';
  assert.equal(conDom(soloContacto, llamanHeroYCierre), false);
  // Y sin cierre, tampoco: la página de la matriz siempre trae los dos.
  assert.equal(conDom('<section class="hero"><a class="cta" href="tel:600000000">Contactar</a></section>', llamanHeroYCierre), false);

  const cinco = `<section data-section-id="s_features"><ul>${Array.from({ length: 5 }, (_, i) => `<li><h3>Servicio ${i + 1}</h3></li>`).join("")}</ul></section>`;
  const tres = `<section data-section-id="s_features"><ul>${Array.from({ length: 3 }, (_, i) => `<li><h3>Servicio ${i + 1}</h3></li>`).join("")}</ul></section>`;
  const pasos = `<section data-section-id="s_process"><ul><li><h3>Paso 1</h3></li><li><h3>Paso 2</h3></li></ul></section>`;
  const servicios = (html) => conDom(html, (doc) => nombresEn(doc, "s_features"));
  const pasosDe = (html) => conDom(html, (doc) => nombresEn(doc, "s_process"));
  assert.equal(servicios(cinco), 5);
  assert.equal(servicios(tres), 3);
  // El proceso NO cuenta como servicio: si contara, este caso daría 5.
  assert.equal(servicios(tres + pasos), 3);
  assert.equal(pasosDe(tres + pasos), 2);

  const vaciasDe = (html) => conDom(html, seccionesSinTexto);
  assert.deepEqual(vaciasDe('<section class="text" data-section-id="s_text"><p>Hola</p></section>'), []);
  assert.deepEqual(vaciasDe('<section class="text" data-section-id="s_text"><p></p></section>'), ["s_text"]);
  assert.deepEqual(vaciasDe('<section class="text" data-section-id="s_text"><h2>  </h2><p>Hola</p></section>'), [
    "s_text (con hueco de texto vacío)",
  ]);
  // La galería vacía de texto no es un fallo: es una sección de fotos.
  assert.deepEqual(vaciasDe('<section class="gallery" data-section-id="s_gallery"><img src="/a.png" alt="Foto"></section>'), []);
});

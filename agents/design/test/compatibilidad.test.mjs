import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPage, claseDeSeccion } from "@webdesign/renderer";
import { mergeOwnerContent, PLAN_VERSION, validateSiteDocument } from "@webdesign/site-schema";
import { draftSite, normalizeBrief } from "../dist/index.js";

// PUNTO 5 (T-035, 2.ª vuelta): LOS DOCUMENTOS YA PUBLICADOS NO SE MUEVEN.
//
// QUÉ PASABA: el planificador nuevo rompe las rachas de variantes
// (`ajustarVariantes`) y aprieta las columnas del contacto. Un documento
// publicado guarda `type`/`variant`/`id`, y si al rediseñarlo el plan nuevo
// decidiera las variantes otra vez, una página que ya está en la calle cambiaría
// de diseño sola: `features--steps` → `features--cards` es una sección que el
// dueño aprobó convertida en otra cosa.
//
// QUÉ SE ELIGIÓ, Y POR QUÉ: **marca de versión de plan**, no migración.
//
//   · Migrar exige tocar los documentos guardados y desplegar una migración que
//     reescriba JSON ajeno. Un error ahí no tiene vuelta atrás y el dueño no
//     puede deshacerlo.
//   · La marca es un campo opcional que se lee al fusionar. La AUSENCIA ya
//     significa «plan viejo», así que no hay migración: los documentos de antes
//     siguen validando y el significado está escrito en el esquema
//     (`design.planVersion`, ausente = 1).
//   · Es reversible: un documento antiguo que se despliegue con la marca nueva
//     recibe el plan nuevo; uno sin marca se queda como estaba, para siempre.
//
// Lo que esta prueba defiende, con un documento ANTIGUO de verdad (sin
// `planVersion`): al rediseñarlo, las clases renderizadas NO cambian.

const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "Source Serif 4", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

const BRIEF = normalizeBrief({
  businessType: "cafetería",
  name: "Café Aurora",
  city: "Valencia",
  service: "café de especialidad",
  contact: "hola@cafeaurora.test",
  description: "cafetería de especialidad en el centro",
});

/**
 * Un documento PUBLICADO con el plan viejo: sin `planVersion`, con las variantes
 * que el plan viejo escribía —`features--steps` dos veces seguidas incluidas,
 * que es exactamente la racha que el plan nuevo rompería—.
 */
const DOC_ANTIGUO = {
  schemaVersion: 1,
  meta: { name: "Café Aurora", lang: "es" },
  design: {
    brief: "cafetería en Valencia; nombre: Café Aurora",
    idea: "Editorial con serif y mucho aire",
    presetId: "editorial-calido",
    // SIN `planVersion`: el documento es de antes del 29-nov.
    dials: { variance: 5, motion: 4, density: 5 },
  },
  theme: TEMA,
  assets: [{ id: "asset-hero", alt: "Barra de la cafetería" }],
  pages: [
    {
      id: "p_home",
      slug: "/",
      seo: { title: "Café Aurora", description: "Cafetería de especialidad en Valencia.", noindex: false },
      sections: [
        { id: "s_hero", type: "hero", variant: "band", props: { headline: "Café Aurora", subline: "Tueste propio.", image: "asset-hero" } },
        // La racha que el plan nuevo rompe: dos `features--steps` seguidas.
        { id: "s_features", type: "features", variant: "steps", props: { heading: "Qué puedes tomar", items: [{ title: "Filtrado", body: "Tres orígenes." }] } },
        { id: "s_process", type: "features", variant: "steps", props: { heading: "Cómo empezar", items: [{ title: "Elige", body: "Mira la pizarra." }] } },
        // Un split de contacto CON su dato, como el que hay publicado. Se le pone
        // el correo a propósito: así la comparación estricta de clases cubre
        // también esta sección, en vez de dejarla fuera por una diferencia de
        // datos que no tiene que ver con el plan.
        { id: "s_contact", type: "contact", variant: "split", props: { email: "hola@cafeaurora.test", cta: { label: "Escribir", href: "#contacto" } } },
        { id: "s_cta", type: "cta", variant: "block", props: { headline: "Te esperamos", cta: { label: "Escribir", href: "#contacto" } } },
      ],
    },
  ],
};

const claseDeCada = (seccion) => claseDeSeccion(seccion);
const clasesDelDoc = (doc) => doc.pages[0].sections.map((s) => `${s.id}:${claseDeCada(s)}`);
const clasesDelHtml = (html) => [...html.matchAll(/<section class="([^"]*)"/g)].map((m) => m[1]);

test("el documento antiguo (sin planVersion) sigue validando: no hace falta migrar", () => {
  const r = validateSiteDocument(DOC_ANTIGUO);
  assert.equal(r.ok, true, `el documento de antes no valida: ${!r.ok ? r.errors.join(", ") : ""}`);
  // Y su ausencia de marca SIGNIFICA plan viejo, que es el contrato del esquema.
  assert.equal(DOC_ANTIGUO.design.planVersion, undefined, "el documento de prueba tiene que ser de los de antes");
  assert.equal(PLAN_VERSION, 2);
});

test("un documento NUEVO sí lleva la marca", () => {
  const doc = draftSite(BRIEF, {
    id: "editorial-calido",
    name: "Editorial",
    summary: "Clásico con serif",
    colors: TEMA.colors,
    typography: TEMA.typography,
    spacing: TEMA.spacing,
    radius: "rounded",
    sections: [{ type: "hero" }, { type: "features" }, { type: "contact" }, { type: "cta" }],
  });
  assert.equal(doc.design.planVersion, PLAN_VERSION, "el borrador nuevo no se marca con la versión del plan");
});

test("rediseñar un documento ANTIGUO no cambia ni una clase renderizada", () => {
  // El rediseño: lo que produce el plan NUEVO para el mismo brief. Es un
  // documento real, no un apaño, así que si el plan nuevo cambia variantes, aquí
  // se ven las variantes nuevas y la fusión tiene que devolver las viejas.
  const rediseno = draftSite(BRIEF, {
    id: "editorial-calido",
    name: "Editorial",
    summary: "Clásico con serif",
    colors: TEMA.colors,
    typography: TEMA.typography,
    spacing: TEMA.spacing,
    radius: "rounded",
    sections: [{ type: "hero" }, { type: "features" }, { type: "contact" }, { type: "cta" }],
  });
  const fusionado = mergeOwnerContent(DOC_ANTIGUO, rediseno);

  // La prueba FUERTE: por cada sección que SOBREVIVE a la fusión, su clase es la
  // misma. Se compara por ID y no por posición: el rediseño puede añadir o quitar
  // secciones (eso es estructura y es su trabajo, T-027), pero la que sigue ahí
  // no puede cambiar de dibujo.
  const clasePorId = (doc) => new Map(doc.pages[0].sections.map((s) => [s.id, claseDeCada(s)]));
  const antes = clasePorId(DOC_ANTIGUO);
  const despues = clasePorId(fusionado);
  const conservadas = [...antes.keys()].filter((id) => despues.has(id));
  assert.ok(conservadas.length >= 4, `solo sobrevivieron ${conservadas.length} secciones: la prueba no mide nada`);
  const cambio = conservadas
    .map((id) => ({ id, antes: antes.get(id), despues: despues.get(id) }))
    .filter((f) => f.antes !== f.despues);
  assert.deepEqual(cambio, [], "el rediseño movió clases de un documento ya publicado");
  // En particular, la racha de `features--steps` que el plan nuevo rompería.
  assert.equal(despues.get("s_features"), "features features--steps", "el rediseño rompió la racha de un documento publicado");
  // Y el contacto conserva su variante, que es lo que sostiene sus dos columnas.
  assert.equal(fusionado.pages[0].sections.find((x) => x.id === "s_contact")?.variant, "split", "el rediseño quitó la variante split publicada");

  // Y lo mismo sobre el HTML, que es lo que el visitante ve. Se compara por
  // `data-section-id`, no por posición: el rediseño añade secciones (eso es
  // estructura y es su trabajo) y comparar por índice señalaría las añadidas
  // como si fueran un cambio de las de antes.
  //
  // `hero--photo` se descarta de la comparación, y no por comodidad: esa clase la
  // decide la FOTO del hero, no el plan. El rediseño vuelve a elegir fotos
  // (T-022), así que su aparición o desaparición es otra cosa —y está probada en
  // las pruebas de fotos—; lo que el punto 5 defiende es que las variantes del
  // plan no se muevan.
  const resolver = (id) => ({ src: `/assets/image/${id}.png`, alt: "Foto del negocio" });
  const clasesPorId = (html) =>
    new Map(
      [...html.matchAll(/<section class="([^"]*)" data-section-id="([^"]*)"/g)].map((m) => [
        m[2],
        m[1].split(/\s+/).filter((c) => c !== "hero--photo").join(" "),
      ]),
    );
  const htmlAntes = clasesPorId(renderPage(DOC_ANTIGUO, "p_home", resolver));
  const htmlDespues = clasesPorId(renderPage(fusionado, "p_home", resolver));
  const movidasEnHtml = [...htmlAntes.entries()]
    .filter(([id]) => htmlDespues.has(id))
    .filter(([id, clase]) => htmlDespues.get(id) !== clase)
    .map(([id, clase]) => ({ id, antes: clase, despues: htmlDespues.get(id) }));
  assert.deepEqual(movidasEnHtml, [], "el HTML publicado cambió de clases tras el rediseño");

  // CONTROL POSITIVO: el rediseño SIN fusionar sí habría movido la clase de esa
  // misma sección. Sin esto, la prueba podría estar pasando porque el plan nuevo
  // no cambia nada, y entonces no demostraría que la marca protege de algo.
  const redisenoPorId = clasePorId(rediseno);
  assert.notEqual(
    redisenoPorId.get("s_features"),
    antes.get("s_features"),
    "el plan nuevo ya no cambia la clase: la prueba ha dejado de demostrar algo",
  );
});

test("un documento NUEVO (planVersion 2) sí recibe el plan nuevo: la marca sirve para las dos cosas", () => {
  const nuevo = { ...structuredClone(DOC_ANTIGUO), design: { ...DOC_ANTIGUO.design, planVersion: PLAN_VERSION } };
  const rediseno = draftSite(BRIEF, {
    id: "editorial-calido",
    name: "Editorial",
    summary: "Clásico con serif",
    colors: TEMA.colors,
    typography: TEMA.typography,
    spacing: TEMA.spacing,
    radius: "rounded",
    sections: [{ type: "hero" }, { type: "features" }, { type: "contact" }, { type: "cta" }],
  });
  const fusionado = mergeOwnerContent(nuevo, rediseno);
  // Las variantes del rediseño mandan: si no, un documento nuevo nunca podría
  // mejorar de plan y la marca no serviría de nada.
  const variantesFusionadas = fusionado.pages[0].sections.map((s) => s.variant);
  const variantesRediseno = rediseno.pages[0].sections.map((s) => s.variant);
  assert.deepEqual(variantesFusionadas, variantesRediseno, "un documento del plan nuevo no recibió el plan nuevo");
});

test("un cambio PEDIDO en el chat manda sobre la conservación: el dueño pidió que cambiara", () => {
  const rediseno = draftSite(BRIEF, {
    id: "editorial-calido",
    name: "Editorial",
    summary: "Clásico con serif",
    colors: TEMA.colors,
    typography: TEMA.typography,
    spacing: TEMA.spacing,
    radius: "rounded",
    sections: [{ type: "hero" }, { type: "features" }, { type: "contact" }, { type: "cta" }],
  });
  const fusionado = mergeOwnerContent(DOC_ANTIGUO, rediseno, { changeRequest: true });
  const variantes = fusionado.pages[0].sections.map((s) => s.variant);
  assert.deepEqual(variantes, rediseno.pages[0].sections.map((s) => s.variant), "un cambio pedido no se aplicó");
});

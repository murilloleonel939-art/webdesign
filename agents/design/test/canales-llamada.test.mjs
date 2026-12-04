// FASE 2a: la portada LLAMA.
//
// Lo que se prueba: el hero y el cierre llevan `tel:` cuando hay teléfono, un
// SEGUNDO botón de WhatsApp con `https://wa.me/<dígitos>`, y el documento guarda
// el número internacional en `integrations.whatsapp`. `#contacto` deja de ser la
// acción principal y solo queda como respaldo cuando no hay ningún teléfono.
//
// Un teléfono PROPUESTO vale para el enlace (el borrador se enseña con una vía
// de contacto), pero el texto del botón no puede decir que el dueño lo confirmó.
import test from "node:test";
import assert from "node:assert/strict";
import { draftSite, normalizeBrief } from "../dist/index.js";

const PRESET = {
  id: "editorial",
  name: "Editorial",
  summary: "revista sobria",
  colors: { ground: "#ffffff", ink: "#111111", accent: "#c2410c" },
  typography: { family: "Source Serif 4", scale: "modular" },
  spacing: { margin: 48, sectionGap: 64 },
  radius: "rounded",
  sections: [{ type: "hero" }, { type: "features" }, { type: "contact" }, { type: "cta" }],
  dials: { variance: 4, motion: 2, density: 5 },
};

const BASE = { businessType: "cafetería", name: "Café Aurora", city: "Bogotá", service: "tueste propio" };

/** Las dos secciones que llaman, por id de tipo del documento. */
const seccion = (doc, type) => doc.pages[0].sections.find((s) => s.type === type);

test("con teléfono del dueño: `tel:`, segunda botonera de WhatsApp y número en `integrations`", () => {
  const brief = normalizeBrief({ ...BASE, phone: "+57 300 111 2233" });
  const doc = draftSite(brief, PRESET);

  // 1) El documento guarda el número en la forma que consume `wa.me`: solo
  //    dígitos, con prefijo de país, sin espacios ni signos.
  assert.equal(doc.integrations?.whatsapp?.phone, "573001112233");
  assert.match(doc.integrations.whatsapp.phone, /^\d+$/, "sin espacios, sin '+', sin guiones");

  // 2) El botón principal del hero y del cierre MARCA.
  for (const tipo of ["hero", "cta"]) {
    const props = seccion(doc, tipo).props;
    assert.equal(props.cta.href, "tel:+573001112233", `${tipo}: el CTA principal llama`);
    assert.notEqual(props.cta.href, "#contacto", `${tipo}: #contacto deja de ser la acción principal`);
    // 3) Y hay un segundo botón, el mismo `Cta` con la prop `whatsapp`.
    assert.equal(props.whatsapp.href, "https://wa.me/573001112233", `${tipo}: segundo botón de WhatsApp`);
    assert.equal(props.whatsapp.label, "WhatsApp");
  }
});

test("sin teléfono del dueño: el propuesto sirve para el enlace y el texto no lo da por confirmado", () => {
  const brief = normalizeBrief(BASE);
  assert.ok(brief.propuestos.includes("phone"), "el caso de prueba es el del número propuesto");
  const doc = draftSite(brief, PRESET);

  // El propuesto de Bogotá es el de la forma del país, con el abonado a ceros.
  assert.equal(doc.contacto?.propuestos?.includes("phone"), true);
  assert.equal(seccion(doc, "hero").props.cta.href, "tel:+573000000000");
  assert.equal(seccion(doc, "hero").props.whatsapp.href, "https://wa.me/573000000000");
  assert.equal(doc.integrations.whatsapp.phone, "573000000000");

  // El texto del botón NO afirma que el dueño lo haya dado: ni «confirmado», ni
  // «verificado», ni su número como si fuera suyo.
  for (const tipo of ["hero", "cta"]) {
    const { label } = seccion(doc, tipo).props.whatsapp;
    assert.equal(label, "WhatsApp", "la etiqueta es el canal, no una promesa");
    assert.doesNotMatch(label, /confirmad|verificad|del due[nñ]o|real/i);
  }
});

test("sin ningún teléfono (brief viejo con correo): respaldo `#contacto`, sin WhatsApp inventado", () => {
  // Un brief de antes de la fase 1: sin teléfono y sin nada propuesto. Se
  // construye a mano porque `normalizeBrief` ya no deja el hueco vacío.
  const brief = {
    ...normalizeBrief(BASE),
    contact: "hola@cafeaurora.test",
    phone: "",
    whatsapp: "",
    propuestos: ["phone", "whatsapp"],
  };
  const doc = draftSite(brief, PRESET);
  for (const tipo of ["hero", "cta"]) {
    assert.equal(seccion(doc, tipo).props.cta.href, "#contacto", "sin teléfono no se inventa una llamada");
    assert.equal(seccion(doc, tipo).props.whatsapp, undefined, "sin número no hay botón de WhatsApp");
  }
  assert.equal(doc.integrations, undefined, "sin número no se declara integración");
});

test("el número neutro (`+00 …`) no genera enlace de WhatsApp: no es internacional", () => {
  // Ciudad que no está en el mapa de países: el propuesto es el hueco neutro.
  const brief = normalizeBrief({ businessType: "taller", name: "Taller Sur", city: "Villanueva Imaginaria" });
  assert.match(brief.phone, /^\+00 /, "el caso de prueba es el neutro");
  const doc = draftSite(brief, PRESET);
  assert.equal(seccion(doc, "hero").props.cta.href, "tel:+00000000000", "el teléfono sigue estando para marcar");
  assert.equal(seccion(doc, "hero").props.whatsapp, undefined, "pero no se inventa un país para WhatsApp");
  assert.equal(doc.integrations, undefined);
});

test("un número nacional sin prefijo se completa con el país de la ciudad", () => {
  // El dueño escribe el número como se marca en su ciudad, sin prefijo.
  const brief = normalizeBrief({ ...BASE, phone: "300 111 2233" });
  const doc = draftSite(brief, PRESET);
  assert.equal(doc.integrations.whatsapp.phone, "573001112233");
  assert.equal(seccion(doc, "cta").props.whatsapp.href, "https://wa.me/573001112233");
});

test("WhatsApp propio distinto del teléfono: el botón lleva el WhatsApp, no el teléfono", () => {
  // Si el documento declara un WhatsApp suyo, mandar al número del teléfono
  // sería llevar al visitante a un número que no es el que el dueño dio.
  const brief = normalizeBrief({ ...BASE, phone: "+34 600 111 222", whatsapp: "+34 611 999 888" });
  const doc = draftSite(brief, PRESET);
  assert.equal(seccion(doc, "hero").props.cta.href, "tel:+34600111222", "marcar llama al teléfono");
  assert.equal(seccion(doc, "hero").props.whatsapp.href, "https://wa.me/34611999888", "WhatsApp va al WhatsApp");
  assert.equal(doc.integrations.whatsapp.phone, "34611999888");
});

test("un número demasiado largo no se convierte en enlace de WhatsApp", () => {
  const brief = normalizeBrief({ ...BASE, phone: "+34 600 111 222 333 444" });
  const doc = draftSite(brief, PRESET);
  assert.equal(seccion(doc, "hero").props.cta.href, "tel:+34600111222333444", "el teléfono sigue para marcar");
  assert.equal(seccion(doc, "hero").props.whatsapp, undefined, "pero no es un número internacional válido");
  assert.equal(doc.integrations, undefined);
});

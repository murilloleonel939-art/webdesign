// DATOS PROPUESTOS (fase 1): el hueco del teléfono no se queda vacío y no se
// presenta como del dueño.
//
// Lo que se prueba: sin teléfono, hay teléfono y su nombre está en `propuestos`;
// con teléfono, el valor es el suyo y NO está en `propuestos`. Y que el documento
// guarda los dos números y la lista, sin romper un documento que no la lleva.
import test from "node:test";
import assert from "node:assert/strict";
import { validateSiteDocument } from "@webdesign/site-schema";
import { draftSite, normalizeBrief } from "../dist/index.js";

const PRESET = {
  id: "editorial",
  name: "Editorial",
  summary: "revista sobria",
  colors: { ground: "#ffffff", ink: "#111111", accent: "#c2410c" },
  typography: { family: "Source Serif 4", scale: "modular" },
  spacing: { margin: 48, sectionGap: 64 },
  radius: "rounded",
  sections: [
    { type: "hero" },
    { type: "text" },
    { type: "features" },
    { type: "pricing" },
    { type: "faq" },
    { type: "contact" },
    { type: "cta" },
  ],
  dials: { variance: 4, motion: 2, density: 5 },
};

/** Brief mínimo con ciudad: lo demás lo pone el sistema, no el test. */
const sinTelefono = { businessType: "cafetería", name: "Café Aurora", city: "Bogotá", service: "tueste propio" };

test("sin teléfono: el brief lleva uno propuesto y aparece en `propuestos`", () => {
  const brief = normalizeBrief(sinTelefono);
  assert.equal(typeof brief.phone, "string");
  // La regla de la fase: NUNCA vacío. Si alguien deja el hueco, esto se rompe.
  assert.notEqual(brief.phone.trim(), "", "el teléfono no puede quedar vacío");
  assert.ok(brief.propuestos.includes("phone"), "un teléfono rellenado por el sistema va en `propuestos`");
  assert.ok(brief.propuestos.includes("whatsapp"), "el WhatsApp que sale del propuesto también se marca");
  assert.equal(brief.whatsapp, brief.phone, "sin WhatsApp propio, es el mismo número del negocio");
  // Y con forma del país del brief: Colombia.
  assert.match(brief.phone, /^\+57 /, "el número propuesto imita la forma del país de la ciudad");
});

test("sin teléfono y sin país conocido: formato neutro, nunca vacío", () => {
  const brief = normalizeBrief({ businessType: "taller", name: "Taller Sur" });
  assert.notEqual(brief.phone.trim(), "");
  assert.match(brief.phone, /^\+00 /, "sin país no se adivina: se usa el formato neutro");
  assert.ok(brief.propuestos.includes("phone"));
});

test("con teléfono: se respeta el del dueño y NO está en `propuestos`", () => {
  const dado = "+57 300 111 2233";
  const brief = normalizeBrief({ ...sinTelefono, phone: dado });
  assert.equal(brief.phone, dado);
  assert.equal(brief.propuestos.includes("phone"), false, "un número que dio el dueño no es propuesto");
  assert.equal(brief.propuestos.includes("whatsapp"), true, "el WhatsApp sigue sin ser suyo: se propone el suyo mismo");
  assert.equal(brief.whatsapp, dado);
});

test("el teléfono escrito en el contacto libre también cuenta como del dueño", () => {
  const brief = normalizeBrief({ ...sinTelefono, contact: "+57 300 111 2233" });
  assert.equal(brief.phone, "+57 300 111 2233");
  assert.equal(brief.propuestos.includes("phone"), false);
});

test("con teléfono y WhatsApp dados: `propuestos` queda vacío", () => {
  const brief = normalizeBrief({ ...sinTelefono, phone: "+34 611 222 333", whatsapp: "+34 622 333 444", city: "Madrid" });
  assert.deepEqual(brief.propuestos, []);
  assert.equal(brief.phone, "+34 611 222 333");
  assert.equal(brief.whatsapp, "+34 622 333 444");
});

test("un `phone` que no es un teléfono cuenta como hueco, no se guarda tal cual", () => {
  const brief = normalizeBrief({ ...sinTelefono, phone: "no tengo" });
  assert.match(brief.phone, /^\+57 /);
  assert.ok(brief.propuestos.includes("phone"));
});

test("el documento guarda teléfono, WhatsApp y la lista de propuestos", () => {
  const doc = draftSite(normalizeBrief(sinTelefono), PRESET);
  const check = validateSiteDocument(doc);
  assert.equal(check.ok, true, "el documento con contacto valida");
  assert.ok(doc.contacto, "el documento lleva el bloque de contacto");
  assert.equal(doc.contacto.phone, normalizeBrief(sinTelefono).phone);
  assert.notEqual(doc.contacto.phone.trim(), "");
  assert.deepEqual(doc.contacto.propuestos, ["phone", "whatsapp"]);
});

test("sin propuestos, el documento no escribe la lista vacía", () => {
  const doc = draftSite(normalizeBrief({ ...sinTelefono, phone: "+57 300 111 2233", whatsapp: "+57 300 111 2233" }), PRESET);
  assert.equal("propuestos" in doc.contacto, false);
});

test("un documento guardado sin `contacto` sigue validando", () => {
  const doc = draftSite(normalizeBrief(sinTelefono), PRESET);
  const viejo = { ...doc };
  delete viejo.contacto;
  assert.equal(validateSiteDocument(viejo).ok, true, "el campo es opcional: los documentos de antes no se rompen");
});

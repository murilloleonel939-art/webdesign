import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSiteDocument } from "@webdesign/site-schema";
import { draftSite, normalizeBrief } from "../dist/index.js";
import { PLANTILLAS, plantillaPorId, presetDePlantilla } from "../dist/plantillas.js";
import { adaptarPlantilla } from "../dist/adaptacion.js";

// `design.templateId`: el origen del sitio escrito en el documento. `publish` lo
// mira para encender las reglas anti-ia; antes lo deducia del guion en
// `design.presetId`, que es adivinar por la forma de una cadena.

const BRIEF = normalizeBrief({
  businessType: "restaurante",
  name: "Casa Marta",
  city: "Sevilla",
  service: "cocina andaluza de mercado",
  contact: "reservas@casamarta.test",
});

const PRESET_VIEJO = {
  id: "studio", name: "Studio", summary: "Preset del catalogo viejo",
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "Source Serif 4", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 }, radius: "rounded",
  sections: [{ type: "hero" }, { type: "text" }, { type: "cta" }],
};

test("un preset viejo NO escribe templateId (el campo no existe, ni como undefined)", () => {
  const doc = draftSite(BRIEF, PRESET_VIEJO);
  assert.ok(!("templateId" in doc.design), JSON.stringify(doc.design));
  assert.equal(validateSiteDocument(doc).ok, true, JSON.stringify(validateSiteDocument(doc).errors));
});

test("una plantilla adaptada escribe su id en design.templateId", () => {
  const plantilla = plantillaPorId("carta-calido");
  assert.ok(plantilla !== undefined, "falta la plantilla carta-calido");
  const adaptada = adaptarPlantilla({ plantilla, sector: "hosteleria", brief: BRIEF, hasGallery: false, hasHeroPhoto: false });
  const doc = draftSite(BRIEF, adaptada.preset);
  assert.equal(doc.design.templateId, "carta-calido");
  assert.equal(validateSiteDocument(doc).ok, true, JSON.stringify(validateSiteDocument(doc).errors));
});

test("las 24 plantillas se anuncian en templateId y su preset viejo no", () => {
  for (const plantilla of PLANTILLAS) {
    const doc = draftSite(BRIEF, presetDePlantilla(plantilla));
    assert.equal(doc.design.templateId, plantilla.id);
    assert.equal(validateSiteDocument(doc).ok, true, `${plantilla.id}: ${JSON.stringify(validateSiteDocument(doc).errors)}`);
  }
});

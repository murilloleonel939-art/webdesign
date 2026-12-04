// Pestaña «Contenido»: lo que se guarda en el documento (T-026 y el cierre del
// 28-nov). Se prueba la lógica pura de `ui/content-edit.ts`, que es la que
// decide props, mínimos y `sample`; el formulario solo la llama.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({
  entryPoints: [new URL("../ui/content-edit.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  write: false,
  platform: "node",
});
const mod = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { buildContentDoc, buildContactoDoc, contactoActual, esPropuesto, findSection, sampleLabels, sampleNotice, cleanPricingItems } = mod;

const PAGE = "p_home";

/** Documento con las tres secciones de negocio rellenas de ejemplo. */
const conEjemplos = () => ({
  schemaVersion: 1,
  meta: { name: "Peluquería", lang: "es" },
  pages: [
    {
      id: PAGE,
      slug: "/",
      seo: { title: "Inicio", description: "d", noindex: false },
      sections: [
        {
          id: "s-pricing",
          type: "pricing",
          sample: true,
          props: {
            heading: "Servicios y precios",
            items: [
              { name: "Corte", description: "Con lavado.", price: "18 €", duration: "30 min" },
              { name: "Color", description: "Raíz y medios.", price: "45 €", duration: "90 min" },
            ],
          },
        },
        {
          id: "s-team",
          type: "team",
          sample: true,
          props: { heading: "Quién te atiende", people: [{ name: "Ana", role: "Peluquera", bio: "Corta y peina." }] },
        },
        {
          id: "s-hours",
          type: "hours",
          sample: true,
          props: { heading: "Horario", items: [{ label: "Cuándo", value: "Lunes a viernes, 9:00–18:00" }] },
        },
      ],
    },
  ],
  assets: [],
});

/** Lo que el panel tiene en el estado cuando abre la pestaña. */
const estado = (doc) => ({
  metrics: findSection(doc, PAGE, "metrics")?.props?.items ?? [],
  testimonials: findSection(doc, PAGE, "testimonials")?.props?.items ?? [],
  plans: findSection(doc, PAGE, "pricing")?.props?.plans ?? [],
  items: findSection(doc, PAGE, "pricing")?.props?.items ?? [],
  people: findSection(doc, PAGE, "team")?.props?.people ?? [],
  hours: findSection(doc, PAGE, "hours")?.props?.items ?? [],
});

test("editar una fila de la carta cambia el documento y apaga `sample`", () => {
  const doc = conEjemplos();
  const edits = estado(doc);
  edits.items = edits.items.map((it, i) => (i === 1 ? { ...it, price: "52 €" } : it));

  const next = buildContentDoc(doc, PAGE, edits);
  const pricing = findSection(next, PAGE, "pricing");

  assert.equal(pricing.props.items[1].price, "52 €");
  // La descripción que escribió el agente no se pierde al cambiar el precio.
  assert.equal(pricing.props.items[1].description, "Raíz y medios.");
  assert.equal(pricing.props.items[1].duration, "90 min");
  assert.equal(pricing.sample, false, "la carta editada deja de ser de ejemplo");
  // El id de la sección no cambia: es la misma sección, no una nueva.
  assert.equal(pricing.id, "s-pricing");
});

test("el aviso «Ejemplo, revísalo» desaparece tras guardar la carta", () => {
  const doc = conEjemplos();
  const antes = sampleNotice(sampleLabels(doc, PAGE));
  assert.match(antes, /^Ejemplo, revísalo: los precios, el equipo, el horario\./);

  // El dueño solo corrige su carta y guarda.
  const edits = estado(doc);
  edits.items = edits.items.map((it, i) => (i === 0 ? { ...it, name: "Corte y peinado" } : it));
  const next = buildContentDoc(doc, PAGE, edits);

  // Las otras dos siguen en ejemplo: editar una no apaga el aviso de las demás.
  assert.equal(sampleNotice(sampleLabels(next, PAGE)), "Ejemplo, revísalo: el equipo, el horario. Están rellenos con datos de ejemplo, no con los tuyos. Cámbialos antes de publicar.");

  // Y en cuanto corrige las tres, el aviso se va.
  const todo = { ...edits, people: edits.people.map((p) => ({ ...p, bio: "Corta, tiñe y peina." })), hours: [{ label: "Cuándo", value: "Martes a sábado, 10:00–20:00" }] };
  const final = buildContentDoc(doc, PAGE, todo);
  assert.deepEqual(sampleLabels(final, PAGE), []);
  assert.equal(sampleNotice(sampleLabels(final, PAGE)), null);
});

test("guardar sin tocar una sección no falsea su autoría", () => {
  const doc = conEjemplos();
  // Se abre la pestaña y se pulsa Guardar tal cual: nada cambia.
  const next = buildContentDoc(doc, PAGE, estado(doc));
  assert.deepEqual(next, doc);
  assert.deepEqual(sampleLabels(next, PAGE), ["los precios", "el equipo", "el horario"]);
});

test("equipo y horario se editan y apagan su `sample`", () => {
  const doc = conEjemplos();
  const edits = estado(doc);
  edits.people = [{ name: "Ana", role: "Peluquera", bio: "Corta, tiñe y peina." }];
  edits.hours = [{ label: "Cuándo", value: "Martes a sábado" }];
  const next = buildContentDoc(doc, PAGE, edits);

  assert.equal(findSection(next, PAGE, "team").sample, false);
  assert.equal(findSection(next, PAGE, "hours").sample, false);
  assert.equal(findSection(next, PAGE, "team").props.people[0].bio, "Corta, tiñe y peina.");
  assert.equal(findSection(next, PAGE, "hours").props.items[0].value, "Martes a sábado");
  assert.equal(findSection(next, PAGE, "pricing").sample, true, "la carta no se tocó");
});

test("una fila vacía no se guarda y vaciar la carta quita la sección", () => {
  assert.deepEqual(cleanPricingItems([{ name: "  ", price: "" }, { name: "Corte", price: "18 €" }]), [{ name: "Corte", price: "18 €" }]);

  const doc = conEjemplos();
  const edits = { ...estado(doc), items: [], plans: [] };
  const next = buildContentDoc(doc, PAGE, edits);
  assert.equal(findSection(next, PAGE, "pricing"), undefined);
});

test("la carta conserva su titular y las tarjetas siguen editables", () => {
  const doc = conEjemplos();
  const edits = estado(doc);
  edits.items = [...edits.items, { name: "Peinado", price: "12 €", duration: "20 min" }];
  edits.plans = [{ name: "Bono 5", price: "80 €", features: ["5 cortes"], highlighted: true }];
  const next = buildContentDoc(doc, PAGE, edits);
  const pricing = findSection(next, PAGE, "pricing");

  assert.equal(pricing.props.heading, "Servicios y precios");
  assert.equal(pricing.props.items.length, 3);
  assert.deepEqual(pricing.props.plans, [{ name: "Bono 5", price: "80 €", features: ["5 cortes"], highlighted: true }]);
});

// --- Contacto y datos propuestos (fase 1) -----------------------------------
//
// Lo que se prueba: la marca de «propuesto» viaja en el documento, se apaga solo
// cuando el dueño cambia el número y el teléfono confirmado acaba en la sección
// de contacto, que es lo que lee el visitante.

test("sin bloque de contacto el panel no inventa marcas", () => {
  const doc = conEjemplos();
  assert.deepEqual(contactoActual(doc), { phone: "", whatsapp: "", propuestos: [] });
  assert.equal(esPropuesto(doc, "phone"), false);
});

test("un teléfono propuesto se ve marcado y guardarlo tal cual NO lo confirma", () => {
  const doc = { ...conEjemplos(), contacto: { phone: "+57 300 000 0000", whatsapp: "+57 300 000 0000", propuestos: ["phone", "whatsapp"] } };
  assert.equal(esPropuesto(doc, "phone"), true);

  const igual = buildContactoDoc(doc, PAGE, { phone: "+57 300 000 0000", whatsapp: "+57 300 000 0000" });
  assert.deepEqual(igual.contacto.propuestos, ["phone", "whatsapp"], "guardar sin tocar no confirma el número");
  assert.equal(findSection(igual, PAGE, "contact"), undefined, "un propuesto no se publica como del dueño");
});

test("el dueño corrige el teléfono: deja de estar propuesto y llega a la sección", () => {
  const doc = { ...conEjemplos(), contacto: { phone: "+57 300 000 0000", whatsapp: "+57 300 000 0000", propuestos: ["phone", "whatsapp"] } };
  const next = buildContactoDoc(doc, PAGE, { phone: "+57 311 222 3344", whatsapp: "+57 300 000 0000" });

  assert.equal(next.contacto.phone, "+57 311 222 3344");
  assert.deepEqual(next.contacto.propuestos, ["whatsapp"], "solo sigue marcado lo que no tocó");
  assert.equal(esPropuesto(next, "phone"), false);
  assert.equal(findSection(next, PAGE, "contact").props.phone, "+57 311 222 3344");
});

test("vaciar los dos campos quita el bloque del documento", () => {
  const doc = { ...conEjemplos(), contacto: { phone: "+57 300 000 0000", whatsapp: "+57 300 000 0000", propuestos: ["phone", "whatsapp"] } };
  const next = buildContactoDoc(doc, PAGE, { phone: "", whatsapp: "" });
  assert.equal("contacto" in next, false);
});

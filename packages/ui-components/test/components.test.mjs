import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { validateSiteDocument } from "@webdesign/site-schema";
import { renderSection, SECTION_COMPONENTS } from "../dist/index.js";

const html = (section, opts) => renderToStaticMarkup(renderSection(section, opts));

test("every section type has a component", () => {
  assert.deepEqual(Object.keys(SECTION_COMPONENTS).sort(), [
    "contact", "cta", "faq", "features", "gallery", "hero", "hours", "image", "metrics", "pricing", "team", "testimonial", "testimonials", "text",
  ]);
});

test("hero text is escaped by React", () => {
  const out = html({ id: "s1", type: "hero", props: { headline: '<script>alert(1)</script>', cta: { label: "Ir", href: "https://x.com" } } });
  assert.ok(!out.includes("<script>"));
  assert.match(out, /&lt;script&gt;/);
});

test("external links carry rel noopener noreferrer", () => {
  const out = html({ id: "s1", type: "hero", props: { headline: "h", cta: { label: "Ir", href: "https://x.com" } } });
  assert.match(out, /rel="noopener noreferrer"/);
});

// FASE 2a: la portada LLAMA. El botón del hero y el del cierre llevan `tel:`, y
// el segundo botón de WhatsApp es el MISMO `Cta` con la prop `whatsapp`: no hay
// componente nuevo ni clase nueva. La clase se queda en `cta` porque la hoja no
// tiene (ni puede tener, sin tocar los fixtures) reglas para otra: una clase sin
// regla detrás es un HTML que promete un aspecto que nadie pinta.
test("el segundo botón de WhatsApp es el mismo Cta, con la misma clase", () => {
  const whatsapp = { label: "WhatsApp", href: "https://wa.me/34600000000" };
  const hero = html({
    id: "h1",
    type: "hero",
    props: { headline: "h", cta: { label: "Contactar", href: "tel:600000000" }, whatsapp },
  });
  assert.equal((hero.match(/class="cta"/g) ?? []).length, 2, "el hero lleva dos botones");
  assert.match(hero, /<a class="cta" href="tel:600000000">Contactar<\/a>/);
  assert.match(hero, /<a class="cta" href="https:\/\/wa\.me\/34600000000" rel="noopener noreferrer">WhatsApp<\/a>/);

  const cierre = html({
    id: "c1",
    type: "cta",
    props: { headline: "h", cta: { label: "Llamar", href: "tel:600000000" }, whatsapp },
  });
  assert.equal((cierre.match(/class="cta"/g) ?? []).length, 2, "el cierre lleva los mismos dos");
  assert.match(cierre, /href="https:\/\/wa\.me\/34600000000"/);

  // Sin la prop, el botón de siempre: un solo enlace (no se inventa el segundo).
  const solo = html({ id: "h2", type: "hero", props: { headline: "h", cta: { label: "Ir", href: "tel:600000000" } } });
  assert.equal((solo.match(/class="cta"/g) ?? []).length, 1);

  // En el editor no enlazan, igual que el CTA principal (los dos son `Cta`).
  const editor = html(
    { id: "h3", type: "hero", props: { headline: "h", cta: { label: "Contactar", href: "tel:600000000" }, whatsapp } },
    { editing: true },
  );
  assert.equal((editor.match(/class="cta"/g) ?? []).length, 2);
  assert.ok(!editor.includes("href="), "dentro del editor ningún botón enlaza");
});

test("in the editor, links are not live", () => {
  const out = html({ id: "s1", type: "hero", props: { headline: "h", cta: { label: "Ir", href: "https://x.com" } } }, { editing: true });
  assert.ok(!out.includes("href="));
});

test("a testimonial without owner confirmation renders nothing", () => {
  const out = html({ id: "s1", type: "testimonial", props: { quote: "q", author: "a" } });
  assert.ok(!out.includes("blockquote"));
  const ok = html({ id: "s1", type: "testimonial", props: { quote: "cita", author: "Ana", ownerProvided: true } });
  assert.match(ok, /cita/);
});

test("an image without a resolved asset renders no img", () => {
  const out = html({ id: "s1", type: "image", props: { assetId: "a1" } });
  assert.ok(!out.includes("<img"));
  const withAsset = html({ id: "s1", type: "image", props: { assetId: "a1" } }, { resolveAsset: (id) => (id === "a1" ? { src: "/a/1.webp", alt: "Foto" } : undefined) });
  assert.match(withAsset, /src="\/a\/1.webp"/);
  assert.match(withAsset, /alt="Foto"/);
});

// T-043a: las dos variantes nuevas de la sección de imagen. La clase la declara
// `claseDeSeccion` (una sola regla para todos, la misma que lee el planificador)
// y el componente solo la pinta, igual que el hero.
test("an image paints the variant it was asked for", () => {
  const resolver = (id) => (id === "a1" ? { src: "/a/1.webp", alt: "Foto" } : undefined);
  const sangre = html({ id: "s1", type: "image", variant: "sangre", props: { assetId: "a1" } }, { resolveAsset: resolver });
  assert.match(sangre, /class="image image--sangre"/);
  assert.match(sangre, /<img /);
  const mascara = html({ id: "s1", type: "image", variant: "mascara", props: { assetId: "a1" } }, { resolveAsset: resolver });
  assert.match(mascara, /class="image image--mascara"/);
  // Sin variante, y con una que no existe, la sección es la de siempre: la
  // variante no puede inventar una clase que el CSS no pinte.
  assert.match(html({ id: "s1", type: "image", props: { assetId: "a1" } }, { resolveAsset: resolver }), /class="image"/);
  assert.match(html({ id: "s1", type: "image", variant: "raro", props: { assetId: "a1" } }, { resolveAsset: resolver }), /class="image" data-section-id/);
});

test("contact builds mailto and tel links", () => {
  const out = html({ id: "s1", type: "contact", props: { email: "a@b.co", phone: "+34 600 123 456" } });
  assert.match(out, /href="mailto:a%40b\.co"/);
  assert.match(out, /href="tel:\+34600123456"/);
});

test("unknown type is rejected, not silently rendered", () => {
  assert.throws(() => renderSection({ id: "s", type: "raw_html", props: {} }), /unknown section type/);
});

test("every component renders a section whose props validate", () => {
  const samples = [
    { id: "a", type: "hero", props: { headline: "h" } },
    { id: "b", type: "text", props: { body: "uno\n\ndos" } },
    { id: "c", type: "features", props: { items: [{ title: "t", body: "b" }] } },
    { id: "d", type: "pricing", props: { plans: [{ name: "P", price: "9", features: ["f"] }] } },
    { id: "e", type: "faq", props: { items: [{ q: "q", a: "a" }] } },
    { id: "f", type: "cta", props: { headline: "h", cta: { label: "l", href: "#x" } } },
    { id: "g", type: "gallery", props: { assetIds: ["a1"] } },
  ];
  const doc = {
    schemaVersion: 1,
    meta: { name: "N", lang: "es" },
    design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 5, density: 5 } },
    theme: { colors: { ground: "#FFFFFF", ink: "#000000", accent: "#112233" },
      typography: { family: "Inter", scale: "s" }, spacing: { margin: 24, sectionGap: 160 }, radius: "square" },
    pages: [{ id: "p1", slug: "/", seo: { title: "t", description: "d", noindex: false }, sections: samples }],
    assets: [],
  };
  assert.equal(validateSiteDocument(doc).ok, true);
  for (const s of samples) assert.ok(html(s).length > 0, s.type);
});

test("a gallery renders one image per resolved asset", () => {
  const out = html({ id: "g", type: "gallery", props: { assetIds: ["a1", "a2", "a3"] } },
    { resolveAsset: (id) => ({ src: `/a/${id}.webp`, alt: id }) });
  assert.equal((out.match(/<img/g) ?? []).length, 3);
  assert.match(out, /src="\/a\/a2\.webp"/);
});

test("la galería es una región enfocable: tabindex, role y aria-label", () => {
  // T-036 (WCAG 2.1.1): con `motion` alto la galería es un carrusel con
  // `overflow-x:auto`. Las fotos que quedan fuera del encuadre no se alcanzan
  // con el ratón más que arrastrando, y sin `tabindex` tampoco con el teclado:
  // el lector de pantalla las lee (llevan alt) pero quien navega con Tab no
  // llega nunca. El contenedor desplazable es el que tiene que poder enfocarse.
  const out = html({ id: "g", type: "gallery", props: { assetIds: ["a1"] } },
    { resolveAsset: (id) => ({ src: `/a/${id}.webp`, alt: id }) });
  assert.match(out, /tabindex="0"/);
  assert.match(out, /aria-label="Galería de fotos"/);
  // El role NO se escribe: `<section>` con nombre accesible ya es `region`
  // (ARIA in HTML), y el atributo redundante lo marcaba html-validate en todas
  // las páginas con galería. Se comprueba la etiqueta y el nombre, que es lo
  // que da el role implícito.
  assert.match(out, /^<section [^>]*aria-label="Galería de fotos"/);
  assert.doesNotMatch(out, /role="region"/);
  // Y sigue llevando sus imágenes con texto alternativo.
  assert.match(out, /alt="a1"/);
});

test("el formulario de contacto apunta al mismo origen y exige consentimiento", () => {
  const out = html({ id: "c1", type: "contact", props: {} }, { editing: false });
  // Sin CORS y sin dominio comun: la accion es relativa, Caddy conserva el Host.
  assert.match(out, /action="\/_f\/lead"/);
  assert.match(out, /method="post"/);
  // El consentimiento es obligatorio: sin el no se guarda el dato.
  // React puede emitir `required=""` antes o despues del nombre: se comprueba
  // que el input del consentimiento lleve el atributo, en cualquier orden.
  const consentInput = out.match(/<input[^>]*name="consent"[^>]*>/)?.[0] ?? "";
  assert.match(consentInput, /required/, "el consentimiento debe ser obligatorio");
  // Los campos que espera el servidor existen con el nombre exacto.
  for (const name of ["name", "email", "phone", "message"]) {
    assert.match(out, new RegExp(`name="${name}"`), `falta el campo ${name}`);
  }
});

test("el formulario no se pinta dentro del editor", () => {
  const out = html({ id: "c1", type: "contact", props: {} }, { editing: true });
  // En el editor solo se ve el bloque, no un formulario que enviaria a medias.
  assert.equal(out.includes("/_f/lead"), false);
});

test("un hero sin foto lleva UNA variante: la del preset, nunca hero--graphic de más", () => {
  // T-032: antes el marcado añadía `hero--graphic` cuando no había foto, así que
  // un hero con la variante del preset acababa con DOS composiciones
  // (`hero hero--graphic hero--image` con foto, y aquí `--default --graphic`).
  const sin = html({ id: "s1", type: "hero", props: { headline: "h" } });
  assert.match(sin, /class="hero hero--default"/);
  assert.equal(sin.includes("hero--graphic"), false, "sin variante no se finge la gráfica");
  assert.equal(sin.includes("hero--photo"), false, "sin foto no se marca la foto");

  // Con variante explícita y sin foto: se respeta la pedida.
  const grafico = html({ id: "s1", type: "hero", variant: "graphic", props: { headline: "h" } });
  assert.match(grafico, /class="hero hero--graphic"/);

  // Un id de asset que no resuelve tampoco es una foto.
  const huerfano = html({ id: "s1", type: "hero", props: { headline: "h", image: "a1" } });
  assert.equal(huerfano.includes("<img"), false);
  assert.equal(huerfano.includes("hero--photo"), false);
});

test("un hero con foto lleva su variante y hero--photo, sin clases de otra composición", () => {
  const resolver = { resolveAsset: (id) => (id === "a1" ? { src: "/a/1.webp", alt: "Foto" } : undefined) };
  const out = html({ id: "s1", type: "hero", variant: "image", props: { headline: "h", image: "a1" } }, resolver);
  assert.match(out, /class="hero hero--image hero--photo"/);
  assert.equal(out.includes("hero--graphic"), false);

  // `graphic` no embebe la foto: es una composición sin imagen y una sola
  // variante en la clase.
  const grafico = html({ id: "s1", type: "hero", variant: "graphic", props: { headline: "h", image: "a1" } }, resolver);
  assert.match(grafico, /class="hero hero--graphic"/);
  assert.equal(grafico.includes("<img"), false);
  assert.equal(grafico.includes("hero--photo"), false);
});

test("el hero grafico se estila por clase, nunca por style en linea (CSP)", () => {
  const out = html({ id: "s1", type: "hero", props: { headline: "h", subline: "s" } });
  assert.equal(/\sstyle=/.test(out), false);
});

// T-025
test("testimonials: sin confirmación del dueño no pinta citas; con ella, cita, nombre y rol sin foto", () => {
  const props = { items: [{ quote: "Muy bien", name: "Ana", role: "Paciente" }] };
  const off = html({ id: "s_t", type: "testimonials", props });
  assert.ok(!off.includes("blockquote"));
  const on = html({ id: "s_t", type: "testimonials", props: { ...props, ownerProvided: true } });
  assert.match(on, /<blockquote>Muy bien<\/blockquote>/);
  assert.match(on, /testimonials__name">Ana/);
  assert.match(on, /testimonials__role">Paciente/);
  assert.ok(!on.includes("<img"), "sin avatar");
  assert.ok(!on.includes("style="), "sin estilos inline");
});

test("metrics: cifra y etiqueta como lista de definición", () => {
  const out = html({ id: "s_m", type: "metrics", props: { heading: "En cifras", items: [{ value: "4,9 de 5", label: "en Google" }] } });
  assert.match(out, /<h2>En cifras<\/h2>/);
  assert.match(out, /<dt>en Google<\/dt><dd>4,9 de 5<\/dd>/);
  assert.ok(!out.includes("style="));
});

test("pricing: el plan destacado lleva su clase", () => {
  const out = html({ id: "s_p", type: "pricing", props: { plans: [{ name: "A", price: "1", features: [] }, { name: "B", price: "2", features: [], highlighted: true }] } });
  assert.equal((out.match(/pricing__plan--featured/g) ?? []).length, 1);
});

// --- T-037: carta de precios, equipo y horario -------------------------------

test("pricing: la carta pinta filas con nombre, descripción, precio y duración", () => {
  const out = html({
    id: "s_p",
    type: "pricing",
    props: {
      heading: "Precios",
      items: [
        { name: "Revisión", description: "Exploración y limpieza.", price: "40 €", duration: "30 min" },
        { name: "Familia", price: "90 €", highlighted: true },
      ],
    },
  });
  assert.match(out, /class="pricing pricing--carta"/);
  assert.match(out, /<h2>Precios<\/h2>/);
  assert.match(out, /<dl>/);
  assert.match(out, /<dt class="pricing__name">Revisión<\/dt>/);
  assert.match(out, /<dd class="pricing__desc">Exploración y limpieza\.<\/dd>/);
  assert.match(out, /pricing__price">40 €/);
  assert.match(out, /pricing__duration">30 min/);
  assert.match(out, /pricing__row pricing__row--destacado/);
  // La ficha sin descripción ni duración no deja huecos vacíos.
  assert.equal((out.match(/pricing__desc/g) ?? []).length, 1);
  assert.equal((out.match(/pricing__duration/g) ?? []).length, 1);
  assert.ok(!out.includes("style="), "sin estilos inline: la CSP no los necesita");
});

test("pricing: sin `items` sigue pintando las tarjetas de plan de antes", () => {
  const out = html({ id: "s_p", type: "pricing", props: { plans: [{ name: "Básico", price: "9 €", features: ["Un café"], highlighted: true }] } });
  assert.match(out, /class="pricing"/);
  assert.equal(out.includes("pricing--carta"), false);
  assert.match(out, /pricing__plan pricing__plan--featured/);
  assert.match(out, /Un café/);
});

test("team: nombre, rol y descripción; la foto solo si el asset resuelve", () => {
  const sinFoto = html({ id: "s_eq", type: "team", props: { heading: "Equipo", people: [{ name: "Marta", role: "Dirección", bio: "Lleva la agenda." }] } });
  assert.match(sinFoto, /class="team"/);
  assert.match(sinFoto, /<h3>Marta<\/h3>/);
  assert.match(sinFoto, /team__role">Dirección/);
  assert.match(sinFoto, /team__bio">Lleva la agenda\./);
  assert.equal(sinFoto.includes("<img"), false, "sin retrato no hay hueco ni avatar de banco");

  const conFoto = html(
    { id: "s_eq", type: "team", props: { people: [{ name: "Marta", role: "Dirección", photo: "a1" }] } },
    { resolveAsset: (id) => (id === "a1" ? { src: "/a/1.webp", alt: "Marta en el despacho" } : undefined) },
  );
  assert.match(conFoto, /src="\/a\/1\.webp"/);
  assert.match(conFoto, /alt="Marta en el despacho"/);
});

test("hours: pares etiqueta/valor como lista de definición", () => {
  const out = html({ id: "s_h", type: "hours", props: { heading: "Antes de venir", items: [{ label: "Cuándo", value: "Lunes a viernes, de 9:00 a 19:00" }] } });
  assert.match(out, /class="hours"/);
  assert.match(out, /<h2>Antes de venir<\/h2>/);
  assert.match(out, /<dt>Cuándo<\/dt><dd>Lunes a viernes, de 9:00 a 19:00<\/dd>/);
});

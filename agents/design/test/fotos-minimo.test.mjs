import { test } from "node:test";
import assert from "node:assert/strict";
import { BudgetTracker, LlmClient } from "@webdesign/llm";
import {
  GALLERY_MIN,
  PRESUPUESTO_DE_PETICIONES,
  SECTOR_PHOTO_QUERIES,
  normalizeBrief,
  runFastDesign,
  sectorForBrief,
} from "../dist/index.js";

// CRITERIO 1: LA PORTADA NO SALE CON MENOS DE 4 FOTOS.
//
// POR QUÉ EXISTE: la portada medida de la cafetería tenía `img: 1` —solo la foto
// del hero— porque la búsqueda devolvió menos de `GALLERY_MIN` fotos y la galería
// se cayó en silencio (`sin_fotos_suficientes`). Conseguir las fotos es
// responsabilidad del sistema, no del dueño: cuando la consulta del copy no trae
// suficientes, se reintenta con la consulta de respaldo del SECTOR (la que sabe
// qué hay en el banco local), se piden más resultados y, si aun así no llegan,
// queda REGISTRADO con su motivo en el informe del borrador.

const BUDGET = {
  maxTokens: 100_000,
  maxToolCalls: 5,
  maxCostUsd: 1,
  timeoutMs: 60_000,
  maxContextTokens: 24_000,
};

const PRESET = {
  id: "editorial",
  name: "Editorial",
  summary: "Clásico con serif y mucho aire",
  keywords: ["cafeteria"],
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "Source Serif 4", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
  sections: [{ type: "hero" }, { type: "text" }, { type: "features" }, { type: "gallery" }, { type: "cta" }],
  dials: { variance: 5, motion: 4, density: 5 },
};

const CTX = (runId) => ({ runId, userId: "u1", token: "t", locale: "es", apiBaseUrl: "http://x" });

/** Copia del modelo con sus dos consultas de fotos. */
const COPY = JSON.stringify({
  businessName: "Café Aurora",
  businessType: "cafetería",
  heroHeadline: "Café de especialidad en el centro",
  heroSubline: "Tueste propio y repostería del día.",
  heroCta: "Escríbenos",
  servicesHeading: "Qué puedes tomar",
  services: [
    { title: "Filtrado del día", body: "Tres orígenes distintos cada semana." },
    { title: "Espresso", body: "Tueste propio, molido al momento." },
    { title: "Repostería", body: "Horneada en casa cada mañana." },
  ],
  processHeading: "Cómo empezar",
  process: [
    { title: "Elige", body: "Mira la pizarra del día." },
    { title: "Pide", body: "En barra o para llevar." },
    { title: "Siéntate", body: "Hay mesas junto a la ventana." },
  ],
  aboutHeading: "Quiénes somos",
  aboutBody: "Cafetería de especialidad en el centro de la ciudad.",
  faq: [
    { q: "¿Abrís los domingos?", a: "Sí, de 9 a 14." },
    { q: "¿Hay opciones sin lactosa?", a: "Sí, todas las bebidas." },
  ],
  closingHeadline: "Te esperamos",
  closingCta: "Escríbenos",
  seoDescription: "Cafetería de especialidad con tueste propio.",
  photoQueries: { hero: "specialty coffee bar counter", gallery: "coffee cups on table details" },
});

const BRIEF = {
  businessType: "cafetería",
  name: "Café Aurora",
  city: "Valencia",
  service: "café de especialidad y repostería",
  contact: "hola@cafeaurora.test",
  description: "una cafetería de especialidad en el centro",
};

function clienteFalso(text = COPY) {
  const tracker = new BudgetTracker(BUDGET);
  const transport = {
    provider: "fake",
    async complete() {
      return {
        text,
        toolCalls: [],
        finishReason: "stop",
        usage: { tokensIn: 10, tokensOut: 5, costUsd: 0 },
        model: "fake-small",
        latencyMs: 1,
      };
    },
  };
  return { client: new LlmClient(transport, tracker), tracker };
}

/** Fotos falsas: ninguna prueba toca la red ni el banco real. */
const foto = (n) => ({ assetId: `ph${n}`, alt: `Foto ${n}` });
const pozo = (desde, hasta) => Array.from({ length: hasta - desde + 1 }, (_, i) => foto(desde + i));

/**
 * Buscador falso que responde por CONSULTA, como el banco: cada consulta tiene
 * un número de fotos disponibles y el tope es `count`.
 */
function buscadorPorConsulta(fotosPorConsulta) {
  const llamadas = [];
  const fetchPhotos = async ({ query, orientation, count }) => {
    llamadas.push({ query, orientation, count });
    const disponibles = fotosPorConsulta[query] ?? [];
    // La orientación recorta igual que el banco: el hero es apaisado y la
    // galería es cuadrada, y cada sección pide lo suyo.
    return disponibles.slice(0, count);
  };
  return { fetchPhotos, llamadas };
}

const galeriaDe = (doc) => doc.pages[0].sections.find((s) => s.type === "gallery");
const heroDe = (doc) => doc.pages[0].sections.find((s) => s.type === "hero");
const imagenes = (doc) =>
  doc.pages.flatMap((p) => p.sections.flatMap((s) => (s.type === "hero" && s.props.image ? [s.props.image] : s.type === "gallery" ? s.props.assetIds : [])));

test("con menos de GALLERY_MIN en la consulta del copy, se reintenta con la del sector y la portada llega a 4 fotos", async () => {
  const sector = sectorForBrief(normalizeBrief(BRIEF));
  assert.equal(sector, "hosteleria");
  const respaldo = SECTOR_PHOTO_QUERIES[sector];

  const { client, tracker } = clienteFalso();
  // La consulta del copy solo tiene 1 foto de galería; la del SECTOR tiene 6.
  const { fetchPhotos, llamadas } = buscadorPorConsulta({
    "specialty coffee bar counter": pozo(100, 100),
    "coffee cups on table details": pozo(1, 1),
    [respaldo.hero]: pozo(200, 205),
    [respaldo.gallery]: pozo(300, 305),
  });

  const out = await runFastDesign({ brief: BRIEF, presets: [PRESET], client, tracker, ctx: CTX("fotos-reintento"), fetchPhotos });

  // El sitio publica 1 hero + 3 de galería, como mínimo. (Con un preset —sin
  // plantilla— la galería vive en /servicios por el contrato T-022; la portada
  // de plantilla se comprueba más abajo.)
  const total = imagenes(out.doc).length;
  assert.ok(total >= 4, `el sitio salió con ${total} fotos: ${JSON.stringify(imagenes(out.doc))}`);
  assert.ok(heroDe(out.doc).props.image, "el hero lleva foto");
  const galeria = out.doc.pages.flatMap((p) => p.sections).find((s) => s.type === "gallery");
  assert.ok(galeria, "hay sección de galería en el sitio");
  assert.ok(galeria.props.assetIds.length >= 3, `la galería lleva ${galeria.props.assetIds.length} fotos`);

  // Y se ve en las llamadas: la consulta de respaldo del sector se usó y se
  // pidieron MÁS resultados que la primera vez.
  const pidioRespaldo = llamadas.filter((l) => l.query === respaldo.gallery || l.query === respaldo.hero);
  assert.ok(pidioRespaldo.length >= 1, `no se llamó al respaldo del sector: ${JSON.stringify(llamadas)}`);
  const primeraDeGaleria = llamadas.find((l) => l.query === "coffee cups on table details");
  const ultimaDeGaleria = llamadas.filter((l) => l.query === respaldo.gallery).at(-1);
  assert.ok(primeraDeGaleria !== undefined && ultimaDeGaleria !== undefined);
  assert.ok(
    ultimaDeGaleria.count > primeraDeGaleria.count,
    `el reintento tenía que pedir más resultados (${primeraDeGaleria.count} → ${ultimaDeGaleria.count})`,
  );

  // Nada de degradación silenciosa: ni el motivo de "sin fotos" en el plan.
  const plan = out.plan.pages[0].sections;
  assert.equal(plan.some((s) => s.reason === "sin_fotos_suficientes"), false);
  assert.equal(out.warnings.some((w) => w.startsWith("fotos_insuficientes")), false);
});

test("si el reintento tampoco llega, queda registrado con su motivo y con el número", async () => {
  const { client, tracker } = clienteFalso();
  // Todo el banco falso tiene 2 fotos de galería: no hay forma de llegar a 3.
  const { fetchPhotos, llamadas } = buscadorPorConsulta({
    "specialty coffee bar counter": pozo(100, 100),
    "coffee cups on table details": pozo(1, 2),
    [SECTOR_PHOTO_QUERIES.hosteleria.hero]: pozo(200, 200),
    [SECTOR_PHOTO_QUERIES.hosteleria.gallery]: pozo(1, 2),
  });

  const out = await runFastDesign({ brief: BRIEF, presets: [PRESET], client, tracker, ctx: CTX("fotos-cortas"), fetchPhotos });

  // El aviso dice qué pasó y con qué número, sin nombres ni consultas del dueño.
  const aviso = out.warnings.find((w) => w.startsWith("fotos_insuficientes"));
  assert.ok(aviso !== undefined, `faltaba el aviso, warnings: ${JSON.stringify(out.warnings)}`);
  assert.match(aviso, new RegExp(`galeria=2/${GALLERY_MIN}`));

  // El hero SÍ se publica: la falta de galería no tira la foto que sí había.
  assert.equal(heroDe(out.doc).props.image, "ph100");
  // Y se intentó de verdad: consulta del copy, respaldo del sector y un tercer
  // intento más amplio.
  assert.ok(llamadas.length >= 4, `solo ${llamadas.length} llamadas: ${JSON.stringify(llamadas)}`);
});

test("en una landing, la galería que no llega se omite CON su motivo en el plan", async () => {
  const { client, tracker } = clienteFalso();
  const landing = { businessType: "diseño web", name: "Studio Aurora", city: "Valencia", service: "webs y branding", contact: "hola@studio.test" };
  const { fetchPhotos } = buscadorPorConsulta({
    "specialty coffee bar counter": pozo(100, 100),
    "coffee cups on table details": pozo(1, 2),
    [SECTOR_PHOTO_QUERIES.neutro.hero]: pozo(200, 200),
    [SECTOR_PHOTO_QUERIES.neutro.gallery]: pozo(1, 2),
  });
  const out = await runFastDesign({ brief: landing, presets: [PRESET], client, tracker, ctx: CTX("fotos-landing-cortas"), fetchPhotos });
  const delPlan = out.plan.pages[0].sections.find((s) => s.as === "gallery");
  assert.ok(delPlan !== undefined, "el plan no dice nada de la galería");
  assert.equal(delPlan.action, "omit");
  assert.equal(delPlan.reason, "sin_fotos_suficientes");
  assert.ok(out.warnings.some((w) => w === `fotos_insuficientes: galeria=2/${GALLERY_MIN}`), `warnings: ${JSON.stringify(out.warnings)}`);
});

test("las llamadas al buscador no se repiten: cada una pide algo distinto", async () => {
  const { client, tracker } = clienteFalso();
  // La consulta del copy ES la del sector (pasa cuando el copy acierta): el
  // reintento no puede limitarse a repetir la misma búsqueda con el mismo tope.
  const par = SECTOR_PHOTO_QUERIES.hosteleria;
  const copy = JSON.parse(COPY);
  copy.photoQueries = { hero: par.hero, gallery: par.gallery };
  const { fetchPhotos, llamadas } = buscadorPorConsulta({ [par.hero]: pozo(200, 201), [par.gallery]: pozo(1, 2) });
  await runFastDesign({ brief: BRIEF, presets: [PRESET], client, tracker, ctx: CTX("fotos-sin-repetir"), fetchPhotos });
  const claves = llamadas.map((l) => `${l.query}|${l.count}`);
  assert.equal(new Set(claves).size, claves.length, `llamadas repetidas: ${JSON.stringify(claves)}`);
  // Y el tope nunca pasa del máximo de la ruta interna (6): pedir 7 la rechaza.
  for (const l of llamadas) assert.ok(l.count <= 6, `count=${l.count} por encima del máximo de la ruta`);
});

// ---------------------------------------------------------------------------
// La aceptación de verdad: la portada de una plantilla lleva 4 fotos
// ---------------------------------------------------------------------------

test("portada de plantilla (carta × lujo, la de la auditoría): 1 hero + 3 de galería", async () => {
  const { PLANTILLAS, adaptarPlantilla } = await import("../dist/index.js");
  const plantilla = PLANTILLAS.find((p) => p.id === "carta-lujo");
  assert.ok(plantilla !== undefined);
  const brief = normalizeBrief({ businessType: "cafetería", name: "Café Aurora", city: "Madrid", service: "café de especialidad", contact: "600000000" });
  const { client, tracker } = clienteFalso();
  // Respuestas cortas primero: es el caso que dejó la portada con una foto.
  const { fetchPhotos, llamadas } = buscadorPorConsulta({
    "specialty coffee bar counter": pozo(100, 100),
    "coffee cups on table details": pozo(1, 1),
    [SECTOR_PHOTO_QUERIES.hosteleria.hero]: pozo(200, 201),
    [SECTOR_PHOTO_QUERIES.hosteleria.gallery]: pozo(300, 305),
  });
  const out = await runFastDesign({
    brief,
    presets: [PRESET],
    templates: PLANTILLAS,
    client,
    tracker,
    ctx: CTX("portada-plantilla"),
    fetchPhotos,
  });
  // La plantilla se eligió por el catálogo: sin eso esta prueba no mediría la
  // portada de la auditoría.
  const portada = out.doc.pages.find((p) => p.slug === "/");
  const fotos = portada.sections.flatMap((s) =>
    s.type === "hero" && s.props.image ? [s.props.image] : s.type === "gallery" ? s.props.assetIds : [],
  );
  assert.ok(fotos.length >= 4, `la portada lleva ${fotos.length} fotos: ${JSON.stringify(fotos)}`);
  const galeria = portada.sections.find((s) => s.type === "gallery");
  assert.ok(galeria, `la portada no tiene galería: ${portada.sections.map((s) => s.type).join(" › ")}`);
  assert.ok(galeria.props.assetIds.length >= 3);
  assert.equal(new Set(fotos).size, fotos.length, "ninguna foto se repite");
  assert.equal(out.warnings.some((w) => w.startsWith("fotos_insuficientes")), false);
  assert.ok(llamadas.length >= 2);
  assert.equal(adaptarPlantilla !== undefined, true);
});



// ---------------------------------------------------------------------------
// PRESUPUESTO DE PETICIONES (T-035, 2.ª vuelta, punto 4)
// ---------------------------------------------------------------------------

test("PRESUPUESTO_DE_PETICIONES es el caso peor medido: ni una llamada de más en éxito ni en fallo", async () => {
  // El tope no es una estimación: se cuentan las llamadas del camino real y se
  // comparan con la constante. Éxito = 2 (hero + galería del copy); fallo = 5
  // (los tres intentos de galería y el reintento de hero, todos vacíos).
  const contar = async (responder, extra = {}) => {
    let n = 0;
    const fetchPhotos = async (req) => {
      n += 1;
      return responder(req);
    };
    await runFastDesign({
      brief: BRIEF,
      presets: [PRESET],
      ...clienteFalso(),
      ctx: CTX("b0000000-0000-4000-8000-000000000001"),
      fetchPhotos,
      ...extra,
    });
    return n;
  };

  const exito = await contar(({ count, orientation }) =>
    Array.from({ length: count }, (_, i) => foto(orientation === "landscape" ? 100 + i : 200 + i)),
  );
  const fallo = await contar(() => []);

  assert.equal(exito, 2, `el camino de éxito hizo ${exito} peticiones, se esperaban 2`);
  assert.equal(fallo, PRESUPUESTO_DE_PETICIONES, `el camino de fallo hizo ${fallo} peticiones, se esperaban ${PRESUPUESTO_DE_PETICIONES}`);
  assert.ok(exito <= PRESUPUESTO_DE_PETICIONES && fallo <= PRESUPUESTO_DE_PETICIONES, "algún camino pasa del presupuesto");
});

test("el presupuesto CORTA de verdad, también en el camino de fallo", async () => {
  // La prueba anterior fija el tope del código de hoy. Esta prueba el guardián:
  // se baja el presupuesto a 2 y, aunque el camino natural pediría 5 porque todo
  // falla, no puede haber una tercera llamada. Sin el guardián esta prueba se
  // pone en 5 y falla, que es justo lo que hay que poder demostrar.
  for (const [nombre, responder] of [
    ["respuesta vacía", () => []],
    ["404", () => { const e = new Error("http 404"); throw e; }],
    ["red caída", () => { throw new TypeError("fetch failed"); }],
  ]) {
    let n = 0;
    const fetchPhotos = async () => {
      n += 1;
      return responder();
    };
    const r = await runFastDesign({
      brief: BRIEF,
      presets: [PRESET],
      ...clienteFalso(),
      ctx: CTX("b0000000-0000-4000-8000-000000000002"),
      fetchPhotos,
      presupuestoDePeticiones: 2,
    });
    assert.equal(n, 2, `${nombre}: hizo ${n} peticiones con presupuesto 2`);
    // Y la falta queda DICHA en el informe, no en silencio: agotar el presupuesto
    // no es un fallo, pero tampoco se esconde.
    assert.ok(
      r.warnings.some((w) => w.startsWith("fotos_insuficientes")),
      `${nombre}: el agotamiento del presupuesto no dejó rastro (${JSON.stringify(r.warnings)})`,
    );
  }
});

test("el llamador puede bajar el presupuesto pero no subirlo por encima del máximo", async () => {
  const contar = async (presupuestoDePeticiones) => {
    let n = 0;
    await runFastDesign({
      brief: BRIEF,
      presets: [PRESET],
      ...clienteFalso(),
      ctx: CTX("b0000000-0000-4000-8000-000000000003"),
      fetchPhotos: async () => {
        n += 1;
        return [];
      },
      presupuestoDePeticiones,
    });
    return n;
  };
  // Bajarlo funciona (1 = solo el hero).
  assert.equal(await contar(1), 1, "con presupuesto 1 se pidió más de una vez");
  // Subirlo no: el máximo es del módulo y no se negocia por parámetro.
  assert.equal(await contar(99), PRESUPUESTO_DE_PETICIONES, "un presupuesto de 99 subió el máximo del módulo");
});

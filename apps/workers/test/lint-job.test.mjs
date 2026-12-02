import { test } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE } from "@webdesign/quality/test/fixtures.mjs";
import { lintRelease } from "@webdesign/lint-visual";
import { visualOptions } from "@webdesign/publish";
import { renderPage } from "@webdesign/renderer";
import { processLintJob } from "../dist/index.js";

// Aceptacion de Fase 4 (spec 6.5): el worker analiza un release ya creado y
// guarda sus hallazgos. Ninguna de estas pruebas toca Redis ni Postgres: las
// dependencias son falsas y viven en memoria, que es justo lo que el job puro
// permite.

const SITE = "22222222-2222-4222-8222-222222222222";

// `SAMPLE` esta limpio a proposito (el sistema de diseno no dispara sus propias
// reglas), asi que para ver hallazgos se derivan sus paginas: un `features`
// sin titular propio cuelga sus h3 del h1 del hero, que es SLOP_HEADING_SKIP.
// El resto del documento sigue siendo el de muestra, ya validado.
function conHallazgos() {
  const doc = structuredClone(SAMPLE);
  for (const page of doc.pages) {
    page.sections = [
      { id: "h1", type: "hero", props: { headline: "Hola", cta: { label: "Ir", href: "#x" } } },
      { id: "f1", type: "features", props: { items: [{ title: "A", body: "a" }] } },
    ];
  }
  return doc;
}

// Almacen en memoria con la misma forma que la tabla: una clave por release.
function fakeDeps(docs) {
  const saved = new Map();
  return {
    saved,
    deps: {
      async loadVersion(siteId, version) {
        const doc = docs.get(`${siteId}:${version}`);
        return doc === undefined ? null : { doc };
      },
      async saveFindings(siteId, version, findings) {
        // Como el SQL: reemplaza, no acumula.
        saved.set(`${siteId}:${version}`, findings);
      },
    },
  };
}

test("guarda los hallazgos del release", async () => {
  const { saved, deps } = fakeDeps(new Map([[`${SITE}:3`, conHallazgos()]]));
  const r = await processLintJob({ siteId: SITE, version: 3 }, deps);

  const stored = saved.get(`${SITE}:3`);
  assert.equal(r.count, stored.length);
  assert.ok(r.count > 0, "el documento derivado dispara alguna regla");
  // El contrato de 6.5: cada hallazgo conserva codigo, severidad, mensaje y la
  // pagina de la que sale. Con `rhythmPx` deducido del documento (SAMPLE trae
  // `sectionGap: 160`) tambien sale SLOP_PADDING_CRAMPED, no solo el heading-skip
  // forzado por la fixture.
  // La severidad va clavada por codigo, con el mismo valor exacto de antes: el
  // heading-skip sigue siendo `error` y el relleno estrecho entra como `warning`.
  const severidad = new Map([
    ["SLOP_HEADING_SKIP", "error"],
    ["SLOP_PADDING_CRAMPED", "warning"],
  ]);
  assert.ok(stored.some((f) => f.code === "SLOP_HEADING_SKIP"));
  for (const f of stored) {
    const esperada = severidad.get(f.code);
    assert.ok(esperada !== undefined, `codigo inesperado: ${f.code}`);
    assert.equal(f.severity, esperada, `severidad de ${f.code}`);
    assert.equal(typeof f.message, "string");
    assert.ok(f.pageId === "p_home" || f.pageId === "p_precios");
  }
  assert.equal(saved.size, 1);
});

// `SAMPLE` trae `sectionGap: 160`, y con ese ritmo el relleno de las tarjetas
// (.features li, 1.7rem) queda por debajo de la mitad del hueco: SAMPLE ya NO
// esta limpio para las reglas compartidas, y `publish` avisa de lo mismo. Para
// probar el camino «cero hallazgos» se baja el ritmo, que es lo unico que aqui
// separa un release limpio de uno con relleno estrecho.
test("un sitio limpio se guarda sin hallazgos", async () => {
  const limpio = structuredClone(SAMPLE);
  limpio.theme.spacing.sectionGap = 24;
  const { saved, deps } = fakeDeps(new Map([[`${SITE}:4`, limpio]]));
  const r = await processLintJob({ siteId: SITE, version: 4 }, deps);
  // Guardar cero es lo correcto: borra los de una ejecucion anterior.
  assert.deepEqual(r, { count: 0 });
  assert.deepEqual(saved.get(`${SITE}:4`), []);
});

// La prueba que impide que las dos copias vuelvan a separarse: el job y la
// publicacion se alimentan de las MISMAS opciones (`visualOptions`) sobre el
// mismo HTML, asi que la lista de codigos tiene que coincidir exactamente.
test("el panel y la publicacion dan los mismos codigos para el mismo HTML", async () => {
  const doc = structuredClone(SAMPLE);
  doc.theme.spacing.sectionGap = 160;
  const pages = new Map();
  for (const page of doc.pages) pages.set(page.id, renderPage(doc, page.id, () => undefined));
  // Lo que ve el informe de publicacion, con el helper de `publish` tal cual.
  const publicacion = lintRelease(pages, visualOptions(doc, false)).map((f) => f.code).sort();

  const { saved, deps } = fakeDeps(new Map([[`${SITE}:13`, doc]]));
  await processLintJob({ siteId: SITE, version: 13 }, deps);
  const panel = saved.get(`${SITE}:13`).map((f) => f.code).sort();

  assert.ok(publicacion.length > 0, "el caso de prueba tiene que dar hallazgos");
  assert.deepEqual(panel, publicacion);
});

test("un release inexistente no guarda nada y no lanza", async () => {
  const { saved, deps } = fakeDeps(new Map());
  const r = await processLintJob({ siteId: SITE, version: 9 }, deps);
  assert.deepEqual(r, { count: 0 });
  assert.equal(saved.size, 0);
});

test("repetir el job reemplaza los hallazgos, no los duplica", async () => {
  const { saved, deps } = fakeDeps(new Map([[`${SITE}:1`, conHallazgos()]]));
  const first = await processLintJob({ siteId: SITE, version: 1 }, deps);
  const second = await processLintJob({ siteId: SITE, version: 1 }, deps);

  assert.equal(first.count, second.count);
  assert.equal(saved.size, 1);
  assert.equal(saved.get(`${SITE}:1`).length, second.count);
});

test("el linter corre pagina a pagina sobre el release", async () => {
  const { saved, deps } = fakeDeps(new Map([[`${SITE}:5`, conHallazgos()]]));
  await processLintJob({ siteId: SITE, version: 5 }, deps);
  const pages = new Set(saved.get(`${SITE}:5`).map((f) => f.pageId));
  assert.deepEqual([...pages].sort(), ["p_home", "p_precios"]);
});

// El job de lint del release debe aplicar las MISMAS reglas que la publicacion
// (spec 6.5): hoy `publish` pasa `desdePlantilla` sacado de `design.templateId`,
// y sin eso el re-analisis posterior perdia las anti-ia y el panel mostraba
// menos hallazgos que el informe de publicacion para el mismo HTML.
test("un release de plantilla reanaliza con las anti-ia", async () => {
  // Mismo HTML en los dos casos: solo cambia `design.templateId`. El acento
  // `#6D28D9` cae en la banda violeta/indigo (SLOP_AI_ACCENT).
  const dePlantilla = () => {
    const doc = structuredClone(SAMPLE);
    doc.design.templateId = "editorial-calido";
    doc.theme.colors.accent = "#6D28D9";
    return doc;
  };
  const presetViejo = () => {
    const doc = structuredClone(SAMPLE);
    // Sin `templateId`: documento nacido de un preset del catalogo antiguo.
    doc.theme.colors.accent = "#6D28D9";
    return doc;
  };

  const a = fakeDeps(new Map([[`${SITE}:7`, dePlantilla()]]));
  await processLintJob({ siteId: SITE, version: 7 }, a.deps);
  const conPlantilla = a.saved.get(`${SITE}:7`).map((f) => f.code);
  assert.ok(conPlantilla.includes("SLOP_AI_ACCENT"), "un release de plantilla debe traer SLOP_AI_ACCENT");

  const b = fakeDeps(new Map([[`${SITE}:8`, presetViejo()]]));
  await processLintJob({ siteId: SITE, version: 8 }, b.deps);
  const sinPlantilla = b.saved.get(`${SITE}:8`).map((f) => f.code);
  // Los presets publicados no pasan las anti-ia: no es un defecto para ellos.
  assert.ok(!sinPlantilla.includes("SLOP_AI_ACCENT"), "un preset viejo no debe disparar las anti-ia");
});

// El worker deduce las opciones visuales igual que `publish`
// (`visualOptions`): `rhythmPx` sale del `sectionGap` del documento y
// `pairingExpected` de quien conoce el catalogo. Antes el job componia a mano
// solo `{desdePlantilla}`, asi que el MISMO release daba menos hallazgos en el
// panel que en el informe de publicacion: `SLOP_PADDING_CRAMPED` desaparecia
// por falta de `rhythmPx`.
test("un release con relleno por debajo del ritmo guarda SLOP_PADDING_CRAMPED", async () => {
  // `.features li` lleva `padding: 1.7rem` (27.2px). Con `sectionGap` 160 el
  // umbral de la regla (mitad del ritmo, 80px) lo deja corto; con 24 no.
  const conRitmo = () => {
    const doc = structuredClone(SAMPLE);
    doc.theme.spacing.sectionGap = 160;
    return doc;
  };
  const sinRitmo = () => {
    const doc = structuredClone(SAMPLE);
    doc.theme.spacing.sectionGap = 24;
    return doc;
  };

  const a = fakeDeps(new Map([[`${SITE}:11`, conRitmo()]]));
  await processLintJob({ siteId: SITE, version: 11 }, a.deps);
  const estrecho = a.saved.get(`${SITE}:11`).map((f) => f.code);
  assert.ok(
    estrecho.includes("SLOP_PADDING_CRAMPED"),
    "el mismo release debe traer en el panel el hallazgo que da el informe de publicacion",
  );

  // Control: mismo HTML y misma regla, pero el ritmo no da margen al aviso. Si
  // esto dispara, el job estaria marcando de mas y no deduciendolo del documento.
  const b = fakeDeps(new Map([[`${SITE}:12`, sinRitmo()]]));
  await processLintJob({ siteId: SITE, version: 12 }, b.deps);
  const holgado = b.saved.get(`${SITE}:12`).map((f) => f.code);
  assert.ok(!holgado.includes("SLOP_PADDING_CRAMPED"), "sin margen bajo el ritmo no hay defecto");
});

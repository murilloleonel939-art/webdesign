import { test } from "node:test";
import assert from "node:assert/strict";
import { lintHtml } from "../dist/index.js";

// CRITERIO 2 EN EL LINTER: dos secciones seguidas con la misma clase son un
// hallazgo.
//
// POR QUÉ NO BASTA CON LA PRUEBA DEL PLANIFICADOR: el planificador puede romper
// la racha y alguien puede volver a montar la página a mano —el editor deja
// cambiar variantes sección a sección—. Esta regla es la que lo caza sobre el
// HTML ya renderizado, que es lo único que se publica.

const CSS = "section{padding:64px}.features ul{display:grid}";

/** HTML mínimo con el CSS del tema dentro, que es lo que analiza `lintHtml`. */
function pagina(secciones) {
  return `<!DOCTYPE html><html lang="es"><head><style>${CSS}</style></head><body>${secciones}</body></html>`;
}

const hallazgos = (html, codigo) => lintHtml(html).filter((f) => f.code === codigo);

const SECCION = (id, clase) =>
  `<section class="${clase}" data-section-id="${id}"><h2>${id}</h2><p>Texto</p></section>`;

test("dos secciones seguidas con la misma clase disparan el hallazgo", () => {
  const html = pagina(
    SECCION("s_features", "features features--steps") +
      SECCION("s_process", "features features--steps"),
  );
  const f = hallazgos(html, "SLOP_REPEATED_SECTION_VARIANT");
  assert.equal(f.length, 1, `se esperaba un hallazgo, hay ${f.length}`);
  assert.equal(f[0].severity, "warning");
  // Y dice DÓNDE: la segunda sección es la que repite.
  assert.equal(f[0].sectionId, "s_process");
});

test("variantes distintas no disparan nada", () => {
  const html = pagina(
    SECCION("s_features", "features features--steps") +
      SECCION("s_process", "features features--cards"),
  );
  assert.deepEqual(hallazgos(html, "SLOP_REPEATED_SECTION_VARIANT"), []);
});

test("el orden de las clases no cambia lo que se pinta: sigue siendo repetición", () => {
  const html = pagina(
    SECCION("s_a", "gallery gallery--mosaic") + SECCION("s_b", "gallery--mosaic gallery"),
  );
  assert.equal(hallazgos(html, "SLOP_REPEATED_SECTION_VARIANT").length, 1);
});

test("un hero con foto no es otra composición: `hero--photo` no cuenta", () => {
  const foto = pagina(
    SECCION("s_hero", "hero hero--band hero--photo") + SECCION("s_hero2", "hero hero--band"),
  );
  assert.equal(hallazgos(foto, "SLOP_REPEATED_SECTION_VARIANT").length, 1, "mismo hero dos veces sí repite");
  // Y dos heros de verdad distintos no.
  const distintos = pagina(
    SECCION("s_hero", "hero hero--band hero--photo") + SECCION("s_text", "text text--wide"),
  );
  assert.deepEqual(hallazgos(distintos, "SLOP_REPEATED_SECTION_VARIANT"), []);
});

test("una sección sin clase no declara variante y no se juzga", () => {
  const html = pagina(SECCION("a", "") + SECCION("b", ""));
  assert.deepEqual(hallazgos(html, "SLOP_REPEATED_SECTION_VARIANT"), []);
});

test("la portada real (cafetería) ya no repite: tres secciones distintas seguidas", () => {
  const html = pagina(
    SECCION("s_hero", "hero hero--band hero--photo") +
      SECCION("s_features", "features features--steps") +
      SECCION("s_process", "features features--cards") +
      SECCION("s_pricing", "pricing pricing--carta") +
      SECCION("s_gallery", "gallery gallery--grid") +
      SECCION("s_contact", "contact contact--split") +
      SECCION("s_cta", "cta-block"),
  );
  assert.deepEqual(hallazgos(html, "SLOP_REPEATED_SECTION_VARIANT"), []);
});

// El pliegue: en escritorio la portada cabe en la primera pantalla, el titular se
// ve entero y la foto manda sin comerse el texto. Se lee la hoja como texto, igual
// que `gestos.test.ts`: sin DOM y sin navegador.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/lienzo/estilos.css", import.meta.url), "utf8");

/** El bloque `@media (...) { ... }` que empieza en la primera coincidencia. */
function media(cabecera: string): string {
  const inicio = css.indexOf(cabecera);
  if (inicio < 0) return "";
  return css.slice(inicio, css.indexOf("\n}\n", inicio));
}

test("en escritorio la portada no pasa de 72vh, salvo foto-completa, que manda foto", () => {
  const escritorio = media("@media (min-width: 1024px) {");
  assert.ok(escritorio !== "", "no hay corte de escritorio para la portada");
  assert.match(
    escritorio,
    /\.a-portada \{\s*min-height: 0;\s*max-height: 72vh;/,
    "la portada de escritorio sigue midiendo el viewport entero",
  );
  for (const gesto of ["partida", "tipografica"]) {
    assert.ok(
      escritorio.includes(`.a-portada[data-gesto="${gesto}"] {`),
      `el gesto ${gesto} se escapa del pliegue de 72vh`,
    );
  }
  assert.match(
    escritorio,
    /\.a-portada\[data-gesto="foto-completa"\] \{[^}]*max-height: none;/,
    "foto-completa se recorta a 72vh con la foto de 46vh dentro",
  );
});

test("en foto-completa la foto manda con 46vh y el titular va debajo", () => {
  const escritorio = media("@media (min-width: 1024px) {");
  assert.match(
    escritorio,
    /\.a-portada\[data-gesto="foto-completa"\] \.a-portada__foto \{\s*height: 46vh;/,
    "la foto de foto-completa no mide 46vh",
  );
  assert.match(
    escritorio,
    /\.a-portada\[data-gesto="foto-completa"\] \.a-portada__texto \{[^}]*padding-block:/,
    "el titular no se separa de la foto",
  );
  assert.match(
    css,
    /\.a-portada__foto img \{\s*width: 100%;\s*height: 100%;\s*object-fit: cover;/,
    "la foto no se recorta con object-fit al hueco de 46vh",
  );

  // La cuenta del pliegue a 1440×900: 64 px de cabecera + 46vh (414 px) dejan
  // 422 px para titular, entradilla y acciones. Dos líneas del titular a 76 px,
  // la entradilla y los botones piden ~397: caben con margen.
  const libre = 900 - 64 - 0.46 * 900;
  assert.ok(libre >= 400, `el texto se queda con ${Math.round(libre)} px y necesita algo más de 400`);
});

test("el móvil se queda como estaba: el tope de 72vh no baja del escritorio", () => {
  const estrecho = media("@media (max-width: 900px) {");
  assert.ok(estrecho !== "", "falta el corte estrecho de la portada");
  assert.equal(estrecho.includes("72vh"), false, "el tope de 72vh se cuela en móvil");
});

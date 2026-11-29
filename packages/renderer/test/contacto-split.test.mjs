import { test } from "node:test";
import assert from "node:assert/strict";
import { renderPage, themeCss } from "../dist/index.js";
import { reglasDe, valor } from "./cascada.mjs";
import { temas } from "./catalogo.mjs";

// CRITERIO 3: `contact--split` NUNCA DEJA UNA COLUMNA VACÍA.
//
// QUÉ SE MIDIÓ (28-nov): en la portada de la cafetería la columna derecha de
// `contact--split` quedaba completamente vacía. La sección es una rejilla de dos
// columnas —datos del negocio a un lado, formulario al otro— y el dueño no había
// dejado correo ni teléfono: la primera columna se quedaba sin nada que poner y
// el formulario se iba a la izquierda, dejando media sección en negro.
//
// Arreglado en los dos sitios que hacen falta: el componente deja de pedir la
// rejilla cuando no hay datos, y la hoja cierra a una columna el caso que llegue
// de un documento editado a mano (donde no hay componente que valga).

const TEMA = {
  colors: { ground: "#f7f7f2", ink: "#172033", accent: "#1f4ed8" },
  typography: { family: "editorial", scale: "large" },
  spacing: { margin: 64, sectionGap: 72 },
  radius: "rounded",
};

const documento = (props, variant) => ({
  schemaVersion: 1,
  meta: { name: "Prueba", lang: "es" },
  design: { brief: "", idea: "Prueba", presetId: "editorial", dials: { variance: 4, motion: 2, density: 4 } },
  theme: TEMA,
  assets: [],
  pages: [
    {
      id: "p1",
      slug: "/",
      seo: { title: "Prueba", description: "Prueba del contacto.", noindex: false },
      sections: [{ id: "s_contact", type: "contact", ...(variant === undefined ? {} : { variant }), props }],
    },
  ],
});

const claseDeLaSeccion = (html) => /<section class="([^"]*)"/.exec(html)?.[1];

test("sin correo ni teléfono, el contacto NO pide la rejilla de dos columnas", () => {
  for (const variant of ["split", "split-invertido"]) {
    const clase = claseDeLaSeccion(renderPage(documento({ cta: { label: "Escribir", href: "#contacto" } }, variant), "p1"));
    assert.equal(clase, "contact", `contact--${variant} sin datos salió como «${clase}»`);
  }
});

test("con correo o teléfono, la rejilla se mantiene: los datos llenan su columna", () => {
  const conCorreo = claseDeLaSeccion(renderPage(documento({ email: "ana@ejemplo.com" }, "split"), "p1"));
  assert.equal(conCorreo, "contact contact--split");
  const conTelefono = claseDeLaSeccion(renderPage(documento({ phone: "600000000" }, "split-invertido"), "p1"));
  assert.equal(conTelefono, "contact contact--split contact--invertido");
  // Y sin variante, el contacto sigue siendo una columna con o sin datos.
  assert.equal(claseDeLaSeccion(renderPage(documento({ email: "ana@ejemplo.com" }), "p1")), "contact");
});

test("el formulario es el único hijo cuando no hay datos: no queda hueco que llenar", () => {
  const html = renderPage(documento({ cta: { label: "Escribir", href: "#contacto" } }, "split"), "p1");
  const seccion = html.slice(html.indexOf("<section"));
  // Ni enlaces de contacto sueltos, ni párrafos: fuera del formulario no hay
  // nada, que es justo el caso en el que la rejilla dejaba media sección vacía.
  const fueraDelFormulario = seccion.slice(0, seccion.indexOf("<form"));
  assert.doesNotMatch(fueraDelFormulario, /<a |<p |<address|<img/);
  assert.match(html, /<form class="lead-form"/);
});

test("el layout del contacto lo decide LA CLASE: la hoja no tiene regla propia", () => {
  // ANTES esta prueba exigía que la hoja tuviera una regla `:has` que cerrara el
  // split sin datos para «el documento editado a mano». Ese era el SEGUNDO dueño
  // de la decisión, y el que se equivocaba: contaba `address`, `figure`, `img`,
  // `iframe` y `p`, cosas que el componente no pinta, y en un navegador sin
  // soporte de `:has` la regla no aplica y la rejilla vuelve (T-035, 2.ª vuelta).
  //
  // El contrato ahora es el inverso y más fuerte: la hoja NO opina. Si la clase
  // no dice `contact--split`, el layout es una columna, y eso se cumple en los
  // doce temas y sin ninguna capacidad del navegador de por medio.
  for (const [id, tema] of temas()) {
    const reglas = reglasDe(themeCss(tema));
    const conHas = reglas.filter((r) => r.selector.includes(":has") && r.selector.includes(".contact"));
    assert.deepEqual(conHas.map((r) => r.selector), [], `${id}: el contacto volvió a depender de :has para el layout`);

    // Y el contacto sin rejilla declara UNA columna en los doce temas: no basta
    // con que no haya rejilla, tiene que estar dicho para poder medirlo.
    const unaColumna = reglas.filter((r) => r.selector === ".contact");
    assert.ok(unaColumna.length > 0, `${id}: no hay regla base para .contact`);
    const decls = unaColumna.map((r) => valor(r.decls, "grid-template-columns")).find((v) => v !== undefined);
    assert.equal(decls, "1fr", `${id}: el contacto sin datos no declara una columna (${decls})`);
    // Un solo dueño también significa que el split no lleva ninguna condición
    // sobre su contenido: la clase que llega ya viene decidida.
    // `.contact--split` se declara DOS veces con intención: la de escritorio
    // (rejilla de dos pistas) y la de móvil, dentro de su `@media`. La de
    // escritorio es la única sin media y no puede llevar condición de contenido.
    const split = reglas.filter((r) => r.selector === ".contact--split" && r.media === "");
    assert.equal(split.length, 1, `${id}: hay ${split.length} reglas de escritorio para .contact--split, se esperaba una`);
    assert.match(valor(split[0].decls, "grid-template-columns") ?? "", /minmax/, `${id}: contact--split no es una rejilla de dos columnas`);
  }
});

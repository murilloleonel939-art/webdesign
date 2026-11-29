import { test } from "node:test";
import assert from "node:assert/strict";
import { temaDePrueba, htmlDeContacto, claseDelHtml, columnasDelHtml } from "./contacto-util.mjs";

// T-035, 2.ª VUELTA · PUNTOS 2 Y 3: UN SOLO DUEÑO DE LA DECISIÓN DE CONTACTO.
//
// QUÉ ESTABA MAL: la decisión de si el contacto va en dos columnas se tomaba dos
// veces y con criterios distintos.
//
//   · `claseDeSeccion` (packages/ui-components/src/sections.tsx) miraba SOLO
//     `typeof props.email === "string"` y `typeof props.phone === "string"`.
//   · la hoja (packages/renderer/src/theme-css.ts) decidía con
//     `.contact--split:not(:has(>a,>address,>figure,>img,>iframe,>p))`,
//     contando además address, figure, img, iframe y p.
//
// Consecuencia medible: con una dirección en el documento, una parte decía «una
// columna» y la otra seguía partiendo en dos. Y un correo vacío (`""`) pasaba el
// `typeof` de la clase y no pintaba nada, así que la primera columna volvía a
// quedarse vacía —el defecto original, por otra puerta—.
//
// CÓMO SE COMPRUEBA AHORA, en los mismos casos para las dos mitades:
//   1. se renderiza el documento de verdad y se lee la clase del HTML;
//   2. se resuelve `grid-template-columns` de esa clase con la cascada real
//      (especificidad + orden, la misma que usa el navegador);
//   3. se exige que la CLASE y las COLUMNAS digan lo mismo: `contact--split` ⇔
//      dos columnas; `contact` a secas ⇔ una.
//
// El punto 3 sale gratis de aquí: si la clase decide y la hoja solo pinta, no
// queda ningún `:has` que un navegador pueda no soportar, así que el layout no
// puede partirse por falta de soporte. La última prueba lo verifica sobre el CSS
// emitido y sobre el comportamiento con el selector recortado.

/**
 * LOS SEIS CASOS QUE PIDIÓ TESTING, y por qué cada uno está.
 *
 * `props` es lo que el dueño dejó; `tieneDatos` es lo que la tabla exige. La
 * columna `porQue` no se imprime: está para que el siguiente que lea la tabla
 * sepa qué defecto cubre cada fila en vez de deducirlo.
 */
const CASOS = [
  {
    nombre: "solo email",
    props: { email: "ana@ejemplo.com" },
    tieneDatos: true,
    porQue: "el caso que la clase ya cubría: la primera columna tiene el correo",
  },
  {
    nombre: "solo teléfono",
    props: { phone: "600000000" },
    tieneDatos: true,
    porQue: "el otro dato que la clase ya miraba",
  },
  {
    nombre: "solo dirección",
    props: { address: "Calle Mayor 3, Valencia" },
    tieneDatos: false,
    porQue:
      "EL CASO DEL DEFECTO: la hoja contaba `address` con :has y partía en dos; la clase no lo pinta, así que la columna quedaba vacía",
  },
  {
    nombre: "solo imagen",
    props: { image: "asset-1" },
    tieneDatos: false,
    porQue: "la hoja contaba `img`; el componente de contacto no pinta imágenes",
  },
  {
    nombre: "ninguno",
    props: { cta: { label: "Escribir", href: "#contacto" } },
    tieneDatos: false,
    porQue: "el defecto original del 28-nov: media sección en negro",
  },
  {
    nombre: "todos",
    props: { email: "ana@ejemplo.com", phone: "600000000", address: "Calle Mayor 3", image: "asset-1" },
    tieneDatos: true,
    porQue: "con datos de sobra no se cierra nada: la rejilla se queda",
  },
];

/** Los propios datos, más los que la hoja miraba y el componente no pinta. */
const PROPS_QUE_LA_HOJA_MIRABA = ["address", "image"];

for (const variant of [undefined, "split", "split-invertido"]) {
  test(`la clase y las columnas coinciden en los seis casos${variant === undefined ? " (sin variante)" : ` (${variant})`}`, () => {
    const filas = [];
    const fallos = [];
    for (const caso of CASOS) {
      const html = htmlDeContacto(caso.props, variant);
      const clase = claseDelHtml(html);
      const columnas = columnasDelHtml(html, variant);

      // Lo que la clase DICE y lo que la hoja HACE, en la misma fila.
      const laClaseQuiereDos = clase.includes("contact--split");
      const laHojaHaceDos = columnas === 2;
      // Dos columnas piden DOS cosas: que la variante lo pida y que haya datos
      // que poner en la primera. Sin variante, el contacto es una columna
      // aunque haya correo: es el comportamiento de siempre y no se cambia.
      const esperadas = caso.tieneDatos && variant !== undefined;
      filas.push(
        `${caso.nombre.padEnd(14)} clase="${clase}" → ${columnas} columna${columnas === 1 ? "" : "s"}`,
      );
      if (laClaseQuiereDos !== laHojaHaceDos) {
        fallos.push(`${caso.nombre}: la clase dice ${laClaseQuiereDos ? "dos" : "una"} y la hoja pinta ${columnas}`);
      }
      if (laHojaHaceDos !== esperadas) {
        fallos.push(`${caso.nombre}: se esperaban ${esperadas ? "dos" : "una"} columnas y salieron ${columnas} (${caso.porQue})`);
      }
    }
    console.log(`\ncontacto · ${variant ?? "sin variante"}\n` + filas.join("\n"));
    assert.deepEqual(fallos, [], `la clase y el layout no coinciden:\n${fallos.join("\n")}`);
  });
}

test("un dato vacío no pide dos columnas: lo que no se pinta no cuenta", () => {
  // Dos puertas para el mismo defecto —rejilla con la primera columna vacía—:
  //
  //   1. `phone: "   "` SÍ llega al renderer (el esquema solo mira la longitud) y
  //      el componente no pintaría el enlace de un teléfono en blanco.
  //   2. `email: ""` ni siquiera pasa el esquema (`z.string().email()`), así que
  //      no hace falta defenderse en el layout: se comprueba el rechazo, que es
  //      el guardián de verdad.
  for (const props of [{ phone: "   " }, { phone: "" }]) {
    const html = htmlDeContacto(props, "split");
    assert.equal(claseDelHtml(html), "contact", `${JSON.stringify(props)}: la clase pide rejilla y no hay nada que poner`);
    assert.equal(columnasDelHtml(html, "split"), 1, `${JSON.stringify(props)}: la hoja parte en dos sin datos`);
  }
  assert.throws(() => htmlDeContacto({ email: "" }, "split"), /Invalid email address/, "un correo vacío tiene que rechazarse en el esquema");
});

test("la dirección y la imagen no cambian el layout: el componente no las pinta", () => {
  // Estos dos son JUSTO los que la hoja contaba con `:has` y la clase no. Si
  // alguno volviera a partir en dos, esta prueba lo dice con su nombre.
  for (const clave of PROPS_QUE_LA_HOJA_MIRABA) {
    const html = htmlDeContacto({ [clave]: "valor" }, "split");
    assert.equal(claseDelHtml(html), "contact", `${clave}: la clase pide rejilla pero el componente no pinta ${clave}`);
    assert.equal(columnasDelHtml(html, "split"), 1, `${clave}: la hoja vuelve a partir en dos`);
    // Y lo que de verdad sale en el HTML no es un enlace vacío: ni dirección ni
    // imagen pintadas, porque `ContactSection` no las conoce.
    const seccion = html.slice(html.indexOf("<section"), html.indexOf("<form"));
    assert.doesNotMatch(seccion, /<address|<img/, `${clave}: el contacto pintó algo que dice no pintar`);
  }
});

test("PUNTO 3: el layout del contacto YA NO depende de :has", () => {
  const css = temaDePrueba();
  // 1. Ninguna regla de `:has` sobre `.contact` en la hoja emitida. Si apareciera
  //    otra vez, volvería el defecto en un navegador sin soporte.
  const reglasDeContactoConHas = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .filter((bloque) => bloque.includes(":has") && bloque.includes(".contact"));
  assert.deepEqual(reglasDeContactoConHas, [], "quedó un :has sobre .contact en la hoja");

  // 2. Y sin `:has`, el layout no se parte: se recorta el selector del CSS
  //    eliminando cualquier regla que lo use (que es lo que hace un navegador
  //    sin soporte: la regla no aplica) y las columnas siguen coincidiendo.
  const sinHas = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .filter((bloque) => !bloque.includes(":has"))
    .join("}");
  for (const caso of CASOS) {
    const html = htmlDeContacto(caso.props, "split");
    const columnas = columnasDelHtml(html, "split", sinHas);
    assert.equal(
      columnas,
      caso.tieneDatos ? 2 : 1,
      `${caso.nombre}: sin :has salieron ${columnas} columnas`,
    );
  }
});

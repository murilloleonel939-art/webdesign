// El lienzo de una oferta: las cuatro secciones que venden (qué incluye, prueba,
// precio, objeciones) y el cierre que repite la llamada. Se lee la fuente y la
// hoja como texto, igual que `lienzo.test.ts`: sin DOM y sin navegador.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function leer(ruta: string): string {
  return readFileSync(new URL(ruta, import.meta.url), "utf8");
}

const pagina = leer("../src/lienzo/Pagina.tsx");
const css = leer("../src/lienzo/estilos.css");

/** El primer bloque de reglas del selector, con sus llaves. */
function bloque(fuente: string, selector: string): string {
  const inicio = fuente.indexOf(`${selector} {`);
  if (inicio < 0) return "";
  return fuente.slice(inicio, fuente.indexOf("}", inicio) + 1);
}

const OFERTA = ["incluye", "prueba", "precio", "objeciones"] as const;

test("el lienzo pinta las cuatro secciones de la oferta, en el orden de la anatomía", () => {
  const posiciones = OFERTA.map((id) => pagina.indexOf(`oferta && visible("${id}")`));
  for (const [indice, posicion] of posiciones.entries()) {
    assert.ok(posicion > -1, `no se pinta «${OFERTA[indice]}»`);
  }
  assert.deepEqual(posiciones, [...posiciones].sort((a, b) => a - b), "el orden no es el de la anatomía");
  assert.ok(posiciones[0]! > pagina.indexOf('visible("portada")'), "«incluye» va antes de la portada");
  assert.ok(posiciones[3]! < pagina.indexOf('visible("cierre")'), "«objeciones» va después del cierre");
});

test("las cuatro secciones son de la oferta: el negocio local no cambia", () => {
  assert.ok(
    pagina.includes('const oferta = plan.arquetipo === "oferta"'),
    "el lienzo no distingue el arquetipo",
  );
  for (const id of OFERTA) {
    assert.ok(pagina.includes(`oferta && visible("${id}")`), `«${id}» no está atada al arquetipo`);
  }
  // Las secciones del local siguen como estaban: sin condición de arquetipo.
  for (const id of ["barra", "local", "horario", "frase"]) {
    assert.ok(pagina.includes(`visible("${id}")`), `falta «${id}»`);
    assert.equal(
      pagina.includes(`oferta && visible("${id}")`),
      false,
      `«${id}» no es de la oferta`,
    );
  }
});

test("cada sección lee el cuerpo que el motor guarda para ella, y es editable", () => {
  const claves = [
    "copy.localTitulo",
    "copy.localParrafos.",
    "copy.testimonioTitulo",
    "datos.testimonio.texto",
    "datos.testimonio.autor",
    "copy.cartaTitulo",
    "copy.cartaNota",
    "copy.horarioTitulo",
    "copy.horarioNota",
  ];
  for (const clave of claves) {
    assert.ok(pagina.includes(clave), `la sección no lee «${clave}»`);
  }
  // El cuerpo de «qué incluye» es la lista de párrafos, no un párrafo suelto.
  assert.ok(pagina.includes("copy.localParrafos.map("), "«qué incluye» no recorre la lista");
});

test("la prueba no se inventa: sin testimonio no hay sección", () => {
  const prueba = pagina.slice(pagina.indexOf("function Prueba("), pagina.indexOf("function Precio("));
  assert.ok(prueba.includes("if (testimonio === null) return null"), "la prueba se pinta sin cita");
  assert.ok(prueba.includes("<blockquote"), "la cita no es una cita");
});

test("qué incluye es una lista con filetes, no una rejilla de tarjetas", () => {
  const fila = bloque(css, ".a-incluye__fila");
  assert.ok(fila.length > 0, "no hay filas de «qué incluye»");
  assert.match(fila, /border-(top|bottom): 1px solid var\(--hairline\)/, "la fila no lleva filete");
  assert.equal(/box-shadow/.test(fila), false, "la fila es una tarjeta con sombra");
  assert.equal(/background/.test(fila), false, "la fila es una tarjeta con fondo");
  const lista = bloque(css, ".a-incluye__lista");
  assert.equal(/repeat\(3/.test(lista), false, "la lista es una rejilla de tres columnas");
  assert.ok(pagina.includes('className="a-incluye__lista"'), "el lienzo no usa la lista de filetes");
  assert.ok(pagina.includes('como="p"'), "el cuerpo de la lista no es texto");
});

test("el precio tiene jerarquía propia: banda de tinta y la cifra en display", () => {
  const banda = bloque(css, ".a-precio");
  assert.ok(banda.length > 0, "no hay banda de precio");
  assert.ok(banda.includes("background: var(--tinta)"), "la banda no va sobre tinta");
  assert.ok(banda.includes("color: var(--papel)"), "la banda no fija su tinta");

  const cifra = bloque(css, ".a-precio__cifra");
  assert.ok(cifra.length > 0, "no hay cifra de precio");
  assert.ok(cifra.includes("font-family: var(--display)"), "la cifra no va en la display");
  assert.ok(cifra.includes("font-size: var(--t1)"), "la cifra no es el tamaño mayor");

  // La cifra manda: el rótulo es el único más pequeño y no repite lo que ya dice
  // el precio («Precio cerrado antes de empezar» con un «PREcio» encima).
  const rotulo = bloque(css, ".a-precio__rotulo");
  assert.ok(rotulo.includes("font-size: var(--t3)"), "el rótulo del precio no es menor que la cifra");
  const precio = pagina.slice(pagina.indexOf("function Precio("), pagina.indexOf("function Objeciones("));
  assert.ok(
    precio.includes("startsWith(normalizar("),
    "el rótulo repite la primera palabra del precio",
  );
});

test("las objeciones se leen en texto corrido, sin cajas", () => {
  const texto = bloque(css, ".a-objeciones__texto");
  assert.ok(texto.length > 0, "no hay texto de objeciones");
  assert.ok(texto.includes("max-width:"), "el texto corre de borde a borde");
  assert.equal(/background|border-radius|box-shadow/.test(texto), false, "las objeciones son cajas");
  assert.ok(pagina.includes('className="a-objeciones__texto"'), "el lienzo no pinta el texto");
});

test("la portada de una oferta lleva al precio y el cierre repite la llamada", () => {
  const acciones = pagina.slice(pagina.indexOf("function Acciones("), pagina.indexOf("function primerTramo("));
  assert.ok(acciones.includes('href: "#precio"'), "la portada no ofrece el precio");
  assert.ok(acciones.includes("plan.copy.llamadaPrimaria"), "la portada no usa la llamada del plan");

  const cierre = pagina.slice(pagina.indexOf("function Cierre("), pagina.indexOf("export function Pagina("));
  assert.ok(cierre.includes("a-accion--primaria"), "la llamada del cierre no es sólida");
  assert.ok(cierre.includes('"#precio"'), "sin teléfono, el cierre no repite la llamada");
  assert.ok(cierre.includes("copy.llamadaPrimaria"), "el cierre no repite la llamada del plan");
});

test("lo nuevo no trae emojis, ni degradados, ni mono en lo que se edita", () => {
  const fuente = pagina + css;
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(fuente), false, "hay un emoji");
  for (const selector of [".a-precio__cifra", ".a-precio__rotulo", ".a-incluye__texto", ".a-objeciones__texto"]) {
    const regla = bloque(css, selector);
    assert.equal(/var\(--datos\)|mono/.test(regla), false, `«${selector}» va en mono y se edita`);
  }
});

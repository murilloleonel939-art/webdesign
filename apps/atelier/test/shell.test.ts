// Pruebas de la fase 3: el shell (chat + lienzo), la edición en sitio, las
// sugerencias aplicables y la página publicada con las ediciones encima.
// Se leen las fuentes como texto, igual que en `lienzo.test.ts`: sin DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { documentoPublicado } from "../src/motor/index.ts";
import { CARACTERES_NO_PUBLICABLES } from "../src/motor/publicable.ts";

function fuente(ruta: string): string {
  return readFileSync(new URL(`../src/${ruta}`, import.meta.url), "utf8");
}

test("el shell es chat de 380 px a la izquierda y lienzo con scroll propio", () => {
  const css = fuente("lienzo/estilos.css");
  assert.ok(css.includes(".a-shell {"));
  assert.ok(css.includes("grid-template-columns: 380px minmax(0, 1fr);"), "el chat no mide 380 px");

  const lienzo = css.slice(css.indexOf(".a-lienzo {"), css.indexOf(".a-lienzo {") + 300);
  assert.ok(lienzo.includes("overflow-y: auto"), "el lienzo no tiene scroll propio");
  // El lienzo va a tamaño real. Quien se escala es la miniatura de la tira, que es
  // otra caja: aquí se comprueba que el escalado no se ha filtrado al lienzo.
  assert.equal(lienzo.includes("transform: scale("), false, "el lienzo no va a escala real si se escala");
});

test("en móvil la página va primero y el chat es una hoja inferior", () => {
  const css = fuente("lienzo/estilos.css");
  const movil = css.slice(css.indexOf("@media (max-width: 900px) {"));
  assert.ok(movil.includes(".a-lienzo"), "el móvil no reordena el lienzo");
  assert.ok(/\.a-lienzo \{[^}]*order: 1;/.test(movil), "la página no va primero en móvil");
  assert.ok(/\.a-chat \{[^}]*position: fixed;/.test(movil), "el chat no es hoja inferior");
  assert.ok(movil.includes("bottom: 0;"));
  assert.ok(movil.includes(".a-chat__asa"), "falta el asa de la hoja");
});

test("en móvil la hoja arranca cerrada: solo el asa con «¿Qué cambiamos?»", () => {
  const css = fuente("lienzo/estilos.css");
  const chat = fuente("lienzo/Chat.tsx");
  const app = fuente("lienzo/App.tsx");
  const movil = css.slice(css.indexOf("@media (max-width: 900px) {"));

  assert.ok(chat.includes("¿Qué cambiamos?"), "el asa no lleva su línea de texto");
  assert.ok(chat.includes("a-chat__tirador"), "falta el tirador que abre la hoja");
  assert.ok(chat.includes("aria-expanded"), "el tirador no anuncia si la hoja está abierta");
  assert.ok(chat.includes("onPointerDown") && chat.includes("onPointerUp"), "la hoja no se abre deslizando");

  const hoja = /\.a-chat \{[^}]*position: fixed;[^}]*\}/.exec(css)?.[0] ?? "";
  assert.ok(hoja.includes("transform: translateY(calc(100%"), "la hoja cerrada no se esconde dejando el asa");
  assert.ok(movil.includes(".a-shell--hoja-abierta .a-chat"), "no hay estado de hoja abierta");
  assert.ok(/\.a-shell--hoja-abierta \.a-chat \{[^}]*translateY\(0\)/.test(movil), "abrir no devuelve la hoja");

  assert.ok(app.includes("a-shell--hoja-abierta"), "el shell no refleja la hoja abierta");
  assert.ok(/onPointerDown=\{[^}]*setHojaAbierta\(false\)/.test(app), "tocar la página no cierra la hoja");
  assert.ok(app.includes("matchMedia"), "el cierre por toque no se limita a móvil");
  assert.ok(/useState\(false\)/.test(app), "la hoja no arranca cerrada");
});

test("el botón de la cabecera oculta el chat y la página llena el ancho", () => {
  const css = fuente("lienzo/estilos.css");
  const app = fuente("lienzo/App.tsx");

  assert.ok(app.includes("a-shell__alternar"), "falta el botón de ocultar/mostrar el chat");
  assert.ok(app.includes("Ocultar chat") && app.includes("Mostrar chat"), "el botón no dice qué hace");
  assert.ok(app.includes("a-shell--sin-chat"), "el shell no tiene estado sin chat");
  assert.ok(app.includes('aria-controls="chat-estudio"'), "el botón no apunta al chat");

  // Es un control de icono: el texto va en aria-label, no en el cuerpo del botón.
  assert.ok(/aria-label=\{chatVisible \? "Ocultar chat"/.test(app), "el control de icono no lleva aria-label");
  assert.ok(app.includes("IconoPanel"), "el control no dibuja su icono");
  const alternar = css.slice(css.indexOf(".a-shell__alternar {"), css.indexOf(".a-shell__alternar {") + 320);
  assert.ok(alternar.includes("width: 44px") && alternar.includes("min-height: 44px"), "el control de icono no mide 44 px");
  const publicar = css.slice(css.indexOf(".a-shell__publicar {"), css.indexOf(".a-shell__publicar {") + 320);
  assert.ok(publicar.includes("min-height: 44px"), "Publicar no mide 44 px de alto");
  assert.equal(/font-family:[^;]*Plex/.test(publicar), false, "Publicar se pinta en monoespaciada");

  assert.ok(
    /\.a-shell--sin-chat \.a-chat \{[^}]*display: none;/.test(css),
    "ocultar el chat no lo retira del flujo",
  );
  assert.ok(
    /\.a-shell--sin-chat \{[^}]*grid-template-columns: minmax\(0, 1fr\);/.test(css),
    "sin chat el lienzo no ocupa el ancho completo",
  );
});

test("el titular escala con clamp según el ancho del lienzo, no del viewport", () => {
  const css = fuente("lienzo/estilos.css");

  assert.ok(/\.a-lienzo \{[^}]*container-type: inline-size;/.test(css), "el lienzo no es contenedor");
  const regla = css.slice(css.indexOf(".a-lienzo .a-pagina {"), css.indexOf(".a-lienzo .a-pagina {") + 160);
  assert.ok(regla.includes("--t1: clamp("), "el titular del lienzo no escala con clamp");
  assert.ok(regla.includes("cqw"), "el clamp no se mide contra el ancho del lienzo");

  // La publicada no lleva la regla del shell: su --t1 sigue atado al viewport.
  const base = css.slice(0, css.indexOf(".a-lienzo {"));
  assert.equal(base.includes("cqw"), false, "el clamp del lienzo se filtró a la página publicada");
});

test("la cabecera del shell lleva Atelier, el sitio y Publicar", () => {
  const app = fuente("lienzo/App.tsx");
  assert.ok(app.includes(">Atelier<"), "falta la marca Atelier");
  assert.ok(app.includes("plan.datos.nombre"), "falta el nombre del sitio");
  assert.ok(app.includes("Publicar"), "falta el botón Publicar");
  assert.ok(app.includes("/p/${"), "el enlace publicado no se arma con /p/:id");
  assert.ok(app.includes("navigator.clipboard.writeText"), "Publicar no copia el enlace");
  assert.ok(app.includes("/api/publicar"), "Publicar no deja el plan en el servidor");
});

test("el chat arranca con la frase del cliente y una respuesta de estudio", () => {
  const chat = fuente("lienzo/Chat.tsx");
  assert.ok(chat.includes("plan.frase"), "no se pinta la frase del cliente");
  assert.ok(chat.includes("a-chat__dicho"), "falta la burbuja de la frase");
  assert.ok(chat.includes("a-chat__estudio"), "falta la respuesta del estudio");
  // El panel no manda al cliente a «tocar el titular»: dice qué decidió el
  // estudio para este negocio. La frase concreta la prueba `panel-estudio.test.ts`.
  assert.ok(chat.includes("plan.direccion.id"), "la respuesta no depende de la dirección de la propuesta");
  assert.ok(chat.includes("plan.datos.nombre"), "la respuesta no nombra el sitio");
});

test("edición de texto en sitio: contenteditable, Esc revierte, Enter confirma", () => {
  const editable = fuente("lienzo/Editable.tsx");
  assert.ok(editable.includes("contentEditable"), "los textos no son editables en sitio");
  assert.ok(editable.includes('"Escape"') || editable.includes("'Escape'"), "Esc no revierte");
  assert.ok(editable.includes('"Enter"') || editable.includes("'Enter'"), "Enter no confirma");
  assert.ok(editable.includes("onBlur"), "salir del texto no confirma");
  assert.ok(editable.includes("data-ed"), "los textos no llevan su clave de edición");

  const css = fuente("lienzo/estilos.css");
  assert.ok(css.includes("dashed"), "el texto editable no muestra contorno punteado");
  assert.ok(css.includes("[data-editando]"), "no se distingue el texto en edición");
});

test("cada edición persiste en localStorage y la lectura está en el cliente", () => {
  const app = fuente("lienzo/App.tsx");
  assert.ok(app.includes("leerEdiciones") && app.includes("guardarEdiciones"));
  assert.ok(app.includes("localStorage"), "las ediciones no se guardan en localStorage");
});

test("la foto y el vídeo se editan con un popover de tres opciones", () => {
  const editable = fuente("lienzo/App.tsx") + fuente("lienzo/Editable.tsx");
  for (const opcion of ["Subir una foto", "o pega una URL", "Quitar la foto"]) {
    assert.ok(editable.includes(opcion), `falta la opción «${opcion}»`);
  }
  assert.ok(editable.includes('type="file"'), "no hay subida de archivo");
  assert.ok(editable.includes("accept="), "el selector de archivo no filtra imágenes y vídeo");
  assert.ok(editable.includes("esVideo"), "no se reconoce la URL de vídeo");

  const pagina = fuente("lienzo/Pagina.tsx");
  assert.ok(pagina.includes("<video"), "el vídeo no se pinta como <video>");
  assert.ok(pagina.includes("autoPlay") && pagina.includes("muted") && pagina.includes("loop") && pagina.includes("playsInline"));
  assert.ok(pagina.includes("poster"), "el vídeo no lleva poster");
  assert.ok(pagina.includes("data-ed-medio"), "las fotos no llevan su clave de edición");
});

test("no hay panel de componentes ni inspector: solo la página y el chat", () => {
  const app = fuente("lienzo/App.tsx") + fuente("lienzo/Chat.tsx");
  const css = fuente("lienzo/estilos.css");
  assert.equal(/inspector|panel-de-componentes|a-bloques/i.test(app + css), false);
  assert.equal(css.includes(".a-panel"), false);
});

test("las sugerencias se pintan bajo el chat como lista numerada con «Aplicar»", () => {
  const chat = fuente("lienzo/Chat.tsx");
  const css = fuente("lienzo/estilos.css");
  assert.ok(chat.includes("sugerencias("), "no se usa el motor de sugerencias");
  assert.ok(chat.includes("aplicarSugerencia("), "las tarjetas no aplican el cambio");
  assert.ok(chat.includes("Aplicar"), "falta la acción Aplicar");
  assert.ok(chat.includes("a-chat__sugerencias"), "las tarjetas no van bajo el chat");
  assert.ok(chat.includes("data-regla"), "la tarjeta no declara su regla");
  assert.ok(chat.includes("pedir-dato"), "las sugerencias de dato no piden el dato");

  // La acción es un enlace de texto y la lista va numerada: fuera las cajas.
  assert.ok(/<ol className="a-chat__sugerencias">/.test(chat), "la lista de sugerencias no va numerada");
  assert.ok(/counter-increment: paso/.test(css), "la lista no numera sus renglones");
  const accion = css.slice(css.indexOf(".a-chat__aplicar {"), css.indexOf(".a-chat__aplicar {") + 420);
  assert.ok(accion.includes("text-decoration: underline"), "«Aplicar» no se lee como enlace de texto");
  assert.equal(accion.includes("background: #ece7dd"), false, "«Aplicar» sigue siendo una caja rellena");
  assert.ok(accion.includes("min-height: 44px"), "«Aplicar» no llega a 44 px de alto");
});

test("las seis reglas del motor siguen ahí y todas tienen acción", () => {
  const motor = fuente("motor/sugerencias.ts");
  const reglas = [
    '"falta-horario"',
    '"falta-direccion"',
    '"falta-telefono"',
    '"precios-sin-precio"',
    '"titular-largo"',
    '"una-sola-foto"',
    '"seccion-sin-trabajo"',
    '"reticula-huerfana"',
  ];
  for (const regla of reglas) assert.ok(motor.includes(regla), `se perdió la regla ${regla}`);
  assert.ok(motor.includes("export function aplicarSugerencia"));
});

test("en «El local» las dos fotos van emparejadas, a la misma altura y sin hueco", () => {
  const pagina = fuente("lienzo/Pagina.tsx");
  const css = fuente("lienzo/estilos.css");
  assert.ok(pagina.includes("a-local__pareja"), "falta la pareja de fotos");
  assert.ok(pagina.indexOf("a-local__foto") < pagina.indexOf("a-local__pareja") || pagina.includes("a-local__pareja"));

  const pareja = css.slice(css.indexOf(".a-local__pareja {"), css.indexOf(".a-local__pareja {") + 260);
  assert.ok(pareja.includes("grid-template-columns: repeat(2"), "la pareja no va en la misma fila");
  assert.ok(pareja.includes("align-items: stretch"), "la pareja no iguala alturas");
  assert.ok(pagina.includes('fotoPorUso(plan.fotos, "detalle")'), "falta la foto de detalle");

  const detalle = css.slice(css.indexOf(".a-local__detalle {"), css.indexOf(".a-local__detalle {") + 120);
  assert.equal(detalle.includes("margin-top"), false, "el detalle conserva el hueco vertical");
});

test("la página publicada aplica las ediciones guardadas en localStorage", () => {
  const html = documentoPublicado({
    titulo: "Café Matamba",
    descripcion: "d",
    css: ".a-pagina{}",
    cuerpo: '<h1 data-ed="copy.titular">Café</h1>',
    id: "cafe-matamba-barranquilla",
  });
  assert.ok(html.includes("atelier:ediciones:cafe-matamba-barranquilla"), "la publicada no lee las ediciones");
  assert.ok(html.includes("localStorage"), "la publicada no lee el almacén");
  assert.ok(html.includes('data-ed="copy.titular"') || html.includes("data-ed"), "la publicada perdió las claves");
  assert.equal(html.includes("<script src="), false, "la publicada dejó de ser autocontenida");

  // El id viene de la URL: no puede cerrar la etiqueta del script.
  const sucio = documentoPublicado({
    titulo: "t",
    descripcion: "d",
    css: "",
    cuerpo: "",
    id: "</script><script>alert(1)</script>",
  });
  assert.equal(sucio.includes("</script><script>alert(1)"), false);
});

/**
 * El `alt` que el navegador repinta al aplicar una edición se filtraba con una lista
 * solo ASCII (`\u0000-\u001f\u007f`), así que un RLM guardado en el alt se publicaba
 * y el lector de pantalla leía la foto al revés. Ahora el script lleva la clase de
 * `publicable.ts`, la misma del motor: se comprueba el literal, no una copia.
 */
test("el script de la publicada limpia el alt con la clase de publicable.ts", () => {
  const html = documentoPublicado({
    titulo: "t",
    descripcion: "d",
    css: "",
    cuerpo: "",
    id: "sitio-0123456789abcdef",
  });
  const capturada = /var NO_ALT = new RegExp\("\[" \+ (".+?") \+ "\]", "g"\);/.exec(html);
  assert.ok(capturada?.[1] !== undefined, "el script de la publicada no declara la clase del alt");

  // El literal del HTML es JavaScript de verdad: `JSON.parse` lo lee y devuelve la
  // clase tal como la ve el navegador.
  const clase = JSON.parse(capturada[1]) as string;
  assert.equal(clase, CARACTERES_NO_PUBLICABLES, "el alt del navegador mira otra lista");
  for (const rango of ["\\u00ad", "\\u061c", "\\u200b", "\\u200c", "\\u200e", "\\u200f", "\\u2060"]) {
    assert.ok(clase.includes(rango), `la clase del alt se quedó sin ${rango}`);
  }

  // Y borra lo que el motor rechaza, sin tocar lo que se lee.
  const altDe = (alt: string): string => alt.replace(new RegExp(`[${clase}]`, "g"), "").trim().slice(0, 160);
  assert.equal(altDe("Casa\u200Fde café"), "Casade café", "el RLM del alt llega al navegador");
  assert.equal(
    altDe("Fachada del café — ☕\uFE0F"),
    "Fachada del café — ☕\uFE0F",
    "el script de la publicada se come el emoji o los acentos",
  );
});

test("el panel izquierdo: sin etiqueta en mono, dos frases y lista numerada", () => {
  const chat = fuente("lienzo/Chat.tsx");
  const css = fuente("lienzo/estilos.css");

  // Fuera la etiqueta en mayúsculas monoespaciada («ESTUDIO · CAFETERÍA»).
  assert.equal(chat.includes("a-chat__marca"), false, "sigue la etiqueta en mono del panel");
  assert.equal(css.includes(".a-chat__marca"), false, "el CSS sigue pintando la etiqueta en mono");

  // La entrada vive en la tabla de lecturas, una por dirección: el panel dice lo
  // que decidió el estudio, no lo que se puede hacer con la herramienta.
  const lectura = /const LECTURA: Record<DireccionId, \(nombre: string\) => string> = \{([\s\S]*?)\n\};/.exec(chat)?.[1] ?? "";
  assert.ok(lectura !== "", "el panel no tiene una lectura por propuesta");
  for (const direccion of ["tostado", "acero", "sala"]) {
    assert.ok(new RegExp(`\\b${direccion}:`).test(lectura), `la lectura de ${direccion} no existe`);
  }
  for (const voz of ["He montado", "te propongo", "me contaste"]) {
    assert.equal(lectura.includes(voz), false, `la entrada habla de sí misma: «${voz}»`);
  }
  const estilo = css.slice(css.indexOf(".a-chat__estudio {"), css.indexOf(".a-chat__estudio {") + 260);
  assert.equal(/Plex|mono/.test(estilo), false, "la entrada va en monoespaciada");

  // Las sugerencias: lista numerada, sin caja y con «Aplicar» como enlace de texto.
  assert.ok(/<ol className="a-chat__sugerencias">/.test(chat), "las sugerencias no son una lista ordenada");
  const renglon = css.slice(css.indexOf(".a-chat__sugerencia {"), css.indexOf(".a-chat__sugerencia {") + 320);
  assert.equal(renglon.includes("background:"), false, "cada sugerencia sigue siendo una caja");
  assert.equal(renglon.includes("border: 1px solid"), false, "cada sugerencia sigue teniendo marco");
});

test("nada interactivo va en monoespaciada y todo objetivo táctil llega a 44 px", () => {
  const css = fuente("lienzo/estilos.css");
  const app = fuente("lienzo/App.tsx");
  const chat = fuente("lienzo/Chat.tsx");

  // Los controles del cromo declaran su propia tipografía de texto.
  for (const selector of [".a-shell__publicar", ".a-shell__alternar", ".a-chat__aplicar", ".a-propuesta__boton"]) {
    const regla = css.slice(css.indexOf(`${selector} {`), css.indexOf(`${selector} {`) + 400);
    assert.ok(regla.length > 0, `falta la regla de ${selector}`);
    assert.ok(/font-family: "Work Sans"/.test(regla), `${selector} hereda la monoespaciada de la cabecera`);
  }
  assert.equal(/font-family:[^;]*Plex/.test(css.slice(css.indexOf(".a-chat__aplicar {"), css.indexOf(".a-chat__aplicar {") + 400)), false);

  // 44 px en todo lo que se toca.
  for (const selector of [".a-shell__publicar", ".a-shell__alternar", ".a-propuesta__boton", ".a-chat__aplicar"]) {
    const regla = css.slice(css.indexOf(`${selector} {`), css.indexOf(`${selector} {`) + 400);
    assert.ok(regla.includes("min-height: 44px"), `${selector} no llega a 44 px de alto`);
  }
  assert.ok(chat.includes("a-chat__aplicar"), "«Aplicar» no existe");
});

test("la entrada del panel no explica la herramienta: dice qué decidió el estudio", () => {
  const chat = fuente("lienzo/Chat.tsx");
  const texto = /const LECTURA: Record<[\s\S]*?\n\};/.exec(chat)?.[0] ?? "";

  // Nada de la mecánica interna: ni navegador, ni almacenamiento, ni enlaces.
  for (const mecanica of ["navegador", "guarda", "almacena", "localStorage", "enlace", "publicada"]) {
    assert.equal(new RegExp(mecanica, "i").test(texto), false, `la entrada habla de la mecánica: «${mecanica}»`);
  }

  // Tampoco manda al cliente a tocar piezas de la página: ese texto lo rechazó Testing.
  for (const gesto of ["toca", "tocar", "clic", "titular", "entradilla", "foto"]) {
    assert.equal(new RegExp(`\\b${gesto}`, "i").test(texto), false, `la entrada manda a tocar: «${gesto}»`);
  }

  // Lo que sí dice: qué dirección eligió el estudio y desde qué ángulo habla.
  for (const direccion of ["Tostado", "Acero", "Sala"]) {
    assert.ok(texto.includes(direccion), `la entrada no dice que el estudio eligió ${direccion}`);
  }
  for (const angulo of ["oficio", "origen", "lugar", "ritual", "hora"]) {
    assert.ok(texto.includes(angulo), `la entrada no nombra el ángulo «${angulo}»`);
  }
});

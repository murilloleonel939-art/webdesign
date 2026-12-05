// Pruebas de la tira de propuestas: tres páginas de verdad en pequeño, elegibles
// desde la barra del editor. Se leen las fuentes como texto, igual que en
// `shell.test.ts`: sin DOM y sin navegador.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function fuente(ruta: string): string {
  return readFileSync(new URL(`../src/${ruta}`, import.meta.url), "utf8");
}

/** El bloque de reglas del selector, con sus llaves. */
function bloque(css: string, selector: string): string {
  const inicio = css.indexOf(`${selector} {`);
  if (inicio < 0) return "";
  return css.slice(inicio, css.indexOf("}", inicio) + 1);
}

test("la app recibe las propuestas y una activa, y publicar publica esa", () => {
  const app = fuente("lienzo/App.tsx");
  const cliente = fuente("lienzo/cliente.tsx");

  assert.ok(app.includes("PropuestaVista"), "la app no declara lo que recibe de la tanda");
  assert.ok(/propuestas/.test(app), "la app no recibe las propuestas");
  assert.ok(app.includes("aria-pressed"), "la propuesta activa no se anuncia con aria-pressed");
  assert.ok(app.includes("a-propuesta__etiqueta"), "la miniatura no lleva su etiqueta debajo");
  assert.ok(app.includes("setActiva"), "no se puede cambiar de propuesta");

  // Publicar manda el plan que se está viendo, no siempre el primero.
  const publicar = app.slice(app.indexOf("async function publicar"), app.indexOf("const clases ="));
  assert.ok(publicar.includes("JSON.stringify(sinId(plan))"), "publicar no manda el plan activo");

  assert.ok(cliente.includes("datos-propuestas"), "el cliente no lee la tanda del HTML");
  assert.ok(cliente.includes("propuestas"), "el cliente no se la pasa a la app");
});

test("la miniatura es el render real de la página, escalado", () => {
  const app = fuente("lienzo/App.tsx");

  // `Pagina` se pinta de verdad dentro de la caja: no es una captura ni un color.
  assert.ok(/<Pagina plan=\{/.test(app), "la miniatura no pinta la página real");
  const tira = app.slice(app.indexOf("a-propuestas"), app.indexOf("</header>"));
  assert.ok(tira.includes("<Pagina"), "la página real no está dentro de la tira");
  assert.ok(tira.includes("propuesta.plan"), "la miniatura no pinta el plan de su propuesta");
});

test("la caja de la miniatura es 4:3, recorta y suelta el puntero", () => {
  const css = fuente("lienzo/estilos.css");
  const marco = bloque(css, ".a-propuesta__marco");
  assert.ok(marco.length > 0, "falta la caja de la miniatura");
  assert.ok(marco.includes("aspect-ratio: 4 / 3"), "la miniatura no es 4:3");
  assert.ok(marco.includes("overflow: hidden"), "la miniatura no recorta la página");

  const pliego = bloque(css, ".a-propuesta__pliego");
  assert.ok(pliego.includes("transform: scale("), "la página no se escala dentro de la miniatura");
  assert.ok(pliego.includes("transform-origin: top left"), "el escalado no sale de la esquina");
  assert.ok(pliego.includes("pointer-events: none"), "el contenido de la miniatura se puede tocar");
  assert.ok(/width: 1180px/.test(pliego), "el pliego no mide el ancho de la página real");

  // El lienzo grande sigue a tamaño real: quien escala es la miniatura.
  const lienzo = bloque(css, ".a-lienzo");
  assert.equal(lienzo.includes("transform: scale("), false, "el lienzo grande se escala");
});

test("la entrada dura 180 ms o menos y el movimiento reducido la apaga", () => {
  const css = fuente("lienzo/estilos.css");
  const duracion = /animation: a-propuesta-entra (\d+)ms/.exec(css)?.[1];
  assert.ok(duracion !== undefined, "la miniatura no declara su animación de entrada");
  assert.ok(Number(duracion) <= 180, `la entrada dura ${duracion} ms: el tope son 180`);

  const reducido = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {"));
  assert.ok(reducido.includes(".a-shell *"), "el movimiento reducido no llega a la tira");
  assert.ok(reducido.includes("animation: none !important"), "el movimiento reducido no apaga la entrada");
});

test("el objetivo táctil de cada propuesta mide 44 px como mínimo", () => {
  const css = fuente("lienzo/estilos.css");
  const boton = bloque(css, ".a-propuesta__boton");
  assert.ok(boton.length > 0, "falta el botón de la miniatura");
  assert.match(boton, /min-height: 44px/, "el botón no llega a 44 px de alto");
  assert.match(boton, /min-width: 44px/, "el botón no llega a 44 px de ancho");
});

test("en móvil la tira va en scroll horizontal sin romper el resto", () => {
  const css = fuente("lienzo/estilos.css");
  const tira = bloque(css, ".a-propuestas");
  assert.ok(tira.includes("display: flex"), "la tira no es una fila");
  assert.ok(tira.includes("overflow-x: auto"), "la tira no desplaza en horizontal");
  assert.ok(tira.includes("min-width: 0"), "la tira no se deja encoger en la cabecera");

  const movil = css.slice(css.indexOf("@media (max-width: 900px) {"));
  assert.ok(movil.includes("--mini-ancho"), "en móvil la miniatura no se reajusta");
  assert.ok(
    /\.a-shell \.a-portada \{[^}]*var\(--tira\)/.test(movil),
    "en móvil la portada no descuenta el alto de la tira",
  );
});

test("las miniaturas no duplican los ids del lienzo", () => {
  const app = fuente("lienzo/App.tsx");
  const pagina = fuente("lienzo/Pagina.tsx");

  assert.ok(app.includes("prefijo"), "la tira no prefija los ids de sus miniaturas");
  assert.ok(pagina.includes("prefijo"), "la página no acepta un prefijo de id");
  assert.ok(
    /id=\{`\$\{prefijo\}(portada|carta|local|horario|frase|cierre)`\}/.test(pagina),
    "los ids de las secciones se pintan sin prefijo: se duplicarían en la tira",
  );
});

test("la etiqueta es una sola palabra y no se recorta nunca", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");

  // El nombre sale de la dirección y se corta en la primera palabra.
  assert.ok(app.includes("function nombreDe"), "no hay etiqueta corta para la propuesta");
  assert.match(app, /split\(","\)/, "el nombre no se queda con lo que hay antes de la coma");

  const etiqueta = bloque(css, ".a-propuesta__etiqueta");
  assert.ok(etiqueta.includes("white-space: nowrap"), "la etiqueta puede partirse en dos líneas");
  for (const recorte of ["text-overflow", "line-clamp", "overflow: hidden"]) {
    assert.equal(etiqueta.includes(recorte), false, `la etiqueta se recorta con ${recorte}`);
  }

  // Si no cabe, encoge la miniatura: el ancho y la escala salen del mismo número.
  const propuesta = bloque(css, ".a-propuesta");
  assert.match(propuesta, /--mini-n: ?124/, "la miniatura no toma su ancho de un número");
  assert.match(propuesta, /--mini-escala: ?calc\(var\(--mini-n\) \/ 1180\)/, "la escala no sale del ancho de la miniatura");
});

test("la elegida lleva un filete de 2 px del acento de su dirección", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");

  assert.ok(app.includes("a-propuesta__filete"), "la elegida no tiene filete bajo la miniatura");
  assert.ok(app.includes("plan.direccion"), "el filete no toma el acento de la dirección");
  assert.ok(app.includes("aria-pressed"), "la elegida no se anuncia como pulsada");

  const filete = bloque(css, ".a-propuesta__filete");
  assert.ok(filete.includes("height: 2px"), "el filete no mide 2 px");
  assert.ok(filete.includes("background: transparent"), "el filete ocupa sitio incluso sin estar elegida");

  const activa = bloque(css, ".a-propuesta--activa .a-propuesta__filete");
  assert.match(activa, /background: var\(--filete/, "el filete de la elegida no usa el acento de su dirección");
});

test("la que cayó al motor lo dice en la etiqueta, en el title y en el aria-label", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");

  // El aviso va en la etiqueta y se ve: «Tostado del motor».
  assert.ok(app.includes("a-propuesta__motor"), "la miniatura no lleva el aviso de que es del motor");
  assert.ok(app.includes(">del motor<"), "el aviso no dice «del motor»");
  assert.ok(
    app.includes("no la escribió el Director"),
    "el aviso no explica que esa propuesta no la escribió el Director",
  );
  assert.ok(/title=\{/.test(app), "la miniatura del motor no lleva title");
  assert.ok(app.includes("aria-label="), "la miniatura del motor no se anuncia con aria-label");

  // Discreto: más pequeño que la etiqueta, sin gritar y sin recortar.
  const aviso = bloque(css, ".a-propuesta__motor");
  assert.ok(aviso.length > 0, "falta el estilo del aviso del motor");
  assert.match(aviso, /font-size: 11px/, "el aviso no es más discreto que la etiqueta");
  assert.equal(aviso.includes("display: none"), false, "el aviso no se ve");
});

test("la activa arranca en la propuesta del Director, no en el índice 0 a ciegas", () => {
  const app = fuente("lienzo/App.tsx");
  const servidor = fuente("server.ts");

  assert.ok(app.includes("indiceActivo"), "la app arranca en la primera propuesta a ciegas");
  assert.equal(
    /useState\(\s*0\s*\)/.test(app),
    false,
    "la propuesta activa sigue siendo el índice 0",
  );
  // La tanda la pide el cliente: el servidor sirve la cáscara sin propuestas, sin
  // plan de ejemplo y sin elegir activa por nadie.
  assert.ok(
    /paginaApp\(null, \[\]\)/.test(servidor),
    "el servidor publica una tanda que el cliente no pidió",
  );
  assert.equal(
    /paginaApp\(PLAN_DEMO, \[\]\)/.test(servidor),
    false,
    "/ sigue sirviendo el plan de ejemplo",
  );
});

test("el gesto va debajo en 11 px y en minúsculas; en móvil no se pinta", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");

  assert.ok(app.includes("a-propuesta__gesto"), "la tira no dice el gesto de la portada");
  assert.ok(/toLowerCase\(\)/.test(app), "el gesto no va en minúsculas");

  const gesto = bloque(css, ".a-propuesta__gesto");
  assert.ok(gesto.includes("font-size: 11px"), "el gesto no mide 11 px");

  const movil = css.slice(css.indexOf("@media (max-width: 900px) {"));
  assert.ok(/\.a-propuesta__gesto \{[^}]*display: none;/.test(movil), "el gesto se pinta en móvil y engorda la tira");
});

test("en móvil la miniatura mide 84 px de alto y la tira no pasa de 150", () => {
  const css = fuente("lienzo/estilos.css");

  const anchos = [...css.matchAll(/--mini-n: ?(\d+)/g)].map((c) => Number(c[1]));
  assert.ok(anchos.includes(112), `en móvil la miniatura no mide 112 px de ancho: ${anchos.join(", ")}`);
  const altoMiniatura = (112 * 3) / 4;
  assert.equal(altoMiniatura, 84, "la miniatura no es 4:3");

  // Alto de la tira = miniatura + filete (2) + margen del filete (4) + relleno y
  // línea de la etiqueta (0.35rem y 13 px × 1.2). Medido en Chromium: 111,19 px.
  const tira = Number(/--tira: ?(\d+)px/.exec(css)?.[1]);
  assert.ok(tira <= 150, `la tira mide ${tira} px: el tope son 150`);
  assert.ok(
    Math.abs(tira - (altoMiniatura + 2 + 4 + 0.35 * 16 + 13 * 1.2)) < 1,
    "el alto declarado de la tira no cuadra con lo que mide de verdad",
  );
});

// La primera pantalla del estudio: sin propuestas no hay lienzo, hay un encargo.
// Se leen las fuentes como texto, igual que en `shell.test.ts`: sin DOM.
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

/** El tramo de CSS de la pantalla de entrada: de su regla al móvil. */
function tramoEntrada(css: string): string {
  const inicio = css.indexOf(".a-entrada {");
  assert.ok(inicio > 0, "no hay estilos para la pantalla de entrada");
  return css.slice(inicio, css.indexOf("@media (max-width: 600px)", inicio));
}

/** La entrada va antes del lienzo en `App.tsx`: su código, sin lo de después. */
function codigoEntrada(app: string): string {
  const inicio = app.indexOf("export function Entrada");
  assert.ok(inicio > 0, "no existe la pantalla de entrada");
  return app.slice(inicio, app.indexOf("export function App"));
}

test("sin plan, el cliente abre la pantalla de entrada y no el lienzo", () => {
  const cliente = fuente("lienzo/cliente.tsx");
  const app = fuente("lienzo/App.tsx");

  assert.ok(app.includes("export function Lienzo"), "no hay nadie que elija entre entrada y lienzo");
  assert.ok(/plan === null/.test(app), "la app no distingue el caso de no tener negocio");
  assert.ok(app.includes("export function Entrada"), "no existe la pantalla de entrada");
  assert.ok(/<Entrada/.test(app), "el lienzo no cede el sitio a la entrada");
  assert.ok(cliente.includes("<Lienzo"), "el cliente no monta el lienzo con la entrada dentro");
  // El HTML de `/` llega sin plan: se lee como tal y no revienta.
  assert.ok(/leer<Plan \| null>/.test(cliente), "el cliente da por hecho que el HTML trae un plan");
});

test("la entrada pregunta por el negocio, con un campo grande y un botón sólido", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");
  const entrada = codigoEntrada(app);

  // Un titular que pregunta por el negocio, no una presentación del estudio.
  assert.ok(/¿Qué[^?<]*negocio[^?<]*\?/i.test(entrada), "la entrada no pregunta por el negocio");
  assert.ok(entrada.includes("<textarea"), "el campo de la frase no es un campo de texto");
  assert.ok(/aria-labelledby="pregunta"/.test(entrada), "el campo no se anuncia con el titular");
  assert.ok(entrada.includes("a-entrada__generar"), "no hay botón de generar");

  // El campo es el único control además del botón.
  const controles = entrada.match(/<(textarea|input|select|a|button)\b/g) ?? [];
  assert.deepEqual(controles, ["<textarea", "<button"], "la entrada tiene controles de más");

  const boton = bloque(css, ".a-entrada__generar");
  assert.ok(boton.includes("background: #ece7dd"), "el botón de generar no es sólido");
  assert.equal(/gradient/.test(boton), false, "el botón lleva degradado");

  // La tipografía del titular es la display del estudio, no la mono.
  const pregunta = bloque(css, ".a-entrada__pregunta");
  assert.ok(/Fraunces/.test(pregunta), "el titular no va en la display del estudio");
  assert.equal(/Plex/.test(tramoEntrada(css)), false, "la entrada se pinta en monoespaciada");
  assert.equal(/\p{Extended_Pictographic}/u.test(tramoEntrada(css) + entrada), false, "la entrada lleva emojis");
});

test("en 390 el campo y el botón caben y el campo no hace zoom en iOS", () => {
  const css = fuente("lienzo/estilos.css");
  assert.ok(bloque(css, ".a-entrada").includes("min-height: 100svh"), "la entrada no ocupa la ventana");

  const campo = bloque(css, ".a-entrada__campo");
  const tamano = /font-size: ([^;]+);/.exec(campo)?.[1]?.trim() ?? "";
  // --t3 (15 px) haría que iOS ampliara la página al enfocar el campo.
  assert.ok(["var(--t1)", "var(--t2)"].includes(tamano), `el campo mide ${tamano}: por debajo de 1rem iOS hace zoom`);

  const movil = css.slice(css.indexOf("@media (max-width: 600px)"));
  assert.ok(/\.a-entrada__generar \{[^}]*width: 100%;/.test(movil), "en móvil el botón no ocupa el ancho");
  assert.ok(/\.a-entrada \{[^}]*padding-inline: 1\.25rem;/.test(movil), "en 390 la entrada no se recoge");
});

test("los cuatro pasos del estudio, en orden y con sus palabras", () => {
  const app = fuente("lienzo/App.tsx");
  const pasos = /const PASOS = \[([\s\S]*?)\]/.exec(app)?.[1] ?? "";
  const dichos = [...pasos.matchAll(/"([^"]+)"/g)].map((c) => c[1]);
  assert.deepEqual(dichos, ["Leyendo tu negocio", "Eligiendo dirección", "Escribiendo el titular", "Maquetando"]);
  assert.ok(/PASOS\.map/.test(app), "los pasos no se pintan en orden");
});

test("el paso no avanza con temporizadores: solo dice que sigue trabajando", () => {
  const app = fuente("lienzo/App.tsx");

  assert.equal(/setInterval/.test(app), false, "la espera se anima con un intervalo");
  // Nadie afirma haber elegido dirección ni escrito el titular: no hay respuesta
  // intermedia que lo demuestre, así que solo se marca el primer paso.
  assert.equal(/setPaso\(\s*[1-3]\s*\)/.test(app), false, "la app afirma pasos que no ha visto pasar");
  // El único temporizador es el del aviso de que sigue trabajando.
  assert.ok(/setTimeout\(\(\) => setTarda\(true\)/.test(app), "no se avisa de que sigue trabajando");
  assert.ok(/Sigue trabajando/.test(app), "el aviso no dice que sigue trabajando");
  assert.ok(/role="status"/.test(app), "la espera no se anuncia");
});

test("el botón se deshabilita al pedir y no se puede lanzar dos veces", () => {
  const app = fuente("lienzo/App.tsx");
  const inicio = app.indexOf("async function generar");
  const generar = app.slice(inicio, app.indexOf("  return (", inicio));

  assert.ok(/disabled=\{enviando/.test(app), "el botón no se deshabilita durante la petición");
  assert.ok(/if \(enviando \|\| /.test(generar), "no hay guarda contra la segunda petición");
  assert.ok(/setEnviando\(true\)/.test(generar) && /setEnviando\(false\)/.test(generar), "el envío no se cierra");
});

test("400 dice el motivo del servidor y 429 cuánto falta", () => {
  const app = fuente("lienzo/App.tsx");

  assert.ok(/retry-after/i.test(app), "la app no lee cuánto falta para la siguiente tanda");
  assert.ok(/respuesta\.text\(\)/.test(app), "la app no lee el motivo que manda el servidor");
  assert.equal(/algo sali[oó] mal/i.test(app), false, "la app se escuda en «algo salió mal»");
  assert.ok(/429/.test(app), "no se distingue el caso de cupo");
  assert.ok(/400/.test(app), "no se distingue el caso de frase rechazada");
});

/** Contraste WCAG 2.x entre dos colores `#rrggbb`. */
function contraste(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const canal = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * canal(r!) + 0.7152 * canal(g!) + 0.0722 * canal(bl!);
  };
  const [uno, otro] = [lum(a), lum(b)];
  return (Math.max(uno, otro) + 0.05) / (Math.min(uno, otro) + 0.05);
}

/** El color de una propiedad concreta dentro de un bloque, o `""`. */
function color(css: string, propiedad: string): string {
  return new RegExp(`(?:^|\\n)\\s*${propiedad}:\\s*(#[0-9a-fA-F]{6})`, "m").exec(css)?.[1] ?? "";
}

test("el cromo no lleva la etiqueta en mayúsculas sobre el titular", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");
  const entrada = codigoEntrada(app);
  const tramo = tramoEntrada(css);

  assert.equal(/text-transform:\s*uppercase/.test(tramo), false, "la entrada rotula en mayúsculas");
  assert.equal(/a-entrada__marca/.test(entrada), false, "sigue la etiqueta de marca sobre el titular");
  assert.equal(/a-entrada__marca/.test(tramo), false, "siguen los estilos de la etiqueta de marca");
});

test("el campo se reconoce como campo: superficie, borde, tres líneas y cursor", () => {
  const css = fuente("lienzo/estilos.css");
  const campo = bloque(css, ".a-entrada__campo");

  assert.ok(/border:\s*1px solid #/.test(campo), "el campo no tiene borde completo");
  assert.ok(/background:\s*#[0-9a-fA-F]{6}/.test(campo), "el campo no tiene superficie propia");
  assert.ok(/caret-color:\s*#[0-9a-fA-F]{6}/.test(campo), "no se ve dónde escribe el cursor");

  // Tres líneas de 20 px con interlineado 1.5 son 90 px, más el relleno: 96 px de mínimo.
  const alto = Number(/min-height:\s*([\d.]+)rem/.exec(campo)?.[1] ?? 0);
  assert.ok(alto * 16 >= 96, `el campo mide ${alto}rem de alto: no caben tres líneas`);

  const foco = bloque(css, ".a-entrada__campo:focus-visible");
  assert.ok(/outline:\s*2px solid #/.test(foco), "el foco del campo no se ve");
});

test("el texto del campo y su pista pasan AA contra la superficie", () => {
  const css = fuente("lienzo/estilos.css");
  const campo = bloque(css, ".a-entrada__campo");
  const fondo = color(campo, "background");
  assert.notEqual(fondo, "", "el campo no declara superficie");

  const texto = color(campo, "color");
  const ct = contraste(texto, fondo);
  assert.ok(ct >= 4.5, `el texto del campo queda en ${ct.toFixed(2)}:1`);

  const pista = color(bloque(css, ".a-entrada__campo::placeholder"), "color");
  const cp = contraste(pista, fondo);
  assert.ok(cp >= 4.5, `la pista del campo queda en ${cp.toFixed(2)}:1`);

  // La pista se lee, pero no compite con lo que se escribe.
  assert.ok(cp < ct, "la pista pesa más que el texto escrito");
});

test("el botón ocupado dice que está generando y se anuncia como tal", () => {
  const app = fuente("lienzo/App.tsx");
  const css = fuente("lienzo/estilos.css");
  const entrada = codigoEntrada(app);

  assert.ok(/aria-disabled=\{enviando\}/.test(entrada), "el botón ocupado no se anuncia como no pulsable");
  assert.ok(/data-ocupado=\{enviando/.test(entrada), "el botón no lleva su estado en un atributo");
  assert.ok(/Generando/.test(entrada), "el botón no dice que está generando");

  const activo = bloque(css, ".a-entrada__generar");
  const ocupado = bloque(css, '.a-entrada__generar[data-ocupado="true"]');
  assert.notEqual(ocupado, "", "el botón ocupado no tiene regla propia");
  assert.notEqual(color(ocupado, "background"), color(activo, "background"), "ocupado y activo se pintan igual");
  assert.ok(/cursor:\s*progress/.test(ocupado), "el botón ocupado no cambia el cursor");
});

test("en la ventana ancha la pantalla se abre en dos columnas asimétricas", () => {
  const css = fuente("lienzo/estilos.css");
  const ancha = css.slice(css.indexOf("@media (min-width: 900px)"));
  assert.ok(ancha !== "", "no hay composición propia para la ventana ancha");
  assert.ok(/grid-template-columns:\s*minmax\(0, 1fr\) minmax\(/.test(ancha), "la ventana ancha no se parte en dos");
  assert.ok(/"dicho estudio"/.test(ancha) && /"formulario estudio"/.test(ancha), "la columna del estudio no se declara");
  // Lo que llena la derecha es información del estudio, no un adorno.
  assert.ok(/\.a-entrada__estudio\[|\.a-entrada__estudio \{/.test(ancha), "la columna derecha no tiene su bloque");
  assert.ok(/\.a-pasos\b/.test(css), "no hay pasos que enseñar en esa columna");
});

test("los cuatro pasos se leen y el que consta lleva marca propia", () => {
  const css = fuente("lienzo/estilos.css");
  const base = bloque(css, ".a-pasos__paso");
  const espera = bloque(css, '.a-pasos__paso[data-estado="espera"]');
  const activo = bloque(css, '.a-pasos__paso[data-estado="activo"]');

  const fondo = color(bloque(css, ".a-entrada"), "background");
  for (const [nombre, tramo] of [["base", base], ["espera", espera], ["activo", activo]] as const) {
    const tinta = color(tramo, "color") || color(base, "color");
    assert.notEqual(tinta, "", `el paso ${nombre} no declara color`);
    const c = contraste(tinta, fondo);
    assert.ok(c >= 4.5, `el paso ${nombre} queda en ${c.toFixed(2)}:1`);
  }

  // Apagar el texto con opacidad baja es justo lo que dejaba los pasos ilegibles.
  assert.equal(/opacity:\s*0\.[0-5]/.test(espera + base), false, "los pasos se apagan con opacidad");
  // El activo no se distingue solo por el color de la tinta: lleva su propia marca.
  assert.ok(/border-left|box-shadow: inset/.test(activo), "el paso activo no lleva marca propia");
  assert.ok(/font-weight|::before/.test(activo), "el paso activo no se separa del resto");
});

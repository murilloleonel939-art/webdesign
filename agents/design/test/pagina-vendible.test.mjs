import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { copyPrompt, normalizeBrief, presetByKeywords, presetBySite, retryLine } from "../dist/index.js";

// `typescript` ya es devDependency del repo (el propio compilador): no añade
// nada nuevo al árbol. Se carga con `require` porque el paquete es CommonJS.
const tiposcript = createRequire(import.meta.url)("typescript");

// Tildes y textos que ven el modelo o el dueño.
//
// POR QUÉ ESTA PRUEBA ES UN BARRIDO Y NO UN CASO: el modelo copia el registro
// del encargo. Con el prompt escrito sin tildes, en producción salían «Que
// ofrecemos», «Cuentanos» y «segun». Arreglar una cadena y dejar las de al lado
// es exactamente lo que pasó: la prueba anterior miraba `copyPrompt` con un
// brief SIN `description`, así que no veía «Lo que cuenta el dueno». Aquí se
// recorre el texto de todos esos sitios y se falla si aparece una forma sin
// tilde de la lista.

/**
 * Formas SIN tilde que no pueden aparecer en un texto que va al modelo o al
 * dueño. Se comparan con límite de palabra: «asi» suelto no puede salir, pero
 * «así» sí y «Asia» tampoco debe saltar por accidente.
 *
 * NO está «esta»: sin tilde es un demostrativo legítimo («esta página»), y con
 * tilde el verbo. Marcarla daría falsos positivos constantes.
 */
const SIN_TILDE = [
  "dueno",
  "pagina",
  "espanol",
  "diseno",
  "disenar",
  "catalogo",
  "explicacion",
  "busquedas",
  "anos",
  "numero",
  "telefono",
  "direccion",
  "descripcion",
  "asi",
  "aqui",
  // Ampliación: las que faltaban en los ficheros que ya se barrían. Todas son
  // inequívocas: sin tilde no existen como palabra en castellano.
  "agoto",
  "ademas",
  "ejecucion",
  "vacio",
  "ningun",
  "maximo",
  "titulo",
  "seccion",
  "animacion",
  "confirmacion",
  "anadir",
  "funcion",
  "opcion",
  "unico",
  "ultimo",
  "proximo",
  "pais",
  "dia",
  "mas",
  "supero",
  // Tercera ronda: las que seguían colándose.
  "dejala",
  "movil",
  "invalido",
  // Faltaba la forma femenina: el barrido tenía «proximo» pero no «proxima», y
  // por ahí se colaba la falta del titular del panel.
  "proxima",
  "proximas",
];

/**
 * NO están, a propósito, porque son correctas sin tilde en muchos contextos y
 * meterlas llenaría la prueba de falsos positivos:
 *   - «cambio» (sustantivo: «el cambio de borrador») frente a «cambió» (verbo);
 *   - «demasiadas» (nunca lleva tilde);
 *   - «esta» (demostrativo: «esta página») frente a «está»;
 *   - «solo» y «aun» (la RAE admite las dos formas).
 */

/**
 * ¿El texto contiene alguna de las forma sin tilde, como palabra o PLURAL?
 *
 * POR QUÉ ADMITE PLURAL: con el límite de palabra a secas, «dias», «titulos»,
 * «paginas» y «secciones» se colaban. El patrón acepta `s` o `es` detrás de la
 * forma prohibida.
 *
 * El límite es por los dos lados y sin distinguir mayúsculas. `\b` no vale: la
 * ñ y los acentos rompen el concepto de `\w` en JS con regex sin flag `u`. Y
 * el plural solo se acepta con `s`/`es` completos, así «masa» o «paisaje» no
 * casan con «mas» ni con «pais».
 */
function formasSinTilde(texto) {
  const encontradas = [];
  for (const forma of SIN_TILDE) {
    // Las palabras acabadas en «-ción» NO admiten plural aquí: su plural
    // («direcciones», «secciones», «animaciones») se escribe sin tilde y es
    // correcto. Aceptarlo daría falsos positivos en textos bien escritos.
    const plural = forma.endsWith("cion") ? "" : "(?:s|es)?";
    const re = new RegExp(`(?:^|[^a-záéíóúñ])${forma}${plural}(?=$|[^a-záéíóúñ])`, "i");
    if (re.test(texto)) encontradas.push(forma);
  }
  return encontradas;
}

/**
 * Lector de texto de un fuente: literales de cadena Y nodos de texto del JSX.
 *
 * POR QUÉ TAMBIÉN LOS NODOS: el texto que va entre etiquetas (`<h1>Tu próxima
 * gran web empieza aquí.</h1>`) no es una cadena entre comillas, así que el
 * barrido no lo veía. Ahí puede haber faltas igual que en un literal.
 */
function literales(fuente, conNodosJsx = false) {
  // SE USA EL AST DE TypeScript, no un escáner propio.
  //
  // POR QUÉ: tres rondas seguidas de faltas escaparon por el escáner casero —el
  // recorte por `//` se comía una cadena, una comilla en `from 'react'` dejaba
  // el lector dentro de la cadena, y una plantilla con `${…}` mezclaba código
  // con texto. `typescript` ya es devDependency del repo, así que se parsea el
  // fuente de verdad y se recogen los nodos exactos: cadenas, plantillas sin
  // interpolación y nodos de texto JSX. Los comentarios no son nodos, así que
  // no hace falta quitarlos.
  const ts = tiposcript;
  const origen = ts.createSourceFile(
    conNodosJsx ? "x.tsx" : "x.ts",
    fuente,
    ts.ScriptTarget.Latest,
    true,
    conNodosJsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const salida = [];

  /** Un atributo JSX (`className="…"`, `aria-label="…"`) no es texto visible. */
  const esAtributo = (nodo) => {
    const padre = nodo.parent;
    return padre !== undefined && ts.isJsxAttribute(padre);
  };

  const visitar = (nodo) => {
    if (
      ts.isStringLiteral(nodo) ||
      ts.isNoSubstitutionTemplateLiteral(nodo) ||
      ts.isTemplateHead(nodo) ||
      ts.isTemplateMiddle(nodo) ||
      ts.isTemplateTail(nodo)
    ) {
      if (!esAtributo(nodo) && nodo.text.trim() !== "") salida.push(nodo.text);
    }
    // Texto entre etiquetas: `<h1>Tu próxima gran web…</h1>`. Es el que el
    // escáner anterior no veía nunca.
    if (ts.isJsxText(nodo) && nodo.text.trim() !== "") salida.push(nodo.text.trim());
    ts.forEachChild(nodo, visitar);
  };
  visitar(origen);
  return salida;
}

/** Brief con TODOS los campos, incluido `description`: es el que destapó el fallo. */
const BRIEF_COMPLETO = {
  businessType: "consultoría tributaria",
  name: "Aurora Gestión",
  city: "Getafe",
  service: "asesoría fiscal",
  contact: "hola@aurora.test",
  description: "tengo un negocio de consultoría tributaria hazme una landing page",
};

// ---------------------------------------------------------------------------
// 1. copyPrompt, con el brief completo
// ---------------------------------------------------------------------------

test("copyPrompt: todas sus cadenas van con tildes, también la del texto libre", () => {
  const p = copyPrompt(normalizeBrief(BRIEF_COMPLETO));

  // La línea que se colaba cuando el dueño daba `description`.
  assert.ok(p.includes("Lo que cuenta el dueño:"), "falta la línea del texto libre con tilde");
  assert.equal(p.includes("Lo que cuenta el dueno:"), false);

  // Y ninguna otra forma sin tilde en todo el encargo.
  assert.deepEqual(formasSinTilde(p), [], "el encargo no puede llevar formas sin tilde");

  // Las que tienen que estar, puestas.
  for (const bien of ["página", "dueño", "español", "años", "explicación", "búsquedas", "descripción"]) {
    if (bien === "descripción") continue; // no aparece literal en el prompt; se cubre con el barrido
    assert.ok(p.includes(bien), `falta «${bien}»`);
  }
  assert.match(p, /ortografía correcta del español, con tildes y ñ/i);
});

// ---------------------------------------------------------------------------
// 2. retryLine: también se le añade al encargo
// ---------------------------------------------------------------------------

test("retryLine: los dos caminos van con tildes", () => {
  // `agent.ts` añade esta línea al encargo del reintento: si va sin tildes, el
  // modelo vuelve a copiar el registro.
  for (const reason of ["empty_services", "json_parse"]) {
    const linea = retryLine(reason);
    assert.deepEqual(formasSinTilde(linea), [], `retryLine(${reason}) lleva formas sin tilde`);
    assert.ok(linea.includes("más corto"), `falta «más corto» en ${reason}`);
  }
  assert.ok(retryLine("empty_services").includes("años"));
  assert.ok(retryLine("empty_services").includes("dueño"));
});

// ---------------------------------------------------------------------------
// 3. Barrido de TODOS los sitios: prompts y mensajes al dueño
// ---------------------------------------------------------------------------

/**
 * Ficheros con texto que acaba delante del modelo o del dueño, y cómo obtener
 * ese texto. Los de `agent.ts` y `design-job.ts` no se pueden importar sin
 * montar medio sistema, así que se leen del fuente: lo que se comprueba es el
 * literal, no la ejecución.
 */
const FUENTES = [
  { nombre: "agents/design/src/copy.ts", url: new URL("../src/copy.ts", import.meta.url) },
  { nombre: "agents/design/src/agent.ts", url: new URL("../src/agent.ts", import.meta.url) },
  { nombre: "agents/design/src/store.ts", url: new URL("../src/store.ts", import.meta.url) },
  { nombre: "apps/workers/src/design-job.ts", url: new URL("../../../apps/workers/src/design-job.ts", import.meta.url) },
  // Los .tsx traen texto visible al dueño: el panel del propietario y las
  // etiquetas del editor. `literales` descarta los atributos (`className`, `id`,
  // `data-*`, `aria-*`, `href`), que son identificadores y no texto.
  { nombre: "apps/platform/ui/panel.tsx", url: new URL("../../../apps/platform/ui/panel.tsx", import.meta.url) },
  { nombre: "apps/platform/ui/BuilderHome.tsx", url: new URL("../../../apps/platform/ui/BuilderHome.tsx", import.meta.url) },
  { nombre: "apps/platform/ui/DesignChat.tsx", url: new URL("../../../apps/platform/ui/DesignChat.tsx", import.meta.url) },
  { nombre: "apps/platform/ui/StyleStart.tsx", url: new URL("../../../apps/platform/ui/StyleStart.tsx", import.meta.url) },
  { nombre: "packages/editor/src/config.tsx", url: new URL("../../../packages/editor/src/config.tsx", import.meta.url) },
  { nombre: "packages/agent-sdk/src/design-tools.ts", url: new URL("../../../packages/agent-sdk/src/design-tools.ts", import.meta.url) },
];

/** ¿Es un fichero de React? Decide si hay que filtrar atributos del JSX. */
function esTsx(nombre) {
  return nombre.endsWith(".tsx");
}

test("barrido: ningún literal de prompt o mensaje al dueño lleva formas sin tilde", () => {
  const fallos = [];
  for (const fuente of FUENTES) {
    for (const cadena of literales(readFileSync(fuente.url, "utf8"), esTsx(fuente.nombre))) {
      const malas = formasSinTilde(cadena);
      if (malas.length > 0) fallos.push(`${fuente.nombre}: [${malas.join(",")}] en «${cadena.slice(0, 80)}»`);
    }
  }
  assert.deepEqual(fallos, [], `cadenas sin tilde:\n${fallos.join("\n")}`);
});

test("barrido: la lista de formas prohibidas caza lo que dice cazar", () => {
  // Control positivo: sin esto, un barrido roto (por ejemplo, un regex que no
  // casa nunca) pasaría siempre y no protegería nada.
  assert.deepEqual(formasSinTilde("Lo que cuenta el dueno:"), ["dueno"]);
  assert.deepEqual(formasSinTilde("El servicio de diseno no esta disponible"), ["diseno"]);
  assert.deepEqual(formasSinTilde("El catalogo de estilos"), ["catalogo"]);
  assert.deepEqual(formasSinTilde("asi lo hacemos"), ["asi"]);
  // Y no salta con las formas correctas ni con palabras que las contienen.
  assert.deepEqual(formasSinTilde("Lo que cuenta el dueño: años y diseño"), []);
  assert.deepEqual(formasSinTilde("La página del catálogo"), []);
  assert.deepEqual(formasSinTilde("El número de teléfono y la dirección"), []);
  // «esta» sin tilde es legítima y no está en la lista.
  assert.deepEqual(formasSinTilde("esta página"), []);
  // PLURALES: es lo que se colaba con el límite de palabra a secas.
  for (const [texto, esperada] of [
    ["en tres dias", "dia"],
    ["los titulos del tema", "titulo"],
    ["Dos paginas usan la ruta", "pagina"],
    ["lleva anos en el barrio", "anos"],
    ["y los telefonos", "telefono"],
  ]) {
    assert.ok(formasSinTilde(texto).includes(esperada), `«${esperada}» debe marcarse en su plural: ${texto}`);
  }
  // Y los plurales que se escriben SIN tilde son correctos: «-ción» → «-ciones».
  for (const correcto of ["certificaciones, precios y testimonios", "Las animaciones no se apagan", "Escribiendo las secciones", "las opciones y las funciones"]) {
    assert.deepEqual(formasSinTilde(correcto), [], `no puede marcar: ${correcto}`);
  }
});

test("barrido: no marca palabras que son correctas sin tilde", () => {
  // Trampas conocidas: si alguna entra en la lista, la prueba se llena de
  // falsos positivos y deja de proteger nada.
  assert.deepEqual(formasSinTilde("La ejecución hizo demasiadas llamadas"), [], "«demasiadas» no lleva tilde");
  assert.deepEqual(formasSinTilde("el cambio del borrador"), [], "«cambio» como sustantivo no lleva tilde");
  assert.deepEqual(formasSinTilde("esta página y esta otra"), [], "«esta» demostrativo no lleva tilde");
  assert.deepEqual(formasSinTilde("solo uno y aun así"), [], "«solo» y «aun» se admiten sin tilde");
  // Palabras que CONTIENEN una forma prohibida y no son ella.
  assert.deepEqual(formasSinTilde("una masa de pan"), [], "«masa» no es «mas»");
  assert.deepEqual(formasSinTilde("el diagnostico del medico"), [], "«diagnostico» no es «dia»");
  assert.deepEqual(formasSinTilde("un paisaje bonito"), [], "«paisaje» no es «pais»");
  // Y las que sí: se comprueba que las nuevas funcionan.
  for (const [texto, esperada] of [
    ["Se agoto el presupuesto", "agoto"],
    ["y ademas cambio el borrador", "ademas"],
    ["de esta ejecucion", "ejecucion"],
    ["brief vacio", "vacio"],
    ["no hay ningun dato", "ningun"],
    ["el tiempo maximo", "maximo"],
    ["Falta el titulo", "titulo"],
    ["ninguna seccion", "seccion"],
    ["Una animacion mueve", "animacion"],
    ["pide confirmacion", "confirmacion"],
    ["no para anadir", "anadir"],
    ["la funcion", "funcion"],
    ["una opcion", "opcion"],
    ["el unico", "unico"],
    ["el ultimo", "ultimo"],
    ["el proximo", "proximo"],
    ["el pais", "pais"],
    ["el dia", "dia"],
    ["mas corto", "mas"],
    ["supero el tiempo", "supero"],
  ]) {
    assert.ok(formasSinTilde(texto).includes(esperada), `«${esperada}» debe marcarse en: ${texto}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Los otros dos arreglos siguen en pie (no se tocan aquí)
// ---------------------------------------------------------------------------

test("copyPrompt sigue pidiendo fotos del producto concreto", () => {
  const p = copyPrompt(normalizeBrief(BRIEF_COMPLETO));
  assert.match(p, /PRODUCTO O SERVICIO CONCRETO/i);
  assert.match(p, /terracotta plant pots shelf/i);
});

test("el respaldo del preset sigue siendo determinista y por sitio", () => {
  const presets = [
    { id: "a", name: "A", summary: "s", keywords: ["barberia"], colors: { ground: "#fff", ink: "#000", accent: "#00f" }, typography: { family: "s", scale: "n" }, spacing: { margin: 1, sectionGap: 1 }, radius: "rounded", sections: [] },
    { id: "b", name: "B", summary: "s", keywords: [], colors: { ground: "#fff", ink: "#000", accent: "#00f" }, typography: { family: "s", scale: "n" }, spacing: { margin: 1, sectionGap: 1 }, radius: "rounded", sections: [] },
  ];
  assert.equal(presetBySite("sitio-x", presets)?.id, presetBySite("sitio-x", presets)?.id);
  assert.equal(presetByKeywords("barbería", presets)?.id, "a");
});

test("barrido: los atributos del JSX no cuentan como texto visible", () => {
  // Un `className="pagina-bonita"` es un identificador, no un texto que lea
  // nadie: si el barrido lo mirase, la prueba se llenaría de falsos positivos y
  // alguien acabaría desactivándola.
  const fuente = [
    'export function X() {',
    '  return <div className="pagina-bonita" id="seccion-1" data-rol="titulo" aria-label="pagina" href="https://x.test/pagina">',
    '    <p>{"Texto visible correcto"}</p>',
    '  </div>;',
    '}',
  ].join("\n");
  // `true`: es un fragmento JSX, hay que parsearlo como tal.
  const encontrados = literales(fuente, true);
  assert.deepEqual(encontrados, ["Texto visible correcto"], `se colaron atributos: ${JSON.stringify(encontrados)}`);
});

test("barrido: una cadena con // dentro no se pierde", () => {
  // El recorte de comentarios por `//` se comía `setStatus("Publicado
  // correctamente")` cuando la misma línea llevaba un `https://`. El lector
  // respeta las cadenas, así que ese texto vuelve a barrerse.
  const fuente = 'setStatus("Publicado correctamente"); const u = "https://x.test"; // comentario de verdad';
  const encontrados = literales(fuente, true);
  assert.ok(encontrados.includes("Publicado correctamente"), `se perdió la cadena: ${JSON.stringify(encontrados)}`);
  assert.ok(encontrados.includes("https://x.test"));
  // Y el comentario real no entra.
  assert.equal(encontrados.includes("comentario de verdad"), false);
});

test("barrido: el texto entre etiquetas JSX se lee", () => {
  // Es el agujero que quedaba: `<h1>Tu próxima gran web</h1>` no es una cadena
  // entre comillas, así que el barrido no lo veía.
  const fuente = "export function X() {\n  return <h1>Tu proxima gran web empieza aqui</h1>;\n}";
  const encontrados = literales(fuente, true);
  assert.ok(
    encontrados.some((t) => t.includes("proxima gran web")),
    `no se leyó el nodo de texto: ${JSON.stringify(encontrados)}`,
  );
  assert.deepEqual(formasSinTilde(encontrados.join(" ")).sort(), ["aqui", "proxima"]);
});

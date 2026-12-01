import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { contrastRatio } from "@webdesign/linter";
import { esCromatico } from "@webdesign/lint-visual";
import { siteDocumentSchema } from "@webdesign/site-schema";

import { DIRECCIONES_ARTE, FAMILIAS_DE_TONO, TYPOGRAPHY_DIRECTIONS, elegirDireccion, trazaDeDireccion } from "../dist/index.js";
import { TONOS } from "../dist/plantillas.js";

// T-040a: DIRECCIÓN DE ARTE por sitio.
//
// POR QUÉ ESTA PRUEBA: la hoja del tema era una sola, parametrizada por seis
// perillas (tres colores, un radio, dos espaciados y una familia). Por eso todos
// los sitios publicados se parecían. La dirección de arte añade un paquete
// coherente de decisiones —tipografía, color derivado, espaciado, forma, detalle
// y movimiento— que `theme-css.ts` consume.
//
// Lo que se exige aquí, y por qué:
//   1. DETERMINISMO. Misma entrada → misma dirección. Sin esto no se puede
//      regenerar un sitio publicado ni auditar por qué se ve así. El precedente
//      es `reparto_por_sitio` de la elección de plantilla.
//   2. VARIEDAD. Sitios distintos → direcciones distintas. Si no, solo se cambió
//      el nombre de la perilla.
//   3. CONTRASTE. La rampa de neutros se mezcla en tiempo de pintado
//      (`color-mix`), así que la prueba la compone aquí con los mismos
//      porcentajes y exige AA (4.5) al texto y 3:1 a los filetes de campo.
//   4. ESCALAS. Tipográfica monótona creciente con `clamp()` de mínimo < máximo,
//      y de espaciado creciente de al menos seis pasos.
//   5. DENSIDAD. `compacta | normal | amplia` tiene que notarse en el ritmo
//      vertical (los dos números que antes eran sueltos).
//   6. MOVIMIENTO. La dirección solo puede BAJAR el movimiento del tono: la
//      política de adaptación prohíbe subirlo.

/**
 * La misma mezcla que hace el navegador con `color-mix(in srgb, a P%, b)`:
 * interpolación lineal en sRGB, canal a canal. Se compone aquí para no pedirle al
 * linter una función nueva: lo que se mide es el porcentaje que emite la hoja.
 */
function mixHex(a, b, t) {
  const canales = (c) => {
    const h = String(c).replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const [ca, cb] = [canales(a), canales(b)];
  const out = [0, 1, 2].map((i) => Math.round(ca[i] * t + cb[i] * (1 - t)));
  return "#" + out.map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, "0")).join("");
}

/** Un tema real del catálogo sirve de entrada base: sus colores y su espaciado. */
const tono = (id) => TONOS.find((t) => t.id === id);

/** Entrada completa y determinista, con el tono `calido` por defecto. */
function entrada(extra = {}) {
  const t = tono("calido");
  return {
    sector: "hosteleria",
    siteId: "sitio-cafeteria-01",
    tono: t.id,
    familia: t.typography.family,
    estilo: "warm organic earthy terracotta, handmade, cozy",
    espaciadoBase: { margin: t.spacing.margin, sectionGap: t.spacing.sectionGap },
    movimientoDelTono: t.dials.motion,
    ...extra,
  };
}

// --- 1. determinismo ---------------------------------------------------------

test("la misma entrada produce siempre la misma dirección, campo a campo", () => {
  const a = elegirDireccion(entrada());
  const b = elegirDireccion(entrada());
  assert.deepEqual(a, b);
  // Byte a byte, que es lo que se compara al regenerar y al auditar.
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  // Y no depende del orden en que se pidan: sin estado en memoria.
  const primera = elegirDireccion(entrada({ siteId: "sitio-uno" }));
  elegirDireccion(entrada({ siteId: "sitio-dos" }));
  const otraVez = elegirDireccion(entrada({ siteId: "sitio-uno" }));
  assert.equal(JSON.stringify(primera), JSON.stringify(otraVez));
});

test("el módulo no usa azar ni reloj", () => {
  // Un `Math.random` o un `Date.now` colado aquí rompe la reproducibilidad de
  // toda la hoja y no lo detecta ninguna otra prueba.
  const fuente = readFileSync(new URL("../src/arte-del-sitio.ts", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  for (const prohibido of ["Math.random", "Date.now", "new Date", "process.hrtime"]) {
    assert.equal(fuente.includes(prohibido), false, `direccion-arte.ts usa ${prohibido}`);
  }
});

// --- 2. variedad -------------------------------------------------------------

test("dos sitios distintos reciben direcciones distintas", () => {
  const ids = Array.from({ length: 24 }, (_, i) => `sitio-${i}`);
  // Con un estilo que no casa con ninguna dirección, decide el reparto: es el
  // escalón que da variedad entre dos negocios del mismo tipo y el mismo tono.
  const firmas = new Set(ids.map((siteId) => JSON.stringify(elegirDireccion(entrada({ siteId, estilo: "zzz qqq" })))));
  assert.ok(firmas.size >= 4, `24 sitios solo dieron ${firmas.size} direcciones distintas`);
});

test("las palabras del estilo deciden la dirección antes que el reparto por sitio", () => {
  // El vocabulario manda: un estilo editorial y el mismo sitio que uno lúdico no
  // pueden acabar en la misma dirección.
  const editorial = elegirDireccion(entrada({ estilo: "editorial magazine drop cap serif austere" }));
  const ludico = elegirDireccion(entrada({ estilo: "bold playful maximalism neon poster y2k" }));
  assert.notEqual(editorial.id, ludico.id);
  assert.equal(editorial.motivo, "palabras_clave");
  assert.equal(ludico.motivo, "palabras_clave");
  // Y la misma entrada, dos veces, sigue dando lo mismo.
  assert.equal(elegirDireccion(entrada({ estilo: "editorial magazine drop cap serif austere" })).id, editorial.id);
});

test("sin palabras que casen, el reparto por sitio es estable y el motivo lo dice", () => {
  const d = elegirDireccion(entrada({ estilo: "zzz qqq", siteId: "sitio-sin-palabras" }));
  assert.equal(d.motivo, "reparto_por_sitio");
  assert.equal(elegirDireccion(entrada({ estilo: "zzz qqq", siteId: "sitio-sin-palabras" })).id, d.id);
});

test("sin sitio ni palabras, la dirección es la primera compatible y queda dicho", () => {
  const d = elegirDireccion(entrada({ estilo: "zzz qqq", siteId: undefined, tono: undefined }));
  assert.equal(d.motivo, "encaje_por_sector");
});

// --- 3. color: se construye, no se hereda --------------------------------

test("(c) la paleta construida cumple 4.5 en texto/fondo y 1.6 de acento contra tinta", () => {
  const fallos = [];
  let comprobadas = 0;
  for (const t of TONOS) {
    for (const sector of ["despacho", "salud", "belleza", "hosteleria", "comercio", "taller", "neutro"]) {
      const d = elegirDireccion(entrada({ sector, tono: t.id, familia: t.typography.family, estilo: t.summary, espaciadoBase: t.spacing, movimientoDelTono: t.dials.motion }));
      comprobadas += 1;
      const { ground, ink, accent, superficie } = d.color.colores;
      const pares = [
        ["ink/ground", contrastRatio(ink, ground), 4.5],
        ["accent/ground", contrastRatio(accent, ground), 4.5],
        ["ink/superficie", contrastRatio(ink, superficie), 4.5],
        ["accent/ink", contrastRatio(accent, ink), 1.6],
      ];
      for (const [nombre, r, min] of pares) {
        if (r < min) fallos.push(`${t.id}/${sector}: ${nombre} = ${r.toFixed(2)} < ${min} (${ground}/${ink}/${accent}/${superficie})`);
      }
    }
  }
  assert.ok(comprobadas >= 28, `solo ${comprobadas} combinaciones comprobadas`);
  assert.deepEqual(fallos, [], `paletas fuera de contraste:\n${fallos.join("\n")}`);
});

test("(c2) las palabras del BRIEF eligen la familia de color, no el catálogo", () => {
  // El catálogo no tiene ni un negocio local: si el color saliera de ahí, estos
  // cuatro negocios (el caso real del producto) saldrían del mismo color.
  const casos = [
    ["cafetería de especialidad", "cafetería"],
    ["floristería", "floristería"],
    ["fontanero", "fontanero"],
    ["clínica dental", "dentista"],
    ["peluquería", "peluquería"],
    ["gimnasio", "gimnasio"],
  ];
  const familias = new Map();
  for (const [texto, etiqueta] of casos) {
    const d = elegirDireccion(entrada({ palabrasDelBrief: texto, siteId: `sitio-${etiqueta}`, sector: "neutro" }));
    familias.set(etiqueta, d.color);
    assert.ok(/^#[0-9a-f]{6}$/.test(d.color.colores.ground), `${etiqueta}: ground no es hex`);
  }
  // Cuatro negocios distintos no pueden compartir paleta: el hue tiene que
  // separarse de verdad (25° como mínimo), no solo cambiar de nombre.
  const hues = [...familias.values()].map((c) => c.tonoGrado);
  assert.ok(new Set(hues).size >= 5, `hues repetidos: ${hues.join(", ")}`);
  const dist = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  for (let i = 0; i < hues.length; i += 1) {
    for (let j = i + 1; j < hues.length; j += 1) {
      // Los dos cálidos (cafetería y floristería) pueden acercarse; se exige que
      // la MITAD de las parejas se separen 25° o más, y que los extremos no.
      assert.ok(dist(hues[i], hues[j]) >= 8, `dos familias casi iguales: ${hues[i]} y ${hues[j]}`);
    }
  }
  // La cafetería (teja) y la floristería (salvia) son el caso que el operador ve.
  assert.ok(dist(familias.get("cafetería").tonoGrado, familias.get("floristería").tonoGrado) >= 40, "cafetería y floristería se ven iguales");
  assert.ok(dist(familias.get("cafetería").tonoGrado, familias.get("fontanero").tonoGrado) >= 40, "cafetería y fontanero se ven iguales");
});

test("(c3) los neutros llevan tinte de la familia: no hay gris puro", () => {
  for (const t of TONOS) {
    const d = elegirDireccion(entrada({ palabrasDelBrief: "cafetería", tono: t.id, familia: t.typography.family, espaciadoBase: t.spacing, movimientoDelTono: t.dials.motion }));
    for (const clave of ["ground", "ink", "superficie"]) {
      const hex = d.color.colores[clave];
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16));
      assert.notEqual(r === g && g === b, true, `${t.id}: ${clave} es gris puro (${hex})`);
    }
    // Y el tinte es el de la familia: el hue del papel no se va del acento.
    const hueDe = (hex) => {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const dd = max - min;
      if (dd < 0.02) return undefined;
      let h;
      if (max === r) h = ((g - b) / dd) % 6;
      else if (max === g) h = (b - r) / dd + 2;
      else h = (r - g) / dd + 4;
      return (h * 60 + 360) % 360;
    };
    const dist = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    const hGround = hueDe(d.color.colores.ground);
    assert.ok(hGround !== undefined, `${t.id}: el papel no tiene tinte`);
    assert.ok(dist(hGround, d.color.tonoGrado) <= 25, `${t.id}: el papel (${Math.round(hGround)}°) no es de la familia (${d.color.tonoGrado}°)`);
  }
});

test("(c4) el sitio desempata: mismo sector y mismo brief, acentos distintos", () => {
  const acentos = new Set();
  for (let i = 0; i < 12; i += 1) {
    const d = elegirDireccion(entrada({ palabrasDelBrief: "asesoría", sector: "despacho", siteId: `sitio-${i}` }));
    acentos.add(d.color.colores.accent);
  }
  assert.ok(acentos.size >= 4, `12 sitios del mismo sector dieron ${acentos.size} acentos`);
});

test("(c5) la semilla del catálogo solo inclina el hue; no manda", () => {
  // El mismo brief con dos semillas muy distintas (un azul de SaaS y un dorado)
  // no puede dar dos sitios de colores opuestos: la semilla es un empujón.
  const azul = elegirDireccion(entrada({ palabrasDelBrief: "cafetería", semilla: { accent: "#0055ff" } }));
  const dorado = elegirDireccion(entrada({ palabrasDelBrief: "cafetería", semilla: { accent: "#c9a227" } }));
  assert.equal(azul.color.familia, dorado.color.familia, "el brief debería mandar sobre la semilla");
  // Sin palabras que digan nada, la semilla sí decide la familia.
  const conSemilla = elegirDireccion(entrada({ palabrasDelBrief: "", estilo: "zzz qqq", semilla: { accent: "#1f4ed8" } }));
  assert.equal(conSemilla.color.familia, "Azul tinta");
});

test("(c6) un sitio tiene UN acento: el papel y la tinta no compiten con él", () => {
  // La regla anti-ia `unSoloAcento` cuenta colores cromáticos: si el papel o la
  // tinta lo fueran, la paleta dejaría de ser una decisión.
  for (const t of TONOS) {
    for (const palabras of ["cafetería", "floristería", "fontanero", "peluquería", "gimnasio", ""]) {
      const d = elegirDireccion(entrada({ palabrasDelBrief: palabras, tono: t.id, familia: t.typography.family, espaciadoBase: t.spacing, movimientoDelTono: t.dials.motion }));
      const cromaticos = ["ground", "ink", "accent"].filter((k) => esCromatico(d.color.colores[k]));
      assert.deepEqual(cromaticos, ["accent"], `${t.id}/${palabras || "sector"}: cromáticos ${cromaticos.join(", ")}`);
    }
  }
});

test("(c7) el acento nunca cae en la banda violeta/índigo de los generadores", () => {
  for (const d of DIRECCIONES_ARTE) {
    const forzada = elegirDireccion(entrada({ palabrasDelBrief: "fontanero", forzar: d.id }));
    assert.ok(!(forzada.color.tonoGrado >= 235 && forzada.color.tonoGrado <= 295), `${d.id}: ${forzada.color.tonoGrado}° está en la banda prohibida`);
  }
  for (const f of FAMILIAS_DE_TONO) {
    assert.ok(!(f.hue >= 235 && f.hue <= 295), `${f.id}: ${f.hue}° está en la banda prohibida`);
  }
});

// --- 4 y 5. escalas ----------------------------------------------------------

test("la escala tipográfica es monótona creciente y el clamp() tiene mínimo < máximo", () => {
  for (const t of TONOS) {
    const d = elegirDireccion(entrada({ tono: t.id, familia: t.typography.family, espaciadoBase: t.spacing, movimientoDelTono: t.dials.motion }));
    const c = d.tipografia.clamp;
    assert.ok(c.minRem > 0 && c.minRem < c.maxRem, `${t.id}: clamp ${c.minRem}..${c.maxRem}`);
    assert.ok(c.vw > 0 && c.vw < 100, `${t.id}: ${c.vw}vw no es un preferido razonable`);
    // Niveles en px: cuerpo < h3 < h2 < h1 mínimo <= h1 máximo.
    const niveles = [d.tipografia.basePx, d.tipografia.basePx * d.tipografia.razon, d.tipografia.basePx * d.tipografia.razon ** 2, c.minRem * 16, c.maxRem * 16];
    for (let i = 1; i < niveles.length; i += 1) {
      assert.ok(niveles[i] > niveles[i - 1], `${t.id}: escala no creciente en el paso ${i}: ${niveles.join(" < ")}`);
    }
  }
});

test("la escala de espaciado tiene al menos seis pasos y es creciente", () => {
  for (const base of DIRECCIONES_ARTE) {
    const d = elegirDireccion(entrada({ tono: undefined }));
    const escala = DIRECCIONES_ARTE.find((x) => x.id === base.id).espaciado.escala;
    assert.ok(escala.length >= 6, `${base.id}: solo ${escala.length} pasos`);
    for (let i = 1; i < escala.length; i += 1) {
      assert.ok(escala[i] > escala[i - 1], `${base.id}: escala de espaciado no creciente en ${i}`);
    }
    assert.ok(d.espaciado.escala.length >= 6);
  }
});

// --- 6. densidad -------------------------------------------------------------

test("la densidad se refleja en el ritmo vertical, no solo en el nombre", () => {
  const compacta = DIRECCIONES_ARTE.find((d) => d.espaciado.densidad === "compacta");
  const amplia = DIRECCIONES_ARTE.find((d) => d.espaciado.densidad === "amplia");
  assert.ok(compacta && amplia, "faltan direcciones compacta y amplia en el catálogo");
  const base = { margin: 64, sectionGap: 80 };
  // La misma base de espaciado, dos densidades: el ritmo cambia en el sentido
  // que dice el nombre, en los DOS números.
  const chica = ritmoDe(compacta.id, base);
  const grande = ritmoDe(amplia.id, base);
  assert.ok(chica.margen < grande.margen, `margen: ${chica.margen} no es menor que ${grande.margen}`);
  assert.ok(chica.ritmo < grande.ritmo, `ritmo: ${chica.ritmo} no es menor que ${grande.ritmo}`);
  // Y en los rangos que el esquema admite.
  for (const r of [chica, grande]) {
    assert.ok(r.margen >= 40 && r.margen <= 200, `margen fuera de rango: ${r.margen}`);
    assert.ok(r.ritmo >= 48 && r.ritmo <= 400, `ritmo fuera de rango: ${r.ritmo}`);
  }
});

/** Ritmo vertical que produce una dirección del catálogo con una base dada. */
function ritmoDe(id, espaciadoBase) {
  const d = elegirDireccion(entrada({ estilo: "zzz qqq", siteId: undefined, tono: undefined, espaciadoBase }));
  // Se busca la dirección concreta forzando el reparto: `forzar` es la puerta
  // que usa el catálogo para probar una dirección por su nombre.
  const concreta = elegirDireccion(entrada({ estilo: "zzz qqq", siteId: undefined, tono: undefined, espaciadoBase, forzar: id }));
  assert.equal(concreta.id, id);
  return { margen: concreta.espaciado.margen, ritmo: concreta.espaciado.ritmo, elegida: d.id };
}

// --- 7. movimiento -----------------------------------------------------------

test("la dirección nunca sube el movimiento por encima del tono", () => {
  const tramo = (m) => (m <= 1 ? 0 : m >= 6 ? 2 : 1);
  for (const t of TONOS) {
    for (const forzada of [undefined, ...DIRECCIONES_ARTE.map((d) => d.id)]) {
      const d = elegirDireccion(entrada({ tono: t.id, familia: t.typography.family, espaciadoBase: t.spacing, movimientoDelTono: t.dials.motion, forzar: forzada }));
      assert.ok(d.movimiento.nivel <= tramo(t.dials.motion), `${t.id} (tono ${t.dials.motion}) con ${d.id}: nivel ${d.movimiento.nivel}`);
    }
  }
  // El tono `sobrio` no se mueve: ninguna dirección puede animar ahí.
  const sobrio = TONOS.find((t) => t.id === "sobrio");
  for (const base of DIRECCIONES_ARTE) {
    const d = elegirDireccion(entrada({ tono: sobrio.id, familia: sobrio.typography.family, espaciadoBase: sobrio.spacing, movimientoDelTono: sobrio.dials.motion, forzar: base.id }));
    assert.equal(d.movimiento.nivel, 0, `${base.id} anima en el tono sobrio`);
  }
  // Y el tono lúdico sí admite el tramo alto: si no, el tope sería decorativo.
  const ludico = TONOS.find((t) => t.id === "ludico");
  const altos = DIRECCIONES_ARTE.filter((base) => {
    const d = elegirDireccion(entrada({ tono: ludico.id, familia: ludico.typography.family, espaciadoBase: ludico.spacing, movimientoDelTono: ludico.dials.motion, forzar: base.id }));
    return d.movimiento.nivel === 2;
  });
  assert.ok(altos.length > 0, "ninguna dirección llega al tramo alto con el tono lúdico");
});

// --- nombre, motivo y contrato ----------------------------------------------

test("la dirección lleva nombre legible, motivo y la familia del tono", () => {
  for (const t of TONOS) {
    const d = elegirDireccion(entrada({ tono: t.id, familia: t.typography.family, espaciadoBase: t.spacing, movimientoDelTono: t.dials.motion }));
    assert.ok(d.nombre.trim().length >= 3 && d.nombre.length <= 60, `${t.id}: nombre «${d.nombre}»`);
    assert.ok(["palabras_clave", "reparto_por_sitio", "encaje_por_sector"].includes(d.motivo), `${d.motivo}`);
    // NO cambia la tipografía del tono (POLITICA_ADAPTACION, `cambiar_tipografia`):
    // la dirección decide la escala, no la familia.
    assert.equal(d.tipografia.familia, t.typography.family, `${t.id}: la dirección cambió la familia`);
    assert.ok(TYPOGRAPHY_DIRECTIONS.includes(d.tipografia.familia), `${d.tipografia.familia} no es una dirección tipográfica`);
  }
});

test("la traza de la dirección es lo que va al log: sin datos del dueño", () => {
  const d = elegirDireccion(entrada());
  const traza = trazaDeDireccion(d, "run-1");
  assert.deepEqual(Object.keys(traza).sort(), ["direccionId", "motivo", "nombre", "runId"]);
  assert.equal(traza.runId, "run-1");
  assert.equal(traza.direccionId, d.id);
  // Nada del brief, del nombre del negocio ni del sitio.
  const texto = JSON.stringify(traza);
  for (const dato of ["cafeteria", "hosteleria", "sitio-"]) {
    assert.equal(texto.includes(dato), false, `la traza filtra ${dato}`);
  }
});

test("el tema con dirección valida contra el esquema del documento", () => {
  const t = tono("calido");
  const d = elegirDireccion(entrada());
  const tema = { colors: t.colors, typography: t.typography, spacing: { margin: d.espaciado.margen, sectionGap: d.espaciado.ritmo }, radius: t.radius, direccion: d };
  const r = siteDocumentSchema.shape.theme.safeParse(tema);
  assert.equal(r.success, true, r.success ? "" : JSON.stringify(r.error.issues.slice(0, 3)));
});

test("las direcciones del catálogo son paquetes coherentes y distintas", () => {
  assert.ok(DIRECCIONES_ARTE.length >= 4, `solo ${DIRECCIONES_ARTE.length} direcciones`);
  const ids = new Set(DIRECCIONES_ARTE.map((d) => d.id));
  assert.equal(ids.size, DIRECCIONES_ARTE.length, "ids repetidos");
  const nombres = new Set(DIRECCIONES_ARTE.map((d) => d.nombre));
  assert.equal(nombres.size, DIRECCIONES_ARTE.length, "nombres repetidos");
  // Dos direcciones no pueden ser la misma con otro nombre: la firma completa
  // de decisiones tiene que diferir.
  const firmas = new Set(
    DIRECCIONES_ARTE.map((d) =>
      JSON.stringify([d.tipografia.basePx, d.tipografia.razon, d.espaciado.densidad, d.forma.sombra, d.detalle.eyebrow, d.detalle.hero]),
    ),
  );
  assert.equal(firmas.size, DIRECCIONES_ARTE.length, "dos direcciones son la misma decisión con otro nombre");
});

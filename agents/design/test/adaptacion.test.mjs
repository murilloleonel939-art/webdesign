import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PLANTILLAS,
  POLITICA_ADAPTACION,
  RECORTE_MOTION,
  REGLAS_SECTOR,
  SECTORES,
  VARIANTE_INVERTIDA,
  adaptarPlantilla,
  esCompatible,
  incumplimientosDePolitica,
  normalizeBrief,
  plantillaPorId,
} from "../dist/index.js";

// LA POLÍTICA DE ADAPTACIÓN, comprobada en los dos sentidos.
//
// Cada permiso de `POLITICA_ADAPTACION.puede` tiene que estar implementado y
// verse en `ajustes`; cada prohibición tiene que poder detectarse. Y la función
// es pura: mismo brief, mismo sector y misma plantilla dan lo mismo, no lo
// parecido.

const brief = (extra = {}) =>
  normalizeBrief({
    businessType: "restaurante",
    name: "Mesa del Prado",
    city: "Madrid",
    service: "menú del día",
    contact: "600000000",
    description: "restaurante de barrio",
    ...extra,
  });

/** Brief con datos del dueño para las tres secciones que no tienen respaldo. */
const conDatos = () =>
  brief({
    // Los datos del dueño van en la RAÍZ del brief: `normalizeBrief` los lee de
    // ahí (no de un objeto `proof`, que es lo que sale ya normalizado).
    plans: [{ name: "Menú", price: "14 €", features: ["Primero", "Segundo"] }],
    team: [{ name: "Marta", role: "Cocina" }],
    hours: [{ label: "Cuándo", value: "Martes a domingo" }],
    metrics: [{ value: "18 años", label: "En el barrio" }],
    testimonials: [{ quote: "Se come muy bien.", name: "Rosa" }],
  });

const todos = (entrada) => adaptarPlantilla(entrada);

// ---------------------------------------------------------------------------
// 1. Pureza y determinismo
// ---------------------------------------------------------------------------

test("adaptarPlantilla es pura: la misma entrada da exactamente la misma salida", () => {
  const plantilla = plantillaPorId("carta-calido");
  const entrada = { plantilla, sector: "hosteleria", brief: conDatos(), hasGallery: true, hasHeroPhoto: true };
  const antes = structuredClone(plantilla.sections);
  const a = todos(entrada);
  const b = todos(entrada);
  assert.deepEqual(a, b);
  // Y el objeto de entrada no se muta. (Antes esto se comprobaba con una
  // identidad aritmética que solo valía mientras la adaptación no añadiera
  // NADA; desde el criterio del 29-nov puede añadir la galería mínima de la
  // portada, así que la comprobación se hace sobre el original copiado.)
  assert.deepEqual(plantilla.sections, antes, "la adaptación mutó las secciones de la plantilla");
  // Lo único que la política puede añadir es la galería de fotos, y como mucho
  // una vez: `carta` no la declara y aquí hay fotos.
  const anadidas = a.sections.filter((s) => !antes.some((b) => b.type === s.type));
  assert.deepEqual(anadidas.map((s) => `${s.type}:${s.reason}`), ["gallery:fotos"]);
});

// ---------------------------------------------------------------------------
// 2. Lo que PUEDE hacer
// ---------------------------------------------------------------------------

test("quita las secciones de negocio que el sector no pide", () => {
  // `carta` declara `hours`; el despacho no admite horario en su carta.
  const plantilla = plantillaPorId("carta-sobrio");
  assert.ok(plantilla.sections.some((s) => s.type === "hours"));
  const a = adaptarPlantilla({ plantilla, sector: "despacho", brief: veryBrief(), hasGallery: true, hasHeroPhoto: true });
  assert.ok(!a.sections.some((s) => s.type === "hours"), "hours no debería estar en un despacho");
  assert.ok(a.ajustes.includes("quitar_seccion_sector"));
  // En hostelería sí entra, con sus filas de ejemplo.
  const b = adaptarPlantilla({ plantilla, sector: "hosteleria", brief: brief(), hasGallery: true, hasHeroPhoto: true });
  assert.ok(b.sections.some((s) => s.type === "hours"));
});

function veryBrief() {
  return normalizeBrief({ businessType: "despacho de abogados", name: "Oficina Norte", city: "Bilbao", service: "empresa", contact: "600000000" });
}

test("quita las secciones que no tienen datos: galería, cifras y testimonios", () => {
  const plantilla = plantillaPorId("galeria-calido");
  // Sin fotos y sin datos del dueño: fuera galería y cifras.
  const sinNada = adaptarPlantilla({ plantilla, sector: "hosteleria", brief: brief(), hasGallery: false, hasHeroPhoto: true });
  assert.ok(!sinNada.sections.some((s) => s.type === "gallery" || s.type === "metrics"));
  assert.ok(sinNada.ajustes.includes("quitar_seccion_sin_datos"));

  // Con fotos y con cifras del dueño: dentro las dos.
  const conTodo = adaptarPlantilla({ plantilla, sector: "hosteleria", brief: conDatos(), hasGallery: true, hasHeroPhoto: true });
  assert.ok(conTodo.sections.some((s) => s.type === "gallery"));
  assert.ok(conTodo.sections.some((s) => s.type === "metrics"));
  // Y su motivo dice de dónde salen.
  assert.equal(conTodo.sections.find((s) => s.type === "gallery").reason, "fotos");
  assert.equal(conTodo.sections.find((s) => s.type === "metrics").reason, "datos_del_dueno");
  // Precios, equipo y horario sin datos del dueño van marcados como ejemplo
  // (la base `carta` sí declara `pricing`; `galeria` no, y la política no lo añade).
  const conEjemplo = adaptarPlantilla({ plantilla: plantillaPorId("carta-calido"), sector: "hosteleria", brief: brief(), hasGallery: true, hasHeroPhoto: true });
  assert.equal(conEjemplo.sections.find((s) => s.type === "pricing").reason, "ejemplo_del_sector");
});

test("incluye solo secciones que la base declara: nunca inventa composición", () => {
  for (const plantilla of PLANTILLAS) {
    const declaradas = new Set(plantilla.sections.map((s) => s.type));
    for (const sector of SECTORES) {
      if (!esCompatible(plantilla, sector)) continue;
      const a = adaptarPlantilla({ plantilla, sector, brief: conDatos(), hasGallery: true, hasHeroPhoto: true });
      for (const s of a.sections) {
        // EXCEPCIÓN ÚNICA (criterio 1 del 29-nov): la galería mínima de la
        // portada. Una portada publicada no puede salir con una sola foto, así
        // que cuando hay fotos suficientes la galería entra aunque la base no la
        // declare, marcada con su motivo (`fotos`). Cualquier otra sección que la
        // base no declare sigue siendo un fallo.
        if (s.type === "gallery" && s.reason === "fotos") continue;
        assert.ok(declaradas.has(s.type), `${plantilla.id}: ${s.type} no está en la base`);
      }
      // Y la excepción depende de las FOTOS: sin fotos no se añade nada.
      const sinFotos = adaptarPlantilla({ plantilla, sector, brief: conDatos(), hasGallery: false, hasHeroPhoto: true });
      for (const s of sinFotos.sections) {
        assert.ok(declaradas.has(s.type), `${plantilla.id} sin fotos: ${s.type} no está en la base`);
      }
      assert.ok(!sinFotos.ajustes.includes("incluir_galeria_minimo_fotos"), `${plantilla.id}: sin fotos no se incluye galería`);
    }
  }
});

test("invierte las columnas del contacto cuando la portada no lleva foto", () => {
  // La inversión solo alcanza a `contact` en `split` y va DESPUÉS del ritmo de
  // anchos (invertir no cambia el ancho), así que se comprueba en las 24: en
  // ninguna página con foto aparece la variante invertida, y allí donde aparece
  // sin foto, el ajuste consta y es la misma sección que estaba en `split`.
  let invertidas = 0;
  for (const plantilla of PLANTILLAS) {
    for (const sector of SECTORES) {
      if (!esCompatible(plantilla, sector)) continue;
      const conFoto = adaptarPlantilla({ plantilla, sector, brief: conDatos(), hasGallery: true, hasHeroPhoto: true });
      const contactoConFoto = conFoto.sections.find((s) => s.type === "contact");
      if (contactoConFoto === undefined) continue;
      assert.notEqual(contactoConFoto.variant, VARIANTE_INVERTIDA, `${plantilla.id} · ${sector}: invertida con foto`);
      assert.ok(!conFoto.ajustes.includes("invertir_columnas"));

      const sinFoto = adaptarPlantilla({ plantilla, sector, brief: conDatos(), hasGallery: true, hasHeroPhoto: false });
      const contactoSinFoto = sinFoto.sections.find((s) => s.type === "contact");
      if (contactoSinFoto === undefined) continue;
      if (contactoConFoto.variant !== "split") {
        // El ritmo de anchos lo movió a `default`: ya no hay `split` que invertir.
        assert.notEqual(contactoSinFoto.variant, VARIANTE_INVERTIDA);
        continue;
      }
      invertidas += 1;
      assert.equal(contactoSinFoto.variant, VARIANTE_INVERTIDA, `${plantilla.id} · ${sector}: sin foto, el formulario va primero`);
      assert.ok(sinFoto.ajustes.includes("invertir_columnas"));
    }
  }
  assert.ok(invertidas >= 6, `la inversión se comprobó en ${invertidas} combinaciones`);
});

test("el movimiento solo baja: del tono, con recorte de sector y con lo que pida el dueño", () => {
  const ludico = plantillaPorId("galeria-ludico");
  // El tono lúdico pide 7; la salud recorta a 2.
  const a = adaptarPlantilla({ plantilla: ludico, sector: "salud", brief: veryBrief(), hasGallery: true, hasHeroPhoto: true });
  assert.equal(a.dials.motion, RECORTE_MOTION.salud);
  assert.ok(a.ajustes.includes("bajar_motion_sector"));
  assert.ok(a.dials.motion <= ludico.dials.motion);

  // El dueño puede bajarlo más, nunca subirlo.
  const b = adaptarPlantilla({ plantilla: ludico, sector: "comercio", brief: brief(), hasGallery: true, hasHeroPhoto: true, requestedMotion: 1 });
  assert.equal(b.dials.motion, 1);
  assert.ok(b.ajustes.includes("bajar_motion_dueno"));
  const c = adaptarPlantilla({ plantilla: ludico, sector: "comercio", brief: brief(), hasGallery: true, hasHeroPhoto: true, requestedMotion: 10 });
  assert.equal(c.dials.motion, RECORTE_MOTION.comercio, "pedir 10 no sube por encima del tono ni del sector");

  // El sobrio no se mueve aunque el dueño pida 9.
  const sobrio = plantillaPorId("editorial-sobrio");
  const d = adaptarPlantilla({ plantilla: sobrio, sector: "despacho", brief: veryBrief(), hasGallery: true, hasHeroPhoto: true, requestedMotion: 9 });
  assert.equal(d.dials.motion, sobrio.dials.motion);
});

test("rompe la racha de tres anchos iguales dentro de una plantilla", () => {
  // `editorial` declara text wide + features default + pricing wide: el
  // ajustador tiene que mover la alterna de `text` para no dejar tres seguidos.
  const plantilla = plantillaPorId("editorial-sobrio");
  const a = adaptarPlantilla({ plantilla, sector: "despacho", brief: veryBrief(), hasGallery: true, hasHeroPhoto: true });
  assert.ok(a.ajustes.includes("ritmo_de_anchos"), `ajustes: ${a.ajustes.join(", ")}`);
  assert.deepEqual(a.warnings, [], "y no deja rachas sin resolver");
});

// ---------------------------------------------------------------------------
// 3. Lo que NO puede hacer
// ---------------------------------------------------------------------------

test("no toca paleta, tipografía ni radio del tono, ni saca variantes de la base", () => {
  const fallos = [];
  for (const plantilla of PLANTILLAS) {
    for (const sector of SECTORES) {
      if (!esCompatible(plantilla, sector)) continue;
      const a = adaptarPlantilla({ plantilla, sector, brief: conDatos(), hasGallery: true, hasHeroPhoto: true });
      fallos.push(...incumplimientosDePolitica(a, plantilla));
      assert.deepEqual(a.preset.colors, plantilla.colors);
      assert.deepEqual(a.preset.typography, plantilla.typography);
      assert.equal(a.preset.radius, plantilla.radius);
      assert.ok(a.dials.motion <= plantilla.dials.motion);
    }
  }
  // Control: la comprobación no es decorativa.
  assert.ok(REGLAS_SECTOR.salud.bases.length > 0);
  assert.deepEqual(fallos, [], `incumplimientos:\n${fallos.join("\n")}`);
});

test("la comprobación de la política detecta una plantilla adulterada", () => {
  const plantilla = plantillaPorId("manifiesto-lujo");
  const a = adaptarPlantilla({ plantilla, sector: "neutro", brief: conDatos(), hasGallery: true, hasHeroPhoto: true });
  // Paleta cambiada a mano: la política lo tiene que ver.
  const conPaleta = { ...a, preset: { ...a.preset, colors: { ...a.preset.colors, accent: "#6366f1" } } };
  assert.ok(incumplimientosDePolitica(conPaleta, plantilla).some((f) => f.includes("paleta")));
  // Motion por encima del tono: también.
  const conMotion = { ...a, dials: { ...a.dials, motion: plantilla.dials.motion + 1 } };
  assert.ok(incumplimientosDePolitica(conMotion, plantilla).some((f) => f.includes("motion")));
  // Una sección que la base no declara: también.
  const conSeccion = { ...a, sections: [...a.sections, { type: "gallery", reason: "plantilla" }] };
  assert.ok(incumplimientosDePolitica(conSeccion, plantilla).some((f) => f.includes("no está en la base")));
});

// ---------------------------------------------------------------------------
// 4. La política escrita (datos) y la implementación coinciden
// ---------------------------------------------------------------------------

test("cada permiso declarado en POLITICA_ADAPTACION se ve en algún ajuste real", () => {
  const claves = new Set(POLITICA_ADAPTACION.puede.map((p) => p.clave));
  for (const clave of [
    "quitar_secciones_de_negocio",
    "incluir_secciones_de_negocio",
    "invertir_columnas",
    "bajar_motion",
    "ritmo_de_anchos",
    "elegir_fotos_y_copy",
  ]) {
    assert.ok(claves.has(clave), `falta el permiso ${clave}`);
  }
  // Y las prohibiciones existen todas.
  const noPuede = new Set(POLITICA_ADAPTACION.noPuede.map((p) => p.clave));
  for (const clave of ["cambiar_paleta", "cambiar_tipografia", "inventar_composicion", "romper_contraste", "variantes_fuera_de_la_base"]) {
    assert.ok(noPuede.has(clave), `falta la prohibición ${clave}`);
  }

  // Los ajustes reales, recorriendo el catálogo entero.
  const vistos = new Set();
  for (const plantilla of PLANTILLAS) {
    for (const sector of SECTORES) {
      if (!esCompatible(plantilla, sector)) continue;
      for (const hasHeroPhoto of [true, false]) {
        const a = adaptarPlantilla({ plantilla, sector, brief: brief(), hasGallery: true, hasHeroPhoto });
        for (const ajuste of a.ajustes) vistos.add(ajuste);
      }
    }
  }
  for (const esperado of ["quitar_seccion_sector", "quitar_seccion_sin_datos", "invertir_columnas", "bajar_motion_sector", "ritmo_de_anchos"]) {
    assert.ok(vistos.has(esperado), `el ajuste ${esperado} no aparece en ninguna adaptación real`);
  }
  // `bajar_motion_dueno` necesita que el dueño pida menos movimiento.
  const conPeticion = adaptarPlantilla({ plantilla: plantillaPorId("galeria-ludico"), sector: "comercio", brief: brief(), hasGallery: true, hasHeroPhoto: true, requestedMotion: 0 });
  assert.ok(conPeticion.ajustes.includes("bajar_motion_dueno"));
});

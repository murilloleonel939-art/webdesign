// Puntuación determinista y auditable.
//
// Cada dimensión se compone de reglas explícitas y su nota es el promedio simple
// de esas reglas. La nota final es la media PONDERADA por rubrica.json (10
// dimensiones al 10% por defecto), acotada a 1–10 y redondeada a 0.1.
// Cada regla devuelve { id, criterio, valor, umbral, puntos } para que la nota se
// pueda reconstruir a mano desde medidas.json.

import { redondear } from './color.mjs';
import { cargarRubrica } from './rubrica.mjs';

const promedio = (numeros) => numeros.reduce((suma, n) => suma + n, 0) / numeros.length;

const numero = (valor) => (typeof valor === 'number' && Number.isFinite(valor) ? valor : null);

const enRango = (valor, minimo, maximo) => valor !== null && valor >= minimo && valor <= maximo;

const nodo = (objeto, ...ruta) =>
  ruta.reduce((actual, clave) => (actual == null ? undefined : actual[clave]), objeto);

function regla(id, criterio, valor, umbral, puntos) {
  return { id, criterio, valor, umbral, puntos };
}

// --- 1. Claridad de propuesta de valor

export function puntuarClaridad(m = {}) {
  const reglas = [];

  {
    const cantidad = numero(m.h1_count) ?? 0;
    const palabras = numero(m.h1_palabras) ?? 0;
    let puntos;
    if (cantidad === 1 && palabras === 0) puntos = 3;
    else if (cantidad === 1 && palabras <= 12) puntos = 10;
    else if (cantidad === 1) puntos = 7;
    else puntos = 3;
    reglas.push(
      regla(
        'CLR.h1',
        'H1 único y conciso',
        { h1_count: cantidad, h1_palabras: palabras, h1_alt_imagen: m.h1_alt_imagen ?? null },
        'único con texto y ≤12 palabras → 10; único y >12 palabras → 7; único sin texto (solo logo), sin H1 o varios H1 → 3',
        puntos
      )
    );
  }

  {
    const hay = Boolean(m.hay_subtitulo_tras_h1 && m.hay_subtitulo_tras_h1.hay);
    reglas.push(
      regla(
        'CLR.subtitulo',
        'Bloque de texto (párrafo/encabezado) inmediatamente tras el H1',
        hay ? m.hay_subtitulo_tras_h1.etiqueta : 'no',
        'hay ≥3 palabras en los 2 elementos siguientes → 10; no → 3',
        hay ? 10 : 3
      )
    );
  }

  {
    const palabras = numero(m.palabras_primer_viewport) ?? 0;
    let puntos;
    if (enRango(palabras, 40, 120)) puntos = 10;
    else if (enRango(palabras, 20, 39) || enRango(palabras, 121, 200)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CLR.densidad',
        'Palabras visibles en los primeros 900px',
        palabras,
        '40–120 → 10; 20–39 o 121–200 → 6; <20 o >200 → 3',
        puntos
      )
    );
  }

  {
    const palabras = numero(m.title_palabras) ?? 0;
    let puntos;
    if (enRango(palabras, 3, 12)) puntos = 10;
    else if (enRango(palabras, 1, 2) || enRango(palabras, 13, 20)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CLR.title',
        'Palabras del <title>',
        { palabras, title: m.title_pagina ?? null },
        '3–12 → 10; 1–2 o 13–20 → 6; 0 o >20 → 3',
        puntos
      )
    );
  }

  {
    const ratio = numero(m.ratio_texto_imagen_primer_viewport);
    let puntos;
    if (ratio === null) puntos = 6;
    else if (enRango(ratio, 0.3, 2)) puntos = 10;
    else if (enRango(ratio, 0.1, 0.29) || enRango(ratio, 2.01, 4)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CLR.equilibrio',
        'Ratio área de texto / área de imagen (primer viewport)',
        ratio,
        'sin imágenes → 6 (no evaluable); 0.3–2 → 10; 0.1–0.29 o 2.01–4 → 6; resto → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 2. Jerarquía visual y foco

export function puntuarJerarquia(m = {}) {
  const reglas = [];
  const j = m.jerarquia || {};

  {
    const ratio = numero(nodo(j, 'escala', 'ratio_h1_cuerpo'));
    let puntos;
    if (ratio === null) puntos = 3;
    else if (enRango(ratio, 2.5, 5)) puntos = 10;
    else if (enRango(ratio, 2, 2.49) || enRango(ratio, 5.01, 7)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'JER.escala',
        'Ratio de tamaño H1 / cuerpo del texto',
        { ratio, escala: j.escala || null },
        '2.5–5 → 10; 2–2.49 o 5.01–7 → 6; <2 o >7 → 3 (sin H1 → 3)',
        puntos
      )
    );
  }

  {
    const diferencia = numero(nodo(j, 'peso', 'diferencia'));
    const ratioTamano = numero(nodo(j, 'escala', 'ratio_h1_cuerpo'));
    let puntos;
    // Un titular ligero (peso 300) de 48px sobre un cuerpo de 16px separa igual
    // que uno en negrita: el contraste puede venir del tamaño en vez del peso.
    if (diferencia === null) puntos = 3;
    else if (diferencia >= 300) puntos = 10;
    else if (diferencia >= 100) puntos = 8;
    else if (ratioTamano !== null && ratioTamano >= 2.5) puntos = 7;
    else puntos = 3;
    reglas.push(
      regla(
        'JER.peso',
        'Diferencia de peso tipográfico entre H1 y cuerpo (con el tamaño como respaldo)',
        { ...(j.peso || null), diferencia, ratio_h1_cuerpo: ratioTamano },
        '≥300 (p. ej. 700 sobre 400) → 10; 100–299 → 8; <100 pero H1 ≥2.5× el cuerpo → 7; resto → 3',
        puntos
      )
    );
  }

  {
    const total = numero(nodo(j, 'competencia_primer_viewport', 'total'));
    let puntos;
    // Los tramos 7 y 5 los puso un agente anterior para que tres despachos no
    // bajaran de 6: 13–20 bloques ya obligan a ordenar veinte cosas antes de
    // leer el titular. El conteo incluye el menú porque está en el primer
    // viewport y compite igual que el hero (ver umbrales.md).
    if (total === null) puntos = 3;
    else if (enRango(total, 4, 12)) puntos = 10;
    else if (enRango(total, 13, 20)) puntos = 6;
    else if (total < 4) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'JER.competencia',
        'Elementos que compiten en el primer viewport (bloques de texto + botones)',
        j.competencia_primer_viewport || null,
        '4–12 → 10; 13–20 → 6; <4 → 6 (poco contenido para juzgar); >20 → 3',
        puntos
      )
    );
  }

  {
    const cta = j.cta_dominante || null;
    let puntos;
    // Sin un control con texto en el primer viewport no hay foco: es justo el
    // defecto que mide esta regla. El 6 de "no evaluable" daba barra libre a los
    // héroes sin acción principal (dos de los tres despachos de la muestra).
    if (!cta) puntos = 3;
    else {
      const grande = cta.es_mas_grande_que_otros_controles;
      const masGrande = grande === null ? true : grande;
      const destaca = Boolean(cta.destaca_sobre_fondo);
      if (masGrande && destaca) puntos = 10;
      else if (masGrande || destaca) puntos = 6;
      else puntos = 3;
    }
    reglas.push(
      regla(
        'JER.cta_dominante',
        'El CTA principal es el control más grande y destaca sobre el fondo del primer viewport',
        cta,
        'más grande y con contraste de fondo ≥3:1 → 10; solo una de las dos → 6; ninguna o sin control con texto en el primer viewport → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 3. Estética, color y tipografía

export function puntuarEstetica(m = {}) {
  const reglas = [];
  const e = m.estetica || {};

  {
    const cantidad = numero(nodo(e, 'colores', 'fondos_distintos'));
    let puntos;
    if (cantidad === null) puntos = 6;
    else if (enRango(cantidad, 2, 4)) puntos = 10;
    // Un solo fondo no es sobriedad: es una página sin jerarquía visual.
    else if (cantidad <= 1) puntos = 3;
    else if (cantidad <= 8) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.colores_fondo',
        'Colores de fondo distintos realmente usados (deduplicados)',
        { cantidad, muestra: nodo(e, 'colores', 'fondos') || [] },
        '2–4 → 10; 1 → 3; 5–8 → 6; ≥9 → 3',
        puntos
      )
    );
  }

  {
    const cantidad = numero(nodo(e, 'colores', 'textos_distintos'));
    // Si el único color de texto es el mismo que el fondo dominante, no hay
    // texto que leer: la página es una mancha de un solo color.
    const textoUnico = (nodo(e, 'colores', 'textos') || [])[0]?.color ?? null;
    const fondoDominante = (nodo(e, 'colores', 'fondos') || [])[0]?.color ?? null;
    const mismoColor = textoUnico !== null && textoUnico === fondoDominante;
    let puntos;
    if (cantidad === null) puntos = 6;
    else if (cantidad <= 1 && mismoColor) puntos = 3;
    else if (cantidad <= 3) puntos = 10;
    else if (cantidad <= 6) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.colores_texto',
        'Colores de texto distintos realmente usados (deduplicados)',
        { cantidad, muestra: nodo(e, 'colores', 'textos') || [], mismo_color_que_fondo: mismoColor },
        '1–3 → 10; 4–6 → 6; ≥7 → 3; un solo color idéntico al fondo → 3',
        puntos
      )
    );
  }

  {
    // Paleta con intención: ni un desierto de un color ni un carnaval. Dos a
    // cuatro fondos y de uno a tres textos, con un acento que existe.
    const fondos = numero(nodo(e, 'colores', 'fondos_distintos'));
    const textos = numero(nodo(e, 'colores', 'textos_distintos'));
    const hayAcento = nodo(e, 'acento', 'hay') === true;
    let puntos;
    if (fondos === null || textos === null) puntos = 6;
    else if (fondos <= 1 && textos <= 1) puntos = 2;
    else if (enRango(fondos, 2, 4) && enRango(textos, 1, 3) && hayAcento) puntos = 10;
    else if (enRango(fondos, 2, 4) && enRango(textos, 1, 3)) puntos = 6;
    else if (enRango(fondos, 5, 8) && enRango(textos, 1, 3)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.paleta',
        'Paleta deliberada: fondos 2–4, textos 1–3 y un acento propio',
        { fondos, textos, hay_acento: hayAcento },
        '2–4 fondos y 1–3 textos y acento → 10; sin acento → 6; todo de un color → 2; resto → 3',
        puntos
      )
    );
  }

  {
    const hay = nodo(e, 'acento', 'hay');
    const enCta = nodo(e, 'acento', 'en_cta') === true;
    let puntos;
    if (hay === undefined || hay === null) puntos = 6;
    else if (hay !== true) puntos = 3;
    else if (enCta) puntos = 10;
    else puntos = 6;
    reglas.push(
      regla(
        'EST.acento',
        'Color de acento distinto del fondo y del texto, usado en la llamada a la acción',
        e.acento || null,
        'acento en la CTA → 10; acento que no toca la CTA → 6; sin acento → 3',
        puntos
      )
    );
  }

  {
    const ratio = numero(nodo(e, 'contraste', 'ratio'));
    // Texto encima de una foto o de un degradado: el contraste no se puede
    // determinar, así que no se premia ni se castiga.
    const indeterminado = nodo(e, 'contraste', 'indeterminado') === true;
    let puntos;
    if (ratio === null || indeterminado) puntos = 6;
    else if (ratio >= 4.5) puntos = 10;
    else if (ratio >= 3) puntos = 4;
    else puntos = 2;
    reglas.push(
      regla(
        'EST.contraste',
        'Contraste texto/fondo del bloque dominante (WCAG AA = 4.5:1)',
        e.contraste || null,
        '≥4.5:1 → 10; 3–4.5 → 4; <3 → 2 (sin medir o indeterminado → 6)',
        puntos
      )
    );
  }

  {
    const pct = numero(nodo(e, 'imagen_escala', 'pct_ancho_viewport'));
    const hay = nodo(e, 'imagen_escala', 'hay') === true;
    let puntos;
    if (!hay || pct === null) puntos = 3;
    else if (pct >= 50) puntos = 10;
    else if (pct >= 25) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.imagen',
        'Imagen a escala: la foto más grande del primer viewport, en % del ancho',
        e.imagen_escala || null,
        '≥50% del ancho → 10; 25–50% → 6; menos o sin imagen → 3',
        puntos
      )
    );
  }

  {
    const cantidad = numero(nodo(e, 'familias_tipograficas', 'cantidad')) ?? 0;
    let puntos;
    // Dos familias dan contraste de voz; una sola familia en toda la página no
    // es minimalismo, es no haber elegido jerarquía.
    if (cantidad === 2) puntos = 10;
    else if (cantidad === 1) puntos = 6;
    else if (cantidad === 3) puntos = 7;
    else if (cantidad === 0) puntos = 3;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.familias',
        'Familias tipográficas distintas en uso',
        { cantidad, valores: nodo(e, 'familias_tipograficas', 'valores') || [] },
        '2 → 10; 1 → 6; 3 → 7; ≥4 → 3',
        puntos
      )
    );
  }

  {
    const radios = numero(nodo(e, 'radios_y_sombras', 'radios_distintos')) ?? 0;
    const sombras = numero(nodo(e, 'radios_y_sombras', 'sombras_distintas')) ?? 0;
    const total = radios + sombras;
    let puntos;
    if (total <= 4) puntos = 10;
    else if (total <= 8) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.radios_sombras',
        'Valores distintos de border-radius + box-shadow',
        { radios, sombras, total },
        '≤4 → 10; 5–8 → 6; ≥9 → 3',
        puntos
      )
    );
  }

  {
    const pct = numero(nodo(e, 'aire', 'pct_aire'));
    let puntos;
    if (pct === null) puntos = 6;
    else if (enRango(pct, 45, 75)) puntos = 10;
    else if (enRango(pct, 30, 44.9) || enRango(pct, 75.1, 88)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.aire',
        'Proporción de aire en el primer viewport (rejilla 24x15)',
        e.aire || null,
        '45–75% libre → 10; 30–44% u 76–88% → 6; <30% o >88% → 3',
        puntos
      )
    );
  }

  {
    const pct = numero(nodo(e, 'centrados', 'pct'));
    let puntos;
    if (pct === null) puntos = 3;
    else if (pct <= 25) puntos = 10;
    else if (pct <= 50) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'EST.centrados',
        '% de bloques de texto centrados (2 primeros viewports)',
        e.centrados || null,
        '≤25% → 10; 25.1–50% → 6; >50% → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 4. Consistencia y pulido UI

export function puntuarConsistencia(m = {}) {
  const reglas = [];
  const c = m.consistencia || {};

  {
    const distintos = numero(nodo(c, 'alineacion', 'valores_x_distintos'));
    const elementos = numero(nodo(c, 'alineacion', 'elementos')) ?? 0;
    let puntos;
    if (distintos === null || elementos < 3) puntos = 6;
    else if (distintos <= 3) puntos = 10;
    else if (distintos <= 6) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CON.alineacion',
        'Bordes izquierdos distintos de los bloques principales',
        c.alineacion || null,
        '≤3 valores X → 10; 4–6 → 6; ≥7 → 3 (menos de 3 bloques → 6, no evaluable)',
        puntos
      )
    );
  }

  {
    const pct = numero(nodo(c, 'imagenes', 'pct_ampliadas'));
    const medibles = numero(nodo(c, 'imagenes', 'medibles')) ?? 0;
    let puntos;
    if (!medibles || pct === null) puntos = 6;
    else if (pct === 0) puntos = 10;
    else if (pct <= 25) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CON.resolucion',
        'Imágenes ampliadas por encima de sus píxeles reales (naturalWidth < clientWidth × dpr)',
        c.imagenes || null,
        '0% → 10; hasta 25% → 6; >25% → 3 (sin imágenes medibles → 6)',
        puntos
      )
    );
  }

  {
    const sinAlt = numero(nodo(c, 'imagenes', 'sin_alt'));
    let puntos;
    if (sinAlt === null) puntos = 6;
    else if (sinAlt === 0) puntos = 10;
    else if (sinAlt <= 3) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CON.alt',
        'Imágenes sin atributo alt',
        { sin_alt: sinAlt, total: nodo(c, 'imagenes', 'total') ?? null },
        '0 → 10; 1–3 → 6; ≥4 → 3',
        puntos
      )
    );
  }

  {
    const ancho = numero(nodo(c, 'contenedor', 'ancho_px'));
    const margen = numero(nodo(c, 'contenedor', 'margen_lateral_px'));
    const anchoOk = enRango(ancho, 600, 1200);
    const anchoAceptable = enRango(ancho, 480, 599) || enRango(ancho, 1201, 1440);
    const margenOk = margen !== null && margen >= 16;
    let puntos;
    if (anchoOk && margenOk) puntos = 10;
    else if ((anchoOk && !margenOk) || (anchoAceptable && margenOk)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CON.contenedor',
        'Ancho del contenedor principal y margen lateral',
        { ancho, margen },
        '600–1200px y margen ≥16px → 10; uno de los dos → 6; resto → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 5. Legibilidad

export function puntuarLegibilidad(m = {}) {
  const reglas = [];
  const l = m.legibilidad || {};

  {
    const bloque = (m.contraste_wcag && m.contraste_wcag.parrafo) || l.contraste_parrafo || null;
    const ratio = bloque && !bloque.indeterminado ? numero(bloque.ratio) : null;
    let puntos;
    if (bloque && bloque.indeterminado) puntos = 6;
    else if (ratio === null) puntos = 6;
    else if (ratio >= 7) puntos = 10;
    else if (ratio >= 4.5) puntos = 7;
    else puntos = 3;
    reglas.push(
      regla(
        'LEG.contraste',
        'Contraste WCAG texto/fondo del párrafo dominante',
        bloque
          ? { ratio: bloque.ratio, nivel: bloque.nivel, indeterminado: Boolean(bloque.indeterminado) }
          : null,
        '≥7 → 10; 4.5–6.99 → 7; <4.5 → 3; fondo con imagen (indeterminado) → 6',
        puntos
      )
    );
  }

  {
    const px = numero(m.fuente_base_px);
    let puntos;
    if (px === null) puntos = 3;
    else if (enRango(px, 16, 19)) puntos = 10;
    else if (enRango(px, 14, 15.99) || enRango(px, 19.01, 21)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'LEG.fuente_base',
        'Tamaño de letra del párrafo dominante (px)',
        { px, fuente: m.fuente_base_fuente ?? null },
        '16–19 → 10; 14–15.99 o 19.01–21 → 6; <14 o >21 → 3',
        puntos
      )
    );
  }

  {
    const ratio = numero(nodo(l, 'line_height', 'ratio'));
    let puntos;
    if (ratio === null) puntos = 6;
    else if (enRango(ratio, 1.4, 1.8)) puntos = 10;
    else if (enRango(ratio, 1.2, 1.39) || enRango(ratio, 1.81, 2)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'LEG.line_height',
        'Interlineado computado del párrafo dominante (line-height / font-size)',
        l.line_height || null,
        '1.4–1.8 → 10; 1.2–1.39 o 1.81–2 → 6; resto → 3; "normal" → 6',
        puntos
      )
    );
  }

  {
    const caracteres = numero(nodo(l, 'caracteres_por_linea', 'caracteres'));
    let puntos;
    if (caracteres === null) puntos = 3;
    else if (enRango(caracteres, 45, 75)) puntos = 10;
    else if (enRango(caracteres, 30, 44) || enRango(caracteres, 76, 90)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'LEG.caracteres_por_linea',
        'Caracteres por línea del párrafo dominante',
        l.caracteres_por_linea || null,
        '45–75 → 10; 30–44 o 76–90 → 6; <30 o >90 → 3 (y sin párrafo → 3)',
        puntos
      )
    );
  }

  {
    const ancho = numero(l.longitud_linea_px);
    let puntos;
    if (ancho === null) puntos = 6;
    else if (enRango(ancho, 480, 780)) puntos = 10;
    else if (enRango(ancho, 400, 479) || enRango(ancho, 781, 900)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'LEG.longitud_px',
        'Longitud de línea en píxeles (ancho de contenido del párrafo dominante)',
        ancho,
        '480–780px → 10; 400–479px u 781–900px → 6; resto → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 6. Navegación y arquitectura de información

export function puntuarNavegacion(m = {}) {
  const reglas = [];
  const n = m.navegacion || {};

  {
    const items = numero(n.items_menu) ?? 0;
    let puntos;
    if (enRango(items, 3, 8)) puntos = 10;
    else if (enRango(items, 1, 2) || enRango(items, 9, 12)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'NAV.menu_items',
        'Ítems del menú principal',
        { items, muestra: n.items || [] },
        '3–8 → 10; 1–2 o 9–12 → 6; 0 o >12 → 3',
        puntos
      )
    );
  }

  {
    const hay = Boolean(n.hay_nav);
    const items = numero(n.items_menu) ?? 0;
    let puntos;
    if (hay && items >= 3) puntos = 10;
    else if (hay) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'NAV.semantica',
        'Existe <nav> visible con enlaces',
        { hay_nav: hay, navs_visibles: n.navs_visibles ?? 0, items },
        '<nav> con ≥3 enlaces → 10; <nav> con menos → 6; sin <nav> → 3',
        puntos
      )
    );
  }

  {
    const profundidad = numero(n.profundidad) ?? 0;
    const hay = Boolean(n.hay_nav);
    let puntos;
    if (!hay) puntos = 6;
    else if (profundidad <= 2) puntos = 10;
    else if (profundidad === 3) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'NAV.profundidad',
        'Niveles de anidamiento del menú (ul/ol dentro de ul/ol)',
        { profundidad, hay_nav: hay },
        '≤2 niveles → 10; 3 → 6; ≥4 → 3; sin menú → 6 (no evaluable)',
        puntos
      )
    );
  }

  {
    const pct = numero(n.pct_secciones_con_titulo);
    let puntos;
    if (pct === null) puntos = 6;
    else if (pct >= 90) puntos = 10;
    else if (pct >= 60) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'NAV.secciones_titulo',
        '% de secciones con título',
        {
          pct,
          secciones: n.secciones ?? 0,
          con_titulo: n.secciones_con_titulo ?? 0,
        },
        '≥90% → 10; 60–89% → 6; <60% → 3 (sin secciones → 6)',
        puntos
      )
    );
  }

  {
    const enNav = Boolean(n.nav_enlace_contacto);
    const global = Boolean(m.enlace_contacto && m.enlace_contacto.encontrado);
    let puntos;
    if (enNav) puntos = 10;
    else if (global) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'NAV.enlace_contacto',
        'Enlace a contacto (en el menú o en cualquier punto de la página)',
        { en_menu: enNav, en_pagina: global, href: m.enlace_contacto ? m.enlace_contacto.href : null },
        'en el menú → 10; solo fuera del menú → 6; ninguno → 3',
        puntos
      )
    );
  }

  {
    const orden = n.orden || null;
    let puntos;
    if (!orden || orden.evaluable === false) puntos = 6;
    else if (orden.logico) puntos = 10;
    else if (Array.isArray(orden.motivos) && orden.motivos.length === 1) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'NAV.orden',
        'Orden de secciones: hero → contenido → prueba → contacto',
        orden,
        'orden lógico → 10; un solo defecto → 6; dos o más → 3; sin <section>/<article> para inferir la estructura → 6 (no evaluable)',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 7. Semántica y jerarquía HTML

export function puntuarSemantica(m = {}) {
  const reglas = [];
  const s = m.semantica || {};

  {
    const landmarks = numero(s.landmarks_presentes) ?? 0;
    let puntos;
    if (landmarks === 4) puntos = 10;
    else if (landmarks === 3) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'SEM.landmarks',
        'Landmarks presentes: header, nav, main, footer',
        { presentes: landmarks, presencia: s.presencia || null },
        'los 4 → 10; 3 → 6; ≤2 → 3',
        puntos
      )
    );
  }

  {
    const secciones = numero(s.elementos_seccion) ?? 0;
    let puntos;
    if (secciones >= 2) puntos = 10;
    else if (secciones === 1) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'SEM.secciones',
        '<section> + <article> visibles',
        secciones,
        '≥2 → 10; 1 → 6; 0 → 3',
        puntos
      )
    );
  }

  {
    const mains = numero(s.main_count) ?? 0;
    let puntos;
    if (mains === 1) puntos = 10;
    else if (mains === 0) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'SEM.main_unico',
        'Número de <main>',
        mains,
        '1 → 10; 0 → 6; >1 → 3',
        puntos
      )
    );
  }

  {
    // La semántica mira el DOM, no lo que se ve: un H1 oculto también es un H1.
    const h1 = numero(s.h1_total) ?? numero(m.h1_total) ?? numero(s.h1_count) ?? numero(m.h1_count) ?? 0;
    reglas.push(
      regla(
        'SEM.h1_unico',
        'H1 único en el HTML (visibles y ocultos)',
        { h1_total: h1, h1_visibles: numero(s.h1_count) ?? numero(m.h1_count) ?? null },
        '1 → 10; 0 o >1 → 3',
        h1 === 1 ? 10 : 3
      )
    );
  }

  {
    const ocultos = numero(s.h1_ocultos) ?? numero(m.h1_ocultos) ?? 0;
    // Umbral: 0 → 10; 1 → 4; ≥2 → 3. Un H1 escondido existe (SEO) pero nadie lo
    // lee, así que conserva menos de la mitad; dos o más ya son relleno sistemático.
    reglas.push(
      regla(
        'SEM.h1_oculto',
        'H1 ocultos (display:none, visibility:hidden, tamaño 0 o aria-hidden)',
        { h1_ocultos: ocultos, detalle: m.h1_ocultos_detalle ?? nodo(s, 'h1_ocultos_detalle') ?? null },
        '0 ocultos → 10; 1 → 4; ≥2 → 3',
        ocultos === 0 ? 10 : ocultos === 1 ? 4 : 3
      )
    );
  }

  {
    const saltos = (s.saltos && s.saltos.cantidad) ?? nodo(m, 'saltos_de_nivel_heading', 'cantidad') ?? 0;
    let puntos;
    if (saltos === 0) puntos = 10;
    else if (saltos <= 2) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'SEM.saltos_heading',
        'Saltos de nivel en los encabezados (ej. h2→h4)',
        s.saltos || m.saltos_de_nivel_heading || null,
        '0 → 10; 1–2 → 6; ≥3 → 3',
        puntos
      )
    );
  }

  {
    const sinAlt = numero(s.imagenes_sin_alt) ?? numero(nodo(m, 'consistencia', 'imagenes', 'sin_alt'));
    let puntos;
    if (sinAlt === null) puntos = 6;
    else if (sinAlt === 0) puntos = 10;
    else if (sinAlt <= 3) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'SEM.alt',
        'Imágenes sin atributo alt',
        { sin_alt: sinAlt },
        '0 → 10; 1–3 → 6; ≥4 → 3',
        puntos
      )
    );
  }

  {
    const falsos = numero(nodo(s, 'titulos_visuales_sin_heading', 'cantidad')) ?? 0;
    const parrafos = numero(nodo(s, 'encabezados_con_parrafo', 'cantidad')) ?? 0;
    const total = falsos + parrafos;
    let puntos;
    if (total === 0) puntos = 10;
    else if (total <= 2) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'SEM.heading_falso',
        'Encabezados visuales sin etiqueta de heading + headings usados como párrafo',
        { titulos_visuales_sin_heading: falsos, encabezados_con_parrafo: parrafos, total },
        '0 → 10; 1–2 → 6; ≥3 → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 8. Adaptabilidad y fluidez estructural (SOLO escritorio 1440x900)

export function puntuarAdaptabilidad(m = {}) {
  const reglas = [];
  const a = m.adaptabilidad || {};

  {
    const px = numero(a.desborde_horizontal_px);
    let puntos;
    if (px === null) puntos = 6;
    else if (px === 0) puntos = 10;
    else if (px <= 8) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'ADA.desborde',
        'Desborde horizontal del documento (scrollWidth − clientWidth) a 1440x900',
        { px, scroll_width: a.scroll_width ?? null, client_width: a.client_width ?? null },
        '0 px → 10; 1–8 px → 6; >8 px → 3',
        puntos
      )
    );
  }

  {
    const fuera = numero(a.elementos_fuera_viewport);
    let puntos;
    if (fuera === null) puntos = 6;
    else if (fuera === 0) puntos = 10;
    else if (fuera <= 3) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'ADA.fuera_viewport',
        'Elementos cuyo borde derecho excede el ancho del viewport',
        { cantidad: fuera, ejemplos: a.ejemplos_fuera || [] },
        '0 → 10; 1–3 → 6; ≥4 → 3',
        puntos
      )
    );
  }

  {
    const ocultos = numero(a.elementos_que_ocultan_contenido);
    let puntos;
    if (ocultos === null) puntos = 6;
    else if (ocultos === 0) puntos = 10;
    else if (ocultos <= 2) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'ADA.contenido_oculto',
        'Elementos con scrollWidth > clientWidth que recortan contenido',
        { cantidad: ocultos, ejemplos: a.ejemplos_ocultos || [] },
        '0 → 10; 1–2 → 6; ≥3 → 3',
        puntos
      )
    );
  }

  {
    const columnas = numero(nodo(a, 'columnas', 'maximo'));
    let puntos;
    if (columnas === null) puntos = 6;
    else if (enRango(columnas, 2, 4)) puntos = 10;
    else if (enRango(columnas, 5, 6)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'ADA.columnas',
        'Columnas del contenedor principal (máximo por fila)',
        a.columnas || null,
        '2–4 columnas → 10; 5–6 → 6; 1 o ≥7 → 3',
        puntos
      )
    );
  }

  {
    const solapes = numero(a.solapamientos);
    let puntos;
    if (solapes === null) puntos = 6;
    else if (solapes === 0) puntos = 10;
    else if (solapes <= 2) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'ADA.solapamientos',
        'Pares de hermanos con texto que se solapan >4px en ambos ejes',
        { cantidad: solapes, ejemplos: a.ejemplos_solapamiento || [] },
        '0 → 10; 1–2 → 6; ≥3 → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 9. Confianza y credibilidad

export function puntuarConfianza(m = {}) {
  const reglas = [];

  {
    const telefono = Boolean(m.telefono_visible && m.telefono_visible.encontrado);
    const email = Boolean(m.email_visible && m.email_visible.encontrado);
    const direccion = Boolean(m.direccion_visible && m.direccion_visible.encontrado);
    const cantidad = [telefono, email, direccion].filter(Boolean).length;
    const puntos = cantidad >= 3 ? 10 : cantidad === 2 ? 7 : cantidad === 1 ? 4 : 2;
    reglas.push(
      regla(
        'CFZ.contacto',
        'Teléfono + email + dirección visibles',
        { telefono, email, direccion, encontrados: cantidad },
        '3 → 10; 2 → 7; 1 → 4; 0 → 2',
        puntos
      )
    );
  }

  {
    const hay = Boolean(m.enlace_contacto && m.enlace_contacto.encontrado);
    reglas.push(
      regla(
        'CFZ.enlace_contacto',
        'Enlace visible de contacto',
        hay ? m.enlace_contacto.href : 'no',
        'hay → 10; no → 3',
        hay ? 10 : 3
      )
    );
  }

  {
    const hay = Boolean(m.testimonios && m.testimonios.encontrado);
    reglas.push(
      regla(
        'CFZ.testimonios',
        'Testimonios / reseñas / schema Review',
        hay ? m.testimonios.indicios : 'ninguno',
        'hay → 10; no → 4',
        hay ? 10 : 4
      )
    );
  }

  {
    const hay = Boolean(m.aviso_legal_o_privacidad && m.aviso_legal_o_privacidad.encontrado);
    reglas.push(
      regla(
        'CFZ.aviso_legal',
        'Enlace a aviso legal o política de privacidad',
        hay ? m.aviso_legal_o_privacidad.texto : 'no',
        'hay → 10; no → 4',
        hay ? 10 : 4
      )
    );
  }

  {
    const cantidad = numero(m.redes_sociales && m.redes_sociales.cantidad) ?? 0;
    const puntos = cantidad >= 2 ? 10 : cantidad === 1 ? 7 : 4;
    reglas.push(
      regla(
        'CFZ.redes',
        'Dominios sociales enlazados',
        { cantidad, dominios: (m.redes_sociales && m.redes_sociales.dominios) || [] },
        '≥2 → 10; 1 → 7; 0 → 4',
        puntos
      )
    );
  }

  {
    const relevantes = (m.schema_org && m.schema_org.relevantes) || [];
    const tipos = (m.schema_org && m.schema_org.tipos) || [];
    let puntos;
    if (relevantes.length) puntos = 10;
    else if (tipos.length) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CFZ.schema_org',
        'JSON-LD con tipo relevante (LegalService, LocalBusiness, ProfessionalService, Organization)',
        { relevantes, tipos },
        'tipo relevante → 10; JSON-LD de otro tipo → 6; sin JSON-LD → 3',
        puntos
      )
    );
  }

  {
    const cantidad = numero(m.imagenes_de_personas && m.imagenes_de_personas.cantidad) ?? 0;
    const puntos = cantidad >= 2 ? 10 : cantidad === 1 ? 6 : 3;
    reglas.push(
      regla(
        'CFZ.personas',
        'Imágenes de personas (equipo/abogados)',
        cantidad,
        '≥2 → 10; 1 → 6; 0 → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- 10. CTA / Conversión

export function puntuarCta(m = {}) {
  const reglas = [];

  {
    const enViewport = numero(m.ctas_primer_viewport) ?? 0;
    const total = numero(m.total_ctas_pagina) ?? 0;
    let puntos;
    if (enViewport >= 1) puntos = 10;
    else if (total > 0) puntos = 5;
    else puntos = 2;
    reglas.push(
      regla(
        'CTA.viewport',
        'CTAs visibles en el primer viewport',
        { en_primer_viewport: enViewport, total },
        '≥1 en primer viewport → 10; solo tras scroll → 5; ninguno → 2',
        puntos
      )
    );
  }

  {
    const total = numero(m.total_ctas_pagina) ?? 0;
    const especifico = Boolean(m.cta_especifico);
    let puntos;
    if (!total) puntos = 2;
    else if (especifico) puntos = 10;
    else puntos = 4;
    reglas.push(
      regla(
        'CTA.especifico',
        'Texto del CTA específico (no "enviar", "más info", "contacto")',
        { especifico, textos: (m.cta_texto || []).slice(0, 8) },
        'específico → 10; solo genéricos → 4; sin CTAs → 2',
        puntos
      )
    );
  }

  {
    const total = numero(m.total_ctas_pagina) ?? 0;
    let puntos;
    if (enRango(total, 2, 8)) puntos = 10;
    else if (total === 1) puntos = 5;
    else if (total === 0) puntos = 2;
    else puntos = 6;
    reglas.push(
      regla(
        'CTA.total',
        'CTAs totales en la página',
        total,
        '2–8 → 10; 1 → 5; 0 → 2; >8 → 6 (dispersión)',
        puntos
      )
    );
  }

  {
    const cantidad = numero(m.formularios && m.formularios.cantidad) ?? 0;
    const campos = numero(m.formularios && m.formularios.total_campos) ?? 0;
    let puntos;
    if (cantidad >= 1 && campos >= 2) puntos = 10;
    else if (cantidad >= 1) puntos = 7;
    else puntos = 3;
    reglas.push(
      regla(
        'CTA.formularios',
        'Formularios en la página',
        { cantidad, campos },
        '≥1 formulario con ≥2 campos → 10; ≥1 con 1 campo → 7; sin formularios → 3',
        puntos
      )
    );
  }

  {
    const listas = Array.isArray(m.campos_por_formulario) ? m.campos_por_formulario : [];
    const primero = listas.length ? listas[0] : null;
    const campos = primero ? primero.length : null;
    let puntos;
    if (campos === null) puntos = 3;
    else if (enRango(campos, 3, 7)) puntos = 10;
    else if (campos === 2 || enRango(campos, 8, 10)) puntos = 6;
    else puntos = 3;
    reglas.push(
      regla(
        'CTA.campos_formulario',
        'Campos del primer formulario',
        campos,
        '3–7 → 10; 2 u 8–10 → 6; 1 o >10 → 3; sin formulario → 3',
        puntos
      )
    );
  }

  return { nota: redondear(promedio(reglas.map((r) => r.puntos)), 1), reglas };
}

// --- Rúbrica completa

export const PUNTUADORES = {
  claridad: puntuarClaridad,
  jerarquia: puntuarJerarquia,
  estetica: puntuarEstetica,
  consistencia: puntuarConsistencia,
  legibilidad: puntuarLegibilidad,
  navegacion: puntuarNavegacion,
  semantica: puntuarSemantica,
  adaptabilidad: puntuarAdaptabilidad,
  confianza: puntuarConfianza,
  cta: puntuarCta,
};

export function puntuar(medidas = {}, { rubrica } = {}) {
  // La rúbrica se lee de rubrica.json; si los pesos no suman 100, lanza error.
  const tabla = rubrica || cargarRubrica();

  const dimensiones = {};
  let sumaPonderada = 0;
  let sumaPesos = 0;
  for (const dimension of tabla.dimensiones) {
    const calcular = PUNTUADORES[dimension.id];
    if (!calcular) {
      throw new Error(`La rúbrica pide la dimensión "${dimension.id}" y no hay puntuador para ella`);
    }
    const resultado = calcular(medidas);
    dimensiones[dimension.id] = {
      nombre: dimension.nombre,
      peso: dimension.peso,
      nota: resultado.nota,
      reglas: resultado.reglas,
    };
    sumaPonderada += resultado.nota * dimension.peso;
    sumaPesos += dimension.peso;
  }

  const bruta = sumaPesos > 0 ? sumaPonderada / sumaPesos : 0;
  const final = Math.min(10, Math.max(1, redondear(bruta, 1)));

  return {
    dimensiones,
    nota_final: final,
    pesos: Object.fromEntries(tabla.dimensiones.map((d) => [d.id, d.peso])),
    formula:
      'nota de dimensión = promedio simple de sus reglas; nota final = Σ(nota × peso) / 100 según rubrica.json, acotada a 1–10 y redondeada a 0.1',
  };
}

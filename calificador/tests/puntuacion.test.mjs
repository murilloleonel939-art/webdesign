import test from 'node:test';
import assert from 'node:assert/strict';
import {
  puntuar,
  puntuarClaridad,
  puntuarJerarquia,
  puntuarEstetica,
  puntuarConsistencia,
  puntuarLegibilidad,
  puntuarNavegacion,
  puntuarSemantica,
  puntuarAdaptabilidad,
  puntuarConfianza,
  puntuarCta,
} from '../lib/puntuar.mjs';
import { cargarRubrica } from '../lib/rubrica.mjs';

// Medidas sintéticas con la misma forma que devuelve lib/medidas-en-pagina.mjs.

function paginaBuena() {
  return {
    h1_count: 1,
    h1_texto: 'Abogados para empresas en Madrid',
    h1_palabras: 5,
    hay_subtitulo_tras_h1: { hay: true, etiqueta: 'p', texto: 'Acompañamos a empresas…' },
    palabras_primer_viewport: 72,
    title_pagina: 'Abogados para empresas en Madrid',
    title_palabras: 5,
    ratio_texto_imagen_primer_viewport: 0.9,
    area_texto_primer_viewport_px2: 400000,
    area_imagen_primer_viewport_px2: 440000,
    fuente_body_px: 17,
    fuente_base_px: 17,
    fuente_base_fuente: 'párrafo dominante',
    escala_tipografica: {
      h1_px: 56,
      h2_px: 32,
      h3_px: 24,
      ratio_h1_h2: 1.75,
      ratio_h2_h3: 1.33,
      ratio_h1_body: 3.29,
    },
    contraste_wcag: {
      parrafo: { ratio: 8.2, nivel: 'AAA', color_texto: 'rgb(20, 20, 20)', color_fondo: 'rgb(255, 255, 255)', indeterminado: false },
      h1: { ratio: 12.1, nivel: 'AAA', color_texto: 'rgb(0, 0, 0)', color_fondo: 'rgb(255, 255, 255)', indeterminado: false },
    },
    caracteres_por_linea: { caracteres: 65, ancho_px: 640, ancho_medio_caracter_px: 9.8, dentro_de_rango: true },
    saltos_de_nivel_heading: { cantidad: 0, saltos: [] },
    familias_tipograficas_distintas: { cantidad: 2, valores: ['Georgia, serif', 'Arial, sans-serif'] },
    radios_y_sombras: { radios_distintos: 2, sombras_distintas: 1, valores_radios: [], valores_sombras: [] },
    elementos_centrados_pct: 10,
    elementos_centrados_bloques: 10,
    ancho_contenedor_px: 1080,
    margen_lateral_px: 180,
    telefono_visible: { encontrado: true, valor: '+34 910 123 456', patron: 'internacional', href: 'tel:+34910123456' },
    email_visible: { encontrado: true, valor: 'bufete@ejemplo.es', fuente: 'texto', href: 'mailto:bufete@ejemplo.es' },
    direccion_visible: { encontrado: true, valor: 'Calle Mayor 14, 28013 Madrid', fuente: 'texto visible' },
    enlace_contacto: { encontrado: true, texto: 'Contacto', href: '/contacto' },
    testimonios: { encontrado: true, indicios: ['1 blockquote(s)'], blockquotes: 1, schema: false, menciones: true },
    aviso_legal_o_privacidad: { encontrado: true, texto: 'Política de privacidad', href: '/privacidad' },
    redes_sociales: { cantidad: 3, dominios: ['linkedin.com', 'instagram.com', 'youtube.com'], enlaces: 3 },
    schema_org: { tipos: ['LegalService', 'Organization'], relevantes: ['LegalService'], bloques_json_ld: 1 },
    imagenes_de_personas: { cantidad: 3, total_imagenes: 10, ejemplos: ['Socia directora'] },
    ctas_primer_viewport: 1,
    cta_texto: ['Solicitar primera consulta con el socio', 'Ver casos resueltos'],
    cta_especifico: true,
    total_ctas_pagina: 4,
    formularios: { cantidad: 1, visibles: 1, total_campos: 4 },
    campos_por_formulario: [
      [
        { etiqueta: 'input', tipo: 'text', nombre: 'nombre', marcador: 'Nombre', requerido: true },
        { etiqueta: 'input', tipo: 'email', nombre: 'email', marcador: 'Email', requerido: true },
        { etiqueta: 'input', tipo: 'tel', nombre: 'telefono', marcador: 'Teléfono', requerido: false },
        { etiqueta: 'textarea', tipo: 'textarea', nombre: 'mensaje', marcador: null, requerido: false },
      ],
    ],

    // Bloques de la rúbrica de 10 dimensiones.
    jerarquia: {
      escala: { h1_px: 56, h2_px: 32, cuerpo_px: 17, ratio_h1_h2: 1.75, ratio_h2_cuerpo: 1.88, ratio_h1_cuerpo: 3.29 },
      peso: { h1: 700, cuerpo: 400, diferencia: 300 },
      competencia_primer_viewport: { bloques_texto: 8, controles: 2, total: 10 },
      cta_dominante: {
        texto: 'Solicitar primera consulta con el socio',
        ancho_px: 309,
        alto_px: 48,
        area_px2: 14811,
        fuente_px: 17,
        peso: 600,
        fondo: 'rgb(17, 17, 17)',
        contraste_fondo_vs_pagina: 18.9,
        es_mas_grande_que_otros_controles: true,
        destaca_sobre_fondo: true,
      },
    },
    estetica: {
      colores: { fondos_distintos: 3, textos_distintos: 3, fondos: [], textos: [] },
      aire: { celdas: 360, celdas_ocupadas: 151, pct_ocupado: 41.9, pct_aire: 58.1 },
      familias_tipograficas: { cantidad: 2, valores: ['Georgia, serif', 'Arial, sans-serif'] },
      radios_y_sombras: { radios_distintos: 2, sombras_distintas: 1 },
      centrados: { pct: 10, bloques: 10, centrados: 1 },
    },
    consistencia: {
      alineacion: { elementos: 12, valores_x_distintos: 2, valores: [{ x: 180, elementos: 10 }, { x: 320, elementos: 2 }] },
      imagenes: { total: 10, medibles: 10, no_medibles: 0, ampliadas: 0, pct_ampliadas: 0, sin_alt: 0, dpr: 1, detalle: [] },
      contenedor: { ancho_px: 1080, margen_lateral_px: 180, etiqueta: 'main' },
    },
    legibilidad: {
      contraste_parrafo: { ratio: 8.2, nivel: 'AAA', indeterminado: false, color_texto: 'rgb(20, 20, 20)', color_fondo: 'rgb(255, 255, 255)' },
      caracteres_por_linea: { caracteres: 65, ancho_px: 640, ancho_medio_caracter_px: 9.8, dentro_de_rango: true },
      line_height: { valor_computado: '25.5px', px: 25.5, ratio: 1.5, fuente_px: 17 },
      longitud_linea_px: 640,
    },
    navegacion: {
      hay_nav: true,
      navs_visibles: 2,
      items_menu: 6,
      items: ['Servicios', 'Equipo', 'Casos', 'Publicaciones', 'Contacto', 'Quiénes somos'],
      profundidad: 1,
      nav_enlace_contacto: true,
      secciones: 6,
      secciones_con_titulo: 6,
      pct_secciones_con_titulo: 100,
      orden: { logico: true, tipos: ['0:heroe', '1:contenido', '2:prueba', '3:contacto'], motivos: [] },
    },
    semantica: {
      presencia: { header: 1, nav: 1, main: 1, footer: 1, section: 4, article: 2 },
      landmarks_presentes: 4,
      elementos_seccion: 6,
      main_count: 1,
      h1_count: 1,
      saltos: { cantidad: 0, saltos: [] },
      imagenes_sin_alt: 0,
      titulos_visuales_sin_heading: { cantidad: 0, ejemplos: [] },
      encabezados_con_parrafo: { cantidad: 0, ejemplos: [] },
    },
    adaptabilidad: {
      viewport: { ancho: 1440, alto: 900 },
      desborde_horizontal_px: 0,
      hay_desborde: false,
      scroll_width: 1440,
      client_width: 1440,
      elementos_fuera_viewport: 0,
      elementos_que_ocultan_contenido: 0,
      columnas: { primera_fila: 3, maximo: 3, filas: 4, hijos: 9, contenedor: 'main' },
      solapamientos: 0,
      ejemplos_fuera: [],
      ejemplos_ocultos: [],
      ejemplos_solapamiento: [],
    },

    viewport: { ancho: 1440, alto: 900 },
    alto_documento_px: 4200,
    errores_medicion: [],
  };
}

function paginaMala() {
  return {
    h1_count: 0,
    h1_texto: null,
    h1_palabras: 0,
    hay_subtitulo_tras_h1: { hay: false, motivo: 'sin h1' },
    palabras_primer_viewport: 8,
    title_pagina: '',
    title_palabras: 0,
    ratio_texto_imagen_primer_viewport: null,
    area_texto_primer_viewport_px2: 20000,
    area_imagen_primer_viewport_px2: 0,
    fuente_body_px: 13,
    fuente_base_px: 13,
    fuente_base_fuente: 'body',
    escala_tipografica: { h1_px: null, h2_px: 13, h3_px: null, ratio_h1_h2: null, ratio_h2_h3: null, ratio_h1_body: null },
    contraste_wcag: {
      parrafo: { ratio: 2, nivel: 'falla', color_texto: 'rgb(120, 120, 120)', color_fondo: 'rgb(100, 100, 100)', indeterminado: false },
      h1: null,
    },
    caracteres_por_linea: { caracteres: 110, ancho_px: 1380, ancho_medio_caracter_px: 12.5, dentro_de_rango: false },
    saltos_de_nivel_heading: { cantidad: 3, saltos: ['h1→h3', 'h2→h4', 'h3→h5'] },
    familias_tipograficas_distintas: { cantidad: 6, valores: [] },
    radios_y_sombras: { radios_distintos: 7, sombras_distintas: 5, valores_radios: [], valores_sombras: [] },
    elementos_centrados_pct: 70,
    elementos_centrados_bloques: 10,
    ancho_contenedor_px: 1400,
    margen_lateral_px: 10,
    telefono_visible: { encontrado: false, valor: null, patron: null, href: null },
    email_visible: { encontrado: false, valor: null, fuente: null, href: null },
    direccion_visible: { encontrado: false, valor: null, fuente: null },
    enlace_contacto: { encontrado: false, texto: null, href: null },
    testimonios: { encontrado: false, indicios: [], blockquotes: 0, schema: false, menciones: false },
    aviso_legal_o_privacidad: { encontrado: false, texto: null, href: null },
    redes_sociales: { cantidad: 0, dominios: [], enlaces: 0 },
    schema_org: { tipos: [], relevantes: [], bloques_json_ld: 0 },
    imagenes_de_personas: { cantidad: 0, total_imagenes: 1, ejemplos: [] },
    ctas_primer_viewport: 0,
    cta_texto: ['Más información'],
    cta_especifico: false,
    total_ctas_pagina: 1,
    formularios: { cantidad: 0, visibles: 0, total_campos: 0 },
    campos_por_formulario: [],

    jerarquia: {
      escala: { h1_px: null, h2_px: 13, cuerpo_px: 13, ratio_h1_h2: null, ratio_h2_cuerpo: 1, ratio_h1_cuerpo: null },
      peso: { h1: 400, cuerpo: 400, diferencia: 0 },
      competencia_primer_viewport: { bloques_texto: 26, controles: 9, total: 35 },
      cta_dominante: null,
    },
    estetica: {
      colores: { fondos_distintos: 12, textos_distintos: 9, fondos: [], textos: [] },
      aire: { celdas: 360, celdas_ocupadas: 320, pct_ocupado: 88.9, pct_aire: 11.1 },
      familias_tipograficas: { cantidad: 6, valores: [] },
      radios_y_sombras: { radios_distintos: 7, sombras_distintas: 5 },
      centrados: { pct: 70, bloques: 10, centrados: 7 },
    },
    consistencia: {
      alineacion: { elementos: 14, valores_x_distintos: 9, valores: [] },
      imagenes: { total: 8, medibles: 8, no_medibles: 0, ampliadas: 6, pct_ampliadas: 75, sin_alt: 5, dpr: 1, detalle: [] },
      contenedor: { ancho_px: 1400, margen_lateral_px: 10, etiqueta: 'div' },
    },
    legibilidad: {
      contraste_parrafo: { ratio: 2, nivel: 'falla', indeterminado: false, color_texto: 'rgb(120, 120, 120)', color_fondo: 'rgb(100, 100, 100)' },
      caracteres_por_linea: { caracteres: 110, ancho_px: 1380, ancho_medio_caracter_px: 12.5, dentro_de_rango: false },
      line_height: { valor_computado: '14px', px: 14, ratio: 1.08, fuente_px: 13 },
      longitud_linea_px: 1380,
    },
    navegacion: {
      hay_nav: false,
      navs_visibles: 0,
      items_menu: 0,
      items: [],
      profundidad: 0,
      nav_enlace_contacto: false,
      secciones: 3,
      secciones_con_titulo: 0,
      pct_secciones_con_titulo: 0,
      orden: { logico: false, evaluable: true, tipos: [], motivos: ['ninguna sección con H1 (hero) reconocible', 'el contacto aparece antes que el contenido'] },
    },
    semantica: {
      presencia: { header: 0, nav: 0, main: 0, footer: 0, section: 0, article: 0 },
      landmarks_presentes: 0,
      elementos_seccion: 0,
      main_count: 0,
      h1_count: 0,
      saltos: { cantidad: 3, saltos: ['h1→h3', 'h2→h4', 'h3→h5'] },
      imagenes_sin_alt: 5,
      titulos_visuales_sin_heading: { cantidad: 4, ejemplos: [] },
      encabezados_con_parrafo: { cantidad: 2, ejemplos: [] },
    },
    adaptabilidad: {
      viewport: { ancho: 1440, alto: 900 },
      desborde_horizontal_px: 240,
      hay_desborde: true,
      scroll_width: 1680,
      client_width: 1440,
      elementos_fuera_viewport: 9,
      elementos_que_ocultan_contenido: 5,
      columnas: { primera_fila: 1, maximo: 1, filas: 9, hijos: 9, contenedor: 'div' },
      solapamientos: 6,
      ejemplos_fuera: [],
      ejemplos_ocultos: [],
      ejemplos_solapamiento: [],
    },

    viewport: { ancho: 1440, alto: 900 },
    alto_documento_px: 9000,
    errores_medicion: [],
  };
}

const buscarRegla = (dimension, id) => dimension.reglas.find((r) => r.id === id);

test('página buena conocida → nota final > 8', () => {
  const resultado = puntuar(paginaBuena());
  assert.ok(resultado.nota_final > 8, `esperaba >8, obtuve ${resultado.nota_final}`);
});

test('página mala conocida → nota final < 4', () => {
  const resultado = puntuar(paginaMala());
  assert.ok(resultado.nota_final < 4, `esperaba <4, obtuve ${resultado.nota_final}`);
});

test('hay 10 dimensiones al 10% y la nota final es su media ponderada', () => {
  const r = puntuar(paginaBuena());
  const ids = Object.keys(r.dimensiones);
  assert.equal(ids.length, 10);
  for (const id of ids) {
    assert.equal(r.dimensiones[id].peso, 10, `${id} no pesa 10`);
  }
  assert.equal(Object.values(r.pesos).reduce((a, b) => a + b, 0), 100);
  const ponderada = ids.reduce((suma, id) => suma + r.dimensiones[id].nota * 10, 0) / 100;
  assert.equal(r.nota_final, Math.round(ponderada * 10) / 10);
});

test('los pesos se leen de la rúbrica: con otro reparto la nota final cambia', () => {
  const base = cargarRubrica();
  const centradaEn = (id, peso) => ({
    ...base,
    dimensiones: base.dimensiones.map((d) => ({ ...d, peso: d.id === id ? peso : (100 - peso) / 9 })),
  });

  const medidas = paginaMala();
  const enCta = puntuar(medidas, { rubrica: centradaEn('cta', 91) });
  const enNavegacion = puntuar(medidas, { rubrica: centradaEn('navegacion', 91) });
  assert.ok(
    Math.abs(enCta.nota_final - enCta.dimensiones.cta.nota) <= 0.5,
    `con cta al 91% la nota final (${enCta.nota_final}) debería rondar la de cta (${enCta.dimensiones.cta.nota})`
  );
  assert.ok(
    Math.abs(enNavegacion.nota_final - enNavegacion.dimensiones.navegacion.nota) <= 0.5,
    `con navegación al 91% la nota final debería rondar la de navegación`
  );
  // Las dos dimensiones no valen lo mismo en esta página, así que el reparto mueve la nota.
  assert.notEqual(enCta.nota_final, enNavegacion.nota_final);
});

test('caso sin H1 → regla CLR.h1 da 3 puntos', () => {
  const medidas = { ...paginaBuena(), h1_count: 0, h1_palabras: 0 };
  assert.equal(buscarRegla(puntuarClaridad(medidas), 'CLR.h1').puntos, 3);
});

test('H1 que solo envuelve un logo (sin texto) → 3 puntos, no 10', () => {
  const medidas = { ...paginaBuena(), h1_count: 1, h1_palabras: 0, h1_texto: '', h1_alt_imagen: 'Garrigues' };
  const regla = buscarRegla(puntuarClaridad(medidas), 'CLR.h1');
  assert.equal(regla.puntos, 3);
  assert.equal(regla.valor.h1_alt_imagen, 'Garrigues');
});

test('H1 único y largo (>12 palabras) → 7 puntos', () => {
  const medidas = { ...paginaBuena(), h1_count: 1, h1_palabras: 18 };
  assert.equal(buscarRegla(puntuarClaridad(medidas), 'CLR.h1').puntos, 7);
});

test('caso sin teléfono → CFZ.contacto baja a 7 (quedan email y dirección)', () => {
  const medidas = {
    ...paginaBuena(),
    telefono_visible: { encontrado: false, valor: null, patron: null, href: null },
  };
  const regla = buscarRegla(puntuarConfianza(medidas), 'CFZ.contacto');
  assert.equal(regla.puntos, 7);
  assert.equal(regla.valor.encontrados, 2);
});

test('caso sin ningún dato de contacto → CFZ.contacto da 2', () => {
  const medidas = {
    ...paginaBuena(),
    telefono_visible: { encontrado: false },
    email_visible: { encontrado: false },
    direccion_visible: { encontrado: false },
  };
  assert.equal(buscarRegla(puntuarConfianza(medidas), 'CFZ.contacto').puntos, 2);
});

test('caso contraste 2:1 → LEG.contraste da 3 puntos', () => {
  const medidas = paginaBuena();
  medidas.contraste_wcag = {
    ...medidas.contraste_wcag,
    parrafo: { ...medidas.contraste_wcag.parrafo, ratio: 2, nivel: 'falla' },
  };
  assert.equal(buscarRegla(puntuarLegibilidad(medidas), 'LEG.contraste').puntos, 3);
});

test('contraste 5.2 → 7 puntos (AA) y 8.0 → 10 puntos (AAA)', () => {
  const aa = paginaBuena();
  aa.contraste_wcag = { ...aa.contraste_wcag, parrafo: { ...aa.contraste_wcag.parrafo, ratio: 5.2, nivel: 'AA' } };
  assert.equal(buscarRegla(puntuarLegibilidad(aa), 'LEG.contraste').puntos, 7);

  const aaa = paginaBuena();
  aaa.contraste_wcag = { ...aaa.contraste_wcag, parrafo: { ...aaa.contraste_wcag.parrafo, ratio: 8, nivel: 'AAA' } };
  assert.equal(buscarRegla(puntuarLegibilidad(aaa), 'LEG.contraste').puntos, 10);
});

test('contraste indeterminado (fondo con imagen) → 6 puntos', () => {
  const medidas = paginaBuena();
  medidas.contraste_wcag = {
    ...medidas.contraste_wcag,
    parrafo: { ...medidas.contraste_wcag.parrafo, indeterminado: true },
  };
  assert.equal(buscarRegla(puntuarLegibilidad(medidas), 'LEG.contraste').puntos, 6);
});

test('CTA oculto (solo tras scroll) → CTA.viewport da 5', () => {
  const medidas = { ...paginaBuena(), ctas_primer_viewport: 0, total_ctas_pagina: 3 };
  assert.equal(buscarRegla(puntuarCta(medidas), 'CTA.viewport').puntos, 5);
});

test('sin ningún CTA en la página → CTA.viewport da 2', () => {
  const medidas = { ...paginaBuena(), ctas_primer_viewport: 0, total_ctas_pagina: 0, cta_texto: [], cta_especifico: false };
  assert.equal(buscarRegla(puntuarCta(medidas), 'CTA.viewport').puntos, 2);
  assert.equal(buscarRegla(puntuarCta(medidas), 'CTA.especifico').puntos, 2);
});

test('caracteres por línea: 45–75 → 10, 40 → 6, 120 → 3', () => {
  const con = (caracteres) => {
    const medidas = paginaBuena();
    medidas.caracteres_por_linea = {
      caracteres,
      ancho_px: 640,
      ancho_medio_caracter_px: 9.8,
      dentro_de_rango: caracteres >= 45 && caracteres <= 75,
    };
    medidas.legibilidad = { ...medidas.legibilidad, caracteres_por_linea: medidas.caracteres_por_linea };
    return buscarRegla(puntuarLegibilidad(medidas), 'LEG.caracteres_por_linea').puntos;
  };
  assert.equal(con(60), 10);
  assert.equal(con(40), 6);
  assert.equal(con(120), 3);
});

// --- Reglas de las dimensiones nuevas

test('jerarquía: escala, peso, competencia y CTA dominante puntúan como dice el umbral', () => {
  const buena = puntuarJerarquia(paginaBuena());
  assert.equal(buscarRegla(buena, 'JER.escala').puntos, 10);
  assert.equal(buscarRegla(buena, 'JER.peso').puntos, 10);
  assert.equal(buscarRegla(buena, 'JER.competencia').puntos, 10);
  assert.equal(buscarRegla(buena, 'JER.cta_dominante').puntos, 10);

  const mala = puntuarJerarquia(paginaMala());
  assert.equal(buscarRegla(mala, 'JER.escala').puntos, 3);
  assert.equal(buscarRegla(mala, 'JER.peso').puntos, 3);
  assert.equal(buscarRegla(mala, 'JER.competencia').puntos, 3);
  // Sin control con texto en el primer viewport no hay foco: 3. El 6 de "no
  // evaluable" era una puerta abierta para los héroes sin acción principal.
  assert.equal(buscarRegla(mala, 'JER.cta_dominante').puntos, 3);
});

test('jerarquía: el peso se puede ganar con tamaño cuando el titular es ligero', () => {
  const medidas = paginaBuena();
  medidas.jerarquia = {
    ...medidas.jerarquia,
    escala: { ...medidas.jerarquia.escala, ratio_h1_cuerpo: 3 },
    peso: { h1: 300, cuerpo: 400, diferencia: -100 },
  };
  assert.equal(buscarRegla(puntuarJerarquia(medidas), 'JER.peso').puntos, 7);

  const sinNada = paginaBuena();
  sinNada.jerarquia = {
    ...sinNada.jerarquia,
    escala: { ...sinNada.jerarquia.escala, ratio_h1_cuerpo: 1.2 },
    peso: { h1: 400, cuerpo: 400, diferencia: 0 },
  };
  assert.equal(buscarRegla(puntuarJerarquia(sinNada), 'JER.peso').puntos, 3);
});

test('jerarquía: competencia escala por tramos (10, 18, 25 y 35 elementos)', () => {
  const con = (total) => {
    const medidas = paginaBuena();
    medidas.jerarquia = {
      ...medidas.jerarquia,
      competencia_primer_viewport: { bloques_texto: total - 2, controles: 2, total },
    };
    return buscarRegla(puntuarJerarquia(medidas), 'JER.competencia').puntos;
  };
  assert.equal(con(10), 10);
  assert.equal(con(18), 6);
  assert.equal(con(25), 3);
  assert.equal(con(35), 3);
});

test('estética: paleta, aire y familias', () => {
  const buena = puntuarEstetica(paginaBuena());
  assert.equal(buscarRegla(buena, 'EST.colores_fondo').puntos, 10);
  assert.equal(buscarRegla(buena, 'EST.colores_texto').puntos, 10);
  assert.equal(buscarRegla(buena, 'EST.aire').puntos, 10);
  assert.equal(buscarRegla(buena, 'EST.familias').puntos, 10);

  const mala = puntuarEstetica(paginaMala());
  assert.equal(buscarRegla(mala, 'EST.colores_fondo').puntos, 3);
  assert.equal(buscarRegla(mala, 'EST.aire').puntos, 3);
  assert.equal(buscarRegla(mala, 'EST.familias').puntos, 3);
});

test('consistencia: alineación y resolución de imágenes', () => {
  const buena = puntuarConsistencia(paginaBuena());
  assert.equal(buscarRegla(buena, 'CON.alineacion').puntos, 10);
  assert.equal(buscarRegla(buena, 'CON.resolucion').puntos, 10);
  assert.equal(buscarRegla(buena, 'CON.alt').puntos, 10);

  const mala = puntuarConsistencia(paginaMala());
  assert.equal(buscarRegla(mala, 'CON.alineacion').puntos, 3);
  assert.equal(buscarRegla(mala, 'CON.resolucion').puntos, 3);
  assert.equal(buscarRegla(mala, 'CON.alt').puntos, 3);
});

test('adaptabilidad: desborde y solapamientos penalizan', () => {
  const buena = puntuarAdaptabilidad(paginaBuena());
  assert.equal(buscarRegla(buena, 'ADA.desborde').puntos, 10);
  assert.equal(buscarRegla(buena, 'ADA.solapamientos').puntos, 10);

  const mala = puntuarAdaptabilidad(paginaMala());
  assert.equal(buscarRegla(mala, 'ADA.desborde').puntos, 3);
  assert.equal(buscarRegla(mala, 'ADA.solapamientos').puntos, 3);
});

test('navegación y semántica tienen sus reglas y castigan la falta de estructura', () => {
  assert.equal(buscarRegla(puntuarNavegacion(paginaBuena()), 'NAV.menu_items').puntos, 10);
  assert.equal(buscarRegla(puntuarNavegacion(paginaMala()), 'NAV.menu_items').puntos, 3);

  // Orden evaluable con dos defectos → 3; sin <section>/<article> → no evaluable (6).
  assert.equal(buscarRegla(puntuarNavegacion(paginaMala()), 'NAV.orden').puntos, 3);
  const sinEstructura = paginaMala();
  sinEstructura.navegacion = {
    ...sinEstructura.navegacion,
    orden: { logico: false, evaluable: false, motivos: [] },
  };
  assert.equal(buscarRegla(puntuarNavegacion(sinEstructura), 'NAV.orden').puntos, 6);

  assert.equal(buscarRegla(puntuarSemantica(paginaBuena()), 'SEM.landmarks').puntos, 10);
  assert.equal(buscarRegla(puntuarSemantica(paginaMala()), 'SEM.landmarks').puntos, 3);
  assert.equal(buscarRegla(puntuarSemantica(paginaMala()), 'SEM.heading_falso').puntos, 3);
});

test('toda regla incluye id, criterio, valor, umbral y puntos', () => {
  const r = puntuar(paginaBuena());
  for (const [nombre, dimension] of Object.entries(r.dimensiones)) {
    assert.ok(Array.isArray(dimension.reglas) && dimension.reglas.length > 0, `${nombre} sin reglas`);
    for (const regla of dimension.reglas) {
      assert.equal(typeof regla.id, 'string');
      assert.equal(typeof regla.criterio, 'string');
      assert.ok(Object.hasOwn(regla, 'valor'), `${regla.id} sin valor`);
      assert.equal(typeof regla.umbral, 'string');
      assert.ok(Number.isFinite(regla.puntos), `${regla.id} sin puntos`);
    }
    // La nota de la dimensión debe salir de sus propias reglas.
    const promedio = dimension.reglas.reduce((a, b) => a + b.puntos, 0) / dimension.reglas.length;
    assert.equal(dimension.nota, Math.round(promedio * 10) / 10, `${nombre} no promedia sus reglas`);
  }
});

test('medidas vacías no revientan y siguen siendo auditables', () => {
  const r = puntuar({});
  assert.ok(Number.isFinite(r.nota_final));
  assert.ok(r.nota_final >= 1 && r.nota_final <= 10);
  assert.equal(Object.keys(r.dimensiones).length, 10);
});

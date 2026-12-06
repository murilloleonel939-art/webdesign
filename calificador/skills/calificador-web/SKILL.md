---
name: calificador-web
description: Analiza una o varias URLs y califica cada sitio web del 1 al 10 según criterios definidos. Úsala cuando el usuario entregue enlaces para evaluar o comparar páginas.
---

# Calificador web

Califica sitios de **escritorio** con dos piezas separadas:

1. **La herramienta mide** (`calificador/calificar.mjs`, determinista, sin modelos ni API keys, sin interpretación).
2. **Tú interpretas** leyendo `medidas.json` y la captura, y ajustando la nota medida con una razón citada.

Nunca puntúes de memoria ni leyendo el HTML a ojo, y nunca inventes una medida que la herramienta no haya producido.

## 1. Primero se corre la herramienta

Desde la raíz del proyecto:

```bash
node calificador/calificar.mjs <url> [url2 ...]
node calificador/calificar.mjs --json <url>     # solo JSON por stdout
```

Deja en `informes/calificador/`:

- `<slug>/captura-escritorio.png` — página completa a 1440px de ancho.
- `<slug>/medidas.json` — medidas + nota con la lista de reglas aplicadas (`id`, `criterio`, `valor`, `umbral`, `puntos`).
- `tabla.md` — comparativa de la corrida.

Si los pesos de `rubrica.json` no suman 100, el programa falla antes de medir. Si un sitio falla, aparece en la tabla como fallido y la corrida sale con código 1: no rellenes ese hueco a mano.

## 2. La rúbrica: 10 dimensiones, 10% cada una

Pesos en `calificador/rubrica.json` (editables sin tocar código). Nota final 1–10 con un decimal.

| # | id | Qué mide |
|---|---|---|
| 1 | `claridad` | Si en cinco segundos se entiende qué ofrece, para quién y con qué respaldo (H1, subtítulo, densidad del primer viewport, title). |
| 2 | `jerarquia` | Si el ojo tiene un orden: escala y peso tipográfico, cuántos elementos compiten arriba, si el CTA manda. |
| 3 | `estetica` | Paleta realmente usada, familias tipográficas, aire del primer viewport, variedad de radios y sombras, exceso de centrado. |
| 4 | `consistencia` | Alineación de bloques, resolución real de las imágenes, alt, ancho de columna. |
| 5 | `legibilidad` | Contraste WCAG, tamaño de letra, interlineado, caracteres y píxeles por línea. |
| 6 | `navegacion` | Menú principal, profundidad, títulos de sección, acceso a contacto, orden hero → contenido → prueba → contacto. |
| 7 | `semantica` | Landmarks HTML, `main` único, H1 único, saltos de nivel, alt, encabezados falsos. |
| 8 | `adaptabilidad` | Solo a 1440x900: desborde horizontal, elementos fuera del viewport, contenido recortado, columnas, solapamientos. |
| 9 | `confianza` | Teléfono, email, dirección, prueba social, aviso legal, redes, schema.org, caras del equipo. |
| 10 | `cta` | CTAs visibles y específicos, cantidad, formulario y fricción de campos. |

## 3. Ejemplos anclados (qué es un 3, un 6 y un 9)

Cada ejemplo nombra el campo de `medidas.json` que lo demuestra.

**1 · Claridad**
- **3** — `h1_count: 0` o `h1_palabras: 0` (H1 que solo envuelve un logo), `palabras_primer_viewport` < 20 o > 200, `title_palabras: 0`.
- **6** — H1 correcto y corto pero `hay_subtitulo_tras_h1.hay: false`; o H1 de 13–18 palabras; `title_palabras` 2 o 15.
- **9** — H1 único de 4–10 palabras, subtítulo inmediato, 40–120 palabras en los primeros 900px, title de 3–12 palabras.

**2 · Jerarquía**
- **3** — `escala.ratio_h1_cuerpo` < 2 (todo el texto al mismo tamaño) y `peso.diferencia` < 100; `competencia_primer_viewport.total` > 30 (muro de bloques); o un CTA que existe pero no destaca sobre el fondo.
- **6** — `ratio_h1_cuerpo` 2–2,4 o 5,1–7 sin separación por peso; `competencia.total` 21–30; CTA que destaca por fondo pero no por tamaño (o al revés); `cta_dominante: null` (no hay control con texto en el primer viewport: la regla no evalúa, la ausencia de CTA se paga en `cta`).
- **9** — H1 de 36px sobre cuerpo de 16px (`ratio_h1_cuerpo` ≈ 2,25–3), peso 700 sobre 400, 4–12 elementos compitiendo, un solo CTA que es el control más grande y con `contraste_fondo_vs_pagina` ≥ 3:1. Un titular ligero (peso 300) sí entra aquí si mide ≥2,5× el cuerpo: la separación viene del tamaño.

**3 · Estética**
- **3** — `colores.fondos_distintos` ≥ 9, `colores.textos_distintos` ≥ 7, `familias_tipograficas.cantidad` ≥ 4, `radios_y_sombras` ≥ 9, `aire.pct_aire` < 30% (todo lleno).
- **6** — 5–8 fondos, 4–6 colores de texto, 3 familias, 5–8 radios+sombras, aire 30–44%.
- **9** — ≤4 fondos y ≤3 colores de texto, 2 familias, ≤4 radios+sombras, aire 45–75%, menos del 25% del texto centrado.

**4 · Consistencia**
- **3** — `alineacion.valores_x_distintos` ≥ 7 (cada bloque arranca en un píxel), `imagenes.pct_ampliadas` > 25% (fotos pixeladas), ≥4 imágenes `sin_alt`, contenedor de 1400px sin margen.
- **6** — 4–6 bordes izquierdos distintos; hasta 25% de imágenes ampliadas; 1–3 sin alt; contenedor de 1250px.
- **9** — ≤3 bordes izquierdos distintos, 0 imágenes ampliadas, 0 sin alt, columna de 600–1200px con margen lateral ≥ 16px.

**5 · Legibilidad**
- **3** — `contraste_wcag.parrafo.ratio` < 4.5; `fuente_base_px` < 14; `line_height.ratio` < 1,2; `caracteres_por_linea.caracteres` 110 o 25; `longitud_linea_px` > 900.
- **6** — contraste 4.5–6,99; cuerpo 14–15px; interlineado 1,2–1,39; 30–44 o 76–90 caracteres por línea.
- **9** — contraste ≥ 7, cuerpo 16–19px, interlineado 1,4–1,8, 45–75 caracteres y 480–780px de línea.

**6 · Navegación**
- **3** — `items_menu: 0` (sin menú), `profundidad` ≥ 4, `pct_secciones_con_titulo` < 60%, sin enlace de contacto, `orden.evaluable: true` con dos o más defectos.
- **6** — 1–2 ítems de menú, 3 niveles de anidamiento, 60–89% de secciones con título, contacto solo fuera del menú, un solo defecto de orden, u `orden.evaluable: false` (página sin `<section>`/`<article>` con los que inferir la arquitectura).
- **9** — 3–8 ítems, ≤2 niveles, ≥90% de secciones con título, contacto en el menú, orden hero → contenido → prueba → contacto.

**7 · Semántica**
- **3** — `presencia` solo tiene 1 o 2 de `header/nav/main/footer`, `main_count: 0` o > 1, `h1_count` ≠ 1, `saltos.cantidad` ≥ 3, ≥4 imágenes sin alt, ≥3 títulos visuales sin etiqueta de heading.
- **6** — 3 landmarks, un `main`, un salto de nivel, 1–3 imágenes sin alt.
- **9** — los 4 landmarks, `main` único, H1 único, cero saltos, cero imágenes sin alt, cero encabezados falsos, ≥2 `section`/`article`.

**8 · Adaptabilidad (solo 1440x900)**
- **3** — `desborde_horizontal_px` > 8, ≥4 elementos del flujo normal fuera del viewport, ≥3 elementos que recortan contenido, `solapamientos` ≥ 3.
- **6** — desborde de 1–8px, 1–3 elementos fuera, 1–2 recortes, 5–6 columnas.
- **9** — desborde 0, ningún elemento fuera, ningún recorte, 2–4 columnas, sin solapamientos de texto.

**9 · Confianza**
- **3** — sin teléfono, email ni dirección; sin aviso legal; sin schema.org; sin caras.
- **6** — dos de los tres datos de contacto; testimonios sin verificar; 1 red social; JSON-LD sin tipo relevante.
- **9** — teléfono, email y dirección visibles; enlace de contacto; testimonios o `Review` en schema; aviso legal y privacidad; ≥2 redes; `LegalService`/`LocalBusiness`/`ProfessionalService`; ≥2 fotos de personas.

**10 · CTA**
- **3** — `ctas_primer_viewport: 0` con `total_ctas_pagina` 0 o 1, o solo genéricos ("Enviar", "Más info"), o ningún formulario.
- **6** — CTA visible pero genérico; formulario de 1 campo o de 11+; > 8 CTAs dispersos.
- **9** — CTA específico y visible sin scroll ("Solicitar primera consulta con el socio"), 2–8 CTAs en total, formulario de 3–7 campos.

## 4. Cómo se interpreta y se ajusta

1. Abre `medidas.json` y `captura-escritorio.png` **juntos**.
2. La herramienta ya da 10 notas medidas. Tú puedes corregirlas con una razón citada:
   - **El ajuste de cada dimensión está acotado a ±1,5 puntos.** Si crees que hace falta más, dilo explícitamente ("me salgo del tope porque…") y justifícalo con la captura.
   - **Cada ajuste necesita una razón comprobable**: un campo de `medidas.json` o algo visible en la captura. "Se ve moderno" no es una razón; "`parrafo_dominante.ancho_px` es 232, así que los 29 caracteres por línea no describen el cuerpo: +1,0 en Legibilidad" sí lo es.
   - **No ajustes lo que ya está bien medido.** Si el contraste es 21:1, no lo retoques porque el diseño "parezca" frío.
   - Si el dato es `indeterminado` o el bloque medido no representa la página, di qué viste y cuánto ajustas; si no puedes verificarlo con la captura, no ajustes.
3. Campos que suelen engañar:
   - `parrafo_dominante`: dice qué bloque se usó para tamaño, contraste y caracteres por línea. Si es una tarjeta estrecha, el número es correcto pero no mide el cuerpo.
   - `contraste_wcag.*.indeterminado: true`: hay una imagen detrás y el ratio no se puede calcular. No es un fallo.
   - `h1_texto` vacío con `h1_alt_imagen` presente: H1 que solo envuelve un logo.
   - `jerarquia.cta_dominante.es_mas_grande_que_otros_controles: null`: había un solo control, así que el tamaño no distingue nada.
   - `adaptabilidad`: se midió a 1440x900. Un desborde de 3px puede ser una barra de scroll interna, no un diseño roto. `elementos_fuera_excluidos` dice cuántos elementos se salen dentro de carruseles y menús fuera de lienzo: esos no cuentan como fallo.
   - `estetica.aire`: mide hueco alrededor del texto y de los controles; las fotos a sangre no cuentan como ocupación ni como aire.
   - `consistencia.imagenes.ampliadas`: cuenta solo imágenes de más de 2px reales; los píxeles de seguimiento y los marcadores de carga no son fotos pixeladas.

## 5. Formato de salida

Una tabla por corrida con las 10 notas, la nota final medida y la ajustada:

| Sitio | Clar. | Jer. | Est. | Cons. | Leg. | Nav. | Sem. | Adap. | Conf. | CTA | Nota final |
|---|---|---|---|---|---|---|---|---|---|---|---|
| https://ejemplo.com | 7,2 | 6,8 | 7,0 | 5,5 | 8,1 | 7,4 | 6,0 | 9,0 | 8,6 | 9,2 | **7,5 → 7,7** |

Después, **una línea de justificación por dimensión**, con el ajuste y su razón:

- **Claridad 7,2 → 8,0 (+0,8):** el H1 es solo el logo (`h1_texto` vacío, `h1_alt_imagen` "Logo de…"), pero el titular del hero cumple la función y el subtítulo está justo debajo.
- **Consistencia 5,5 → 5,5 (sin ajuste):** `imagenes.ampliadas` 6 de 8 y `alineacion.valores_x_distintos` 7; la captura lo confirma.
- **Adaptabilidad 9,0 → 9,0 (sin ajuste):** cero desborde a 1440x900 y tres columnas en el contenedor.

Cierra con la nota final ajustada y, si hay varias URLs, una frase comparando cuál gana y por qué. Enlaza siempre la captura y el `medidas.json` de cada sitio.

Si una URL no se pudo medir, aparece en la tabla como **fallida** con el error de la herramienta: no le inventes notas ni la compares con las demás.

## 6. Solo escritorio

Se mide y se califica únicamente a escritorio, a 1440x900. No existen otros anchos ni puntuaciones alternativas: no opines sobre lo que la herramienta no midió.

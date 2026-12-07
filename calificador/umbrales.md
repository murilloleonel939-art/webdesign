# Umbrales del calificador

Este archivo es la auditoría de **cada** umbral que usa `puntuar.mjs`. Se genera a
partir de las reglas reales del código (`node tools/calificador/tests/umbrales.test.mjs`
comprueba que no se queda desfasado): si un umbral cambia, cambia aquí.

## Regla de conducta

> **Ningún umbral se afloja para que un sitio concreto puntúe mejor.** Si la muestra
> saca notas bajas, eso es el dato, no un error a corregir. Un umbral solo se mueve
> con un principio que se pueda escribir, y el principio se escribe aquí.

Corolario: un umbral puede ser duro y aun así estar mal medido. Cuando la nota no
cuadra con lo que se ve, se arregla **la medida** (qué se cuenta), no la banda.

## Origen

| Valor | Significado |
|---|---|
| `estandar` | Sale de una norma o convención publicada (WCAG, HTML5, una fuente de tipografía). La fuente va al lado. |
| `criterio` | Decisión razonada de diseño, sin norma detrás. Se justifica con una frase. |
| `calibrado` | Se ajustó mirando la muestra de despachos. **Es el origen que hay que evitar**: queda marcado y con fecha de revisión. |

## Las cinco reglas revisadas (2026-12-06)

Un agente anterior había aflojado cinco bandas para que tres despachos reales no
sacaran 3. Revisadas una a una con la muestra delante:

| Regla | Antes | Ahora | Origen | Decisión |
|---|---|---|---|---|
| `JER.competencia` | 13–20 → 7; 21–30 → 5 | 13–20 → 6; >20 → 3 | `calibrado` | **Vuelve a la banda de principio.** El propio comentario del código decía que los tramos salían "de medir despachos reales". Los tramos 7 y 5 existían solo para no bajar de 6: 13–20 bloques ya obligan a ordenar veinte cosas antes de leer el titular. |
| `JER.cta_dominante` | sin control con texto → 6 ("no evaluable") | sin control con texto → 3 | `calibrado` | **Vuelve a la banda de principio.** El 6 de "no evaluable" daba barra libre a los héroes sin acción principal y era justo lo que aprovechaban dos de los tres despachos de la muestra. |
| `EST.aire` | 45–75% → 10 | igual | `criterio` | **Se queda.** La rejilla 24×15 solo marca texto y controles (las imágenes no ocupan), así que 45–75% de hueco es la banda donde un hero respira sin quedar vacío. No hay indicio de que se tocara para la muestra: los tres despachos caen en 55,3 / 60,6 / 68,3%, cualquier banda razonable los contiene. |
| `CON.alineacion` | ≤3 → 10; 4–6 → 6; ≥7 → 3 | igual | `criterio` | **Se queda.** ≤3 bordes izquierdos = un contenedor más una excepción a sangre; 4–6 = una segunda rejilla; ≥7 = no hay rejilla. La muestra sigue repartida (4, 8 y 19 bordes), así que la banda no está hecha a su medida. |
| `ADA.fuera_viewport` | 0 → 10; 1–3 → 6; ≥4 → 3 | igual | `criterio` | **Se queda.** La medida ya excluye lo posicionado y lo que recortan los carruseles, así que lo que queda es flujo normal: 1–3 elementos es un defecto puntual (una tabla ancha, un iframe), no una maquetación rota. Los tres despachos están en 0: la regla no se toca para la muestra porque no los afecta. |

### Por qué no se arregló la medida de `JER.competencia`

En la muestra, el conteo de "elementos que compiten" incluye el menú (medido el
2026-12-06: en Garrigues 10 de los 14 bloques de texto del primer viewport son
nav/header; en Perez-Llorca 10 de 20; en Slaughter and May 5 de 13). La tentación es
excluir el menú del conteo para poder apretar la banda. No se hizo en esta tanda
porque cambiar la medida y el umbral a la vez hace imposible atribuir la diferencia
de notas al cierre del banner, que es lo que se estaba evaluando. Queda anotado como
trabajo pendiente y como la razón por la que la banda admite 4–12 y no menos.

## Tabla completa de reglas

Nota final = media ponderada de las 10 dimensiones (10% cada una por defecto,
configurable en `rubrica.json`). La nota de cada dimensión es el promedio simple de
sus reglas.

| Regla | Qué mide | Umbrales y puntos | Origen |
|---|---|---|---|
| `CLR.h1` | H1 único y conciso | único con texto y ≤12 palabras → 10; único y >12 palabras → 7; único sin texto (solo logo), sin H1 o varios H1 → 3 | `criterio` |
| `CLR.subtitulo` | Bloque de texto (párrafo/encabezado) inmediatamente tras el H1 | hay ≥3 palabras en los 2 elementos siguientes → 10; no → 3 | `criterio` |
| `CLR.densidad` | Palabras visibles en los primeros 900px | 40–120 → 10; 20–39 o 121–200 → 6; <20 o >200 → 3 | `criterio` |
| `CLR.title` | Palabras del <title> | 3–12 → 10; 1–2 o 13–20 → 6; 0 o >20 → 3 | `criterio` |
| `CLR.equilibrio` | Ratio área de texto / área de imagen (primer viewport) | sin imágenes → 6 (no evaluable); 0.3–2 → 10; 0.1–0.29 o 2.01–4 → 6; resto → 3 | `criterio` |
| `JER.escala` | Ratio de tamaño H1 / cuerpo del texto | 2.5–5 → 10; 2–2.49 o 5.01–7 → 6; <2 o >7 → 3 (sin H1 → 3) | `estandar` · escala modular: H1 ≈ 3× el cuerpo (Bringhurst, *The Elements of Typographic Style*) |
| `JER.peso` | Diferencia de peso tipográfico entre H1 y cuerpo (con el tamaño como respaldo) | ≥300 (p. ej. 700 sobre 400) → 10; 100–299 → 8; <100 pero H1 ≥2.5× el cuerpo → 7; resto → 3 | `estandar` · contraste de peso 400→700 en la jerarquía titular/cuerpo |
| `JER.competencia` | Elementos que compiten en el primer viewport (bloques de texto + botones) | 4–12 → 10; 13–20 → 6; <4 → 6 (poco contenido para juzgar); >20 → 3 | `calibrado` |
| `JER.cta_dominante` | El CTA principal es el control más grande y destaca sobre el fondo del primer viewport | más grande y con contraste de fondo ≥3:1 → 10; solo una de las dos → 6; ninguna o sin control con texto en el primer viewport → 3 | `calibrado` |
| `EST.colores_fondo` | Colores de fondo distintos realmente usados (deduplicados) | 2–4 → 10; 1 → 3; 5–8 → 6; ≥9 → 3 | `criterio` |
| `EST.colores_texto` | Colores de texto distintos realmente usados (deduplicados) | 1–3 → 10; 4–6 → 6; ≥7 → 3; un solo color idéntico al fondo → 3 | `criterio` |
| `EST.paleta` | Paleta deliberada: fondos 2–4, textos 1–3 y un acento propio | 2–4 fondos y 1–3 textos y acento → 10; sin acento → 6; todo de un color → 2; resto → 3 | `criterio` |
| `EST.acento` | Color de acento distinto del fondo y del texto, usado en la llamada a la acción | acento en la CTA → 10; acento que no toca la CTA → 6; sin acento → 3 | `criterio` |
| `EST.contraste` | Contraste texto/fondo del bloque dominante (WCAG AA = 4.5:1) | ≥4.5:1 → 10; 3–4.5 → 4; <3 → 2 (sin medir o indeterminado → 6) | `estandar` · WCAG 2.1 AA, contraste mínimo 4.5:1 para texto normal |
| `EST.imagen` | Imagen a escala: la foto más grande del primer viewport, en % del ancho | ≥50% del ancho → 10; 25–50% → 6; menos o sin imagen → 3 | `criterio` |
| `EST.familias` | Familias tipográficas distintas en uso | 2 → 10; 1 → 6; 3 → 7; ≥4 → 3 | `estandar` · máximo 2 familias en uso (Bringhurst; guías de identidad corporativa) |
| `EST.radios_sombras` | Valores distintos de border-radius + box-shadow | ≤4 → 10; 5–8 → 6; ≥9 → 3 | `criterio` |
| `EST.aire` | Proporción de aire en el primer viewport (rejilla 24x15) | 45–75% libre → 10; 30–44% u 76–88% → 6; <30% o >88% → 3 | `criterio` |
| `EST.centrados` | % de bloques de texto centrados (2 primeros viewports) | ≤25% → 10; 25.1–50% → 6; >50% → 3 | `criterio` |
| `CON.alineacion` | Bordes izquierdos distintos de los bloques principales | ≤3 valores X → 10; 4–6 → 6; ≥7 → 3 (menos de 3 bloques → 6, no evaluable) | `criterio` |
| `CON.resolucion` | Imágenes ampliadas por encima de sus píxeles reales (naturalWidth < clientWidth × dpr) | 0% → 10; hasta 25% → 6; >25% → 3 (sin imágenes medibles → 6) | `estandar` · píxeles reales: naturalWidth < clientWidth × dpr = imagen ampliada |
| `CON.alt` | Imágenes sin atributo alt | 0 → 10; 1–3 → 6; ≥4 → 3 | `estandar` · WCAG 2.2 · 1.1.1 Contenido no textual |
| `CON.contenedor` | Ancho del contenedor principal y margen lateral | 600–1200px y margen ≥16px → 10; uno de los dos → 6; resto → 3 | `criterio` |
| `LEG.contraste` | Contraste WCAG texto/fondo del párrafo dominante | ≥7 → 10; 4.5–6.99 → 7; <4.5 → 3; fondo con imagen (indeterminado) → 6 | `estandar` · WCAG 2.2 · 1.4.3 AA (4.5:1) y AAA (7:1) |
| `LEG.fuente_base` | Tamaño de letra del párrafo dominante (px) | 16–19 → 10; 14–15.99 o 19.01–21 → 6; <14 o >21 → 3 | `criterio` |
| `LEG.line_height` | Interlineado computado del párrafo dominante (line-height / font-size) | 1.4–1.8 → 10; 1.2–1.39 o 1.81–2 → 6; resto → 3; "normal" → 6 | `estandar` · WCAG 2.2 · 1.4.12 Text Spacing (altura de línea 1.5×) |
| `LEG.caracteres_por_linea` | Caracteres por línea del párrafo dominante | 45–75 → 10; 30–44 o 76–90 → 6; <30 o >90 → 3 (y sin párrafo → 3) | `estandar` · 45–75 caracteres por línea (Bringhurst; Butterick, *Practical Typography*) |
| `LEG.longitud_px` | Longitud de línea en píxeles (ancho de contenido del párrafo dominante) | 480–780px → 10; 400–479px u 781–900px → 6; resto → 3 | `criterio` |
| `NAV.menu_items` | Ítems del menú principal | 3–8 → 10; 1–2 o 9–12 → 6; 0 o >12 → 3 | `estandar` · 7±2 ítems en el menú principal (Miller) y coste de decisión (Hick) |
| `NAV.semantica` | Existe <nav> visible con enlaces | <nav> con ≥3 enlaces → 10; <nav> con menos → 6; sin <nav> → 3 | `estandar` · elemento <nav> como landmark de navegación (HTML5 / ARIA) |
| `NAV.profundidad` | Niveles de anidamiento del menú (ul/ol dentro de ul/ol) | ≤2 niveles → 10; 3 → 6; ≥4 → 3; sin menú → 6 (no evaluable) | `criterio` |
| `NAV.secciones_titulo` | % de secciones con título | ≥90% → 10; 60–89% → 6; <60% → 3 (sin secciones → 6) | `criterio` |
| `NAV.enlace_contacto` | Enlace a contacto (en el menú o en cualquier punto de la página) | en el menú → 10; solo fuera del menú → 6; ninguno → 3 | `criterio` |
| `NAV.orden` | Orden de secciones: hero → contenido → prueba → contacto | orden lógico → 10; un solo defecto → 6; dos o más → 3; sin <section>/<article> para inferir la estructura → 6 (no evaluable) | `criterio` |
| `SEM.landmarks` | Landmarks presentes: header, nav, main, footer | los 4 → 10; 3 → 6; ≤2 → 3 | `estandar` · landmarks header/nav/main/footer (HTML5 / ARIA) |
| `SEM.secciones` | <section> + <article> visibles | ≥2 → 10; 1 → 6; 0 → 3 | `estandar` · section/article para estructurar contenido (HTML5) |
| `SEM.main_unico` | Número de <main> | 1 → 10; 0 → 6; >1 → 3 | `estandar` · un solo <main> por documento (HTML5) |
| `SEM.h1_unico` | H1 único en el HTML (visibles y ocultos) | 1 → 10; 0 o >1 → 3 | `estandar` · un H1 por página (convención accesible; HTML5 permite varios) |
| `SEM.h1_oculto` | H1 ocultos (display:none, visibility:hidden, tamaño 0 o aria-hidden) | 0 ocultos → 10; 1 → 4; ≥2 → 3 | `criterio` |
| `SEM.saltos_heading` | Saltos de nivel en los encabezados (ej. h2→h4) | 0 → 10; 1–2 → 6; ≥3 → 3 | `estandar` · WCAG 2.2 · 1.3.1 / técnica H42: no saltar niveles de encabezado |
| `SEM.alt` | Imágenes sin atributo alt | 0 → 10; 1–3 → 6; ≥4 → 3 | `estandar` · WCAG 2.2 · 1.1.1 Contenido no textual |
| `SEM.heading_falso` | Encabezados visuales sin etiqueta de heading + headings usados como párrafo | 0 → 10; 1–2 → 6; ≥3 → 3 | `criterio` |
| `ADA.desborde` | Desborde horizontal del documento (scrollWidth − clientWidth) a 1440x900 | 0 px → 10; 1–8 px → 6; >8 px → 3 | `criterio` |
| `ADA.fuera_viewport` | Elementos cuyo borde derecho excede el ancho del viewport | 0 → 10; 1–3 → 6; ≥4 → 3 | `criterio` |
| `ADA.contenido_oculto` | Elementos con scrollWidth > clientWidth que recortan contenido | 0 → 10; 1–2 → 6; ≥3 → 3 | `criterio` |
| `ADA.columnas` | Columnas del contenedor principal (máximo por fila) | 2–4 columnas → 10; 5–6 → 6; 1 o ≥7 → 3 | `criterio` |
| `ADA.solapamientos` | Pares de hermanos con texto que se solapan >4px en ambos ejes | 0 → 10; 1–2 → 6; ≥3 → 3 | `criterio` |
| `CFZ.contacto` | Teléfono + email + dirección visibles | 3 → 10; 2 → 7; 1 → 4; 0 → 2 | `criterio` |
| `CFZ.enlace_contacto` | Enlace visible de contacto | hay → 10; no → 3 | `criterio` |
| `CFZ.testimonios` | Testimonios / reseñas / schema Review | hay → 10; no → 4 | `criterio` |
| `CFZ.aviso_legal` | Enlace a aviso legal o política de privacidad | hay → 10; no → 4 | `criterio` |
| `CFZ.redes` | Dominios sociales enlazados | ≥2 → 10; 1 → 7; 0 → 4 | `criterio` |
| `CFZ.schema_org` | JSON-LD con tipo relevante (LegalService, LocalBusiness, ProfessionalService, Organization) | tipo relevante → 10; JSON-LD de otro tipo → 6; sin JSON-LD → 3 | `estandar` · vocabulario schema.org y tipos válidos para negocio local |
| `CFZ.personas` | Imágenes de personas (equipo/abogados) | ≥2 → 10; 1 → 6; 0 → 3 | `criterio` |
| `CTA.viewport` | CTAs visibles en el primer viewport | ≥1 en primer viewport → 10; solo tras scroll → 5; ninguno → 2 | `criterio` |
| `CTA.especifico` | Texto del CTA específico (no "enviar", "más info", "contacto") | específico → 10; solo genéricos → 4; sin CTAs → 2 | `criterio` |
| `CTA.total` | CTAs totales en la página | 2–8 → 10; 1 → 5; 0 → 2; >8 → 6 (dispersión) | `criterio` |
| `CTA.formularios` | Formularios en la página | ≥1 formulario con ≥2 campos → 10; ≥1 con 1 campo → 7; sin formularios → 3 | `criterio` |
| `CTA.campos_formulario` | Campos del primer formulario | 3–7 → 10; 2 u 8–10 → 6; 1 o >10 → 3; sin formulario → 3 | `criterio` |

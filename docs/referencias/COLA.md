# Cola de extracción de referencias (T-042)

Un subagente haiku (`testypruebas` → claude-haiku-5-5) por URL, de uno en uno.
Cada uno deja `docs/referencias/<slug>.json` y una línea en `docs/referencias/INDICE.md`.
Estado: `pendiente` → `hecho` / `fallo (motivo)`. Lo actualiza el Arquitecto.

| # | slug | URL | Estado |
|---|------|-----|--------|
| 01 | farmhub | https://farmhub-agriculture-farming-react-js-template-v1.21st.app/ | hecho + relleno medido (navegacion, secciones, vídeo y filtro verificados); `porQueFunciona` escrito y fusionado (13 secciones, 01-dec), con dos notas pendientes en «Pasada de juicio» |
| 02 | bakery | https://bakery-website-template-for-codex-free-html-bakery-v1.21st.app/ | hecho + relleno; `porQueFunciona` escrito y fusionado (01-dec) |
| 03 | photo-album-scroll | https://kedhar-components.pages.dev/#photo-album-scroll-template | hecho + relleno (queNosFalta corregido) |
| 04 | overstory-studio | https://kedhar-components.pages.dev/#overstory-studio-landing/autumn | hecho + relleno |
| 05 | heat-fitness | https://heat-fitness-template.vercel.app/ | hecho + relleno |
| 06 | glass-portfolio | https://glass-portfolio-v1.21st.app/ | hecho + relleno (medida) |
| 07 | folder-tab-portfolio | https://kedhar-components.pages.dev/#folder-tab-portfolio-template | hecho + relleno |
| 08 | leadflow-ai | https://leadflow-ai-v1.21st.app/ | hecho + relleno |
| 09 | v0-ecommerce-hero | https://v0-ecommerce-hero-section-myp89k.vercel.app/ | hecho + relleno (ojo: muchos defectos; imágenes de relleno) |
| 10 | onward-summit | https://kedhar-components.pages.dev/#onward-summit-template | hecho + relleno |
| 11 | craft-beer | https://craft-beer-product-landing-page-template-v2.21st.app/ | hecho + relleno (GSAP era JS propio: corregido) |
| 12 | clandestine-beauty | https://clandestine-beauty-salon-landing-page.netlify.app/ | hecho + relleno |
| 13 | coquette-desktop | https://kedhar-components.pages.dev/#coquette-desktop-portfolio | hecho + relleno (dock medido a fondo) |
| 14 | teal-treasury | https://kedhar-components.pages.dev/#teal-treasury-landing | hecho + relleno |
| 15 | veltro | https://getastrothemes.com/demo/veltro/ | bloqueada (la demo prohíbe acceso automatizado; solo con capturas del operador) |
| 16 | folio-topaz | https://folio-topaz-delta.vercel.app/ | hecho + relleno medido (medios, interaccion, navegacion, secciones); `porQueFunciona` escrito y fusionado (01-dec) |
| 17 | art-gallery | https://art-gallery-website-template-for-cursor-free-html--v1.21st.app/ | hecho + completo (21 claves, 11 secciones medidas); vídeo 0; `porQueFunciona` escrito y fusionado (01-dec) |
| 18 | longhand-notes | https://kedhar-components.pages.dev/#longhand-notes-landing/fountain | hecho (21 claves, 10 secciones); sin fotos ni vídeo (75 SVG); no medido: escritura automática del editor, estimador de precio y qué sustituye reduced-motion |
| 19 | maroon-fintech | https://kedhar-components.pages.dev/#maroon-fintech-landing/custom | hecho (21 claves, 6 secciones); 0 fotos/vídeo (30 SVG); reduced-motion medido; CTA principal roto |
| 20 | ink-orbit | https://kedhar-components.pages.dev/#ink-orbit-saas-template/custom | hecho (21 claves, 8 secciones); 0 fotos/vídeo (90 SVG + canvas); reduced-motion medido (canvas no para); 3 botones de compra muertos |
| 21 | startup-design-studio | https://startup-design-studio-landing-page-v1.21st.app/ | hecho (21 claves, 9 secciones); 15 fotos, 0 vídeo; reduced-motion ejemplar; todos los CTA son mailto |
| 22 | modeling-agency | https://modeling-agency-website-template-for-claude-code-f-v1.21st.app/ | hecho (21 claves, 12 secciones); 25 fotos, 0 vídeo; reduced-motion ejemplar; formulario falso |
| 23 | crosby | https://es.squarespace.com/plantillas/crosby-fluid-demo-es | hecho (21 claves, 8 secciones; medida https://crosby-fluid-demo-es.squarespace.com/); 10 fotos + 2 GIF, 0 vídeo; NO respeta reduced-motion; «Leer más» da 404 |
| 24 | oranssi | https://es.squarespace.com/plantillas/oranssi-fluid-demo-es | hecho (21 claves, 10 secciones; medida https://oranssi-fluid-demo-es.squarespace.com/); 19 fotos, 3 carruseles sin autoplay, 0 animaciones; CTA href="#" |
| 25 | clove | https://es.squarespace.com/plantillas/clove-fluid-demo-es | hecho (21 claves, 11 secciones; medida https://clove-fluid-demo-es.squarespace.com/); 36 fotos (17 teselas de mapa), 0 vídeo, 0 animaciones; sin h1 y sin formulario |
| 26 | bennie | https://es.squarespace.com/plantillas/bennie-fluid-demo-es | hecho al 3er intento (21 claves, 8 secciones; medida https://bennie-fluid-demo-es.squarespace.com/); los 2 primeros fallos fueron capturas >8000 px. Sin medir: hover, envío válido (captcha), cierre del desplegable, newsletter |
| 27 | radian | https://es.squarespace.com/plantillas/radian-fluid-demo-es | hecho al 3er intento (21 claves, 10 secciones, 0 «no medido»); 1er intento en contenedor equivocado, 2º perdió el entorno a mitad. Sin animaciones al hacer scroll, 0 h1, 2.040 KB (1.441 JS) |
| 28 | bloom | https://es.squarespace.com/plantillas/bloom-fluid-demo-es | hecho (21 claves, 9 secciones, 0 «no medido»); 9 fotos, 0 vídeo, 0 carruseles, 0 animaciones en reposo; 2 H1 iguales y contraste 2,01:1 sobre foto |
| 29 | gilden | https://es.squarespace.com/plantillas/gilden-fluid-demo-es | hecho (21 claves, 6 secciones, 0 «no medido»); 0 fotos de fondo, 0 animaciones CSS, carrusel JS con autoplay 2.910–3.145 ms que no para con reduced-motion; 3 H1 y ningún CTA |
| 30 | emmeline | https://es.squarespace.com/plantillas/emmeline-fluid-demo-es | hecho (21 claves, 10 secciones, 15 defectos, 0 huecos); menú móvil abre en 0,4 s (el 1er intento pulsaba el botón duplicado de 0×0); sin Escape ni aria-expanded |
| 31 | looped | https://es.squarespace.com/plantillas/looped-fluid-demo-es | **hecha (30-nov, 4º intento)** |
| 32 | nolan | https://es.squarespace.com/plantillas/nolan-fluid-demo-es | **hecha (30-nov, 2º intento)** |
| 33 | socialwelfare | https://demoxml.com/html/socialwelfare/?storefront=envato-elements | **hecha (30-nov)**: 47.550 B, 13 secciones, 17 defectos; el header lleva class="sticky" pero computa relative y **no se pega**; 2 carruseles de ~6.070 ms; 4 contadores que suben en 4,9 s; Google Fonts pedidas por http:// desde https → 0 KB, Lora/Lato/Montserrat **no cargan** |
| 34 | bunas | https://theme-coderstation.com/bunas/?storefront=envato-elements | **hecha (30-nov)**: 38.346 B, 11 secciones, 19 defectos; nav **fixed de verdad** transparente→blanca entre 34 y 36 px con `transition-duration: 0s`; fuentes por https **sí cargan**; WOW.js con 0 `.wow`; 57 de 96 enlaces `href="#"` |
| 35 | kyata | https://htmlbeans.com/html/kyata-multipurpose/homepage.html | **hecha (30-nov)**: 21.702 B, 11 secciones, 18 defectos; 3 H1 de 72 px, nav fija a 10 px con fondo transparente siempre, 95 @keyframes y solo 1 usado, carrusel de ~4.000 ms reales |
| 36 | drivepro | https://demoxml.com/html/drivepro/ | **hecha (30-nov)**: 20.391 B, 6 secciones, 19 defectos; 0 H1 y 0 H2, nav static sin umbral, 0 animaciones en toda la página, parallax por attachment fixed en 1 bloque |
| 37 | seapearl | https://seapearl.pixcelsthemes.com/ | **hecha (30-nov)**: 17.553 B, 11 secciones, 15 defectos; 12 H1 y 57 H2, nav que se oculta a 120-130 px y vuelve al subir, serif 89 px + Poppins 16/30 |
| 38 | cleanu | https://validthemes.net/site-template/landing-page/cleanu/?storefront=envato-elements | **terminada** |
| 39 | nivia | https://nivia-nextjs.vercel.app/?storefront=envato-elements | **terminada** |
| 40 | educampus | https://demoxml.com/html/educampus/ | **terminada** |
| 41 | kodra | https://demoxml.com/html/kodra/ | **terminada** |
| 42 | ekobyte | https://themeearth.com/tf/html/ekobyte/ | **terminada** |
| 43 | nimis | https://demoxml.com/html/nimis/ | **terminada** |
| 44 | visahub | https://unifato.com/visahub/ | **hecha (01-dec)**: 29.427 B, 21 claves en orden, 10 secciones, 16 defectos, 14 huecos del generador, 0 «no medido»; primer sitio sin jQuery (Astro + Tailwind 4 + Swiper + Preline); **13 pares de contraste y 0 suspenden**; Poppins carga pero **Public Sans no se pide** y cae a la sans del sistema; 54 iconos en data URI y **0 vacíos** (contraste con los 118 enlaces-caja de la 43); navbar fixed 113 px con umbral 100/98 px sin ocultarse; cortina móvil que **sí cierra con Escape y con `aria-expanded` correcto**; 8 @keyframes y **0 usados**; **un clic mueve dos carruseles**; 9 de 20 imágenes sin `alt` |
| 45 | arctit | https://arctit-shreethemes.netlify.app/ | **hecha (01-dec)**: 42.003 B, 21 claves en orden, 10 secciones, 20 defectos, 12 carencias propias y 0 «no medido»; primera ficha del lote con **scroll virtual** (OverlayScrollbars sobre `#dsn-scrollbar` con `translate3d`, `window.scrollY` siempre 0, documento de 900 px y límite de 7.958 px para 8.858 de contenido, rueda 1:1 y `scrollTo` que no mueve nada), que en móvil vuelve a ser nativo (14.331 px); **Oswald declarada en 7 números de 18 px y NO cargada** (1.701,28 px, idéntica al genérico) frente a Poppins en 912 elementos; **27 de 57 enlaces son anclas `#`**, 40 imágenes con `alt` vacío, 1 imagen en 404, lorem ipsum repetido, 0 meta description y 0 canonical; cabecera fixed de 75 px con `nav-bg` a 102/100 px y fondo `rgba(255,255,255,0.45)` que **nunca llega a opaco** porque `body:not(.v-dark) .site-header` gana por orden de aparición; **12 pares de contraste medidos y solo suspende el enlace del menú** (2,78 sobre blanco y 1,42 sobre el héroe oscuro ya compuesto); **3 Swipers con `autoplayDelay` 3.000 y `autoplayEnabled false`** (60 muestras sin un solo cambio) y **un clic en «next» mueve dos carruseles a la vez**; 2 `@keyframes` y `getAnimations()` en reposo igual a 2; 0 formularios, 0 inputs, 0 filtros y 0 controles con estado |

## Nota de método (obligatoria desde la ficha 08)

`scripts/captura-web.mjs` con `CAPTURA_MOVIMIENTO_REDUCIDO=1` deja en blanco lo que queda
bajo el pliegue cuando los reveals son por JS (no CSS), porque el script no hace scroll.
Toda ficha debe comprobar sus capturas y, si salen en blanco, hacer además capturas propias
con scroll (`scroll-*.png`) antes de describir la página. No se describe de memoria.

## Orden y objetivo (corregido por el operador)

Se procesan **todas** las fichas **en el orden original de la cola** (01→45). No se adelantan
unas sobre otras: los clientes no son negocios locales y no hay que sesgar la muestra.

Con las fichas terminadas se hacen tres cosas, no una:
1. **Combinar** rasgos de varias páginas para producir estilos nuevos (no copiar una página).
2. **Mejorar nuestras bibliotecas**: `design-intelligence.json` y las direcciones de arte.
3. **Corregir los defectos** que traen las referencias en vez de heredarlos (ya vistos: fuentes
   declaradas y no servidas, contenido que solo existe con JS, ausencia de escala tipográfica
   y de rejilla medible en algunas).

## Criterio del operador para la síntesis (29-nov)

Toda página hace **las cuatro cosas a la vez**: informar, captar clientes, mostrar lo que hace
y vender. No se clasifica por tipo de negocio ni por una función única: las plantillas se
distinguen por **estilo** y por **qué peso da cada una a esas cuatro cosas**. La foto adapta la
plantilla al negocio (celulares, zapatos, ollas o macetas usan el mismo esqueleto).

Y toda página debe ser **llamativa, con textos que enganchen**: titular con gancho y llamada a
la acción clara en cada bloque. De cada ficha se extrae también **cómo escribe** (titulares,
CTA, prueba social), no solo cómo se ve.
| 12→45 | — | — | 16 claves desde la 12: se añaden `funcion` (peso de informar/captar/mostrar/vender) y `textos` (gancho del titular, CTA, prueba social, cierre). A las 01–11 se les completa en la síntesis. |

## Campos nuevos desde la ficha 17 (y relleno posterior de las 01–16)

Un PNG no muestra movimiento. Estas tres claves se añaden a las fichas y se rellenan leyendo el
CSS y el código de animación servidos (no mirando la captura), con valores medidos:

- `medios`: vídeo (cuántos, autoplay, bucle, silenciado, póster, de dónde viene) e imágenes
  (cuántas por sección, a sangre o dentro de la caja, proporción, si hay máscara o degradado).
- `interaccion`: carruseles (diapositivas, autoplay, intervalo, arrastre, flechas, puntos),
  pestañas, acordeones, ampliación de fotos, barras fijas, contadores.
- `movimiento` ampliado: por cada efecto → qué lo dispara, duración, curva, retardo entre
  elementos, qué propiedad anima, y si respeta `prefers-reduced-motion`.

Estado: `medios`, `interaccion` y `movimiento` ya están rellenas de valores medidos en las 01–16.
El número de claves no es uniforme: 18 en las 01–09, 19 en la 11, 20 en la 10, 13, 14 y 16, y 22 en
la 12 (que añade `medido` e `inventarioTecnico`); el esquema de 21 claves es de la 17 a la 45.

## Método de análisis (corregido por el operador, 29-nov) — sustituye al de «captura y mira»

La captura es la **última** evidencia, no la primera. Cada página se analiza en tres pasadas:

1. **Recorrido en vivo, sección por sección.** Abrir la página en Chromium por CDP, bajar
   despacio tramo a tramo y, en cada sección, anotar **qué pasa**: qué entra y cómo, qué se mueve
   solo, si hay vídeo y cómo arranca, si hay carrusel y cómo avanza, qué responde al ratón o al
   scroll, qué se queda fijo. Se toman 3 fotogramas por sección con ~300 ms entre ellos cuando
   algo se mueve, para comprobar el movimiento en lugar de suponerlo.
2. **Inventario técnico.** Vídeos, imágenes, animaciones (`getAnimations()`, `@keyframes`,
   transiciones), librerías, interacciones, `prefers-reduced-motion`. Con valores medidos.
3. **Análisis de diseñador.** Con lo anterior delante: por qué funciona cada sección, qué
   jerarquía usa, cómo escribe para captar, qué elementos son receta reutilizable y qué defectos
   hay que no copiar.

Nueva clave `secciones` (lista ordenada), una entrada por sección:
`{ nombre, alturaPx, fondo, contenido, medios, comportamiento, interaccion, textos, porQueFunciona }`.

Nueva clave `navegacion` (el menú se analiza aparte, es lo primero que se ve y lo que más se usa):
`{ posicion: "estatico | sticky | fixed | se oculta al bajar y vuelve al subir",
   alCargar: "cómo entra", alDeslizar: "qué cambia al bajar (fondo, altura, sombra, blur, logo, color) y a partir de cuántos px",
   seccionActiva: "si marca la sección en la que estás y cómo", hover: "qué hace cada enlace",
   movil: "hamburguesa, cómo se abre (cortina, panel lateral, pantalla completa), animación y duración",
   cta: "si lleva botón propio y cómo destaca", alturaPx, fondo, ancho: "a sangre | en caja | flotante" }`.
Se mide bajando por tramos (0, 100, 600 px, mitad, final) y subiendo después, comparando la barra
en cada punto; y en 390 px abriendo y cerrando el menú móvil con clic físico.

## Regla de máquina (operador, 29-nov) — obligatoria en toda orden

- **Una sola ficha por subagente**, de una en una. Nada de lotes de tres.
- **Un solo navegador para toda la sesión**: el compartido de `scripts/navegador.mjs` en
  `127.0.0.1:9222`. El subagente abre **solo su pestaña** y cierra **solo su pestaña**.
- Al terminar, el subagente comprueba que **no queda ninguna pestaña suya** y pega la salida.
  **Ya no mata navegadores**: matar el compartido tumba el de todos (comprobado el 30-nov).
- Si un script se queda colgado, se cierra su pestaña antes de seguir.

> **Derogado el 30-nov por la caída del contenedor.** Estas dos reglas anteriores decían «perfil
> en `/tmp/ref-<slug>-perfil`, mata tu Chromium al terminar, borra tu perfil, y toda orden acaba
> con `matar-chrome.mjs` cuya última línea debe decir `quedan 0`». **Eso ya no se hace y está
> prohibido**: es justo lo que dejó ~10.000 zombis y bloqueó el contenedor. Lo que sustituye a
> esas reglas es la sección «Navegador compartido (30-nov)», al final de este documento.

## Limpieza de navegadores (sustituido el 30-nov — ver «Navegador compartido»)

- `scripts/matar-chrome.mjs` **solo se usa a mano en emergencias**. Ya no lo llama ningún script
  del camino normal: antes lo invocaba `captura-web.mjs` y mataba el navegador de todos.
- `scripts/captura-web.mjs` ya **no lanza ni mata nada**: se conecta al 9222 y, si no responde,
  levanta el compartido con `navegador.mjs start`.
- Una ficha se da por terminada comprobando que **el navegador compartido sigue vivo** y que no
  ha crecido el número de zombis, no matándolo.

## Reparto de trabajo (decidido tras el relleno de la 02)

- **Medición en vivo (con navegador): haiku**, una ficha por subagente. Rellena todo lo medible.
- **Juicio de diseñador (`porQueFunciona` por sección, qué es receta y qué es defecto): NO lo
  hace haiku.** En la 02 dejó 0 de 12 secciones con juicio. Se hace en una pasada aparte, SIN
  navegador, por un modelo más fuerte que lee la ficha y las capturas ya hechas. Así no se abre
  Chromium dos veces y el juicio lo pone quien sabe juzgar.

## Hover en Chromium headless: NO se puede medir en vivo (comprobado en 05, 06 y 07)

`matchMedia('(hover:hover)')` devuelve `false` y **`Emulation.setEmulatedMedia` no lo cambia** (probado
en tres fichas). Decisión: no se pierden intentos en esto. El hover se lee de la regla CSS declarada y
se anota como **«declarado, no confirmado en vivo»**. Todo lo que sea clic, scroll, cambio de estado o
animación sí se mide en vivo: eso funciona.

### Pendientes de relleno (a 01-dec)
- **01–45**: todas hechas y medidas; la única que no existe como fichero es la **15**.
- **15 veltro**: bloqueada por la propia demo (prohíbe acceso automatizado). Solo con capturas del operador.

### Pasada de juicio `porQueFunciona` (sin navegador, la hace un modelo más fuerte)
- **Formato**: un postor por tanda de cinco fichas, ruta `pateway1` / `claude-opus-5-5`, sin
  navegador. Lee la ficha entera y escribe un fichero NUEVO en `/tmp/porque/tanda-N.json`: el `slug`
  de cada ficha como clave y un array de cadenas, en el mismo número y orden que `secciones`, de 150
  a 400 caracteres cada una, apoyadas sólo en lo ya medido en la ficha.
- **Hecho y cerrado el 01-dec**: las **44 fichas, 422 secciones, 422 con juicio y 0 huecos**. Se
  escribieron en nueve tandas (`/tmp/porque/tanda-1.json` … `tanda-9.json`, 412 cadenas) y se
  fusionaron en los `ref-*.json` en cuatro lotes (A: 06–14 y 16; B: 17–26; C: 27–36; D: 37–44).
- **Cómo se fusionó**: sustitución textual del i-ésimo `"porQueFunciona": ""` de cada fichero, sin
  reserializar, con comprobación de reversibilidad y de que el resto del objeto no cambia. Nunca con
  `edit` sobre el JSON. Los modos de fichero se conservan.
- **Nivelación de estilo, cerrada el 01-dec**: las **245 cadenas de las fichas 01–26** llevan
  `Receta:` al final y **154 de ellas `Defecto:`** (las demás no tienen defecto en el texto y no se
  inventa). Empiezan por sujeto: los 91 arranques que iban con cifra se han reescrito («La cabecera
  mide 105 px…»). Se conservan **todas las cifras y todas las citas** de cada cadena, comprobado
  mecánicamente; no se añade ni un dato. La ficha 45 arctit queda en prosa sin marcas: no estaba en
  el alcance de las tandas.
- **Tope de longitud**: 150–400 caracteres en las fichas 27–45 y **150–460 en las 01–26**, porque el
  molde ocupa 45–80 caracteres y no cabía sin recortar datos. Decisión del operador del 01-dec.
- **Deriva de formato**: la tanda 1 va en prosa con sujeto y las 6 y 7 en el molde «Receta: …
  Defecto: …». Queda igualar 1–5 a ese molde en el pase de criterio, sin rehacer el contenido.
- **16 folio-topaz**: la cabecera-píldora ya está juzgada en la sección 1. Sigue pendiente decidir si
  además entra en `queNosFalta`, con estas cifras:
  (1.152×68 px a scroll 0 → 896×70 px con radio 16, blanco al 50 % y blur(16px) desde ~50 px de
  scroll, y «Login»+«Sign Up» sustituidos por un único «Get Started» de 100×32 px en .3 s).
- **01 farmhub**: el vídeo ya está juzgado en la sección 8 (iframe de YouTube inyectado al pulsar,
  se cierra con la X y con el fondo pero **no con Escape**, sin bloquear el scroll y sin devolver el
  foco). Queda sin sitio en el juicio la cabecera `absolute` de 124 px que solo pasa a `fixed` entre
  200 y 300 px de scroll (88 px, verde `rgb(31,78,61)`, ~500 ms) y **no vuelve a transparente al
  subir**: la ficha 01 no tiene sección de cabecera, así que ese dato vive solo en `navegacion`.

## Incidente ficha 22 (30-nov)
El barrido final de la 22 mató **57 procesos** (≈4 Chromium a la vez, 14 procesos cada uno): el
subagente lanzó navegadores nuevos sin matar el anterior. Desde la 23 la orden exige
`node scripts/matar-chrome.mjs` **antes de cada lanzamiento** de Chromium, no solo al final.

## Método Squarespace (aprendido en la 23)
La demo real vive en `https://<slug>.squarespace.com/` (destino del iframe de squarespace.com).
Se mide ese dominio y se excluye el badge flotante «Crea un sitio como este» (281×76 px, fixed).
Con barrido antes de cada lanzamiento, la 23 nunca pasó de un navegador: la regla funciona.

## Ficha 26 (bennie): 3er intento válido (30-nov)
Los dos primeros cortes fueron por capturas de página completa (>8000 px); ver «Regla de imágenes».
El tercero aprovechó las 38 capturas y los scripts de `/tmp/bennie-med` y escribió la ficha.
Los cortes de días anteriores sí fueron por créditos, no por esto.

## Regla de imágenes (30-nov) — por este fallo se perdieron dos intentos de la ficha 26

El modelo rechaza cualquier imagen con un lado de **más de 8000 px**:
`400 messages.128.content.0.image.source.base64.data: At least one of the image dimensions exceed
max allowed size: 8000 pixels`. La ficha 26 murió dos veces por capturar la página entera:
`movil-menu.png` salió de **390×9251** y `carrito-tras-anadir.png` de **1440×7244**, y al mandarlas
el turno se cayó sin mensaje.

Obligatorio en toda orden con navegador:
- **Nada de capturas de página completa** (`captureBeyondViewport`, `fullPage`). Se captura el
  **viewport** (1440×900 en escritorio, 390×844 en móvil) y, si hace falta ver la página entera,
  se trocea en tramos de ≤900 px o se escala a ≤2000 px de alto.
- Antes de mandar una imagen al modelo, comprobar sus dimensiones y **no enviar nada con un lado
  mayor de 4000 px**.
- Al cerrar, revisar la carpeta de capturas y **borrar o reescalar** las que excedan ese tamaño.

## Trampa de Squarespace: botón de hamburguesa duplicado (ficha 30)
En móvil hay DOS `.header-burger-btn`: el de `.header-display-desktop` (display:none, 0×0 en (0,0),
cuyo centro cae sobre otro elemento) y el de `.header-display-mobile`. `querySelector` devuelve el
primero y el clic se pierde, así que parece que el menú "no abre". Hay que elegir el visible
(ancho > 0) y comprobar `elementFromPoint` antes de dar un menú por roto.

## Ficha 31 (looped): los tres cortes y qué lo desatascó (30-nov, 13:42→14:06)
Los tres subagentes se cortaron a mitad: uno respondió «OK» sin escribir nada, otro murió tras crear
el esqueleto y el tercero se quedó en «ahora leo el modelo». Ninguno dejó error. `/tmp` limpio, 0
navegadores, 3,8 GB libres. El esqueleto de 21 claves sí quedó (salvaguarda útil: mantener el PASO 1).

**Cerrada al 4º intento** con dos reglas nuevas, que pasan a ser obligatorias para las fichas 32–45:
- **Regla A — contexto ligero:** el subagente no lee ninguna ficha de más de 25 KB. Modelo de
  referencia: `ref-27-radian.json` (21 KB) o `ref-26-bennie.json` (25 KB). De `COLA.md` solo se
  leen, con `grep -n`, la sección «Método de análisis» y la «Regla de imágenes».
- **Regla B — escritura por partes:** se rellena el esqueleto ya existente con `edit` pequeños por
  clave, guardando tras `secciones`, `navegacion`, `movimiento` y `defectos`. Nunca un `write` único
  de 30 KB. El intento que funcionó hizo 10 operaciones pequeñas.

Resultado: `ref-31-looped.json` 34.141 B, 21 claves, 0 vacías, 24 capturas, índice con una sola fila.

**Regla C — prohibido escribir mensajes de progreso.** Añadida en la 32: el primer subagente cerró el
turno con «sigo con la lectura de formato» y murió sin escribir nada. Un agente que narra lo que va a
hacer gasta su turno en narrar. La orden debe decir: no hay nadie leyendo a mitad, tu salida son los
ficheros y el informe final.

**Regla D — volcar cada bloque de medidas en `/tmp/<slug>-med/`** en cuanto se toma (secciones, nav,
movimiento, medios, defensas). La 32 dejó 14 ficheros de medidas allí; cuando el agente murió, el
trabajo se pudo contrastar sin repetir una sola medición.

## Ficha 32 (nolan): muere el mensajero, no el trabajo (30-nov, 14:16→14:44)
Intento 1: se paró tras comprobar el entorno, sin escribir un byte. Intento 2: entró hasta el fondo,
dejó `ref-32-nolan.json` (31.268 B, 21 claves en orden, 0 vacías, sin ningún «no medido»), 22 capturas
de viewport exactamente (10 escritorio + 12 móvil, ninguna de más de 900 px de alto), la fila del
índice y las medidas en `/tmp/nolan-med/`, y **murió justo antes del informe final**, sin mensaje.
Contraste de tres datos al azar contra sus propias medidas: héroe 643 px fondo `rgb(0,0,0)`, dos `h1`
reales, `metaDescription` vacía. Coinciden. La ficha es válida pese al silencio del agente: **un
subagente que no informa no es un subagente que no trabajó; se comprueba el disco antes de relanzar.**

## Ficha 33 (socialwelfare): primera plantilla de Envato (30-nov, 14:58→15:49)
Dos intentos en blanco (0 bytes, ni esqueleto) y salió al tercero, con la ruta reparada por el
operador. El fichero: 47.550 B, 13 secciones, 17 defectos, 23 capturas, medidas en
`/tmp/socialwelfare-med/` (11 ficheros + 23 scripts). Contraste: `nav.txt` da `rgb(236,199,49)` y
`fuentes.txt` da las tres Google Fonts con 0 KB y solo FontAwesome cargada, tal como afirma la ficha.

**Trampas de Envato que hay que buscar por norma (vistas aquí):**
- **`class="sticky"` que no pega.** El header declara `sticky` y computa `position: relative`: a
  partir de 157 px de scroll el menú se va y no vuelve. Comprobar `position` computada, no la clase.
- **Google Fonts por `http://` desde `https`**: devuelven 0 KB y las familias no cargan. Se detecta
  comparando el ancho de un texto con la familia declarada y con `sans-serif`; `document.fonts.check`
  devuelve `true` igualmente y engaña.
- **Autoplay declarado ≠ medido**: FlexSlider declara 6000 ms y cambia a 6073; Owl declara 6000 y
  cambia a 6092. Siempre cronometrar dos cambios, no leer el atributo.
- **Contadores**: 4 contadores que van de vacío a su cifra en 4,9–5,0 s al entrar en vista.
- **4 H1** en una portada (la misma frase dos veces, una por slide, más «$25» y «27,514»).
- `alt=""` en las 22 imágenes, 44 `href="#."`, 3 formularios sin `action`/`method`, 486 KB de una
  imagen que nunca se ve (`nav-image.png` con caja 0×0).

## Ficha 34 (bunas): lo que Envato enseña cuando sí funciona (30-nov, 16:53)
38.346 B, 11 secciones, 19 defectos, 24 capturas, 60 ficheros de medidas en `/tmp/bunas-med/`, 0
navegadores al cerrar. Contraste de dos datos contra las medidas en bruto: `nav-umbral2.json` da
blanco = false a 34 px y true a 36 px, y `fuentes-verif.json` da 466,48 px con Montserrat frente a
377,73 px con una familia inexistente. La ficha dice exactamente eso.

**Aquí la trampa de las fuentes NO se cumple** (van por https y cargan): la prueba del ancho es la
que vale en los dos sentidos, tanto para denunciar que no carga como para demostrar que sí.

**Recetas nuevas que esta ficha aporta al generador:**
- **Nav fixed que pasa de transparente a blanca en 2 px de scroll** (34→36) y encoge de 92 a 91 px,
  con `transition-duration: 0s`: el cambio es instantáneo, no fundido. Cambia también el logo
  (`logo-light.png` → `logo.png`). Es la receta más limpia de este gesto que llevamos medida.
- **Contadores que se reinician al entrar en vista**, no solo que suben: 0→230/89 en 5,6 s.
- **Parallax sin JS**: `background-attachment: fixed` en la sección de equipo. Verificado a cuatro
  alturas. Es la única forma de parallax que el generador podría emitir sin animación por scroll.
- **Carrusel de héroe con `zoom` 20 s infinito** y CTA con `slideInUp` 1.000 ms + 700 ms de retardo.
- **Vídeo en popup**: 0 iframes en reposo; el de YouTube (900×506, `autoplay=1`) solo se inyecta al
  pulsar, y **sí cierra con Escape** (no bloquea scroll ni devuelve el foco).

**Trampas de medición que hay que seguir cazando:** WOW.js inicializado pero con **0 elementos
`.wow`** (0 revelados: la librería está muerta); Owl de testimonios **sin avanzar** en 14 s porque
`loop:false` y está en la última; lightbox no alcanzable sin ratón (enlace 0×0 dentro de overlay a
`opacity:0`), que se anota como declarado y no como roto; flechas del héroe en x=−50 y x=1440.

## Navegador compartido (30-nov, tras la caída del contenedor) — obligatorio desde aquí

**Qué pasó.** El contenedor llegó a `pids.current = pids.max = 12336` y bash dejó de poder
hacer fork. Causa medida, no supuesta: cada subagente lanzaba su propio Chromium con
`detached:true` y `--remote-debugging-port=0`; al morir el subagente de golpe (unos 15 ese
día) el árbol quedaba huérfano colgando del PID 1 (`pnpm dsh web`), que no hace `wait()`.
Cada hijo muerto se volvía zombi permanente: ~9.989 en estado `Z`, ppid 1. Un zombi no se
mata. `/sys/fs/cgroup` es de solo lectura (`EROFS`), así que `pids.max` no se puede subir.
Solo se arregló reiniciando el contenedor.

**La regla nueva: nadie lanza Chromium. Se usa el compartido.**

- `node scripts/navegador.mjs start | stop | ver | limpiar` mantiene **un solo** Chromium
  de larga vida en `http://127.0.0.1:9222`, con un proceso nuestro de padre que no muere.
- **No llamar a `stop` entre tareas**: cada cierre deja 7–13 zombis que el PID 1 no recoge
  (probado con las cuatro vías: SIGTERM, matar hijos primero, SIGKILL y `Browser.close`).
  Con el navegador vivo, el residuo por uso normal es **cero** (medido: 4 capturas y un
  auto-arranque no añadieron ni un zombi).
- Para llegar a 0 haría falta un init que recoja (`tini --`) o un PID namespace aparte, que
  rompería `/tmp/navegador.pid`. No es cosa de los scripts.

**Cómo se conecta un agente** (no reescribas CDP, ya está hecho y por eso murieron varios):

```js
import { conectar, abrirPagina, cerrarPagina } from "./scripts/cdp.mjs";
const { webSocketDebuggerUrl } = await (await fetch("http://127.0.0.1:9222/json/version")).json();
const cdp = conectar(webSocketDebuggerUrl);
const p = await abrirPagina(cdp, "https://ejemplo.com", 1440, 900);
// … trabajar …
await cerrarPagina(cdp, p.targetId);   // cierra SOLO su pestaña
```

`scripts/cdp.mjs` exporta `conectar`, `abrirPagina` (devuelve `{targetId, sessionId, env,
alto, ancho}`) y `cerrarPagina`. `scripts/captura-web.mjs` ya está migrado: no lanza ni mata
nada, se conecta al 9222 y, si no responde, levanta él el compartido. Prohibido en todo el
código de medición: `spawn` de Chromium, `kill`, `matar-chrome.mjs` y `Browser.close`.

`scripts/matar-chrome.mjs` queda solo como herramienta manual de emergencia; ya no se llama
en el camino normal (antes lo invocaba `captura-web.mjs` y **tumbaba el navegador de todos**).

Binario: la build disponible tras el reinicio es `chromium-1234`; `navegador.mjs` cae a la
que exista en `~/.cache/ms-playwright`.

**Residuo conocido:** si a un agente lo matan con SIGKILL a mitad, su pestaña queda abierta
en el compartido. No se cierran a ciegas (mataría las de otros agentes).

## Ficha 38 (cleanu): primera con el navegador compartido (30-nov, 00:10→00:30)

26.502 B, 7 secciones, 20 defectos, 13 detalles y 14 huecos, medidos en `/tmp/cleanu-med/` (11 ficheros,
3,2–7,3 KB). Primera ficha medida **sin lanzar un Chromium propio**: el medidor se conectó al 9222 con
`scripts/cdp.mjs`, dejó 0 pestañas propias y no movió el cupo de PIDs (461/12.336 al cerrar). El montaje
fue un solo redactor con las medidas dentro, tres ficheros en `/tmp/cleanu-partes/` y ensamblado con Node.

**Lo que esta ficha enseña de nuevo:**
- **El umbral de 2 px más estrecho que llevamos**: `absolute` transparente a 20 px, `fixed` blanca a 40 px.
  Con `transition-duration: 0 s` (igual que bunas, ficha 34). No se encoge, no se oculta, no vuelve a
  `absolute` salvo a y=0 exacto.
- **WOW.js vivo pero sin animación**: 16 elementos, 12 ocultos, y `animation-duration` computa **0 s**
  porque la clase `.animated` de animate.css **no se aplica nunca** (0 de 16). El contenido aparece de
  golpe. Es la variante del mismo fallo de la ficha 34: allí WOW tenía 0 elementos, aquí 16 y da igual.
- **Autoplay declarado y nunca ejecutado**: Owl con `autoplay:true, autoplayTimeout:5000`, 0 cambios en
  13,5 s (30 muestras). Y `loop:false` con 4 tarjetas, 3 visibles, `dots:false, nav:false` → la cuarta
  no se puede alcanzar ni a mano.
- **Drawer móvil de 300 px que solo cierra con su ×**: Escape no, clic fuera no, clic en enlace no, y el
  fondo sigue scrolleando. Es el fallo opuesto al de kyata (que cerraba solo con su botón pero sí
  bloqueaba).
- **Parallax real sin JS** otra vez: `background-attachment: fixed` en `#demo`, verificado forzando
  scroll (top 318 → −282 → −882 con el fondo anclado). Ya van tres (drivepro, bunas, seapearl) y siempre
  es lo mismo: la única forma de parallax que el generador podría emitir sin animación por scroll.
- **H1 que es un contador**: el único H1 es «12», el número de demos, a 80 px — más grande que los
  titulares reales, que son H2 de 60 px. La jerarquía visual y la semántica van cada una por su lado.
- **Masonry de reseñas con `position: absolute` calculado por JS**: 5 tarjetas en 3 columnas, no 5 en
  fila. Es una receta que no tenemos.

**Trampa nueva que hay que seguir cazando:** 44 imágenes con **0 `alt` vacíos** pero solo **4 valores
distintos** (`Icon` 24, `Demo` 11, `Thumb` 6, `Logo` 3). El `alt` existe y no describe nada. Hasta ahora
mirábamos si faltaba; también hay que mirar si se repite.

**Post-mortem de redacción:** un solo redactor con todas las medidas dentro funciona y sale coherente,
pero cinco claves se pasaron de rango por arriba y hubo que recortarlas, y un `3.json` quedó inválido por
una cadena sin cerrar. Comprobación obligatoria antes de ensamblar: `require()` de los tres ficheros,
recuento de claves, `porQueFunciona` vacío en todas las secciones y suma de `alturaPx` igual a la altura
del documento (aquí 6.210 = 1.156+362+1.517+689+1.081+1.124+281).

## Ficha 39 (nivia): primera referencia con Next.js App Router (1-dic, 00:35→01:05)

29.449 B, 13 secciones, 20 defectos, 14 detalles y 14 huecos, medidos en `/tmp/nivia-med/` (11 ficheros,
2,0–7,9 KB). Navegador compartido, 0 pestañas propias, `pids.current` 428/12.336 al cerrar.

**Cómo se mide una app Next (y por qué casi se mide en falso):** el agente dudó de si el contenido lo
pintaba el cliente. Lo resolvió con `GET` sin JS (181.375 bytes, el `<h1>` **ya está en el HTML del
servidor**) y con una serie temporal en pestaña: 52 ms `readyState=loading` y `h1=null`; **388 ms**
`complete` con h1, 77 imágenes, 175 enlaces y 11.465 px; estable en 7 muestras más. Es App Router
(streaming RSC, `self.__next_f`, sin `__NEXT_DATA__`). **Regla nueva: en Next se mide a partir de
`readyState=complete`, y se demuestra que el contenido no es de cliente con el GET sin JS.**

**Recetas y trampas de esta ficha:**
- **WOW.js sin animar, tercera variante distinta**: 18 elementos; **8 con `animation__fadeIn` (animate.css
  v4) contra una hoja v3 cargada** → `animation-name: none`; los otros 10 con `fadeInUp` pero sin la clase
  `.animated` → `duration 0 s`. Ya van tres fichas seguidas (34, 38, 39) con el mismo síntoma por tres
  causas distintas. **Hay que comprobar siempre las dos cosas: el nombre del keyframe Y la duración.**
- **Marquesina infinita medida por fotogramas**: 20 logos, `scroll 32 s linear infinite`, ítem de 160 px,
  ≈100 px/s (15–16 px cada 300 ms). Es la única receta de esta ficha que **nuestro generador ya puede
  emitir** (tenemos `marquee`): sirve como patrón de velocidad, no como hueco.
- **Dos de tres carruseles parados en la última**: Swiper con 2 diapositivas, `loop:false`, 0 cambios en 42
  muestras/20,7 s, y en Testimonials las flechas están en `visibility: hidden`. El tercero avanza 482 px
  cada ~10,1 s.
- **Header transparente → `#2b2c2d` con clase `stick` entre 101 y 110 px**, `transition` 0 s. Mismo gesto
  que bunas (34→36 px) y cleanu (20→40 px): **el umbral cambia de página a página, el gesto no.**
- **Contadores que se leen como sufijo antes de entrar**: `k`, `k+`, `+`, `+` sin número, y al entrar
  cuentan a 469k/25k+/756+/100+ en 1,2 s. Detalle que no teníamos catalogado.
- **Precio maquetado como H1**: 6 de los 7 H1 son `$99 / $1.188 / $199 / $2.388 / $399 / $4.788` a 56 px.
- **`aria-expanded` siempre `false`** incluso con el acordeón abierto: peor que no tenerlo, porque miente.

**Trampa nueva de imágenes:** 77 imágenes en un proyecto Next **sin usar `next/image` en ninguna** — 0
`srcset`, 0 lazy, 0 `fetchpriority`, 6 sin `alt` y **71 con el mismo `alt="Nivia"`**. Sumado a cleanu
(44 imágenes, 4 valores distintos), la regla queda cerrada: **hay que mirar si falta el `alt` Y si se
repite.** Ninguna de las dos cosas la detecta `alt === ""`.

**Post-mortem:** el redactor acertó en todo lo comprobable, pero en su mensaje de cierre dio una suma de
alturas equivocada (10.524 donde el cálculo real es 10.804). La cifra no aparece en la ficha, así que el
texto quedó bien; aun así, la comprobación de la suma se hace **en el ensamblado**, no fiándose del
mensaje del agente: 10.804 + 120 de hueco + 541 de pie = 11.465.

## Ficha 40 (educampus): la trampa de fuentes, cerrada con los dos casos en la misma página (1-dic, 01:10→01:40)

30.329 B, 9 secciones, 19 defectos, 12 detalles y 12 huecos, medidos en `/tmp/educampus-med/` (11 ficheros,
2,5–5,5 KB). Navegador compartido, 0 pestañas propias, `pids.current` 436/12.336 al cerrar.

**La prueba de fuentes ya no admite discusión.** Hasta hoy teníamos el caso de «no carga» (drivepro) y el
de «sí carga» (bunas, cleanu, nivia) en fichas distintas. Aquí están **los dos en la misma página, con la
misma prueba**: Libre Baskerville pedida por `http://` desde `https` → `status 0`, `transferSize 0`,
`decodedBodySize 0`, **0 ms**, **0 peticiones a gstatic** (el CSS ni se parsea) y **167,55 px** de ancho,
idéntico a una familia inexistente; LatoMedium local (woff 323.940 B) → **177,38 px** frente a 167,55.
**Regla definitiva para toda ficha: una sola cifra no prueba nada; hacen falta la declarada, la
inexistente y, si se puede, la genérica del mismo estilo** (aquí serif 167,55 y sans 180,55).
**Consecuencia de análisis, no de estilo:** todos los titulares y el menú caen al serif del sistema, así
que la maqueta que se ve no es la que dibujó el autor. Hay que decirlo en la ficha.

**Contraejemplo que hacía falta: cabecera `position: static` que se va a los 47 px y no vuelve.** Sin
clase sticky, sin umbral, sin vuelta al subir (medido a 0/100/300/600/3.222/5.544 en los dos sentidos).
Es la única del lote que no tiene nav pegajosa de ningún tipo y sirve para justificar por qué el resto sí.

**Peor lectura móvil medida hasta ahora:** `.container` de **300 px fijos en un viewport de 390** → 45 px
de margen a cada lado, **23 % del ancho perdido** y **24 caracteres por línea** en las tarjetas (35 en
escritorio). Comparar con kyata (131) y cleanu (30).

**Tercera forma de tener el `alt` y no servir para nada:** **58 imágenes, 58 con `alt=""`, 0 descriptivas**,
incluidas las 6 fotos de curso, las 4 de facultades y los 3 avatares. Ya están las tres: **ausente o
repetido** (cleanu 4 valores en 44 imágenes; nivia 71 «Nivia» en 77), **vacío** (educampus 58 de 58) y
**descriptivo** (lo correcto). Ninguna de las tres primeras la detecta `alt === ""` por sí sola.

**Otras trampas confirmadas aquí:**
- **WOW con 0 elementos `.wow`** (cuarta variante del mismo fallo; las otras tres: sin `.animated`,
  mezcla v4/v3, y 16 elementos con 0 revelados). 76 `@keyframes` de animate.css y **solo 2 usados**.
- **Carruseles que sí funcionan**: 3 Owl con `loop:true`, **5.252 ms medidos frente a 5.250 declarados**
  (el `autoplayTimeout` no está declarado: son los 5.000 por defecto más los 250 de `speed`), y 5.769 ms
  en testimonios porque `animateIn`/`animateOut` añaden 1 s. **Es la primera ficha donde el autoplay
  declarado y el medido coinciden**: sirve para demostrar que el desfase de las otras era configuración,
  no imposibilidad de medir.
- **`prefers-reduced-motion` con el dato más duro**: **0 reglas** en las 10 hojas.
- **JS cargado para nada, en cuatro capas**: Google Maps JS API (3 scripts, 0 mapas), counterUp +
  waypoints (0 contadores), jquery.easing (0 animaciones de scroll), pe-icon-7-stroke (`unloaded`, 0 usos).

**Comprobación de ensamblado:** la suma de `alturaPx` da **6.446** frente a los 6.444 del documento.
No es un error: hay 2 px de solape entre `search_courses_area` (acaba en 2.563) y `why_choose_us_area`
(empieza en 2.562). Se deja así, con el solape anotado, en vez de falsear una sección.

## Ficha 41 (kodra): dos huecos nuevos y dos contraejemplos (1-dic, 01:40→02:20)

25.729 B, 5 piezas, 20 defectos, 14 detalles y 12 huecos, medidos en `/tmp/kodra-med/` (11 ficheros,
1,4–3,8 KB). Navegador compartido; el medidor abrió 7 pestañas que fallaron y las cerró una a una con
`Target.closeTarget`: 0 suyas al acabar, 19 procesos de render, 198 zombis, `pids.current` 536/12.336.

**Lo que esta ficha aporta y no teníamos: dos recetas completas que el generador no cubre.**
- **Filtro de galería con Isotope**: de 12 tarjetas a 2 en 0,4 s, lista de 805 → 268 px, 22 animaciones
  en los primeros 200 ms y 0 a los 400. Es la primera medición de un filtro que funciona.
- **Lightbox Magnific**: contador «1 of 12», flechas de 90×110, **cierra con Escape y con clic en el
  fondo**, y no tiene `.mfp-close`. El detalle que hay que copiar al revés: el enlace que lo abre está a
  **`opacity: 0`**, así que se abre a ciegas y se puede tabular a un enlace invisible.
Nuestro generador no tiene ni filtro ni lightbox: son dos huecos nuevos de una vez.

**Dos contraejemplos que corrigen suposiciones del lote:**
- **Aquí las fuentes SÍ cargan**: `<link>` https, **estado 200 y 181.931 B**. Con la prueba de tres
  anchos: Montserrat 732,10 / inexistente 676,02 / serif 620,96. **Y aparece la cuarta variante de la
  trampa: Questrial da 676,02, idéntica a la inexistente** — el tema la pide en el `<link>` y no la usa.
  (Las otras tres: pedir por `http://` desde `https` → 0 bytes; pedir y no aplicar; cargar y no usar.)
- **0 elementos `fixed` y 0 `sticky` en toda la página**, con `.sidebar-menu` en `position: absolute` que
  se va con el documento (`top` 0 → −47 → −100 → −156). **El JS de menú fijo existe y está muerto porque
  busca `.header-fix`, ausente.** Igual que educampus: dos referencias del lote donde el pinzamiento se
  intentó y no se consiguió. Sirven de contraejemplo, no de receta.

**Números para comparar:** móvil sin sangrado (**contenedor 390 de 390, 0 % perdido**, frente al 23 % de
educampus), 19 caracteres por línea en el título de tarjeta, 33 en el copyright, y **0 H1 y 0 H2** — el
documento empieza en H3 y tiene 16 porque el JS clona bloques. `#filters` y `#portfolio-category`
duplicados en el DOM.

**Comprobación de ensamblado:** la suma de `alturaPx` (900+1.056+149+805+264 = 3.174) no cuadra con el
documento y **no debe cuadrar**: la barra lateral y la galería se solapan en el eje X (la barra ocupa
0–370 y la galería 370–1.440) y el loader es un overlay. Es la primera ficha donde la suma no sirve como
control; el control aquí es que las 5 piezas existan y sus alturas coincidan con lo medido.

**Regla nueva para el rol redactor, aprendida aquí:** cinco claves se pasaron de rango por arriba
(`tipoDePagina` 961, `color` 800, `interaccion` 966 y `navegacion` 1.905) y hubo que recortarlas. El
rango no es decorativo: es lo que mantiene la ficha legible de un vistazo. Y **el arquitecto comprueba
las cifras que el redactor omite**: aquí faltaba en el resumen la prueba de que el CSS de fuentes llega
con 200, que es justo lo que distingue esta ficha de la 40. Se añadió al ensamblar (1.204 → 1.281
caracteres, dentro de rango).

## Ficha 42 (ekobyte): la ficha con más defectos estructurales del lote (1-dic, 02:25→03:05)

27.258 B, 11 secciones, 20 defectos, 14 detalles y 14 huecos, medidos en `/tmp/ekobyte-med/` (11 ficheros,
1,4–7,1 KB) más 7 PNG de evidencia. Navegador compartido, 0 pestañas propias, `pids.current` 431/12.336.

**Cinco hallazgos que no teníamos y que hay que seguir buscando:**
- **Autoplay: por fin la explicación del desfase.** Declarado `autoplay: true` sin `autoplaySpeed` (3.000
  por defecto) con `speed: 1500` → **medido 4.502/4.503/4.505 ms**. No es un error de medición: slick
  rearma el temporizador al terminar la transición, **3.000 + 1.500 = 4.500**. Lo mismo que ya olíamos en
  otras fichas pero aquí está comprobado con tres muestras y con la fórmula. **Regla: al comparar
  declarado y medido en slick, sumar siempre `speed`.**
- **Un disparador que mueve dos carruseles.** Los cuatro botones externos llaman a `$('.slick-next')`,
  selector que casa con **2 elementos**, y `.trigger('click')` de jQuery dispara en **todos**. Comprobado
  con clic físico y con un control sin clic: a t=1.092 ms, sin autoplay cerca, el equipo pasó de 3 a 4 y
  los testimonios de 0 a 1 **en el mismo instante**; con el control de 2.400 ms no se movió nada. Es la
  primera vez que medimos un acoplamiento entre dos componentes y el método para demostrarlo (control
  negativo) es el que hay que usar.
- **Cabecera que pierde el fondo a los 2 px.** `top: 20px → 0` y `.menu-wrapper` de `#FFFFFF` a
  `transparent`, así que el menú se lee sobre el contenido de debajo. **La causa es un selector muerto:
  `custom.js` usa `$('.header-top')`, que no existe**, y el umbral degenera a `scrollTop() > 0`. Es el
  tercer caso del lote de JS de cabecera que no encuentra su elemento (con kodra y educampus).
- **15 de 41 selectores de `custom.js` no existen**, y uno de ellos, **`.video-play`, es el que impide que
  magnific-popup se enganche: no hay lightbox aunque la librería esté cargada**. Ojo: **kodra sí lo tenía**;
  aquí se perdió por el mismo tipo de error. Contar selectores muertos ya es parte del método.
- **Un hero que parece carrusel y no lo es**: `.slider-wrapper` contra `.te-slider-wrapper`. Slick se
  inicializa con dots, flechas y `speed: 1500` sobre 0 elementos. Y la fotografía del hero va **dentro de
  un SVG de 907×951**, no en un `<img>`: no tiene `alt` ni `src` que medir.

**Movimiento ambiental, que es lo que al generador le falta:** 7 animaciones CSS en reposo, todas
`running`, sobre formas decorativas: `spin` de 6 s sobre un sello circular de texto, `MoveUpDown` de 2 s,
`MoveLeftRight` de 2 s, `zoom-in-zoom-out` de 7 s y `ripple` de 4 s en los 6 iconos de servicio. **No
dependen de scroll ni de hover**: son la receta más barata que podemos emitir y hoy no emitimos ninguna.
Enfrente, **121 `@keyframes` declarados y 5 usados (4 %)**, con 71 KB de animate.css para **0** de sus
animaciones y WOW cargado con 0 elementos `.wow`.

**Contraste:** tres pares suspenden en el mismo azul `#317EFE` (blanco sobre azul 3,79 en botón de 17 px
y filtro activo; azul sobre blanco 3,79 en etiqueta de 13 px en mayúsculas). Es la primera ficha del lote
donde el color de marca es el que rompe la accesibilidad.

**Comprobación de ensamblado:** la suma de `alturaPx` da **9.887** frente a los 9.021 del documento, y la
diferencia es exactamente lo declarado: **210 px de solape entre newsletter y about, más 655 px del
`margin-top: -655px` de los contadores = 865** (más 1 px de redondeo). Aquí la suma sí cuadra, una vez
contados los solapes. **Regla: cuando la suma no cuadre, buscar solapes declarados antes de sospechar del
redactor.**

**El redactor se autocorrigió dos veces** («0 canvas» y un recuento de H5/H6 que no venían en las
medidas) y lo declaró. Eso es lo que hay que hacer: no rellenar un hueco con una suposición plausible.

## Ficha 43 (nimis): tres correcciones al método acumulado (1-dic, 03:10→03:45)

26.161 B, 12 secciones, 18 defectos, 12 detalles y 13 huecos, medidos en `/tmp/nimis-med/` (11 ficheros,
1,8–5,9 KB). Navegador compartido, 0 pestañas propias, `pids.current` 435/12.336.

**1. La fórmula del autoplay NO era universal.** En la ficha 42 quedó escrito «slick suma `speed` al
`autoplaySpeed`» y aquí **no aplica**: la minificada de **Owl 1.x** convierte el booleano en un valor plano
—`!0===this.options.autoPlay && (this.options.autoPlay = 5E3)`— y su `slideSpeed` por defecto es 200.
**Medido 5.000 clavados** (arranques a 5.926, 10.918 y 15.906 ms). La regla correcta es: **3000 + speed en
slick, 5000 en Owl 1.x, y en Owl 2 el `autoplayTimeout` declarado más `speed`.** No generalizar de una
librería a otra; se comprueba la versión antes de aplicar la fórmula.

**2. Un CSS externo bloqueado no solo quita la tipografía: borra los botones.** Font Awesome se pide por
`http://` y el navegador lo bloquea, así que `::before` queda en `content: none` y **118 enlaces se
convierten en cajas vacías** (117 de 12×28 px y una de 0×0): los 4 sociales, todas las flechas de los
carruseles, el buscador y el carrito. **Es un efecto en cascada que hasta ahora no habíamos medido** y que
cambia cómo se lee una captura: los círculos vacíos del slider no son un fallo de diseño, son un CSS que
no llegó.

**3. La prueba de fuentes necesita las TRES cifras, y aquí se ve por qué.** Cabin declarada **1.356,2** =
genérica **1.356,2** ≠ inexistente **1.267,5**. La familia coincide con la **genérica**, no con la
inexistente. **Si solo hubiéramos comparado contra la inexistente, habríamos concluido que carga.** Queda
fijado: declarada / inexistente / **genérica del mismo estilo**, y se compara con las dos.

**Lo contrario también se midió:** aquí **cada flecha mueve solo su carrusel**, con control negativo de
1,5 s (dos lecturas idénticas) y clic físico. El acoplamiento de la ficha 42 es un defecto de ese JS, no
una propiedad de slick.

**Otras cosas de esta ficha:**
- **Cabecera de tres bandas apiladas** (negra de aviso 43 px + blanca con buscador 110 + coral con menú 64
  = 217) y **0 elementos fijos**: igual que educampus, contraejemplo del lote.
- **0 H1** y **8 H2, de los que 4 son contadores de comentarios** («_ 13», «_ 12»…).
- **8 pares de contraste suspenden**, incluido **todo el menú principal (2,84)** y un **blanco sobre blanco
  a 1,00** que hace invisible el nombre de producto del carrito.
- **`prefers-reduced-motion`:** 0 reglas y las 6 animaciones siguen; pero aquí **no son CSS** (`getAnimations`
  en reposo = 0), las mueve jQuery. **20 `@keyframes` y 0 usados.** Es el caso más extremo del lote: todo
  el movimiento por JS y ni una sola animación declarada en uso.

**Comprobación de ensamblado:** la suma de `alturaPx` da **4.808** frente a los 4.807 del documento. Es
1 px de redondeo del pie (4.273→4.808). Se deja, anotado.

**Post-mortem:** el redactor acertó en todo y destacó por su cuenta las tres correcciones de método, que
es justo lo que hay que hacer con un dato que contradice la regla vigente.

# Coordinación de agentes y tareas

Este es el tablero del Arquitecto. Lo que no esté aquí, no está planificado.
Reglas de la cadena en `WORK_STATE.md`; aquí solo van **quién hace qué** y **en qué punto está**.

## Cadena

```
Usuario
  → [1] Lector        claude-haiku-5-5
  → [2] Arquitecto    (yo: diagnostico, delego, apruebo; no construyo, no commiteo)
  → [3] Constructor   claude-sonnet-5
        └─ no resuelve ─→ [4] Senior  claude-opus-5-5
  → [5] Testing       model-baize
  → [6] Security      model-baize
  → [2] Arquitecto aprueba
  → [7] GitHub        claude-haiku-5-5 (commits y push)
```

Reglas que me atan:
- **Un subagente a la vez.** No se lanzan dos en paralelo (así se cayeron dos rondas).
- **Testing antes que Security**, y cualquier cambio de código invalida la auditoría anterior.
- **Si un agente se para, se avisa y se espera.** Puede ser falta de créditos: el usuario los
  repone y el agente continúa. No se sustituye ni se hace su trabajo.
- **Yo no ejecuto verificaciones.** Suite, typecheck, comprobaciones de producción y
  diagnóstico de logs los hacen los agentes (Haiku para lo rápido, Sonnet/Baize para lo demás).
- **Las órdenes de construcción van cortas y por fases.** El agente devuelve respuestas largas y
  con varias fases dentro de una sola orden el sistema se colapsa. Una fase = un subagente = una
  orden de menos de 40 líneas, con los ficheros exactos, la aceptación y «responde en 10 líneas».
  La construcción que pida más se parte en T-0xx-1, T-0xx-2, T-0xx-3… y cada fase se aprueba antes
  de lanzar la siguiente.
- Nada se publica sin Testing y Security en verde, y el commit lo hace el rol GitHub.

## Tablero

### Hecho y desplegado
| Qué | Commit | Estado |
| --- | --- | --- |
| Gateway habla el formato de Anthropic (`/messages`) para Claude | `9c173c1` | desplegado |
| Contabilidad fail-closed + migración `0024` (tokens en vivo) | `eecb4a4` | desplegado |
| Copy del negocio (sin «Mi sitio» ni la instrucción del cliente) | `d1aa012` | desplegado |
| Banco de fotos: caché primero, ranking, `maxPhotos`, avisos | `adf4360` | desplegado |
| Portada 16:9 y galería cuadrada | `5a0d90f` | desplegado |
| `describe`: teléfonos y artículos de nombres propios | `049920b` | desplegado |
| T-035: la portada no sale como plantilla (4 fotos, sin variantes repetidas, contacto, contraste, huecos, compatibilidad con publicados) | `b6e2de9` | **en `main`, sin desplegar** |

Verificado en producción el 27-nov: `design_copy_ok { pages: 1 }` y el borrador
«Materas y Plantas» con titular, servicios y cierre escritos por el modelo.

#### Publicado en `main` — pendiente de despliegue (ronda del 04-dic)

| Qué | Commit | Estado |
| --- | --- | --- |
| Cada oficio con su proceso y la rejilla de tarjetas sin hueco (T-037) | `c7dc8f5` | **en `main`, sin desplegar** |
| Pruebas con base real y avisos de cuota en el panel (T-038) | `faf9337` | **en `main`, sin desplegar** |
| T-038: serializa la cuota de design-runs por usuario y sitio | `120111c` | **en `main`, sin desplegar** |
| Vídeo publicado: prueba de punta a punta contra la release | `c5870c5` | **en `main`, sin desplegar** |
| Renderer: guarda de frescura y suite de vídeo en el script test | `3718fed` | **en `main`, sin desplegar** |
| Las reglas anti-IA llegan a la publicación | `15e29b6` | **en `main`, sin desplegar** |
| El catálogo de plantillas se puede consultar | `2558428` | **en `main`, sin desplegar** |
| El panel dice de dónde salió el sitio | `ae595b0` | **en `main`, sin desplegar** |
| La suite de platform deja de colgarse y de mentir | `ecc3778` | **en `main`, sin desplegar** |
| Cuatro deudas viejas, cerradas | `8b2eca6` | **en `main`, sin desplegar** |
| planVersion deja de ser un número libre (T-039) | `9b7c3cf` | **en `main`, sin desplegar · ver CONDICIÓN PARA DESPLEGAR** |

Los once están en `origin/main`, comprobado con `git merge-base --is-ancestor` (04-dic).
El despliegue **no se comprobó contra producción** en esta ronda: lo único anotado como
pendiente de desplegar era `b6e2de9`, y ninguno de estos once está marcado como desplegado.

### En el árbol, sin commitear — **descartar** (el usuario ya no los necesita)
- `deploy/coolify/llm-gateway.compose.yaml`
- `deploy/coolify/llm-gateway.compose.test.mjs`
- la sección nueva de `docs/runbooks/despliegue.md`
- la línea `test:coolify` de `package.json`
- `docs/PLAN-VIABLE.md` (nunca se rastrea)

### Abierto — en el orden que fijó el usuario

> #### CONDICIÓN PARA DESPLEGAR — antes de publicar `9b7c3cf`
>
> `9b7c3cf` cierra `planVersion` a `1 | 2`. Un documento guardado con `planVersion >= 3`
> (podía entrar por un `PUT` artesanal con el esquema viejo) deja ese sitio **sin poder
> guardar ni publicar**. Antes de desplegar, correr la consulta del mensaje de ese commit
> sobre `site_drafts` y la misma condición sobre `site_versions`:
>
> ```sql
> SELECT site_id, rev, doc->'design'->>'planVersion' FROM site_drafts
>  WHERE (doc->'design'->>'planVersion') ~ '^[0-9]+$'
>    AND (doc->'design'->>'planVersion')::int >= 3;
> -- la misma condición sobre site_versions
> ```
>
> Si devuelve filas, ese sitio no podrá guardar ni publicar hasta normalizar el campo.

| # | Tarea | Estado | Quién |
| --- | --- | --- | --- |
| 0 | **T-035: composición y fotografía de la portada** (detalle abajo) | **Publicado `b6e2de9`** (29-nov) · falta desplegar · Testing 7/7 · Security con reservas | — |
| 1 | Fase 2a: `site.js` (visor, contadores), CSP por página, secciones `pricing`/`team`/`hours` con datos de ejemplo | Testing ✓ · Security en curso | — |
| 7 | **Higiene de pruebas, no fallo de producto.** Las suites hacen `ALTER ROLE app_platform PASSWORD 'test'` a nivel de clúster y la restauran a NULL al salir; si `DB_TEST_URL` apunta a un clúster donde el rol ya existe, le machaca la contraseña | abierto (Security) | Constructor |
| 8 | `R6` de rutas del banco: **sin reproducir**, no «arreglado». Testing lo vio pasar en 8 corridas seguidas; el Constructor lo vio fallar una vez | abierto (intermitente) | Testing |

### T-035 — La portada no puede salir como plantilla (fotos + composición)

Diagnóstico del Arquitecto sobre `https://sitio-e06f43.zottaweb.site/` (28-nov, medido en Chrome;
capturas en `.capturas/2026-11-28-auditoria-visual/`). No es cuestión de gusto: son cinco causas
con línea de código.

| Síntoma medido | Causa |
| --- | --- |
| 1 sola foto en toda la página (`img: 1`) | `plan.ts:386` cuenta `photos?.gallery.length`; `plan.ts:425` **omite** la galería si es `< GALLERY_MIN` (3). La búsqueda devolvió menos de 3 y la galería se cayó **en silencio**. |
| `features--steps` dos veces seguidas | El comentario de `plan.ts:428-433` dice que `steps` está para «romper la racha» con «qué ofrecemos», pero en la página las dos secciones salen `--steps`. La intención no se cumple. |
| Columna derecha vacía en contacto | `contact--split` sin contenido para la segunda columna. |
| ~340 px de negro muerto entre secciones | padding acumulado; 5 de 7 secciones con uno o dos bloques de texto. |
| Regla dorada desalineada en el CTA | regla alineada al contenedor, titular centrado. |
| Bordes de campos al 22 % de opacidad | contraste insuficiente sobre `#141210`. |

**Criterios de aceptación (comprobables, no opinables):**

1. La portada publicada no sale con menos de **4 fotos** (1 hero + 3 de galería). Si la búsqueda
   devuelve menos de `GALLERY_MIN`, el planificador **reintenta** con la consulta de respaldo del
   sector y el banco (T-034) antes de degradar. `sin_fotos_suficientes` deja de ser un estado final
   aceptable en portada; si ocurre, queda escrito en el informe del borrador. **Cargar fotos no es
   tarea del dueño: el sistema las tiene que traer.**
2. Ninguna página repite la misma variante en dos secciones consecutivas. Prueba nueva en
   `lint-visual`: variante repetida consecutiva = fallo.
3. `contact--split` sin contenido para la segunda columna **colapsa a una columna**; nunca deja hueco.
4. Contraste de bordes de campos ≥ **3:1** sobre el fondo del tema.
5. La regla decorativa del CTA se alinea con el titular.
6. Cada punto con su prueba o su medición en el informe. Nada de «queda mejor».

**No entra:** tocar los ocho presets de tema, el gateway, ni reentrenar nada.

**Resolución del Arquitecto (29-nov).** La excepción `incluir_galeria_minimo_fotos` se acepta
**como medida transitoria, no como solución**. El Constructor tuvo que doblar `POLITICA_ADAPTACION`
porque las bases `carta`, `ficha` y `manifiesto` no declaran galería: eso es un hueco de plantilla,
no una licencia para que el código añada secciones por su cuenta. Mientras la excepción viva, la
prueba tiene que demostrar que **sin fotos no añade nada**. La cierra T-036. Si T-036 no se hace,
esto queda como deuda declarada, no como diseño.

**Pendiente de juicio:** el Constructor modificó 6 pruebas preexistentes para pasar
(`adaptacion.test.mjs`, `plantillas-anti-ia.test.mjs`, `theme.test.mjs`, 2 aserciones de
`apps/workers/test/design-job.test.mjs`, y una prueba roja previa de `packages/catalog-import`).
Toca pasarle: cambiar la prueba para que pase es como se tapan las regresiones. Testing dictamina
si cada cambio **debilita** la aserción o solo la corrige.

### Verificación de T-035 (Testing, 29-nov, `model-baize`, 7 trozos)

Un subagente nuevo por trozo, cada uno con una mutación que demuestra que la prueba falla
cuando el código se rompe. Los 7 en verde:

| Trozo | Qué se verificó | Resultado |
| --- | --- | --- |
| 1 | Contacto: un solo dueño de la decisión; `:has` fuera del layout | ✓ 0 reglas `:has` sobre `.contact`; mutación 5/6 fallos |
| 2 | Presupuesto de fotos cobrado antes de pedir, también en fallo | ✓ 6 llamadas por un solo embudo; máx. 5; mutación detectada |
| 3 | `plantillas-anti-ia`: el `continue` que saltaba la galería | ✓ rama positiva más estricta que en HEAD; 2 mutaciones la tumban |
| 4 | `design-job`: cota de peticiones y 1:1 de logs | ✓ 17/17; mutación «pidió 6 veces, presupuesto 5» |
| 5 | `theme.test` del renderer + huecos en 4 páginas × 12 temas | ✓ peor hueco 163,2 px; ninguna sección apretada |
| 6 | **Compatibilidad con sitios ya publicados** | ✓ clases y HTML **idénticos byte a byte**; ningún camino se salta `mergeOwnerContent` |
| 7 | Barrido del resto de pruebas + 3 paquetes + origen del copy | ✓ 2 modificados legítimos; 102/102 en verde |

**Ajustes finales (no bloquean la publicación):**
- La cota de peticiones se importa de `PRESUPUESTO_DE_PETICIONES`: si alguien la sube de 5 a 8,
  la prueba sube con ella. Falta una aserción literal `PRESUPUESTO_DE_PETICIONES <= 5`.
- Re-publicar un sitio antiguo **sí** le cambia el CSS global (espaciado, filete, bordes). La
  estructura y el HTML no cambian. Es el arreglo que pedíamos, pero es un cambio visible.
- `--pad-arriba` declarado solo lo aprovecha el hero: `section + section` machaca el resto.
  Cosmético mientras la hoja siga así.

**Riesgo abierto de la cadena:** las rutas OpenAI (`gpt-6.1-sol`, `gpt-5.6-sol`) dieron 4
`PI_AI_ERROR` seguidos el 29-nov; Testing se hizo con `model-baize` por decisión del usuario.

### Gateway
- **URL de consumo (interna, la que usa `workers`):** `http://llm-gateway:3001`
  (red `coolify`, alias `llm-gateway`). Estable entre despliegues.
- El nombre del contenedor lleva marca de tiempo y cambia en cada despliegue: no usarlo.
- La exposición pública está cerrada (confirmado por el usuario).


## Deudas anotadas, fuera de alcance por decisión del usuario
- Cobro y registro público de usuarios: **no se tocan** hasta que lo demás funcione.
- Caché de Unsplash y biblioteca de Pexels usan `.tmp` de nombre fijo (riesgo latente).
- El recorte puede partir un emoji en el tipo de negocio (cosmético).

## T-040 — La dirección de arte deja de ser un catálogo (decisión del Arquitecto)

**Diagnóstico corregido** (al leer `packages/renderer/src/theme-css.ts`, 809 líneas): no falta
CSS. La hoja ya tiene escala fluida con `clamp()`, filetes, tarjetas, cinco direcciones
tipográficas y variantes de hero. Lo que falta es que **sea distinta en cada sitio**: hoy es
una sola hoja para todos, parametrizada por seis perillas (`SiteTheme`: 3 colores, 3 radios,
2 números de espaciado, 3 escalas, 1 familia). Por eso todos los sitios son hermanos.

**Causa raíz de las últimas rondas:** T-035 (`incluir_galeria_minimo_fotos`), T-036 (retirar esa
excepción) y T-037 (copy por sector) no son tareas distintas: son excepciones que se acumulan
para compensar que el generador **elige** entre 24 plantillas en vez de **dirigir** la hoja.
Mientras eso no cambie, cada ronda producirá una excepción nueva y seguirá pareciendo que no
hay solución definitiva.

**La decisión:** una `DireccionArte` por sitio — un paquete **coherente** de ~20 decisiones
acopladas (tipografía: base, razón, pesos, tracking, medida; color: rampa de neutros y no 3
colores; espaciado: escala; densidad; radios y sombras; filetes y eyebrow; tratamiento de hero;
movimiento) que el generador propone y `theme-css.ts` consume. No son perillas sueltas: son
paquetes con nombre y motivo, registrados en el log de diseño como ya se hace con la plantilla.

**Slices, cada uno con algo que se puede mirar antes de seguir:**

| Slice | Qué | Criterio de aceptación |
| --- | --- | --- |
| T-040a | `DireccionArte` tipada + derivación determinista + `theme-css.ts` la consume | misma dirección dos veces → CSS idéntico; direcciones distintas → CSS distinto; contraste ≥ 4.5 intacto; 4 capturas de la misma portada con 4 direcciones |
| T-040b | Dos composiciones por base (editorial y asimétrica) sobre esa dirección | portada de cada base en sus dos composiciones, capturada |
| T-040c | Crítica en el bucle: `lint-visual` + captura antes de entregar | un sitio con defecto medible no sale sin aviso |
| T-040d | El catálogo deja de ser techo: queda de semilla y respaldo | regenerar un sitio publicado sigue siendo byte a byte compatible |

**Regla de parada:** mientras T-040 esté en curso **no se añade ninguna excepción nueva** a la
política de adaptación. Si una hace falta, el slice está mal cortado: se rehace el corte, no se
parchea la política.

## T-043 — El agente diseña: biblioteca completa + criterio para elegirla

**Decisión del operador (29-nov-2026), y es la que cierra el arco de estos días:** el agente
de diseño debe tener **todos** los elementos disponibles (animación, vídeo, carrusel, fotos,
y las combinaciones de todo eso) **y el criterio para decidir cuál usar en cada sitio**. Un
diseñador profesional no es quien más efectos pone: es quien elige bien y sabe cuándo no poner
nada. Hoy el generador no puede elegir porque no hay de dónde elegir — comprobado:

| Elemento | Estado real en el generador |
| --- | --- |
| Vídeo | **Cero**: ni `<video>`, ni iframe, ni YouTube/Vimeo en esquema, componentes ni hoja |
| Animación | **Dos** en total: `reveal-up` y `marquee` |
| Carrusel | Una galería con `scroll-snap` y ampliación al pasar el ratón; sin diapositivas, autoplay, flechas ni arrastre |
| Interacción | Ninguna; solo el visor y los contadores de la fase 2a |

### La biblioteca (el vocabulario, fijo y auditado)

Se construye **con los valores medidos de las fichas de `docs/referencias/`**, en tres capas:

1. **Medios**: vídeo de fondo con póster, vídeo en sección, foto a sangre, foto con máscara o
   degradado, galería, mosaico. Cada uno con su proporción, su tratamiento y su límite.
2. **Interacción**: carrusel con comportamiento real (diapositivas, intervalo, arrastre,
   flechas, puntos), pestañas, acordeones, ampliación de fotos, contadores, barras fijas.
3. **Movimiento**: entrada por bloques, desplazamiento, tiras, animación atada al scroll —
   cada efecto con disparo, propiedad, duración, curva y retardo, y respetando
   `prefers-reduced-motion`.

### El criterio (la decisión, y por qué no vuelve el problema de antes)

El espacio de expresión se amplía, la **forma de decidir no se deja al azar**:

- La elección se deriva de la dirección de arte del sitio (sector, tono, brief) y de lo que el
  negocio necesita vender. Va **dentro** de `DireccionArte`, no como catálogo aparte.
- Cada elección queda registrada con su motivo, como ya se hace con la plantilla y con
  `design_art_direction`.
- **T-040c la juzga**: la rúbrica comprueba que el elemento elegido encaja, no solo que exista.
  Un vídeo de fondo en la web de un notario suspende; una tira en movimiento en una clínica,
  también.
- Regla de mesura: por defecto **menos es más**. El movimiento y el vídeo se ganan, no se ponen
  por defecto.

### T-043a partida en fases (regla 7: órdenes cortas)

| Fase | Qué | Estado |
| --- | --- | --- |
| 1 | Dos variantes de foto en las secciones `image`: `sangre` y `mascara` | **aprobada** (Testing y Security APTO, `model-baize`) |
| 2 | Vídeo: fondo con póster y vídeo en sección, con `prefers-reduced-motion` | **aprobada y publicada** — `521e10a` |
| 3 | Galería y mosaico: proporciones, huecos y tratamiento | **aprobada y publicada** — `e2b82b0` |
| 4 | El criterio dentro de `DireccionArte` (T-043d) | **aprobada y publicada** — `182784b` |

Cada fase se aprueba antes de lanzar la siguiente, y la orden va **por debajo de 20 líneas**; si no
cabe, se parte en trozos numerados y **cada trozo va a un subagente nuevo** (reglas 7–9 de
`AGENTS.md`). Testing y Security van por `model-baize`. Las reglas 10–12 de `AGENTS.md` se
publicaron en `3076ffc`.

### Fase 1 — cerrada (Testing y Security APTO)

Qué hay: `IMAGE_VARIANTS = {sangre, mascara}` en `packages/ui-components/src/sections.tsx`, con la
clase servida por `claseDeSeccion` (una sola fuente: la que ya lee el planificador) y `ImageSection`
pintándola, también sin foto resuelta; reglas `.image.image--sangre` y `.image.image--mascara` en
`packages/renderer/src/theme-css.ts`.

**Defecto encontrado por Testing y corregido:** con `theme.direccion` activo, `direccionCss` (emitido
al final) devolvía el radio a la foto a sangre y a la máscara — `.image img{border-radius:var(--radio-foto)}`
(0,1,1) empataba con `.image--sangre img` (0,1,1) y ganaba por orden. Ahora las variantes son (0,2,1)
y ganan por especificidad sin reordenar la hoja. Cubierto por `test/image-cascada-direccion.test.mjs`,
que resuelve la cascada de verdad (`test/cascada.mjs`). El fixture byte a byte `css-base-t040a.json`
se regeneró: el delta son 3 selectores, +18 bytes por hoja, 36/36 coherentes.

**Deuda asumida:** sin prueba de desbordamiento horizontal en móvil para `sangre`, ni de la
separación con el bloque siguiente tras la máscara. Se sostiene que `img{width:100%}` no desborda y
que el `padding-block` de `section` deja el hueco, pero **no está medido**.

**Bloqueo cerrado (01-dic).** Security (media) señaló `theme-css.ts:952-954`, que interpolaba
`d.nombre`, `t.familia` y `d.color.familia` dentro de un comentario CSS, con el `<style>` sin
escapar: un `*/}` o `</style>` en esas cadenas inyectaba CSS en la hoja publicada. Se corrigió
**en el sumidero** (`textoComentario`), no en el esquema, y el fichero entero ya se publicó.

### Publicado en `main`: `334970b` (T-040a + T-043a fase 1)

`feat(diseño): dirección de arte derivada y variantes de imagen (T-040a, T-043a)`. 25 archivos,
commiteados con ficheros explícitos. Verificación previa en verde: renderer, design y `typecheck`.

**Deudas abiertas de T-043a (declaradas, no resueltas):**

| Deuda | Dónde | Estado |
| --- | --- | --- |
| `forma.radio` es declarativo: ningún consumidor lo lee; el radio real lo fijan `theme.radius` con `radioTarjetaPx`/`radioFotoPx` | `packages/site-schema/src/index.ts` | documentado en el campo, sin lector |
| `hero: "center"` emite su CSS por el `default` del switch, que es también el cajón de valores desconocidos: al añadir un séptimo héroe hay que revisarlo | `packages/renderer/src/theme-css.ts` | documentado en el enum, sin cambio |
| `panel.tsx:855` llama `themeCss` sin revalidar el documento | `apps/platform/ui/panel.tsx` | hallazgo BAJO de Security, autoimpacto del dueño |
| Sin medición móvil de la fase 1: desbordamiento horizontal con `sangre` y espaciado tras `mascara` | `packages/renderer/src/theme-css.ts` | sin medir |
| `text--${variant}` sigue concatenando un texto libre en la clase; es el mismo patrón que tenía la galería, cerrable igual (lista cerrada de variantes) | `packages/ui-components/src/sections.tsx:204` | hallazgo BAJO de Security, sin cerrar |
| El vídeo decorativo de la fase 2 no se ha probado contra un sitio publicado real (autoplay, respaldo, pausa) | `packages/renderer/src/theme-css.ts` | sin medir en producción |
| `bank-routes-verify` falla de forma intermitente por una carrera de la propia prueba, no por el código | `apps/platform/test/bank-routes-verify.test.mjs` | intermitente, sin arreglar |


### Orden de ejecución

Depende de las fichas: sin los valores medidos, la biblioteca sería inventada. Secuencia:
terminar las 45 fichas con `medios`/`interaccion`/`movimiento` → **T-043a** (medios),
**T-043b** (interacción), **T-043c** (movimiento) → **T-043d** (el criterio dentro de
`DireccionArte`) → **T-040b** (composición) → **T-040c** (crítica).

### Deudas de la T-042 (cerradas el 01-dic por indicación del operador)

**1. Ficha 45, dos cadenas pasadas de 400 caracteres.** Recortadas a 386 (héroe) y 387
(Projects) sin perder ni una cifra. En el primer intento **me equivoqué de índice** y sobrescribí
la cadena de la sección «Features — tres servicios» con el texto de Projects. Restaurada desde
`/tmp/arctit-partes/fix.json` (la copia de trabajo de esa ficha) y comprobado que hoy solo difieren
las secciones 0 y 3, que son los dos recortes buscados. Las 44 fichas están ahora entre 150 y 400
caracteres. Copia de seguridad completa en `/tmp/fichas-bak/`.

**2. Nivelación de estilo de las fichas 01–26: cerrada el 01-dic.** Las 245 cadenas llevan
`Receta:` al final y 154 llevan además `Defecto:`; las 91 que arrancaban por cifra empiezan ya por
sujeto. El subagente `nivel-1` murió sin escribir nada (tercera caída seguida de un subagente) y lo
hizo el Arquitecto por indicación del operador, con tres compuertas en cada ficha: conjunto de
números idéntico al original, multiconjunto de citas «…» idéntico, y solo `secciones[i].porQueFunciona`
tocado. **Tope de longitud: 150–460 caracteres en las fichas 01–26** (antes 150–400), decidido por el
operador porque el molde ocupa 45–80 caracteres; las fichas 27–45 siguen en 150–400 y la 45 queda sin
marcas por no estar en el alcance de las tandas.

**3. `docs/referencias/` sin rastrear en git.** Se commitea al cerrar la nivelación, con ficheros
explícitos y por el rol GitHub.

## T-044 — El panel se rehace entero (decisión del operador, 29-nov)

El panel actual (`apps/platform/ui/`, ~3100 líneas: `panel.tsx` 1024, `DesignChat.tsx` 578,
`builder.css` 498, `brand.css` 326, `StyleStart.tsx`, `BuilderHome.tsx`, `content-edit.ts`) **no es
bonito ni funcional**. No se retoca: se rediseña desde el flujo del cliente.

Flujo mínimo que debe resolver:
1. El cliente describe su negocio y sube (o elige) fotos.
2. **Ve de 3 a 4 propuestas distintas** a tamaño real, en escritorio y móvil, y elige una.
3. Edita sobre la propuesta elegida (texto, fotos, vídeo, secciones, color) viendo el resultado.
4. Publica.

Señal de aprendizaje: **solo la propuesta elegida suma peso** a sus recetas; las descartadas se
quedan igual (a otro cliente le pueden gustar). Las ediciones del cliente no son recetas: el
agente las observa y decide si un patrón repetido merece receta nueva (ver T-043).

Orden: se diseña después de que exista la biblioteca (T-043) y antes de la crítica (T-040c), porque
las 3–4 propuestas son el punto donde el cliente juzga. Primero un prototipo para que el operador
lo vea y lo apruebe; después se construye.

### T-044 — diagnóstico del panel actual y criterio del nuevo (29-nov)

El panel es **`@measured/puck` 0.20.2** (`apps/platform/ui/panel.tsx:3`) con nuestra marca encima:
un editor de bloques pensado para que un programador arme páginas, no para que un dueño de negocio
retoue la suya. Por eso no sirve. Fallos concretos vistos en pantalla:

| Lo que se ve | Por qué está mal |
| --- | --- |
| «Components / Page / Ruta /» | Habla en jerga de programa; el cliente no sabe qué es una ruta |
| Lista de piezas (Portada, Texto, Imagen, Galería, Ventajas, Precios, Testimonio **y** Testimonios) | Invita a construir desde cero, no a retocar lo que ya tiene |
| Biblioteca de imágenes con `45f9ff06`, `0d8de835` | Enseña el identificador interno, no el nombre; para usarla hay que **arrastrar** la miniatura a un campo o copiar el ID (`panel.tsx:864-872`) |
| «Título de la página» / «Descripción para buscadores» | Son datos de SEO, no lo que el cliente quiere cambiar |
| Página real al 56 % entre dos columnas | Lo importante es lo que menos sitio tiene |
| No se puede tocar la página | Todo va por formularios laterales |

**Criterio del editor nuevo:**
1. **La página ocupa la pantalla.** Sin columnas laterales permanentes.
2. **Se edita encima de la página**: pinchar el titular y escribir; pinchar la foto y elegir otra de
   la biblioteca con un clic (miniatura grande, nombre legible, sin arrastrar nada).
3. **Añadir es elegir, no construir**: «Añadir sección» ofrece secciones ya diseñadas en el estilo de
   esa página, nunca piezas sueltas.
4. **Cero jerga**: ruta y descripción para buscadores se van a «Ajustes».
5. **Publicar siempre visible**, y deshacer.
6. **Puck se retira**: el editor se hace sobre nuestro renderizador, que ya produce el HTML final.

**Primero un prototipo visual para que el operador lo apruebe**; después se construye.

### Orden de las fases que faltan (fijado por el operador)

1. **Terminar los templates**: las 45 fichas de `docs/referencias/` medidas y rellenas, y el juicio de
   diseñador sobre ellas.
2. **T-043** biblioteca de recetas: medios → interacción → movimiento → criterio dentro de `DireccionArte`.
3. **T-040b** composición, y **T-040c** crítica (con captura haciendo scroll y con foto real).
4. **T-044** panel nuevo: prototipo aprobado primero; incluye las 3–4 propuestas para elegir.
5. Deudas ya abiertas del tablero (T-036 … T-039, Fase 2b, lint-visual, etc.) cuando la base esté.

### T-044 — Biblioteca de imágenes (requisito del operador, 29-nov)

La biblioteca del editor muestra **todas** las imágenes que tenemos, **separadas por fuente**, con
**buscador único** que busca en todas a la vez («taza» → resultados de cada fuente, agrupados).

Fuentes: **Mis fotos** (subidas por el cliente) · **Banco propio** (`internal-photos`) ·
**Unsplash**. **Pexels queda descartado**: su API está suspendida (29-nov-2026, operador); no se
muestra ni se pide, y su código queda sin usar hasta que se reactive.

**Atribución obligatoria, visible en la propia biblioteca** (no solo en el sitio publicado):
- Unsplash: «Foto de <fotógrafo> en Unsplash», con enlace al **perfil del fotógrafo** y a Unsplash,
  ambos con `utm_source=<nuestra app>&utm_medium=referral`. Al **usar** una foto se llama a su
  `download_location` (ya implementado en `apps/platform/src/unsplash.ts:320`). Las imágenes se
  sirven desde las URLs de Unsplash (hotlink), no se re-alojan.
- ~~Pexels~~ (descartado por API suspendida).
- Ya se guarda lo necesario: `photographer`, `photographerUrl`, `url` y `downloadLocation`
  (`unsplash.ts:165-181`, `pexels.ts:42-67`). Falta **mostrarlo** y añadir los `utm`.

Por qué importa: cumplir sus directrices es lo que permite pedir a Unsplash el paso a **producción**
(más peticiones por hora que el límite de demostración). Mostrar autor y perfil en la biblioteca es
parte de lo que revisan.

Presentación: miniatura grande, nombre legible (no el identificador interno), clic para usar (sin
arrastrar), filtro por fuente, y la búsqueda aprovecha la caché del banco antes de pedir a la API.

### T-045 — Fuentes de imágenes libres para no depender de Unsplash (requisito del operador)

La biblioteca del editor no puede colgar de una sola API. Fuentes a integrar, con lo que exige cada una:

| Fuente | Clave | Licencia | Qué implica para nosotros |
| --- | --- | --- | --- |
| **Banco propio** (`internal-photos`) | no | nuestra | Siempre primero: cero dependencia y cero riesgo |
| **Openverse** (`api.openverse.org/v1`) | no (OAuth2 opcional para más cuota) | **varía por imagen** (CC0, PDM, CC-BY, CC-BY-SA) | Es un agregador: hay que **mostrar la licencia de cada foto** y filtrar con `license_type=commercial` / `license=cc0,pdm`. Sin clave funciona para uso ligero |
| **Wikimedia Commons** (`commons.wikimedia.org/w/api.php`) | no | **varía por archivo** (mayoría CC-BY-SA) | `User-Agent` descriptivo obligatorio; hay que leer la licencia de cada archivo. Muy bueno para sitios, comida, plantas y lugares reales |
| **Pixabay** (`pixabay.com/api/`) | sí, gratis | Pixabay License: uso comercial sin atribución | **Prohíbe redistribuir sus imágenes como biblioteca competidora.** Antes de integrarla hay que confirmar que mostrar sus fotos para elegir y publicarlas en la web del cliente no cae en esa prohibición |
| **Unsplash** | sí | Unsplash License | Atribución y aviso de descarga; es la que ya tenemos |
| ~~Pexels~~ | — | — | Descartada: API suspendida |

Reglas de diseño para la biblioteca (T-044):
- **Toda foto lleva su fuente y su licencia**, y la interfaz la muestra. Con Openverse/Wikimedia es obligatorio por licencia, no opcional.
- Si la licencia exige atribución (CC-BY, CC-BY-SA), el sitio publicado **tiene que llevarla** donde va la foto o en el pie. Si no la lleva, esa foto no se ofrece.
- Preferencia de orden al proponer: banco propio → CC0/dominio público → CC-BY → Pixabay/Unsplash.
- Nunca se re-alojan imágenes de terceros; se enlazan desde su origen salvo que su licencia permita copiarlas.

Antes de integrar Pixabay u Openverse: revisar sus términos vigentes en el momento de la integración y dejarlo escrito.

## T-042 — Juicio de diseñador de las fichas (`porQueFunciona`), cerrado el 01-dic

Estado inicial comprobado por lectura el 01-dic, dentro de cada `secciones[i]`:

| Fichas | Secciones con juicio | Sin juicio |
| --- | --- | --- |
| 01–05 | 57 | — |
| 45 arctit | 10 | — |
| 06–44 | 0 | 355 |

Estado final comprobado por lectura el 01-dic, tras los cuatro lotes:

| Fichas | Secciones | Con juicio | Sin juicio |
| --- | --- | --- | --- |
| 44 fichas | 422 | **422** | **0** |

Total 422 secciones en 44 fichas; la 15 (veltro) no existe como fichero.

**Quién lo hace:** Constructor Senior, `pateway1` / `claude-opus-5-5`, sin navegador.
**Formato:** `/tmp/porque/tanda-N.json`, el `slug` como clave y un array de cadenas en el mismo
número y orden que `secciones`, de 150 a 400 caracteres cada una, apoyadas sólo en lo ya medido.
`/tmp/porque/tanda-1.json` (01–05) sirve de patrón de formato.

| Tanda | Fichas | Secciones | Fichero | Estado |
| --- | --- | --- | --- | --- |
| 1 | 01–05 | 57 | `tanda-1.json` | entregada |
| 2 | 06–10 | 45 | `tanda-2.json` | **entregada y aprobada** (312–370 car., 45/45) |
| 3 | 11–14, 16 | 50 | `tanda-3.json` | **entregada y aprobada** (325–396 car., 50/50) |
| 4 | 17–21 | 44 | `tanda-4.json` | **entregada y aprobada** (343–400 car., 44/44) |
| 5 | 22–26 | 49 | `tanda-5.json` | **entregada y aprobada** (326–398 car., 49/49) |
| 6 | 27–31 | 41 | `tanda-6.json` | **entregada y aprobada** (324–399 car., 41/41) |
| 7 | 32–36 | 48 | `tanda-7.json` | **entregada y aprobada** (296–393 car., 48/48) |
| 8 | 37–41 | 45 | `tanda-8.json` | **entregada y aprobada** (317–395 car., 45/45, marcas 45/45) |
| 9 | 42–44 | 33 | `tanda-9.json` | **entregada y aprobada** (33/33, marcas 33/33) |

**Juicio cerrado el 01-dic:** 43 fichas cubiertas exactamente una vez, 412 cadenas producidas
(57 de la tanda 1 + 355 de la 06–44), y ninguna ficha con menos cadenas que secciones. La fusión se
hizo por lotes de diez fichas porque 38 ficheros de ~30 KB no caben en un solo subagente.

| Lote | Fichas | Secciones | Estado |
| --- | --- | --- | --- |
| A | 06–14, 16 | 95 | **fusionado y aprobado** (literal, 95/95, modos intactos) |
| B | 17–26 | 93 | **fusionado y aprobado** (literal, 93/93, modos intactos) |
| C | 27–36 | 89 | **fusionado y aprobado** (literal, 89/89, métodos mixtos: 5 por reserialización, 5 por sustitución textual) |
| D | 37–44 | 78 | **fusionado y aprobado** (literal, 78/78, sustitución textual del hueco i-ésimo, reversibilidad comprobada, modos 644 intactos) |

El lote D se cayó dos veces en subagente (primera: sin escribir nada; segunda: `fusion-d2` murió sin
mensaje de cierre) y lo fusionó el Arquitecto por indicación del usuario el 01-dic. Reparto de
secciones comprobado: 11/7/13/9/5/11/12/10.

**Fusión cerrada el 01-dic: 44 fichas, 422 secciones, 422 con juicio, 0 huecos.**

Los `ref-*.json` **no están rastreados en git** (`git status` da `?? docs/referencias/`), así que un
error de fusión no se deshace con `git checkout`. La única copia de seguridad del lote fusionado es
`/tmp/porque/tanda-N.json`, que se conserva hasta que termine la fusión entera.

### Deriva de formato entre tandas (comprobada el 01-dic, 12:50)

El patrón de la tanda 1 es prosa con sujeto explícito y sin etiquetas. A partir de la 4 el texto se
volvió telegráfico y sin sujeto, y las tandas 6 y 7 acabaron en el molde fijo «Receta: … Defecto: …»:

| Tanda | Cadenas | con «Receta:» | con «Defecto:» | empiezan por cifra |
| --- | --- | --- | --- | --- |
| 1 | 57 | 0 | 0 | 6 |
| 2 | 45 | 3 | 1 | 0 |
| 3 | 50 | 5 | 6 | 7 |
| 4 | 44 | 0 | 0 | 33 |
| 5 | 49 | 0 | 0 | 45 |
| 6 | 41 | 41 | 41 | 41 |
| 7 | 48 | 48 | 48 | 48 |

El contenido es bueno en las siete (cifras de la ficha, receta y defecto separados); lo que cambia es
el envoltorio. **Decisión:** el molde de 6 y 7 es el mejor para T-043, porque «Receta:» y «Defecto:» se
pueden extraer de forma mecánica. Se fija para las tandas 8 y 9, con una corrección: **sujeto explícito
al principio** (qué parte de la página se juzga) en vez de empezar por la cifra. Las tandas 1–5 se
igualan en el pase de fusión, no rehaciéndolas.

Después: fusionar cada tanda en su `ref-*.json` (fichero nuevo + reemplazo, nunca `edit` sobre el
JSON grande) y actualizar `COLA.md` e `INDICE.md`.

### Fusión de las tandas — orden ya redactada, sin lanzar

Quién: **Constructor** `constructor` / `claude-sonnet-5`. Una sola pasada por ficha, y una ficha por
subagente si el JSON pasa de 40 KB.

Reglas de la orden:
1. Lee el `ref-NN.json` y `/tmp/porque/tanda-N.json`; escribe **fichero nuevo** `ref-NN.json.nuevo`
   y sólo al final lo mueve encima. `edit` sobre estos JSON está prohibido.
2. Escribe `secciones[i].porQueFunciona` con la cadena `i` y **no toca nada más**: ni `detalle`, ni
   `defectos`, ni el orden de las claves, ni la codificación de acentos.
3. Antes y después, cuenta claves de la ficha y secciones, y compara que el resto del objeto es
   idéntico (`json.dumps(sin porQueFunciona, sort_keys=True)` igual en ambos lados). Si cambia algo
   más, se revierte y se avisa.
4. Valida que las 422 secciones quedan con `porQueFunciona` no vacío y de 150–400 caracteres, y que
   ningún array tiene más o menos elementos que antes.
5. Los cuatro `ref-*.json` con permisos `-rw-------` (01–05, 45 y otros) mantienen el modo al
   reemplazar; si no, se repone.

Al cerrar la fusión, actualizar `COLA.md` (la línea de cada ficha y el recuento «Pendiente 06–44») y
`INDICE.md` si cambia alguna columna. Los dos los toca un subagente, no yo.

### Respuestas del operador que faltan en el juicio ya escrito
- **01 farmhub:** recoger la cabecera `absolute` de 124 px que pasa a `fixed` entre 200 y 300 px de
  scroll (88 px, `rgb(31,78,61)`, ~500 ms) y **no vuelve a transparente al subir**; y que el vídeo
  es un iframe de YouTube inyectado al pulsar, se cierra con la X y con el fondo pero **no con
  Escape**, sin bloquear el scroll y sin devolver el foco.
- **16 folio-topaz:** recoger en `queNosFalta` la cabecera-píldora medida (1.152×68 px a scroll 0 →
  896×70 px, radio 16, blanco al 50 % y `blur(16px)` desde ~50 px, y «Login»+«Sign Up» sustituidos
  por un «Get Started» de 100×32 px en .3 s), hoy sólo descrita con números en `navegacion`.

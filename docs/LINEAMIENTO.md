# Lineamiento de producto — Diseñador de páginas con AI

> Arquitectura. **Sin código.** El motor de diseño es **Hallmark** (`~/.agents/skills/hallmark`,
> v2.0.0, instalado y probado en este equipo), no ui-ux-pro-max.

---

## 1. En una línea

El cliente describe su negocio, recibe **3 direcciones de diseño reales** (Hallmark reparte 3
temas de 50, cada uno un material distinto), escoge una, y edita su página conversando con la AI
o seleccionando bloques a mano. Se publica como página estática.

## 2. Por qué Hallmark y no un generador casero

Hallmark ya resuelve, y mejor, lo que iba a ser nuestro diferenciador:

| Pieza | Qué aporta | Consecuencia para nosotros |
|---|---|---|
| `theme.mjs deal` | reparte **3 temas** de un catálogo de 50 materiales (paleta, tipografía, superficies, textura, componentes) | nuestro "3 templates" es la salida de `deal`, no diseño propio |
| `theme.mjs draw` | reparte la **anatomía** de la página (forma, hero, nav, footer, dónde va la acción) y evita que dos builds converjan | el diseño no se repite entre clientes |
| **Floor** (16 reglas) | piso duro anti-slop: tokens obligatorios, sin `transition: all`, sin itálica dentro de un titular romano, sin métricas/testimonios/logos inventados, hero visible a 1280×800, ~80 palabras por pantalla | estas reglas **reemplazan** la lista anti-slop que yo había escrito |
| `sloplint.mjs` | lint real: estático + render a 8 anchos | es nuestra puerta de calidad automática |
| `references/anatomy.md` | dónde pone la acción cada categoría (reservar, comprar, suscribir) | el CTA deja de ser "un botón al final" |
| **Reflex / Finish** | defaults del modelo, renunciables con razón registrada; detalle de oficio | criterio de revisión, no de bloqueo |

**Lo que Hallmark no hace y es nuestro trabajo:** el chat del cliente, el editor visual, la
persistencia por cliente, la publicación, y marcar qué partes de la página son editables.

## 3. Consecuencia arquitectónica (la decisión importante)

Hallmark construye **HTML/CSS autocontenido con tokens**, no un JSON de secciones. Por eso el
contrato central deja de ser "esquema cerrado de secciones" y pasa a ser:

> **La página se construye una vez con Hallmark y queda marcada con slots editables.
> La AI conversacional solo edita slots y orden; nunca CSS ni HTML.**

### Contrato de slots (extensión nuestra al Floor, regla 17)

Todo bloque que la AI o el cliente puedan tocar lleva marcas:

- `<section data-block="hero" data-block-id="b1">` — bloque reordenable.
- `data-slot="headline"` + `data-slot-type="text|rich|image|list|price|cta"` + `data-slot-max="70"`.
- `data-required="phone"` — dato del negocio que el cliente debe aportar; si falta, se muestra
  como hueco y aparece en el panel de faltantes.

Sin estas marcas el editor no ofrece el bloque, y `sloplint` no lo revisa como editable.

### Modelo de datos por página

```
clientes/<slug>/
  page.html        # construido por Hallmark, con stamp y slots
  tokens.css       # tokens del tema (única fuente de color y tipografía)
  base.css
  assets/          # fotos del cliente + créditos de las de librería
  manifest.json    # tema, deal, stamp, bloques, slots, faltantes, versiones
```

`manifest.json` describe; **`page.html` manda**. El render publicado es el HTML + CSS, sin
runtime. El editor reconstruye el árbol de bloques leyendo el DOM.

## 4. Módulos

```
[Brief] → [Triada: 3 temas] → [Build Hallmark] → [Editor de slots] ⇄ [Chat] → [Publicar]
```

| Módulo | Responsabilidad | No hace |
|---|---|---|
| **Brief** | 7 campos (negocio, sector, ciudad, oferta, tono extremo, CTA, material disponible) | no diseña |
| **Tríada** | corre `deal`, muestra los 3 temas con su imagen de referencia y una frase de para-quién | no genera la página todavía |
| **Build** | un run de Hallmark por tema elegido: hero primero, luego secciones, `sloplint` hasta 0 FAIL, stamp | no publica |
| **Editor** | árbol de bloques, selección, edición de slots, reordenar, variantes permitidas, undo | no escribe CSS |
| **Chat** | propone patches de slots/orden/re-tema; pregunta lo que falta; nunca inventa datos | no genera HTML |
| **Publicar** | estático, imágenes optimizadas, metadatos, 404, dominio | no edita |

## 5. Triada: cómo se eligen los 3

Dos modos, y esta es la única decisión de producto que falta cerrar:

- **A · Tríada ancla (propuesta):** 3 temas fijos por arquetipo de cliente, siempre los mismos y
  ya construidos: autoridad → `editorial`, producto/SaaS → `dusk`, negocio local → `pasteup`.
  Rápido, predecible, barato. Botón secundario "ver otros temas" que corre `deal`.
- **B · Deal puro:** los 3 salen de `theme.mjs deal` según el brief. Más variedad, más coste, y
  el cliente puede recibir un tema que no encaja con su sector.

Recomiendo **A con escape a `deal`**: el negocio vende páginas, no sorpresas.

## 6. Chat: especificación

**Entrada:** mensaje + `manifest.json` + HTML con slots + brief.
**Salida:** `patch` | `ask` | `explain`.

| Herramienta | Efecto | Validación |
|---|---|---|
| `set_slot` | texto, precio, enlace, imagen, ítem de lista | tipo + `data-slot-max` |
| `reorder_blocks` | mueve bloques | hero primero, footer último, ≤ 9 bloques |
| `toggle_block` | oculta/muestra un bloque existente | no puede inventar bloques nuevos |
| `swap_theme` | migra a otro tema conservando slots | mapeo por `data-slot`; reporta lo que se pierde |
| `regenerate_block` | pide al agente rehacer **un** bloque | una sola pasada, `sloplint --stage page` después |
| `publish` | publica | confirmación humana |

**Reglas duras:** un cambio estructural por turno · nunca inventa teléfono, precio, reseña,
cifra ni logo (Floor 8 lo prohíbe y `sloplint` lo detecta) · propuesta con diff antes de aplicar
cuando toca ≥ 3 bloques o cambia tema · todo reversible con versiones · respuesta ≤ 3 frases.

**Prohibido en el prompt del chat:** reescribir el CSS, tocar `tokens.css` a mano, añadir
familias tipográficas, cambiar el stamp, o "mejorar el diseño" sin que se lo pidan.

## 7. Anti-slop y contenido de relleno

No escribimos lista propia. Se aplica el Floor de Hallmark tal cual, más tres reglas de producto:

1. Toda página entregada tiene el **stamp** en la primera línea del CSS (tema, deal, decisiones).
2. `sloplint --render` en **0 FAIL** antes de publicar; los REFLEX se corrigen o se renuncian por
   escrito con motivo.
3. **Contenido de relleno: permitido y marcado.** Los 3 previews de la tríada se llenan con copy,
   cifras, testimonios y logos inventados para que se vean como páginas terminadas. Cada dato
   inventado lleva `data-demo="true"`, se lista en `manifest.json → demo[]` y el editor lo muestra
   con la etiqueta "contenido de ejemplo". Nada inventado sale a producción sin que el cliente lo
   vea marcado y lo apruebe: al publicar, cada `data-demo` es una advertencia bloqueante con dos
   salidas, reemplazar o publicar aceptando el ejemplo.

Hallmark prohíbe inventar (Floor 8) y su lint solo detecta **7 formas** de métrica (`99.9%`,
`12,000+ users`, `10x faster`, `3x`, `trusted by N`, `saves N hours`, `+N% conversión`): esas
salen como **WARN 46a**, no como FAIL, así que se confirman con motivo "contenido de ejemplo" en
la lista de renuncias. Los logos y los nombres de clientes no se detectan estáticamente: por eso
la marca `data-demo` es obligatoria, no opcional.

## 8. Editor

- Lienzo aislado (iframe) con el HTML real; selección por bloque con contorno y nombre.
- Inspector: slots del bloque, tipo, límite de caracteres, requeridos faltantes.
- Edición inline solo en slots `text`/`price`; Esc cancela, Enter confirma.
- Reordenar por arrastre **solo** entre `data-block`; el orden inválido se rechaza con motivo.
- 3 anchos (375 / 768 / 1440) sobre el mismo HTML. Undo/redo por operación. Versiones nombradas.
- Estados: vacío, construyendo (progreso del run, no spinner), error de lint (mensaje + regla).

## 9. Publicación

Salida estática: `page.html` + CSS + assets, WebP/AVIF con dimensiones, `<title>`/description/OG,
sitemap, 404. Meta: **LCP < 2.5s, CLS < 0.1, INP < 200ms**, Lighthouse ≥ 90. Sin JS de terceros.

## 10. Criterios de aceptación

1. Brief de 7 campos ⇒ 3 previews, cada uno con material distinto (papel, tipografía y color
   diferentes entre sí), sin datos inventados, en < 10s con builds pre-generados.
2. Cada preview pasa `sloplint` en **0 FAIL** y su `page.html` abre sin JS.
3. El stamp está en la línea 1 del CSS de cada página, con tema y deal.
4. Los 3 previews se distinguen a simple vista: en test ciego, 4 de 5 personas aciertan el
   arquetipo de cada uno.
5. "Cambiá el titular a …" ⇒ `set_slot`, cambia solo ese texto, undo exacto.
6. "Poné un teléfono 300 123 4567" ⇒ se escribe en el slot y desaparece de faltantes.
7. Pedir algo que el Floor prohíbe en la página publicada (degradado morado, `transition: all`)
   ⇒ se rechaza y se explica en una frase. Un dato de ejemplo sí se acepta: se escribe marcado
   `data-demo` y aparece la advertencia de publicación.
8. Editar a mano y luego chatear ⇒ el cambio manual sobrevive.
9. Recargar el editor ⇒ mismo estado.
10. Publicar ⇒ 0 enlaces rotos internos, Lighthouse ≥ 90, móvil sin scroll horizontal.

## 11. Dependencias reales (verificadas en esta máquina)

- Skill en `~/.agents/skills/hallmark` (copiada del repo, sin hook de edición). ✅
- `theme.mjs deal` probado: devuelve 3 temas con imagen y postura. ✅
- 50 temas, 21 macroestructuras, 102 archivos de tema. ✅
- **Chromium:** no hay `google-chrome` en el PATH; el binario utilizable es el de Playwright,
  `/root/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome`. ✅
- `puppeteer-core` instalado global (`/root/.npm-global/lib/node_modules`). ✅
- Como se corre como root, Chromium necesita `--no-sandbox`: se resuelve con el envoltorio
  `/root/.local/bin/chrome-nosandbox` (no se parchea el skill, para poder actualizarlo).
- Variables de entorno para el tier render:
  `CHROME_PATH=/root/.local/bin/chrome-nosandbox` y
  `HALLMARK_PUPPETEER=/root/.npm-global/lib/node_modules/puppeteer-core`. ✅
- **Tier `--render` probado:** mide a 320 / 375 / 1440 / 1920 y reporta scroll horizontal, hero
  fuera del pliegue, slots colapsados y contenedor sin tope. ✅
- `imagegen`/comps requieren `TOGETHER_API_KEY`; **no** se usan en v1 (fotos del cliente y la
  librería de 755 fotos con licencia y crédito).

Con esto F1 no tiene bloqueos de entorno.

## 12. Fases y modelos

Un subagente por vez. Confirmar modelo antes de cada tanda.

| Fase | Trabajo | Modelo |
|---|---|---|
| F1 | Shell: brief, tríada, build de los 3 temas ancla con slots, stamp y `data-demo`; `sloplint --render` limpio | **sonnet 5** |
| F2 | Editor: parseo de bloques/slots, selección, inspector, inline edit, reorder, undo, persistencia | **sonnet 5** |
| F3 | Chat con las 6 herramientas y validación de patches | **sonnet 5** |
| F4 | Faltantes, assets del cliente, publicación estática, metadatos | **sonnet 5** |
| F5 | QA: `sloplint --render` en los 3, Lighthouse, E2E, subir a GitHub | **haiku 5.5** |

Skills por fase: F1 `hallmark` (obligatoria) · F2 `emil-design-eng` · F3 `copywriting` · F5
`playwright-skill`. `unslop-ui` queda de repuesto: el Floor ya cubre casi todo lo que detecta.

## 13. Fuera de alcance v1

Multi-página, blog, e-commerce, CMS, CSS del cliente, generación de imágenes por AI, colaboración
en tiempo real.

## 14. Lo que Hallmark ya ofrece (según usehallmark.com) y cómo lo usamos

Catálogo: **50 temas** (20 editorial, 12 modern-minimal, 9 atmosférico, 9 lúdico).

| Lo que promete el sitio | Estado | Cómo entra en nuestro producto |
|---|---|---|
| Instalar en una línea, corre en Claude Code / Codex / OpenCode | ✅ hecho aquí | instalado por copia del repo en `~/.agents/skills/hallmark` |
| Reparte **3 temas** que encajan con el prompt | ✅ verificado | es nuestra pantalla de tríada, sin diseñar nada propio |
| Modo **custom** (sin tema, diseña desde el prompt) | ✅ disponible | escape para clientes que rechazan los 3 y traen marca fuerte |
| **Anatomía distinta en cada build** (secciones y orden) | ✅ en el skill | evita que los sitios de dos clientes se parezcan |
| Pregunta por material y no lo inventa | ⚠️ nosotros lo invertimos | previews con contenido inventado y marcado; ver §7 |
| Lint en navegador real + revisión con ojos frescos | ✅ `sloplint --render` | puerta de calidad antes de publicar |
| `redesign` de un sitio existente conservando contenido, enlaces y formularios | ✅ disponible | **v1.1**: servicio de rediseño para clientes que ya tienen web |
| `audit` de una página o carpeta, solo informe | ✅ disponible | herramienta interna de preventa: auditar la web del prospecto |
| Captura la app real desde URL o carpeta (corre y saca capturas) | ✅ `capture.mjs` | para clientes SaaS: el hero muestra su producto, no un mockup |
| Sigue un sistema de diseño: lee tokens y `design.md` | ✅ | modo "marca del cliente": inyectamos su paleta y tipografía |
| 755 fotos con licencia, con crédito; sin API key | ✅ | relleno visual de previews y de clientes sin fotos |
| Dos personas no obtienen la misma página | ✅ por el `draw` | argumento de venta: no vendemos plantilla repetida |

**Contradicción a resolver, no a esconder:** el sitio insiste en que nunca inventa números ni
pruebas sociales; el Floor 8 lo prohíbe. Nuestra política (§7) lo permite **solo** en previews,
marcado con `data-demo` y con advertencia bloqueante al publicar. Si el cliente publica con datos
de ejemplo, es su decisión registrada, no un descuido del sistema.

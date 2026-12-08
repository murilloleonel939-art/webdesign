# Pendientes y decisiones abiertas de F1

> Fecha: 8 de diciembre. Fase F1: shell, brief, tríada y build. **Sin** editor, chat ni publicación.

Todo lo de abajo está separado en **lo comprobado** (con el comando y su salida) y **lo que creo**
o dejé pendiente con su motivo real.

---

## 1. Renuncias escritas que van en el stamp de cada página

`sloplint` cuenta los `data-slot` de **texto** como si fueran huecos de imagen. Como este proyecto
marca *cada* texto editable (contrato de slots, `LINEAMIENTO.md` § 3), dos gates de relleno saltan
por diseño y se renuncian **por escrito en el CSS de cada página**, no se silencian:

| Gate | Qué dice | Por qué se renuncia |
|---|---|---|
| `68` | «más de 5 slots vacíos en una página» / «4 en una fila» | los 14 a 21 `data-slot` de cada página son texto, filas y precios del contrato del editor; ninguno espera una imagen |
| `81` | «imagen vacía» en un bloque de más de 160 × 120 | el titular y otras cajas marcadas llevan texto real dentro, no un degradado |

El texto de cada renuncia está en las líneas 2 a 6 de `templates/*/page.css` y nombra la página.
`dusk` suma una **`dismissed 29`**: el vidrio es el material declarado del tema Dusk (con su borde
iluminado y la pizarra debajo), y gate 29 apunta a brillos inventados, no al vidrio del catálogo.

**Comprobado:**
```
templates/editorial/page.html
  WAIVED 68 · WAIVED 68 · WAIVED 81
sloplint: 0 FAIL, 0 WARN, 3 WAIVED across 1 file(s).

templates/dusk/page.html
  WAIVED 68 · WAIVED 68 · WAIVED 81
  DISMISSED 29
sloplint: 0 FAIL, 0 WARN, 3 WAIVED, 1 DISMISSED across 1 file(s).

templates/pasteup/page.html
  WAIVED 68 · WAIVED 68 · WAIVED 81
sloplint: 0 FAIL, 0 WARN, 3 WAIVED across 1 file(s).
```

---

## 2. `sloplint --render` sin `--genre` en `dusk`

Si se corre `sloplint` sobre `dusk` **sin** `--genre modern-minimal`, aparecen dos REFLEX y tres
WARN que no existen con el género declarado:

```
templates/dusk/tokens.css
  REFLEX 7b :14 pure #fff: --color-light: oklch(100% 0 0) (:root)
  REFLEX 22 :14 zero-chroma oklch(100% 0 0) (--color-light on :root)
```

No es un defecto de la página: ese `--color-light: oklch(100% 0 0)` lo escribe **el scaffold del
tema Dusk** y `sloplint` lo exime cuando el género es `modern-minimal` (`check22` y la línea del
tier estático: `if (isWhite && ctx.genre === 'modern-minimal') continue;`). El dueño del token es el
skill, no este proyecto, y el stamp declara el tema y su género; por eso la verificación canónica
—la que corre `npm run templates` y `npm test`— pasa `--genre modern-minimal`, igual que el barrido
de Hallmark (`sloplint <files> --genre <genre> --render`).

**Creo** (no lo comprobé) que tocar `tokens.css` para bajarle el blanco al tema rompería el borde
iluminado del vidrio que el propio tema define. Si el arquitecto prefiere un `--render` desnudo
limpio, la salida es editar el tema **en el skill** o declararlo en un `design.md`, no aquí.

---

## 3. El hero de `editorial` cambió de postura: Corridor → Ledge

`theme.mjs draw` repartió `Corridor` (una columna centrada que llena la pantalla). Con el titular
del **cliente** —de largo variable— eso rompe una de dos reglas de Floor según el caso:

- titular corto: queda un hueco muerto de 200 px bajo el contenido (`REFLEX 79`);
- titular largo: la acción cae bajo el pliegue de 1280 × 800 (`FAIL 44b`, comprobado con un brief de
  160 caracteres).

Se cambió a **`Ledge`** (campo alto arriba, el titular apoyado en la base), que es la postura que el
propio `layout.md` § 6 da a las páginas cuyo contenido es texto, y queda anotado en el stamp:
`hero: Ledge · el draw repartió Corridor, que se cambia aquí…`. Además el build aplica la regla de
tamaño por longitud de `craft.md` § 1: titular de más de 50 caracteres baja a `--text-display-s`
(clase `hero__long`) y el corredor se angosta a 30rem.

**Comprobado** con cuatro briefs distintos por el pipeline real (`0 FAIL 0 REFLEX` en los cuatro):

```
oferta larga con comas → editorial: 0 FAIL 0 REFLEX 0 WARN
oferta de una sola tirada de 160 → editorial: 0 FAIL 0 REFLEX 0 WARN
producto corto → dusk: 0 FAIL 0 REFLEX 2 WARN
local → pasteup: 0 FAIL 0 REFLEX 0 WARN
```

---

## 4. «Los 3 templates» son tres temas ancla preconstruidos, no un generador

En F1 el build de un cliente **rellena** la página ancla de su arquetipo con las palabras del brief
(negocio, ciudad, oferta, acción) y conserva todo lo demás marcado como ejemplo. Lo que **no** hace
todavía:

- **no** corre `theme.mjs draw` por cliente para repartir una anatomía distinta (el `draw` está
  registrado en el stamp y en `manifest.deal`, pero la anatomía de la página es la del ancla);
- **no** construye páginas para los temas que salen de `deal` en «ver otros temas»: esa pantalla
  muestra la **referencia** del tema (imagen, familia tipográfica, papel, acento, postura), que es lo
  que `LINEAMIENTO.md` § 4 pide del módulo Tríada («no genera la página todavía»).

Construir una página nueva a partir de un tema cualquiera del catálogo es trabajo de F2/F3 con el
pipeline de generación por bloques.

**Consecuencia honesta:** dos clientes del mismo arquetipo reciben la misma estructura. El
argumento de venta «dos personas no obtienen la misma página» **no** se sostiene todavía en F1.

---

## 5. Lo que falta por diseño (F2 a F4)

| Pieza | Estado |
|---|---|
| Editor de slots (selección, inspector, reorder, undo) | no empezado (F2) |
| Chat con las 6 herramientas y validación de patches | no empezado (F3) |
| Publicación estática, metadatos, 404, dominio | no empezado (F4) |
| Datos reales del cliente (fotos, teléfono, horario, NIT) | se piden en el panel de faltantes; la carga de archivos es F4 |

---

## 6. Detalles de entorno comprobados

- **Chromium:** el tier `--render` usa `/root/.local/bin/chrome-nosandbox` y
  `HALLMARK_PUPPETEER=/root/.npm-global/lib/node_modules/puppeteer-core`, centralizados en
  `server/src/hallmark.ts` (`RENDER_ENV`). El backend los inyecta en cada `execFile`, así que
  `npm test` no necesita exportarlos a mano.
- **Red:** `theme.mjs photos` descarga de Wikimedia Commons; las 4 fotos de este proyecto están en
  el repo y se citan en el pie de su página (gate 76 exige crédito y lo tiene).
- **npm:** `npm --prefix web install` avisa que `esbuild@0.28.2` tiene un `postinstall` no aprobado;
  aun así `vite build` y `vitest` funcionan (comprobado). Si el CI lo bloquea, hay que aprobar ese
  script explícitamente.

---

## 7. Riesgos conocidos que no llegué a cubrir

1. **Titulares sin conectores:** si un brief trae una oferta de más de 88 caracteres sin comas ni
   «con/para/sin/que», el titular se corta con puntos suspensivos y puede quedar raro. Probado hasta
   157 caracteres por el camino feliz (corta por coma), no con todos los casos.
2. **Solo 4 briefs probados** en la matriz (jurídico, jurídico largo, software, taller). Otros
   sectores caen en `autoridad` por defecto y reciben `editorial` sin ser su arquetipo. En la tríada
   el cliente **sí** puede elegir cualquiera de los tres previews (y el build lo respeta), pero la UI
   no reetiqueta el arquetipo ni guarda ese cambio en el manifest.
3. **`dusk` con ofertas muy cortas:** el bloque de vidrio queda más alto que el texto; el render lo
   acepta, pero no lo revisé con una oferta de dos palabras.

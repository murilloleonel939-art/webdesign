# Pendientes y decisiones de F1.5

> Fecha: 8 de diciembre. Fase F1.5: traductor de conceptos, 4 propuestas, miniaturas y el nuevo
> panel. **Sin** tocar el skill de Hallmark, sin editor, sin chat, sin publicación.

Separado en **lo comprobado** (con el comando y su salida) y **lo que creo** o queda abierto.

---

## 1. El problema que se arregló

`theme.mjs deal` sí puntúa los 50 temas, pero con `keywords` en inglés. Con el brief en español el
puntaje caía a `fit 2` y **cero hits**, así que el reparto elegía por género y rotación.

Antes (medido con el propio `theme.mjs deal`, brief de cerámica en español):

```
solstice 2 sin hits · formwork 2 · riso 2
```

Después, con el mismo brief por la API real (`POST /api/propuestas`):

```
kiln       fit 10  encaja: ceramics, pottery, ceramics studio, craft, workshop
werkstatt  fit 10  encaja: workshop, course, timetable, craft
sticker    fit  9  encaja: shop, craft, order
squeeze    fit  5  encaja: weekly
```

`kiln` es el tema de cerámica del catálogo y ahora gana el reparto en vez de salir por rotación.

---

## 2. Cómo se traduce (`server/src/conceptos.ts`)

Determinista y sin modelo: diccionario editable (`DICCIONARIO`, ~110 claves) más normalización
(minúsculas, sin tildes, plurales por variantes, frases de hasta 3 palabras). Los cinco mapeos que
el arquitecto dejó como obligatorios están tal cual y tienen test:

| Brief | Términos |
|---|---|
| `cerámica` | `ceramics, pottery, studio` |
| `abogado` | `hire, legal, family` |
| `restaurante` | `menu, kitchen, visit` |
| `taller` | `workshop, handmade` |
| `gimnasio` | `gym, training, fitness` |

Decisiones:

- **El prompt que se manda a `deal` se arma solo con términos del catálogo**, nunca con el texto
  del cliente. Por construcción no puede volver a colarse español, y el nombre del negocio («Barro
  Vivo») no ensucia el puntaje. Hay un test que falla si el prompt contiene `cerámica`, `taller`,
  `clases` o `piezas`.
- **Si no reconoce nada, lo dice**: devuelve `prompt` vacío y un `aviso` en castellano. Nunca un
  mapeo vacío y silencioso.
- **Si solo reconoce el sector**, usa sus términos y lo declara (`soloSector` + `aviso`).
- `cerámica` lleva además `studio` porque el catálogo puntúa «ceramics studio» como término raro
  (`+3`); con `ceramics pottery` a secas, `kiln` empataba con `werkstatt` y el desempate quedaba en
  manos del hash del día.

---

## 3. Las 4 propuestas (`server/src/propuestas.ts`)

`deal --n 4 --json` y nada más: `fit`, `hits` y `seed` vienen del skill, no se recalculan. Cada
propuesta agrega `slug`, `nombre`, `genero`, `material`, `postura`, `motivo`, `miniatura`
(`/referencias/<slug>.jpg`), `tiene_miniatura` y `estado`:

- `listo` si existe `templates/<slug>/page.html` (hoy: `editorial`, `dusk`, `pasteup`);
- `por_construir` si no.

`motivo` es `encaja: <hits>` con los hits reales; sin hits es `sin coincidencias: entra por su
género/género vecino y rotación`, que es la verdad.

**Si `deal` devuelve menos de 4, la API falla con 502** en vez de rellenar la lista. Hay test.

---

## 4. Miniaturas

`npm run referencias` copia los 50 `.jpg` de `~/.agents/skills/hallmark/references/themes/` a
`web/public/referencias/` (5.0 MB, quedan en el repo). La app **no** sirve desde la ruta absoluta
del skill: en dev las sirve Vite desde `web/public` y el backend tiene además
`GET /referencias/*` para cuando corra solo.

```
$ npm run referencias
50 miniaturas copiadas a web/public/referencias/ (5.0 MB)
```

---

## 5. API

`POST /api/propuestas` acepta el brief suelto (como `/api/brief`) o envuelto en `{ brief }` (como
`/api/build`), valida los 7 campos con el mismo validador y devuelve:

```json
{ "brief": {...}, "arquetipo": "local", "genero": "playful", "tema_ancla": "pasteup",
  "para_quien": "...", "cta_verbo": "reservar", "evaluados": 50, "seed": "...",
  "prompt": "handmade workshop ...", "conceptos": {...}, "propuestas": [ 4 ] }
```

**`POST /api/brief` de F1 se conserva** con su forma (`trio` + `alternativas`) porque su test es
parte del contrato de F1; lo único que cambió es que ahora su prompt también pasa por el
traductor. La app ya no lo usa: la pantalla habla con `/api/propuestas`. Queda como endpoint
heredado; borrarlo es decisión del arquitecto, no la tomé por mi cuenta.

---

## 6. La pantalla

Cuatro tarjetas visibles, y nada más: miniatura, nombre, material en una línea (con el texto
completo en el `title`), motivo, estado (`listo` / `por construir`) y botón. Sin botón «ver los
50», sin galería, sin catálogo navegable. Se quitó el botón «Ver otros temas» de F1 junto con
`OtrosTemas.tsx` y `Preview.tsx`.

Encima de las tarjetas, un bloque chico dice qué conceptos se reconocieron y qué prompt se puntuó:
es la parte honesta de «analizamos los 50 y te devolvemos 4».

Elegir una `listo` construye el cliente como en F1. Elegir una `por_construir` muestra el panel
«este tema se construye al elegir, tarda unos minutos…» y **no** llama a `/api/build` ni simula un
resultado. Comprobado en el navegador: `hayResultado: false` tras pulsar el botón.

---

## 7. Lo comprobado

```
$ npm test
ℹ tests 57   ℹ pass 57   ℹ fail 0        (backend, node:test)
Tests 11 passed (11)                     (web, vitest)
```

Total 68 tests verdes; los 45 de F1 siguen pasando sin tocarlos.

```
$ npm run build
tsc -p server/tsconfig.json              (sin salida = sin errores)
tsc --noEmit && vite build
✓ 34 modules transformed
dist/assets/index-*.js   233.82 kB │ gzip: 73.43 kB
✓ built in 1.46s
```

Capturas reales (Chromium headless, 1440 px): `/tmp/f15-propuestas.png`,
`/tmp/f15-pendiente.png`.

---

## 8. Lo que NO quedó, y por qué

| Cosa | Estado |
|---|---|
| Elegir un tema `por_construir` y obtener su página | **no**, y es por diseño: construir un tema es la pasada de agente de F1.7. El brief de cerámica devuelve hoy las 4 como `por_construir`, así que ese camino muestra el aviso, no un build. |
| Vocabulario legal en el catálogo | **creo** que es una limitación del catálogo, no del traductor: `abogado → hire legal family` (el mapeo que fijó el arquitecto) da `fit 4` como máximo porque ningún tema declara `legal` ni `hire` como keyword. El reparto de un despacho sigue flojo. Arreglarlo es tocar el skill, y el skill es de solo lectura. |
| D1 (colisión `data-slot`) y D2 (misma anatomía por arquetipo) | siguen abiertas, son F1.6. |
| Editor, chat, publicación | no tocados (F2/F3/F4). |

**Creo** (no lo comprobé) que el diccionario se va a quedar corto en sectores raros: 110 claves
cubren lo que hay en el catálogo, pero un brief de, digamos, «cerrajería de urgencia» no reconoce
nada y la pantalla lo admitirá en vez de acertar. Lo correcto es que la lista de claves crezca con
los briefs reales, no inventando ahora.

---

## 9. Tests nuevos (y cuáles no se tocaron)

Ninguno de los 45 de F1 se modificó. Se agregaron tres archivos:

- `server/test/conceptos.test.ts` (12): los 5 mapeos obligatorios, tildes/plurales/mayúsculas,
  el prompt sin español, el aviso cuando no reconoce nada, el fallback por sector, determinismo.
- `server/test/propuestas.test.ts` (6): 4 propuestas, hits de cerámica y `kiln` primero, campos
  completos, `motivo` = hits, `estado` contra lo que hay en disco, y el doble que espía el prompt
  que recibe `deal`.
- `server/test/api-propuestas.test.ts` (5): 200 con 4 propuestas, prompt traducido, brief
  incompleto → 400, `{ brief }` envuelto, miniatura servida.

Los tres tests que el arquitecto pidió explícitamente están: cerámica sin `ceramics`/`pottery`
falla, `/api/propuestas` con menos de 4 falla, y prompt en español para `deal` falla.

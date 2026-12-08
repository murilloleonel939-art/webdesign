# El motor determinista — cómo se construye una página sin modelo

> Fase final de la infraestructura. Cierra **D3** (`theme.mjs scaffold` no escribía `page.html`)
> y **D1** (colisión de `data-slot`). Lo que hay aquí se ejecuta; no es una propuesta.

## La cadena

```
scaffold(slug)  →  tokens.css + base.css        (los escribe el skill, no se tocan)
draw(slug)      →  anatomía sorteada            (seed = sha1("webdesign:<slug>"): reproducible)
render(brief)   →  page.html + page.css         (este proyecto)
sloplint --render → 0 FAIL obligatorio          (si hay un FAIL, la página no se guarda)
manifest.json   →  bloques, data-demo, faltantes, stamp, lint
```

`construirTema()` corre eso en un directorio de trabajo (`.staging-<slug>-xxxxxx`) y solo mueve
el resultado a `templates/<slug>/` cuando el lint pasa. Si `templates/<slug>/page.html` ya
existe se **reutiliza** (caché); si el CSS no lleva la firma del motor, la página es de otra
persona (los tres anclas de F1) y el motor **no la reescribe ni con `--force`**.

## Qué se implementó, familia por familia

Se recorrieron los 50 temas con `draw` (con seed fijo) para ver el conjunto real que reparte.
Esto es lo que salió y lo que hay detrás de cada nombre:

| Familia | Valores que reparte `draw` | Implementación |
|---|---|---|
| **Hero** (8) | Poster, Stage, Ledge, Corridor, Settled, Banner, Counter, Index | una postura por clase, **todas con el tablero de datos debajo del titular**. Se probó a dos columnas y no pasa: con un titular de siete palabras repartido en líneas (`text-wrap: balance`, que exige el gate F26) el texto ocupa media columna y el gate 44c mide esa distancia al tablero. Lo que distingue a cada postura es la escala del titular, su alineación, la altura del hero y la forma del tablero (Counter lo pone en fila de tres, Index en filas con su dato al lado). `Stage` existe aunque ningún seed de este catálogo lo sacó: queda como respaldo probado |
| **Nav** (6) | edge-aligned, floating pill, masthead, slab, search-led bar, banner over a retracting bar | seis barras con la misma pieza de enlace; `banner` añade la línea de aviso encima, `search-led` mete el campo de búsqueda delante y el resto cambia alineación y superficie |
| **Footer** (6) | mast, statement, colophon block, newsletter-first, letter close, index columns | seis pies distintos; `newsletter-first` solo aparece en páginas de boletín (lo filtra `draw`) y por eso trae el campo de correo |
| **Apertura** (14 nombres → 8 formas) | Showcase, Rail, Schedule, Index, Split, Bento, Pinned, Grid, Switcher, Table, Statement, Offer, Rows, Steps | `Rows`, `Steps`, `Table`, `Schedule`, `Index`, `Cards` y `Split` y `Statement` son las ocho formas reales; los otros nombres caen en la familia que les corresponde (`Rail`/`Grid`/`Bento`/`Showcase` → tarjetas; `Split`/`Pinned`/`Switcher` → dos columnas; `Offer` → tabla). Está en `aperturaDe()` y es el respaldo documentado: **misma familia, no misma composición** |
| **Cuerpo** | las tres secciones que pide `native` | cada oficio tiene su repertorio en `contenido.ts`, con la clave en el texto que devuelve `draw`. Si pide una sección que no existe, entra la siguiente del oficio y se anota en el reporte; nunca se falla |
| **Cierre** | el `close` del oficio | un texto y una acción según el cierre sorteado, con teléfono, correo y dirección como campos que el cliente debe completar (`data-required`) |

## Las decisiones que se tomaron sin poder preguntar

1. **No hay fotografías.** El build corre sin red y sin licencias nuevas, así que cada postura
   que pedía foto monta un **tablero de datos del propio negocio** (horario, plazos, planes).
   Es contenido real de la página, no un degradado vacío: el gate 81 sigue mirando con lupa.
2. **`data-slot` queda solo para imágenes**, como manda Hallmark. Nuestro marcador de campo
   editable es `data-field` / `data-field-type` / `data-field-max`. Con eso desaparecen las
   renuncias `68` y `81`, y un hueco de imagen de verdad ya no pasa inadvertido.
3. **Todo lo inventado va marcado** (`data-demo="true"`) y entra en `manifest.demo[]`; el
   contenido sale de un brief de ejemplo por oficio (`briefDemo`), no de datos del cliente.
4. **El brief del catálogo** es un negocio inventado y verosímil por oficio (estudio, app,
   boletín, restaurante, taller…). Al construir un cliente de verdad se pasa su brief y el mismo
   motor escribe su página.
5. **El tablero va debajo, no al lado.** Es la decisión de diseño que más costó y la que queda
   documentada: el skill pide 48–120 px entre texto y visual (gate 44c), pero el titular, con
   `text-wrap: balance`, deja media columna vacía y ese hueco cuenta como distancia. Repartido
   en una columna el problema desaparece, y el hero gana el aire que el propio gate 44a pide.
6. **Renuncias por escrito**: un REFLEX o WARN que nace en `tokens.css` o `base.css` es material
   del tema, que escribe el scaffold del skill; el motor no lo edita y lo renuncia con su motivo
   en el CSS (hoy: gate `22` en `ink` —neutros sin croma del tema— y `23` en `ultraviolet`
   —veladura de acento del `base.css`—). Un FAIL nunca se renuncia.
7. **Reproducible**: el seed es `sha1("webdesign:<slug>")`, así que el mismo tema da la misma
   anatomía en cualquier máquina y dos builds seguidos dan el mismo HTML byte por byte.

## Comandos

```bash
npm run construir:todo                # los 50, respetando la caché
npm run construir:todo -- kiln coral  # solo esos slugs
npm run construir:todo -- --force     # reconstruye (nunca las páginas hechas a mano)
```

Cada línea dice: posición en el catálogo, género, oficio, `FAIL/REFLEX/WARN/WAIVED/DISMISSED`,
si se construyó o se reutilizó, cuánto tardó y qué se anotó. Sale con código 1 si un tema queda
con FAIL.

## Lo que el motor no hace (y no es un olvido)

- No elige el tema: eso es `deal` + la capa de conceptos (F1.5).
- No escribe CSS por cliente: el CSS es del tema, y el motor solo compone con sus tokens.
- No usa el editor, el chat ni la publicación: no existen todavía.
- No inventa cifras: el contenido de ejemplo es de estructura (listas, horarios, planes), sin
  métricas que el lint tenga que renunciar.

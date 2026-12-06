# Calificador web

Mide sitios web y les pone nota de 1 a 10 en diez dimensiones. No opina: mide. La
interpretación la hace después la skill `calificador-web`, que lee las medidas y la captura.

Nació de un problema concreto: para diseñar una página hay que saber cómo están las que ya
existen, y elegirlas «a ojo» produce muestras sesgadas. Aquí las referencias se eligen con
números auditables.

## Cómo se corre

```bash
node calificador/calificar.mjs <url> [url2 ...]
node calificador/calificar.mjs --json <url>   # solo JSON por stdout
```

Para cada URL deja en `calificador/informes/`:

- `captura-escritorio.png` — 1440×900, página completa
- `medidas.json` — todas las medidas y, por cada nota, las reglas que la produjeron
- `tabla.md` al final de la corrida, con la comparativa

Requisitos: Node 24 y Chromium. No usa dependencias npm ni llama a ningún modelo. Se
controla Chromium por CDP con el `WebSocket` nativo de Node.

La ruta de Chromium se toma de `CHROMIUM_PATH`; por defecto apunta al que trae Playwright
instalado en el host.

## Las diez dimensiones

Cada una pesa 10 % y la nota final es la media ponderada, con un decimal.

| # | Dimensión | Qué mira |
|---|---|---|
| 1 | Claridad | Si en cinco segundos se entiende qué ofrece y para quién |
| 2 | Jerarquía | Escala tipográfica, pesos, cuántos elementos compiten en la primera pantalla |
| 3 | Estética | Paleta realmente usada, familias tipográficas, aire |
| 4 | Consistencia | Alineación, resolución real de las imágenes, `alt` |
| 5 | Legibilidad | Contraste WCAG, tamaño, interlineado, caracteres por línea |
| 6 | Navegación | Menú, profundidad, títulos de sección, acceso a contacto |
| 7 | Semántica | Landmarks, `main` único, H1, saltos de nivel |
| 8 | Adaptabilidad | Desbordes y elementos fuera del viewport — **solo escritorio** |
| 9 | Confianza | Datos de contacto, prueba social, aviso legal, `schema.org` |
| 10 | CTA | Llamadas a la acción visibles, específicas y suficientes |

Los pesos se cambian en `calificador/rubrica.json` sin tocar código. Si no suman 100 %, el
programa se niega a correr.

## Dos decisiones que conviene conocer

**Solo escritorio.** No hay captura ni evaluación móvil. La versión móvil se trabaja cuando
se diseña, no al auditar.

**El banner de cookies se cierra antes de medir.** Un CMP tapando el hero falsea el conteo
de palabras de la primera pantalla, el aire y los elementos que compiten. El módulo
`lib/consentimiento.mjs` cierra con selectores conocidos (OneTrust, Cookiebot, Didomi…),
cae a heurística de texto si no hay ninguno reconocido, y **prefiere rechazar antes que
aceptar**. Si no consigue cerrarlo, no lo finge: marca `medicion_contaminada` y la tabla lo
muestra.

## Los umbrales

`calificador/umbrales.md` documenta las 55 reglas con su origen: `estandar` (WCAG o
convención con fuente), `criterio` (decisión razonada) o `calibrado` (ajustado mirando la
muestra). La regla de conducta está escrita ahí: **ningún umbral se afloja para que un sitio
concreto puntúe mejor**.

## Tests

```bash
cd calificador && node --test
```

80 tests. Cubren contraste WCAG, medidas sobre fixtures con valores conocidos, puntuación
por regla, cierre de banners, rúbrica inválida y la tabla.

## Estado

Funciona y está verificado. Lo que **no** existe todavía:

- **Descubrimiento.** El CLI mide las URLs que se le pasan; no busca sitios. Sin esa capa,
  la muestra la elige una persona a mano.
- **Tres páginas por sitio.** Hoy mide una por sitio, y la portada de un sitio con selector
  de idioma no es la portada real.
- **Biblioteca de fotos.** No está aquí. Vive en el volumen del servidor de producción, no
  en el repositorio.

## Fotos

Las fotos de los sitios analizados son solo para mirar: **nunca** se usan como material de
una página que se construya. El material visual sale de Unsplash y se guarda en el volumen
del servidor.

## Skills

En `calificador/skills/` está la copia canónica de las dos skills que usan este código. Las
que el sistema carga viven en `~/.agents/skills/`; si se edita una y no la otra, se separan.

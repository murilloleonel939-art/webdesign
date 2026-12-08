# Arquitectura técnica — decisiones de implementación

> Una página. Lo que el subagente de F1 necesita para no improvisar.

## Stack

| Capa | Elección | Por qué |
|---|---|---|
| Runtime | Node 24 (ya instalado) | los scripts de Hallmark son `.mjs`; cero fricción |
| Backend | Fastify 5 + TypeScript, ESM | ligero; su trabajo es orquestar procesos, no servir páginas |
| Frontend | React 19 + Vite 7 + TypeScript | el editor es una app de estado, no un sitio; SSR no aporta |
| Estilos | CSS plano con custom properties | el Floor exige tokens; Tailwind lo estorba aquí |
| Storage | filesystem, `data/clientes/<slug>/` | el lineamiento ya lo fija; sin base de datos en v1 |
| Tests | `node:test` (backend) + Vitest (frontend) | sin dependencias extra en el backend |

Sin monorepo, sin pnpm workspaces: dos `package.json` (`./` y `./web/`) y `npm --prefix`.

## Layout

```
/root/proyectos/webdesign/
  docs/                      # lineamiento (leer, no editar)
  server/
    src/index.ts             # Fastify, rutas
    src/hallmark.ts          # wrapper de los scripts del skill
    src/brief.ts             # validación + arquetipo
    src/build.ts             # pipeline de build por cliente
    test/
  web/
    src/App.tsx              # brief → tríada → editor
    src/components/
    index.html
  data/clientes/<slug>/      # page.html, tokens.css, base.css, assets/, manifest.json
  templates/<slug>/          # los 3 previews ancla preconstruidos
```

## Wrapper de Hallmark (`server/src/hallmark.ts`)

Las rutas absolutas y las variables de entorno **no se adivinan**, se centralizan aquí:

```ts
export const HALLMARK = {
  dir: '/root/.agents/skills/hallmark',
  theme: '/root/.agents/skills/hallmark/scripts/theme.mjs',
  lint:  '/root/.agents/skills/hallmark/scripts/sloplint.mjs',
};
export const RENDER_ENV = {
  CHROME_PATH: '/root/.local/bin/chrome-nosandbox',
  HALLMARK_PUPPETEER: '/root/.npm-global/lib/node_modules/puppeteer-core',
};
```

Funciones: `deal(genre, prompt)`, `scaffold(slug)`, `draw(...)`, `lint(file, {render:true})`.
Todas con `child_process.execFile`, timeout de 120s, y salida parseada. Si `lint` devuelve FAIL,
el build **falla**; nunca se guarda una página con FAIL.

## Marca de slots (nuestra extensión, Floor regla 17)

```html
<section data-block="hero" data-block-id="b1">
  <h1 data-slot="headline" data-slot-type="text" data-slot-max="70">…</h1>
  <img data-slot="photo" data-slot-type="image" data-demo="true" alt="…">
  <a data-slot="cta" data-slot-type="cta" href="…">…</a>
</section>
```

Reglas: todo bloque lleva `data-block` + `data-block-id`; todo texto/precio/imagen editable lleva
`data-slot`; todo dato inventado lleva **`data-demo="true"`** y se lista en `manifest.json.demo[]`;
todo dato del cliente que falta lleva `data-required="phone|address|hours|price|legal"`.

## El análisis usa los 50, no 3 (corregido)

> Decisión anterior descartada: tres anclas fijas como ruta principal. Limitaba el catálogo a 3
> por comodidad, no por diseño.

`theme.mjs deal` **sí evalúa los 50 temas**: carga `references/themes/index.json` (50 entradas),
puntúa coincidencia de keywords (+3 raro, +2 común, +1 muy común), suma +2 si coincide el género
y resta 1 si no, y descarta los recién usados con un log de rotación.

**El problema medido:** los keywords del catálogo están en inglés. Con un brief en español el
puntaje cae a `fit 2` y **cero hits** — elige por género y rotación, casi al azar.

| Prompt | Resultado real |
|---|---|
| `handmade ceramics studio, pottery classes` | `kiln` fit 8 (ceramics, pottery) · `atelier` 5 · `riso` 5 |
| `taller de cerámica artesanal, clases semanales` | `solstice` 2 sin hits · `formwork` 2 · `riso` 2 |

### Capa de traducción de conceptos (nuestra, no del skill)

Antes de llamar a `deal`, el brief en español se convierte al vocabulario del catálogo:
`cerámica → ceramics, pottery`, `abogado → hire, legal, family`, `restaurante → menu, kitchen,
visit`. Se hace con una tabla editable más extracción de términos por el modelo, y **nunca**
editando `references/themes/*.md`.

Pipeline: brief → conceptos en inglés → `deal --prompt "<conceptos>" --n 4` → **4 propuestas**
puntuadas → cada una muestra su motivo ("encaja: ceramics, pottery") → el cliente elige.

### Rol real de los 3 ancla

| Arquetipo | Tema | Para qué sirve ahora |
|---|---|---|
| autoridad | `editorial` | caché precalentada |
| producto | `dusk` | caché precalentada |
| local | `pasteup` | caché precalentada |

No son la oferta: son builds ya hechos. Si alguna entra en el top 4 del análisis, aparece
instantánea; si no, se construye bajo demanda y queda en caché para el siguiente cliente.

## Construcción: solo lo que se pide, con dos estrategias

> Decisiones del usuario (2026-12-08). Sustituyen la idea de preconstruir los 50 temas.

**1. Solo se construye lo que se pide.** Los 50 temas son *materiales*: tokens, tipografía,
superficies y reglas. Ninguno tiene página hecha de antemano. La página se diseña cuando el
cliente elige su tema. `templates/` deja de ser el catálogo de producto: lo que hay ahí son
**fixtures de prueba** del motor, no oferta.

**2. Dos estrategias de construcción, en este orden:**

| Orden | Estrategia | Cuándo | Coste |
|---|---|---|---|
| 1 | **Diseño real (`hallmark`)** — un agente lee el tema, sortea anatomía con `theme.mjs draw` y maqueta la macroestructura que toque | siempre que haya agente | 60–180 s, una pasada |
| 2 | **Motor determinista (`engine/`)** — scaffold + draw + render | respaldo, cuando no hay agente disponible | instantáneo |

El motor determinista **se conserva como respaldo**, no como camino principal: su salida es
correcta y pasa el lint, pero no alcanza la calidad del diseño hecho con criterio. Cada página
guarda en su `manifest.json` qué estrategia la construyó (`construida_por: "diseno" | "motor"`)
para que la diferencia sea auditable.

**Flujo:**

1. Se analiza el catálogo completo con la capa de conceptos; el cliente ve **4 propuestas** con
   su motivo.
2. Elige una. Si ya existe en `data/clientes/<slug>/`, se sirve.
3. Si no, se encola la construcción con la estrategia 1. Progreso real, nunca un spinner mudo.
4. Si la estrategia 1 no está disponible, se construye con la 2 y se marca en el manifest.

**Sin catálogo navegable y sin botón "ver los 50"**: la pantalla devuelve 4 y nada más.

Regla de verdad al cliente: "analizamos los 50 y te devolvemos 4; la página se diseña cuando
eliges". Nunca "50 instantáneos".

## Contenido de ejemplo

Los previews se llenan con copy, cifras, testimonios y logos inventados para que se vean
terminados. Obligatorio: `data-demo="true"` en cada nodo, entrada en `manifest.json → demo[]`, y
`sloplint` WARN `46a` se confirma con motivo `"contenido de ejemplo"` en la lista de renuncias.

## Deuda técnica registrada

| # | Deuda | Impacto | Estado |
|---|---|---|---|
| D1 | Nuestro `data-slot` (texto editable) **colisionaba** con el `data-slot` de Hallmark (hueco de imagen): el lint contaba 14–21 textos como imágenes vacías y había que renunciar `68` y `81` en cada página. | Perdía cobertura real: un hueco de imagen de verdad pasaba inadvertido. | **Cerrada**: el marcador de texto es `data-field` (+ `-type`, `-max`) y `data-slot` queda solo para imágenes. Las renuncias `68` y `81` desaparecieron de los tres CSS y el lint sigue en 0 FAIL |
| D2 | El build de cliente **rellena** la página de su ancla en vez de generar anatomía por cliente. | Dos clientes del mismo arquetipo reciben la misma estructura. | **Abierta en parte**: el motor ya escribe anatomía propia por tema (`draw` con seed por slug) y 47 de los 50 temas tienen página construida por el motor; lo que falta es que el build de un cliente use su anatomía y no la del ancla |
| D3 | Construir un tema nuevo requería una pasada de agente: `theme.mjs scaffold` escribía tokens y base, pero nunca `page.html`. | Sin esto el catálogo se quedaba en los 3 ancla. | **Cerrada**: `server/src/engine/` monta `page.html` + `page.css` sin modelo en tiempo de ejecución, con `sloplint --render` como puerta. Ver `docs/MOTOR.md` |

**D1, hecho:** el marcador de texto editable es `data-field` (+ `data-field-type`,
`data-field-max`) y `data-slot` queda **solo** para huecos de imagen, como manda Hallmark. Toca
`server/src/manifest.ts` (el escaneo reconoce los dos marcadores), `server/src/build.ts` y los 3
`page.html` de los anclas. Al hacerlo desaparecieron las 6 renuncias (2 por página) y el lint
siguió en 0 FAIL; lo que apareció al quitar la renuncia fue la densidad real de texto, que se
corrigió acortando el copy, no volviendo a renunciar.

## Comandos

```bash
npm install && npm --prefix web install
npm run dev            # server :3000 + vite :5173
npm run build
npm test               # node:test + vitest
npm run lint:page -- data/clientes/<slug>/page.html
```

## Regla de trabajo para los subagentes

Verificar con comandos reales y reportar la salida. Nunca decir "quedó funcionando" sin pegar el
resultado de `sloplint` y del test. Si algo falla y no se resuelve, se reporta el error exacto.

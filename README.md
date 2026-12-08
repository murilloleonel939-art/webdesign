# webdesign — diseñador de páginas con AI

Proyecto del estudio. Fase actual: **F1 (shell, brief, tríada y build)**, sobre el motor de diseño
**Hallmark v2.0.0** (`~/.agents/skills/hallmark`).

| Documento | Qué contiene |
|---|---|
| [LINEAMIENTO.md](docs/LINEAMIENTO.md) | Producto, módulos, contrato de slots, chat, editor, antislop heredado del Floor, aceptación, fases y modelos |
| [TEMPLATES.md](docs/TEMPLATES.md) | Los 3 temas ancla (`editorial`, `dusk`, `pasteup`) con su material real, slots mínimos y prohibiciones |
| [ARQUITECTURA-TECNICA.md](docs/ARQUITECTURA-TECNICA.md) | Stack, layout, wrapper de Hallmark, comandos |
| [PENDIENTES-F1.md](docs/PENDIENTES-F1.md) | Lo que no quedó, las renuncias por escrito y los riesgos conocidos |

## Qué hay construido

```
server/           Fastify 5 + TS (ESM, sin build: Node 24 ejecuta los .ts)
  src/hallmark.ts     wrapper de theme.mjs y sloplint.mjs (execFile, 120s, RENDER_ENV)
  src/brief.ts        los 7 campos, validación y arquetipo inferido del sector
  src/templates.ts    los 3 temas ancla y cómo se rellenan con el brief
  src/manifest.ts     lectura de bloques/slots, contenido de ejemplo y faltantes
  src/build.ts        pipeline: scaffold → página → sloplint --render → 0 FAIL → manifest
  src/index.ts        API: /api/brief, /api/build, /api/previews, /api/clientes/:slug
web/              React 19 + Vite 7: brief → tríada de 3 previews en iframe → elegir
templates/        los 3 previews ancla ya construidos (page.html, page.css, tokens, assets)
data/clientes/    lo que produce cada build de cliente
```

## Comandos

```bash
npm install && npm --prefix web install
npm run dev        # API :3000 + Vite :5173 (Vite hace de proxy de /api y /previews)
npm test           # node:test (backend) + vitest (frontend)
npm run templates  # regenera manifest.json y verifica los 3 anclas con sloplint --render
npm run build      # tsc del backend + build del frontend
```

Verificación de una página suelta (con el género de su tema, como hace el build):

```bash
node /root/.agents/skills/hallmark/scripts/sloplint.mjs templates/editorial/page.html --genre editorial --render
```

## Estado de calidad de los 3 anclas

Los tres están en **0 FAIL, 0 REFLEX y 0 WARN** con `sloplint --render`; las tres renuncias de
relleno (`68`, `81`) y la de `dusk` (`29`) están escritas en el stamp de su CSS, con motivo.
`npm test` falla si un ancla deja de estar limpio.

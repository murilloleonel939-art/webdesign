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

Verificado en producción el 27-nov: `design_copy_ok { pages: 1 }` y el borrador
«Materas y Plantas» con titular, servicios y cierre escritos por el modelo.

### En el árbol, sin commitear — **descartar** (el usuario ya no los necesita)
- `deploy/coolify/llm-gateway.compose.yaml`
- `deploy/coolify/llm-gateway.compose.test.mjs`
- la sección nueva de `docs/runbooks/despliegue.md`
- la línea `test:coolify` de `package.json`
- `docs/PLAN-VIABLE.md` (nunca se rastrea)

### Abierto — en el orden que fijó el usuario
| # | Tarea | Estado | Quién |
| --- | --- | --- | --- |
| 0 | **T-035: composición y fotografía de la portada** (detalle abajo) | Testing 7/7 ✓ (`model-baize`, con mutaciones) · Security aprueba con reservas ✓ (`model-baize`; la ruta `security` dio 402 «saldo insuficiente») · **APROBADO por el Arquitecto (29-nov) · commit en curso** | GitHub |
| 0b | T-037: el copy de «proceso» es de consultoría en todos los sectores («Nos escribes / Lo concretamos / Lo llevamos a cabo» en una cafetería; sale de `agents/design/src/generic-copy.ts:367-372`, sin variante por sector) + rejilla 1+2 con hueco en `features--cards` | pendiente | Constructor |
| 0c | T-038: `POST /api/sites/:id/design-runs` (`apps/platform/src/server.ts:1129-1223`) sin guard de run activo, sin rate limit y sin dedupe. Preexistente, amplificado 2,5× por T-035 (hasta 5 búsquedas por run × concurrencia 4). Hallazgo **medio** de Security. Arreglo: 409 si el sitio ya tiene run activo, o cuota por usuario | pendiente | Constructor |
| 0d | T-039: reservas bajas de Security sobre T-035: acotar `planVersion` a `z.literal(2).optional()` (`packages/site-schema/src/index.ts:230`); lista blanca de `variant` en `gallery`/`text` (`packages/ui-components/src/sections.tsx:133-135`); aserción literal `PRESUPUESTO_DE_PETICIONES <= 5` en la prueba de workers | pendiente | Constructor |
| 1 | T-036: que las bases `carta`, `ficha` y `manifiesto` **declaren** la galería en su plantilla, y retirar la excepción `incluir_galeria_minimo_fotos` | pendiente | Constructor |
| 1 | Fase 2a: `site.js` (visor, contadores), CSP por página, secciones `pricing`/`team`/`hours` con datos de ejemplo | Testing ✓ · Security en curso | — |
| 2 | Fase 2b: templates por **base × sector × tono** (estilo Wix), reglas anti-IA como pruebas | pendiente | Constructor |
| 3 | `lint-visual` 47/1 `SLOP_MULTIPLE_ACCENTS`: roto desde `d517ce6` (movimiento) | pendiente | Constructor |
| 4 | Pestaña Contenido del panel edita precios con `plans`, no con la carta `items` | pendiente | Constructor |
| 5 | `quality` 7/1: `import.meta` en el bundle del panel (previo) | pendiente | Constructor |
| 6 | Pruebas de RLS contra Postgres real (se saltan: no hay base de pruebas) | pendiente | Testing |
| 7 | Contraseña de los roles de prueba con caducidad (`app_platform`, `app_llm_gateway`) | anotado por Security | Constructor |
| 8 | Prueba de carga de `platform` y `R6` de rutas del banco: intermitentes | anotado | Testing |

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

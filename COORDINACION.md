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
| 1 | **Cerrar la exposición pública del gateway** | ver abajo: sigue respondiendo | usuario (Coolify) |
| 2 | **Tildes**: el modelo devuelve «Que ofrecemos», «Cuentanos», «segun» | pendiente | Constructor |
| 3 | **Imágenes que no concuerdan** con el negocio | pendiente | Constructor |
| 4 | **Mismo diseño para todos los sitios** | pendiente | Constructor |
| 5 | **Dejar de parecer genérico/IA**: que la landing llame la atención (meta: AIRO) | pendiente | Constructor |
| 6 | Pruebas de RLS contra Postgres real (se saltan: no hay base de pruebas) | pendiente | Testing |
| 7 | Contraseña de los roles de prueba con caducidad (`app_platform`, `app_llm_gateway`) | anotado por Security | Constructor |

### Gateway
- **URL de consumo (interna, la que usa `workers`):** `http://llm-gateway:3001`
  (red `coolify`, alias `llm-gateway`). Estable entre despliegues.
- El nombre del contenedor lleva marca de tiempo y cambia en cada despliegue: no usarlo.
- La URL pública sigue respondiendo hasta que se le quite el dominio al recurso.


## Deudas anotadas, fuera de alcance por decisión del usuario
- Cobro y registro público de usuarios: **no se tocan** hasta que lo demás funcione.
- Caché de Unsplash y biblioteca de Pexels usan `.tmp` de nombre fijo (riesgo latente).
- El recorte puede partir un emoji en el tipo de negocio (cosmético).

# AGENTS.md

Guía para agentes que trabajan en este repositorio. Ver también `README.md`,
`especificacion-construccion-v1.15.md`, `WORK_STATE.md` (reglas de la cadena) y
`COORDINACION.md` (tablero de tareas y estado real).

## Cadena de roles (obligatoria)

Lector (Haiku 5.5) → Arquitecto (Fable 5.2) → Constructor (Sonnet 5.5) →
Constructor Senior (Opus 5.5, solo para errores no resueltos) → Testing (GPT 6.1 Sol) →
Security (GPT 6.2 Sol) → aprobación del Arquitecto → GitHub (Haiku 5.5).

- El Arquitecto decide la ruta y es el único que la cambia. **No escribe código, no corrige
  código, no commitea y no hace push.** Diagnostica, delega con órdenes explícitas y aprueba.
- Los commits y el push los hace el rol GitHub, con **ficheros explícitos**: nunca
  `git add -A`, `git add .` ni `git commit -a`. Los restos sin trazar (`docs/PLAN-VIABLE.md`
  y compañía) no entran por descuido.

## Reglas de ejecución (se cumplen, no se citan)

1. **Un subagente a la vez.** No se lanzan dos en paralelo. Así se cayeron rondas enteras.
2. **Testing primero, Security después**, sobre el árbol que Testing acaba de aprobar.
   Cualquier cambio de código **invalida** la auditoría anterior: Security se repite.
   Nada se publica con uno de los dos en rojo.
3. **Si un agente se para, se avisa y se espera.** Puede ser falta de créditos: el usuario
   los repone y el agente continúa. **No se sustituye al agente, no se hace su trabajo y
   no se relanza nada** hasta que el usuario lo diga. El relevo lo decide él, siempre.
4. **El Arquitecto no ejecuta verificaciones.** No corre la suite, ni `typecheck`, ni
   comprobaciones contra producción, ni lee logs de contenedores: eso se delega (Haiku para
   lo rápido y mecánico; Sonnet o el rol de turno para lo demás). Leer código para
   diagnosticar sí es su trabajo.
5. **Si una ruta de modelo no responde, no se cambia por cuenta propia.** Se avisa con el
   formato de `WORK_STATE.md` y el usuario decide. En la sesión del 27-nov respondieron
   `claude-haiku-5-5`, `claude-sonnet-5`, `claude-opus-5-5` y `model-baize`.
6. **Cada tarea se delega en un subagente NUEVO, con la orden completa dentro.** Nunca se
   reutiliza una conversación de agente para una orden nueva: al mandarle otro mensaje se le
   reenvía todo su historial y eso quema tokens sin aportar nada. Orden nueva = subagente
   nuevo, con contexto suficiente para no tener que leer nada del pasado.

## Infraestructura

- El gateway se consume por la **red interna**: `LLM_GATEWAY_URL=http://llm-gateway:3001`
  (red `coolify`, alias `llm-gateway`, estable entre despliegues). El nombre del contenedor
  lleva marca de tiempo (`<uuid>-AAAAMMDDThhmmss`) y **cambia en cada despliegue**: nunca
  usarlo en una variable.
- La URL pública del gateway no debe usarse ni mantenerse abierta: solo `workers` lo llama.
- `platform` corre las migraciones al arrancar, así que en un despliegue que traiga migración
  nueva (por ejemplo `0024`), **`platform` va antes que `llm-gateway`**.

## Skill de seguridad

- Existe una skill de auditoría de seguridad en `.dsh/skills/security-audit/`
  (adaptación local de la skill MIT de Cloudflare; alcance en `PROJECT-SCOPE.md`).
- Úsala para revisar **nuestro propio código** de este repositorio.
- **Nunca** la ejecutes contra producción (`zottaweb.site`) ni contra endpoints
  desplegados. La skill ya lo prohíbe y aquí se reitera.

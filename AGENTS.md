# AGENTS.md

Guía para agentes que trabajan en este repositorio. Ver también `README.md`,
`especificacion-construccion-v1.15.md`, `WORK_STATE.md` (reglas de la cadena) y
`COORDINACION.md` (tablero de tareas y estado real).

## Cadena de roles (obligatoria)

Lector (Haiku 5.5) → Arquitecto (Fable 5.2) → Constructor (Sonnet 5) →
Constructor Senior (Opus 5.5, solo para errores no resueltos) → Testing (gpt-5.6-sol) →
Security (gpt-5.6-sol) → aprobación del Arquitecto → GitHub (Haiku 5.5).

Testing y Security van por la ruta `gpt-5-6-sol` (`provider` y `model`: `gpt-5.6-sol`).

Rutas en uso, tal como se pasan al subagente:

| rol | `provider` | `model` |
|---|---|---|
| Constructor | `constructor` | `claude-sonnet-5` |
| Testing | `gpt-5-6-sol` | `gpt-5.6-sol` |
| Security | `gpt-5-6-sol` | `gpt-5.6-sol` |
| GitHub | `testypruebas` | `claude-haiku-5-5` |

Lo medido en la sesión del 5-dic, para no repetirlo:

- `model-baize` y `gpt-6-1sol` se cortan a mitad de faena en Testing y Security, casi siempre
  al llegar a la llamada real contra el gateway, y dejan el árbol sin veredicto. `gpt-5.6-sol`
  responde a la primera.
- Las rutas `security`/`gpt-6.2-astra` no se usan.
- **La longitud de la orden importa más que el modelo.** Un encargo único con seis
  comprobaciones mata al agente; el mismo trabajo partido en órdenes de una sola pregunta
  sale a la primera. Si una verificación se cae dos veces, se parte en trozos cortos antes
  de cambiar de proveedor.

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
7. **Las órdenes de construcción son cortas y van por fases.** Una fase por subagente, la orden
   **por debajo de 20 líneas** (ficheros exactos, aceptación y «responde en 10 líneas»), y la
   siguiente fase no se lanza hasta aprobar la anterior. Con varias fases en una sola orden el
   agente devuelve una respuesta enorme y el sistema se colapsa.
8. **Si la orden no cabe en 20 líneas, se parte y se manda por trozos.** Una orden larga cuelga
   al subagente antes de que ejecute nada (comprobado: un Testing murió sin correr un solo
   comando). Se parte en trozos de 20 líneas como máximo, numerados («parte 1 de 3») y cada
   trozo dice qué queda para el siguiente.
9. **Cada instrucción es una conversación nueva.** Vale también para los trozos de una misma
   orden: el trozo 2 va a un subagente nuevo, nunca al mismo agente que hizo el 1. Nada de
   `send_message` para continuar una tarea, salvo para pedir un dato suelto y puntual.
10. **Nada de volcados en la conversación.** Los comandos se filtran (`head`, `grep -c`,
    `python -c` que cuente) y las salidas grandes se quedan dentro del subagente. Un volcado de
    miles de líneas envenena el historial de toda la sesión.
11. **Si un diagnóstico falla dos veces, se cambia de hipótesis.** No se repite la misma
    explicación ni la misma maniobra esperando otro resultado. Y si un turno muere con un error
    de firma o de tipo de `thinking`, **no es del repo**: no se toca código, no se reinicia nada;
    se avisa al operador, que es quien cambia el modelo o el preset, y el trabajo sigue por
    subagentes, que no arrastran ese historial.
12. **El Arquitecto no arregla la herramienta.** Si el fallo está en el transporte, la GUI o el
    preset, se reporta con el mensaje exacto y se para. Adivinar la causa y anunciarla como
    comprobada es peor que decir «no lo sé».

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

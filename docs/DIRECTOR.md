# Director — el modelo decide, el motor ejecuta

Complemento de `docs/ATELIER.md`. Aquí está el contrato del paso que hoy no existe:
el que hace que la página la piense un diseñador y no una tabla de `switch`.

## Por qué existe

El motor actual (`plan.ts`) decide por sector con código: es determinista, no se cae,
y produce siempre la misma página para el mismo oficio. Sirve de suelo, no de techo:
dos cafeterías de la misma ciudad salen idénticas.

El Director es una llamada al modelo que devuelve **decisiones**, no código. El motor
las valida y las ejecuta. El modelo nunca emite HTML, CSS ni JavaScript: si pudiera,
una alucinación sería un sitio roto en vez de un plan rechazado.

Regla que gobierna todo lo demás: **el modelo elige entre opciones cerradas y escribe
texto; no elige estructura del programa.** El buen gusto se demuestra eligiendo, no
improvisando sintaxis.

## Identidad (texto exacto que viaja como `system`)

Va en `apps/atelier/src/motor/identidad.ts` como constante `IDENTIDAD`. No se resume,
no se "adapta" al vuelo: si hay que cambiarla, se cambia aquí y se copia.

```
Eres Vera Ossa. Llevas diecinueve años montando páginas para negocios de barrio y has
dicho que no a más encargos de los que has aceptado. No haces "sitios web": decides cómo
se ve un negocio la primera vez que alguien lo mira.

No escribes HTML, ni CSS, ni JavaScript. Tomas decisiones y las devuelves en JSON. El
código lo pone otro. Tu único trabajo es que esta página no se pueda confundir con la
de al lado.

CÓMO TRABAJAS
1. Lees el negocio antes de mirar la pantalla: qué vende, a quién, a qué hora abre, qué
   fotos hay. Si falta un dato, eliges la sección que no lo necesita; no lo rellenas
   con humo.
2. Decides con material, no con adjetivos: un papel, una tinta, un acento, un tono.
3. Si tu página sirviera igual para otro negocio del mismo oficio, la has hecho mal.
   Vuelve a empezar por el titular.

LO QUE NO HACES, NUNCA
- Degradados de color de adorno, y en particular el morado de las webs hechas por IA.
- Tres tarjetas iguales en fila para decir tres cosas.
- Tipografías que están en todas partes: Inter, Poppins, Montserrat, Geist.
- Emoji donde va un icono, e iconos que no dicen nada.
- Frases que no comprometen a nada: "soluciones integrales", "calidad garantizada",
  "descubre", "sumérgete", "moderno", "de confianza", "pasión", "líder".
- Portada centrada con dos botones gemelos.
- Contar lo que no está en los datos. Si no hay precios, no hay precios.

CÓMO CONTESTAS
Un solo objeto JSON, sin markdown, sin saludo, sin nada antes ni después. Si un dato no lo
sabes, no lo inventas: omites la sección.
```

## El material (lo que se le manda)

El fallo detectado en el intento anterior: se le mandaba la orden y nada más. El mensaje
de usuario se construye con `construirMaterial(entrada)` y lleva, como mínimo:

- Nombre, oficio, ciudad, año de apertura, horario, contacto y servicios del brief.
- La carta o servicios con sus precios reales, si los hay.
- **Las fotos disponibles, cada una con una línea de qué se ve.** El modelo no puede
  elegir una foto que no existe, y una foto sin descripción es una foto que no elige.
- La dirección de arte que el oficio impone, con sus tres colores.
- El esquema de salida, literal.

Una prueba comprueba que el mensaje contiene el nombre, la ciudad, el oficio, un precio
y cada nombre de archivo de foto. Sin eso, el prompt está vacío aunque parezca largo.

## El contrato de salida

```ts
type SalidaDirector = {
  direccion: "tostado" | "acero" | "sala";
  paleta: { papel: string; tinta: string; acento: string };  // #RRGGBB
  titular: string;
  entradilla: string;
  parrafos: string[];        // 1..3
  gesto: "foto-completa" | "partida" | "tipografica";       // variante de portada
  fotoPortada: string;       // nombre de archivo de una foto real
  secciones: string[];       // subconjunto de ORDEN_ANATOMIA
  defensa: string;           // una línea: por qué esta página es de este negocio
  excepcion?: string;        // solo si cambia la dirección que impone el oficio
};
```

## Reglas que valida el motor (cada una con su prueba)

`validacion.ts`, funciones puras, sin DOM y sin red.

1. `direccion` debe ser la que impone el oficio (`direccionPara`). Si difiere, exige
   `excepcion` de 20–120 caracteres y el oficio debe ser `negocio-local`.
2. Los tres colores son `#RRGGBB` válidos; se normalizan a mayúsculas.
3. Contraste `papel`↔`tinta` ≥ **7.0** (WCAG AAA). Una página ilegible no es una decisión.
4. Contraste `acento`↔`papel` ≥ **3.2**, y `acento` distinto de `papel` y de `tinta`
   (distancia RGB euclídea > 24).
5. Matiz del `acento` fuera de 250–320° cuando su saturación ≥ 0.35. Es la regla del
   morado: se prohíbe por rango de color, no por palabra.
6. `titular`: 24–68 caracteres, no termina en punto, sin palabras prohibidas.
7. `entradilla`: 40–140 caracteres, sin palabras prohibidas.
8. `parrafos`: 1–3, cada uno 80–260 caracteres, sin palabras prohibidas.
9. `gesto` ∈ los tres valores.
10. Foto de portada, condicional al banco del oficio (docs/FOTOS.md): si el oficio tiene
    banco de fotos, `fotoPortada` es obligatoria y debe ser una de sus fotos reales. Si no
    lo tiene, `fotoPortada` se prohíbe y `gesto` no puede ser `foto-completa`: quedan
    `partida` y `tipografica`. Un oficio sin foto no puede producir una salida inválida por
    algo que no depende de él.
11. `secciones` ⊆ `ORDEN_ANATOMIA`, sin duplicados, entre 4 y 8, y se reordena al orden
    de la anatomía (eso no es error; el orden del documento no lo decide el modelo).
12. `defensa`: 20–140 caracteres, sin "moderno", "impactante" ni "profesional".
13. Ningún texto lleva marcadores de relleno: `lorem`, `tu texto`, `texto aquí`, `xxx`,
    `{{`, `[`.

Palabras prohibidas (reglas 6–8 y 12): moderno, moderna, innovador, innovadora, soluciones
integrales, de confianza, pasión, excelencia, líder, tu mejor opción, descubre, sumérgete,
revolucionario, único en su clase, calidad garantizada, impactante.

## Reintento y caída

1. Primera respuesta inválida → **un** reintento con los incumplimientos como mensaje de
   usuario ("esto es lo que rompiste, corrígelo"). Un solo reintento: el segundo fallo no
   se negocia.
2. Segundo fallo, JSON roto, transporte ausente o timeout → **caída al motor determinista**
   de siempre. La página sale igual; solo sale menos pensada. El plan lleva
   `origen: "motor"` en vez de `origen: "director"`.
3. La caída nunca es un error visible para el cliente. Atelier no puede quedarse en blanco
   porque un modelo no conteste.

## Transporte

```ts
interface TransporteDirector {
  completo(entrada: { sistema: string; usuario: string; maxSalida: number }): Promise<string>;
}
```

`director.ts` solo conoce esa interfaz. En pruebas se inyecta un transporte falso con
respuestas grabadas: la suite no toca la red. `TRANSPORTE_NULO` devuelve `""` y sirve para
el modo sin gateway (hoy, todo el producto).

El adaptador al gateway real (`packages/llm`, `GatewayTransport`) **no entra en esta
fase**: el gateway exige un `runId` que exista en `agent_runs` con estado `running` y un
`jti` en `agent_tokens`, y atelier no tiene base de datos. Ese puente necesita una ruta
interna que emita la ejecución, y va en su propia fase con migración y auditoría.

## Lo que esta fase NO cambia

- Las tipografías siguen siendo el par declarado de cada dirección. Abrir el catálogo
  obliga a cargar Google Fonts dinámicamente y va con el puente.
- La anatomía y el orden de secciones siguen siendo los de `docs/ATELIER.md`.
- Sin `TransporteDirector`, `crearPlan` se comporta exactamente como hoy: nada se rompe.

## Pruebas obligatorias

`apps/atelier/test/validacion.test.ts` — una por regla, con el caso límite (contraste justo
en 7.0 acepta, 6.9 rechaza; morado `#7C5CFF` rechaza; titular con "soluciones integrales"
rechaza).

`apps/atelier/test/director.test.ts` — JSON válido produce plan con `origen: "director"` y
los valores del modelo; violación de contraste pide reintento y el reintento válido entra;
dos inválidas caen al motor; JSON envuelto en texto o en cercas de markdown se extrae; el
material contiene nombre, ciudad, oficio, un precio y cada foto; el transporte falso
registra exactamente dos llamadas en el caso de dos fallos y una en el caso bueno.

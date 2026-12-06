# Estudio

Un chat que convierte una frase de cliente en una página publicada: encargo
razonado → referencias descubiertas y medidas → estructura elegida → fotos con
licencia → página generada → `/obra/<slug>`.

No reescribe nada de lo que ya funcionaba. El **medidor**
(`../calificador`) y el **generador** (`../obras/generador`) se importan tal
cual; aquí solo se orquesta, se conversa y se publica.

## Arrancar

```bash
# local
# exporta MODEL_* , UNSPLASH_ACCESS_KEY , SERPER_API_KEY , BRAVE_API_KEY
PORT=4500 DATA_DIR=$PWD/informes/datos node server.mjs

# imagen (el contexto de build es la raíz del repo, no esta carpeta)
docker build -f estudio/Dockerfile -t estudio ..
```

Variables: `MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL_NAME`, `UNSPLASH_ACCESS_KEY`,
`SERPER_API_KEY`, `BRAVE_API_KEY`, `PORT`, `DATA_DIR`. En la imagen, además,
`CHROMIUM_PATH=/usr/bin/chromium` (ya viene puesto).

Tests: `node --test` (147, sin red, sin modelo y sin Chromium).

## Rutas

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/` | Chat: historial, caja de texto, estado del trabajo |
| POST | `/mensaje` | Recibe el mensaje, avanza el turno, redirige a `/` |
| GET | `/obra/<slug>` | Sirve la página generada (con `<base>` para que carguen CSS e imágenes) |
| GET | `/obra/<slug>/<archivo>` | Sus assets, con la ruta comprobada contra la carpeta de la obra |
| GET | `/estado` | JSON con la fase del trabajo; lo consulta la propia página |
| GET | `/salud` | `200 ok` |

Sesión por cookie `estudio_sid` (HttpOnly, SameSite=Lax), persistida en
`${DATA_DIR:-/data}/sesiones/<sid>.json`. Sin base de datos.

## Dónde vive cada decisión

| Decisión | Archivo | Por qué ahí |
|---|---|---|
| **Descubrimiento** (consultas, exclusiones, deduplicación, tope de 12) | `lib/descubrir.mjs` | Es una regla de muestreo, no de render: una consulta por área + una general, `EXCLUIDOS` como lista explícita, deduplicación por dominio |
| **Medición** (una URL a la vez, 60 s, sin tocar el calificador) | `lib/medir.mjs` | Un proceso `calificar.mjs --json` por URL: al morir el proceso muere su Chromium. Reutiliza la medición, no la reimplementa |
| **Elección de estructura** | `lib/estructura.mjs` | Regla escrita y exportada (`REGLA`), con la razón de cada caso; el informe imprime la razón |
| **Fotos** | `lib/fotos.mjs` | Plan por sección, búsqueda en Unsplash, filtro de relevancia por el alt, descarga a la biblioteca, crédito obligatorio |
| **Trabajo largo en segundo plano** | `lib/trabajo.mjs` | Fases persistidas en la sesión; `/estado` las publica; la página se refresca sola |
| **Turno de conversación** (una pregunta, no repetir lo dicho, JSON estricto) | `lib/conversacion.mjs` | La skill `encargo-web` entra como system prompt; las reglas del contrato se validan en código |
| **Cierre del cuestionario** | `lib/conversacion.mjs` (`debeCerrar`, `MAX_PREGUNTAS`) | Con áreas, ciudad y país y tres respuestas del cliente, se cierra aunque el modelo quiera preguntar más |
| **Contenido de la página** (segunda llamada al modelo) | `lib/contenido.mjs` | Valida con `lib/brief.mjs` del generador (importado) y audita invención antes de devolver |
| **Auditoría de invención** | `lib/auditoria.mjs` | Cifras que el cliente no dijo, años, testimonios y promesas, con la ruta del campo |
| **Publicación** | `lib/obra.mjs` | Importa las tres estructuras, sus CSS y `escribirPagina`, apuntando a la biblioteca de fotos |

## Reglas que el código hace cumplir

1. **Una sola pregunta por turno.** Si `pregunta` no es null, `listo` es false; se
   valida y se reintenta una vez con el motivo.
2. **No se pregunta lo dicho.** Toda entrada `procedencia: "dicho"` tiene sus
   formas de ser preguntada (`TOPICOS`); si la pregunta entra por ahí, se
   rechaza. Preguntar por un dato `inferido` sí está permitido: es confirmar.
3. **Nada inventado.** El contenido pasa por `auditarContenido`: toda cifra tiene
   que estar en las palabras del cliente, y no se admiten testimonios, años ni
   promesas. Un contenido que no pasa se rehace una vez; si vuelve a fallar, no
   se publica y se dice.
4. **Nada de imágenes de los sitios medidos.** Solo Unsplash, con etiquetas y
   crédito; el alt sale de Unsplash o la foto no entra.
5. **Sin secretos.** Ninguna clave va al HTML ni a los logs; `describir()` solo
   dice qué hay, nunca con qué.

## El trabajo largo: por qué en segundo plano

Descubrir, medir seis sitios y escribir el contenido tarda entre dos y cuatro
minutos. El POST responde en cuanto el turno está cerrado y el trabajo sigue en
memoria, con la fase escrita en la sesión. La página consulta `/estado` cada tres
segundos y se recarga al terminar; además lleva un `meta refresh` de respaldo.
Se eligió sondeo y no SSE porque una conexión abierta durante minutos se cae en
cuanto hay un proxy en medio, y un trabajo a medias sin señal de vida es peor que
un contador que avanza.

Un «trabajando» guardado en disco sin trabajo vivo (reinicio del proceso) se
marca como interrumpido al leerlo, en vez de dejarlo colgado para siempre.

## Lo que no hace

- No modifica el medidor, el generador ni la obra de referencia.
- No rellena con datos que el cliente no dio: si no hay teléfono, no hay teléfono
  en la página, y eso baja la nota de «confianza» del calificador. Es el precio de
  no inventar.
- No copia texto, estructura ni imágenes de los sitios medidos.

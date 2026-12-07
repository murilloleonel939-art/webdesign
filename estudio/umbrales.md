# Los dos números del informe

Cada obra publicada termina con **dos notas** en `/obra/<slug>/informe.json`, y
cada una responde a una pregunta distinta. No son dos intentos de medir lo mismo:
son dos medidas que, cuando se separan, dicen cosas que ninguna de las dos dice
sola.

## Nota técnica (`puntuacion.nota_tecnica`)

**Qué mide:** si la página está bien hecha. La calcula la rúbrica del calificador
sobre la captura de la obra ya servida: contraste, tamaño de texto, semántica y
jerarquía HTML, navegación, adaptabilidad estructural, claridad de la propuesta.
Es la misma `nota_final` de la rúbrica del calificador, en escala 1–10.

**Qué garantiza:** que la página no está rota. Se puede reproducir: las mismas
dimensiones con el mismo peso dan la misma nota.

**Qué no ve:** lo que ve una persona. Una página plana, sin una sola cara y con
una foto de banco de imágenes, saca 9.2 si el contraste y el HTML son correctos.
Y el visitante que iba a llamar no llama.

## Nota comercial (`puntuacion.nota_comercial`)

**Qué mide:** si la página, además de estar bien hecha, convence a quien compra.
La calcula el juez visual sobre la misma captura, en cuatro ejes de 0 a 10:

| eje | qué pregunta | peso |
| --- | --- | --- |
| `impacto` | ¿la primera pantalla se recuerda? | 0.3 |
| `promesa` | ¿se entiende qué ofrece y para quién? | 0.2 |
| `confianza` | ¿parece un negocio que existe de verdad? | 0.3 |
| `contacto` | ¿está claro qué hacer para hablar con ellos? | 0.2 |

Fórmula, tal como queda escrita en el propio informe
(`puntuacion.formula`, y también en `juicio.obra.formula`):

```
nota_comercial = impacto*0.3 + promesa*0.2 + confianza*0.3 + contacto*0.2
```

Redondeada a un decimal. Si el juez no dio los cuatro ejes, no hay nota
comercial: no se rellena el hueco con la media de los que haya.

Ejemplos aritméticos:

- impacto 5, promesa 8, confianza 4, contacto 6 → `1.5 + 1.6 + 1.2 + 1.2` = **5.5**
- impacto 8, promesa 8, confianza 7, contacto 8 → `2.4 + 1.6 + 2.1 + 1.6` = **7.7**

## Aptitud (`apto`)

`informe.json` lleva `apto` en la raíz y otra vez dentro de `puntuacion` (el
mismo valor, calculado una sola vez):

- `true` — nota comercial **≥ 6.5**
- `false` — nota comercial por debajo de 6.5
- `null` — no hubo juicio (el juez falló o no se pudo capturar la obra). Va con
  `puntuacion.motivo`, que dice cuál de las dos cosas pasó.

`null` no es `false`: no haber podido juzgar no es haber juzgado mal.

**No bloquea la publicación.** La página se entrega igual, con su enlace, y el
cliente puede pedir cambios. Lo que cambia es que el informe deja de decir 9.2 a
secas cuando el juez dijo confianza 4: dice las dos notas y para qué da.

## Por qué dos y no una

Si se promedian las dos en un solo número se pierde justo lo que el informe
tiene que enseñar: que una página puede estar técnicamente impecable y no vender.
La técnica es del oficio; la comercial es del cliente. Se entregan juntas, una al
lado de la otra, también en el texto (`informe.resumen` y el mensaje que recibe
el cliente), para que nadie tenga que elegir cuál creer.

## Las fotos: qué consulta se pide y qué foto entra

Lo que sigue no es una preferencia de estilo. Está medido contra la API real de
Unsplash, que es la única que decide si una palabra tiene inventario.

**La consulta no lleva el tipo de negocio pegado.** «mecánico trabajando taller
mecánico de autos» devolvió **0 resultados**, igual que sus variantes con
«equipo» o «entrega». «mecánico trabajando», a secas, devolvió miles. Por eso
`validarConsulta` revienta si una consulta vuelve a pegar la frase del sector
detrás del oficio: es un error de programación, no una foto regular.

**Cada sección tiene una cadena de tres consultas** y baja por ella hasta que
alguna dé una foto utilizable: la del oficio, una más ancha en inglés (donde está
el inventario completo) y una de reserva. Una sección solo puede quedarse sin
foto si fallan las tres; entonces la estructura la imprime sin imagen, nunca con
una al azar.

**El alt decide, no el orden de llegada.** Se piden diez candidatas por consulta
y se elige la primera cuyo alt nombre el oficio —en español o en inglés, por
palabra entera— quedándose con la que además enseña a alguien trabajando. Fuera
quedan las postales de ciudad, el paisaje, las siluetas y las manos sin dueño:
justo lo que dejó la página publicada con una sola foto y esa era «a city with
mountains in the background».

**La sección del lugar no busca la ciudad.** «taller mecánico de autos Medellín
Colombia» devolvió dos resultados y una postal. Lo que se pide es el local del
oficio —fachada, cartel, puerta—, que es lo que el visitante reconoce como «ahí
llevo el carro».

**El consumo tiene tope.** Una obra no hace más de `LIMITES.consultas_fotos`
peticiones, y la misma consulta no se pide dos veces dentro de la misma obra. Lo
que ganó y lo que falló, sección por sección, queda en `informe.json`
(`plan_fotos`) y en la bitácora.

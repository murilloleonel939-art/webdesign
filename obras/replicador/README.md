# replicador

Abre una página real del sector, reproduce su composición y la rellena con
nuestro contenido y nuestras fotos. No inventa una plantilla nueva: copia la que
ya está funcionando y le cambia los datos.

La prueba que decide si sirve: que se parezca a la página que se abre en Chrome.
Por eso la comparación se hace midiendo las dos páginas con el mismo código
(`getBoundingClientRect` por sección, columnas computadas del grid, caja y
`object-fit` de cada imagen, orden de bloques).

## Uso

```bash
node replicar.mjs \
  --url https://ejemplo.com/servicio/algo/ \
  --brief /ruta/brief.json \
  --fotos /ruta/con/fotos \
  --salida /ruta/salida \
  [--captura /ruta/captura.png] [--ancho 1440] [--alto 900]
```

El brief es el mismo que usa `obras/generador` (`negocio`, `propuesta`, `areas`,
`proceso`, `consulta`, `aviso`, `contacto` con su `origen`, `fotos`, `pruebas`).
Si el brief declara fotos por nombre, se usan en ese orden; si no, los jpg de la
carpeta en orden alfabético.

## Salida

```
salida/
├── index.html        página única, sin scripts
├── css/estilo.css    el CSS de la referencia, reescrito
├── img/              solo las fotos que la página usa
└── informe.json      qué se sustituyó, qué se quitó y las medidas antes/después
```

Se abre con doble clic (se probó desde `file://`). No necesita servidor.

## Cómo reproduce

1. Lanza Chromium con `calificador/lib/cdp.mjs` (importado, no modificado),
   1440×900, y espera `document.fonts.ready` e `img.decode()`.
2. Mide la referencia. Esa medida es la que hay que igualar.
3. Reúne el CSS: texto de las hojas del mismo origen y de los `<style>`, en orden
   de documento (las de otro dominio se descartan y se informan).
4. Sustituye sobre el DOM ya renderizado, no re-renderizando:
   - navegación y migas de pan → rótulos de nuestras áreas;
   - `h1` → titular, párrafo siguiente → entradilla;
   - cada sección con `h2` → un área, en orden; su `h3` → puntos del área; sus
     párrafos → problema y puntos repartidos; sus listas → etiquetas cortas;
   - contacto, dirección y horario → los del brief. Un dato `inventado` se
     imprime sin enlace; un horario que el brief no trae se quita y se informa;
   - botones y llamadas → nuestro texto, apuntando a `#consulta`;
   - logo → el nombre compuesto como texto.
5. Reemplaza cada `<img>` y cada `background-image`: portada → la foto de
   portada; el resto → las demás en orden. Se conserva la caja (se fija
   `aspect-ratio` con la medida original) y el `object-fit`.
6. Barrido final: lo que no se sustituyó por posición —copyright, etiquetas
   sueltas— se sustituye por forma del bloque (encabezado, botón, rótulo corto,
   párrafo). Ningún texto de la referencia sobrevive.
7. Quita y anota: `<script>`, `<noscript>`, incrustados y su envoltorio,
   analítica, banners de cookies, carruseles con JS y estrellas de valoración.
   Si la referencia atrapaba el scroll (`height:100vh; overflow:hidden` con un
   script moviendo el contenido), lo suelta: el alto vuelve a ser el del
   contenido y lo escondido queda visible, anotado en `scroll` del informe. Una
   página que ya se desplazaba sola no se toca.
8. Escribe la carpeta, la vuelve a abrir desde el disco y mide el resultado. Esa
   segunda medida es la del informe.

Todo el criterio está en el DOM y en el brief: no hay modelo ni azar. Dos
corridas con la misma entrada dan el mismo hash.

## Dos fases: esqueleto y aplicación

El comando de arriba mide la réplica con Chromium, que cuesta segundos. Para que
el editor del estudio pueda recomponer al instante (`lib/esqueleto.mjs`) el
trabajo está partido en dos:

- **Captura** (`capturarEsqueleto({ url, destino })`), una vez por referencia.
  Abre la página, quita lo que no se puede reproducir y cambia cada texto y cada
  foto por un marcador `@@rep:clave@@`. Guarda `plantilla.html`, `css/estilo.css`
  y `esqueleto.json` en `destino`. No guarda ni una palabra del cliente: los
  marcadores son posiciones (`sec:2:parrafo:1`), no contenido.
- **Aplicación** (`aplicar` / `aplicarEnCarpeta`), todas las veces que haga
  falta, sin navegador y sin red. Rellena los marcadores con el brief y escribe
  `index.html`, `css/estilo.css`, `img/` y `replica.json`. Mismo esqueleto y mismo
  brief dan el mismo hash, byte a byte.

La sustitución en la captura es la misma función de siempre con un brief cuyos
valores son los marcadores: no hay dos copias de la lógica.

## Pruebas

```bash
node --test "tests/*.test.mjs"
```

- `reproduce secciones y columnas`
- `sustituye todos los textos`
- `sustituye todas las imágenes`
- `no deja scripts`
- `no deja URLs del dominio original`
- `quita lo que no puede reproducir y lo informa`
- `el formulario es el nuestro`
- `determinista: dos corridas, mismo hash`
- `el esqueleto no contiene ni un texto del cliente`
- `aplicar dos veces el mismo brief da el mismo hash`
- `aplicar dos briefs distintos da páginas distintas`
- `la página aplicada no deja marcadores ni textos de la referencia`
- `el esqueleto se aplica sin Chromium`
- `el barrido no pega texto detrás de lo ya sustituido`
- `una página que ya se desplazaba no se toca`
- `el scroll atrapado se suelta: el documento crece y se desplaza`
- `el contenido que estaba dentro del contenedor atrapado sigue presente`
- `un titular sustituido no recibe texto añadido después`
- `un párrafo sustituido tampoco`
- `el barrido sigue rellenando lo que de verdad quedó sin sustituir`

La fixture `tests/fixtures/pagina-real.html` es una página real del sector
(`talleraranautooswg.com`) guardada con su CSS y sus imágenes, sin red. El
formulario se prueba aparte: esa página cotiza por WhatsApp y no trae ninguno.
`tests/fixtures/pagina-atrapada.html` es una página con la ventana atrapada
(`height:100vh; overflow:hidden`) y un titular con un `span` dentro: cubre los
dos defectos de arriba.

## Límites, dichos sin adornos

- El alto de una sección cambia si nuestro texto es más largo que el original:
  el ancho y las columnas se conservan, el alto no puede.
- Un carrusel o un mapa incrustado se quita; no se reproduce.
- Los textos de relleno se repiten cuando la referencia tiene más huecos que
  contenido el brief. Se nota en las listas de etiquetas y en el pie.
- Si la referencia pide un dato que el brief no trae (un horario, una foto más),
  ese bloque desaparece; no se inventa.
- Nada de esto genera formularios con envío real: el formulario es nuestro, sin
  backend.

## Herramientas

```bash
node tools/lado-a-lado.mjs --izquierda ref.png --derecha replica.png --salida par.png
```

Compone las dos capturas de página completa en una sola imagen con Chromium, sin
librerías de imagen.

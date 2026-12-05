# Atelier — especificación de construcción (v1)

Proyecto nuevo, independiente de `platform`/`editor`/`agents/design`. No los importa,
no los toca, no comparte base de datos. Vive en `apps/atelier`.

## Qué es

Un estudio de diseño en una caja. El cliente escribe una frase («una cafetería en
Barranquilla»), recibe **la página terminada**, y a partir de ahí **edita tocando la
página**: hace clic en un titular y escribe, hace clic en una foto y la cambia. No hay
bloques, no hay panel de componentes, no hay inspector. Se busca lo que se quiere y se
toca.

## Criterio de aceptación del producto

Un dueño de cafetería, sin ayuda, en cinco minutos:

1. Escribe su frase.
2. Ve **su página**, no un editor vacío.
3. Cambia el titular haciendo clic en él y escribiendo encima.
4. Cambia la foto del local haciendo clic en la foto.
5. Lee tres sugerencias concretas del estudio («a tu página le falta el horario») y
   acepta una con un clic.
6. Publica y copia su enlace.

Si alguno falla, no está hecho.

## Arquitectura

- `apps/atelier` — app propia. React 18 + esbuild, servidor Node `http` propio
  (`PORT=4400`). Sin Postgres, sin sesión: el sitio vive en memoria + `localStorage`.
- Tres piezas:
  - `motor/` — puro, sin DOM. Frase → sector → dirección de arte → plan de secciones →
    copy → fotos → sugerencias. Testeable con `node --test`.
  - `lienzo/` — React. Renderiza el plan como página real, con edición en sitio.
  - `chat/` — la conversación y las sugerencias accionables.
- Publicar = un HTML autocontenido (CSS y JS embebidos) descargable y servible en
  `/p/<id>`.

## Edición en sitio (lo que nos separa de un editor de bloques)

- Todo texto del sitio es `contenteditable` activado al pasar el ratón: contorno
  punteado, `Esc` revierte, `Enter`/salir confirma. Nada de modales para cambiar una
  palabra.
- Clic en una imagen o vídeo → popover de tres opciones: subir archivo, pegar URL,
  quitar. Un vídeo se inserta como `<video autoplay muted loop playsinline>` con
  `poster`.
- Clic en el fondo de una sección → cambiar su variante (papel/tinta/foto).
- Ningún control añade cromo visible sobre la página cuando no se está editando:
  el modo edición aparece al pasar por encima, no antes.

## Sugerencias (lo que Airo dice y aquí se hace con criterio)

Van al motor, no al modelo de lenguaje. Se calculan por reglas sobre la página generada
y cada una es un cambio aplicable en un clic:

- Falta horario, dirección o teléfono → se piden y se añaden.
- Hay precios sin precio → se numeran.
- Titular con más de 60 caracteres → propuesta más corta.
- Una sola foto → propuesta de tres que combinen con el sector.
- Sección sin trabajo → se retira.
- Menú de 4 o de 8 tarjetas → retícula que no deje huérfanas.

Cada sugerencia lleva un botón: `Aplicar`. Al aplicarla se ve el cambio, se puede
deshacer y pasa a la siguiente.

## Direcciones de arte (el motor elige por sector; no hay una sola plantilla)

| Dirección | Para | Papel | Tinta | Acento | Display | Texto | Datos |
|---|---|---|---|---|---|---|---|
| `tostado` | café, comida, artesanía | `#F6F1E8` | `#16120F` | `#A24D22` | Fraunces | Work Sans | IBM Plex Mono |
| `acero` | taller, obra, servicio técnico | `#0E0F11` | `#ECEDEF` | `#C7F04A` | Archivo | Work Sans | IBM Plex Mono |
| `sala` | belleza, clínica, bienestar | `#FBF9F6` | `#1B1A18` | `#6E7F6A` | Newsreader | Work Sans | IBM Plex Mono |

Una dirección es material, no plantilla: fija tipos, color, retícula, tratamiento de
foto y detalle. El plan de la página sale del oficio del negocio, no de la dirección.

## Carta anti-slop (reglas duras, se revisan con captura)

1. Nada de degradados morados/azules, halos, glasmorfismo, ni `Inter`/`Geist`.
2. Nada de «centrado + tres tarjetas + llamada» como esqueleto.
3. Sin la etiqueta pequeña en mayúsculas sobre cada titular (el tic nº1 de la IA).
4. Sin emoji como icono. Iconos: SVG en línea, trazo 1.5.
5. Nunca una retícula de N tarjetas que deje una huérfana: las columnas dividen N.
6. Máximo dos familias + una mono, tres tamaños por página.
7. Se inventa el contenido: nombre, carta, precios, horario, dirección, párrafos y frase
   de cliente. La página se enseña llena, nunca con huecos ni «pendiente». Lo inventado
   es el borrador del cliente y él decide qué deja; no se marca, no se avisa y no se
   bloquea. La única red de seguridad es que **todo se edita tocándolo**.
8. Cada página: cabecera con navegación y teléfono, y termina en la acción.
9. Contraste AA, foco visible, `prefers-reduced-motion` respetado, cero scroll
   horizontal a 390 px.
10. Ningún control nativo visible: nada de `input[type=file]` a la vista, ni botones
    grises del navegador, ni borde azul del sistema. Todo control es botón o campo
    propios, porque el control del sistema rompe el material de la página y delata
    que lo que se está viendo es un formulario.

## Anatomía de una página de cafetería (la vara para `tostado`)

Siete secciones, ninguna de relleno, en este orden:

1. **Cabecera** pegajosa y fina (64 px): nombre del local a la izquierda, navegación al
   centro (`Carta · El local · Horario`), teléfono y WhatsApp a la derecha. En móvil
   queda el nombre y un botón de llamada.
2. **Portada** asimétrica 7/5: titular en Fraunces de 64–76 px con interlineado 1.02,
   entradilla de 20 px a 46 caracteres de medida, una llamada primaria sólida y una
   secundaria de texto con subrayado. La foto entra por la derecha y sangra hasta el
   borde de la ventana. Nada centrado.
3. **La barra**: la carta como lista de precios en dos columnas con puntos guía
   (`Espresso solo ···· 6.000`), agrupada por familia. No son tarjetas.
4. **El local**: una foto grande a la izquierda y dos párrafos cortos a la derecha, con
   el número de mesas y el año de apertura como datos en mono. Sin iconos decorativos.
5. **Horario y sitio**: banda de tinta con horario por días, dirección, y enlace a mapa.
   Si el cliente no lo dio, la sección no se pinta.
6. **Una frase de cliente** real o nada. Sin carrusel, sin estrellas inventadas.
7. **Cierre** con la acción grande y el pie con dirección, teléfono y copyright.

Lo que **no** lleva: banda de marquesina, carrusel de fotos, contadores, «Ventajas» con
tres columnas de iconos, ni tarjetas de producto con sombra.

## Alcance de esta entrega

`tostado` completo y pulido, chat, edición en sitio, sugerencias, publicar. `acero` y
`sala` quedan como dirección declarada y se implementan después. Sin autenticación, sin
cobro, sin dominio propio.

# Banco de fotos por oficio

Resuelve el bloqueo del punto 7 de la fase 1: la regla 10 exigía foto real y solo
cafetería tenía banco, así que siete oficios no podían producir salida válida del
Director y caían siempre al motor.

## Origen

`deploy/photo-bank/unsplash/`, licencia Unsplash, con manifiesto en
`deploy/photo-bank/unsplash/manifest.json`. El `alt` de cada foto **se copia literal del
manifiesto**, no se reescribe: describir una imagen que no has visto es inventarse la foto.

## Reparto

Ningún oficio se queda sin foto por capricho; el que se queda, se queda a propósito.

| oficio | dirección | portada | local | detalle |
|---|---|---|---|---|
| cafeteria | tostado | *(ya está)* `hosteleria/hero-01.jpg` | `hosteleria/gallery-02.jpg` | `hosteleria/hero-03.jpg` |
| restaurante | tostado | `hosteleria/hero-02.jpg` | `hosteleria/gallery-05.jpg` | `hosteleria/gallery-06.jpg` |
| panaderia | tostado | `hosteleria/hero-01.jpg` | `comercio/gallery-03.jpg` | `hosteleria/gallery-06.jpg` |
| artesania | tostado | `taller/hero-07.jpg` | `taller/gallery-08.jpg` | `taller/gallery-05.jpg` |
| taller | acero | `taller/hero-05.jpg` | `taller/gallery-09.jpg` | `taller/gallery-01.jpg` |
| obra | acero | `taller/hero-01.jpg` | `taller/gallery-02.jpg` | `taller/gallery-03.jpg` |
| servicio-tecnico | acero | `taller/hero-02.jpg` | `taller/gallery-06.jpg` | `taller/gallery-07.jpg` |
| belleza | sala | `belleza/hero-01.jpg` | `belleza/gallery-05.jpg` | `belleza/gallery-07.jpg` |
| clinica | sala | `salud/hero-04.jpg` | `salud/gallery-05.jpg` | `salud/gallery-09.jpg` |
| bienestar | sala | **sin foto, a propósito** | — | — |
| negocio-local | tostado | `comercio/hero-06.jpg` | `comercio/gallery-02.jpg` | `comercio/gallery-08.jpg` |

`panaderia` comparte la portada de `cafeteria` porque el manifiesto no tiene una foto de
horno en horizontal; el `alt` dice lo que se ve (el interior de un café), no lo que nos
gustaría que fuera. Un oficio con la foto repetida es un problema menor que un oficio con
una foto mentida.

## Por qué `bienestar` va sin foto

No hay ninguna foto de spa, yoga ni masaje en el banco, y una barbería no es un centro de
bienestar. Ese oficio trabaja con la portada tipográfica, que es una decisión de diseño y no
un hueco: papel limpio, titular grande, nada más. Es además el caso que prueba que la regla
10 condicional funciona.

## Regla 10, corregida

La regla 10 de `docs/DIRECTOR.md` pasa a ser:

> 10. Si el oficio tiene banco de fotos, `fotoPortada` es obligatoria y debe ser una de sus
>     fotos reales. Si no lo tiene, `fotoPortada` se prohíbe y `gesto` no puede ser
>     `foto-completa`: quedan `partida` y `tipografica`.

Un oficio sin foto no puede producir una salida inválida por algo que no depende de él.

## Archivos

Destino: `apps/atelier/public/fotos/<oficio>-<uso>.jpg`, con el kebab del oficio
(`servicio-tecnico-portada.jpg`). Las tres de cafetería conservan su nombre actual
(`hero-01.jpg`, `gallery-02.jpg`, `hero-03.jpg`) para no romper el plan ni las pruebas.

Cada archivo nuevo entra también en la lista blanca `ARCHIVO_FOTO` de `src/server.ts` y en
`public/fotos/CREDITOS.md` con el fotógrafo y el enlace del manifiesto.

Prueba: todo oficio de `POR_SECTOR` con banco tiene sus tres fotos en disco, y ninguno de los
archivos que sirve el servidor está fuera de `ARCHIVO_FOTO`.

# Atelier

Un estudio de diseño en una caja: escribes una frase («una cafetería en Barranquilla») y sale la página terminada.

Paquete `@webdesign/atelier`: React + esbuild, servidor Node `http` propio (`PORT=4400`), sin base de datos ni sesión.

    pnpm --filter @webdesign/atelier build
    PORT=4400 node apps/atelier/dist/servidor.js
`GET /` sirve la app con la cafetería de ejemplo; `GET /p/<id>` sirve el sitio publicado como HTML autocontenido.
Pruebas y tipos: `pnpm --filter @webdesign/atelier test` y `pnpm --filter @webdesign/atelier typecheck`. Fase 1: solo `tostado`.

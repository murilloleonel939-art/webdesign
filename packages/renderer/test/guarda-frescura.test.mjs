import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// DIST/ VIEJO: FALLO, NO VERDE.
//
// POR QUÉ ESTA PRUEBA EXISTE: casi todas las suites de este paquete importan
// `../dist/`, no `../src/`. Con `turbo run test` no hay problema (`test` depende
// de `build` en turbo.json), pero al ejecutar la suite suelta —`pnpm test` en el
// paquete— nadie compila antes, y las pruebas pueden quedarse en verde midiendo
// código que ya no existe. El verde falso es peor que el rojo.
//
// DE DÓNDE SALE EL CRITERIO: es el mismo de `variantes-css.test.mjs`, que ya lo
// resolvía para su propio fichero. Aquí se saca de una suite concreta a una
// guarda suelta, para que valga para las diecinueve restantes sin tocarlas.
//
// CONTRA QUÉ SE COMPARA: contra TODOS los fuentes de `src/`, no contra uno a
// mano. Los fuentes se descubren recorriendo el directorio: un `src/` nuevo queda
// cubierto sin tocar la prueba.
//
// POR QUÉ `mtime` Y NO OTRA COMPROBACIÓN: compilar dentro de la prueba sería
// correcto y carísimo (un `tsc` por corrida), y comparar contenidos contra
// `dist/` supone reimplementar el compilador. El `mtime` es la señal más barata
// que responde a «¿se editó algo después de compilar?». Sus dos puntos flacos se
// tratan aparte, sin convertirlos en rojo injustificado:
//   - `dist/` no existe (clon nuevo, `dist` ignorado): no se compara nada; el
//     mensaje dice «falta compilar», que es exactamente lo que pasa.
//   - `dist/` restaurado por la caché de turbo: las `mtime` dejan de ser
//     comparables entre sí, pero una entrada de caché solo se sirve si el hash
//     de los fuentes coincide, es decir, si el `dist/` ES el de esos fuentes.
//     Si aun así sale rojo, el remedio que pide el mensaje —un `build`— es
//     idempotente y barato; al revés, un verde falso publica CSS y HTML viejos.
//   - `mtime` de los fuentes por debajo de `dist/index.js`: si una copia (`cp -p`,
//     `rsync -a`) conserva marcas de tiempo antiguas o el reloj del sistema va
//     retrasado tras editar, un fuente puede quedar con `mtime` menor que el
//     `dist/` ya compilado. La guarda da verde aunque `dist/` esté obsoleto; no
//     hay señal barata que distinga este caso del correcto, así que queda fuera
//     del alcance de esta prueba.
const DIST = new URL("../dist/index.js", import.meta.url);
const SRC = fileURLToPath(new URL("../src/", import.meta.url));

const SIN_COMPILAR =
  "falta compilar: pnpm --filter @webdesign/renderer build — " +
  "packages/renderer/dist/index.js no existe o es más viejo que los fuentes de " +
  "packages/renderer/src/, así que las suites de este paquete medirían código viejo.";

/** Todos los fuentes de `src/`, recursivo y descubierto en tiempo de corrida. */
function fuentesDeSrc() {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) => join(entrada.parentPath, entrada.name));
}

test("dist/index.js no es más viejo que ningún fuente de src/", () => {
  assert.ok(existsSync(DIST), SIN_COMPILAR);

  const fuentes = fuentesDeSrc().map((ruta) => ({ ruta, mtime: statSync(ruta).mtimeMs }));
  assert.ok(
    fuentes.length > 0,
    "no se encontró ningún fuente en packages/renderer/src/: la guarda de frescura no puede comparar nada",
  );

  const masNuevo = fuentes.reduce((a, b) => (b.mtime > a.mtime ? b : a));
  const dist = statSync(DIST).mtimeMs;
  const nombre = masNuevo.ruta.slice(SRC.length);
  assert.ok(
    dist >= masNuevo.mtime,
    `falta compilar: pnpm --filter @webdesign/renderer build — ` +
      `packages/renderer/src/${nombre} es más nuevo que packages/renderer/dist/index.js, ` +
      "así que las suites de este paquete medirían código viejo.",
  );
});

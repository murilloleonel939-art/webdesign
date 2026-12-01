import { test } from "node:test";
import assert from "node:assert/strict";
import { assetHeaders } from "../dist/server.js";

// T-043a fase 2 — hallazgo bloqueante de Security: el servidor de assets de
// `/assets/<sitio>/<image|video|poster>/<fichero>` solo mapeaba png/jpg/jpeg/webp,
// así que un `.mp4` o un `.webm` salían como `application/octet-stream` y el
// navegador podía negarse a reproducir el vídeo de fondo; un `.avif` tampoco se
// pintaba. Aquí se fija el tipo de cada extensión y la cabecera `nosniff`.

test("el video se sirve con su tipo, no como octet-stream", () => {
  assert.equal(assetHeaders("/s/assets/video/v1.mp4")["content-type"], "video/mp4");
  assert.equal(assetHeaders("/s/assets/video/v1.webm")["content-type"], "video/webm");
  // La extensión se compara sin distinguir mayúsculas.
  assert.equal(assetHeaders("/s/assets/video/V1.MP4")["content-type"], "video/mp4");
});

test("las imagenes siguen igual y el avif entra en el mapa", () => {
  assert.equal(assetHeaders("/s/assets/image/a1.png")["content-type"], "image/png");
  assert.equal(assetHeaders("/s/assets/image/a1.jpg")["content-type"], "image/jpeg");
  assert.equal(assetHeaders("/s/assets/image/a1.jpeg")["content-type"], "image/jpeg");
  assert.equal(assetHeaders("/s/assets/image/a1.webp")["content-type"], "image/webp");
  assert.equal(assetHeaders("/s/assets/poster/p1.avif")["content-type"], "image/avif");
});

test("una extension desconocida sigue cayendo a octet-stream", () => {
  assert.equal(assetHeaders("/s/assets/image/raro.gif")["content-type"], "application/octet-stream");
  assert.equal(assetHeaders("/s/assets/image/sin-extension")["content-type"], "application/octet-stream");
});

test("todo asset lleva nosniff y la cache de siempre", () => {
  // `nosniff` impide que el navegador adivine el tipo por el contenido: lo que
  // dice la cabecera es lo que se usa, también con un fichero cambiado.
  for (const f of ["/s/assets/video/v1.mp4", "/s/assets/image/a1.webp", "/s/assets/image/raro.gif"]) {
    const h = assetHeaders(f);
    assert.equal(h["x-content-type-options"], "nosniff", `falta nosniff en ${f}`);
    assert.equal(h["cache-control"], "private, max-age=3600", `falta la cache en ${f}`);
  }
});

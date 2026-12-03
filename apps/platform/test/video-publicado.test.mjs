import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { migrate, ensureTestDatabase } from "@webdesign/db";
import { createApp } from "../dist/server.js";
import { cerrarServidor } from "./server-close-util.mjs";

// T-043a — DEUDA DE PRUEBA REAL: UN SITIO PUBLICADO CON VÍDEO, DE PUNTA A PUNTA.
//
// POR QUÉ ESTA SUITE EXISTE. El vídeo se probó por partes y siempre por piezas:
// el MIME en `assets-mime.test.mjs`, la licencia en el linter, la hoja en
// `video-css.test.mjs`, el script en la suite de `site-js`. Ninguna de esas
// pruebas recorre el camino que hace el dueño de verdad: subir un vídeo y un
// póster, guardar una sección `image` que los use, publicar, y mirar el HTML
// que queda servido en la release. Aquí se mira ESO: la release publicada, en
// disco y por HTTP, no el documento ni el borrador.
//
// QUÉ NO PRUEBA (importante, para no vender de más):
//   - No decodifica vídeo. El navegador no entra en juego: se comprueba el
//     marcado y las cabeceras, no que el vídeo se reproduzca.
//   - El fichero que se sube NO es un MP4 válido. Es una cabecera `ftyp` con
//     el tamaño justo y relleno detrás. Vale porque lo único que decide el
//     tipo en este sistema es `sniffMime` (packages/assets/src/index.ts:85),
//     que lee los 16 primeros bytes y busca `ftyp` en la posición 4 con marca
//     `isom`/`mp42`/`iso2`/`avc1`/`mp41` (aquí `isom`). Y vale como vídeo para
//     el resto del camino —límite de peso, cuota de 6 vídeos, hardlink a la
//     release, `content-type` por extensión— porque todo eso se decide por
//     mime y bytes, nunca abriendo el fichero como contenedor.

if (process.env.DB_TEST_CONFIRM !== "destroy-test-db" || !process.env.DB_TEST_URL) {
  test("pruebas del vídeo publicado omitidas: falta DB de pruebas", { skip: true }, () => {});
} else {
  /**
   * Un «MP4» de `size` bytes: caja `ftyp` de 16 bytes con marca `isom`.
   *
   * Los 4 primeros bytes son el tamaño de la caja (0x18 = 24, big-endian, que
   * es como se lee un MP4), los 4 siguientes `ftyp` —lo que mira el sniffing—
   * y la marca `isom`. El resto es relleno: no hay `moov` ni `mdat`, así que
   * un reproductor real diría que el fichero está roto. Es a propósito: aquí
   * se prueba el camino de publicación, no el códec.
   */
  const mp4 = (size) => {
    const head = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0];
    return Uint8Array.from([...head, ...new Array(Math.max(0, size - head.length)).fill(0)]);
  };

  // PNG mínimo: basta la firma para el sniffing (`sniffMime` mira 89 50 4e 47).
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(0)]);
  // El `kind=poster` NO admite PNG (MIME_BY_KIND: jpeg y webp), así que el
  // póster va en JPEG. No es capricho del test: es la lista cerrada del
  // sistema, y subir un PNG como póster da 422 mime_not_allowed.
  const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(200).fill(0x20)]);

  // Un vídeo de ~40 KB: suficiente para que un hardlink/copia equivocada se
  // note en el tamaño, y muy por debajo de los 8 MB de límite.
  const VIDEO = mp4(40_000);
  const VIDEO_ALT = "Fachada en movimiento";

  let pool, appPool, server, port, sitesRoot, hostsRoot, cookie, savedRedisUrl, hadRedisUrl;

  const call = (method, path, body) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers: {
          host: "panel.example.com",
          ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
          ...(cookie ? { cookie } : {}),
        } },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, json: text.startsWith("{") ? JSON.parse(text) : undefined, text }));
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  const callRaw = (method, path) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers: { host: "public.example.com" } },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        },
      );
      req.on("error", reject);
      req.end();
    });

  /** Sube bytes como asset de `kind` y devuelve `{ status, json }`. */
  const upload = (siteId, kind, bytes, mime) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: "127.0.0.1", port, path: `/api/sites/${siteId}/assets?kind=${kind}`, method: "POST",
          headers: { host: "panel.example.com", cookie, "content-type": mime, "content-length": bytes.length } },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode, json: text ? JSON.parse(text) : undefined }));
        },
      );
      req.on("error", reject);
      req.write(Buffer.from(bytes));
      req.end();
    });

  const ASSET_BASE = {
    schemaVersion: 1,
    meta: { name: "Taller Viñes", lang: "es" },
    design: { brief: "b", idea: "i", presetId: "p", dials: { variance: 5, motion: 5, density: 5 } },
    theme: { colors: { ground: "#F4EFE6", ink: "#1B1B1B", accent: "#B3422B" },
      typography: { family: "Inter", scale: "s" }, spacing: { margin: 24, sectionGap: 160 }, radius: "square" },
  };

  /** Documento de una página con la sección `image` que lleva vídeo y póster. */
  const videoDoc = ({ assetId, video, poster, extraSections = [] }) => ({
    ...ASSET_BASE,
    pages: [{ id: "p_home", slug: "/", seo: { title: "Inicio", description: "Bienvenido", noindex: false },
      sections: [
        { id: "s_video", type: "image", props: { assetId, alt: VIDEO_ALT, video, poster } },
        ...extraSections,
      ] }],
    assets: [{ id: assetId, alt: VIDEO_ALT, credit: null }, { id: video, alt: "", credit: null }, { id: poster, alt: "", credit: null }],
  });

  /** Documento sin vídeo: la foto suelta de siempre. */
  const photoOnlyDoc = (assetId) => ({
    ...ASSET_BASE,
    pages: [{ id: "p_home", slug: "/", seo: { title: "Inicio", description: "Bienvenido", noindex: false },
      sections: [{ id: "s_foto", type: "image", props: { assetId, alt: "Fachada" } }] }],
    assets: [{ id: assetId, alt: "Fachada", credit: null }],
  });

  const saveDraftDoc = async (siteId, doc) => {
    const rev = await call("GET", `/api/sites/${siteId}/draft`);
    assert.equal(rev.status, 200);
    const saved = await call("PUT", `/api/sites/${siteId}/draft`, { doc, expectedRev: rev.json.rev });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    return saved;
  };

  const publishSite = async (siteId) => {
    const pub = await call("POST", `/api/sites/${siteId}/publish`, { confirmWarnings: true, confirmVisual: true });
    return pub;
  };

  // Sin confirmar nada: es el camino por el que un hallazgo `error` de 6.4
  // (por ejemplo IMAGE_LICENSE_MISSING) de verdad bloquea. `publishSite` manda
  // `confirmWarnings: true` siempre, así que con él NUNCA se ve el 409 de
  // contenido: el dueño ya ha dicho «publica igual».
  const publishUnconfirmed = async (siteId) =>
    await call("POST", `/api/sites/${siteId}/publish`, {});

  // Spec 1.15: solo un sitio `active` por cuenta. Las pruebas comparten una
  // cuenta, así que cada una despublica lo que publica antes de la siguiente.
  const unpublishSite = async (siteId) => {
    const r = await call("POST", `/api/sites/${siteId}/unpublish`, {});
    assert.equal(r.status, 200, JSON.stringify(r.json));
  };

  const releaseHtml = (siteId) => readFileSync(join(sitesRoot, siteId, "public", "index.html"), "utf8");

  // Spec 1.15: un solo sitio `active` por cuenta. `after` de un test no basta
  // —si el test falla antes de llegar a su `unpublish`, el siguiente arranca
  // con un sitio colgando—, así que cada test comprueba el estado ANTES de
  // crear nada. Se mira la tabla directamente porque es el hecho que el
  // índice único protege.
  const noActiveSites = async () => {
    const { rows } = await pool.query("SELECT id FROM sites WHERE status = 'active'");
    assert.equal(rows.length, 0, `queda un sitio active colgando: ${rows.map((r) => r.id).join(",")}`);
  };

  // El HTML trae en el `<head>` comentarios CSS que citan literalmente
  // `<video autoplay>` y `<video>` (son texto de documentación dentro de
  // `<style>`, no marcado real). Si se busca el `<video>` en el HTML entero,
  // el primer match cae en ese comentario y la prueba deja de mirar el
  // `<video>` real del `<body>`. Por eso se corta el HTML en `<body>` y se
  // busca solo a partir de ahí.
  const bodyHtml = (html) => {
    const i = html.indexOf("<body>");
    assert.ok(i >= 0, "el HTML tiene que traer <body>");
    return html.slice(i);
  };

  const assetPath = async (assetId) =>
    (await pool.query("SELECT path, kind FROM assets WHERE id = $1", [assetId])).rows[0];

  before(async () => {
    sitesRoot = mkdtempSync(join(tmpdir(), "sites-video-"));
    hostsRoot = mkdtempSync(join(tmpdir(), "hosts-video-"));
    process.env.HOSTS_ROOT = hostsRoot;
    // Sin Redis en esta suite: no se usan design-runs aquí, y dejar la URL
    // puesta arriesga que el servidor hable con un Redis real ajeno a la
    // prueba. Se restaura en `after`, como hace design-runs.test.mjs.
    hadRedisUrl = Object.prototype.hasOwnProperty.call(process.env, "REDIS_URL");
    savedRedisUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    const admin = new pg.Pool({ connectionString: process.env.DB_TEST_URL });
    const url = await ensureTestDatabase(admin, process.env.DB_TEST_URL, "platform");
    await admin.end();
    pool = new pg.Pool({ connectionString: url });
    // El pool vive en otra tabla que este `DROP` no toca: `migrate` solo aplica
    // las migraciones de `schema_migrations`, asi que 0010 no vuelve a correr y
    // `used` sigue sumando corrida tras corrida hasta vaciar la zona (180) y
    // publicar se queda sin hostname. `domains` tampoco se dropea aqui y sus
    // filas `kind='pool'` se acumulaban corrida tras corrida: tambien son una
    // bomba de reloj para `used < capacity` (hosting.ts). Se borran primero y
    // despues se recalcula `used` desde lo que queda, asi que `used` vuelve a 0.
    await pool.query("DELETE FROM domains WHERE kind = 'pool'");
    await pool.query("UPDATE site_domain_pool SET used = (SELECT count(*) FROM domains WHERE kind = 'pool' AND status <> 'removed')");
    // `design_templates` va en la lista: 0031 le quita `sections` y 0028, al
    // reejecutarse tras el reset de `schema_migrations`, la volveria a pedir.
    for (const t of ["sites", "site_members", "site_drafts", "site_versions", "assets", "audit_log", "users", "user_sessions", "schema_migrations", "design_templates"]) {
      await pool.query(`DROP TABLE IF EXISTS ${t} CASCADE`);
    }
    await migrate(pool);
    // RLS no aplica al superusuario: se prueba con el rol de la aplicacion.
    await pool.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_platform') THEN CREATE ROLE app_platform LOGIN; END IF; END $$");
    await pool.query("ALTER ROLE app_platform LOGIN PASSWORD 'test'");
    appPool = new pg.Pool({ connectionString: url.replace(/\/\/[^@]*@/, "//app_platform:test@") });
    server = createApp({ pool: appPool, sitesRoot });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;

    const { createUser, startSession } = await import("../dist/api.js");
    const userId = await createUser(pool, "video@example.com", "Video", "contrasena-larga");
    cookie = `sid=${await startSession(pool, userId)}`;
  });

  after(async () => {
    if (server) {
      await cerrarServidor(server);
    }
    await appPool?.end();
    // Rol del CLÚSTER, no de la base: `DB_TEST_CONFIRM` protege la base de
    // pruebas, no el clúster, así que dejarlo con contraseña pondría también
    // en riesgo el rol real de la aplicación. Se restaura ANTES de cerrar
    // `pool`, igual que hace packages/db/test/rls.test.mjs con app_llm_gateway.
    try {
      await pool?.query("ALTER ROLE app_platform PASSWORD NULL");
    } catch (error) {
      process.stderr.write(`video-publicado.test: no se pudo limpiar la contraseña de app_platform: ${String(error?.message ?? error)}\n`);
    }
    await pool?.end();
    if (sitesRoot) rmSync(sitesRoot, { recursive: true, force: true });
    if (hostsRoot) rmSync(hostsRoot, { recursive: true, force: true });
    if (hadRedisUrl) process.env.REDIS_URL = savedRedisUrl;
    else delete process.env.REDIS_URL;
  });

  // -------------------------------------------------------------------------
  // 1. El viaje completo: subir, guardar, publicar y mirar la release
  // -------------------------------------------------------------------------

  test("un sitio publicado con vídeo: la release sale con el <video> correcto y lo sirve por HTTP", async () => {
    await noActiveSites();
    const created = await call("POST", "/api/sites", { name: "Taller Viñes" });
    assert.equal(created.status, 201);
    const siteId = created.json.id;

    const foto = await upload(siteId, "image", PNG, "image/png");
    assert.equal(foto.status, 201, JSON.stringify(foto.json));
    const vid = await upload(siteId, "video", VIDEO, "video/mp4");
    assert.equal(vid.status, 201, JSON.stringify(vid.json));
    const pos = await upload(siteId, "poster", JPEG, "image/jpeg");
    assert.equal(pos.status, 201, JSON.stringify(pos.json));

    // El sniffing guardó lo que debía: si el vídeo hubiera entrado como imagen
    // (o no hubiera entrado), el resto de la prueba estaría midiendo otra cosa.
    const vidRow = await assetPath(vid.json.id);
    assert.equal(vidRow.kind, "video");
    assert.match(vidRow.path, /^video\//);
    const posRow = await assetPath(pos.json.id);
    assert.equal(posRow.kind, "poster");
    assert.match(posRow.path, /^poster\//);

    await saveDraftDoc(siteId, videoDoc({ assetId: foto.json.id, video: vid.json.id, poster: pos.json.id }));
    const pub = await publishSite(siteId);
    assert.equal(pub.status, 200, JSON.stringify(pub.json));

    // --- Sobre la RELEASE publicada, no sobre el borrador ---
    const html = releaseHtml(siteId);
    const body = bodyHtml(html);

    // Exactamente un `<video>` en el cuerpo: si el renderer pintara dos (el
    // respaldo y el vídeo, por ejemplo), lo de abajo pasaría por casualidad
    // midiendo el que no toca.
    const videos = body.match(/<video\b[^>]*>/g) ?? [];
    assert.equal(videos.length, 1, `esperaba 1 <video> en el body, hay ${videos.length}`);
    const tag = videos[0];
    assert.match(tag, /\smuted(?=[\s>])/, "muted: no suena aunque se mueva");
    assert.match(tag, /\sloop(?=[\s>])/, "loop: no para");
    assert.match(tag, /\splaysinline(?=[\s>])/, "playsinline: iOS no lo abre a pantalla completa");
    assert.match(tag, /\sautoplay(?=[\s>])/, "autoplay: es fondo decorativo, no reproductor");
    assert.match(tag, /preload="metadata"/, "preload=metadata: trae el primer fotograma sin bajar el fichero");
    assert.match(tag, /\stabindex="-1"/, "tabIndex=-1: no se enfoca");
    assert.match(tag, /\saria-hidden="true"/, "aria-hidden: es adorno, no contenido");
    assert.doesNotMatch(tag, /\scontrols(?=[\s>=])/, "sin controls: no es un reproductor");

    // El póster apunta a la URL con siteId (la ruta pública de verdad).
    const poster = /\sposter="([^"]+)"/.exec(tag);
    assert.ok(poster, "el <video> tiene que llevar póster");
    assert.match(poster[1], new RegExp(`^/assets/${siteId}/poster/`), poster[1]);

    // --- El fichero de vídeo EXISTE en la release y se sirve como vídeo ---
    // La release guarda los assets bajo `assets/<siteId>/<ruta>` (la misma
    // composición que la URL pública que se comprueba abajo), no sueltos en la
    // raíz: `vidRow.path` es solo `video/<fichero>`.
    const relVideo = join(sitesRoot, siteId, "public", "assets", siteId, vidRow.path);
    assert.equal(existsSync(relVideo), true, `falta el vídeo en la release: ${relVideo}`);
    // El enlazado es por hardlink: los bytes son los mismos que se subieron.
    assert.equal(readFileSync(relVideo).length, VIDEO.length);

    const served = await callRaw("GET", `/assets/${siteId}/${vidRow.path}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers["content-type"], "video/mp4");
    assert.equal(served.headers["x-content-type-options"], "nosniff");
    assert.equal(served.body.length, VIDEO.length);
    // Y son los bytes de un MP4 según la cabecera: no se sirve basura con nombre de vídeo.
    assert.equal(served.body.subarray(4, 8).toString("latin1"), "ftyp");

    // El póster se sirve también, con su tipo real.
    const servedPoster = await callRaw("GET", poster[1]);
    assert.equal(servedPoster.status, 200);
    assert.equal(servedPoster.headers["content-type"], "image/jpeg");
    assert.equal(servedPoster.headers["x-content-type-options"], "nosniff");

    await unpublishSite(siteId);
  });

  // -------------------------------------------------------------------------
  // 2. «Reducir movimiento»: la página que necesita `site.js` abre la CSP
  // -------------------------------------------------------------------------

  test("la página con vídeo carga site.js y su CSP pasa a 'self'; la página sin vídeo sigue en 'none'", async () => {
    // El vídeo trae `autoplay` y el CSS no puede pararlo: hace falta `site.js`
    // para detenerlo con «reducir movimiento». Eso obliga a abrir `script-src`
    // a `'self'` en ESA página, y solo en esa.
    await noActiveSites();
    const withVideo = await call("POST", "/api/sites", { name: "Con vídeo" });
    assert.equal(withVideo.status, 201);
    const withVideoId = withVideo.json.id;

    // El vídeo se sube sin póster a propósito: así también se ve que el
    // respaldo cae a la foto de la sección y no hace falta el póster.
    const fotoA = await upload(withVideoId, "image", PNG, "image/png");
    const vidA = await upload(withVideoId, "video", VIDEO, "video/mp4");
    assert.equal(fotoA.status, 201);
    assert.equal(vidA.status, 201);
    await saveDraftDoc(withVideoId, videoDoc({ assetId: fotoA.json.id, video: vidA.json.id, poster: fotoA.json.id }));
    const pubA = await publishSite(withVideoId);
    assert.equal(pubA.status, 200, JSON.stringify(pubA.json));

    const htmlA = releaseHtml(withVideoId);
    assert.match(htmlA, /Content-Security-Policy" content="[^"]*script-src 'self'[^"]*"/, "con vídeo: script-src 'self'");
    assert.doesNotMatch(htmlA, /Content-Security-Policy" content="[^"]*script-src 'none'/, "con vídeo no puede quedarse en 'none'");
    assert.match(htmlA, /<script defer src="\/site\.js"><\/script>/, "carga site.js desde el propio dominio");
    assert.equal(existsSync(join(sitesRoot, withVideoId, "public", "site.js")), true, "site.js está en la release");
    // Y el script sigue quitando el autoplay/reproducción con «reducir movimiento».
    const js = readFileSync(join(sitesRoot, withVideoId, "public", "site.js"), "utf8");
    assert.match(js, /prefers-reduced-motion/);

    // Spec 1.15: un solo sitio `active` por cuenta. El de vídeo ya cumplió su
    // parte (se leyó su release), así que se despublica AHORA: crear y publicar
    // el segundo sin soltar el primero daría 409 y la prueba mediría el error
    // del ciclo de vida, no la CSP.
    await unpublishSite(withVideoId);

    // Contraste: una página sin vídeo (foto suelta) NO abre la CSP.
    const noVideo = await call("POST", "/api/sites", { name: "Sin vídeo" });
    assert.equal(noVideo.status, 201);
    const noVideoId = noVideo.json.id;
    const fotoB = await upload(noVideoId, "image", PNG, "image/png");
    assert.equal(fotoB.status, 201);
    await saveDraftDoc(noVideoId, photoOnlyDoc(fotoB.json.id));
    const pubB = await publishSite(noVideoId);
    assert.equal(pubB.status, 200, JSON.stringify(pubB.json));

    const htmlB = releaseHtml(noVideoId);
    assert.match(htmlB, /Content-Security-Policy" content="[^"]*script-src 'none'[^"]*"/, "sin vídeo: sigue en 'none'");
    // El `<head>` trae un comentario CSS que menciona "site.js" como texto
    // (packages/renderer/src/theme-css.ts:542 y :828): un match sobre el HTML
    // entero caería ahí. Lo que hay que probar es que el `<body>` no pide el
    // fichero, así que se mira solo el `<body>`.
    assert.doesNotMatch(bodyHtml(htmlB), /site\.js/, "sin vídeo no se sirve un fichero que nadie pide");
    assert.equal(existsSync(join(sitesRoot, noVideoId, "public", "site.js")), false, "sin vídeo no hay site.js en la release");

    await unpublishSite(noVideoId);
  });

  // -------------------------------------------------------------------------
  // 3. Licencia: sin licencia no se publica; con `own`, sí
  // -------------------------------------------------------------------------

  test("un vídeo sin licencia bloquea la publicación y con licencia `own` publica", async () => {
    await noActiveSites();
    const created = await call("POST", "/api/sites", { name: "Licencia" });
    assert.equal(created.status, 201);
    const siteId = created.json.id;

    const foto = await upload(siteId, "image", PNG, "image/png");
    const vid = await upload(siteId, "video", VIDEO, "video/mp4");
    assert.equal(foto.status, 201);
    assert.equal(vid.status, 201);

    await saveDraftDoc(siteId, videoDoc({ assetId: foto.json.id, video: vid.json.id, poster: foto.json.id }));

    // --- Sin licencia: se falsea la fila para simular material de terceros
    //     registrado sin licencia (`open-collection` con `license` nula). La
    //     subida del panel siempre entra como `own` porque el dueño es el
    //     dueño; lo que hay que probar es la guarda del linter, y para que
    //     muerda hace falta un asset que NO cuente como licenciado. ---
    await pool.query("UPDATE assets SET source = 'open-collection', license = NULL WHERE id = $1", [vid.json.id]);

    // Sin confirmar: el dueño no ha pulsado «publicar igual», así que el
    // `error` de 6.4 tiene que bloquear la publicación.
    const blocked = await publishUnconfirmed(siteId);
    assert.equal(blocked.status, 409, "sin licencia no puede publicar");
    assert.equal(blocked.json.error, "blocked");
    const codes = (blocked.json.findings ?? []).map((f) => f.code);
    assert.ok(codes.includes("IMAGE_LICENSE_MISSING"), `esperaba IMAGE_LICENSE_MISSING, llegaron ${codes.join(",")}`);
    // El hallazgo dice QUÉ campo: el vídeo, no la foto que sí es del dueño.
    const hit = blocked.json.findings.find((f) => f.code === "IMAGE_LICENSE_MISSING");
    assert.equal(hit.field, "video");
    // Y no se ha escrito release: un bloqueo no deja sitio a medias.
    assert.equal(existsSync(join(sitesRoot, siteId, "public")), false, "un bloqueo no publica nada");

    // --- Con licencia `own`: publica ---
    await pool.query("UPDATE assets SET source = 'own', license = NULL WHERE id = $1", [vid.json.id]);
    const ok = await publishSite(siteId);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    // Se mira el body por el mismo motivo que en el test 1: el `<head>` lleva
    // comentarios CSS con el texto literal `<video>` y un match suelto sobre
    // todo el documento pasaría sin que el vídeo esté pintado.
    const html = releaseHtml(siteId);
    assert.match(bodyHtml(html), /<video\b/, "el vídeo publicado sale en la release");

    await unpublishSite(siteId);
  });
}

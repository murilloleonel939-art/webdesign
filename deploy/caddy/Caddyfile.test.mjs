import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const caddy = readFileSync(new URL("./Caddyfile", import.meta.url), "utf8");
const compose = readFileSync(new URL("./compose.coolify.yaml", import.meta.url), "utf8");

// Devuelve el bloque que empieza en `opener` hasta su llave de cierre,
// ignorando comentarios y llaves dentro de comillas.
function extractBlock(source, opener) {
  const start = source.indexOf(opener);
  assert.notEqual(start, -1, `no se encontro ${opener}`);
  let index = source.indexOf("{", start + opener.length - 1);
  assert.notEqual(index, -1, `${opener} no abre bloque`);
  let depth = 0;
  let quoted = false;
  for (; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === "\\") index += 1;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === "#") {
      const newline = source.indexOf("\n", index);
      index = newline === -1 ? source.length : newline;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`${opener} no cierra bloque`);
}

const site = extractBlock(caddy, ":80 {");
const poolHeaders = extractBlock(caddy, "(pool_headers) {");
const publishedMatcher = extractBlock(caddy, "@published file {");
const publishedHandle = extractBlock(caddy, "handle @published {");
const formsHandle = extractBlock(caddy, "handle /_f/* {");
const chatHandle = extractBlock(caddy, "handle /_c/* {");
const poolHandle = extractBlock(caddy, "handle {");
const badHostHandle = extractBlock(caddy, "handle @badhost {");

test("Caddy sirve por host, separa formularios/chat y protege headers", () => {
  assert.match(caddy, /root \* \/data\/hosts\/\{host\}/);
  assert.match(formsHandle, /reverse_proxy platform:3000/);
  assert.match(chatHandle, /reverse_proxy platform:3000/);
  assert.match(poolHandle, /file_server/);
  assert.match(poolHandle, /encode zstd gzip/);
  assert.match(caddy, /X-Content-Type-Options "nosniff"/);
  // El CSP del borde se intersecta con el <meta> del renderer: tiene que
  // permitir el <style> en linea del tema y las imagenes incrustadas, o los
  // bloquea aunque el sitio los emita bien.
  const csp = caddy.match(/Content-Security-Policy "([^"]*)"/)?.[1] ?? "";
  assert.match(csp, /style-src[^;]*'unsafe-inline'/);
  assert.match(csp, /img-src[^;]*data:/);
  assert.match(caddy, /header @html Cache-Control "no-cache"/);
  assert.match(caddy, /header @assets Cache-Control "public, max-age=31536000"/);
  assert.match(site, /@badhost not header_regexp Host \^\[a-z0-9\]/);
  assert.match(badHostHandle, /respond 404/);
  assert.doesNotMatch(site, /respond @badhost 404/);
});

test("El guard de Host es el primer handle, antes de publicaciones y pool", () => {
  const guardIndex = site.indexOf("handle @badhost {");
  assert.notEqual(guardIndex, -1);
  // Primer handle del sitio: nada de @published, /_f/*, /_c/* ni el pool
  // queda delante del guard.
  assert.equal(site.indexOf("handle "), guardIndex);
  for (const handle of [
    "handle @published {",
    "handle /_f/* {",
    "handle /_c/* {",
    "handle {",
  ]) {
    assert.ok(guardIndex < site.indexOf(handle), `el guard debe ir antes que ${handle}`);
  }
  // El regex de Host se conserva tal cual.
  assert.match(
    site,
    /@badhost not header_regexp Host \^\[a-z0-9\]\(\[a-z0-9-\]\{0,61\}\[a-z0-9\]\)\?\(\\\.\[a-z0-9\]\(\[a-z0-9-\]\{0,61\}\[a-z0-9\]\)\?\)\+\$/,
  );
  // El guard solo responde 404: no sirve archivos ni hace proxy.
  assert.match(badHostHandle, /^\s*handle @badhost \{\n\s+respond 404\n\s*\}$/m);
  assert.doesNotMatch(badHostHandle, /root |file_server|reverse_proxy/);
});

test("Caddy no expone administracion y mantiene datos fuera de sites", () => {
  assert.match(caddy, /admin off/);
  assert.match(caddy, /storage file_system \/caddy-data/);
  assert.doesNotMatch(caddy, /root \* \/caddy-data/);
});

test("Un host con publicacion se enruta a nginx conservando el Host", () => {
  assert.match(publishedMatcher, /root \/zottaweb-paginas\/publicados\n/);
  assert.match(publishedMatcher, /try_files \{host\}\/index\.html/);
  assert.match(publishedHandle, /reverse_proxy paginas-publicadas:8080/);
  assert.match(publishedHandle, /header_up Host \{host\}/);
  assert.match(publishedHandle, /header_down -Server/);
  // La publicacion nunca se sirve con file_server ni desde el volumen en Caddy.
  assert.doesNotMatch(publishedHandle, /file_server/);
  assert.doesNotMatch(caddy, /root\s+\*\s+\/zottaweb-paginas/);
  // Debe ir antes que el pool/plataforma.
  assert.ok(caddy.indexOf("handle @published {") < caddy.indexOf("handle /_f/* {"));
  assert.ok(caddy.indexOf("handle @published {") < caddy.indexOf("handle /_c/* {"));
  assert.ok(caddy.indexOf("handle @published {") < caddy.indexOf("handle {"));
});

test("El CSP del pool no alcanza a las webs publicadas", () => {
  // Solo hay una definicion de CSP y vive en el snippet del pool.
  assert.equal((caddy.match(/Content-Security-Policy/g) ?? []).length, 1);
  assert.equal((caddy.match(/Permissions-Policy/g) ?? []).length, 1);
  assert.match(poolHeaders, /Content-Security-Policy/);
  assert.match(poolHeaders, /Permissions-Policy/);

  // El bloque comun del sitio no lleva CSP ni Permissions-Policy.
  const baseHeaders = extractBlock(site, "header {");
  assert.match(baseHeaders, /Strict-Transport-Security "max-age=31536000"/);
  assert.match(baseHeaders, /Referrer-Policy "strict-origin-when-cross-origin"/);
  assert.match(baseHeaders, /-Server/);
  assert.doesNotMatch(baseHeaders, /Content-Security-Policy/);
  assert.doesNotMatch(baseHeaders, /Permissions-Policy/);

  // Todas las vias del pool reutilizan el snippet; la publicada no.
  for (const handle of [formsHandle, chatHandle, poolHandle]) {
    assert.match(handle, /import pool_headers/);
  }
  assert.doesNotMatch(publishedHandle, /import pool_headers/);
  assert.doesNotMatch(publishedHandle, /Content-Security-Policy/);
});

test("El compose monta el volumen de publicaciones en solo lectura y une la red interna", () => {
  assert.match(
    compose,
    /source: paginas-publicadas\n\s+target: \/zottaweb-paginas\n\s+read_only: true\n\s+volume:\n\s+nocopy: true/,
  );
  assert.match(
    compose,
    /paginas-publicadas:\n\s+external: true\n\s+name: \$\{PAGINAS_PUBLICADAS_VOLUME_NAME:-bv89asivsqbkgzomd6m6al4d_paginas-publicadas\}/,
  );
  assert.match(compose, /zottaweb_interna:\n\s+external: true\n\s+name: zottaweb_interna/);
  const caddyService = compose.slice(compose.indexOf("  caddy:"), compose.indexOf("\nvolumes:"));
  assert.match(caddyService, /- coolify/);
  assert.match(caddyService, /- zottaweb_interna/);
  assert.ok(caddyService.indexOf("- coolify") < caddyService.indexOf("- zottaweb_interna"));
  // El servicio auxiliar de permisos no cambia.
  const permissions = compose.slice(0, compose.indexOf("  caddy:"));
  assert.doesNotMatch(permissions, /paginas-publicadas|zottaweb_interna/);
});

test("El router catch-all de dominios propios no pide certificado y queda por debajo", () => {
  const caddyService = compose.slice(compose.indexOf("  caddy:"), compose.indexOf("\nvolumes:"));
  // Catch-all: cualquier Host que no haya reclamado otro router.
  assert.match(
    caddyService,
    /"traefik\.http\.routers\.sites-custom\.rule=HostRegexp\(`\^\.\+\$`\)"/,
  );
  // Prioridad 1 explicita (0 se interpreta como no asignada): pierde frente a
  // sites-wildcard (2) y a los routers exactos de Coolify.
  assert.match(caddyService, /"traefik\.http\.routers\.sites-custom\.priority=1"/);
  // TLS activado sin certresolver: usa el certificado por defecto de Traefik
  // (Cloudflare en modo Full lo acepta). No debe pedir letsencrypt.
  assert.match(caddyService, /"traefik\.http\.routers\.sites-custom\.tls=true"/);
  assert.doesNotMatch(caddyService, /sites-custom\.tls\.certresolver/);
  // Reutiliza el service existente (puerto 80) y no lo redefine.
  assert.match(
    caddyService,
    /"traefik\.http\.routers\.sites-custom\.service=sites-wildcard"/,
  );
  assert.equal((caddyService.match(/sites-wildcard\.loadbalancer\.server\.port=/g) ?? []).length, 1);
  assert.match(caddyService, /"traefik\.http\.services\.sites-wildcard\.loadbalancer\.server\.port=80"/);
  // sites-wildcard: prioridad 2 y certificado letsencrypt.
  assert.match(caddyService, /"traefik\.http\.routers\.sites-wildcard\.priority=2"/);
  assert.match(
    caddyService,
    /"traefik\.http\.routers\.sites-wildcard\.tls\.certresolver=letsencrypt"/,
  );
  // El catch-all no cambia la red ni los entrypoints.
  assert.match(caddyService, /"traefik\.docker\.network=coolify"/);
  assert.doesNotMatch(caddyService, /sites-custom\.entrypoints/);
});

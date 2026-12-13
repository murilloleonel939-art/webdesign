# servercorreo — guía para quien construya el panel

## Atajo: ya existe una API interna

Antes de hablar JMAP a mano, mira `servercorreo/API.md`. El servicio
`correo-api` ya hace dominios, cuentas con cuota, alias y las dos carpetas, y
se llama por la red interna: `http://correo-api:8000` con
`Authorization: Bearer <API_TOKEN>`. Esta guía queda como referencia de lo que
hay debajo, y para lo que la API aun no cubre.

Todo lo que hay que saber para manejar el correo desde la plataforma, sin
volver a deducir nada de lo que aquí costó averiguar.

## Qué hay desplegado

Recurso Compose de Coolify `servercorreo` (proyecto `webdesing`, entorno
`production`), construido desde este repositorio, base `/servercorreo`.

| Servicio | Imagen | Para qué |
| --- | --- | --- |
| `stalwart` | `stalwartlabs/stalwart:v1.2.2` | servidor de correo (SMTP, IMAP, JMAP, CalDAV) |
| `webmail` | `ghcr.io/bulwarkmail/webmail:latest` | webmail (habla JMAP, no IMAP) |
| `certrenew` | build `renewer/` | renueva el certificado y lo publica |
| `dnssync` | build `renewer/` | mantiene los DNS del dominio |
| `stalwart-permissions` | `alpine` | arregla permisos del volumen al arrancar |

Puertos publicados al host: `25`, `465`, `143`, `993`. Solo `8080`
(admin/JMAP) y `3000` (webmail) pasan por Traefik.

`587` está eliminado a propósito y **no se publica**: los clientes deben
usar `465`.

## Dónde vive la información

| Qué | Ruta | Volumen |
| --- | --- | --- |
| Correos, cuentas, dominios de todos los clientes | `/var/lib/stalwart` | `stalwart-data` |
| Configuración y claves DKIM | `/etc/stalwart` | `stalwart-config` |
| Config del webmail | `/app/data` | `webmail-data` |
| Tokens por cliente y lista de registros | `/config` | `dns-config` |
| Estado de las renovaciones | `/state` | `certrenew-state`, `dnssync-state` |
| Cuenta de Let's Encrypt | `/etc/letsencrypt` | `certbot-etc` |

## Variables del recurso en Coolify

Nunca en el repositorio.

| Variable | Para qué |
| --- | --- |
| `STALWART_ADMIN` | credencial `usuario:secreto` de administración (`STALWART_RECOVERY_ADMIN`) |
| `CF_TOKEN` | token de Cloudflare por defecto (`Zone.DNS Edit`) |
| `ACME_EMAIL` | contacto para Let's Encrypt |
| `MAIL_DOMAINS` | dominios separados por comas si no hay `/config/domains.json` |

## Lo que el panel tiene que escribir

Un único fichero en el volumen `dns-config`: `/config/domains.json`.

```json
{
  "zottaweb.site":    { "provider": "cloudflare", "token": "cfut_..." },
  "cliente-dos.com":  { "provider": "cloudflare" }
}
```

- Con `token`: `dnssync` aplica en la zona de ese cliente `MX`, `SPF`, `DMARC` y
  los `DKIM` activos. Actualiza, crea y no duplica.
- Sin `token`: no toca nada y escribe la lista para pegar en
  `/config/records/<dominio>.json` (nombre, tipo, valor, prioridad, nota).

Escribir ese fichero es todo lo que hace falta: `dnssync` lo relee cada 15
minutos.

## Lo que el panel tiene que hacer en Stalwart

Base: `https://servercorreo.zottaweb.site`, autenticación **Basic** con
`STALWART_ADMIN`. Los objetos de configuración son JMAP, en `POST /jmap/`:

```json
{"using":["urn:ietf:params:jmap:core"],"methodCalls":[["x:Domain/get",{},"0"]]}
```

| Objeto | Para qué |
| --- | --- |
| `x:Domain` | crear dominio (`name`, `enable`, `description`) |
| `x:Account` | crear buzón: `name`, `domainId`, `credentials`, `aliases`, `roles` |
| `x:Alias` | **no existe**; los alias van en `x:Account` → `aliases` |
| `x:DkimSignature` | claves DKIM; de aquí sale el registro TXT |
| `x:Certificate` | certificados; el texto va en `value` y la clave en `secret` |
| `x:SystemSettings` | `defaultCertificateId` |
| `x:Action` | `{"@type":"ReloadTlsCertificates"}` tras cambiar certificados |
| `x:DnsServer` | proveedor DNS (Cloudflare y otros), credencial en `secret` |

Trampas comprobadas, para no repetirlas:

1. El buzón se crea con `credentials: {"0": {"@type":"Password","secret":"..."}}`.
   **No** se puede fijar `credentialId`: es `serverSet`.
2. Stalwart rechaza contraseñas débiles (`12345678` → *top-10 common password*).
3. Un alias es `{"0": {"@type":"Email","name":"alias","domainId":"<id>"}}`.
4. El DKIM **no** está en `x:Domain`: hay que consultar `x:DkimSignature` y
   filtrar por `domainId` y `stage == "active"`.
5. Los conjuntos (`contact`, `publishRecords`) tienen codificaciones que la API
   rechaza por REST; se configuran desde el panel de Stalwart, no por API.

## Certificados

`certrenew` corre certbot con reto **DNS-01** de Cloudflare cada 12 h. Si la
huella del certificado cambia: crea `x:Certificate`, lo marca por defecto,
recarga TLS y borra el anterior. El volumen `certbot-etc` evita reemitir en cada
arranque, que gastaría el límite de Let's Encrypt.

No se usa el ACME propio de Stalwart porque su campo `contact` no acepta el
formato que probé por API (seis variantes). Desde el panel sí se puede.

## Pruebas que se pueden repetir

```bash
# TLS real (valida, no uses -k)
openssl s_client -connect servercorreo.zottaweb.site:465 -servername servercorreo.zottaweb.site

# ¿acepta correo para un buzón?
#   telnet 158.69.213.190 25 → EHLO / MAIL FROM / RCPT TO

# DKIM publicado
dig +short TXT v1-rsa-20261203._domainkey.zottaweb.site
```

## Pendientes

1. **Backup**: hay copia automática de los buzones en Backblaze B2 (08:00 y
   19:00 de Colombia, 7 días). Lo que **no** hay es copia de `stalwart-data` ni
   de `stalwart-config`, y nunca se ha probado una restauración. Ver
   [Copia de seguridad](README.md#copia-de-seguridad-del-correo-en-backblaze-b2).
2. **Pull de 587**: eliminado a propósito, no publicado.
3. **PTR en OVH**: registrado en el panel, los resolvers siguen viendo
   `vps-6deac839.vps.ovh.ca`.
4. **`delete_unused_volumes`** activo en el servidor de Coolify.
5. **Certificado de `correo.zottaweb.site`**: el dominio quedó creado pero ya no
   se usa; se puede borrar si nadie lo necesita.

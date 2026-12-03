# servercorreo — Stalwart + Bulwark

Correo propio en su propia carpeta, para no mezclarlo con el resto del
proyecto. Dos contenedores:

- `stalwart` — servidor de correo (SMTP/IMAP/JMAP/CalDAV/CardDAV). Puertos 25,
  465, 587, 143 y 993 publicados directos al host.
- `webmail` — Bulwark, cliente webmail que habla JMAP contra Stalwart.

## Por qué no cuelga de Traefik

Traefik solo enruta HTTP. El SMTP y el IMAP entran por sus propios puertos, así
que `stalwart` los publica crudos. Por Traefik solo salen el admin/JMAP de
Stalwart (8080) y el webmail (3000), vía las variables `SERVICE_FQDN_*` que
interpreta Coolify.

## Variables

Ver `.env.example`. En Coolify van en el recurso, no en el repo.

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `MAIL_HOSTNAME` | `servercorreo.zottaweb.site` | identidad SMTP y certificado |
| `MAIL_PUBLIC_URL` | `https://servercorreo.zottaweb.site` | admin + endpoint JMAP |
| `WEBMAIL_PUBLIC_URL` | `https://webservercorreo.zottaweb.site` | webmail |
| `WEBMAIL_APP_NAME` | `Correo Zotta` | nombre visible |
| `JMAP_SERVER_URL` | igual que `MAIL_PUBLIC_URL` | lo que consume Bulwark |

## Registros DNS

El DNS vive en Cloudflare con comodín proxificado. El registro del buzón tiene
que crearse **explícito y sin proxy** (nube gris): Cloudflare no proxya SMTP ni
IMAP, y un MX apuntando a una IP de Cloudflare no entrega correo.

| Nombre | Tipo | Valor | Proxy |
| --- | --- | --- | --- |
| `servercorreo.zottaweb.site` | A | `158.69.213.190` | **OFF** |
| `correo.zottaweb.site` | MX | `servercorreo.zottaweb.site` (10) | — |
| `correo.zottaweb.site` | TXT | `v=spf1 mx -all` | — |
| `stalwart._domainkey.correo.zottaweb.site` | TXT | la genera Stalwart | — |
| `_dmarc.correo.zottaweb.site` | TXT | `v=DMARC1; p=quarantine` | — |
| `webservercorreo.zottaweb.site` | A | `158.69.213.190` | ON (HTTP) |

`MAIL_HOSTNAME` y el registro A sin proxy deben coincidir con el PTR, o el HELO
no cuadra y el correo saliente se marca como spam.

## Requisitos que no se resuelven desde el repositorio

1. **PTR en OVH**: el reverse de `158.69.213.190` hoy es
   `vps-6deac839.vps.ovh.ca`. Debe ser `servercorreo.zottaweb.site`.
2. **Certificado**: Stalwart lo saca por DNS-01 (Cloudflare), porque el 80 y el
   443 los ocupa Traefik.
3. **MX de `zottaweb.site`**: se deja intacto en Google. Este stack sirve a
   `correo.zottaweb.site`, un dominio aparte, para no cortar el correo actual.

## Orden de despliegue

1. Crear el recurso Compose en Coolify apuntando a este archivo.
2. Definir las variables.
3. Desplegar y abrir el admin de Stalwart para el asistente inicial.
4. Crear el dominio y el primer buzón.
5. Publicar DKIM y el resto de registros DNS.
6. Probar envío y recepción reales antes de dar nada por bueno.

## Dónde vive la información

| Qué | Ruta en el contenedor | Volumen |
| --- | --- | --- |
| Correos de todos los dominios | `/var/lib/stalwart` | `stalwart-data` |
| Configuración de Stalwart, cuentas y DKIM | `/etc/stalwart` + estado en la base | `stalwart-config` |
| Config y estado del webmail | `/app/data` | `webmail-data` |

Los volúmenes son nombrados y sobreviven a los redespliegues: un despliegue
recrea contenedores, no volúmenes. No hay un volumen por dominio; todos los
dominios comparten `stalwart-data`.

## Pendientes (ordenados por riesgo)

1. **Backup.** No existe copia automática. Si el volumen se pierde, se pierde el
   correo entero. Pendiente por decisión del operador.
2. **Certificado real en los puertos de correo.** `465` responde con un
   certificado autofirmado (355 bytes). Stalwart debe obtener uno por ACME
   DNS-01 con Cloudflare, o importar el que ya tiene Traefik.
3. **DKIM.** Generado pero sin publicar en Cloudflare.
4. **PTR en OVH.** Debe apuntar a `servercorreo.zottaweb.site`.
5. **`delete_unused_volumes`** sigue activo en el servidor de Coolify, con
   limpieza diaria a las 00:00. Mientras un contenedor referencie el volumen, el
   prune no lo toca; el riesgo existe si el volumen queda huérfano.

# servercorreo — Stalwart + Bulwark

Correo propio en su propia carpeta, para no mezclarlo con el resto del
proyecto. Dos contenedores:

- `stalwart` — servidor de correo (SMTP/IMAP/JMAP/CalDAV/CardDAV). Puertos 25,
  465, 143 y 993 publicados directos al host. El 587 queda eliminado a
  propósito y no se publica.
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

## Estado del certificado

Los puertos de correo presentan hoy un certificado de Let's Encrypt para
`servercorreo.zottaweb.site` (válido hasta 2027-03-03), importado en Stalwart por
su API como certificado por defecto. La emisión se hizo con certbot y el reto
DNS-01 de Cloudflare.

**No hay renovación automática.** El certificado caduca el 3 de marzo de 2027 y
hoy nadie lo renueva. Opciones, en orden de preferencia:

1. Configurar el proveedor ACME en el panel de Stalwart (el campo `contact` de
   la API rechaza el formato que probé: seis variantes, todas inválidas).
2. Un servicio con certbot en el propio compose que renueve y publique el
   certificado nuevo por la API de Stalwart.

## DKIM: donde esta y como se publica

Las claves NO estan en el objeto del dominio. Viven en el objeto JMAP
`x:DkimSignature`, y hay una por algoritmo y dominio (`domainId`):

- `v1-rsa-20261203._domainkey.zottaweb.site`
- `v1-ed25519-20261203._domainkey.zottaweb.site`

Se consultan asi (Basic auth con la credencial de administracion):

```json
{"using":["urn:ietf:params:jmap:core"],"methodCalls":[["x:DkimSignature/get",{},"0"]]}
```

El campo `publicKey` es la clave publica en base64 lista para el registro:

```
v=DKIM1; k=rsa; p=<publicKey>
```

El selector es unico por fecha de creacion. En cada rotacion cambia, y hay que
publicar el nuevo registro.

## Renovacion automatica del certificado

El servicio `certrenew` (carpeta `renewer/`) corre certbot con reto DNS-01 de
Cloudflare cada 12 horas. Si el certificado cambia de huella, lo publica en
Stalwart por su API: crea el objeto `x:Certificate`, lo marca como certificado
por defecto, recarga los listeners TLS y borra el anterior.

Variables que necesita, definidas en el recurso de Coolify y nunca en el repo:

- `CF_TOKEN`: token de Cloudflare con `Zone.DNS Edit`.
- `ACME_EMAIL`: contacto para Let's Encrypt.
- `STALWART_ADMIN`: credencial de administracion (`usuario:secreto`).

Volumenes: `certbot-etc` (para no reemitir en cada arranque, que gastaria el
limite de Let's Encrypt) y `certrenew-state` (huella del ultimo certificado
publicado).

## Verificado en produccion

Un redespliegue real del recurso recreó los contenedores y:

- los correos siguieron en `stalwart-data`;
- el webmail conservó su configuracion en `webmail-data` y siguió funcionando.

Esa es la prueba que vale: mientras los contenedores se reemplazan, los datos no.

## Servicios del stack

Ademas de `stalwart` y `webmail`:

| Servicio | Para que |
|---|---|
| `stalwart-permissions` | deja los volumenes escribibles al arrancar |
| `certrenew` | certificado con certbot DNS-01 y lo publica en Stalwart |
| `dnssync` | asegura MX, SPF, DMARC y DKIM de los dominios de `/config/domains.json` |
| `janitor` | vacia la carpeta de spam de todas las cuentas una vez al dia a las 03:00 de Colombia |
| `migrate` | migracion IMAP→IMAP. Perfil `migrate`: no arranca con el stack |
| `correo-api` | API interna para la plataforma. Ver `API.md` |

El `janitor` recorre las cuentas con la credencial de administrador y localiza
la carpeta por su **rol** (`junk`), no por el nombre, asi que funciona igual con
`Junk`, `Spam` o `Correo no deseado`. Se puede relanzar sin miedo.

## Migracion de un buzon externo

`servercorreo/migrate/migrate.py`, sin dependencias. Un fichero JSON dice origen,
destino y que excluir; los presets resuelven el servidor (`zoho`, `gmail`,
`otro`). Conserva carpetas, fechas internas y marcas, y **no duplica** si se
relanza: compara por huella de cabeceras y por conteo, no solo por
`Message-ID`.

Cuatro cosas que costaron sangre y estan resueltas en el codigo:

1. **La huella debe calcularse igual a los dos lados.** Si una parte usa el
   bloque de cabeceras crudo y otra lo reconstruye con el parser, nunca
   coinciden y se copia todo otra vez.
2. **`Message-ID` no basta**: muchos avisos automaticos no lo llevan. Hace falta
   comparar por conteo, o dos mensajes distintos se toman por el mismo.
3. **`APPEND` de Python**: la fecha se pasa como marca de tiempo, no como texto
   formateado, y el nombre de carpeta con espacios va **entre comillas**, o el
   servidor responde `Failed to parse received time`.
4. **Carpetas con rol**: `Enviado` se mapea a `Sent Items`, `Borrador` a
   `Drafts`. Sin eso el correo enviado queda partido en dos carpetas.

Para Zoho hace falta una **contrasena de aplicacion** (la del buzon da
`AUTHENTICATIONFAILED` aunque IMAP este activado), y conviene ir con calma:
Zoho corta la conexion si se piden miles de mensajes de golpe, asi que el script
reconecta y sigue.

## Filtro de spam: estado actual y por qué

Se empezó rechazando y aplazando, y el operador perdió correo que nunca llegó.
Quedó así, en el ajuste singleton `x:SpamSettings`:

| Campo | Valor | Significado |
|---|---|---|
| `scoreSpam` | 5.0 | lo que puntúa 5 o más va a la carpeta de spam |
| `scoreReject` | 0.0 | **nada se rechaza** |
| `scoreDiscard` | 0.0 | nada se descarta en silencio |
| `greylistFor` | desactivado | nada se aplaza |

La regla que se aprendió: **un servidor de correo pequeño no puede permitirse
rechazar**. El rebote lo recibe quien envía, así que el dueño del buzón nunca se
entera de que perdió un mensaje. Mejor aceptar, marcar y dejar que la carpeta de
spam haga su trabajo.

Ojo con esto al cambiarlo: `x:SpamSettings/set` guarda el valor pero Stalwart lo
**mantiene cacheado**. Sin lanzar también
`x:Action/set {"@type":"ReloadSettings"}` la respuesta `452 Greylisted` sigue
saliendo aunque el campo ya esté vacío. Se comprobó así, no es teoría.

## Cuentas Admin y el selector de remitente (hallazgo)

En una cuenta con rol **Admin**, Stalwart asigna una cuenta de sesión JMAP
distinta (`Identity/get` con `d333333` en vez del id real) y esa consulta
devuelve **cero identidades**: el webmail no enseña ninguna dirección y no
ofrece remitente al redactar. En cuentas con rol `User` funciona.

Comprobado comparando dos buzones del mismo servidor:

| Cuenta | Rol | Cuenta de sesión | Identidades que ve el webmail |
|---|---|---|---|
| `alejandro@zottapublicidad.com` | User | `d` | 2 |
| `alejandro@zottaweb.site` | Admin | `d333333` | 0 |

Si hace falta un buzón usable como administrador, lo sano es tener el admin en
una cuenta aparte y el buzón del día a día con rol `User`.

## Alias: por API, no por webmail

Los alias se crean con `POST /v1/alias` (objeto `aliases` de la cuenta) y el
servidor los publica solo como identidad de envío.

El webmail **no puede crearlos**: `Identity/set` rechaza cualquier dirección que
no exista ya en la cuenta, con `E-mail address not configured for this account`.
Que es lo correcto: si el cliente pudiera inventarse remitentes, cualquiera
enviaría en nombre de un dominio ajeno.

## Pendientes

1. **Backup**: no existe copia automatica del volumen.
2. ~~PTR en OVH~~ — resuelto: `158.69.213.190` resuelve a
   `servercorreo.zottaweb.site`.
3. **Puerto 587**: eliminado a propósito, no publicado. Usar 465.
4. **`delete_unused_volumes`** sigue activo en el servidor de Coolify.
5. **Credenciales de administracion**: se han usado en claro durante la puesta
   en marcha. Conviene rotarlas (`STALWART_ADMIN`, `API_TOKEN`, `CF_TOKEN`).
6. ~~2 copias sobrantes en INBOX~~ — resuelto: eran dos mensajes duplicados
   (`PSE - Transaccion Aprobada` y `Rapicredit - Su pago`) que dejaron las
   tandas cortadas de la migracion. El INBOX de
   `alejandro@zottapublicidad.com` quedo sin duplicados.
7. **`sieve-sync`**: escrito y sin subir. Con la API aplicando el Sieve al
   crear la cuenta, el barrido periodico pasa a ser red de seguridad, no la
   via principal.
8. **Publicacion DNS de la API**: probada con token real de Cloudflare pero no
   con un dominio recien comprado de punta a punta.
9. **Borrar un dominio por API no borra sus registros DNS**: hoy se quitan a
   mano.
10. **Cuenta admin sin selector de remitente**: ver el hallazgo de arriba. Si
    molesta, mover el admin a una cuenta aparte y dejar el buzon en `User`.

# servercorreo — Stalwart + Bulwark

Correo propio en su propia carpeta, para no mezclarlo con el resto del
proyecto. Dos contenedores:

- `stalwart` — servidor de correo (SMTP/IMAP/JMAP/CalDAV/CardDAV). Puertos 25,
  465, 143 y 993 publicados directos al host. El 587 queda eliminado a
  propósito y no se publica.
- `webmail` — Bulwark, cliente webmail que habla JMAP contra Stalwart.

Documentos: `REFERENCIA-APIS.md` (todas las APIs: cuentas, alias, cuotas,
contraseñas, SPF/DKIM/DMARC, archivos y JMAP admin), `API.md` (solo la API
interna de gestión) y `PANEL.md` (guía para construir el panel).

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

### La migración a Backblaze B2 (13-dic-2026)

Lo que se comprobó **ejecutando**, no leyendo:

| Comprobación | Cómo | Resultado |
|---|---|---|
| Las dos claves de B2 autorizan | `b2_authorize_account` con cada clave | `200`; buckets `zottawebbackups` y `zottawebusuarios` |
| El código resuelve el bucket | `bucket_de_la_clave()` con la respuesta real | los dos `bucketId` correctos |
| El backup sube de verdad | ciclo real contra producción con el código desplegado | **3 objetos** en `backups/2026-12-13/` (135 MB, 72 KB y 138 KB) |
| El backup no deja nada en disco | carpeta local del ciclo tras terminar | vacía (solo el directorio) |
| Borrar en la app | navegador real (Chromium) en las dos URL | `DELETE 200`, la fila desaparece |
| La app entra al bucket | subir, listar, borrar carpeta con contenido | `200` en los tres |
| Rutas públicas | `files` y `/apps/archivos` | `200`, y sirven la app (`<title>Archivos</title>`) |
| **Primera restauración de verdad** | `restaurar.py` con la copia de `alejozotta@` en una carpeta nueva | **30 de 30** mensajes, 5 carpetas, **0 fallos** |
| El contenido restaurado es el mismo | SHA-256 del blob restaurado contra el `.eml` del tar | **idénticos** en los 4 mensajes comprobados |

El navegador se condujo con Playwright sobre el Chromium del sistema, con una
sesión firmada real: es lo único que distingue "el servidor responde" de "el
usuario puede hacerlo".

En el ensayo de restauración las carpetas originales quedaron intactas
(`Inbox` 10, `Junk Mail` 1, `NewsLetter` 1, `Notification` 17, `Sent Items` 1) y
la copia se borró al terminar. Ese ensayo es también el que destapó que las
marcas no se guardaban: los 30 mensajes volvieron **todos como no leídos**.

## Servicios del stack

Ademas de `stalwart` y `webmail`:

| Servicio | Para que |
|---|---|
| `stalwart-permissions` | deja los volumenes escribibles al arrancar |
| `certrenew` | certificado con certbot DNS-01 y lo publica en Stalwart |
| `dnssync` | asegura MX, SPF, DMARC y DKIM de `/config/domains.json` cada 15 min; **corrige** lo que no coincida, así que un SPF editado a mano no dura |
| `janitor` | vacia la carpeta de spam de todas las cuentas una vez al dia a las 03:00 de Colombia |
| `spamlearn` | cada 15 min convierte el spam reportado por una persona en una regla |
| `migrate` | migracion IMAP→IMAP. Perfil `migrate`: no arranca con el stack |
| `correo-api` | API interna para la plataforma. Ver `API.md` |
| `archivos` | archivos de cada buzon en Backblaze B2. Ver [Archivos de cada buzón en Backblaze B2](#archivos-de-cada-buzón-en-backblaze-b2) |

El `janitor` recorre las cuentas con la credencial de administrador y localiza
la carpeta por su **rol** (`junk`), no por el nombre, asi que funciona igual con
`Junk`, `Spam` o `Correo no deseado`. Se puede relanzar sin miedo.

El `spamlearn` trabaja sobre esa misma carpeta, pero no la vacía: **nunca borra
ni modifica nada**, ni mensajes ni reglas ajenas. Su único efecto es crear
reglas nuevas (`USER_REPORTED_*`) cuando encuentra un reporte de una persona.
Detalle en [spamlearn](#spamlearn-el-spam-reportado-se-convierte-en-regla).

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

Los puntajes de los tags y del clasificador, tal como están hoy en producción:

| Pieza | Valor | Efecto |
|---|---|---|
| `RBL_SPAMHAUS_SBL` | 5.0 | estar en SBL ya llega al umbral de spam |
| `RBL_SPAMHAUS_XBL` | 5.0 | igual, para la lista de explotados |
| `DMARC_POLICY_ALLOW` | -4.0 | pasar DMARC con política descuenta |
| `SPF_ALLOW` | -1.0 | SPF válido descuenta |
| `DKIM_ALLOW` | -1.0 | DKIM válido descuenta |
| `minSpamSamples` | 5 | el clasificador necesita 5 ejemplos de spam para opinar |
| `minHamSamples` | 1 | con un solo ham ya opina |

Sumando los tres descuentos, un mensaje que pase DMARC, SPF y DKIM acumula
**-6.0** antes de que el filtro mire nada más. Con `scoreSpam` en 5.0, el
margen son 11 puntos: llegar al Junk exige que algo sume de verdad. Las RBL en
5.0 son la vía corta, porque una sola lista alcanza el umbral.

Ojo con esto al cambiarlo: `x:SpamSettings/set` guarda el valor pero Stalwart lo
**mantiene cacheado**. Sin lanzar también
`x:Action/set {"@type":"ReloadSettings"}` la respuesta `452 Greylisted` sigue
saliendo aunque el campo ya esté vacío. Se comprobó así, no es teoría.

### La trampa hermana: `ReloadSettings` aplica lo guardado, no lo vivo

`ReloadSettings` no "relee lo que está en marcha": **aplica la configuración
guardada en la base**, aunque ese valor nunca haya estado en producción. Un
campo viejo que quedó escrito hace semanas se vuelve real en el instante de
recargar, y entonces el diagnóstico se vuelve imposible: nadie tocó ese campo,
y aun así cambió.

Antes de lanzar `ReloadSettings` hay que leer y revisar, como mínimo:
`x:SenderAuth`, `x:SpamSettings` y los umbrales (`scoreSpam`, `scoreReject`,
`scoreDiscard`). Recargar a ciegas es publicar lo que haya en la base.

### `x:SenderAuth` en `strict` tumbó el correo

Con `spfEhloVerify`, `dmarcVerify` y `reverseIpVerify` en `strict`, el servidor
rechaza en el EHLO con:

```
550 5.7.23 SPF validation failed, status: none
```

Cualquier servidor cuyo HELO no tenga registro SPF cae ahí, y eso incluye a los
propios servidores de Gmail (`mail-xx.google.com`): el HELO no coincide con el
dominio que publica el SPF, así que el resultado es `none` y la conexión se
corta **antes de enviar el mensaje**. Del lado de Gmail se ve como "mensaje
bloqueado" y el correo simplemente no entra; no hay rebote útil que leer.

Debe quedarse en **`relaxed`**: evalúa y deja el resultado (para que puntúe
SPF/DMARC), pero no corta la conexión. Fue la causa real de que no entrara
correo, no el filtro de spam.

### `DMARC_NA` vale 5.0: desactivar no es "no molestar"

Si se desactiva `dmarcVerify`, DMARC no se evalúa y **cada mensaje suma el tag
`DMARC_NA` (+5.0)**, que es exactamente el umbral de `scoreSpam`: todo el correo
acaba en Junk. Lo mismo pasa con `SPF_NA`. Desactivar una verificación no la
vuelve neutra: la convierte en "no autenticado", que puntúa como sospechoso.

## spamlearn: el spam reportado se convierte en regla

`spamlearn/` no es una lista de dominios escrita a mano. Toma lo que el usuario
ya hace en el webmail: **mover un mensaje a la carpeta de spam le pone la palabra
clave `$junk`**. Cada `SPAMLEARN_INTERVAL` segundos (900 por defecto) mira esa
carpeta en todas las cuentas, lee el remitente de los mensajes con `$junk` y
deja creada la regla para que el correo siguiente de ese remitente ya venga
marcado.

### Qué cuenta como reporte: `$junk` no basta

`$junk` dice **"está en spam"**; `X-Spam-Status` dice **"quién lo puso ahí"**. Hacen
falta las dos cosas, porque el propio filtro también archiva en Junk y también
deja `$junk`: si se aprendiera de todo lo que hay en esa carpeta, un falso
positivo del filtro se convertiría en un **rebote permanente de un dominio
entero**, y este servicio no borra reglas.

| `X-Spam-Status` | Significado | ¿Se aprende? |
|---|---|---|
| `Yes` | lo archivó el filtro; nunca lo tocó una persona | **no** |
| `No` | no lo entregó el filtro a Junk: lo movió una persona (o el Sieve lo dejó en otra carpeta y luego alguien lo pasó a spam) | **sí** |
| sin cabecera | correo viejo o migrado sin la cabecera: no hay evidencia | **no** |

Se compara el valor en minúsculas y recortando espacios, y se mira solo lo de
antes de una coma por si viene un motivo detrás (`No, reason=...`). Cualquier
otro valor tampoco aprende.

Ejemplos reales de la carpeta Junk del servidor:

| Remitente | `X-Spam-Status` | Puntaje | Qué se hace |
|---|---|---|---|
| `fevinservidormail1413@gmx.com` | `Yes` | `spam, score=32.70` | se descarta: lo archivó el filtro |
| `action@unidosus.org` | `No` | `ham, score=1.40` | se aprende: lo movió una persona |
| `deals@flipon.net` | `No` | `spam, score=14.89` | se aprende: el Sieve lo dejó en NewsLetter y una persona lo pasó a Junk |

La decisión se toma con la cabecera, **nunca con el puntaje**.

Cada ciclo hace solo tres cosas nuevas: crea el tag global `USER_REPORTED` (20
puntos) si no existe, crea la regla del remitente si no existe, y pide
`ReloadSettings` para que el servidor lo aplique. **Nunca borra ni modifica
reglas ajenas**, no toca umbrales (`scoreSpam`, `scoreReject`, `scoreDiscard`),
ni tags existentes, ni Sieve, ni las DNSBL. Es idempotente: relanzarlo no
duplica nada.

### Bloqueo mixto: dominio o direccion exacta

Bloquear el dominio entero de un proveedor gratuito es un error caro: un solo
spam de `algo@gmail.com` dejaría al cliente sin recibir **todo** Gmail. Por eso
la regla depende del tipo de dominio:

| Dominio del remitente reportado | Cómo se bloquea | Nombre de la regla |
|---|---|---|
| normal o de empresa (`spam.example.com`) | el **dominio** completo | `USER_REPORTED_D_spam.example.com` |
| proveedor gratuito (`gmail.com`, `outlook.com`…) | solo la **dirección exacta** | `USER_REPORTED_A_algo@gmail.com` |
| propio (`MAIL_OWN_DOMAINS`) | no se bloquea nunca | — |

La lista de gratuitos es `SPAMLEARN_FREEMAIL_DOMAINS` (20 dominios por defecto:
Gmail, Outlook/Hotmail, Yahoo, iCloud, AOL, Proton, GMX, mail.com, Yandex y
Zoho). Los dominios propios mandan siempre: el correo interno no se bloquea
aunque alguien lo reporte.

### La regla es global: afecta a todos los buzones

`x:SpamRule` y `x:SpamTag` son objetos del servidor, no de la cuenta. Si un
usuario reporta un remitente, **ese remitente queda bloqueado para todos los
buzones del servidor**. Es lo que se pidió (una sola lista para el cliente),
pero conviene tenerlo presente: no hay bloqueo por usuario, y un reporte
equivocado se deshace deshabilitando la regla en el panel de Stalwart
(`Settings › Spam Filter › Rules`), no desde el webmail.

### 20 puntos: rebote, no carpeta de spam

El tag `USER_REPORTED` vale **20.0**. Los umbrales se comparan en este orden y
el primero que se alcanza decide. Con los valores reales de hoy:

| Umbral | Valor real | 20 puntos… |
|---|---|---|
| `scoreReject` | 0.0 | desactivado: **no rebota** |
| `scoreSpam` | 5.0 | **sí**: el remitente bloqueado cae en la carpeta de spam |

El efecto que se ve es **acumular en Junk, no rebotar**. Es la consecuencia
directa de tener `scoreReject` en `0.0`, no del puntaje del tag: si ese umbral
alguna vez sube de 20.0, el mismo tag pasa a rebotar con `550 5.7.1` sin que
nadie haya tocado `spamlearn`. Y al contrario, mientras siga en `0.0`, un
reporte equivocado solo esconde correo en Junk, que es reversible: el mensaje
está ahí.

Este servicio **no cambia los umbrales**. Si la intención es rebotar, se sube
`scoreReject`, no el puntaje del tag.

### Variables

| Variable | Por defecto | Para qué |
|---|---|---|
| `STALWART_ADMIN` | — | `usuario:contrasena` del administrador (Basic) |
| `STALWART_URL` | `http://stalwart:8080` | base de la API JMAP. `http://` solo contra la red interna (`stalwart`, `localhost`, `127.0.0.1`); cualquier otro host exige `https://` |
| `SPAMLEARN_INTERVAL` | `900` | segundos entre ciclos |
| `SPAMLEARN_STATE_DIR` | `/state` | dónde escribe el latido |
| `MAIL_OWN_DOMAINS` | `zottaweb.site,zottapublicidad.com` | dominios propios: nunca se bloquean |
| `SPAMLEARN_FREEMAIL_DOMAINS` | 20 proveedores gratuitos | de ellos se bloquea la dirección, no el dominio |

### Qué se ve en los logs

Una línea de resumen por ciclo y una por cada cambio:

```
spamlearn: regla creada name=USER_REPORTED_D_spam.example.com
spamlearn: ciclo cuentas=3 reportados=12 del_filtro=4 sin_cabecera=0 sin_senal=0 destinos=4 reglas_nuevas=1 reglas_fallidas=0 tag=existente recarga=si
```

- `reportados`: los que contaron como reporte de una persona.
- `del_filtro`: los que llevan `X-Spam-Status: Yes` y por eso se descartan.
- `sin_cabecera`: los que no traen `X-Spam-Status`. Es esperado en correo viejo o
  migrado; ese correo nunca va a producir reglas.
- `sin_senal`: los que están en la carpeta de spam **sin** la palabra clave
  `$junk`. Si este sube y no se crean reglas, la señal no está llegando: hay que
  mirarlo antes de tocar el código.

La credencial `STALWART_ADMIN` no se imprime nunca.

`STALWART_URL` no se acepta a ciegas: la credencial Basic viaja en cada
petición, y sobre `http://` va en claro. Si la URL apunta con `http://` a un
host que no es `stalwart`, `localhost` ni `127.0.0.1` (o si el esquema no es
`http` ni `https`), el worker **no arranca**: escribe en el log el motivo y
sale con código 2, en vez de quedarse reintentando con la contraseña expuesta.

Mira como máximo **200 mensajes por cuenta y ciclo** (los más recientes), así que
un buzón de spam enorme no dispara el trabajo. Si el servidor contestara que no
acepta el filtro por `$junk` o el orden por fecha, el worker lo dice en el log y
sigue consultando el buzón entero: la comprobación de `$junk` se hace en el
cliente de todos modos.

### Cómo se construye la condición (comprobado en el código, no supuesto)

En Stalwart v1.2.2 `condition` es un objeto con `match` y `else`; `match` es un
mapa con claves `"0"`, `"1"`… y cada valor lleva `if` y `then`, que son
**expresiones** en texto. No se envía un bloque `if ... { ... }` completo: el
bloque lo arma el servidor. Lo que se manda es:

```json
{"match": {"0": {"if": "from.domain == 'spam.example.com'",
                 "then": "'USER_REPORTED'"}},
 "else": "false"}
```

Las variables son las del feed oficial de Stalwart: `from.domain`, `from.local`
y `from.name`. `from_domain` **no existe**: el servidor contesta
`validationFailed: Error parsing 'if' expression in condition #1: Invalid
variable or constant "from_domain"` y la regla no se crea. Por eso el bloqueo
de un proveedor gratuito compara dos cosas:
`from.local == 'usuario' && from.domain == 'gmail.com'`.

`else: "false"` es la forma que usa el propio conjunto de reglas de Stalwart
para "no pongo tag". La variante es `@type: "Any"` (una evaluación por
mensaje) y no `Domain`: la variante `Domain` solo se evalúa por cada dominio
que el filtro extrae, y esa extracción **se salta los dominios de la lista de
confianza** que el propio Stalwart descarga (hoy incluye `aol.com`, `mail.com` y
`gmx.net`), así que una regla `Domain` para ellos no se dispararía nunca.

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

## Archivos de cada buzón en Backblaze B2

El servicio `archivos` (carpeta `archivos/`, puerto **80** del contenedor, redes
`coolify` y `servercorreo`, volumen `archivos-state:/state`) da a cada buzón una
zona de archivos propios. **Los ficheros no se guardan en el servidor**: la app
habla con Backblaze B2 y escribe en el bucket. Del servidor solo ocupa el
volumen de estado, que no guarda ni un byte del usuario. Se hizo así porque la
zona de archivos nativa del webmail escribe en el blob store de Stalwart, que
comparte almacén con el correo y no da almacenamiento aparte.

### Dos URL, el mismo contenedor

| URL | Router | Para qué |
|---|---|---|
| `https://files.zottaweb.site/` | `archivos` | la app por su cuenta, en pestaña propia |
| `https://webmail.zottaweb.site/apps/archivos/` | `archivos-webmail` + middleware `archivos-prefix` | la app dentro de la barra lateral del webmail |

**El motivo del segundo no es estético.** El CSP del webmail es
`frame-src 'self'`: un origen externo **no se puede incrustar**, salga como
salga. Para que la app viva dentro de la barra lateral tiene que estar bajo el
mismo dominio, y de paso la cookie de sesión pasa a ser de primera parte en vez
de una cookie de terceros que el navegador bloquearía. El middleware quita el
prefijo `/apps/archivos`, así que la app sigue viendo `/` y no necesita saber
dónde la han montado.

Por eso la interfaz usa **rutas relativas** y calcula su base en el navegador:
con rutas absolutas (`/subir`), dentro del iframe la petición se iría a la raíz
del webmail en vez de a la app, y esa raíz no tiene el endpoint.

La base **no** puede ser un `<base href="./">` fijo. Cuando la app se abre como
`/apps/archivos` **sin barra final**, `./` se resuelve contra `/apps/` y todas
las peticiones acaban en el webmail devolviendo HTML; el JavaScript revienta al
intentar leerlo como JSON y el usuario ve que "no hace nada". Por eso la página
fija la base al directorio actual con barra final siempre:

```js
var p = location.pathname;
if (p.charAt(p.length - 1) !== "/") { p += "/"; }
document.write('<base href="' + p + '">');
```

Así funciona igual con `…/apps/archivos`, con `…/apps/archivos/` y en
`files.zottaweb.site`.

### Nadie sale de su carpeta

La raíz de cada buzón es el prefijo `/usuarios/<correo>/` del bucket, y el
correo se deriva **siempre de la sesión**, nunca de la URL ni de un parámetro.
No hay ningún endpoint que acepte un correo como entrada para elegir carpeta: si
lo hubiera, cualquiera con una sesión válida leería los archivos del vecino
cambiando una cadena.

Las rutas pedidas se validan antes de tocar B2 y se **rechazan**, no se
"arreglan": `..`, rutas absolutas (`/`, `\`), barras invertidas, bytes NUL y
separadores codificados (`%2e`, `%2f`, `%5c`). Corregir una ruta en silencio es
peor que negarla: quien la mandó se queda creyendo que escribió donde no
escribió.

Y el aislamiento importa más que antes: **el bucket es uno solo, compartido por
todos los buzones**. B2 no tiene permisos por carpeta dentro de una misma clave,
así que el único cerrojo que impide que un buzón vea los archivos de otro es la
función de rutas de `logica.py`.

### Entrar sin contraseña

El camino normal no pide nada. La app vive bajo el dominio del webmail, así que
el navegador le envía **la cookie de sesión del webmail**; la app la reenvía en
**servidor** a `http://webmail:3000/api/auth/session` y, si el webmail confirma
el usuario, se abre sesión. La identidad la dicta el webmail, no el cliente: no
se puede falsificar pidiendo otro correo, porque la app nunca lee un correo de
la petición.

Respaldo, cuando esa cookie no existe o el webmail no responde: la **contraseña
del buzón**, validada contra el IMAP interno de Stalwart (`stalwart:993`, TLS).
La app no guarda contraseñas.

Además hay **OIDC** (`/entrar` y `/sso/callback`, PKCE con `S256`) contra el
proveedor de Stalwart, con el cliente `archivos`. Es útil en pestaña propia,
en `files.zottaweb.site`. **Dentro del iframe no sirve**: la cookie del
proveedor sería de terceros y el navegador la bloquea, así que ese flujo se
queda como alternativa y no como camino principal.

### Cuota y límites

| Límite | Valor | Dónde se comprueba |
|---|---|---|
| Cuota por buzón | 5 GB (`QUOTA_BYTES`) | en el servidor, sumando el uso real de la carpeta |
| Tamaño por archivo | 150 MB (`LIMITE_FICHERO`) | en el cliente de B2, antes de subir |

B2 no tiene cuotas por carpeta, así que la de 5 GB es de la app: calcula el uso
recorriendo `/usuarios/<correo>/` y compara antes de aceptar la subida. El uso
se cachea 60 segundos, pero si no se pudo medir, o el archivo deja el uso por
encima del 90 %, **se vuelve a medir**.

**Si el uso no se puede medir, la subida se rechaza** (`503`), no se autoriza a
ciegas. Un `0` por defecto habría dejado pasar archivos sin límite justo cuando
B2 está caído, que es cuando menos se nota.

El corte de 150 MB viene de la subida simple: el archivo viaja entero en una
sola petición y en memoria. La subida por trozos está pendiente, así que un
archivo mayor se rechaza con un mensaje explícito en vez de fallar a medias.

### Clientes OAuth en Stalwart

Quedan dos registrados:

| Cliente | Scopes | Redirecciones |
|---|---|---|
| `archivos` | `files` | `files.zottaweb.site/sso/callback` y `webmail.zottaweb.site/apps/archivos/sso/callback` |
| `webmail` | mail, contacts, calendars, files | `/auth/callback`, `/es/...`, `/en/...` |

El de `webmail` **hoy no se usa**: el webmail sigue entrando con usuario y
contraseña. Está registrado para el día que se quiera SSO de verdad, y mientras
tanto no molesta, pero tampoco protege nada.

`archivos` nació llamándose `dropboxfiles`, del proveedor anterior. Se renombró
**en el sitio**, con `x:OAuthClient/set`, cambiando solo el campo `clientId`: el
`id` interno y el `secret` no se tocan. Crear un cliente nuevo habría obligado a
rotar el secreto, porque la API **devuelve el secreto enmascarado** (`****`) y
no hay forma de leerlo para volver a usarlo.

El API de administración de Stalwart no se documenta en el portal: la capacidad
JMAP que lo abre es `urn:stalwart:jmap` y los métodos van con prefijo `x:`
(`x:OAuthClient/get`, `x:OAuthClient/set`). Sin esa capacidad, el mismo método
responde `unknownMethod` y el diagnóstico se va detrás de un 400 que no explica
nada.

### Las dos claves de B2, una por API

Son **dos claves de aplicación distintas y exclusivas**, cada una restringida a
su bucket. Confundirlas cuesta una tarde:

| Variables | Para qué | Dónde escribe |
|---|---|---|
| `B2_FILES_KEY_ID` / `B2_FILES_APP_KEY` | **archivos de los buzones** | `/usuarios/<correo>/` |
| `B2_BACKUP_KEY_ID` / `B2_BACKUP_APP_KEY` | **copias de correo** | `backups/<fecha>/<buzón>.tar.gz` |

Si una clave está restringida a un bucket, B2 devuelve su `bucketId` al
autorizar y `B2_BUCKET` sobra. Si no lo está, **hay que dar el bucket** o la app
no arranca: sin restricción, la clave alcanzaría cualquier bucket de la cuenta.

Ninguna de las dos escribe en el disco del servidor.

### Variables

| Variable | Por defecto | Para qué |
|---|---|---|
| `B2_FILES_KEY_ID` | — | key id de la clave de B2 dedicada a archivos |
| `B2_FILES_APP_KEY` | — | app-key de esa misma clave |
| `B2_BUCKET` | — | nombre del bucket; solo si la clave **no** está restringida |
| `ARCHIVOS_SESSION_SECRET` → `SESSION_SECRET` | — | firma la cookie `archivos`; sin esto la app no arranca sesión |
| `ARCHIVOS_SESION_HORAS` → `SESION_HORAS` | `12` | duración de la sesión propia |
| `ARCHIVOS_QUOTA_BYTES` → `QUOTA_BYTES` | `5368709120` | 5 GB por buzón |
| `ARCHIVOS_PUBLIC_URL` → `PUBLIC_URL` | `https://files.zottaweb.site` | base para el `redirect_uri` de OIDC |
| `STALWART_IMAP_HOST` | `stalwart` | host del IMAP para validar la contraseña del buzón |
| `STALWART_IMAP_PORT` | `993` | puerto IMAP con TLS |
| `OIDC_ISSUER` | `https://servercorreo.zottaweb.site` | proveedor OIDC (Stalwart) |
| `OIDC_CLIENT_ID` | — | cliente `archivos` |
| `OIDC_CLIENT_SECRET` | — | secreto de ese cliente |
| `WEBMAIL_INTERNO` | `http://webmail:3000` | a dónde se reenvía la cookie para saber quién es el usuario |
| `ORIGEN_WEBMAIL` | `https://webmail.zottaweb.site` | el único origen que puede incrustar la app (`frame-ancestors`) |

## Copia de seguridad del correo en Backblaze B2

El servicio `mailbackup` (carpeta `mailbackup/`, redes solo `servercorreo`,
volumen `mailbackup-state:/state`) guarda una copia del correo fuera del
servidor. Recorre cada buzón por JMAP con la credencial de administrador, baja
cada mensaje byte a byte, sin reescribir cabeceras, y **empaqueta el buzón
completo en un único `.tar.gz` en memoria** que sube a B2 tal cual.

**En el servidor no queda nada**: no hay árbol que subir ni que vaciar, ni un
solo byte del usuario en disco. Lo único que se guarda es el estado propio del
servicio.

### Qué copia y dónde

```
B2: backups/<día>/<buzón>.tar.gz
    └── <dominio>/dominio.json
    └── <dominio>/<buzón>/cuenta.json
    └── <dominio>/<buzón>/contactos.json
    └── <dominio>/<buzón>/mensajes.json
    └── <dominio>/<buzón>/<carpeta>/<n>.eml
    └── spam.json
```

Un archivo por cuenta. Dentro, las fichas comparten el archivo porque no hay
fichero suelto donde dejarlas: van idénticas en todas las cuentas del dominio y
del servidor.

| Fichero | Qué guarda |
|---|---|
| `dominio.json` | DKIM del dominio (selector, algoritmo y clave pública, de `x:DkimSignature`) y los TXT de **SPF y DMARC leídos del DNS real** |
| `<buzón>/cuenta.json` | correo, cuota, rol, alias y el Sieve activo |
| `<buzón>/contactos.json` | las libretas y sus tarjetas |
| `<buzón>/mensajes.json` | una entrada por mensaje: `carpeta`, `n` (el del `.eml`), `messageId`, `keywords` y `receivedAt` |
| `spam.json` | remitentes bloqueados, reglas, tags y los ajustes de spam |

`mensajes.json` existe porque el `.eml` no lleva las marcas: en JMAP, "leído",
"destacado" o `$junk` son palabras clave del servidor, no cabeceras del mensaje.
Sin esa ficha, una restauración devuelve todo el correo **como no leído y sin
fechas internas**. El emparejamiento con el `.eml` es por `carpeta` + `n`, que es
literalmente la ruta donde se escribió.

`<día>` es la fecha de Colombia. Nada se marca como leído ni se toca en el
servidor: JMAP solo lee.

### Ciclo, estado y retención

Cada ciclo baja el buzón **entero** y lo empaqueta: no hay incremental por
fichero ni huella que pueda desincronizarse, ni restos que limpiar. Lo que sí
se apunta es qué horas ya se hicieron:

- `/state/hechas.json`: las claves de las copias ya hechas, para no repetir la
  de una hora que ya pasó.
- `/state/mailbackup.heartbeat`: el latido, que es lo que mira el healthcheck.

**Retención: 7 días, solo en B2.** Al terminar de subir, se borran los ficheros
de los días `backups/<YYYY-MM-DD>/` anteriores a hoy−6, de modo que quedan siete
justos (hoy y los seis anteriores). Lo que no tenga nombre `YYYY-MM-DD` no se
toca nunca: borrar es lo único que no se puede deshacer.

Un fallo de una cuenta se anota y las demás siguen; si faltan credenciales no se
marca la hora y se reintenta en el siguiente despertar, dentro de la misma
ventana. Si al empezar un ciclo queda algo en `/backups` (de la versión anterior
o de un contenedor viejo), **se borra**: ese volumen ya no se usa.

El volumen `backups-local`, que guardaba el árbol completo antes de subirlo, se
**retiró del `compose.yaml`** el 13-dic-2026: ningún servicio lo monta. Su
contenido se vació con un contenedor de un solo uso; un volumen vacío y sin uso
lo recoge el `delete_unused_volumes` de Coolify.

Horario: **dos copias al día, 08:00 y 19:00** de Colombia (UTC-5 fijo, sin
tzdata). No se copia al arrancar. Despierta cada 10 minutos, escribe el latido y
trabaja solo en esas dos ventanas; el healthcheck es el mismo patrón que el de
`janitor`.

**El horario es del dueño.** Para comprobar que el backup funciona no se cambia
ni se redespliega: se ejecuta el ciclo a mano con el mismo código, desde una
máquina con acceso a la API JMAP y a las credenciales de B2:

```sh
export STALWART_ADMIN='usuario:clave' STALWART_URL=https://servercorreo.zottaweb.site
export B2_BACKUP_KEY_ID=... B2_BACKUP_APP_KEY=...
export BACKUP_STATE_DIR=/tmp/estado BACKUP_DIR=/tmp/backups
python3 - <<'PY'
import main as m, b2_subida
cliente = b2_subida.desde_entorno()
dia = m.nombre_dia(m.colombia_now().date())
print(m.copiar_dia(dia, cliente))
PY
```

Eso sube los `.tar.gz` de verdad y no toca ni el horario ni el estado del
servicio. El `/state` del contenedor no se entera: es una ejecución aparte.

### Variables

| Variable | Por defecto | Para qué |
|---|---|---|
| `STALWART_ADMIN` | — | `usuario:contraseña` del administrador; opera sobre los buzones de los demás |
| `STALWART_URL` | `http://stalwart:8080` | base de la API JMAP |
| `BACKUP_HORAS` | `08:00,19:00` | horas de Colombia de las dos copias, separadas por comas |
| `BACKUP_DIAS` | `7` | días que se conservan en B2 |
| `B2_BACKUP_KEY_ID` | — | key id de la clave de B2 **del backup** |
| `B2_BACKUP_APP_KEY` | — | app-key de esa clave |
| `B2_BUCKET` | — | bucket, solo si la clave **no** está restringida |

La clave de B2 del backup es distinta de la de archivos
(`B2_FILES_KEY_ID`): revocar una no toca la otra. Y ojo con el reparto de
buckets: cada clave escribe en el suyo, no en el del vecino.

### Restaurar una cuenta

`mailbackup/restaurar.py`, en la imagen del servicio (`docker compose exec` o
como contenedor de un solo uso):

```sh
python3 restaurar.py --cuenta alejozotta@zottaweb.site --dia 2026-12-13
```

| Argumento | Para qué |
|---|---|
| `--cuenta` | buzón destino; las carpetas restauradas cuelgan de `--carpeta` |
| `--origen` | buzón del `.tar.gz`, si no es el mismo (`--cuenta` por defecto) |
| `--dia` | día del backup; si se omite, se toma el más reciente |
| `--carpeta` | carpeta padre, por defecto `RESTAURADO-<día>` |
| `--roles` | **restauración completa**: mapea `Inbox`/`Junk`/`Sent` por rol de JMAP |

**Por defecto no toca nada del buzón**: todo se crea dentro de
`RESTAURADO-<día>`, aunque el tar traiga una carpeta llamada `Inbox`. Escribir en
el INBOX real es lo que duplica el correo y lo que rompe una restauración de
ensayo, así que eso exige `--roles` de forma explícita.

El `.tar.gz` **se borra siempre**: en el `finally`, y también ante `SIGTERM` o
`SIGINT`, que es lo que llega cuando alguien para el contenedor. Al arrancar,
barre los `restaurar-*` que hayan quedado de una ejecución anterior. No queda
ningún `.eml` en disco en ningún momento: los mensajes se leen del tar en
memoria.

Es **idempotente**: si se relanza, no duplica. Compara por `messageId` y, cuando
el mensaje no tiene `Message-ID` (avisos automáticos, por ejemplo), por la
huella SHA-256 del contenido, que el backup guarda en `mensajes.json`.

## Lo que costó y por qué

Nueve fallos reales, todos vistos en producción. Van aquí para no repetirlos.

1. **Las etiquetas de Traefik acabaron en el servicio `webmail`, no en
   `archivos`.** Traefik contestaba **502** en el dominio nuevo: el router
   existía, pero apuntaba al contenedor equivocado, que no escucha en ese
   puerto. Un 502 de Traefik no dice "mal puerto", dice "hay un router y su
   servicio no responde", que es lo que despista.

2. **Coolify da por hecho el puerto 80 del contenedor.** Con la app escuchando
   en 8000, el router que genera Coolify se comía al explícito: dos routers para
   el mismo host y gana el que no toca. Por eso el `Dockerfile` arranca uvicorn
   en el **80** y las etiquetas se escriben a mano, sin `SERVICE_FQDN_*`.

3. **La app leía la cookie con el nombre del parámetro, no con el real.** El
   parámetro se llama `sesion`; la cookie se llama `archivos`. Todo daba
   **401** aunque la sesión existiera y estuviera firmada correctamente. Es un
   fallo que no deja rastro en el log de la app: la petición llega sin cookie y
   el código hace lo correcto con lo que ve.

4. **Dentro de un iframe el navegador bloquea `confirm()` y las descargas.** El
   borrado no hacía nada (la confirmación nunca se resolvía) y la descarga se
   cancelaba en silencio. Se resolvió sin diálogos del navegador: borrar pide
   **confirmación de dos clics** en el propio botón (4 segundos para el
   segundo), y la descarga se pide por `fetch` y se entrega como blob con un
   enlace temporal. Nada de lo que hace el navegador por su cuenta funciona ahí
   dentro.

5. **`frame-src 'self'` en el webmail.** Cualquier app de otro origen sale en
   blanco: el navegador no carga el iframe y no hay error visible en la página,
   solo en la consola. De ahí que la app se sirva también bajo
   `/apps/archivos/` en el dominio del webmail.

6. **La API v3 de B2 exige cuerpo JSON al autorizar.** `b2_authorize_account`
   respondía **400 `object should start with brace`** porque el cliente mandaba
   el POST con cuerpo vacío. Las pruebas no lo vieron porque usaban un
   transporte falso que devolvía una respuesta ya hecha: el cliente nunca se
   enfrentó al servidor. Se corrigió mandando `{}` con
   `Content-Type: application/json`, en los dos clientes.

   Y la lección de método: **un transporte falso prueba la lógica, no el
   protocolo**. Antes de dar por bueno un cliente HTTP hay que hablar una vez
   con el servidor de verdad.

7. **Quitar el dominio de un servicio en Coolify lo deja invisible para
   Traefik.** Al renombrar `dropboxfiles` a `archivos` se quitó su entrada de
   `docker_compose_domains`, y con ella el `traefik.enable` que Coolify inyecta:
   el contenedor seguía arriba y sus etiquetas escritas a mano se ignoraban. El
   síntoma no era un 502 sino un **404 del proxy**, y dentro del webmail una
   página del propio webmail en lugar de la app. Un servicio de compose que
   publique por Traefik tiene que estar en el mapa de dominios de Coolify.

8. **`if (!b.dataset.x)` con el atributo vacío.** La confirmación de borrado en
   dos clics se guarda en un atributo del botón. Funciona, pero el primer clic
   solo cambia el color y no dice nada: quien no ve el cambio concluye que el
   botón no hace nada y vuelve a pulsar **fuera de los 4 segundos**, con lo que
   el contador se reinicia y nunca se borra. Se mantiene el doble clic (dentro
   de un iframe `confirm()` no sirve), pero el icono se pinta en rojo para que
   se vea que pide confirmación.

9. **Cambiar el horario para "probar antes" tumbó el correo.** Para verificar
   el backup se puso `BACKUP_HORAS` a la hora en curso y se redesplegó: el
   despliegue **reinicia todo el stack**, Stalwart incluido, y el correo se cayó
   un par de minutos. El horario es configuración del dueño (08:00 y 19:00) y no
   se toca para probar: el ciclo se ejecuta a mano con el mismo código, sin
   desplegar y sin reiniciar nada.

## Pendientes

1. ~~Nunca se ha restaurado un backup~~ — hecho el 13-dic-2026 con
   `alejozotta@zottaweb.site`: 30 de 30 mensajes, contenido idéntico por SHA-256.
   **Lo que sigue sin probarse es restaurar el servidor**: `stalwart-data` y
   `stalwart-config` no se copian, así que un servidor perdido no se levanta con
   estos `.tar.gz`.
2. **Los `.tar.gz` van sin cifrar** al bucket. B2 cifra en reposo, pero la
   aplicación no añade nada: quien tenga la clave del bucket lee el correo.
3. **Subida simple**: un buzón de más de 150 MB por archivo se rechaza. El
   archivo de `alejandro@zottapublicidad.com` ya pesa 135 MB, así que el margen
   se va a acabar y habrá que pasar a subida por trozos.
4. ~~PTR en OVH~~ — resuelto: `158.69.213.190` resuelve a
   `servercorreo.zottaweb.site`.
5. **Puerto 587**: eliminado a propósito, no publicado. Usar 465.
6. **`delete_unused_volumes`** sigue activo en el servidor de Coolify.
7. **Credenciales de administracion**: se han usado en claro durante la puesta
   en marcha. Conviene rotarlas (`STALWART_ADMIN`, `API_TOKEN`, `CF_TOKEN`).
8. ~~2 copias sobrantes en INBOX~~ — resuelto: eran dos mensajes duplicados
   (`PSE - Transaccion Aprobada` y `Rapicredit - Su pago`) que dejaron las
   tandas cortadas de la migracion. El INBOX de
   `alejandro@zottapublicidad.com` quedo sin duplicados.
9. **`sieve-sync`**: escrito y sin subir. Con la API aplicando el Sieve al
   crear la cuenta, el barrido periodico pasa a ser red de seguridad, no la
   via principal.
10. **Publicacion DNS de la API**: probada con token real de Cloudflare pero no
   con un dominio recien comprado de punta a punta.
11. **Borrar un dominio por API no borra sus registros DNS**: hoy se quitan a
   mano.
12. **Cuenta admin sin selector de remitente**: ver el hallazgo de arriba. Si
    molesta, mover el admin a una cuenta aparte y dejar el buzon en `User`.
13. **Las reglas `USER_REPORTED` se acumulan y no se borran solas**: cada
    reporte deja una regla permanente. `spamlearn` no tiene caducidad ni
    limpieza, por diseño (no borra nada). Si la lista crece hasta molestar, se
    deshabilitan a mano en `Settings › Spam Filter › Rules`.
14. **Con `scoreReject` en 0.0 esos dominios caen en Junk, no rebotan**: el
    correo del remitente bloqueado se sigue aceptando y se archiva en la carpeta
    de spam de cada buzón. Si se quiere rebote, se sube `scoreReject`; no se
    toca `spamlearn`.
15. **`DMARC_NA` y `SPF_NA` siguen en 5.0**: basta con desactivar una
    verificación para que todo el correo ronde el umbral de spam. Bajarlos a
    2.0 quitaría ese efecto acantilado. Es opcional: hoy las verificaciones
    están activas y no suman.
16. ~~Filtro rechazando correo legítimo~~ — resuelto: era `x:SenderAuth` en
    `strict`. Queda en `relaxed`.
17. ~~Trampa de `ReloadSettings` documentada a medias~~ — resuelto: ver el
    apartado del filtro de spam.
18. **El "Archivos" nativo del webmail convive con esta app**: los dos salen en
    la barra lateral y hacen cosas distintas (el nativo escribe en el blob
    store de Stalwart, el otro en B2). Se puede ocultar el nativo con un
    plugin del webmail; mientras no se haga, el usuario ve dos entradas con el
    mismo nombre.
19. **El backup copia los buzones, no el servidor.** Se salvan los mensajes, las
    fichas de cuenta, los contactos, el spam y el DKIM/SPF/DMARC de cada
    dominio. **No** se copia `stalwart-data` (la base de datos del servidor) ni
    `stalwart-config`: una restauración completa del servidor, con sus cuentas y
    su configuración, no sale de estos `.tar.gz`.
20. **Dos residuos de seguridad, bajos, en `restaurar.py`** (pendientes de la
    auditoría del 13-dic): al restaurar las señales se hace *antes* del borrado
    del temporal, dejando una ventana de microsegundos en la que un `SIGTERM`
    podría dejar el `.tar.gz` (lo cubre el barrido del siguiente arranque); y
    `limpiar_temporales` filtra solo por prefijo `restaurar-`, así que borraría
    un ajeno llamado así. Se arreglan invirtiendo el orden y filtrando además
    por el sufijo real del temporal.
21. **La restauración no verifica autenticidad**: si alguien planta un objeto en
    el bucket, `restaurar.py` lo importa tal cual. Falta firmar o al menos
    comparar el SHA-256 del `.tar.gz` con uno guardado al subirlo.

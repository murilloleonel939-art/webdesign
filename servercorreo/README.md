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
| `spamlearn` | cada 15 min convierte el spam reportado por una persona en una regla |
| `migrate` | migracion IMAP→IMAP. Perfil `migrate`: no arranca con el stack |
| `correo-api` | API interna para la plataforma. Ver `API.md` |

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
11. **Las reglas `USER_REPORTED` se acumulan y no se borran solas**: cada
    reporte deja una regla permanente. `spamlearn` no tiene caducidad ni
    limpieza, por diseño (no borra nada). Si la lista crece hasta molestar, se
    deshabilitan a mano en `Settings › Spam Filter › Rules`.
12. **Con `scoreReject` en 0.0 esos dominios caen en Junk, no rebotan**: el
    correo del remitente bloqueado se sigue aceptando y se archiva en la carpeta
    de spam de cada buzón. Si se quiere rebote, se sube `scoreReject`; no se
    toca `spamlearn`.
13. **`DMARC_NA` y `SPF_NA` siguen en 5.0**: basta con desactivar una
    verificación para que todo el correo ronde el umbral de spam. Bajarlos a
    2.0 quitaría ese efecto acantilado. Es opcional: hoy las verificaciones
    están activas y no suman.
14. ~~Filtro rechazando correo legítimo~~ — resuelto: era `x:SenderAuth` en
    `strict`. Queda en `relaxed`.
15. ~~Trampa de `ReloadSettings` documentada a medias~~ — resuelto: ver el
    apartado del filtro de spam.

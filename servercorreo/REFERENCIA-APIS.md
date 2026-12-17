# servercorreo — referencia de APIs

Todo lo que se puede hacer por API en este stack, con la ruta y el cuerpo reales.
Está sacado del código desplegado (`api/app.py`, `archivos/app.py`,
`renewer/dns.py`, `mailbackup/`), no de la documentación de Stalwart.

Hay **cuatro puertas** y no son intercambiables:

| Puerta | Para qué | Dónde vive | Cómo se autentica |
|---|---|---|---|
| **Gestión** (`correo-api`) | crear dominios, cuentas, cuotas, contraseñas y alias | red interna `coolify`: `http://correo-api:8000` | `Authorization: Bearer $API_TOKEN` |
| **Archivos** (`archivos`) | subir, listar, descargar, borrar ficheros y carpetas de un buzón | `https://files.zottaweb.site` y `https://webmail.zottaweb.site/apps/archivos` | cookie de sesión del buzón |
| **JMAP admin** (Stalwart) | lo que la gestión no cubre: spam, Sieve, OAuth, DKIM a mano | `http://stalwart:8080/jmap` (interno) o `https://servercorreo.zottaweb.site/jmap` | Basic `usuario:contraseña` del admin |
| **DNS** (`dnssync`) | publicar MX, SPF, DMARC y DKIM en Cloudflare | servicio del stack, cada **15 minutos** | token de Cloudflare (`CF_TOKEN`) |

La puerta de gestión **no tiene URL pública a propósito**: no lleva etiquetas de
Traefik. Se llama por nombre desde la red de Coolify, o desde dentro de un
contenedor del stack.

---

## 1. API de gestión

Base: `http://correo-api:8000`

```sh
TOKEN=$(curl -s http://158.69.213.190:8000/api/v1/applications/skzrrqqeahtn1o7oqwxwjm61/envs \
  -H "Authorization: Bearer $COOLIFY" |
  python3 -c "import json,sys;print([e['value'] for e in json.load(sys.stdin) if e['key']=='API_TOKEN'][0])")

curl -s http://correo-api:8000/v1/salud
curl -s -H "Authorization: Bearer $TOKEN" http://correo-api:8000/v1/cuentas
```

| Código | Significado |
|---|---|
| `401` | falta la cabecera o no empieza por `Bearer ` |
| `403` | token incorrecto |
| `500` | el servidor no tiene `API_TOKEN` configurado |
| `404` | el dominio, la cuenta o el alias no existe |
| `409` | ya existe (dominio, cuenta o alias) |
| `422` | dato inválido, normalmente la contraseña |

### 1.1 Endpoints

| Método | Ruta | Cuerpo | Devuelve |
|---|---|---|---|
| `GET` | `/v1/salud` | — | `{"ok": true}` (sin token) |
| `POST` | `/v1/dominios` | `{"nombre", "cf_token"?, "cf_zona"?}` | `{dominio, id, dkim, registros[]}` |
| `DELETE` | `/v1/dominios/{nombre}` | — | `{dominio, eliminado}` |
| `POST` | `/v1/cuentas` | `{"correo", "password", "cuota_mb"?}` | `{cuenta, id, cuota_mb, sieve_aplicado}` |
| `PATCH` | `/v1/cuentas/{correo}` | `{"cuota_mb"?, "password"?}` | `{cuenta, actualizado}` |
| `DELETE` | `/v1/cuentas/{correo}` | — | `{cuenta, eliminada}` |
| `GET` | `/v1/cuentas?dominio=` | — | `{total, cuentas[]}` |
| `POST` | `/v1/alias` | `{"alias", "destino"}` | `{alias, destino}` |
| `DELETE` | `/v1/alias/{alias}` | — | `{alias, quitado_de}` |

---

## 2. Cuentas

### Crear un buzón

```sh
curl -s -X POST http://correo-api:8000/v1/cuentas \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"correo":"ventas@midominio.com","password":"UnaClaveLarga1","cuota_mb":2048}'
```

```json
{"cuenta":"ventas@midominio.com","id":"g","cuota_mb":2048,"sieve_aplicado":true}
```

- La contraseña la elige quien llama: la API **no inventa claves**.
- Mínimo **8 caracteres**. Si es corta, `422` con cuántos faltan:
  `{"error":"La contrasena es demasiado corta: 5 caracteres, faltan 3", "minimo":8, ...}`
- `cuota_mb` es opcional; sin ella, el buzón no tiene límite de disco.
- `sieve_aplicado` dice si se le dejó la clasificación de
  `Notification`/`NewsLetter`; va en la misma llamada, no hay endpoint aparte.
- El dominio tiene que existir antes (`404` si no).

### Cambiar la cuota o la contraseña

```sh
# solo la cuota
curl -s -X PATCH http://correo-api:8000/v1/cuentas/ventas@midominio.com \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"cuota_mb":5120}'

# solo la contraseña
curl -s -X PATCH http://correo-api:8000/v1/cuentas/ventas@midominio.com \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"password":"OtraClaveLarga2"}'

# las dos
curl -s -X PATCH http://correo-api:8000/v1/cuentas/ventas@midominio.com \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"cuota_mb":10240,"password":"OtraClaveLarga2"}'
```

- `cuota_mb: 0` (o negativo) **quita el límite**.
- Sin `cuota_mb` ni `password`: `400 Nada que cambiar`.
- Aquí también se valida el mínimo de 8.

### Listar cuentas con su consumo

```sh
curl -s -H "Authorization: Bearer $TOKEN" \
  'http://correo-api:8000/v1/cuentas?dominio=midominio.com'
```

```json
{"total":1,"cuentas":[{"correo":"ventas@midominio.com","id":"g",
 "cuota_mb":2048,"uso_mb":37,"rol":"User"}]}
```

`uso_mb` es el consumo real que reporta Stalwart; `cuota_mb` es `null` si no
tiene tope.

### Borrar un buzón

```sh
curl -s -X DELETE -H "Authorization: Bearer $TOKEN" \
  http://correo-api:8000/v1/cuentas/ventas@midominio.com
```

Borra la cuenta y su correo. **No se puede deshacer.**

---

## 3. Alias

Un alias vive **dentro de la cuenta destino** (es una dirección más que entrega
en ese buzón). El dominio del alias tiene que existir y la cuenta destino
también.

```sh
curl -s -X POST http://correo-api:8000/v1/alias \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"alias":"info@midominio.com","destino":"ventas@midominio.com"}'
```

```json
{"alias":"info@midominio.com","destino":"ventas@midominio.com"}
```

```sh
curl -s -X DELETE -H "Authorization: Bearer $TOKEN" \
  http://correo-api:8000/v1/alias/info@midominio.com
```

```json
{"alias":"info@midominio.com","quitado_de":"ventas@midominio.com"}
```

- `409` si ese alias ya existe en esa cuenta; `404` si no existe al borrar.
- Un alias **no tiene contraseña, ni cuota, ni buzón propio**: no se puede
  entrar con él.

---

## 4. Dominios, SPF, DKIM y DMARC

### Crear el dominio

```sh
curl -s -X POST http://correo-api:8000/v1/dominios \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"nombre":"midominio.com"}'
```

Devuelve los registros que hay que publicar:

```json
{"dominio":"midominio.com","id":"d","dkim":"automatico",
 "registros":[
  {"name":"midominio.com","type":"MX","value":"10 servercorreo.zottaweb.site","ttl":60},
  {"name":"midominio.com","type":"TXT","value":"v=spf1 mx -all","ttl":60},
  {"name":"_dmarc.midominio.com","type":"TXT","value":"v=DMARC1; p=quarantine; rua=mailto:postmaster@midominio.com","ttl":60},
  {"name":"stalwart._domainkey.midominio.com","type":"TXT","value":"v=DKIM1; k=rsa; p=MIIBIjANBg...","ttl":60}
 ]}
```

Ese `stalwart` es el selector que genera Stalwart; puede ser otro.

### Publicarlos automáticamente en Cloudflare

```sh
curl -s -X POST http://correo-api:8000/v1/dominios \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"nombre":"midominio.com","cf_token":"TOKEN_DE_CLOUDFLARE"}'
```

- Si no se manda `cf_zona`, la busca por nombre en Cloudflare.
- Si Cloudflare falla, `400` con `{"error":..., "registros":[...]}` para
  publicarlos a mano.
- El token de Cloudflare **no se guarda**: se usa en esa petición y se descarta.

### Los valores son fijos, y esto es a propósito

| Registro | Valor que pone este stack |
|---|---|
| MX | `10 servercorreo.zottaweb.site` |
| SPF | `v=spf1 mx -all` — solo este servidor, el resto se rechaza |
| DMARC | `v=DMARC1; p=quarantine; rua=mailto:postmaster@<dominio>` |
| DKIM | `v=DKIM1; k=rsa; p=<clave pública>` en `<selector>._domainkey.<dominio>` |

**No hay endpoint para cambiar SPF ni DMARC.** Si el cliente necesita otro
remitente en su SPF (`include:...`) o una política DMARC distinta (`p=reject`,
`ruf=`), se edita el registro en su DNS **y** hay que tener en cuenta lo del
apartado siguiente: `dnssync` lo vuelve a poner como estaba en menos de 15
minutos.

### Cómo se conecta con Cloudflare

Hay **dos caminos** hacia Cloudflare y hacen cosas distintas. Conviene saber
cuál actúa, porque el segundo manda.

#### Camino A — al crear el dominio, con `cf_token` en la petición

Lo hace `correo-api`. El token viaja en el cuerpo, se usa **solo en esa
petición** y no se guarda en ningún sitio.

```sh
curl -s -X POST http://correo-api:8000/v1/dominios \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"nombre":"midominio.com","cf_token":"TOKEN_DE_CLOUDFLARE"}'
```

Llamadas contra `https://api.cloudflare.com/client/v4`:

| Paso | Llamada | Para qué |
|---|---|---|
| 1 | `GET /zones?name=<dominio>` | saca el id de la zona; si no la encuentra, `400` |
| 2 | `GET /zones/<zona>/dns_records?name=<registro>` | comprueba si ese registro ya existe |
| 3a | `PUT /zones/<zona>/dns_records/<id>` | si existe uno del mismo tipo: **lo sobrescribe** |
| 3b | `POST /zones/<zona>/dns_records` | si no existe: lo crea |

- Cabecera `Authorization: Bearer <token>`.
- `ttl: 60`, `proxiable: false` (el correo no va por proxy).
- Si Cloudflare rechaza un registro, responde `400` con `{"error": "...", "registros": [...]}`: ahí van los que hay que crear a mano.
- Sin `cf_zona`, busca la zona por nombre **exacto**: no sube al dominio padre,
  así que con `mail.midominio.com` hay que pasarla.

#### Camino B — el servicio `dnssync`, cada 15 minutos

Es lo que mantiene la zona al día, y **funciona sin que nadie llame a la API**.

| Paso | Llamada | Para qué |
|---|---|---|
| 1 | `GET /zones?name=<dominio>` y, si no hay, prueba con el padre | encuentra la zona aunque el dominio sea un subdominio |
| 2 | `GET /zones/<zona>/dns_records?per_page=200&type=<TIPO>&name=<NOMBRE>` | mira qué hay |
| 3a | `POST /zones/<zona>/dns_records` | si no existe, lo crea |
| 3b | `PATCH /zones/<zona>/dns_records/<id>` | si existe y **el contenido no coincide**, lo corrige |

**Aquí está el detalle que importa:** `dnssync` **sí pisa** lo que no coincida
con sus valores. Si alguien edita el SPF a mano para añadir un `include:` y
`dnssync` sigue corriendo, en menos de 15 minutos lo devuelve a
`v=spf1 mx -all`. Para que un SPF propio sobreviva hay que cambiar la lista de
dominios que gestiona (`/config/domains.json` o `MAIL_DOMAINS`) o quitarle el
token; editar el registro no sirve.

Más detalles de este camino:

- Lee los dominios de `/config/domains.json`; si no existe, de `MAIL_DOMAINS`
  (separados por comas).
- El token es el `token` de cada dominio en ese fichero o, si no, el `CF_TOKEN`
  del entorno.
- `ttl: 1` (automático de Cloudflare), al contrario que el camino A.
- Solo publica DKIM de firmas con `stage == "active"`, y ahí sí distingue el
  algoritmo: `k=rsa` o `k=ed25519` según el tipo real de la firma.
- **Sin token no falla**: escribe la lista que habría publicado en
  `/config/records/<dominio>.json` y sigue con el siguiente dominio.

#### Qué token de Cloudflare hace falta

Un **API Token** (no la Global API Key) con:

| Permiso | Ámbito |
|---|---|
| `Zone → Zone → Read` | la zona del dominio |
| `Zone → DNS → Edit` | la zona del dominio |

Con la Global API Key no funciona: el código manda `Authorization: Bearer`, que
es el formato de los API Token.

#### Comprobarlo

```sh
# el id de la zona
curl -s -H "Authorization: Bearer $CF_TOKEN" \
  'https://api.cloudflare.com/client/v4/zones?name=midominio.com' |
  python3 -c "import json,sys;d=json.load(sys.stdin);print(d['result'][0]['id'])"

# los TXT de correo que hay ahora
curl -s -H "Authorization: Bearer $CF_TOKEN" \
  "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records?type=TXT" |
  python3 -c "import json,sys;[print(r['name'],'=',r['content'][:60]) for r in json.load(sys.stdin)['result']]"
```

### Leer y comprobar

```sh
dig +short MX midominio.com
dig +short TXT midominio.com            # SPF
dig +short TXT _dmarc.midominio.com     # DMARC
dig +short TXT stalwart._domainkey.midominio.com   # DKIM
```

Nota honesta: la respuesta de `POST /v1/dominios` escribe **siempre `k=rsa`** en
el DKIM, mientras que `dnssync` deduce `rsa` o `ed25519` del tipo de firma real.
Si un dominio usa ed25519, el registro bueno es el que deja `dnssync`; el de la
respuesta de creación hay que corregirlo a mano.

---

## 5. Archivos del buzón

Base pública: `https://files.zottaweb.site/` (o bajo el webmail en
`https://webmail.zottaweb.site/apps/archivos/`). **No hay API key**: se entra con
la sesión del buzón.

```sh
# 1) sesión: devuelve la cookie `archivos`
curl -s -c cookie.txt -X POST https://files.zottaweb.site/login \
  -H 'Content-Type: application/json' \
  -d '{"correo":"ventas@midominio.com","password":"UnaClaveLarga1"}'

# 2) a partir de aquí, todas las llamadas llevan esa cookie
curl -s -b cookie.txt 'https://files.zottaweb.site/archivos?ruta='
```

Dentro del webmail no hace falta el login: la app reenvía en servidor la cookie
del webmail a `http://webmail:3000/api/auth/session` y abre sesión sola.

| Límite | Valor |
|---|---|
| Cuota por buzón | 5 GB (configurable con `ARCHIVOS_QUOTA_BYTES`) |
| Tamaño por fichero | 150 MB |
| Raíz de cada buzón | `/usuarios/<correo>/`, derivada **solo** de la sesión |

### Endpoints

| Método | Ruta | Qué hace |
|---|---|---|
| `POST` | `/login` | `{"correo","password"}` → cookie `archivos` |
| `POST` | `/logout` | borra la cookie |
| `GET` | `/archivos?ruta=` | lista ficheros y carpetas de esa ruta |
| `POST` | `/subir?ruta=&nombre=` | sube un fichero (cuerpo = bytes) |
| `GET` | `/descargar?ruta=` | descarga el fichero |
| `DELETE` | `/borrar?ruta=` | borra un fichero, o una carpeta con todo lo que cuelga |
| `POST` | `/carpeta?ruta=` | crea una carpeta |
| `GET` | `/uso` | cuota, usado y porcentaje |
| `GET` | `/salud` | `{"ok": true}` |
| `GET` | `/entrar` | OIDC contra Stalwart (para pestaña propia) |

### Listar una carpeta

```sh
curl -s -b cookie.txt 'https://files.zottaweb.site/archivos?ruta=fotos/2026'
```

```json
{"ruta":"fotos/2026","entradas":[
  {"nombre":"contrato.pdf","ruta":"fotos/2026/contrato.pdf","carpeta":false,
   "tamano":182344,"modificado":"2026-12-13T16:14:24Z"}
]}
```

### Subir

El fichero va **en el cuerpo, tal cual** (no es `multipart`; el nombre va en la
query):

```sh
curl -s -b cookie.txt -X POST \
  --data-binary @contrato.pdf \
  'https://files.zottaweb.site/subir?ruta=fotos/2026&nombre=contrato.pdf'
```

```json
{"subido":"contrato.pdf","bytes":182344}
```

| Código | Cuándo |
|---|---|
| `400` | nombre inválido, o ruta fuera de la carpeta del buzón |
| `413` | no cabe en la cuota, con el detalle de cuánto ocupa y cuánto queda |
| `503` | no se pudo medir el uso; **se rechaza la subida** en vez de dejar pasar sin control |
| `502` | fallo de Backblaze |

La carpeta intermedia se crea sola si no existe.

### Crear carpeta

```sh
curl -s -b cookie.txt -X POST \
  'https://files.zottaweb.site/carpeta?ruta=fotos/2026'
```

```json
{"creada":true}
```

### Descargar

```sh
curl -s -b cookie.txt -OJ \
  'https://files.zottaweb.site/descargar?ruta=fotos/2026/contrato.pdf'
```

### Borrar

```sh
# un fichero
curl -s -b cookie.txt -X DELETE \
  'https://files.zottaweb.site/borrar?ruta=fotos/2026/contrato.pdf'

# una carpeta y todo lo que tenga dentro
curl -s -b cookie.txt -X DELETE \
  'https://files.zottaweb.site/borrar?ruta=fotos/2026'
```

```json
{"borrado":true}
```

### Cuota

```sh
curl -s -b cookie.txt https://files.zottaweb.site/uso
```

```json
{"correo":"ventas@midominio.com","usado":182344,"cuota":5368709120,
 "usado_texto":"178 KB","cuota_texto":"5 GB","porcentaje":0.0}
```

### Dos cosas que hay que respetar

1. **CSRF.** Los `POST` y `DELETE` con cabecera `Origin` que no coincida con el
   host de la petición se rechazan con `403`. Si llamas desde un script, no
   mandes `Origin`; si llamas desde un navegador, tiene que ser el mismo sitio.
2. **Nombres.** `..`, rutas absolutas, barras invertidas, bytes NUL y
   separadores codificados (`%2e`, `%2f`, `%5c`) se **rechazan**, no se
   "arreglan".

---

## 6. JMAP admin (Stalwart)

Para lo que la API de gestión no cubre. Capacidad `urn:stalwart:jmap` y métodos
con prefijo `x:`; sin esa capacidad, el mismo método responde `unknownMethod`.

```sh
ADMIN=$(curl -s http://158.69.213.190:8000/api/v1/applications/skzrrqqeahtn1o7oqwxwjm61/envs \
  -H "Authorization: Bearer $COOLIFY" |
  python3 -c "import json,sys;print([e['value'] for e in json.load(sys.stdin) if e['key']=='STALWART_ADMIN'][0])")

curl -s -u "$ADMIN" -H 'Content-Type: application/json' \
  -X POST https://servercorreo.zottaweb.site/jmap -d '{
    "using":["urn:ietf:params:jmap:core","urn:stalwart:jmap"],
    "methodCalls":[["x:Account/get",{"ids":null},"0"]]
  }'
```

| Método | Para qué |
|---|---|
| `x:Account/get` / `x:Account/set` | cuentas: crear, cuota (`quotas`), contraseña (`credentials`), alias (`aliases`) |
| `x:Domain/get` / `x:Domain/set` | dominios |
| `x:DkimSignature/get` | firmas DKIM del dominio, con selector y clave pública |
| `x:OAuthClient/get` / `x:OAuthClient/set` | clientes OIDC (por ejemplo `archivos`) |
| `x:SpamSettings/get` / `x:SpamRule/set` | filtro de spam y reglas |
| `x:BlockedSender/get` | remitentes bloqueados |
| `x:SenderAuth/get` | SPF/DKIM/DMARC del servidor: **`relaxed`, nunca `strict`** |

Dos trampas ya vividas:

- `emailAddress` y `credentialId` **no se envían** al crear una cuenta: los pone
  el servidor y mandarlos da `Cannot modify server set property`.
- `ReloadSettings` aplica lo **guardado**, no lo que está en marcha. Un cambio
  que parecía aplicado puede tumbar el correo en el siguiente reinicio.

---

## 7. Lo que no existe (para no buscarlo)

- **Editar SPF o DMARC por API.** Son valores fijos; se cambian en el DNS del
  cliente.
- **Añadir registros DNS arbitrarios** desde aquí: solo MX, SPF, DMARC y DKIM.
- **Contraseña o cuota para un alias**: un alias no es un buzón.
- **Cuota por dominio**: la cuota es por cuenta.
- **API de archivos con clave**: se usa la sesión del buzón.
- **Leer o borrar mensajes por API de gestión**: eso es JMAP de correo, con la
  sesión del usuario o con la credencial de admin en `x:Account`.
- **Backup y restauración por API**: son procesos del servicio `mailbackup`
  (`restaurar.py` se ejecuta a mano o como contenedor de un solo uso).

---

## 8. Comprobación rápida de todo

```sh
# la API vive y responde
curl -s http://correo-api:8000/v1/salud

# autentica
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" \
  http://correo-api:8000/v1/cuentas

# el correo acepta conexiones
for p in 25 143 993 465; do
  timeout 5 bash -c "exec 3<>/dev/tcp/158.69.213.190/$p" && echo "$p abierto"
done

# la app de archivos responde
curl -s -o /dev/null -w '%{http_code}\n' https://files.zottaweb.site/salud
```

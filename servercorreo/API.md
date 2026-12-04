# servercorreo — API interna de gestion

Servicio `correo-api` del stack. Lo consume **la plataforma**, no los usuarios.
Envuelve la API de configuracion de Stalwart para que crear un dominio o un
buzon sea una llamada y no cinco pasos a mano.

## Como se expone (y por que asi)

- **Sin dominio publico**: el servicio no lleva etiquetas de Traefik ni
  `SERVICE_FQDN`. No hay URL en internet.
- Vive en la red `coolify`, asi que la plataforma lo llama por nombre:
  `http://correo-api:8000`.
- Autenticacion: cabecera `Authorization: Bearer <API_TOKEN>`. El token es una
  variable del recurso en Coolify, no vive en el repositorio.
- Sin `API_TOKEN` configurado la API responde **500** en todo salvo
  `/v1/salud`, que queda abierto a proposito para que Coolify vigile el
  contenedor sin conocer el token.

## Endpoints

| Metodo | Ruta | Cuerpo | Que hace |
|---|---|---|---|
| POST | `/v1/dominios` | `{nombre, cf_token?, cf_zona?}` | Crea el dominio con DKIM automatico. Con `cf_token` publica MX, SPF, DMARC y DKIM en su Cloudflare; sin el, devuelve la lista `registros` para crearlos a mano |
| DELETE | `/v1/dominios/{nombre}` | — | Borra el dominio y sus firmas DKIM |
| POST | `/v1/cuentas` | `{correo, password, cuota_mb?}` | Crea la cuenta, le pone la cuota y le aplica el Sieve de las dos carpetas |
| PATCH | `/v1/cuentas/{correo}` | `{cuota_mb?, password?}` | Cambia cuota (`0` = sin limite) o contrasena |
| DELETE | `/v1/cuentas/{correo}` | — | Borra la cuenta |
| GET | `/v1/cuentas?dominio=` | — | Lista con cuota, uso real y rol |
| POST | `/v1/alias` | `{alias, destino}` | Alias que entrega en esa cuenta |
| DELETE | `/v1/alias/{alias}` | — | Quita el alias |
| GET | `/v1/salud` | — | Sin token. Solo dice si el proceso vive |

Codigos: `200` correcto, `400` rechazo de Stalwart o de Cloudflare (con su
mensaje literal), `401` sin token, `403` token invalido, `404` no existe,
`409` ya existe, `422` contrasena demasiado corta.

## La contrasena la elige siempre quien llama

La API **no genera contrasenas**. Dos rechazos distintos, con mensajes
distintos:

- **Menos de 8 caracteres** — lo valida la API antes de molestar a Stalwart:

```json
{"detail": {"error": "La contrasena es demasiado corta: 5 caracteres, faltan 3",
            "campo": "password", "minimo": 8, "enviados": 5,
            "accion": "vuelve_a_pedir_la_contrasena"}}
```

- **Stalwart la considera debil** (lista de contrasenas comunes) — se devuelve
  su texto tal cual, mas el campo culpable y una sugerencia:

```json
{"detail": {"error": "Password is too weak. Add another word or two...",
            "campo": "password", "minimo": 8,
            "sugerencia": "usa dos palabras o al menos 12 caracteres",
            "accion": "vuelve_a_pedir_la_contrasena"}}
```

## Carpetas Notification y NewsLetter

Cada cuenta nace con un Sieve que ordena el correo entrante, igual que las
categorias de Gmail:

1. `Notification` — `Auto-Submitted: auto-generated` o `auto-replied`, o
   remitente `no-reply*`, `noreply*`, `donotreply*`, `do-not-reply*`,
   `notification*`, `notifications*`, `alert*`.
2. `NewsLetter` — existe `List-Unsubscribe` o `Precedence` contiene `bulk`.

Reglas en ese orden, con `stop` en cada una, y **sin `List-Id`**: meteria listas
de correo legitimas en NewsLetter. Las carpetas se crean solas al primer
mensaje que encaja (`fileinto :create`).

Solo actua sobre correo **nuevo**. Lo que ya esta en la bandeja no se mueve.

## Trampas de la API de Stalwart (todas comprobadas)

Son las que costaron horas; quien toque esto deberia leerlas antes.

1. **El Sieve no es global util.** `x:SieveSystemScript` corre en el interprete
   de confianza, en las etapas SMTP, y **no puede hacer `fileinto`**. Por eso el
   Sieve va por cuenta y una cuenta nueva no lo hereda sola.
2. **El Sieve por cuenta se crea con blob**. `SieveScript/set` no acepta el
   texto en linea (`content` da `invalidProperties`). Hay que subirlo con
   `POST /jmap/upload/{accountId}/` y crear el script con `blobId`, y la
   llamada necesita `using` con `urn:ietf:params:jmap:sieve`.
3. **`x:SieveUserScript` es global, no por cuenta.** Crear ahi un script con
   `accountId` no lo pone en esa cuenta y ademas choca por nombre
   (`primaryKeyViolation`). No usar ese objeto para esto.
4. **No enviar campos que calcula el servidor** al crear cuenta: `emailAddress`
   y `credentialId` dan `invalidPatch: Cannot modify server set property`. La
   cuenta se crea con `name`, `domainId`, `credentials`, `roles` y `quotas`.
5. **Las durations van en milisegundos.** `greylistFor: 300000` = 5 minutos.
6. **`expungeTrashAfter` es lo unico de retencion que existe.** No hay ajuste
   equivalente para la carpeta de spam; para eso esta el `janitor`.
7. **Los objetos singleton se leen con `ids: ["singleton"]`.**
8. **`/api/schema` viene gzip y redirige** (302 a una ruta con token). Pide
   `/api/schema` con `--compressed` y sigue la redireccion.

## Comprobado de punta a punta

- `401` sin token, `403` con token falso, `200` con el bueno.
- Contrasena de 5 caracteres rechazada con el conteo exacto.
- Alta con cuota, listado con uso real, alias creado y borrado, cambio de cuota
  y retirada de limite.
- `sieve_aplicado: true` con el script activo en la cuenta recien creada.

## Pendientes de esta API

- Publicar DNS esta implementado pero **probado solo contra un token real de
  Cloudflare en la zona de pruebas**; falta una pasada con un dominio comprado
  de verdad.
- No borra los registros DNS al borrar un dominio: eso hoy se hace a mano.
- No gestiona certificados por dominio. Para `mail.<dominio>` haria falta
  emitir certificado y ampliar `CERT_EXTRA_SANS`, que se lee al arrancar.

## Dos cosas que conviene saber antes de tocar identidades

1. **El webmail no crea alias, y hace bien.** `Identity/set` solo acepta
   direcciones que el servidor ya conoce; con una nueva responde
   `E-mail address not configured for this account`. Los alias se crean por
   `POST /v1/alias` y Stalwart los publica solo como identidad de envio.
2. **En cuentas con rol `Admin` el selector de remitente sale vacio.** Stalwart
   les asigna una cuenta de sesion JMAP distinta y `Identity/get` con ese id
   devuelve cero identidades, aunque el buzon las tenga. Con rol `User`
   funciona. Si un buzon necesita elegir remitente, que no sea la cuenta de
   administracion.

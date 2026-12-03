"""API de gestion del correo para la plataforma.

Crea dominios, cuentas con su cuota, alias y deja cada cuenta con el Sieve que
ordena Notification/NewsLetter desde el primer segundo. Al crear un dominio
publica los registros DNS (MX, SPF, DMARC, DKIM) en Cloudflare si se envia
cf_token, o devuelve la lista para hacerlo a mano si no.

Solo se usa por la red interna de Coolify: la plataforma la llama por nombre
(http://correo-api:8000) y no hay ruta publica ni etiquetas de Traefik.

Variables:
    API_TOKEN        token que debe llegar en `Authorization: Bearer`
    STALWART_ADMIN   usuario:contrasena del administrador del correo
    STALWART_URL     base de la API de Stalwart (def http://stalwart:8080)
    CF_API_URL       base de Cloudflare (def https://api.cloudflare.com/client/v4)
    MAIL_MX_HOST     hostname del MX (def servercorreo.zottaweb.site)
"""

import base64
import hmac
import json
import os
import urllib.error
import urllib.parse
import urllib.request

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

API_TOKEN = os.environ.get("API_TOKEN", "")
ADMIN = os.environ.get("STALWART_ADMIN", "")
BASE = (os.environ.get("STALWART_URL", "") or "http://stalwart:8080").rstrip("/")
CF_BASE = os.environ.get("CF_API_URL", "https://api.cloudflare.com/client/v4")
MAIL_MX_HOST = os.environ.get("MAIL_MX_HOST", "servercorreo.zottaweb.site")
USING = ["urn:stalwart:jmap"]
# Los scripts Sieve por cuenta viven en la extension JMAP de Sieve.
USING_SIEVE = ["urn:ietf:params:jmap:sieve", "urn:ietf:params:jmap:core"]

SIEVE = '''require ["fileinto", "mailbox"];

# 1) Notificaciones (primero)
if anyof (
    header :contains "Auto-Submitted" ["auto-generated", "auto-replied"],
    address :localpart :matches "From" ["no-reply*", "noreply*", "donotreply*", "do-not-reply*", "notification*", "notifications*", "alert*"]
) {
    fileinto :create "Notification";
    stop;
}

# 2) Promociones (despues)
if anyof (
    exists "List-Unsubscribe",
    header :contains "Precedence" "bulk"
) {
    fileinto :create "NewsLetter";
    stop;
}
'''

SIEVE_NOMBRE = "Clasificar Notificaciones y NewsLetter"
SIEVE_MARCA = 'fileinto :create "Notification"'

app = FastAPI(title="Correo Zotta API", version="1.0")


# --- utilidades -------------------------------------------------------------

def auth(autorizacion: str = Header(default="", alias="Authorization")):
    """Comprueba el Bearer con comparacion en tiempo constante."""
    if not API_TOKEN:
        raise HTTPException(500, "API_TOKEN no configurado en el servidor")
    prefijo = "Bearer "
    if not autorizacion.startswith(prefijo):
        raise HTTPException(401, "Falta el token Bearer")
    if not hmac.compare_digest(autorizacion[len(prefijo):].strip(), API_TOKEN):
        raise HTTPException(403, "Token invalido")


def jmap(metodo, argumentos, using=None):
    cuerpo = {"using": using or USING,
              "methodCalls": [[metodo, argumentos, "0"]]}
    peticion = urllib.request.Request(
        BASE + "/jmap/",
        data=json.dumps(cuerpo).encode(),
        headers={
            "Authorization": "Basic " + base64.b64encode(ADMIN.encode()).decode(),
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(peticion, timeout=60) as respuesta:
            datos = json.loads(respuesta.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raise HTTPException(502, "Stalwart respondio %s" % exc.code)
    except Exception as exc:
        raise HTTPException(502, "No se pudo hablar con Stalwart: %s" % exc)
    for nombre, resultado, _ in datos.get("methodResponses") or []:
        if nombre == "error":
            detalle = resultado.get("description") or resultado.get("type")
            raise HTTPException(400, "Stalwart: %s" % detalle)
        if nombre == metodo:
            return resultado
    raise HTTPException(502, "Respuesta inesperada de Stalwart")


def fallo(resultado, clave):
    """Mensaje de error de un create/update de Stalwart, si lo hubo."""
    detalle = (resultado.get(clave) or {})
    for _k, valor in detalle.items():
        return "%s: %s" % (valor.get("type") or "error",
                           valor.get("description") or "")
    return None


def dominios():
    return {d.get("name"): d.get("id")
            for d in jmap("x:Domain/get", {}).get("list") or []}


def cuentas():
    return {c.get("emailAddress"): c
            for c in jmap("x:Account/get", {}).get("list") or []}


MINIMO_PASSWORD = 8


def validar_password(clave):
    """Comprueba la contrasena ANTES de molestar a Stalwart.

    El mensaje dice cuantos caracteres llevas y cuantos faltan, para que quien
    la elige no tenga que adivinar el minimo ni pelearse con un error opaco.
    """
    if clave is None:
        raise HTTPException(422, detail={
            "error": "Falta la contrasena",
            "campo": "password", "minimo": MINIMO_PASSWORD,
            "accion": "vuelve_a_pedir_la_contrasena",
        })
    if len(clave) < MINIMO_PASSWORD:
        raise HTTPException(422, detail={
            "error": ("La contrasena es demasiado corta: %d caracteres, "
                      "faltan %d" % (len(clave), MINIMO_PASSWORD - len(clave))),
            "campo": "password", "minimo": MINIMO_PASSWORD,
            "enviados": len(clave),
            "accion": "vuelve_a_pedir_la_contrasena",
        })
    return clave


def fallo_credencial(error):
    """Convierte el error de Stalwart en una respuesta util para el cliente.

    Si el rechazo es por la contrasena, se devuelve el mensaje literal y el
    campo culpable, para que la interfaz se la vuelva a pedir al usuario en
    lugar de mostrar un error generico.
    """
    texto = (error or "").lower()
    if "password" in texto or "weak" in texto or "common" in texto:
        return HTTPException(400, detail={
            "error": error,
            "campo": "password",
            "minimo": MINIMO_PASSWORD,
            "sugerencia": "usa dos palabras o al menos 12 caracteres",
            "accion": "vuelve_a_pedir_la_contrasena",
        })
    return HTTPException(400, detail={"error": error})


def exigir_dominio(nombre):
    identificador = dominios().get(nombre)
    if not identificador:
        raise HTTPException(404, "El dominio %s no existe" % nombre)
    return identificador


def exigir_cuenta(correo):
    cuenta = cuentas().get(correo)
    if not cuenta:
        raise HTTPException(404, "La cuenta %s no existe" % correo)
    return cuenta


# --- Cloudflare -------------------------------------------------------------

def cf_http(metodo, url, token, cuerpo=None, consulta=""):
    """Llamada a Cloudflare. Devuelve (estado, datos JSON decodificados).

    Con la libreria stdlib para no añadir dependencias. No levanta HTTPException:
    el token solo viaja por la cabecera de la llamada y no se guarda en ningun
    log ni se persiste fuera de esta funcion.
    """
    cabeceras = {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "User-Agent": "servercorreo-api",
    }
    datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
    peticion = urllib.request.Request(
        url + consulta, data=datos, headers=cabeceras, method=metodo,
    )
    try:
        with urllib.request.urlopen(peticion, timeout=30) as respuesta:
            texto = respuesta.read().decode() or "{}"
            return respuesta.status, json.loads(texto)
    except urllib.error.HTTPError as exc:
        try:
            return exc.code, json.loads(exc.read().decode() or "{}")
        except Exception:
            return exc.code, {"error": exc}
    except Exception as exc:
        return 0, {"error": str(exc)}


def registros_dns(nombre_dominio, dom_id):
    """Lista de registros para la zona: MX, SPF, DMARC y DKIM de Stalwart.

    Cada elemento: {name, type, content, ttl, proxiable}. Sin cf_token el cliente
    los crea a mano; con cf_token se publican en Cloudflare.
    """
    regs = [
        {"name": nombre_dominio, "type": "MX",
         "content": "10 " + MAIL_MX_HOST},
        {"name": nombre_dominio, "type": "TXT", "content": "v=spf1 mx -all"},
        {"name": "_dmarc." + nombre_dominio, "type": "TXT",
         "content": "v=DMARC1; p=quarantine; rua=mailto:postmaster@" + nombre_dominio},
    ]
    for sig in jmap("x:DkimSignature/get",
                    {"domainId": dom_id, "limit": 100}).get("list") or []:
        if (sig.get("stage") or sig.get("state")) != "Active":
            continue
        selector = sig.get("selector")
        publica = sig.get("publicKey")
        if not selector or not publica:
            continue
        regs.append({
            "name": "%s._domainkey.%s" % (selector, nombre_dominio),
            "type": "TXT",
            "content": "v=DKIM1; k=rsa; p=%s" % publica,
        })
    for r in regs:
        r["ttl"] = 60
        r["proxiable"] = False
    return regs


def cf_zona_id(token, nombre):
    """Busca la zona por nombre; devuelve el id o None si no existe en CF."""
    estado, datos = cf_http(
        "GET", CF_BASE + "/zones?name=" + urllib.parse.quote(nombre), token,
    )
    if estado != 200:
        raise HTTPException(400, "Cloudflare: %s" % str(
            (datos.get("errors") or datos.get("error")) or ("HTTP %s" % estado)))
    zonas = (datos.get("result") or [])
    return zonas[0]["id"] if zonas else None


def _nota_registro(r):
    """Una frase para que el cliente sepa que crear cada registro a mano."""
    tipo = r["type"]
    nombre = r["name"]
    if tipo == "MX":
        return "MX: direcciona el correo de %s a %s" % (nombre, MAIL_MX_HOST)
    if "spf" in r["content"].lower():
        return "TXT SPF: permite que solo %s envie correo" % MAIL_MX_HOST
    if "_dmarc" in nombre:
        return "TXT DMARC: politica de cuarentena con reporte a postmaster"
    if "_domainkey" in nombre:
        selector = nombre.split(".")[0]
        return "TXT DKIM (selector %s): firma de Stalwart para %s" \
               % (selector, nombre.split("_domainkey.", 1)[1])
    return "TXT: %s" % r["content"]


def publicar_cf(token, zona, nombre_dominio, dom_id):
    """Publica la lista en Cloudflare. Devuelve ({accion: estado}, pendientes, fallo_cf).

    Antes de cada POST busca un registro con el mismo name y type; si existe
    se actualiza por PUT (idempotente). El fallo de Cloudflare se devuelve sin
    re-lanzar: la respuesta final del endpoint lo muestra junto a los pendientes.
    """
    regs = registros_dns(nombre_dominio, dom_id)
    base = CF_BASE + "/zones/" + zona
    resultado = {}
    pendientes = []
    fallo_cf = None
    for reg in regs:
        clave = (reg["type"], reg["name"])
        estado, datos = cf_http(
            "GET", base + "/dns_records?name=" + urllib.parse.quote(reg["name"]),
            token,
        )
        ya = None
        if estado == 200:
            for r in datos.get("result") or []:
                if r.get("type") == reg["type"] and r.get("id"):
                    ya = r
                    break
        if ya:
            estado2, datos2 = cf_http(
                "PUT", base + "/dns_records/" + ya["id"], token,
                body={"type": reg["type"], "content": reg["content"], "ttl": 60},
            )
            ok = estado2 == 200
        else:
            estado2, datos2 = cf_http(
                "POST", base + "/dns_records", token,
                body={"type": reg["type"], "name": reg["name"],
                      "content": reg["content"], "proxiable": False, "ttl": 60},
            )
            ok = estado2 == 200
        if ok:
            resultado[clave] = "actualizado" if ya else "creado"
        else:
            fallo_cf = str(datos2.get("errors") or datos2.get("error")
                           or ("HTTP %s" % estado2))
            resultado[clave] = "fallo"
            pendientes.append({
                "name": reg["name"], "type": reg["type"],
                "value": reg["content"], "ttl": reg["ttl"],
                "proxiable": False,
            })
    return resultado, pendientes, fallo_cf


def subir_blob(account_id, texto):
    """Sube el texto del Sieve como blob y devuelve su id.

    La extension JMAP de Sieve no acepta el script en linea: hay que subirlo
    primero y crear el script con `blobId`.
    """
    peticion = urllib.request.Request(
        BASE + "/jmap/upload/%s/" % account_id,
        data=texto.encode(),
        headers={
            "Authorization": "Basic " + base64.b64encode(ADMIN.encode()).decode(),
            "Content-Type": "application/octet-stream",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(peticion, timeout=60) as respuesta:
            return json.loads(respuesta.read().decode() or "{}").get("blobId")
    except Exception as exc:
        raise HTTPException(502, "No se pudo subir el Sieve: %s" % exc)


def aplicar_sieve(account_id):
    """Deja el Sieve de clasificacion en la cuenta. Idempotente."""
    existentes = jmap("SieveScript/get", {"accountId": account_id},
                      using=USING_SIEVE)
    for script in existentes.get("list") or []:
        if (script.get("name") or "") == SIEVE_NOMBRE:
            return False
    blob = subir_blob(account_id, SIEVE)
    if not blob:
        return False
    resultado = jmap("SieveScript/set", {
        "accountId": account_id,
        "create": {"n1": {"name": SIEVE_NOMBRE, "blobId": blob,
                          "isActive": True}},
    }, using=USING_SIEVE)
    return fallo(resultado, "notCreated") is None


# --- modelos ----------------------------------------------------------------

class DominioIn(BaseModel):
    nombre: str
    cf_token: str | None = None
    cf_zona: str | None = None


class CuentaIn(BaseModel):
    correo: str
    # La contrasena la elige siempre quien llama: la API no inventa claves.
    password: str
    cuota_mb: int | None = None


class CuentaPatch(BaseModel):
    cuota_mb: int | None = None
    password: str | None = None


class AliasIn(BaseModel):
    alias: str
    destino: str


# --- dominios ---------------------------------------------------------------

@app.post("/v1/dominios", dependencies=[Depends(auth)])
def crear_dominio(datos: DominioIn):
    if datos.nombre in dominios():
        raise HTTPException(409, "El dominio ya existe")
    resultado = jmap("x:Domain/set", {"create": {"d1": {
        "name": datos.nombre,
        "enable": True,
        "dkimManagement": {"@type": "Automatic"},
        "dnsManagement": {"@type": "Manual"},
        "certificateManagement": {"@type": "Manual"},
    }}})
    error = fallo(resultado, "notCreated")
    if error:
        raise HTTPException(400, error)
    creado = (resultado.get("created") or {}).get("d1") or {}
    dominio_id = creado.get("id")

    # Publicacion DNS: si no viene cf_token se devuelve la lista para hacer a mano.
    pendientes = registros_dns(datos.nombre, dominio_id)
    salida = {
        "dominio": datos.nombre,
        "id": dominio_id,
        "dkim": "automatico",
        "registros": [
            {
                "name": r["name"],
                "type": r["type"],
                "value": r["content"],
                "ttl": r["ttl"],
                "priority": int(r["content"].split()[0]) if r["type"] == "MX" else None,
                "nota": _nota_registro(r),
            }
            for r in pendientes
        ],
    }

    if datos.cf_token:
        zona = datos.cf_zona
        if not zona:
            zona = cf_zona_id(datos.cf_token, datos.nombre)
            if zona is None:
                raise HTTPException(400, "Cloudflare no encontro la zona %s"
                                    % datos.nombre)
        resultado_cf, pendientes_cf, fallo_cf = publicar_cf(
            datos.cf_token, zona, datos.nombre, dominio_id,
        )
        if fallo_cf:
            raise HTTPException(400, detail={
                "error": fallo_cf,
                "registros": pendientes_cf,
                "cf_zona": zona,
            })
        salida["cf_zona"] = zona
        salida["cf_publicado"] = resultado_cf
    return salida


@app.delete("/v1/dominios/{nombre}", dependencies=[Depends(auth)])
def borrar_dominio(nombre: str):
    identificador = exigir_dominio(nombre)
    resultado = jmap("x:Domain/set", {"destroy": [identificador]})
    error = fallo(resultado, "notDestroyed")
    if error:
        raise HTTPException(400, error)
    return {"dominio": nombre, "eliminado": True}


# --- cuentas ----------------------------------------------------------------

@app.post("/v1/cuentas", dependencies=[Depends(auth)])
def crear_cuenta(datos: CuentaIn):
    if "@" not in datos.correo:
        raise HTTPException(400, "El correo debe ser usuario@dominio")
    local, _, dominio = datos.correo.partition("@")
    dominio_id = exigir_dominio(dominio)
    if datos.correo in cuentas():
        raise HTTPException(409, "La cuenta ya existe")
    clave = validar_password(datos.password)
    objeto = {
        "@type": "User",
        "name": local,
        "domainId": dominio_id,
        # emailAddress NO se envia: lo calcula el servidor a partir de name y
        # domainId, y mandarlo da "Cannot modify server set property".
        # El nombre visible es el propio correo, no un alias inventado.
        "description": datos.correo,
        "roles": {"@type": "User"},
        "permissions": {"@type": "Inherit"},
        # Sin credentialId: lo asigna el servidor y enviarlo da
        # "Cannot modify server set property".
        "credentials": {"0": {"@type": "Password", "secret": clave}},
    }
    if datos.cuota_mb is not None:
        objeto["quotas"] = {"maxDiskQuota": int(datos.cuota_mb) * 1024 * 1024}
    resultado = jmap("x:Account/set", {"create": {"a1": objeto}})
    error = fallo(resultado, "notCreated")
    if error:
        raise fallo_credencial(error)
    creada = (resultado.get("created") or {}).get("a1") or {}
    identificador = creada.get("id")
    sieve = aplicar_sieve(identificador) if identificador else False
    return {"cuenta": datos.correo, "id": identificador,
            "cuota_mb": datos.cuota_mb, "sieve_aplicado": sieve}


@app.patch("/v1/cuentas/{correo}", dependencies=[Depends(auth)])
def modificar_cuenta(correo: str, datos: CuentaPatch):
    cuenta = exigir_cuenta(correo)
    cambios = {}
    if datos.cuota_mb is not None:
        if datos.cuota_mb <= 0:
            cambios["quotas"] = {}
        else:
            cambios["quotas"] = {"maxDiskQuota": int(datos.cuota_mb) * 1024 * 1024}
    if datos.password is not None:
        cambios["credentials"] = {"0": {
            "@type": "Password",
            "secret": validar_password(datos.password)}}
    if not cambios:
        raise HTTPException(400, "Nada que cambiar: envia cuota_mb o password")
    resultado = jmap("x:Account/set", {"update": {cuenta["id"]: cambios}})
    error = fallo(resultado, "notUpdated")
    if error:
        raise fallo_credencial(error)
    return {"cuenta": correo, "actualizado": True}


@app.delete("/v1/cuentas/{correo}", dependencies=[Depends(auth)])
def borrar_cuenta(correo: str):
    cuenta = exigir_cuenta(correo)
    resultado = jmap("x:Account/set", {"destroy": [cuenta["id"]]})
    error = fallo(resultado, "notDestroyed")
    if error:
        raise HTTPException(400, error)
    return {"cuenta": correo, "eliminada": True}


@app.get("/v1/cuentas", dependencies=[Depends(auth)])
def listar_cuentas(dominio: str | None = None):
    salida = []
    for correo, cuenta in cuentas().items():
        if dominio and not correo.endswith("@" + dominio):
            continue
        cuota = (cuenta.get("quotas") or {}).get("maxDiskQuota")
        salida.append({
            "correo": correo,
            "id": cuenta.get("id"),
            "cuota_mb": int(cuota / 1024 / 1024) if cuota else None,
            "uso_mb": int((cuenta.get("usedDiskQuota") or 0) / 1024 / 1024),
            "rol": (cuenta.get("roles") or {}).get("@type"),
        })
    return {"total": len(salida), "cuentas": salida}


# --- alias ------------------------------------------------------------------

@app.post("/v1/alias", dependencies=[Depends(auth)])
def crear_alias(datos: AliasIn):
    if "@" not in datos.alias:
        raise HTTPException(400, "El alias debe ser usuario@dominio")
    local, _, dominio = datos.alias.partition("@")
    dominio_id = exigir_dominio(dominio)
    cuenta = exigir_cuenta(datos.destino)
    actuales = dict(cuenta.get("aliases") or {})
    for alias in actuales.values():
        if (alias.get("name") == local
                and alias.get("domainId") == dominio_id):
            raise HTTPException(409, "El alias ya existe en esa cuenta")
    actuales[str(len(actuales))] = {
        "enable": True, "name": local, "domainId": dominio_id,
        "description": None,
    }
    resultado = jmap("x:Account/set",
                     {"update": {cuenta["id"]: {"aliases": actuales}}})
    error = fallo(resultado, "notUpdated")
    if error:
        raise HTTPException(400, error)
    return {"alias": datos.alias, "destino": datos.destino}


@app.delete("/v1/alias/{alias}", dependencies=[Depends(auth)])
def borrar_alias(alias: str):
    if "@" not in alias:
        raise HTTPException(400, "El alias debe ser usuario@dominio")
    local, _, dominio = alias.partition("@")
    mapa = dominios()
    dominio_id = mapa.get(dominio)
    if not dominio_id:
        raise HTTPException(404, "El dominio %s no existe" % dominio)
    for correo, cuenta in cuentas().items():
        actuales = dict(cuenta.get("aliases") or {})
        for clave, valor in list(actuales.items()):
            if (valor.get("name") == local
                    and valor.get("domainId") == dominio_id):
                del actuales[clave]
                resultado = jmap("x:Account/set",
                                 {"update": {cuenta["id"]: {"aliases": actuales}}})
                error = fallo(resultado, "notUpdated")
                if error:
                    raise HTTPException(400, error)
                return {"alias": alias, "quitado_de": correo}
    raise HTTPException(404, "El alias no existe")


@app.get("/v1/salud")
def salud():
    """Sin token: solo dice si el proceso vive. No expone datos."""
    return {"ok": True}

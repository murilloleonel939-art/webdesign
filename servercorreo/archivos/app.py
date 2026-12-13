"""Archivos del buzon, alojados en Backblaze B2.

Cada buzon del servidor de correo entra con SU contrasena (se valida contra el
IMAP interno de Stalwart) y ve unicamente `/usuarios/<su correo>/` dentro del
bucket. Nada se guarda en el servidor: ni un byte.

Por que existe: la zona de archivos del webmail (Bulwark) guarda en el blob
store de Stalwart, que ademas comparte almacen con el correo. Esta app se
aniade como aplicacion de la barra lateral del webmail y habla directamente
con B2.

Variables:
    B2_FILES_KEY_ID, B2_FILES_APP_KEY, B2_BUCKET (opcional)
    SESSION_SECRET       secreto para firmar la cookie de sesion
    STALWART_IMAP_HOST   host interno (def stalwart)
    STALWART_IMAP_PORT   puerto (def 993)
    QUOTA_BYTES          cuota por buzon (def 5 GB)
    SESION_HORAS         duracion de la sesion (def 12)
"""

import imaplib
import json
import os
import secrets
import ssl
import time
import urllib.parse
import hashlib

from fastapi import Cookie, FastAPI, HTTPException, Request, Response
from fastapi.responses import (HTMLResponse, RedirectResponse,
                               Response as RawResponse)
from pydantic import BaseModel

from b2_cliente import ErrorCredenciales, ErrorB2, desde_entorno
from logica import (RutaInvalida, cabe, firmar_dato, firmar_sesion,
                    formato_bytes, nombre_archivo_valido, normalizar_correo,
                    raiz_de, resolver_ruta, uso_de, verificar_dato,
                    verificar_sesion)

SECRETO = os.environ.get("SESSION_SECRET", "")
PUBLICO = (os.environ.get("PUBLIC_URL", "") or "").rstrip("/")
# Proveedor OIDC (Stalwart). Con esto configurado no se pide contrasena: el
# buzon se identifica con el mismo inicio de sesion del servidor de correo.
OIDC_ISSUER = (os.environ.get("OIDC_ISSUER", "") or "").rstrip("/")
OIDC_CLIENT_ID = os.environ.get("OIDC_CLIENT_ID", "")
OIDC_CLIENT_SECRET = os.environ.get("OIDC_CLIENT_SECRET", "")
OIDC_LISTO = bool(OIDC_ISSUER and OIDC_CLIENT_ID and OIDC_CLIENT_SECRET
                  and PUBLICO)
# Webmail interno: sirve para saber quien es el usuario sin pedirle nada. La
# app vive bajo el dominio del webmail, asi que el navegador le envia su misma
# cookie de sesion; se reenvia a este endpoint y el webmail confirma la
# identidad. Sin redirecciones y sin contrasena.
WEBMAIL_INTERNO = (os.environ.get("WEBMAIL_INTERNO", "http://webmail:3000")
                   or "").rstrip("/")
IMAP_HOST = os.environ.get("STALWART_IMAP_HOST", "stalwart")
IMAP_PUERTO = int(os.environ.get("STALWART_IMAP_PORT", "993"))
QUOTA = int(os.environ.get("QUOTA_BYTES", str(5 * 1024 ** 3)))
SESION_HORAS = int(os.environ.get("SESION_HORAS", "12"))
COOKIE = "archivos"

app = FastAPI(title="Archivos del buzon", version="1.0")

# La app se abre dentro del webmail (iframe), asi que solo ese origen puede
# incrustarla. Sin esta cabecera, cualquiera podria meterla en su pagina.
ORIGEN_WEBMAIL = os.environ.get("ORIGEN_WEBMAIL",
                                "https://webmail.zottaweb.site")


@app.middleware("http")
async def cabeceras_de_incrustacion(peticion, siguiente):
    respuesta = await siguiente(peticion)
    respuesta.headers["Content-Security-Policy"] = (
        "frame-ancestors %s" % ORIGEN_WEBMAIL)
    return respuesta


# Puerto por defecto de cada esquema: escrito o no, es el mismo.
PUERTOS_POR_DEFECTO = {"https": 443, "http": 80}
# Esquemas que puede traer un Origin legitimo: no hay mas.
ESQUEMAS_WEB = ("http", "https")
# El servicio publico es solo HTTPS detras de Traefik: cuando el Host llega sin
# puerto, el unico Origin que puede pasar es el de ese esquema y ese puerto.
PUERTO_PUBLICO = 443


def _origen(valor):
    """(host, esquema, puerto efectivo) de un Origin, o None si no se lee.

    El puerto que venga escrito manda. Si no viene, sale del esquema del propio
    Origin (https 443, http 80): no se colapsan 80 y 443 en un mismo valor,
    porque `https://x:80` y `https://x` son origenes distintos.

    Solo http y https: cualquier otro esquema (ftp, file, data...) no es un
    origen de este servicio y se rechaza aqui, para que no pueda colarse con el
    host y el puerto de la app y saltarse la comparacion de mismo_origen().
    """
    try:
        partes = urllib.parse.urlsplit(valor)
        puerto = partes.port
    except ValueError:
        return None
    esquema = (partes.scheme or "").lower()
    if esquema not in ESQUEMAS_WEB:
        return None
    if puerto is None:
        puerto = PUERTOS_POR_DEFECTO.get(esquema)
        if puerto is None:
            return None
    host = partes.hostname
    if not host:
        return None
    return host.lower(), esquema, puerto


def _host_peticion(valor):
    """(host, puerto explicito o None) de la cabecera Host, o None si no se lee."""
    try:
        partes = urllib.parse.urlsplit("//" + (valor or ""))
        puerto = partes.port
    except ValueError:
        return None
    host = partes.hostname
    if not host:
        return None
    return host.lower(), puerto


def mismo_origen(peticion):
    """True si la cabecera Origin, cuando viene, es la de esta misma app.

    El navegador manda Origin en todo POST y DELETE, asi que una peticion
    inducida desde otro sitio se ve aqui antes de tocar nada. Si no hay Origin
    (clientes que no son navegadores) no hay nada que comparar y se deja pasar.
    Se comparan host Y puerto efectivo del Origin: el esquema se deja fuera
    porque detras del proxy cambia, pero el puerto distingue un origen de otro
    aunque el hostname sea el mismo (https://files.zottaweb.site:8443 no es esta
    app, y https://files.zottaweb.site:80 tampoco: es HTTP sobre el puerto 80).
    """
    origen = peticion.headers.get("origin")
    if origen is None:
        return True
    de_origen = _origen(origen)
    de_peticion = _host_peticion(peticion.headers.get("host"))
    if not de_origen or not de_peticion:
        return False
    host_origen, esquema_origen, puerto_origen = de_origen
    host_peticion, puerto_peticion = de_peticion
    if host_origen != host_peticion:
        return False
    if puerto_peticion is None:
        # El proxy no anade puerto al Host: solo encaja el HTTPS publico.
        return esquema_origen == "https" and puerto_origen == PUERTO_PUBLICO
    return puerto_origen == puerto_peticion


def exigir_mismo_origen(peticion):
    """Corta con 403 un POST o DELETE que no venga de nuestro propio origen."""
    if not mismo_origen(peticion):
        raise HTTPException(403, "origen no permitido")


def nuevo_b2():
    """Cliente de B2 con las credenciales del entorno (sin valores por defecto)."""
    try:
        return desde_entorno()
    except ErrorCredenciales as exc:
        raise HTTPException(503, "B2 sin configurar: %s" % exc)


_b2 = None


def cliente():
    """Cliente de B2, construido al vuelo si aun no estaba configurado."""
    global _b2
    if _b2 is None:
        _b2 = nuevo_b2()
    return _b2

# Cache de uso por usuario: listar recursivo es caro.
_uso = {}
USO_TTL = 60


def validar_credenciales(correo, password):
    """True si el buzon existe y la contrasena es suya.

    Se valida por IMAP contra Stalwart, en la red interna. Es la misma
    credencial del correo: no hay una segunda contrasena que mantener.
    """
    contexto = ssl.create_default_context()
    contexto.check_hostname = False
    contexto.verify_mode = ssl.CERT_NONE
    try:
        cliente = imaplib.IMAP4_SSL(IMAP_HOST, IMAP_PUERTO,
                                   ssl_context=contexto, timeout=15)
    except Exception:
        return False
    try:
        cliente.login(correo, password)
        return True
    except Exception:
        return False
    finally:
        try:
            cliente.logout()
        except Exception:
            pass


def correo_del_webmail(peticion):
    """Correo del buzon segun la sesion del webmail, o None.

    Se reenvia la cookie del navegador al endpoint interno del webmail. La
    identidad la dicta el webmail, no el cliente: no se puede falsificar
    pidiendo otro correo.
    """
    if not WEBMAIL_INTERNO:
        return None
    cookies = peticion.headers.get("cookie") or ""
    if not cookies:
        return None
    peticion_interna = urllib.request.Request(
        WEBMAIL_INTERNO + "/api/auth/session",
        headers={"Cookie": cookies, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(peticion_interna, timeout=8) as r:
            datos = json.loads(r.read().decode() or "{}")
    except Exception:
        return None
    for clave in ("email", "username", "user", "account"):
        valor = datos.get(clave)
        if isinstance(valor, str) and normalizar_correo(valor):
            return normalizar_correo(valor)
    for lista in ("accounts", "identities"):
        for item in datos.get(lista) or []:
            if isinstance(item, dict):
                for clave in ("email", "username", "address"):
                    valor = item.get(clave)
                    if isinstance(valor, str) and normalizar_correo(valor):
                        return normalizar_correo(valor)
    return None


def correo_de_sesion(sesion):
    if not SECRETO:
        raise HTTPException(500, "SESSION_SECRET no configurado")
    correo = verificar_sesion(SECRETO, sesion, time.time())
    if correo is None:
        raise HTTPException(401, "sesion no valida")
    return correo


def correo_actual(peticion, sesion):
    """Quien es el usuario: cookie propia o, si no, la sesion del webmail."""
    try:
        if sesion:
            return correo_de_sesion(sesion)
    except HTTPException:
        pass
    correo = correo_del_webmail(peticion)
    if correo:
        return correo
    raise HTTPException(401, "sesion no valida")


def uso_cacheado(correo):
    """Uso medido, cacheado 60 s. None si no se pudo medir.

    Devolver None (y no 0) es a proposito: si el almacen no responde, no sabemos
    cuanto ocupa la carpeta y no se puede autorizar una subida a ciegas.
    """
    ahora = time.time()
    guardado = _uso.get(correo)
    if guardado and ahora - guardado[1] < USO_TTL:
        return guardado[0]
    try:
        entradas = cliente().listar_recursivo(raiz_de(correo))
        usado = uso_de(entradas)
    except ErrorB2:
        return None
    _uso[correo] = (usado, ahora)
    return usado


class Alta(BaseModel):
    correo: str
    password: str


@app.get("/salud")
def salud():
    return {"ok": True}


def _b64(datos):
    import base64
    return base64.urlsafe_b64encode(datos).decode().rstrip("=")


@app.get("/entrar")
def entrar():
    """Manda al proveedor OIDC sin pedir contrasena a la app."""
    if not OIDC_LISTO:
        return RedirectResponse("/", status_code=302)
    estado = _b64(secrets.token_bytes(16))
    verificador = _b64(secrets.token_bytes(32))
    reto = _b64(hashlib.sha256(verificador.encode()).digest())
    # El verificador viaja en una cookie firmada: es lo que cierra el PKCE.
    valor = firmar_dato(SECRETO, estado + "|" + verificador, time.time() + 600)
    url = OIDC_ISSUER + "/login?" + urllib.parse.urlencode({
        "client_id": OIDC_CLIENT_ID,
        "redirect_uri": PUBLICO + "/sso/callback",
        "response_type": "code",
        "scope": "openid",
        "state": estado,
        "code_challenge": reto,
        "code_challenge_method": "S256",
    })
    respuesta = RedirectResponse(url, status_code=302)
    respuesta.set_cookie("sso", valor, max_age=600, httponly=True,
                         samesite="lax", secure=True, path="/")
    return respuesta


def _identidad(access_token):
    """Correo del buzon a partir del token, o None.

    Se prueban las dos fuentes del proveedor: userinfo (si expone el correo) y
    la sesion JMAP, que siempre trae `username`.
    """
    for url, campo in ((OIDC_ISSUER + "/auth/userinfo", "userinfo"),
                       (OIDC_ISSUER + "/jmap/session", "sesion")):
        peticion = urllib.request.Request(
            url, headers={"Authorization": "Bearer " + access_token,
                          "Accept": "application/json"})
        try:
            with urllib.request.urlopen(peticion, timeout=20) as r:
                datos = json.loads(r.read().decode() or "{}")
        except Exception:
            continue
        for clave in ("email", "preferred_username", "username", "sub"):
            valor = datos.get(clave)
            if isinstance(valor, str) and normalizar_correo(valor):
                return normalizar_correo(valor)
        if campo == "sesion":
            for cuenta in datos.get("accounts") or {}:
                if normalizar_correo(cuenta):
                    return normalizar_correo(cuenta)
    return None


@app.get("/sso/callback")
def sso_callback(code: str = "", state: str = "", error: str = "",
                 sesion: str | None = Cookie(default=None, alias="sso")):
    """Vuelve del proveedor, canjea el codigo y abre sesion."""
    if error or not code:
        return HTMLResponse("<p>El proveedor devolvio: %s</p>" % (error or "sin codigo"),
                            status_code=400)
    datos = verificar_dato(SECRETO, sesion, time.time()) if sesion else None
    if not datos or "|" not in datos:
        return HTMLResponse("<p>La sesion de acceso caduco. Vuelve a entrar.</p>",
                            status_code=400)
    guardado, _, verificador = datos.partition("|")
    if guardado != state:
        return HTMLResponse("<p>Estado de seguridad invalido.</p>", status_code=400)
    cuerpo = urllib.parse.urlencode({
        "grant_type": "authorization_code", "code": code,
        "redirect_uri": PUBLICO + "/sso/callback",
        "client_id": OIDC_CLIENT_ID, "client_secret": OIDC_CLIENT_SECRET,
        "code_verifier": verificador,
    }).encode()
    peticion = urllib.request.Request(
        OIDC_ISSUER + "/auth/token", data=cuerpo,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST")
    try:
        with urllib.request.urlopen(peticion, timeout=30) as r:
            tokens = json.loads(r.read().decode() or "{}")
    except Exception as exc:
        return HTMLResponse("<p>No se pudo canjear el codigo: %s</p>" % exc,
                            status_code=400)
    correo = _identidad(tokens.get("access_token") or "")
    if correo is None:
        return HTMLResponse("<p>El proveedor no devolvio el correo del buzon.</p>",
                            status_code=400)
    expira = time.time() + SESION_HORAS * 3600
    respuesta = RedirectResponse("/", status_code=302)
    respuesta.set_cookie(COOKIE, firmar_sesion(SECRETO, correo, expira),
                         max_age=SESION_HORAS * 3600, httponly=True,
                         samesite="lax", secure=True, path="/")
    respuesta.delete_cookie("sso", path="/")
    return respuesta


@app.post("/login")
def login(datos: Alta, respuesta: Response):
    correo = normalizar_correo(datos.correo)
    if correo is None:
        raise HTTPException(400, "correo invalido")
    if not validar_credenciales(correo, datos.password):
        raise HTTPException(401, "correo o contrasena incorrectos")
    expira = time.time() + SESION_HORAS * 3600
    respuesta.set_cookie(COOKIE, firmar_sesion(SECRETO, correo, expira),
                         max_age=SESION_HORAS * 3600, httponly=True,
                         # lax + secure: el iframe del webmail esta en el mismo
                         # sitio (zottaweb.site), asi que la cookie sigue
                         # viajando y deja de acompanar a los POST de terceros.
                         samesite="lax", secure=True, path="/")
    return {"correo": correo, "expira": int(expira)}


@app.post("/logout")
def logout(respuesta: Response):
    respuesta.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@app.get("/archivos")
def archivos(request: Request, ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_actual(request, sesion)
    raiz = raiz_de(correo)
    try:
        destino = resolver_ruta(raiz, ruta)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    try:
        entradas = cliente().listar(destino)
    except ErrorB2 as exc:
        raise HTTPException(502, exc.mensaje)
    salida = []
    for entrada in entradas:
        # El nombre en B2 ya es la ruta completa, sin barra delante. Si algo no
        # cuelga de la raiz del buzon, no se muestra: no es suyo.
        completo = "/" + str(entrada.get("nombre") or "").rstrip("/").lstrip("/")
        if not completo.startswith(raiz + "/"):
            continue
        nombre = completo.rsplit("/", 1)[-1]
        relativa = completo[len(raiz) + 1:]
        salida.append({
            "nombre": nombre,
            "ruta": relativa,
            "carpeta": bool(entrada.get("carpeta")),
            "tamano": entrada.get("tamano") or 0,
            "modificado": entrada.get("modificado"),
        })
    salida.sort(key=lambda x: (not x["carpeta"], (x["nombre"] or "").lower()))
    return {"ruta": destino[len(raiz):].lstrip("/"), "entradas": salida}


@app.post("/subir")
async def subir(request: Request, ruta: str = "", nombre: str = "",
                sesion: str | None = Cookie(default=None, alias=COOKIE)):
    exigir_mismo_origen(request)
    correo = correo_actual(request, sesion)
    raiz = raiz_de(correo)
    if not nombre_archivo_valido(nombre):
        raise HTTPException(400, "nombre de archivo no valido")
    try:
        carpeta = resolver_ruta(raiz, ruta)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    datos = await request.body()
    usado = uso_cacheado(correo)
    # Si el dato viene de cache y va holgado, sirve; si esta cerca del limite o
    # no se pudo medir, se mide otra vez antes de aceptar nada.
    if usado is None or usado + len(datos) > QUOTA * 0.9:
        try:
            usado = uso_de(cliente().listar_recursivo(raiz_de(correo)))
            _uso[correo] = (usado, time.time())
        except ErrorB2:
            raise HTTPException(503, "no se pudo verificar la cuota; "
                                     "la subida se rechaza por seguridad")
    if not cabe(usado, len(datos), QUOTA):
        raise HTTPException(413, "cuota completa: %s de %s usados, el archivo "
                                 "ocupa %s"
                            % (formato_bytes(usado), formato_bytes(QUOTA),
                               formato_bytes(len(datos))))
    try:
        cliente().asegurar_carpeta(carpeta)
        cliente().subir(carpeta + "/" + nombre, datos)
    except ErrorB2 as exc:
        raise HTTPException(502, exc.mensaje)
    _uso.pop(correo, None)
    return {"subido": nombre, "bytes": len(datos)}


@app.get("/descargar")
def descargar(request: Request, ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_actual(request, sesion)
    try:
        destino = resolver_ruta(raiz_de(correo), ruta)
        datos = cliente().descargar(destino)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    except ErrorB2 as exc:
        raise HTTPException(502, exc.mensaje)
    nombre = destino.rsplit("/", 1)[-1]
    return RawResponse(datos, media_type="application/octet-stream",
                       headers={"Content-Disposition":
                                'attachment; filename="%s"' % nombre})


@app.delete("/borrar")
def borrar(request: Request, ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    exigir_mismo_origen(request)
    correo = correo_actual(request, sesion)
    try:
        destino = resolver_ruta(raiz_de(correo), ruta)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    if destino == raiz_de(correo):
        raise HTTPException(400, "no se borra la raiz del buzon")
    try:
        cliente().borrar(destino)
    except ErrorB2 as exc:
        raise HTTPException(502, exc.mensaje)
    _uso.pop(correo, None)
    return {"borrado": True}


@app.post("/carpeta")
def carpeta(request: Request, ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    exigir_mismo_origen(request)
    correo = correo_actual(request, sesion)
    try:
        destino = resolver_ruta(raiz_de(correo), ruta)
        cliente().asegurar_carpeta(destino)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    except ErrorB2 as exc:
        raise HTTPException(502, exc.mensaje)
    return {"creada": True}


@app.get("/uso")
def uso(request: Request, sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_actual(request, sesion)
    usado = uso_cacheado(correo)
    if usado is None:
        raise HTTPException(503, "no se pudo medir el uso del almacenamiento")
    return {"correo": correo, "usado": usado, "cuota": QUOTA,
            "usado_texto": formato_bytes(usado),
            "cuota_texto": formato_bytes(QUOTA),
            "porcentaje": round(100.0 * usado / QUOTA, 1) if QUOTA else 0.0}


@app.get("/", response_class=HTMLResponse)
def indice():
    return HTMLResponse(PAGINA.replace("__OIDC__", "true" if OIDC_LISTO else "false"))


# Interfaz minima en una sola pagina, sin build ni dependencias de frontend.
PAGINA = """<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<title>Archivos</title>
<script>
// La app vive en "/apps/archivos" y tambien en "/apps/archivos/". Con la URL
// sin barra final, las rutas relativas se resuelven contra "/apps/" y todas
// las peticiones (subir, borrar, listar) acabarian en el webmail. La base se
// fija al directorio actual, con barra final siempre, antes de cualquier
// peticion.
(function(){var p=location.pathname;
if(p.charAt(p.length-1)!=="/"){p+="/";}
document.write('<base href="'+p.replace(/"/g,"")+'">');})();
</script>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
 /* Tokens shadcn (los que usa 21st y los que usa el propio webmail):
    superficies planas, borde de 1 px, radio medio, sombra casi nula.
    El color no decora: solo marca accion primaria y estado. */
 :root{
   --background:#f5f6f8; --card:#ffffff; --foreground:#0b0c0e;
   --muted:#71717a; --muted-bg:#f4f4f5; --border:#e6e7eb;
   --primary:#2563eb; --primary-hover:#1d4ed8; --danger:#dc2626;
   --radius:12px; --radius-sm:8px;
   --shadow:0 1px 2px rgba(16,24,40,.05), 0 1px 3px rgba(16,24,40,.06);
 }
 *{box-sizing:border-box}
 html,body{margin:0;background:var(--background);color:var(--foreground);
   font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
   -webkit-font-smoothing:antialiased}
 .cifras{font-variant-numeric:tabular-nums}
 .envoltura{padding:20px;max-width:1200px;margin:0 auto}
 .tarjeta{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);
   box-shadow:var(--shadow);overflow:hidden}
 .cabecera{display:flex;align-items:center;gap:14px;padding:16px 20px;
   border-bottom:1px solid var(--border);flex-wrap:wrap}
 .titulo{font-size:15px;font-weight:600;letter-spacing:-.01em}
 .cuenta{font-size:12.5px;color:var(--muted)}
 .cuota{margin-left:auto;display:flex;align-items:center;gap:10px}
 .cuota .cifra{font-size:12.5px;color:var(--muted)}
 .cuota .cifra b{color:var(--foreground);font-weight:600}
 .pista{width:96px;height:6px;border-radius:999px;background:var(--muted-bg);overflow:hidden}
 .pista i{display:block;height:100%;background:var(--primary);border-radius:999px;width:0}
 .barra{display:flex;align-items:center;gap:12px;padding:12px 20px;border-bottom:1px solid var(--border);
   flex-wrap:wrap}
 .miga{font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .miga a{color:var(--muted);text-decoration:none}
 .miga a:hover{color:var(--foreground)}
 .miga b{color:var(--foreground);font-weight:500}
 .acciones-barra{margin-left:auto;display:flex;gap:8px;align-items:center}
 .boton{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;
   font:inherit;font-size:13px;font-weight:500;border:1px solid var(--border);
   background:var(--card);color:var(--foreground);border-radius:var(--radius-sm);
   cursor:pointer;transition:background .12s ease,border-color .12s ease;white-space:nowrap}
 .boton:hover{background:var(--muted-bg)}
 .boton.primario{background:var(--primary);border-color:var(--primary);color:#fff}
 .boton.primario:hover{background:var(--primary-hover);border-color:var(--primary-hover)}
 .boton.plano{border-color:transparent;background:transparent;color:var(--muted)}
 .boton.plano:hover{background:var(--muted-bg);color:var(--foreground)}
 .boton:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid var(--primary);
   outline-offset:2px}
 table{width:100%;border-collapse:collapse;table-layout:fixed}
 thead th{font-size:11.5px;font-weight:500;color:var(--muted);text-align:left;
   padding:9px 20px;border-bottom:1px solid var(--border);background:var(--card)}
 th:first-child,td:first-child{width:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 th.num,td.num{width:120px;text-align:right;white-space:nowrap}
 td{padding:11px 20px;border-bottom:1px solid var(--border);vertical-align:middle}
 tbody tr:last-child td{border-bottom:0}
 tbody tr:hover{background:#fafafb}
 .fila-nombre{display:flex;align-items:center;gap:10px;min-width:0}
 .icono{flex:0 0 auto;width:28px;height:28px;border-radius:7px;background:var(--muted-bg);
   display:flex;align-items:center;justify-content:center;color:var(--muted)}
 .icono svg{width:15px;height:15px}
 .icono.carpeta{background:#eff4ff;color:#2563eb}
 .nombre{color:var(--foreground);text-decoration:none;font-size:13.5px;
   overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .nombre:hover{text-decoration:underline;text-underline-offset:2px}
 th.acciones,td.acciones{width:96px;white-space:nowrap;text-align:right}
 button.ico{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;
   border:0;background:none;border-radius:7px;color:var(--muted);cursor:pointer;opacity:.7;
   transition:opacity .12s,color .12s,background .12s;vertical-align:middle}
 button.ico svg{width:16px;height:16px}
 tr:hover button.ico{opacity:1}
 button.ico:hover{background:var(--muted-bg);color:var(--foreground)}
 button.ico.peligro{color:var(--danger);background:#fef2f2;opacity:1}
 .zona{margin:16px 20px 20px;border:1.5px dashed var(--border);border-radius:var(--radius);
   padding:38px 20px;text-align:center;color:var(--muted);background:#fcfcfd}
 .zona.activa{border-color:var(--primary);background:#f5f8ff}
 .zona p{margin:8px 0 0;font-size:13px}
 .zona .grande{color:var(--foreground);font-size:14px;font-weight:500;margin:0}
 .estado{margin:0;padding:10px 20px;font-size:12.5px;color:var(--danger);
   border-top:1px solid var(--border);background:#fff5f5}
 #login{max-width:360px;margin:10vh auto;background:var(--card);border:1px solid var(--border);
   border-radius:var(--radius);box-shadow:var(--shadow);padding:26px}
 #login h2{font-size:16px;margin:0 0 4px;font-weight:600;letter-spacing:-.01em}
 #login .ayuda{font-size:13px;color:var(--muted);margin:0 0 18px}
 #login input{width:100%;height:36px;padding:0 11px;border:1px solid var(--border);
   background:var(--card);font:inherit;font-size:13.5px;margin-bottom:10px;border-radius:var(--radius-sm)}
 #login input:focus{border-color:var(--primary);outline:none;box-shadow:0 0 0 3px #2563eb1a}
 #login .boton{width:100%;justify-content:center;height:36px}
 #login .aviso{font-size:12.5px;color:var(--muted);margin:12px 0 0}
 .oculto{display:none!important}
</style></head><body>
<div class="envoltura">
  <div class="tarjeta">

    <div class="cabecera">
      <span class="titulo">Archivos</span>
      <span class="cuenta" id="cuenta"></span>
      <div class="cuota" id="bloque-cuota" hidden>
        <span class="cifra"><b id="usado">—</b> de <span id="total">5 GB</span></span>
        <span class="pista"><i id="relleno"></i></span>
      </div>
    </div>

    <div id="login" class="oculto" style="margin:0;border:0;box-shadow:none;max-width:none">
      <h2>Entrar</h2>
      <p class="ayuda">Usa tu cuenta del correo.</p>
      <button class="boton primario" id="sso" hidden>Entrar con mi cuenta de correo</button>
      <p class="aviso" id="aviso" hidden>Se abre el acceso del servidor de correo.</p>
      <form id="form">
        <input name="correo" type="email" placeholder="tu@correo.com" autocomplete="username" required>
        <input name="password" type="password" placeholder="Contraseña" autocomplete="current-password" required>
        <button class="boton primario" type="submit">Entrar</button>
      </form>
      <p class="estado oculto" id="error" style="border:0;padding:8px 0 0;background:none"></p>
    </div>

    <div id="app" class="oculto">
      <div class="barra">
        <nav class="miga" id="miga"></nav>
        <div class="acciones-barra">
          <label class="boton primario">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            Subir<input id="fichero" type="file" multiple hidden>
          </label>
          <button class="boton" id="nueva">Nueva carpeta</button>
          <button class="boton plano" id="salir">Salir</button>
        </div>
      </div>

      <table>
        <thead><tr><th>Nombre</th><th class="num">Tamaño</th><th class="num">Modificado</th><th class="acciones"></th></tr></thead>
        <tbody id="lista"></tbody>
      </table>

      <div class="zona" id="zona">
        <p class="grande">Arrastra archivos aquí</p>
        <p>o usa el botón Subir. Van directos a tu carpeta de archivos.</p>
      </div>

      <p class="estado oculto" id="estado"></p>
    </div>
  </div>
</div>

<script>
let ruta="";
const OIDC=__OIDC__;
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kb=n=>{if(n<1024)return n+" B";const u=["KB","MB","GB","TB"];let v=n/1024,i=0;
  while(v>=1024&&i<u.length-1){v/=1024;i++;}return v.toFixed(v<10?1:0)+" "+u[i];};
const ICONO_CARPETA='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
const ICONO_BAJAR='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>';
const ICONO_BORRAR='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M10 11v6M14 11v6"/></svg>';
const ICONO_ARCHIVO='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z"/><path d="M14 3v5h5"/></svg>';

function error(t){const e=$("estado");e.textContent=t;e.hidden=!t;}
async function api(url,opciones={}){
  const r=await fetch(url,opciones);
  if(r.status===401){mostrarLogin();return null;}
  if(!r.ok){error((await r.text()).slice(0,180));return null;}
  error("");return r;
}
function mostrarLogin(){
  $("login").classList.remove("oculto");$("app").classList.add("oculto");
  $("bloque-cuota").hidden=true;$("cuenta").textContent="";
  // Dentro del marco del webmail, el SSO por redireccion no sirve: la cookie
  // del proveedor es de terceros y el navegador la bloquea. Ahi se usa la
  // contrasena del buzon, que se valida contra el IMAP y deja sesion propia.
  const enMarco = window.self !== window.top;
  $("form").hidden = OIDC && !enMarco;
  $("sso").hidden = !OIDC || enMarco;
  $("aviso").hidden = !OIDC || enMarco;
  if(enMarco) $("aviso").textContent="";
}
function ocultarLogin(){$("login").classList.add("oculto");$("app").classList.remove("oculto");
  $("bloque-cuota").hidden=false;}
$("sso").onclick=()=>{location.href="entrar";};
$("form").onsubmit=async ev=>{
  ev.preventDefault();
  const d=new FormData(ev.target);
  const r=await fetch("login",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({correo:d.get("correo"),password:d.get("password")})});
  if(!r.ok){$("error").hidden=false;
    $("error").textContent=r.status===401?"Correo o contraseña incorrectos":"No se pudo entrar";return;}
  const prueba=await fetch("uso");
  if(prueba.status===401){$("error").hidden=false;
    $("error").textContent="El navegador no guardó la sesión.";return;}
  ocultarLogin();pintar();
};
async function pintar(){
  const r=await api("archivos?ruta="+encodeURIComponent(ruta));
  if(!r)return;
  const d=await r.json();
  const tb=$("lista");tb.innerHTML="";
  const partes=(d.ruta||"").split("/").filter(Boolean);
  const miga=$("miga");miga.innerHTML='<a href="#" data-ir="">Mis archivos</a>';
  let acum="";
  partes.forEach(p=>{acum=acum?acum+"/"+p:p;
    miga.insertAdjacentHTML("beforeend",' / <a href="#" data-ir="'+esc(acum)+'">'+esc(p)+"</a>");});
  miga.querySelectorAll("[data-ir]").forEach(a=>a.onclick=e=>{e.preventDefault();ruta=a.dataset.ir;pintar();});

  $("zona").classList.toggle("oculto", d.entradas.length>0);
  for(const e of d.entradas){
    const tr=document.createElement("tr");
    tr.innerHTML=`<td><div class="fila-nombre">
        <span class="icono ${e.carpeta?"carpeta":""}">${e.carpeta?ICONO_CARPETA:ICONO_ARCHIVO}</span>
        ${e.carpeta?`<a href="#" class="nombre" data-abrir="${esc(e.ruta)}">${esc(e.nombre)}</a>`
                   :`<span class="nombre">${esc(e.nombre)}</span>`}</div></td>
      <td class="num cifras">${e.carpeta?"—":kb(e.tamano)}</td>
      <td class="num cifras">${esc((e.modificado||"").slice(0,10))}</td>
      <td class="acciones">${e.carpeta?"":
        `<button class="ico" data-bajar="${esc(e.ruta)}" title="Descargar" aria-label="Descargar">${ICONO_BAJAR}</button>`}
        <button class="ico" data-borrar="${esc(e.ruta)}" title="Borrar" aria-label="Borrar">${ICONO_BORRAR}</button></td>`;
    tb.appendChild(tr);
  }
  tb.querySelectorAll("[data-abrir]").forEach(a=>a.onclick=e=>{e.preventDefault();ruta=a.dataset.abrir;pintar();});
  tb.querySelectorAll("[data-bajar]").forEach(a=>a.onclick=e=>{e.preventDefault();bajar(a.dataset.bajar);});
  tb.querySelectorAll("[data-borrar]").forEach(b=>{
    b.dataset.confirmando="";
    b.onclick=async()=>{
      if(!b.dataset.confirmando){b.dataset.confirmando="1";
        b.classList.add("peligro");b.title="Confirmar borrado";b.setAttribute("aria-label","Confirmar borrado");
        setTimeout(()=>{b.dataset.confirmando="";b.title="Borrar";b.setAttribute("aria-label","Borrar");
          b.classList.remove("peligro");},4000);
        return;}
      b.disabled=true;await api("borrar?ruta="+encodeURIComponent(b.dataset.borrar),{method:"DELETE"});pintar();
    };
  });
  const u=await api("uso");
  if(u){const j=await u.json();
    $("cuenta").textContent=j.correo;
    $("usado").textContent=kb(j.usado);
    $("total").textContent=kb(j.cuota);
    $("relleno").style.width=Math.min(100,j.porcentaje)+"%";
  }
}
async function bajar(rutaArchivo){
  const r=await fetch("descargar?ruta="+encodeURIComponent(rutaArchivo));
  if(!r.ok){error("No se pudo descargar");return;}
  const blob=await r.blob();const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=rutaArchivo.split("/").pop();
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
$("fichero").onchange=async ev=>{
  for(const f of ev.target.files)
    await api("subir?ruta="+encodeURIComponent(ruta)+"&nombre="+encodeURIComponent(f.name),
      {method:"POST",body:f});
  ev.target.value="";pintar();
};
$("nueva").onclick=async()=>{
  const n=prompt("Nombre de la carpeta");if(!n)return;
  await api("carpeta?ruta="+encodeURIComponent(ruta?ruta+"/"+n:n),{method:"POST"});pintar();
};
$("salir").onclick=async()=>{await fetch("logout",{method:"POST"});mostrarLogin();};
document.addEventListener("dragover",e=>{e.preventDefault();$("zona").classList.add("activa");});
document.addEventListener("dragleave",()=>$("zona").classList.remove("activa"));
document.addEventListener("drop",async e=>{
  e.preventDefault();$("zona").classList.remove("activa");
  for(const f of e.dataTransfer.files)
    await api("subir?ruta="+encodeURIComponent(ruta)+"&nombre="+encodeURIComponent(f.name),
      {method:"POST",body:f});
  pintar();
});
async function arrancar(){
  try{
    const r=await fetch("archivos?ruta=");
    if(r.status===401){mostrarLogin();return;}
    ocultarLogin();pintar();
  }catch(e){mostrarLogin();}
}
arrancar();
</script></body></html>"""

"""Archivos del buzon, alojados en Dropbox.

Cada buzon del servidor de correo entra con SU contrasena (se valida contra el
IMAP interno de Stalwart) y ve unicamente `/usuarios/<su correo>/` dentro de la
app folder de Dropbox. Nada se guarda en el servidor: ni un byte.

Por que existe: la zona de archivos del webmail (Bulwark) guarda en el blob
store de Stalwart, que no soporta Dropbox y que ademas comparte almacen con el
correo. Esta app se aniade como aplicacion de la barra lateral del webmail y
habla directamente con Dropbox.

Variables:
    DROPBOX_APP_KEY, DROPBOX_APP_SECRET, DROPBOX_REFRESH_TOKEN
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

from dropbox_cliente import Dropbox, ErrorDropbox, canjear_codigo
from logica import (RutaInvalida, cabe, firmar_dato, firmar_sesion,
                    formato_bytes, nombre_archivo_valido, normalizar_correo,
                    raiz_de, resolver_ruta, uso_de, verificar_dato,
                    verificar_sesion)

APP_KEY = os.environ.get("DROPBOX_APP_KEY", "")
APP_SECRET = os.environ.get("DROPBOX_APP_SECRET", "")
REFRESH = os.environ.get("DROPBOX_REFRESH_TOKEN", "")
SECRETO = os.environ.get("SESSION_SECRET", "")
CLAVE_OAUTH = os.environ.get("OAUTH_CLAVE", "")
PUBLICO = (os.environ.get("PUBLIC_URL", "") or "").rstrip("/")
ESTADO = os.environ.get("ESTADO_DIR", "/state")
# Proveedor OIDC (Stalwart). Con esto configurado no se pide contrasena: el
# buzon se identifica con el mismo inicio de sesion del servidor de correo.
OIDC_ISSUER = (os.environ.get("OIDC_ISSUER", "") or "").rstrip("/")
OIDC_CLIENT_ID = os.environ.get("OIDC_CLIENT_ID", "")
OIDC_CLIENT_SECRET = os.environ.get("OIDC_CLIENT_SECRET", "")
OIDC_LISTO = bool(OIDC_ISSUER and OIDC_CLIENT_ID and OIDC_CLIENT_SECRET
                  and PUBLICO)
IMAP_HOST = os.environ.get("STALWART_IMAP_HOST", "stalwart")
IMAP_PUERTO = int(os.environ.get("STALWART_IMAP_PORT", "993"))
QUOTA = int(os.environ.get("QUOTA_BYTES", str(5 * 1024 ** 3)))
SESION_HORAS = int(os.environ.get("SESION_HORAS", "12"))
COOKIE = "dropboxfiles"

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


def ruta_estado():
    return os.path.join(ESTADO, "dropbox.json")


def credencial_guardada():
    """App key, secreto y refresh token, del entorno o del volumen.

    El refresh token puede venir por variable o quedar guardado en el volumen
    tras el flujo de autorizacion (/oauth). Lo segundo evita tener que copiar
    un codigo de un solo uso a mano, que caduca en minutos.
    """
    datos = {"app_key": APP_KEY, "app_secret": APP_SECRET,
             "refresh": REFRESH}
    try:
        with open(ruta_estado(), encoding="utf-8") as fh:
            guardado = json.load(fh)
        for clave in ("app_key", "app_secret", "refresh"):
            if guardado.get(clave):
                datos[clave] = guardado[clave]
    except (OSError, ValueError):
        pass
    return datos


def guardar_credencial(app_key, app_secret, refresh):
    os.makedirs(ESTADO, exist_ok=True)
    with open(ruta_estado(), "w", encoding="utf-8") as fh:
        json.dump({"app_key": app_key, "app_secret": app_secret,
                   "refresh": refresh}, fh)
    os.chmod(ruta_estado(), 0o600)


def nuevo_dropbox():
    datos = credencial_guardada()
    if not all(datos.values()):
        raise HTTPException(503, "Dropbox sin configurar: abre /oauth/iniciar")
    return Dropbox(datos["app_key"], datos["app_secret"], datos["refresh"])


dropbox = nuevo_dropbox() if all(credencial_guardada().values()) else None


def cliente():
    """Cliente de Dropbox, construido al vuelo si aun no estaba configurado."""
    global dropbox
    if dropbox is None:
        dropbox = nuevo_dropbox()
    return dropbox

# Cache de uso por usuario: listar recursivo es caro en Dropbox.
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


def correo_de_sesion(sesion):
    if not SECRETO:
        raise HTTPException(500, "SESSION_SECRET no configurado")
    correo = verificar_sesion(SECRETO, sesion, time.time())
    if correo is None:
        raise HTTPException(401, "sesion no valida")
    return correo


def uso_cacheado(correo):
    """Uso medido, cacheado 60 s. None si no se pudo medir.

    Devolver None (y no 0) es a proposito: si Dropbox no responde, no sabemos
    cuanto ocupa la carpeta y no se puede autorizar una subida a ciegas.
    """
    ahora = time.time()
    guardado = _uso.get(correo)
    if guardado and ahora - guardado[1] < USO_TTL:
        return guardado[0]
    try:
        entradas = cliente().listar_recursivo(raiz_de(correo))
        usado = uso_de(entradas)
    except ErrorDropbox:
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
                         samesite="none", secure=True, path="/")
    respuesta.delete_cookie("sso", path="/")
    return respuesta


@app.get("/oauth/iniciar")
def oauth_iniciar(clave: str = ""):
    """Arranca la autorizacion de Dropbox.

    Protegido con `OAUTH_CLAVE`: si no, cualquiera podria reautorizar la app
    contra su propia cuenta y quedarse con el token.
    """
    if not CLAVE_OAUTH or clave != CLAVE_OAUTH:
        raise HTTPException(403, "no autorizado")
    if not (APP_KEY and APP_SECRET):
        raise HTTPException(500, "faltan DROPBOX_APP_KEY / DROPBOX_APP_SECRET")
    if not PUBLICO:
        raise HTTPException(500, "falta PUBLIC_URL")
    destino = PUBLICO + "/oauth/callback"
    url = "https://www.dropbox.com/oauth2/authorize?" + urllib.parse.urlencode({
        "client_id": APP_KEY, "response_type": "code",
        "token_access_type": "offline", "redirect_uri": destino,
        "state": "conectar",
    })
    return RedirectResponse(url, status_code=302)


@app.get("/oauth/callback", response_class=HTMLResponse)
def oauth_callback(code: str = "", error: str = "",
                   error_description: str = ""):
    """Recibe el codigo y lo cambia por el refresh token, que queda guardado."""
    if error:
        return HTMLResponse("<p>Dropbox devolvio: %s</p>" % error_description,
                            status_code=400)
    if not code:
        return HTMLResponse("<p>Falta el codigo.</p>", status_code=400)
    destino = PUBLICO + "/oauth/callback"
    try:
        respuesta = canjear_codigo(APP_KEY, APP_SECRET, code, destino)
    except ErrorDropbox as exc:
        return HTMLResponse("<p>No se pudo canjear: %s</p>" % exc.mensaje,
                            status_code=400)
    guardar_credencial(APP_KEY, APP_SECRET, respuesta["refresh_token"])
    global dropbox
    dropbox = Dropbox(APP_KEY, APP_SECRET, respuesta["refresh_token"])
    return HTMLResponse("<p>Dropbox conectado. Ya puedes usar "
                        "<a href='/'>Archivos</a>.</p>")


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
                         # none + secure: obligatorio para que la cookie viaje
                         # dentro del iframe del webmail.
                         samesite="none", secure=True, path="/")
    return {"correo": correo, "expira": int(expira)}


@app.post("/logout")
def logout(respuesta: Response):
    respuesta.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@app.get("/archivos")
def archivos(ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_de_sesion(sesion)
    raiz = raiz_de(correo)
    try:
        destino = resolver_ruta(raiz, ruta)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    try:
        entradas = cliente().listar(destino)
    except ErrorDropbox as exc:
        # La carpeta del buzon se crea la primera vez que entra.
        if "not_found" in exc.mensaje and destino == raiz:
            try:
                cliente().asegurar_carpeta(raiz)
                entradas = cliente().listar(raiz)
            except ErrorDropbox as exc2:
                raise HTTPException(502, exc2.mensaje)
        else:
            raise HTTPException(502, exc.mensaje)
    salida = []
    for entrada in entradas:
        salida.append({
            "nombre": entrada.get("name"),
            "ruta": entrada.get("path_display", "")[len(raiz) + 1:],
            "carpeta": entrada.get(".tag") == "folder",
            "tamano": entrada.get("size") or 0,
            "modificado": entrada.get("server_modified"),
        })
    salida.sort(key=lambda x: (not x["carpeta"], (x["nombre"] or "").lower()))
    return {"ruta": destino[len(raiz):].lstrip("/"), "entradas": salida}


@app.post("/subir")
async def subir(request: Request, ruta: str = "", nombre: str = "",
                sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_de_sesion(sesion)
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
        except ErrorDropbox:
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
    except ErrorDropbox as exc:
        raise HTTPException(502, exc.mensaje)
    _uso.pop(correo, None)
    return {"subido": nombre, "bytes": len(datos)}


@app.get("/descargar")
def descargar(ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_de_sesion(sesion)
    try:
        destino = resolver_ruta(raiz_de(correo), ruta)
        datos = cliente().descargar(destino)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    except ErrorDropbox as exc:
        raise HTTPException(502, exc.mensaje)
    nombre = destino.rsplit("/", 1)[-1]
    return RawResponse(datos, media_type="application/octet-stream",
                       headers={"Content-Disposition":
                                'attachment; filename="%s"' % nombre})


@app.delete("/borrar")
def borrar(ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_de_sesion(sesion)
    try:
        destino = resolver_ruta(raiz_de(correo), ruta)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    if destino == raiz_de(correo):
        raise HTTPException(400, "no se borra la raiz del buzon")
    try:
        cliente().borrar(destino)
    except ErrorDropbox as exc:
        raise HTTPException(502, exc.mensaje)
    _uso.pop(correo, None)
    return {"borrado": True}


@app.post("/carpeta")
def carpeta(ruta: str = "", sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_de_sesion(sesion)
    try:
        destino = resolver_ruta(raiz_de(correo), ruta)
        cliente().asegurar_carpeta(destino)
    except RutaInvalida as exc:
        raise HTTPException(400, str(exc))
    except ErrorDropbox as exc:
        raise HTTPException(502, exc.mensaje)
    return {"creada": True}


@app.get("/uso")
def uso(sesion: str | None = Cookie(default=None, alias=COOKIE)):
    correo = correo_de_sesion(sesion)
    usado = uso_cacheado(correo)
    if usado is None:
        raise HTTPException(503, "no se pudo medir el uso en Dropbox")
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
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
 /* Swiss: blanco, una familia, reglas de 1 px, un acento. Sin sombras ni
    degradados: la jerarquia la hace el tamano y el espacio, no el adorno. */
 :root{
   --tinta:#111214; --tenue:#6B7280; --hair:#E4E5E8; --papel:#FFFFFF;
   --fondo:#F7F7F8; --acento:#002FA7; --alerta:#C8102E;
 }
 *{box-sizing:border-box}
 html,body{margin:0;background:var(--fondo);color:var(--tinta);
   font:14px/1.45 "Helvetica Neue",Helvetica,Arial,sans-serif;
   -webkit-font-smoothing:antialiased}
 body{display:flex;flex-direction:column;min-height:100vh}
 .cifras{font-variant-numeric:tabular-nums}
 header{display:flex;align-items:baseline;gap:18px;padding:14px 22px;
   background:var(--papel);border-bottom:1px solid var(--hair)}
 .marca{font-size:15px;font-weight:700;letter-spacing:-.01em}
 .cuenta{font-size:12px;color:var(--tenue)}
 .cuota{margin-left:auto;text-align:right;line-height:1.15}
 .cuota b{font-size:19px;font-weight:700;letter-spacing:-.02em}
 .cuota span{font-size:11px;color:var(--tenue);display:block}
 .barra{width:100%;min-width:132px;height:2px;background:var(--hair);
   margin-top:8px;position:relative}
 .barra i{position:absolute;inset:0 auto 0 0;background:var(--acento);
   height:2px;display:block}
 main{padding:22px;flex:1}
 .herramientas{display:flex;align-items:center;gap:14px;margin-bottom:18px;
   flex-wrap:wrap}
 .miga{font-size:12px;color:var(--tenue);min-width:0;overflow:hidden;
   text-overflow:ellipsis;white-space:nowrap}
 .miga a{color:var(--tinta);text-decoration:none;border-bottom:1px solid var(--hair)}
 .herramientas .acciones{margin-left:auto;display:flex;gap:8px;align-items:center}
 .boton{font:inherit;font-size:12.5px;padding:7px 13px;border:1px solid var(--tinta);
   background:var(--papel);color:var(--tinta);cursor:pointer;border-radius:0;
   letter-spacing:.01em}
 .boton:hover{background:var(--tinta);color:var(--papel)}
 .boton.primario{background:var(--acento);border-color:var(--acento);color:#fff}
 .boton.primario:hover{background:#00247d;border-color:#00247d}
 .boton.texto{border-color:transparent;background:transparent;color:var(--tenue)}
 .boton.texto:hover{color:var(--tinta);background:transparent}
 .boton[disabled]{opacity:.45;cursor:default}
 .boton:focus-visible,a:focus-visible,input:focus-visible{
   outline:2px solid var(--acento);outline-offset:2px}
 table{width:100%;border-collapse:collapse;background:var(--papel);
   border-top:1px solid var(--tinta);table-layout:fixed}
 th:first-child,td:first-child{width:auto;overflow:hidden;text-overflow:ellipsis;
   white-space:nowrap}
 th.num,td.num{width:110px}
 td.acciones{width:150px}
 thead th{font-size:10.5px;text-transform:uppercase;letter-spacing:.09em;
   color:var(--tenue);font-weight:500;text-align:left;padding:9px 12px;
   border-bottom:1px solid var(--hair)}
 th.num,td.num{text-align:right}
 tbody td{padding:11px 12px;border-bottom:1px solid var(--hair);vertical-align:middle}
 tbody tr:hover{background:#FBFAF7}
 .ext{display:inline-block;min-width:34px;font-size:9.5px;letter-spacing:.08em;
   color:var(--tenue);border:1px solid var(--hair);padding:2px 5px;
   text-align:center;margin-right:10px;background:var(--fondo)}
 .nombre{color:var(--tinta);text-decoration:none}
 .nombre:hover{border-bottom:1px solid var(--tinta)}
 .dir{font-weight:600}
 td.acciones{white-space:nowrap;text-align:right}
 td.acciones a,td.acciones button{font:inherit;font-size:12px;color:var(--tenue);
   background:none;border:0;padding:4px 8px;cursor:pointer;text-decoration:none}
 td.acciones a:hover,td.acciones button:hover{color:var(--tinta)}
 td.acciones button.peligro{color:var(--alerta)}
 .vacio{padding:44px 12px;text-align:center;color:var(--tenue);font-size:13px;
   border-bottom:1px solid var(--hair);background:var(--papel)}
 .estado{margin:14px 0 0;font-size:12.5px;color:var(--alerta)}
 #login{max-width:340px;margin:9vh auto;background:var(--papel);
   border:1px solid var(--hair);padding:26px}
 #login h2{font-size:15px;margin:0 0 6px}
 #login p.ayuda{font-size:12px;color:var(--tenue);margin:0 0 18px}
 #login input{width:100%;padding:9px 10px;border:1px solid var(--hair);
   background:var(--fondo);font:inherit;font-size:13px;margin-bottom:9px;border-radius:0}
 #login button{width:100%}
 #aviso{font-size:12px;color:var(--tenue);margin:0 0 16px}
 .soltando{outline:1px dashed var(--acento);outline-offset:-10px}
</style></head><body>

<header>
  <span class="marca">Archivos</span>
  <span class="cuenta" id="cuenta"></span>
  <div class="cuota cifras" id="bloque-cuota" hidden>
    <b id="usado">—</b>
    <span id="total">de 5 GB</span>
    <div class="barra"><i id="relleno" style="width:0"></i></div>
  </div>
</header>

<main>
  <div id="login" hidden>
    <h2>Entrar</h2>
    <p class="ayuda">Usa tu cuenta del correo.</p>
    <button class="boton primario" id="sso" hidden>Entrar con mi cuenta de correo</button>
    <p id="aviso" hidden></p>
    <form id="form">
      <input name="correo" type="email" placeholder="tu@correo.com"
             autocomplete="username" required>
      <input name="password" type="password" placeholder="Contraseña"
             autocomplete="current-password" required>
      <button class="boton primario" type="submit">Entrar</button>
    </form>
    <p id="error" class="estado"></p>
  </div>

  <div id="app" hidden>
    <div class="herramientas">
      <nav class="miga" id="miga"></nav>
      <div class="acciones">
        <label class="boton primario">Subir<input id="fichero" type="file" multiple hidden></label>
        <button class="boton" id="nueva">Nueva carpeta</button>
        <button class="boton texto" id="salir">Salir</button>
      </div>
    </div>
    <table>
      <thead><tr>
        <th>Nombre</th><th class="num">Tamaño</th><th class="num">Modificado</th><th></th>
      </tr></thead>
      <tbody id="lista"></tbody>
    </table>
    <p class="estado" id="estado" hidden></p>
  </div>
</main>

<script>
let ruta="";
const OIDC = __OIDC__;
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kb=n=>{if(n<1024)return n+" B";const u=["KB","MB","GB","TB"];let v=n/1024,i=0;
  while(v>=1024&&i<u.length-1){v/=1024;i++;}return v.toFixed(v<10?1:0)+" "+u[i];};
const ext=n=>{const i=n.lastIndexOf(".");return i>0?n.slice(i+1,i+4).toUpperCase():"—";};

function error(t){const e=$("estado");e.textContent=t;e.hidden=!t;}

async function api(url,opciones={}){
  const r=await fetch(url,opciones);
  if(r.status===401){mostrarLogin();return null;}
  if(!r.ok){error((await r.text()).slice(0,180));return null;}
  error("");return r;
}

function mostrarLogin(){
  $("login").hidden=false;$("app").hidden=true;$("bloque-cuota").hidden=true;
  $("form").hidden=OIDC;$("sso").hidden=!OIDC;
  if(OIDC){$("aviso").hidden=false;
    $("aviso").textContent="Se abre el acceso del servidor de correo.";}
}
function ocultarLogin(){$("login").hidden=true;$("app").hidden=false;$("bloque-cuota").hidden=false;}
$("sso").onclick=()=>{location.href="/entrar";};

$("form").onsubmit=async ev=>{
  ev.preventDefault();
  const d=new FormData(ev.target);
  const r=await fetch("/login",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({correo:d.get("correo"),password:d.get("password")})});
  if(!r.ok){$("error").textContent=r.status===401?"Correo o contraseña incorrectos":"No se pudo entrar";return;}
  const prueba=await fetch("/uso");
  if(prueba.status===401){$("error").textContent="El navegador no guardó la sesión.";return;}
  $("error").textContent="";ocultarLogin();pintar();
};

async function pintar(){
  const r=await api("/archivos?ruta="+encodeURIComponent(ruta));
  if(!r)return;
  const d=await r.json();
  const tb=$("lista");tb.innerHTML="";
  // Miga: cada tramo enlazado, el ultimo en texto plano.
  const partes=(d.ruta||"").split("/").filter(Boolean);
  const miga=$("miga");miga.innerHTML='<a href="#" data-ir="">Mis archivos</a>';
  let acum="";
  partes.forEach((p,i)=>{
    acum=acum?acum+"/"+p:p;
    miga.insertAdjacentHTML("beforeend",' / <a href="#" data-ir="'+esc(acum)+'">'+esc(p)+"</a>");
  });
  miga.querySelectorAll("[data-ir]").forEach(a=>a.onclick=e=>{e.preventDefault();ruta=a.dataset.ir;pintar();});

  if(!d.entradas.length){
    tb.innerHTML='<tr><td colspan="4" class="vacio">Esta carpeta está vacía.</td></tr>';
  }
  for(const e of d.entradas){
    const tr=document.createElement("tr");
    tr.innerHTML=`<td>${e.carpeta
        ?`<a href="#" class="nombre dir" data-abrir="${esc(e.ruta)}">${esc(e.nombre)}</a>`
        :`<span class="ext">${esc(ext(e.nombre))}</span><span>${esc(e.nombre)}</span>`}</td>
      <td class="num cifras">${e.carpeta?"—":kb(e.tamano)}</td>
      <td class="num cifras">${esc((e.modificado||"").slice(0,10))}</td>
      <td class="acciones">${e.carpeta
        ?`<a href="#" data-abrir="${esc(e.ruta)}">abrir</a>`
        :`<a href="#" data-bajar="${esc(e.ruta)}">descargar</a>`}
        <button data-borrar="${esc(e.ruta)}">borrar</button></td>`;
    tb.appendChild(tr);
  }
  tb.querySelectorAll("[data-abrir]").forEach(a=>a.onclick=e=>{e.preventDefault();
    ruta=a.dataset.abrir;pintar();});
  tb.querySelectorAll("[data-bajar]").forEach(a=>a.onclick=e=>{e.preventDefault();bajar(a.dataset.bajar);});
  tb.querySelectorAll("[data-borrar]").forEach(b=>{
    b.dataset.confirmando="";
    b.onclick=async()=>{
      if(!b.dataset.confirmando){b.dataset.confirmando="1";b.textContent="¿borrar?";
        b.classList.add("peligro");
        setTimeout(()=>{b.dataset.confirmando="";b.textContent="borrar";b.classList.remove("peligro");},4000);
        return;}
      b.disabled=true;await api("/borrar?ruta="+encodeURIComponent(b.dataset.borrar),{method:"DELETE"});pintar();
    };
  });
  const u=await api("/uso");
  if(u){const j=await u.json();
    $("cuenta").textContent=j.correo;
    $("usado").textContent=kb(j.usado);
    $("total").textContent="de "+kb(j.cuota)+" · "+j.porcentaje+"%";
    $("relleno").style.width=Math.min(100,j.porcentaje)+"%";
  }
}

async function bajar(rutaArchivo){
  const r=await fetch("/descargar?ruta="+encodeURIComponent(rutaArchivo));
  if(!r.ok){error("No se pudo descargar");return;}
  const datos=await r.blob();
  const url=URL.createObjectURL(datos);
  const enlace=document.createElement("a");
  enlace.href=url;enlace.download=rutaArchivo.split("/").pop();
  document.body.appendChild(enlace);enlace.click();enlace.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}

$("fichero").onchange=async ev=>{
  for(const f of ev.target.files){
    await api("/subir?ruta="+encodeURIComponent(ruta)+"&nombre="+encodeURIComponent(f.name),
      {method:"POST",body:f});
  }
  ev.target.value="";pintar();
};
$("nueva").onclick=async()=>{
  const n=prompt("Nombre de la carpeta");if(!n)return;
  await api("/carpeta?ruta="+encodeURIComponent(ruta?ruta+"/"+n:n),{method:"POST"});pintar();
};
$("salir").onclick=async()=>{await fetch("/logout",{method:"POST"});mostrarLogin();};

// Arrastrar y soltar sobre la ventana.
document.addEventListener("dragover",e=>{e.preventDefault();document.body.classList.add("soltando");});
document.addEventListener("dragleave",()=>document.body.classList.remove("soltando"));
document.addEventListener("drop",async e=>{
  e.preventDefault();document.body.classList.remove("soltando");
  for(const f of e.dataTransfer.files){
    await api("/subir?ruta="+encodeURIComponent(ruta)+"&nombre="+encodeURIComponent(f.name),
      {method:"POST",body:f});
  }
  pintar();
});

async function arrancar(){
  try{
    const r=await fetch("/archivos?ruta=");
    if(r.status===401){mostrarLogin();return;}
    ocultarLogin();pintar();
  }catch(e){mostrarLogin();}
}
arrancar();
</script></body></html>"""

"""Cliente minimo de la API de Dropbox, solo stdlib.

Hay dos endpoints distintos y no son intercambiables:

- `api.dropboxapi.com` para metadatos (listar, crear carpeta, borrar).
- `content.dropboxapi.com` para mover bytes (subir, descargar), donde los
  argumentos van en la cabecera `Dropbox-API-Arg`.

El token se pide con el `refresh_token` y se cachea hasta poco antes de
caducar: asi el secreto de la app no viaja en cada peticion.

El transporte se puede inyectar (`transporte=`) para probar sin red.
"""

import base64
import json
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.dropboxapi.com/2/"
CONTENIDO = "https://content.dropboxapi.com/2/"
OAUTH = "https://api.dropboxapi.com/oauth2/token"

# Dropbox corta la subida simple en 150 MB; por encima hay que usar sesiones.
LIMITE_SIMPLE = 150 * 1024 * 1024


class ErrorDropbox(Exception):
    """Fallo de la API con su codigo y su mensaje."""

    def __init__(self, estado, mensaje):
        super().__init__("Dropbox %s: %s" % (estado, mensaje))
        self.estado = estado
        self.mensaje = mensaje


def _transporte_real(metodo, url, cabeceras, cuerpo, timeout=120):
    peticion = urllib.request.Request(url, data=cuerpo, headers=cabeceras,
                                      method=metodo)
    try:
        with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
            return respuesta.status, respuesta.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


class Dropbox:
    """Lista, sube, descarga, borra y crea carpetas dentro de la app folder."""

    def __init__(self, app_key, app_secret, refresh_token, transporte=None):
        self.app_key = app_key
        self.app_secret = app_secret
        self.refresh_token = refresh_token
        self._transporte = transporte or _transporte_real
        self._token = None
        self._expira = 0.0

    # -- token ----------------------------------------------------------

    def token(self):
        """Access token, cacheado hasta 60 s antes de caducar."""
        if self._token and time.time() < self._expira - 60:
            return self._token
        datos = urllib.parse.urlencode({
            "grant_type": "refresh_token",
            "refresh_token": self.refresh_token,
            "client_id": self.app_key,
            "client_secret": self.app_secret,
        }).encode()
        estado, cuerpo = self._transporte(
            "POST", OAUTH,
            {"Content-Type": "application/x-www-form-urlencoded"}, datos)
        if estado != 200:
            raise ErrorDropbox(estado, "no se pudo renovar el token")
        respuesta = json.loads(cuerpo.decode() or "{}")
        self._token = respuesta.get("access_token")
        if not self._token:
            raise ErrorDropbox(estado, "respuesta sin access_token")
        self._expira = time.time() + int(respuesta.get("expires_in") or 3600)
        return self._token

    # -- utilidades -----------------------------------------------------

    def _json(self, endpoint, payload):
        estado, cuerpo = self._transporte(
            "POST", API + endpoint,
            {"Authorization": "Bearer " + self.token(),
             "Content-Type": "application/json"},
            json.dumps(payload).encode())
        if estado != 200:
            raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
        return json.loads(cuerpo.decode() or "{}")

    def _bytes(self, endpoint, argumento, datos=None):
        estado, cuerpo = self._transporte(
            "POST", CONTENIDO + endpoint,
            {"Authorization": "Bearer " + self.token(),
             "Dropbox-API-Arg": json.dumps(argumento),
             "Content-Type": "application/octet-stream"}, datos)
        if estado != 200:
            raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
        return cuerpo

    # -- operaciones ----------------------------------------------------

    def listar(self, ruta):
        """Entradas de una carpeta, paginando."""
        respuesta = self._json("files/list_folder", {"path": ruta or ""})
        entradas = list(respuesta.get("entries") or [])
        while respuesta.get("has_more"):
            respuesta = self._json("files/list_folder/continue",
                                   {"cursor": respuesta.get("cursor")})
            entradas.extend(respuesta.get("entries") or [])
        return entradas

    def listar_recursivo(self, ruta):
        """Todo el arbol, para calcular el uso."""
        respuesta = self._json("files/list_folder",
                               {"path": ruta or "", "recursive": True})
        entradas = list(respuesta.get("entries") or [])
        while respuesta.get("has_more"):
            respuesta = self._json("files/list_folder/continue",
                                   {"cursor": respuesta.get("cursor")})
            entradas.extend(respuesta.get("entries") or [])
        return entradas

    def subir(self, ruta, datos, modo="overwrite"):
        """Sube un archivo. Por encima de 150 MB hay que usar sesiones."""
        if len(datos) > LIMITE_SIMPLE:
            raise ErrorDropbox(413, "archivo mayor de 150 MB: usa subida por "
                                     "trozos (pendiente)")
        return self._bytes("files/upload",
                           {"path": ruta, "mode": modo, "autorename": False,
                            "mute": True}, datos)

    def descargar(self, ruta):
        """(bytes, metadatos)."""
        estado, cuerpo = self._transporte(
            "POST", CONTENIDO + "files/download",
            {"Authorization": "Bearer " + self.token(),
             "Dropbox-API-Arg": json.dumps({"path": ruta})}, None)
        if estado != 200:
            raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
        return cuerpo

    def borrar(self, ruta):
        return self._json("files/delete_v2", {"path": ruta})

    def crear_carpeta(self, ruta):
        return self._json("files/create_folder_v2",
                          {"path": ruta, "autorename": False})

    def asegurar_carpeta(self, ruta):
        """Crea la carpeta y no falla si ya existe."""
        try:
            self.crear_carpeta(ruta)
        except ErrorDropbox as exc:
            if "conflict" not in exc.mensaje.lower() and exc.estado != 409:
                raise


def canjear_codigo(app_key, app_secret, codigo, redirect_uri, transporte=None):
    """Cambia el codigo de autorizacion por un refresh token.

    El codigo caduca en minutos y es de un solo uso, asi que este intercambio
    tiene que ocurrir en el mismo instante en que Dropbox redirige: por eso vive
    en el callback de la app y no en un paso manual.
    """
    transporte = transporte or _transporte_real
    datos = urllib.parse.urlencode({
        "code": codigo,
        "grant_type": "authorization_code",
        "redirect_uri": redirect_uri,
    }).encode()
    credencial = ("%s:%s" % (app_key, app_secret)).encode()
    estado, cuerpo = transporte(
        "POST", OAUTH,
        {"Authorization": "Basic " + str(base64.b64encode(credencial), "utf-8"),
         "Content-Type": "application/x-www-form-urlencoded"}, datos)
    if estado != 200:
        raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
    respuesta = json.loads(cuerpo.decode() or "{}")
    if not respuesta.get("refresh_token"):
        raise ErrorDropbox(estado, "respuesta sin refresh_token")
    return respuesta

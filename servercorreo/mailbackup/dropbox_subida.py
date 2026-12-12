"""Cliente minimo de Dropbox para la copia de seguridad, solo stdlib.

Es el mismo patron que `dropboxfiles/dropbox_cliente.py`, pero con credenciales
propias: este servicio usa su **propia app** de Dropbox, no la de archivos, para
que revocar el backup no toque las carpetas de los buzones (y al reves).

 Tres endpoints que no son intercambiables:

- `api.dropboxapi.com` para metadatos: crear, listar y borrar carpetas.
- `content.dropboxapi.com` para mover bytes: aqui, subir. Los argumentos van en
  la cabecera `Dropbox-API-Arg`, no en el cuerpo.

El token se pide con el `refresh_token` y se cachea hasta poco antes de caducar,
asi el secreto de la app no viaja en cada peticion.

El transporte se puede inyectar (`transporte=`) para probar sin red.

Variables de entorno (las lee `desde_entorno`):

    DROPBOX_BACKUP_APP_KEY        app key de la app de backups
    DROPBOX_BACKUP_APP_SECRET     secreto de esa app
    DROPBOX_BACKUP_REFRESH_TOKEN  token de larga duracion
"""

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

# Tope de entradas por pagina al listar; la retencion solo mira carpetas de dia.
LIMITE_LISTA = 2000
MAX_PAGINAS_LISTA = 50

# Nombres de las variables, en el orden en que se avisa si falta alguna.
VARIABLES = ("DROPBOX_BACKUP_APP_KEY",
             "DROPBOX_BACKUP_APP_SECRET",
             "DROPBOX_BACKUP_REFRESH_TOKEN")


class ErrorDropbox(Exception):
    """Fallo de la API con su codigo y su mensaje."""

    def __init__(self, estado, mensaje):
        super().__init__("Dropbox %s: %s" % (estado, mensaje))
        self.estado = estado
        self.mensaje = mensaje


class ErrorCredenciales(Exception):
    """Falta alguna variable de entorno del backup."""


def _transporte_real(metodo, url, cabeceras, cuerpo, timeout=120):
    peticion = urllib.request.Request(url, data=cuerpo, headers=cabeceras,
                                      method=metodo)
    try:
        with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
            return respuesta.status, respuesta.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


class Dropbox:
    """Sube y crea carpetas dentro de la app folder del backup."""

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

    # -- operaciones ----------------------------------------------------

    def subir(self, ruta, datos, modo="overwrite"):
        """Sube un fichero por `files/upload`.

        `overwrite` a proposito: si un ciclo se corta despues de subir y antes de
        borrar el original, el reintento escribe el mismo byte en el mismo sitio
        en vez de dejar una copia con sufijo.
        """
        if len(datos) > LIMITE_SIMPLE:
            raise ErrorDropbox(413, "archivo mayor de 150 MB: no se sube")
        argumento = {"path": ruta, "mode": modo, "autorename": False,
                     "mute": True}
        estado, cuerpo = self._transporte(
            "POST", CONTENIDO + "files/upload",
            {"Authorization": "Bearer " + self.token(),
             "Dropbox-API-Arg": json.dumps(argumento),
             "Content-Type": "application/octet-stream"}, datos)
        if estado != 200:
            raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
        return cuerpo

    def crear_carpeta(self, ruta):
        estado, cuerpo = self._transporte(
            "POST", API + "files/create_folder_v2",
            {"Authorization": "Bearer " + self.token(),
             "Content-Type": "application/json"},
            json.dumps({"path": ruta, "autorename": False}).encode())
        if estado != 200:
            raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
        return cuerpo

    def asegurar_carpeta(self, ruta):
        """Crea la carpeta y no falla si ya existe."""
        try:
            self.crear_carpeta(ruta)
        except ErrorDropbox as exc:
            if "conflict" not in exc.mensaje.lower() and exc.estado != 409:
                raise

    def listar(self, ruta):
        """Nombres de las SUBCARPETAS de una carpeta (un solo nivel).

        Solo carpetas: la retencion borra carpetas de dia, y un fichero suelto
        que se llamara como una fecha no se toca por accidente. Una carpeta que
        no existe no es un error: devuelve una lista vacia.
        """
        nombres = []
        url = API + "files/list_folder"
        argumento = {"path": ruta, "recursive": False, "limit": LIMITE_LISTA}
        for _ in range(MAX_PAGINAS_LISTA):
            estado, cuerpo = self._transporte(
                "POST", url,
                {"Authorization": "Bearer " + self.token(),
                 "Content-Type": "application/json"},
                json.dumps(argumento).encode())
            if estado == 409:
                # `path/not_found`: aun no hay nada arriba, o ya se borro todo.
                return nombres
            if estado != 200:
                raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
            respuesta = json.loads(cuerpo.decode() or "{}")
            for entrada in respuesta.get("entries") or []:
                if isinstance(entrada, dict) and entrada.get(".tag") == "folder":
                    nombres.append(str(entrada.get("name") or ""))
            cursor = respuesta.get("cursor")
            if not respuesta.get("has_more") or not cursor:
                break
            url = API + "files/list_folder/continue"
            argumento = {"cursor": cursor}
        return [n for n in nombres if n]

    def borrar(self, ruta):
        """Borra un fichero o una carpeta (y su contenido) por `files/delete_v2`.

        Si ya no esta, no es un fallo: borrar dos veces deja el mismo resultado.
        """
        estado, cuerpo = self._transporte(
            "POST", API + "files/delete_v2",
            {"Authorization": "Bearer " + self.token(),
             "Content-Type": "application/json"},
            json.dumps({"path": ruta}).encode())
        if estado == 409 and b"not_found" in cuerpo:
            return cuerpo
        if estado != 200:
            raise ErrorDropbox(estado, cuerpo.decode(errors="ignore")[:300])
        return cuerpo


def desde_entorno(entorno=None):
    """Cliente con las credenciales del backup. Falla claro si faltan."""
    import os

    fuente = os.environ if entorno is None else entorno
    valores = {}
    for nombre in VARIABLES:
        valor = (fuente.get(nombre) or "").strip()
        if not valor:
            raise ErrorCredenciales("falta la variable %s" % nombre)
        valores[nombre] = valor
    return Dropbox(valores["DROPBOX_BACKUP_APP_KEY"],
                   valores["DROPBOX_BACKUP_APP_SECRET"],
                   valores["DROPBOX_BACKUP_REFRESH_TOKEN"])

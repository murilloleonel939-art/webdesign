"""Cliente minimo de Backblaze B2 para la copia de seguridad, solo stdlib.

Cuatro llamadas, y ninguna es intercambiable:

- `b2_authorize_account` (reino `api.backblazeb2.com`): canjea la app-key por el
  token de cuenta y devuelve el `apiUrl`, el `downloadUrl` y, cuando la clave
  esta restringida a un bucket, su `bucketId` y su `bucketName`. Si la clave no
  viene restringida, el bucket se resuelve por nombre (`B2_BUCKET`) con
  `b2_list_buckets`.
- `b2_get_upload_url`: URL de subida con su propio token, para un bucket.
- `b2_list_file_names`: listar. En B2 no hay carpetas: `backups/2026-12-12/` es
  solo el prefijo de los nombres, y `delimiter` lo devuelve como "folder".
- `b2_delete_file_version`: borrar.

La subida va en UNA peticion con el fichero entero en memoria (`X-Bz-Content-Sha1`
obligatoria). El token de cuenta caduca a las 24 h: ante un 401 se reautoriza y
se reintenta una vez, para que un servicio que vive semanas no se quede clavado.

El transporte se puede inyectar (`transporte=`) para probar sin red.

Variables de entorno (las lee `desde_entorno`, sin valores por defecto):

    B2_BACKUP_KEY_ID   key id de la app-key del backup
    B2_BACKUP_APP_KEY  app-key de esa clave
    B2_BUCKET          nombre del bucket, solo si la clave NO esta restringida
"""

import base64
import hashlib
import json
import os
import urllib.error
import urllib.parse
import urllib.request

REINO = "https://api.backblazeb2.com"
VERSION = "v3"
TIPO = "application/octet-stream"

# Tope de entradas por pagina al listar, y cordura por si el servidor no corta.
LIMITE_LISTA = 1000
MAX_PAGINAS = 50

# Nombres de las variables, en el orden en que se avisa si falta alguna.
VARIABLES = ("B2_BACKUP_KEY_ID", "B2_BACKUP_APP_KEY")
VARIABLE_BUCKET = "B2_BUCKET"


class ErrorB2(Exception):
    """Fallo de la API con su codigo y su mensaje."""

    def __init__(self, estado, mensaje):
        super().__init__("B2 %s: %s" % (estado, mensaje))
        self.estado = estado
        self.mensaje = mensaje


class ErrorCredenciales(Exception):
    """Falta alguna variable de entorno del backup, o el bucket."""


def _transporte_real(metodo, url, cabeceras, cuerpo, timeout=120):
    peticion = urllib.request.Request(url, data=cuerpo, headers=cabeceras,
                                      method=metodo)
    try:
        with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
            return respuesta.status, respuesta.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def almacen(datos):
    """Datos de la API de almacenamiento, venga el formato plano o anidado.

    `b2_authorize_account` devuelve `apiUrl` y `downloadUrl` en la raiz en las
    versiones viejas, y dentro de `apiInfo.storageApi` a partir de la v3. Aqui
    se acepta lo que llegue: leer solo una de las dos formas dejaria el cliente
    sin URL segun la version del servidor.
    """
    datos = datos if isinstance(datos, dict) else {}
    api = datos.get("apiInfo")
    api = api if isinstance(api, dict) else {}
    almacen_datos = api.get("storageApi")
    if isinstance(almacen_datos, dict):
        return almacen_datos
    return api or datos


def bucket_de_la_clave(datos):
    """Bucket al que esta restringida la clave, si lo esta.

    La v3 lo pone en `apiInfo.storageApi.bucketId`, pero el `allowed` de la clave
    puede venir al nivel raiz junto a `apiInfo.storageApi`; las versiones viejas
    lo ponen dentro de `allowed`. Se miran los dos niveles. Si no viene en
    ninguno, la clave vale para toda la cuenta y el bucket hay que resolverlo por
    nombre.
    """
    datos_almacen = almacen(datos)
    raiz = datos if isinstance(datos, dict) else {}
    for fuente in (datos_almacen, raiz):
        permitido = fuente.get("allowed")
        permitido = permitido if isinstance(permitido, dict) else {}
        propio = str(fuente.get("bucketId")
                     or permitido.get("bucketId") or "").strip()
        if propio:
            return propio
    return ""


class B2:
    """Sube, lista y borra dentro de un bucket."""

    def __init__(self, key_id, app_key, bucket="", transporte=None):
        self.key_id = key_id
        self.app_key = app_key
        self.bucket = bucket
        self._transporte = transporte or _transporte_real
        self._auth = None       # respuesta de b2_authorize_account
        self._subida = None     # respuesta de b2_get_upload_url
        self._bucket_id = None
        self._bucket_nombre = None

    # -- autorizacion ---------------------------------------------------

    def autorizar(self, recargar=False):
        """Token de cuenta, cacheado; se puede forzar la renovacion."""
        if self._auth is not None and not recargar:
            return self._auth
        credencial = base64.b64encode(
            ("%s:%s" % (self.key_id, self.app_key)).encode()).decode()
        estado, cuerpo = self._transporte(
            "POST", "%s/b2api/%s/b2_authorize_account" % (REINO, VERSION),
            {"Authorization": "Basic " + credencial,
             "Content-Type": "application/json"}, b"{}")
        if estado != 200:
            raise ErrorB2(estado, "no se pudo autorizar la app-key")
        datos = json.loads(cuerpo.decode() or "{}")
        if not (datos.get("authorizationToken") and almacen(datos).get("apiUrl")):
            raise ErrorB2(estado, "respuesta sin authorizationToken o sin apiUrl")
        self._auth = datos
        self._subida = None
        return datos

    def api_url(self):
        url = str(almacen(self.autorizar()).get("apiUrl") or "").rstrip("/")
        if not url:
            raise ErrorB2(0, "la autorizacion no trae apiUrl")
        return url

    def download_url(self):
        return str(almacen(self.autorizar()).get("downloadUrl") or "").rstrip("/")

    def bucket_id(self):
        """Id del bucket: el de la clave si esta restringida, si no el de B2_BUCKET."""
        if self._bucket_id:
            return self._bucket_id
        datos = self.autorizar()
        propio = bucket_de_la_clave(datos)
        if propio:
            self._bucket_id = propio
            return propio
        nombre = str(self.bucket or "").strip()
        if not nombre:
            raise ErrorCredenciales(
                "la clave no esta restringida a un bucket y falta %s"
                % VARIABLE_BUCKET)
        respuesta = self._reintentar(lambda: self._peticion(
            "b2_list_buckets",
            {"accountId": datos.get("accountId"), "bucketName": nombre}))
        for item in respuesta.get("buckets") or []:
            if str((item or {}).get("bucketName") or "") == nombre:
                self._bucket_id = str(item.get("bucketId"))
                return self._bucket_id
        raise ErrorB2(0, "no existe el bucket %r en la cuenta" % nombre)

    def nombre_bucket(self):
        """Nombre del bucket, para armar la URL de descarga.

        La clave restringida lo trae en la autorizacion; si no viene, vale
        B2_BUCKET. Sin ninguno de los dos no hay URL que pedir.
        """
        if self._bucket_nombre:
            return self._bucket_nombre
        datos = self.autorizar()
        raiz = datos if isinstance(datos, dict) else {}
        for fuente in (almacen(datos), raiz):
            permitido = fuente.get("allowed")
            permitido = permitido if isinstance(permitido, dict) else {}
            nombre = str(fuente.get("bucketName")
                         or permitido.get("bucketName") or "").strip()
            if nombre:
                self._bucket_nombre = nombre
                return nombre
        nombre = str(self.bucket or "").strip()
        if not nombre:
            raise ErrorCredenciales(
                "la autorizacion no trae el nombre del bucket y falta %s"
                % VARIABLE_BUCKET)
        self._bucket_nombre = nombre
        return nombre

    # -- peticiones -----------------------------------------------------

    def _reintentar(self, funcion):
        """Repite una vez tras reautorizar si el token de cuenta caduco (401)."""
        try:
            return funcion()
        except ErrorB2 as exc:
            if exc.estado != 401:
                raise
            self.autorizar(recargar=True)
            return funcion()

    def _peticion(self, endpoint, payload):
        """POST JSON a la API de almacenamiento, con el token de cuenta."""
        token = self.autorizar().get("authorizationToken")
        estado, cuerpo = self._transporte(
            "POST", "%s/b2api/%s/%s" % (self.api_url(), VERSION, endpoint),
            {"Authorization": token, "Content-Type": "application/json"},
            json.dumps(payload).encode())
        if estado != 200:
            raise ErrorB2(estado, cuerpo.decode(errors="ignore")[:300])
        return json.loads(cuerpo.decode() or "{}")

    # -- operaciones ----------------------------------------------------

    def url_subida(self):
        """URL y token de subida del bucket, cacheados hasta el siguiente 401."""
        if self._subida is None:
            self._subida = self._reintentar(lambda: self._peticion(
                "b2_get_upload_url", {"bucketId": self.bucket_id()}))
        return self._subida

    def subir(self, nombre, datos):
        """Sube un fichero completo en una sola peticion (bytes, sin disco)."""
        def una_vez():
            subida = self.url_subida()
            estado, cuerpo = self._transporte(
                "POST", subida.get("uploadUrl"),
                {"Authorization": subida.get("authorizationToken"),
                 "Content-Type": TIPO,
                 # La barra NO se codifica: separa el prefijo del nombre.
                 "X-Bz-File-Name": urllib.parse.quote(str(nombre)),
                 "X-Bz-Content-Sha1": hashlib.sha1(datos).hexdigest()},
                datos)
            if estado != 200:
                raise ErrorB2(estado, cuerpo.decode(errors="ignore")[:300])
            return json.loads(cuerpo.decode() or "{}")
        return self._reintentar(una_vez)

    def descargar(self, nombre):
        """Bytes de un fichero del bucket, por su nombre (sin escribir a disco).

        La descarga va contra el `downloadUrl` de la autorizacion, que es otro
        host que el de la API: `file/<bucket>/<nombre>`. El nombre no se
        codifica en las barras, que separan el prefijo del fichero.
        """
        url = "%s/file/%s/%s" % (self.download_url(),
                                 urllib.parse.quote(self.nombre_bucket()),
                                 urllib.parse.quote(str(nombre)))

        def una_vez():
            estado, cuerpo = self._transporte(
                "GET", url,
                {"Authorization": self.autorizar().get("authorizationToken")},
                None)
            if estado != 200:
                raise ErrorB2(estado, cuerpo.decode(errors="ignore")[:300])
            return cuerpo
        return self._reintentar(una_vez)

    def carpetas(self, prefijo):
        """Prefijos inmediatos (las "carpetas") de un prefijo, con su barra final.

        En v3 los prefijos pueden venir en `files` como entradas terminadas en
        `/`, no solo en `folders`: se miran los dos y nunca se devuelve un
        fichero normal.
        """
        nombres = []
        vistos = set()
        siguiente = None
        for _ in range(MAX_PAGINAS):
            peticion = {"bucketId": self.bucket_id(),
                        "prefix": str(prefijo or ""),
                        "delimiter": "/",
                        "maxFileCount": LIMITE_LISTA}
            if siguiente:
                peticion["startFileName"] = siguiente
            respuesta = self._reintentar(
                lambda: self._peticion("b2_list_file_names", peticion))
            entradas = list(respuesta.get("folders") or []) \
                + list(respuesta.get("files") or [])
            for entrada in entradas:
                nombre = str((entrada or {}).get("fileName") or "")
                if not nombre or not nombre.endswith("/"):
                    continue
                if nombre in vistos:
                    continue
                vistos.add(nombre)
                nombres.append(nombre)
            siguiente = respuesta.get("nextFileName") or None
            if not siguiente:
                break
        return nombres

    def listar_versiones(self, prefijo):
        """[{nombre, id, uploadTimestamp}] de TODAS las versiones bajo un prefijo.

        `b2_list_file_names` solo da la ultima version; las versiones antiguas
        se piden con `b2_list_file_versions`, que pagina con nombre e id.
        """
        salida = []
        siguiente_nombre = None
        siguiente_id = None
        for _ in range(MAX_PAGINAS):
            peticion = {"bucketId": self.bucket_id(),
                        "prefix": str(prefijo or ""),
                        "maxFileCount": LIMITE_LISTA}
            if siguiente_nombre:
                peticion["startFileName"] = siguiente_nombre
            if siguiente_id:
                peticion["startFileId"] = siguiente_id
            respuesta = self._reintentar(
                lambda: self._peticion("b2_list_file_versions", peticion))
            for fichero in respuesta.get("files") or []:
                nombre = str((fichero or {}).get("fileName") or "")
                if not nombre:
                    continue
                salida.append({
                    "nombre": nombre,
                    "id": fichero.get("fileId"),
                    "uploadTimestamp": fichero.get("uploadTimestamp"),
                })
            siguiente_nombre = respuesta.get("nextFileName") or None
            siguiente_id = respuesta.get("nextFileId") or None
            if not siguiente_nombre and not siguiente_id:
                break
        return salida

    def listar(self, prefijo):
        """[{nombre, id}] de los ficheros bajo un prefijo, paginando."""
        salida = []
        siguiente = None
        for _ in range(MAX_PAGINAS):
            peticion = {"bucketId": self.bucket_id(),
                        "prefix": str(prefijo or ""),
                        "maxFileCount": LIMITE_LISTA}
            if siguiente:
                peticion["startFileName"] = siguiente
            respuesta = self._reintentar(
                lambda: self._peticion("b2_list_file_names", peticion))
            for fichero in respuesta.get("files") or []:
                nombre = str((fichero or {}).get("fileName") or "")
                if nombre:
                    salida.append({"nombre": nombre,
                                   "id": fichero.get("fileId")})
            siguiente = respuesta.get("nextFileName") or None
            if not siguiente:
                break
        return salida

    def borrar(self, nombre, file_id):
        """Borra una version. Si ya no esta, no es un fallo."""
        try:
            self._reintentar(lambda: self._peticion(
                "b2_delete_file_version",
                {"fileName": str(nombre), "fileId": str(file_id)}))
        except ErrorB2 as exc:
            if "file_not_present" in str(exc.mensaje).lower():
                return False
            raise
        return True


def desde_entorno(entorno=None):
    """Cliente con las credenciales del backup. Falla claro si faltan."""
    fuente = os.environ if entorno is None else entorno
    valores = {}
    for nombre in VARIABLES:
        valor = (fuente.get(nombre) or "").strip()
        if not valor:
            raise ErrorCredenciales("falta la variable %s" % nombre)
        valores[nombre] = valor
    return B2(valores["B2_BACKUP_KEY_ID"], valores["B2_BACKUP_APP_KEY"],
              (fuente.get(VARIABLE_BUCKET) or "").strip())

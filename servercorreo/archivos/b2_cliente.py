"""Cliente minimo de Backblaze B2 para la app de archivos, solo stdlib.

Las mismas llamadas que usa el backup (`mailbackup/b2_subida.py`), aqui con lo
que necesita la app de archivos:

- `b2_authorize_account` (reino `api.backblazeb2.com`): canjea la app-key por el
  token de cuenta y devuelve el `apiUrl`, el `downloadUrl` y, cuando la clave
  esta restringida a un bucket, su `bucketId` y su `bucketName`. Si la clave no
  viene restringida, el bucket se resuelve por nombre (`B2_BUCKET`).
- `b2_list_file_names`: listar. En B2 no hay carpetas: `usuarios/x/fotos/` es
  solo el prefijo de los nombres, y `delimiter` lo devuelve como "folder".
- `b2_get_upload_url` + POST: subir. Va en UNA peticion con el fichero entero en
  memoria (`X-Bz-Content-Sha1` obligatoria), sin tocar el disco.
- `b2_delete_file_version`: borrar. Borrar una carpeta es borrar, uno a uno,
  todos los ficheros de su prefijo.
- GET a `downloadUrl`: descargar. Se lee por trozos (`iter_descarga`), nunca
  entera de golpe en memoria.

El token de cuenta caduca a las 24 h: ante un 401 se reautoriza y se reintenta
una vez, para que una app que vive semanas no se quede clavada.

El transporte de la API y el `open` de la descarga se pueden inyectar para
probar sin red.

Variables de entorno (las lee `desde_entorno`, sin valores por defecto):

    B2_FILES_KEY_ID   key id de la app-key de archivos
    B2_FILES_APP_KEY  app-key de esa clave
    B2_BUCKET         nombre del bucket, solo si la clave NO esta restringida
"""

import base64
import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

REINO = "https://api.backblazeb2.com"
VERSION = "v3"
TIPO = "application/octet-stream"

# Tope de entradas por pagina al listar, y cordura por si el servidor no corta.
LIMITE_LISTA = 1000
MAX_PAGINAS = 50

# Tope de fichero de la app. El backup sube lo que haga falta, pero aqui un
# archivo suelto de mas de 150 MB no entra: es el limite que ya tenia la app.
LIMITE_FICHERO = 150 * 1024 * 1024

# Trozo de lectura al descargar.
TROZO = 64 * 1024

# Nombres de las variables, en el orden en que se avisa si falta alguna.
VARIABLES = ("B2_FILES_KEY_ID", "B2_FILES_APP_KEY")
VARIABLE_BUCKET = "B2_BUCKET"


class ErrorB2(Exception):
    """Fallo de la API con su codigo y su mensaje."""

    def __init__(self, estado, mensaje):
        super().__init__("B2 %s: %s" % (estado, mensaje))
        self.estado = estado
        self.mensaje = mensaje


class ErrorCredenciales(Exception):
    """Falta alguna variable de entorno de archivos, o el bucket."""


def _transporte_real(metodo, url, cabeceras, cuerpo, timeout=120):
    peticion = urllib.request.Request(url, data=cuerpo, headers=cabeceras,
                                      method=metodo)
    try:
        with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
            return respuesta.status, respuesta.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def _abrir_real(peticion, timeout=300):
    return urllib.request.urlopen(peticion, timeout=timeout)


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

    La v3 lo pone en `apiInfo.storageApi.bucketId`; las versiones viejas lo
    ponen dentro de `allowed`. Si no viene en ninguno de los dos, la clave vale
    para toda la cuenta y el bucket hay que resolverlo por nombre.
    """
    datos_almacen = almacen(datos)
    permitido = datos_almacen.get("allowed")
    permitido = permitido if isinstance(permitido, dict) else {}
    return str(datos_almacen.get("bucketId")
               or permitido.get("bucketId") or "").strip()


def _clave(nombre):
    """Nombre de objeto de B2: el prefijo, sin barra inicial.

    La app trabaja con rutas absolutas (`/usuarios/<correo>/fotos`), pero en B2
    el nombre del objeto no lleva barra delante.
    """
    return str(nombre or "").lstrip("/")


def _fecha(marca):
    """Marca de B2 (ms desde 1970) como ISO corto, o None."""
    try:
        segundos = float(marca) / 1000.0
    except (TypeError, ValueError):
        return None
    if segundos <= 0:
        return None
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(segundos))


def _tamano(fichero):
    try:
        return int((fichero or {}).get("contentLength") or 0)
    except (TypeError, ValueError):
        return 0


def _anadir_carpeta(carpetas, vistas, entrada):
    """Apunta una carpeta una sola vez, venga de `files` o de `folders`."""
    nombre = str((entrada or {}).get("fileName") or "")
    clave = nombre.rstrip("/")
    if not clave or clave in vistas:
        return
    vistas.add(clave)
    carpetas.append(entrada)


class B2:
    """Lista, sube, descarga, borra y crea carpetas dentro de un bucket."""

    def __init__(self, key_id, app_key, bucket="", transporte=None, abrir=None):
        self.key_id = key_id
        self.app_key = app_key
        self.bucket = bucket
        self._transporte = transporte or _transporte_real
        self._abrir = abrir or _abrir_real
        self._auth = None       # respuesta de b2_authorize_account
        self._subida = None     # respuesta de b2_get_upload_url
        self._bucket = None     # (id, nombre)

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

    def bucket_resuelto(self):
        """(id, nombre) del bucket: el de la clave si esta restringida."""
        if self._bucket:
            return self._bucket
        datos = self.autorizar()
        datos_almacen = almacen(datos)
        propio = bucket_de_la_clave(datos)
        if propio:
            nombre = str(datos_almacen.get("bucketName") or "").strip()
            if nombre:
                self._bucket = (propio, nombre)
                return self._bucket

        pedido = str(self.bucket or "").strip()
        consulta = {"accountId": datos.get("accountId")}
        if propio:
            consulta["bucketId"] = propio
        else:
            if not pedido:
                raise ErrorCredenciales(
                    "la clave no esta restringida a un bucket y falta %s"
                    % VARIABLE_BUCKET)
            consulta["bucketName"] = pedido
        respuesta = self._reintentar(lambda: self._peticion(
            "b2_list_buckets", consulta))
        for item in respuesta.get("buckets") or []:
            identificador = str((item or {}).get("bucketId") or "")
            nombre = str((item or {}).get("bucketName") or "")
            if not nombre:
                continue
            if propio and identificador != propio:
                continue
            self._bucket = (identificador or propio, nombre)
            return self._bucket
        raise ErrorB2(0, "no se pudo resolver el nombre del bucket")

    def bucket_id(self):
        return self.bucket_resuelto()[0]

    def bucket_nombre(self):
        return self.bucket_resuelto()[1]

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
        """Sube un fichero completo en una sola peticion (bytes, sin disco).

        En B2 subir no reemplaza: crea una version nueva y la anterior sigue
        ocupando sitio. Aqui se apunta la version que habia y se borra despues,
        para que el nombre se comporte como un fichero unico.
        """
        clave = _clave(nombre)
        if len(datos) > LIMITE_FICHERO:
            raise ErrorB2(413, "archivo mayor de 150 MB")
        anterior = None if clave.endswith("/") else self._id_de(clave)
        subido = self._subir_ahora(clave, datos)
        if anterior:
            self._borrar_version(clave, anterior)
        return subido

    def _subir_ahora(self, clave, datos):
        def una_vez():
            subida = self.url_subida()
            estado, cuerpo = self._transporte(
                "POST", subida.get("uploadUrl"),
                {"Authorization": subida.get("authorizationToken"),
                 "Content-Type": TIPO,
                 # La barra NO se codifica: separa el prefijo del nombre.
                 "X-Bz-File-Name": urllib.parse.quote(clave),
                 "X-Bz-Content-Sha1": hashlib.sha1(datos).hexdigest()},
                datos)
            if estado != 200:
                raise ErrorB2(estado, cuerpo.decode(errors="ignore")[:300])
            return json.loads(cuerpo.decode() or "{}")
        return self._reintentar(una_vez)

    def _listar(self, prefijo, delimitador=None):
        """(ficheros, carpetas) bajo un prefijo, paginando."""
        clave = _clave(prefijo)
        if not clave:
            raise ErrorB2(0, "prefijo vacio: no se lista el bucket entero")
        # La barra final es lo que impide que el prefijo de un buzon se coma al
        # de otro: `usuarios/a@b.com` tambien empieza por `usuarios/a@b.com.mx`.
        if not clave.endswith("/"):
            clave += "/"
        ficheros = []
        carpetas = []
        vistas = set()
        siguiente = None
        for _ in range(MAX_PAGINAS):
            peticion = {"bucketId": self.bucket_id(), "prefix": clave,
                        "maxFileCount": LIMITE_LISTA}
            if delimitador:
                peticion["delimiter"] = delimitador
            if siguiente:
                peticion["startFileName"] = siguiente
            respuesta = self._reintentar(
                lambda: self._peticion("b2_list_file_names", peticion))
            for entrada in respuesta.get("files") or []:
                entrada = entrada if isinstance(entrada, dict) else {}
                nombre = str(entrada.get("fileName") or "")
                if not nombre:
                    continue
                # La v3 devuelve los prefijos de carpeta dentro de `files`,
                # terminados en barra, y sin `folders`. Nunca son ficheros.
                if nombre.endswith("/"):
                    _anadir_carpeta(carpetas, vistas, entrada)
                else:
                    ficheros.append(entrada)
            # Compatibilidad: versiones que si traen `folders` aparte.
            for carpeta in respuesta.get("folders") or []:
                carpeta = carpeta if isinstance(carpeta, dict) else {}
                nombre = str(carpeta.get("fileName") or "")
                if nombre:
                    _anadir_carpeta(carpetas, vistas, carpeta)
            siguiente = respuesta.get("nextFileName") or None
            if not siguiente:
                break
        return ficheros, carpetas

    def listar(self, prefijo):
        """Contenido inmediato de un prefijo: ficheros y carpetas.

        Cada entrada es {nombre (nombre completo en B2), carpeta, tamano,
        modificado, id}.
        """
        ficheros, carpetas = self._listar(prefijo, "/")
        salida = []
        for carpeta in carpetas:
            nombre = str((carpeta or {}).get("fileName") or "").rstrip("/")
            if nombre:
                salida.append({"nombre": nombre, "carpeta": True, "tamano": 0,
                               "modificado": None, "id": None})
        for fichero in ficheros:
            nombre = str((fichero or {}).get("fileName") or "")
            if not nombre or nombre.endswith("/"):
                continue
            salida.append({"nombre": nombre, "carpeta": False,
                           "tamano": _tamano(fichero),
                           "modificado": _fecha(fichero.get("uploadTimestamp")),
                           "id": fichero.get("fileId")})
        return salida

    def listar_recursivo(self, prefijo):
        """Todo el arbol bajo un prefijo, para calcular el uso.

        Los marcadores de carpeta (nombre acabado en `/`) salen como carpeta,
        nunca como fichero: el borrado los necesita para borrar la carpeta.
        """
        ficheros, carpetas = self._listar(prefijo, None)
        salida = []
        for fichero in ficheros:
            nombre = str((fichero or {}).get("fileName") or "")
            if not nombre or nombre.endswith("/"):
                continue
            salida.append({"nombre": nombre, "carpeta": False,
                           "tamano": _tamano(fichero),
                           "modificado": _fecha(fichero.get("uploadTimestamp")),
                           "id": fichero.get("fileId")})
        for carpeta in carpetas:
            nombre = str((carpeta or {}).get("fileName") or "")
            if not nombre:
                continue
            salida.append({"nombre": nombre, "carpeta": True,
                           "tamano": 0, "modificado": None,
                           "id": carpeta.get("fileId")})
        return salida

    def _id_de(self, nombre):
        """fileId de ese objeto exacto, o None si no esta."""
        clave = _clave(nombre)
        respuesta = self._reintentar(lambda: self._peticion(
            "b2_list_file_names",
            {"bucketId": self.bucket_id(), "prefix": clave,
             "startFileName": clave, "maxFileCount": 1}))
        for fichero in respuesta.get("files") or []:
            if str((fichero or {}).get("fileName") or "") == clave:
                return fichero.get("fileId")
        return None

    def existe(self, nombre):
        return self._id_de(nombre) is not None

    def crear_carpeta(self, nombre):
        """Crea la carpeta como objeto vacio acabado en barra (asi la ve B2)."""
        clave = _clave(nombre).rstrip("/")
        if not clave:
            raise ErrorB2(0, "carpeta sin nombre")
        return self.subir(clave + "/", b"")

    def asegurar_carpeta(self, nombre):
        """Crea la carpeta y no hace nada si ya existe."""
        clave = _clave(nombre).rstrip("/")
        if not clave:
            raise ErrorB2(0, "carpeta sin nombre")
        if not self.existe(clave + "/"):
            self.crear_carpeta(clave)

    def _borrar_version(self, nombre, file_id):
        """Borra una version. Si ya no esta, no es un fallo."""
        if not file_id:
            return False
        try:
            self._reintentar(lambda: self._peticion(
                "b2_delete_file_version",
                {"fileName": str(nombre), "fileId": str(file_id)}))
        except ErrorB2 as exc:
            if "file_not_present" in str(exc.mensaje).lower():
                return False
            raise
        return True

    def borrar(self, nombre):
        """Borra un fichero, o una carpeta con todo lo que cuelga de ella.

        En B2 una carpeta no existe: es el prefijo de sus ficheros. Se borran
        por tanto todas las versiones bajo `nombre/` y, si existe, el objeto con
        ese nombre exacto (el marcador de la carpeta o un fichero suelto).
        """
        clave = _clave(nombre)
        if not clave:
            raise ErrorB2(0, "no se borra la raiz")
        borrados = 0
        for fichero in self.listar_recursivo(clave + "/"):
            if self._borrar_version(fichero["nombre"], fichero.get("id")):
                borrados += 1
        if self._borrar_version(clave, self._id_de(clave)):
            borrados += 1
        return borrados

    def url_descarga(self, nombre):
        base = self.download_url()
        if not base:
            raise ErrorB2(0, "la autorizacion no trae downloadUrl")
        return "%s/file/%s/%s" % (
            base,
            urllib.parse.quote(self.bucket_nombre(), safe=""),
            urllib.parse.quote(_clave(nombre), safe="/"))

    def iter_descarga(self, nombre):
        """Suelta el fichero por trozos, sin cargarlo entero de golpe."""
        for intento in (1, 2):
            token = self.autorizar().get("authorizationToken")
            peticion = urllib.request.Request(
                self.url_descarga(nombre),
                headers={"Authorization": token}, method="GET")
            try:
                respuesta = self._abrir(peticion)
            except urllib.error.HTTPError as exc:
                if exc.code == 401 and intento == 1:
                    self.autorizar(recargar=True)
                    continue
                raise ErrorB2(exc.code, exc.read().decode(errors="ignore")[:300])
            try:
                estado = getattr(respuesta, "status", 200)
                if estado != 200:
                    raise ErrorB2(estado, "no se pudo descargar")
                while True:
                    trozo = respuesta.read(TROZO)
                    if not trozo:
                        break
                    yield trozo
            finally:
                try:
                    respuesta.close()
                except Exception:
                    pass
            return

    def descargar(self, nombre):
        """Bytes del fichero. La lectura va por trozos, igual que el flujo."""
        return b"".join(self.iter_descarga(nombre))


def desde_entorno(entorno=None):
    """Cliente con las credenciales de archivos. Falla claro si faltan."""
    fuente = os.environ if entorno is None else entorno
    valores = {}
    for nombre in VARIABLES:
        valor = (fuente.get(nombre) or "").strip()
        if not valor:
            raise ErrorCredenciales("falta la variable %s" % nombre)
        valores[nombre] = valor
    return B2(valores["B2_FILES_KEY_ID"], valores["B2_FILES_APP_KEY"],
              (fuente.get(VARIABLE_BUCKET) or "").strip())

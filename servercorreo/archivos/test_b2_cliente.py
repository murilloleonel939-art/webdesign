#!/usr/bin/env python3
"""Pruebas de la app de archivos sobre Backblaze B2, sin red.

Se inyecta un transporte falso (API) y un abridor falso (descarga), asi que
aqui se comprueba lo que se manda a B2 (URL, token, cabeceras, nombre de
fichero) y lo que se devuelve a la app, no lo que responda el servidor real.

    python3 -m unittest -v
"""

import hashlib
import io
import json
import unittest
import urllib.error

import b2_cliente
from b2_cliente import B2, ErrorB2, ErrorCredenciales, desde_entorno


def _json(cuerpo):
    if not cuerpo:
        return None
    try:
        return json.loads(cuerpo.decode())
    except (ValueError, AttributeError):
        return None


class TransporteFalso:
    """Guarda cada peticion y responde por NOMBRE DE ENDPOINT.

    La clave `upload` es la URL de subida que devuelve B2 (la del pod), que no
    lleva nombre de endpoint en la ruta.
    """

    def __init__(self, respuestas=None):
        self.respuestas = dict(respuestas or {})
        self.llamadas = []

    def __call__(self, metodo, url, cabeceras, cuerpo, timeout=120):
        self.llamadas.append({
            "metodo": metodo, "url": url,
            "cabeceras": dict(cabeceras or {}),
            "cuerpo": cuerpo,
            "json": _json(cuerpo),
        })
        endpoint = url.split("?")[0].rstrip("/").rsplit("/", 1)[-1]
        respuesta = self.respuestas.get(endpoint)
        if "/upload" in url and "upload" in self.respuestas:
            respuesta = self.respuestas["upload"]
        if respuesta is None:
            return 200, b"{}"
        if callable(respuesta):
            respuesta = respuesta(self.llamadas[-1])
        estado, datos = respuesta
        if callable(datos):
            datos = datos(self.llamadas[-1])
        if isinstance(datos, (dict, list)):
            datos = json.dumps(datos).encode()
        return estado, datos

    def buscar(self, trozo):
        return [c for c in self.llamadas if trozo in c["url"]]

    def ultima(self):
        return self.llamadas[-1] if self.llamadas else None


class AbridorFalso:
    """Responde a la descarga, con la respuesta o el error que se le de."""

    def __init__(self, respuestas):
        self.respuestas = list(respuestas)
        self.peticiones = []

    def __call__(self, peticion, timeout=300):
        self.peticiones.append(peticion)
        if not self.respuestas:
            raise AssertionError("descarga inesperada a %s" % peticion.full_url)
        siguiente = self.respuestas.pop(0)
        if isinstance(siguiente, Exception):
            raise siguiente
        return siguiente


class RespuestaFalsa:
    """Respuesta HTTP con lectura por trozos, como la de verdad."""

    def __init__(self, datos, estado=200):
        self._datos = datos
        self._pos = 0
        self.status = estado
        self.lecturas = []
        self.cerrada = False

    def read(self, cantidad=-1):
        self.lecturas.append(cantidad)
        if cantidad is None or cantidad < 0:
            trozo = self._datos[self._pos:]
        else:
            trozo = self._datos[self._pos:self._pos + cantidad]
        self._pos += len(trozo)
        return trozo

    def close(self):
        self.cerrada = True


AUTORIZACION = {
    "b2_authorize_account": (200, {
        "accountId": "cuenta1",
        "authorizationToken": "token-cuenta",
        "apiInfo": {"storageApi": {
            "apiUrl": "https://api001.backblazeb2.com",
            "downloadUrl": "https://f001.backblazeb2.com",
            "bucketId": "bucket-de-la-clave",
            "bucketName": "correo-archivos",
            "capabilities": ["listFiles", "writeFiles", "deleteFiles"],
        }},
    }),
}

SUBIDA = {"b2_get_upload_url": (200, {
    "uploadUrl": "https://pod001.backblazeb2.com/upload",
    "authorizationToken": "token-subida",
})}


def cliente(respuestas=None, abrir=None, bucket=""):
    transporte = TransporteFalso(dict(AUTORIZACION, **(respuestas or {})))
    cliente_b2 = B2("llave", "clave", bucket, transporte=transporte, abrir=abrir)
    return cliente_b2, transporte


RAIZ = "/usuarios/a@b.com"
CLAVE = "usuarios/a@b.com"


def error_http(estado, cuerpo=b'{"code":"unauthorized"}'):
    return urllib.error.HTTPError("https://f001.backblazeb2.com", estado,
                                  "error", {}, io.BytesIO(cuerpo))


class AutorizacionTest(unittest.TestCase):

    def test_manda_la_clave_en_basic(self):
        b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": []}),
        })
        b2.listar(RAIZ + "/")
        primera = transporte.llamadas[0]
        self.assertIn("/b2api/v3/b2_authorize_account", primera["url"])
        self.assertEqual(primera["cabeceras"]["Authorization"],
                         "Basic bGxhdmU6Y2xhdmU=")  # llave:clave

    def test_token_cacheado(self):
        b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": []}),
        })
        b2.listar(RAIZ + "/")
        b2.listar(RAIZ + "/")
        # 1 autorizacion + 2 listados
        self.assertEqual(len(transporte.buscar("b2_authorize_account")), 1)
        self.assertEqual(len(transporte.buscar("b2_list_file_names")), 2)
        self.assertEqual(transporte.ultima()["cabeceras"]["Authorization"],
                         "token-cuenta")

    def test_autorizacion_rechazada(self):
        b2, _ = cliente({"b2_authorize_account": (401, b'{"code":"bad"}')})
        with self.assertRaises(ErrorB2) as ctx:
            b2.listar(RAIZ + "/")
        self.assertEqual(ctx.exception.estado, 401)

    def test_autorizacion_sin_token_ni_url(self):
        b2, _ = cliente({"b2_authorize_account": (200, {"accountId": "x"})})
        with self.assertRaises(ErrorB2):
            b2.listar(RAIZ + "/")

    def test_bucket_de_la_clave_no_consulta_buckets(self):
        b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": []}),
        })
        self.assertEqual(b2.bucket_id(), "bucket-de-la-clave")
        self.assertEqual(b2.bucket_nombre(), "correo-archivos")
        self.assertEqual(transporte.buscar("b2_list_buckets"), [])

    def test_clave_libre_resuelve_bucket_por_nombre(self):
        b2, transporte = cliente({
            "b2_authorize_account": (200, {
                "accountId": "cuenta1",
                "authorizationToken": "token-cuenta",
                "apiInfo": {"storageApi": {
                    "apiUrl": "https://api001.backblazeb2.com",
                    "downloadUrl": "https://f001.backblazeb2.com",
                }},
            }),
            "b2_list_buckets": (200, {"buckets": [
                {"bucketId": "b-archivos", "bucketName": "correo-archivos"}]}),
        }, bucket="correo-archivos")
        self.assertEqual(b2.bucket_id(), "b-archivos")
        consulta = transporte.buscar("b2_list_buckets")[0]["json"]
        self.assertEqual(consulta["bucketName"], "correo-archivos")

    def test_clave_libre_sin_bucket_falla(self):
        b2, _ = cliente({
            "b2_authorize_account": (200, {
                "accountId": "cuenta1",
                "authorizationToken": "token-cuenta",
                "apiInfo": {"storageApi": {
                    "apiUrl": "https://api001.backblazeb2.com",
                    "downloadUrl": "https://f001.backblazeb2.com",
                }},
            }),
        })
        with self.assertRaises(ErrorCredenciales):
            b2.listar(RAIZ + "/")

    def test_bucket_inexistente(self):
        b2, _ = cliente({
            "b2_authorize_account": (200, {
                "accountId": "cuenta1",
                "authorizationToken": "token-cuenta",
                "apiInfo": {"storageApi": {
                    "apiUrl": "https://api001.backblazeb2.com",
                    "downloadUrl": "https://f001.backblazeb2.com",
                }},
            }),
            "b2_list_buckets": (200, {"buckets": []}),
        }, bucket="correo-archivos")
        with self.assertRaises(ErrorB2):
            b2.bucket_id()


class ListarTest(unittest.TestCase):

    def test_separa_carpetas_y_ficheros(self):
        b2, transporte = cliente({
            "b2_list_file_names": (200, {
                "files": [{"fileName": CLAVE + "/nota.txt",
                           "contentLength": 12, "fileId": "id-1",
                           "uploadTimestamp": 1700000000000}],
                "folders": [{"fileName": CLAVE + "/fotos/"}],
            }),
        })
        entradas = b2.listar(CLAVE + "/")
        self.assertEqual([e["nombre"] for e in entradas],
                         [CLAVE + "/fotos", CLAVE + "/nota.txt"])
        carpeta, fichero = entradas
        self.assertTrue(carpeta["carpeta"])
        self.assertEqual(carpeta["tamano"], 0)
        self.assertIsNone(carpeta["modificado"])
        self.assertFalse(fichero["carpeta"])
        self.assertEqual(fichero["tamano"], 12)
        self.assertEqual(fichero["id"], "id-1")
        self.assertTrue(fichero["modificado"].startswith("2023-11-1"))

        peticion = transporte.buscar("b2_list_file_names")[0]["json"]
        # Sin barra delante y con delimitador: carpetas, no todo el arbol.
        self.assertEqual(peticion["prefix"], "usuarios/a@b.com/")
        self.assertEqual(peticion["delimiter"], "/")

    def test_pagina(self):
        paginas = iter([
            {"files": [{"fileName": CLAVE + "/uno"}], "nextFileName": "siguiente"},
            {"files": [{"fileName": CLAVE + "/dos"}]},
        ])
        b2, transporte = cliente({
            "b2_list_file_names": lambda _llamada: (200, next(paginas)),
        })
        entradas = b2.listar(CLAVE + "/")
        self.assertEqual([e["nombre"] for e in entradas],
                         [CLAVE + "/uno", CLAVE + "/dos"])
        self.assertEqual(
            transporte.buscar("b2_list_file_names")[1]["json"]["startFileName"],
            "siguiente")

    def test_recursivo_suma_el_arbol(self):
        b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": [
                {"fileName": CLAVE + "/fotos/uno", "contentLength": 10},
                {"fileName": CLAVE + "/fotos/dos", "contentLength": 32},
                {"fileName": CLAVE + "/nota", "contentLength": 8},
            ]}),
        })
        entradas = b2.listar_recursivo(CLAVE + "/")
        self.assertEqual(len(entradas), 3)
        self.assertNotIn("delimiter",
                         transporte.buscar("b2_list_file_names")[0]["json"])

    def test_v3_carpetas_en_files_sin_folders(self):
        # La v3 devuelve el prefijo de carpeta dentro de `files`, sin `folders`.
        b2, _ = cliente({
            "b2_list_file_names": (200, {"files": [
                {"fileName": CLAVE + "/fotos/"},
                {"fileName": CLAVE + "/nota.txt", "contentLength": 12,
                 "fileId": "id-1"},
            ]}),
        })
        entradas = b2.listar(CLAVE + "/")
        self.assertEqual([(e["nombre"], e["carpeta"]) for e in entradas],
                         [(CLAVE + "/fotos", True), (CLAVE + "/nota.txt", False)])
        self.assertNotIn(CLAVE + "/fotos/",
                         [e["nombre"] for e in entradas])

    def test_carpeta_en_files_y_folders_no_se_duplica(self):
        b2, _ = cliente({
            "b2_list_file_names": (200, {
                "files": [
                    {"fileName": CLAVE + "/fotos/"},
                    {"fileName": CLAVE + "/nota.txt"},
                ],
                "folders": [{"fileName": CLAVE + "/fotos/"}],
            }),
        })
        entradas = b2.listar(CLAVE + "/")
        self.assertEqual([e["nombre"] for e in entradas],
                         [CLAVE + "/fotos", CLAVE + "/nota.txt"])
        self.assertEqual(sum(1 for e in entradas if e["carpeta"]), 1)

    def test_recursivo_no_devuelve_marcadores_como_fichero(self):
        b2, _ = cliente({
            "b2_list_file_names": (200, {"files": [
                {"fileName": CLAVE + "/fotos/", "fileId": "marcador"},
                {"fileName": CLAVE + "/fotos/uno", "contentLength": 10},
                {"fileName": CLAVE + "/fotos/dos", "contentLength": 32},
            ]}),
        })
        entradas = b2.listar_recursivo(CLAVE + "/")
        self.assertEqual(
            [e["nombre"] for e in entradas if not e["carpeta"]],
            [CLAVE + "/fotos/uno", CLAVE + "/fotos/dos"])
        self.assertTrue(all(not e["nombre"].endswith("/")
                            for e in entradas if not e["carpeta"]))
        carpetas = [e for e in entradas if e["carpeta"]]
        self.assertEqual([e["nombre"] for e in carpetas], [CLAVE + "/fotos/"])
        self.assertEqual(carpetas[0]["id"], "marcador")

    def test_pagina_carpetas_en_files(self):
        paginas = iter([
            {"files": [{"fileName": CLAVE + "/fotos/"}],
             "nextFileName": "siguiente"},
            {"files": [{"fileName": CLAVE + "/nota.txt"}],
             "folders": [{"fileName": CLAVE + "/docs/"}]},
        ])
        b2, transporte = cliente({
            "b2_list_file_names": lambda _llamada: (200, next(paginas)),
        })
        entradas = b2.listar(CLAVE + "/")
        self.assertEqual([(e["nombre"], e["carpeta"]) for e in entradas],
                         [(CLAVE + "/fotos", True), (CLAVE + "/docs", True),
                          (CLAVE + "/nota.txt", False)])
        self.assertEqual(
            transporte.buscar("b2_list_file_names")[1]["json"]["startFileName"],
            "siguiente")

    def test_limpia_la_barra_inicial(self):
        b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": []}),
        })
        b2.listar(RAIZ + "/fotos")
        self.assertEqual(
            transporte.buscar("b2_list_file_names")[0]["json"]["prefix"],
            CLAVE + "/fotos/")

    def test_el_prefijo_no_se_come_al_de_otro_buzon(self):
        # `usuarios/a@b.com` es prefijo de `usuarios/a@b.com.mx`: sin barra
        # final, el uso (y el listado) de un buzon incluiria al otro.
        b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": []}),
        })
        b2.listar_recursivo(RAIZ)
        self.assertEqual(
            transporte.buscar("b2_list_file_names")[0]["json"]["prefix"],
            CLAVE + "/")

    def test_no_lista_el_bucket_entero(self):
        b2, _ = cliente()
        with self.assertRaises(ErrorB2):
            b2.listar("")
        with self.assertRaises(ErrorB2):
            b2.listar_recursivo("/")

    def test_error_de_api_lleva_estado(self):
        b2, _ = cliente({"b2_list_file_names": (500, b'{"code":"internal"}')})
        with self.assertRaises(ErrorB2) as ctx:
            b2.listar(CLAVE + "/")
        self.assertEqual(ctx.exception.estado, 500)

    def test_reautoriza_tras_401(self):
        respuestas = iter([
            (401, {"code": "expired_auth_token"}),
            (200, {"files": []}),
        ])
        b2, transporte = cliente({
            "b2_list_file_names": lambda _llamada: next(respuestas),
        })
        self.assertEqual(b2.listar(CLAVE + "/"), [])
        self.assertEqual(len(transporte.buscar("b2_authorize_account")), 2)


class SubirTest(unittest.TestCase):

    def test_manda_sha1_y_nombre_codificado(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "upload": (200, {"fileId": "nuevo"}),
        }))
        b2.subir(CLAVE + "/foto 1.jpg", b"hola")
        llamada = transporte.buscar("/upload")[0]
        self.assertEqual(llamada["cabeceras"]["X-Bz-File-Name"],
                         "usuarios/a%40b.com/foto%201.jpg")
        self.assertEqual(llamada["cabeceras"]["X-Bz-Content-Sha1"],
                         hashlib.sha1(b"hola").hexdigest())
        self.assertEqual(llamada["cabeceras"]["Content-Type"],
                         "application/octet-stream")
        self.assertEqual(llamada["cabeceras"]["Authorization"], "token-subida")
        self.assertEqual(llamada["cuerpo"], b"hola")

    def test_url_de_subida_cacheada(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "upload": (200, {"fileId": "nuevo"}),
        }))
        b2.subir(CLAVE + "/uno", b"a")
        b2.subir(CLAVE + "/dos", b"b")
        self.assertEqual(len(transporte.buscar("b2_get_upload_url")), 1)
        self.assertEqual(len(transporte.buscar("/upload")), 2)

    def test_rechaza_mas_de_150_mb(self):
        b2, transporte = cliente(SUBIDA)
        with self.assertRaises(ErrorB2) as ctx:
            b2.subir(CLAVE + "/grande.bin", b"x" * (150 * 1024 * 1024 + 1))
        self.assertEqual(ctx.exception.estado, 413)
        self.assertEqual(transporte.llamadas, [])

    def test_justo_en_el_limite_entra(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "upload": (200, {"fileId": "nuevo"}),
        }))
        b2.subir(CLAVE + "/limite.bin", b"x" * (150 * 1024 * 1024))
        self.assertEqual(len(transporte.buscar("/upload")), 1)

    def test_reemplaza_la_version_anterior(self):
        def listar(llamada):
            if llamada["json"]["prefix"] == CLAVE + "/nota.txt":
                return 200, {"files": [
                    {"fileName": CLAVE + "/nota.txt", "fileId": "viejo"}]}
            return 200, {"files": []}

        b2, transporte = cliente(dict(SUBIDA, **{
            "b2_list_file_names": listar,
            "upload": (200, {"fileId": "nuevo"}),
            "b2_delete_file_version": (200, {}),
        }))
        b2.subir(CLAVE + "/nota.txt", b"otra vez")
        self.assertEqual(
            transporte.buscar("b2_delete_file_version")[0]["json"],
            {"fileName": CLAVE + "/nota.txt", "fileId": "viejo"})

    def test_fichero_nuevo_no_borra_nada(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "b2_list_file_names": (200, {"files": []}),
            "upload": (200, {"fileId": "nuevo"}),
        }))
        b2.subir(CLAVE + "/nuevo.txt", b"a")
        self.assertEqual(transporte.buscar("b2_delete_file_version"), [])

    def test_crear_carpeta_no_borra_el_marcador(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "upload": (200, {"fileId": "marcador"}),
        }))
        b2.crear_carpeta(CLAVE + "/fotos")
        self.assertEqual(transporte.buscar("b2_list_file_names"), [])
        self.assertEqual(transporte.buscar("b2_delete_file_version"), [])

    def test_error_de_subida(self):
        b2, _ = cliente(dict(SUBIDA, **{
            "upload": (503, b'{"code":"service_unavailable"}'),
        }))
        with self.assertRaises(ErrorB2) as ctx:
            b2.subir(CLAVE + "/uno", b"a")
        self.assertEqual(ctx.exception.estado, 503)


class CarpetaTest(unittest.TestCase):

    def test_crear_carpeta_sube_marcador_vacio(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "upload": (200, {"fileId": "marcador"}),
        }))
        b2.crear_carpeta(CLAVE + "/fotos/")
        llamada = transporte.buscar("/upload")[0]
        self.assertEqual(llamada["cabeceras"]["X-Bz-File-Name"],
                         "usuarios/a%40b.com/fotos/")
        self.assertEqual(llamada["cuerpo"], b"")

    def test_crear_carpeta_sin_nombre_falla(self):
        b2, _ = cliente(SUBIDA)
        with self.assertRaises(ErrorB2):
            b2.crear_carpeta("/")

    def test_asegurar_carpeta_no_repite(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "b2_list_file_names": (200, {"files": [
                {"fileName": CLAVE + "/fotos/", "fileId": "marcador"}]}),
            "upload": (200, {"fileId": "otro"}),
        }))
        b2.asegurar_carpeta(CLAVE + "/fotos")
        self.assertEqual(transporte.buscar("/upload"), [])

    def test_asegurar_carpeta_crea_si_falta(self):
        b2, transporte = cliente(dict(SUBIDA, **{
            "b2_list_file_names": (200, {"files": []}),
            "upload": (200, {"fileId": "marcador"}),
        }))
        b2.asegurar_carpeta(CLAVE + "/fotos")
        self.assertEqual(len(transporte.buscar("/upload")), 1)

    def test_existe_solo_con_el_nombre_exacto(self):
        b2, _ = cliente({
            # El primer nombre devuelto no es el que se busca: no existe.
            "b2_list_file_names": (200, {"files": [
                {"fileName": CLAVE + "/nota.txt.bak", "fileId": "otro"}]}),
        })
        self.assertFalse(b2.existe(CLAVE + "/nota.txt"))


def catalogo(ficheros):
    """Respuesta de `b2_list_file_names` que respeta el prefijo, como B2."""

    def responder(llamada):
        prefijo = llamada["json"]["prefix"]
        return 200, {"files": [f for f in ficheros
                               if f["fileName"].startswith(prefijo)]}
    return responder


class BorrarTest(unittest.TestCase):

    FICHEROS = [
        {"fileName": CLAVE + "/fotos/", "fileId": "marcador"},
        {"fileName": CLAVE + "/fotos/uno", "fileId": "id-1"},
        {"fileName": CLAVE + "/fotos/dos", "fileId": "id-2"},
        {"fileName": CLAVE + "/nota.txt", "fileId": "id-9"},
    ]

    def test_borrar_carpeta_borra_todo_el_prefijo(self):
        b2, transporte = cliente({
            "b2_list_file_names": catalogo(self.FICHEROS),
            "b2_delete_file_version": (200, {}),
        })
        self.assertEqual(b2.borrar(CLAVE + "/fotos"), 3)
        borrados = sorted(
            llamada["json"]["fileName"]
            for llamada in transporte.buscar("b2_delete_file_version"))
        self.assertEqual(borrados, sorted([
            CLAVE + "/fotos/", CLAVE + "/fotos/uno", CLAVE + "/fotos/dos"]))
        uno = [c for c in transporte.buscar("b2_delete_file_version")
               if c["json"]["fileName"] == CLAVE + "/fotos/uno"][0]
        self.assertEqual(uno["json"]["fileId"], "id-1")

    def test_borrar_fichero_suelto(self):
        b2, transporte = cliente({
            "b2_list_file_names": catalogo(self.FICHEROS),
            "b2_delete_file_version": (200, {}),
        })
        self.assertEqual(b2.borrar(CLAVE + "/nota.txt"), 1)
        self.assertEqual(
            transporte.buscar("b2_delete_file_version")[0]["json"],
            {"fileName": CLAVE + "/nota.txt", "fileId": "id-9"})

    def test_borrar_lo_que_no_esta_no_falla(self):
        b2, transporte = cliente({
            "b2_list_file_names": catalogo(self.FICHEROS),
        })
        self.assertEqual(b2.borrar(CLAVE + "/fantasma"), 0)
        self.assertEqual(transporte.buscar("b2_delete_file_version"), [])

    def test_borrar_version_ya_ausente_no_falla(self):
        b2, _ = cliente({
            "b2_list_file_names": catalogo(self.FICHEROS),
            "b2_delete_file_version": (400, b'{"code":"file_not_present"}'),
        })
        self.assertEqual(b2.borrar(CLAVE + "/uno"), 0)

    def test_no_borra_la_raiz(self):
        b2, _ = cliente()
        with self.assertRaises(ErrorB2):
            b2.borrar("/")


class DescargarTest(unittest.TestCase):

    def setUp(self):
        anterior = b2_cliente.TROZO
        b2_cliente.TROZO = 3
        self.addCleanup(setattr, b2_cliente, "TROZO", anterior)

    def test_lee_por_trozos(self):
        respuesta = RespuestaFalsa(b"abcdefgh")
        abrir = AbridorFalso([respuesta])
        b2, _ = cliente(abrir=abrir)
        self.assertEqual(b2.descargar(CLAVE + "/foto 1.jpg"), b"abcdefgh")
        # Varias lecturas de como mucho TROZO: no se pide todo de golpe.
        self.assertGreater(len(respuesta.lecturas), 1)
        self.assertTrue(all(n == 3 for n in respuesta.lecturas))
        self.assertTrue(respuesta.cerrada)

    def test_url_y_token(self):
        abrir = AbridorFalso([RespuestaFalsa(b"x")])
        b2, _ = cliente(abrir=abrir)
        b2.descargar(CLAVE + "/foto 1.jpg")
        peticion = abrir.peticiones[0]
        self.assertEqual(
            peticion.full_url,
            "https://f001.backblazeb2.com/file/correo-archivos/"
            "usuarios/a%40b.com/foto%201.jpg")
        self.assertEqual(peticion.get_header("Authorization"), "token-cuenta")

    def test_reautoriza_tras_401(self):
        abrir = AbridorFalso([error_http(401), RespuestaFalsa(b"ok")])
        b2, transporte = cliente(abrir=abrir)
        self.assertEqual(b2.descargar(CLAVE + "/uno"), b"ok")
        self.assertEqual(len(transporte.buscar("b2_authorize_account")), 2)

    def test_error_de_descarga(self):
        abrir = AbridorFalso([error_http(404, b'{"code":"not_found"}')])
        b2, _ = cliente(abrir=abrir)
        with self.assertRaises(ErrorB2) as ctx:
            b2.descargar(CLAVE + "/uno")
        self.assertEqual(ctx.exception.estado, 404)


class EntornoTest(unittest.TestCase):

    def test_lee_las_tres_variables(self):
        b2 = desde_entorno({"B2_FILES_KEY_ID": " id ",
                            "B2_FILES_APP_KEY": " clave ",
                            "B2_BUCKET": " correo-archivos "})
        self.assertEqual(b2.key_id, "id")
        self.assertEqual(b2.app_key, "clave")
        self.assertEqual(b2.bucket, "correo-archivos")

    def test_bucket_opcional(self):
        b2 = desde_entorno({"B2_FILES_KEY_ID": "id",
                            "B2_FILES_APP_KEY": "clave"})
        self.assertEqual(b2.bucket, "")

    def test_falta_variable(self):
        for falta in ("B2_FILES_KEY_ID", "B2_FILES_APP_KEY"):
            entorno = {"B2_FILES_KEY_ID": "id", "B2_FILES_APP_KEY": "clave"}
            entorno.pop(falta)
            with self.assertRaises(ErrorCredenciales) as ctx:
                desde_entorno(entorno)
            self.assertIn(falta, str(ctx.exception))


if __name__ == "__main__":
    unittest.main()

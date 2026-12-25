#!/usr/bin/env python3
"""Pruebas del cliente de Backblaze B2, sin red.

Se inyecta un transporte falso: aqui se comprueba que se manda lo que pide la
API de B2 (URL, token, cabeceras y nombre del fichero), no lo que responda el
servidor de verdad.

    python3 -m unittest -v
"""

import base64
import hashlib
import json
import unittest
import urllib.parse

import b2_subida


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
        self.respuestas = respuestas or {}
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
        if respuesta is None and "/upload" in url:
            respuesta = self.respuestas.get("upload")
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


AUTORIZACION = {
    "b2_authorize_account": (200, {
        "accountId": "cuenta1",
        "authorizationToken": "token-cuenta",
        "apiInfo": {"storageApi": {
            "apiUrl": "https://api001.backblazeb2.com",
            "downloadUrl": "https://f001.backblazeb2.com",
            "bucketId": "bucket-de-la-clave",
            "bucketName": "correo-backup",
            "capabilities": ["listFiles", "writeFiles", "deleteFiles"],
        }},
    }),
}


def cliente(respuestas=None, bucket=""):
    datos = dict(AUTORIZACION)
    datos.update(respuestas or {})
    transporte = TransporteFalso(datos)
    return b2_subida.B2("key-id", "app-key", bucket, transporte=transporte), transporte


class AutorizacionTest(unittest.TestCase):
    """La app-key se canjea por el token de cuenta, y se cachea."""

    def test_manda_la_credencial_basica(self):
        cliente_b2, transporte = cliente()
        cliente_b2.autorizar()
        llamada = transporte.buscar("b2_authorize_account")[0]
        esperado = base64.b64encode(b"key-id:app-key").decode()
        self.assertEqual(llamada["cabeceras"]["Authorization"],
                         "Basic " + esperado)

    def test_se_pide_una_sola_vez(self):
        cliente_b2, transporte = cliente()
        cliente_b2.autorizar()
        cliente_b2.autorizar()
        self.assertEqual(len(transporte.buscar("b2_authorize_account")), 1)

    def test_lee_api_y_download_url(self):
        cliente_b2, _ = cliente()
        self.assertEqual(cliente_b2.api_url(), "https://api001.backblazeb2.com")
        self.assertEqual(cliente_b2.download_url(), "https://f001.backblazeb2.com")

    def test_acepta_el_formato_plano_de_las_versiones_viejas(self):
        plano = (200, {"authorizationToken": "t",
                       "apiUrl": "https://api002.backblazeb2.com/",
                       "downloadUrl": "https://f002.backblazeb2.com",
                       "allowed": {"bucketId": "b9", "bucketName": "otro"}})
        cliente_b2, _ = cliente({"b2_authorize_account": plano})
        self.assertEqual(cliente_b2.api_url(), "https://api002.backblazeb2.com")
        self.assertEqual(cliente_b2.bucket_id(), "b9")

    def test_una_respuesta_sin_token_es_error(self):
        cliente_b2, _ = cliente({"b2_authorize_account": (200, {"apiUrl": "x"})})
        with self.assertRaises(b2_subida.ErrorB2):
            cliente_b2.autorizar()

    def test_un_fallo_de_autorizacion_lleva_el_codigo(self):
        cliente_b2, _ = cliente({"b2_authorize_account": (401, b"nope")})
        with self.assertRaises(b2_subida.ErrorB2) as ctx:
            cliente_b2.autorizar()
        self.assertEqual(ctx.exception.estado, 401)


class BucketTest(unittest.TestCase):
    """Si la clave trae bucket se usa; si no, se resuelve por B2_BUCKET."""

    def test_la_clave_de_bucket_manda(self):
        cliente_b2, transporte = cliente(
            {"b2_list_buckets": (200, {"buckets": []})}, bucket="ignorado")
        self.assertEqual(cliente_b2.bucket_id(), "bucket-de-la-clave")
        self.assertEqual(transporte.buscar("b2_list_buckets"), [])

    def test_la_clave_con_storage_api_y_allowed_en_la_raiz(self):
        """v3 anida las URLs en apiInfo.storageApi y deja `allowed` en la raiz."""
        anidada = (200, {
            "accountId": "cuenta1",
            "authorizationToken": "token-cuenta",
            "allowed": {"bucketId": "bucket-raiz", "bucketName": "correo-backup"},
            "apiInfo": {"storageApi": {
                "apiUrl": "https://api001.backblazeb2.com",
                "downloadUrl": "https://f001.backblazeb2.com"}},
        })
        cliente_b2, transporte = cliente({
            "b2_authorize_account": anidada,
            "b2_list_buckets": (200, {"buckets": []}),
        }, bucket="otro-bucket")
        self.assertEqual(cliente_b2.bucket_id(), "bucket-raiz")
        self.assertEqual(transporte.buscar("b2_list_buckets"), [])

    def test_sin_bucket_en_la_clave_se_busca_por_nombre(self):
        plano = (200, {"authorizationToken": "t",
                       "apiUrl": "https://api002.backblazeb2.com",
                       "downloadUrl": "https://f002.backblazeb2.com",
                       "accountId": "cuenta1"})
        cliente_b2, transporte = cliente({
            "b2_authorize_account": plano,
            "b2_list_buckets": (200, {"buckets": [
                {"bucketName": "correo-backup", "bucketId": "b7"}]}),
        }, bucket="correo-backup")
        self.assertEqual(cliente_b2.bucket_id(), "b7")
        peticion = transporte.buscar("b2_list_buckets")[0]
        self.assertEqual(peticion["json"]["bucketName"], "correo-backup")

    def test_sin_bucket_y_sin_variable_avisa(self):
        plano = (200, {"authorizationToken": "t",
                       "apiUrl": "https://api002.backblazeb2.com",
                       "downloadUrl": "https://f002.backblazeb2.com"})
        cliente_b2, _ = cliente({"b2_authorize_account": plano})
        with self.assertRaises(b2_subida.ErrorCredenciales):
            cliente_b2.bucket_id()

    def test_un_bucket_que_no_existe_es_error(self):
        plano = (200, {"authorizationToken": "t",
                       "apiUrl": "https://api002.backblazeb2.com",
                       "downloadUrl": "https://f002.backblazeb2.com",
                       "accountId": "cuenta1"})
        cliente_b2, _ = cliente({
            "b2_authorize_account": plano,
            "b2_list_buckets": (200, {"buckets": []}),
        }, bucket="no-existe")
        with self.assertRaises(b2_subida.ErrorB2):
            cliente_b2.bucket_id()


class SubirTest(unittest.TestCase):
    """La subida va en una peticion, con el sha1 del contenido."""

    def setUp(self):
        self.cliente, self.transporte = cliente({
            "b2_get_upload_url": (200, {
                "uploadUrl": "https://pod001.backblazeb2.com/b2api/v3/upload",
                "authorizationToken": "token-subida"}),
        })

    def test_pide_la_url_de_subida_con_el_bucket(self):
        self.cliente.subir("backups/2026-12-12/a.tar.gz", b"abc")
        peticion = self.transporte.buscar("b2_get_upload_url")[0]
        self.assertEqual(peticion["json"], {"bucketId": "bucket-de-la-clave"})
        self.assertEqual(peticion["cabeceras"]["Authorization"], "token-cuenta")

    def test_manda_nombre_token_tipo_y_sha1(self):
        datos = b"contenido del archivo"
        self.cliente.subir("backups/2026-12-12/ana@d.tld.tar.gz", datos)
        subida = self.transporte.buscar("/upload")[-1]
        self.assertEqual(subida["cuerpo"], datos)
        self.assertEqual(subida["cabeceras"]["Authorization"], "token-subida")
        self.assertEqual(subida["cabeceras"]["Content-Type"],
                         "application/octet-stream")
        self.assertEqual(subida["cabeceras"]["X-Bz-Content-Sha1"],
                         hashlib.sha1(datos).hexdigest())

    def test_el_nombre_va_codificado_pero_con_las_barras(self):
        self.cliente.subir("backups/2026-12-12/ana piña@d.tld.tar.gz", b"x")
        subida = self.transporte.buscar("/upload")[-1]
        esperado = urllib.parse.quote("backups/2026-12-12/ana piña@d.tld.tar.gz")
        self.assertEqual(subida["cabeceras"]["X-Bz-File-Name"], esperado)
        self.assertIn("/2026-12-12/", subida["cabeceras"]["X-Bz-File-Name"])

    def test_un_401_reautoriza_y_reintenta_una_vez(self):
        vistas = []

        def responde_401_y_luego_ok(llamada):
            vistas.append(llamada)
            if len(vistas) == 1:
                return 401, b"expired_token"
            return 200, {"fileId": "f1"}

        cliente_b2, transporte = cliente({
            "b2_get_upload_url": (200, {
                "uploadUrl": "https://pod001/upload",
                "authorizationToken": "token-subida"}),
            "upload": responde_401_y_luego_ok,
        })
        self.assertEqual(cliente_b2.subir("a.tar.gz", b"x"), {"fileId": "f1"})
        self.assertEqual(len(transporte.buscar("b2_authorize_account")), 2)

    def test_un_error_de_la_api_lleva_el_codigo(self):
        cliente_b2, _ = cliente({
            "b2_get_upload_url": (200, {
                "uploadUrl": "https://pod001/upload",
                "authorizationToken": "token-subida"}),
            "upload": (503, b"busy"),
        })
        with self.assertRaises(b2_subida.ErrorB2) as ctx:
            cliente_b2.subir("a.tar.gz", b"x")
        self.assertEqual(ctx.exception.estado, 503)


class ListarTest(unittest.TestCase):
    """En B2 no hay carpetas: los prefijos pueden venir en `files` o `folders`."""

    def test_devuelve_los_prefijos_de_dia(self):
        cliente_b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": [], "folders": [
                {"fileName": "backups/2026-12-11/"},
                {"fileName": "backups/2026-12-12/"}]}),
        })
        self.assertEqual(cliente_b2.carpetas("backups/"),
                         ["backups/2026-12-11/", "backups/2026-12-12/"])
        peticion = transporte.buscar("b2_list_file_names")[0]
        self.assertEqual(peticion["json"]["delimiter"], "/")
        self.assertEqual(peticion["json"]["prefix"], "backups/")

    def test_v3_devuelve_los_prefijos_que_vienen_en_files(self):
        cliente_b2, _ = cliente({
            "b2_list_file_names": (200, {"files": [
                {"fileName": "backups/2026-12-11/", "fileId": "f1"},
                {"fileName": "backups/2026-12-12/", "fileId": "f2"},
                {"fileName": "backups/suelto.tar.gz", "fileId": "f3"}],
                "folders": []}),
        })
        self.assertEqual(cliente_b2.carpetas("backups/"),
                         ["backups/2026-12-11/", "backups/2026-12-12/"])

    def test_no_devuelve_ficheros_normales_ni_duplicados(self):
        cliente_b2, _ = cliente({
            "b2_list_file_names": (200, {"files": [
                {"fileName": "backups/2026-12-11/"},
                {"fileName": "backups/2026-12-11/a.tar.gz", "fileId": "f1"}],
                "folders": [{"fileName": "backups/2026-12-11/"},
                            {"fileName": "backups/2026-12-12/"}]}),
        })
        self.assertEqual(cliente_b2.carpetas("backups/"),
                         ["backups/2026-12-11/", "backups/2026-12-12/"])

    def test_carpetas_pagina_con_next_file_name(self):
        paginas = []

        def pagina(llamada):
            paginas.append(llamada)
            if len(paginas) == 1:
                return {"files": [{"fileName": "backups/2026-12-11/"}],
                        "nextFileName": "backups/2026-12-11/"}
            return {"files": [{"fileName": "backups/2026-12-12/"}]}

        cliente_b2, transporte = cliente({"b2_list_file_names": (200, pagina)})
        self.assertEqual(cliente_b2.carpetas("backups/"), [
            "backups/2026-12-11/", "backups/2026-12-12/"])
        segunda = transporte.buscar("b2_list_file_names")[1]
        self.assertEqual(segunda["json"]["startFileName"],
                         "backups/2026-12-11/")

    def test_lista_ficheros_con_su_id(self):
        cliente_b2, transporte = cliente({
            "b2_list_file_names": (200, {"files": [
                {"fileName": "backups/2026-12-12/a.tar.gz", "fileId": "f1"},
                {"fileName": "backups/2026-12-12/b.tar.gz", "fileId": "f2"}]}),
        })
        self.assertEqual(cliente_b2.listar("backups/2026-12-12/"),
                         [{"nombre": "backups/2026-12-12/a.tar.gz", "id": "f1"},
                          {"nombre": "backups/2026-12-12/b.tar.gz", "id": "f2"}])
        peticion = transporte.buscar("b2_list_file_names")[0]
        self.assertNotIn("delimiter", peticion["json"])

    def test_pagina_con_next_file_name(self):
        respuestas = []

        def pagina(llamada):
            respuestas.append(llamada)
            if len(respuestas) == 1:
                return {"files": [{"fileName": "a", "fileId": "1"}],
                        "nextFileName": "b"}
            return {"files": [{"fileName": "b", "fileId": "2"}]}

        cliente_b2, transporte = cliente({"b2_list_file_names": (200, pagina)})
        self.assertEqual([f["nombre"] for f in cliente_b2.listar("p/")],
                         ["a", "b"])
        segunda = transporte.buscar("b2_list_file_names")[1]
        self.assertEqual(segunda["json"]["startFileName"], "b")

    def test_un_fallo_de_verdad_se_lanza(self):
        cliente_b2, _ = cliente({"b2_list_file_names": (500, b"boom")})
        with self.assertRaises(b2_subida.ErrorB2):
            cliente_b2.listar("backups/")

    def test_lista_versiones_con_nombre_id_y_sello(self):
        cliente_b2, transporte = cliente({
            "b2_list_file_versions": (200, {"files": [
                {"fileName": "backups/2026-12-12/a.tar.gz", "fileId": "f1",
                 "uploadTimestamp": 100},
                {"fileName": "backups/2026-12-12/a.tar.gz", "fileId": "f2",
                 "uploadTimestamp": 200}]}),
        })
        self.assertEqual(cliente_b2.listar_versiones("backups/2026-12-12/"), [
            {"nombre": "backups/2026-12-12/a.tar.gz", "id": "f1",
             "uploadTimestamp": 100},
            {"nombre": "backups/2026-12-12/a.tar.gz", "id": "f2",
             "uploadTimestamp": 200}])
        peticion = transporte.buscar("b2_list_file_versions")[0]
        self.assertEqual(peticion["json"]["prefix"], "backups/2026-12-12/")

    def test_versiones_pagina_con_nombre_e_id(self):
        paginas = []

        def pagina(llamada):
            paginas.append(llamada)
            if len(paginas) == 1:
                return {"files": [{"fileName": "a", "fileId": "1",
                                   "uploadTimestamp": 10}],
                        "nextFileName": "a", "nextFileId": "1"}
            return {"files": [{"fileName": "b", "fileId": "2",
                               "uploadTimestamp": 20}]}

        cliente_b2, transporte = cliente({
            "b2_list_file_versions": (200, pagina)})
        self.assertEqual([v["id"] for v in cliente_b2.listar_versiones("p/")],
                         ["1", "2"])
        segunda = transporte.buscar("b2_list_file_versions")[1]
        self.assertEqual(segunda["json"]["startFileName"], "a")
        self.assertEqual(segunda["json"]["startFileId"], "1")

    def test_versiones_sin_ficheros_devuelve_vacio(self):
        cliente_b2, _ = cliente({
            "b2_list_file_versions": (200, {"files": []})})
        self.assertEqual(cliente_b2.listar_versiones("p/"), [])


class BorrarTest(unittest.TestCase):
    """Borrar usa la version: nombre mas id, nunca el nombre a secas."""

    def test_manda_nombre_y_id(self):
        cliente_b2, transporte = cliente({
            "b2_delete_file_version": (200, {"fileName": "a", "fileId": "1"}),
        })
        self.assertTrue(cliente_b2.borrar("backups/2026-12-12/a.tar.gz", "f1"))
        peticion = transporte.buscar("b2_delete_file_version")[0]
        self.assertEqual(peticion["json"], {
            "fileName": "backups/2026-12-12/a.tar.gz", "fileId": "f1"})

    def test_lo_que_ya_no_esta_no_es_fallo(self):
        cliente_b2, _ = cliente({
            "b2_delete_file_version": (400, b'{"code":"file_not_present"}'),
        })
        self.assertFalse(cliente_b2.borrar("a", "1"))

    def test_otro_error_si_se_lanza(self):
        cliente_b2, _ = cliente({"b2_delete_file_version": (500, b"boom")})
        with self.assertRaises(b2_subida.ErrorB2):
            cliente_b2.borrar("a", "1")


class DescargarTest(unittest.TestCase):
    """Descargar pide el fichero al downloadUrl del bucket, con el token."""

    def test_pide_el_fichero_al_download_url(self):
        cliente_b2, transporte = cliente(
            {"a.tar.gz": (200, b"datos-del-tar")})
        self.assertEqual(
            cliente_b2.descargar("backups/2026-12-12/a.tar.gz"),
            b"datos-del-tar")
        peticion = transporte.buscar("/file/")[0]
        self.assertEqual(peticion["metodo"], "GET")
        self.assertEqual(
            peticion["url"],
            "https://f001.backblazeb2.com/file/correo-backup/"
            "backups/2026-12-12/a.tar.gz")
        self.assertEqual(peticion["cabeceras"]["Authorization"], "token-cuenta")
        self.assertIsNone(peticion["cuerpo"])

    def test_codifica_el_nombre_sin_perder_las_barras(self):
        cliente_b2, transporte = cliente({"a b.tar.gz": (200, b"x")})
        cliente_b2.descargar("backups/2026-12-12/a b.tar.gz")
        url = transporte.buscar("/file/")[0]["url"]
        self.assertIn("backups/2026-12-12/a%20b.tar.gz", url)

    def test_un_404_se_lanza(self):
        cliente_b2, _ = cliente({"a.tar.gz": (404, b"no")})
        with self.assertRaises(b2_subida.ErrorB2):
            cliente_b2.descargar("backups/2026-12-12/a.tar.gz")

    def test_reautoriza_una_vez_si_el_token_caduco(self):
        cliente_b2, transporte = cliente({"a.tar.gz": (401, b"{}")})
        transporte.respuestas["a.tar.gz"] = lambda llamada: (
            (200, b"datos") if len(transporte.buscar("/file/")) > 1
            else (401, b"{}"))
        self.assertEqual(
            cliente_b2.descargar("backups/2026-12-12/a.tar.gz"), b"datos")
        self.assertEqual(len(transporte.buscar("b2_authorize_account")), 2)

    def test_sin_nombre_de_bucket_avisa(self):
        cliente_b2, _ = cliente({}, bucket="")
        cliente_b2._auth = {
            "authorizationToken": "t",
            "apiInfo": {"storageApi": {
                "apiUrl": "https://api001.backblazeb2.com",
                "downloadUrl": "https://f001.backblazeb2.com"}},
        }
        with self.assertRaises(b2_subida.ErrorCredenciales):
            cliente_b2.descargar("a.tar.gz")


class EntornoTest(unittest.TestCase):
    """Las credenciales salen del entorno, y solo de ahi."""

    def test_lee_las_dos_variables_del_backup(self):
        cliente_b2 = b2_subida.desde_entorno({
            "B2_BACKUP_KEY_ID": "kid", "B2_BACKUP_APP_KEY": "clave",
            "B2_BUCKET": "correo-backup"})
        self.assertEqual(cliente_b2.key_id, "kid")
        self.assertEqual(cliente_b2.app_key, "clave")
        self.assertEqual(cliente_b2.bucket, "correo-backup")

    def test_falta_una_variable_y_avisa(self):
        for entorno in ({"B2_BACKUP_APP_KEY": "c"},
                        {"B2_BACKUP_KEY_ID": "k"},
                        {"B2_BACKUP_KEY_ID": " ", "B2_BACKUP_APP_KEY": "c"}):
            with self.assertRaises(b2_subida.ErrorCredenciales) as ctx:
                b2_subida.desde_entorno(entorno)
            self.assertIn("B2_BACKUP_", str(ctx.exception))

    def test_el_bucket_es_opcional(self):
        cliente_b2 = b2_subida.desde_entorno({
            "B2_BACKUP_KEY_ID": "k", "B2_BACKUP_APP_KEY": "c"})
        self.assertEqual(cliente_b2.bucket, "")


if __name__ == "__main__":
    unittest.main()

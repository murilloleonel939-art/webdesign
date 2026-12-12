#!/usr/bin/env python3
"""Pruebas del cliente de subida a Dropbox, sin red.

Se inyecta el transporte, de la misma forma que en `dropboxfiles`:
solo se comprueba lo que se puede comprobar sin salir a internet (que el
token se cachee, que la subida lleve el argumento correcto, que un conflicto
de carpeta no sea un fallo y que falten credenciales).
"""

import json
import unittest

import dropbox_subida


class TransporteFalso:
    """Guarda las peticiones y responde lo que se le diga."""

    def __init__(self, respuestas=None):
        self.respuestas = list(respuestas or [])
        self.peticiones = []

    def __call__(self, metodo, url, cabeceras, cuerpo, timeout=120):
        self.peticiones.append({"metodo": metodo, "url": url,
                                "cabeceras": dict(cabeceras), "cuerpo": cuerpo})
        if self.respuestas:
            return self.respuestas.pop(0)
        if url == dropbox_subida.OAUTH:
            return 200, json.dumps({"access_token": "at-1",
                                    "expires_in": 14400}).encode()
        return 200, b'{"metadata": {}}'


class TokenTest(unittest.TestCase):
    """El secreto de la app no puede viajar en cada peticion."""

    def test_pide_el_token_una_vez_y_lo_reutiliza(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        cliente.subir("/a/b.eml", b"datos")
        cliente.subir("/a/c.eml", b"datos")
        oauth = [p for p in falso.peticiones if p["url"] == dropbox_subida.OAUTH]
        self.assertEqual(len(oauth), 1)

    def test_manda_el_refresh_token_y_la_credencial(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("clave", "secreto", "refresco",
                                         transporte=falso)
        cliente.token()
        cuerpo = falso.peticiones[0]["cuerpo"].decode()
        self.assertIn("grant_type=refresh_token", cuerpo)
        self.assertIn("refresh_token=refresco", cuerpo)
        self.assertIn("client_id=clave", cuerpo)
        self.assertIn("client_secret=secreto", cuerpo)

    def test_token_fallido_es_error_con_codigo(self):
        falso = TransporteFalso(respuestas=[(401, b"bad token")])
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        with self.assertRaises(dropbox_subida.ErrorDropbox) as ctx:
            cliente.token()
        self.assertEqual(ctx.exception.estado, 401)

    def test_respuesta_sin_access_token_es_error(self):
        falso = TransporteFalso(respuestas=[(200, b"{}")])
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        with self.assertRaises(dropbox_subida.ErrorDropbox):
            cliente.token()


class SubirTest(unittest.TestCase):
    """`files/upload` va por content y los argumentos en la cabecera."""

    def test_usa_content_y_la_cabecera_de_argumentos(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        cliente.subir("/correo/2026-12-12/a@b/Entrada/0.eml", b"crudo")
        peticion = falso.peticiones[-1]
        self.assertEqual(peticion["url"],
                         dropbox_subida.CONTENIDO + "files/upload")
        argumento = json.loads(peticion["cabeceras"]["Dropbox-API-Arg"])
        self.assertEqual(argumento["path"], "/correo/2026-12-12/a@b/Entrada/0.eml")
        self.assertEqual(argumento["mode"], "overwrite")
        self.assertFalse(argumento["autorename"])
        self.assertEqual(peticion["cuerpo"], b"crudo")

    def test_manda_el_token_en_la_cabecera(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        cliente.subir("/a/b.eml", b"x")
        self.assertEqual(falso.peticiones[-1]["cabeceras"]["Authorization"],
                         "Bearer at-1")

    def test_error_de_la_api_lleva_el_codigo(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        falso.respuestas = [(200, b'{"access_token":"at-1","expires_in":60}'),
                            (507, b"insufficient space")]
        with self.assertRaises(dropbox_subida.ErrorDropbox) as ctx:
            cliente.subir("/a/b.eml", b"x")
        self.assertEqual(ctx.exception.estado, 507)

    def test_fichero_demasiado_grande_no_sale_a_la_red(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        cliente._token = "at-1"
        cliente._expira = 9e18
        grande = b"x" * (dropbox_subida.LIMITE_SIMPLE + 1)
        with self.assertRaises(dropbox_subida.ErrorDropbox):
            cliente.subir("/a/b.eml", grande)
        self.assertEqual([p for p in falso.peticiones
                          if "files/upload" in p["url"]], [])


class CarpetaTest(unittest.TestCase):
    """Crear la carpeta del dia no puede fallar si ya existe."""

    def test_conflicto_de_carpeta_no_es_error(self):
        falso = TransporteFalso(respuestas=[
            (200, b'{"access_token":"at-1","expires_in":60}'),
            (409, b'{"error_summary": "path/conflict/folder/"}')])
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        cliente.asegurar_carpeta("/correo/2026-12-12")

    def test_crea_la_carpeta_con_el_endpoint_de_metadatos(self):
        falso = TransporteFalso()
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        cliente.asegurar_carpeta("/correo/2026-12-12")
        peticion = falso.peticiones[-1]
        self.assertEqual(peticion["url"],
                         dropbox_subida.API + "files/create_folder_v2")
        self.assertEqual(json.loads(peticion["cuerpo"])["path"],
                         "/correo/2026-12-12")

    def test_otro_error_no_se_traga(self):
        falso = TransporteFalso(respuestas=[
            (200, b'{"access_token":"at-1","expires_in":60}'),
            (401, b"no autorizado")])
        cliente = dropbox_subida.Dropbox("k", "s", "r", transporte=falso)
        with self.assertRaises(dropbox_subida.ErrorDropbox):
            cliente.asegurar_carpeta("/correo")


class EntornoTest(unittest.TestCase):
    """Las credenciales del backup son propias, no las de archivos."""

    def test_lee_las_tres_variables_del_backup(self):
        cliente = dropbox_subida.desde_entorno({
            "DROPBOX_BACKUP_APP_KEY": "k",
            "DROPBOX_BACKUP_APP_SECRET": "s",
            "DROPBOX_BACKUP_REFRESH_TOKEN": "r",
        })
        self.assertIsInstance(cliente, dropbox_subida.Dropbox)
        self.assertEqual(cliente.app_key, "k")
        self.assertEqual(cliente.app_secret, "s")
        self.assertEqual(cliente.refresh_token, "r")

    def test_falta_una_variable_y_avisa(self):
        with self.assertRaises(dropbox_subida.ErrorCredenciales) as ctx:
            dropbox_subida.desde_entorno({
                "DROPBOX_BACKUP_APP_KEY": "k",
                "DROPBOX_BACKUP_APP_SECRET": "s",
            })
        self.assertIn("DROPBOX_BACKUP_REFRESH_TOKEN", str(ctx.exception))

    def test_no_usa_las_variables_de_la_app_de_archivos(self):
        with self.assertRaises(dropbox_subida.ErrorCredenciales):
            dropbox_subida.desde_entorno({
                "DROPBOX_APP_KEY": "k",
                "DROPBOX_APP_SECRET": "s",
                "DROPBOX_REFRESH_TOKEN": "r",
            })


if __name__ == "__main__":
    unittest.main()

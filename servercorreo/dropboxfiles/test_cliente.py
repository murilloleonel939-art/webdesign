"""Pruebas del cliente de Dropbox con un transporte falso (sin red)."""

import json
import unittest

from dropbox_cliente import ErrorDropbox, Dropbox


class TransporteFalso:
    """Guarda las peticiones y devuelve lo que se le programe."""

    def __init__(self, respuestas):
        self.respuestas = list(respuestas)
        self.llamadas = []

    def __call__(self, metodo, url, cabeceras, cuerpo, timeout=120):
        self.llamadas.append({"metodo": metodo, "url": url,
                              "cabeceras": cabeceras, "cuerpo": cuerpo})
        if not self.respuestas:
            raise AssertionError("peticion inesperada a %s" % url)
        return self.respuestas.pop(0)


def cliente(respuestas):
    transporte = TransporteFalso(respuestas)
    return Dropbox("llave", "clave", "refresh", transporte=transporte), transporte


class TokenTest(unittest.TestCase):

    def test_pide_token_y_lo_cachea(self):
        dropbox, transporte = cliente([
            (200, json.dumps({"access_token": "AAA", "expires_in": 3600}).encode()),
            (200, json.dumps({"entries": []}).encode()),
            (200, json.dumps({"entries": []}).encode()),
        ])
        dropbox.listar("/usuarios/a@b.com")
        dropbox.listar("/usuarios/a@b.com")
        # 1 renovacion + 2 listados
        self.assertEqual(len(transporte.llamadas), 3)
        self.assertIn("oauth2/token", transporte.llamadas[0]["url"])
        self.assertEqual(transporte.llamadas[1]["cabeceras"]["Authorization"],
                         "Bearer AAA")

    def test_token_rechazado(self):
        dropbox, _ = cliente([(400, b'{"error":"invalid_grant"}')])
        with self.assertRaises(ErrorDropbox) as ctx:
            dropbox.listar("/x")
        self.assertEqual(ctx.exception.estado, 400)


class OperacionesTest(unittest.TestCase):

    def test_listar_pagina(self):
        dropbox, transporte = cliente([
            (200, json.dumps({"access_token": "A", "expires_in": 3600}).encode()),
            (200, json.dumps({"entries": [{"name": "uno"}],
                              "has_more": True, "cursor": "c1"}).encode()),
            (200, json.dumps({"entries": [{"name": "dos"}],
                              "has_more": False}).encode()),
        ])
        entradas = dropbox.listar("/r")
        self.assertEqual([e["name"] for e in entradas], ["uno", "dos"])
        self.assertIn("list_folder/continue", transporte.llamadas[2]["url"])

    def test_subir_usa_endpoint_de_contenido_y_cabecera(self):
        dropbox, transporte = cliente([
            (200, json.dumps({"access_token": "A", "expires_in": 3600}).encode()),
            (200, b"{}"),
        ])
        dropbox.subir("/r/a.txt", b"hola")
        llamada = transporte.llamadas[1]
        self.assertIn("content.dropboxapi.com", llamada["url"])
        self.assertEqual(json.loads(llamada["cabeceras"]["Dropbox-API-Arg"]),
                         {"path": "/r/a.txt", "mode": "overwrite",
                          "autorename": False, "mute": True})
        self.assertEqual(llamada["cuerpo"], b"hola")

    def test_borrar_y_carpeta(self):
        dropbox, transporte = cliente([
            (200, json.dumps({"access_token": "A", "expires_in": 3600}).encode()),
            (200, b'{"metadata":{}}'),
            (200, b'{"metadata":{}}'),
        ])
        dropbox.crear_carpeta("/r/x")
        dropbox.borrar("/r/x")
        self.assertIn("create_folder_v2", transporte.llamadas[1]["url"])
        self.assertIn("delete_v2", transporte.llamadas[2]["url"])

    def test_asegurar_carpeta_ignora_conflicto(self):
        dropbox, _ = cliente([
            (200, json.dumps({"access_token": "A", "expires_in": 3600}).encode()),
            (409, b'{"error_summary":"path/conflict/folder/"}'),
        ])
        dropbox.asegurar_carpeta("/r/x")  # no debe lanzar

    def test_archivo_grande_no_se_sube(self):
        dropbox, _ = cliente([
            (200, json.dumps({"access_token": "A", "expires_in": 3600}).encode()),
        ])
        with self.assertRaises(ErrorDropbox) as ctx:
            dropbox.subir("/r/grande.bin", b"x" * (151 * 1024 * 1024))
        self.assertEqual(ctx.exception.estado, 413)


if __name__ == "__main__":
    unittest.main()

"""Pruebas de las rutas HTTP de app.py (sin B2 ni IMAP reales).

Cubren el hallazgo de CSRF: la cookie de sesion es SameSite=Lax y todo POST o
DELETE que cambia estado rechaza con 403 una cabecera Origin de otro host.
"""

import os
import time
import unittest

os.environ.setdefault("SESSION_SECRET", "secreto-de-prueba")
os.environ.setdefault("QUOTA_BYTES", str(5 * 1024 ** 3))

from fastapi.testclient import TestClient

import app as modulo
from logica import firmar_sesion

CORREO = "ana@correo.test"
AJENO = "https://malo.example"


class B2Falso:
    """Cliente de B2 en memoria: lo justo para que las rutas respondan."""

    def __init__(self):
        self.carpetas = []
        self.subidos = []
        self.borrados = []

    def listar(self, ruta):
        return []

    def listar_recursivo(self, ruta):
        return []

    def asegurar_carpeta(self, ruta):
        self.carpetas.append(ruta)
        return True

    def subir(self, ruta, datos):
        self.subidos.append((ruta, len(datos)))
        return True

    def borrar(self, ruta):
        self.borrados.append(ruta)
        return True

    def descargar(self, ruta):
        return b"x"


class AppTest(unittest.TestCase):

    def setUp(self):
        self.b2 = B2Falso()
        self._b2_previo = modulo._b2
        modulo._b2 = self.b2
        modulo._uso.clear()
        self.cliente = TestClient(modulo.app, base_url="http://files.test")
        expira = time.time() + 3600
        self.cookie = firmar_sesion(modulo.SECRETO, CORREO, expira)
        self.cliente.cookies.set(modulo.COOKIE, self.cookie)

    def tearDown(self):
        modulo._b2 = self._b2_previo
        modulo._uso.clear()

    # --- POST /carpeta ---------------------------------------------------
    def test_carpeta_con_origin_ajeno_se_rechaza(self):
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": AJENO})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_carpeta_con_origin_propio_funciona(self):
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "https://files.test"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))

    def test_carpeta_sin_origin_funciona(self):
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))

    # --- POST /subir -----------------------------------------------------
    def test_subir_con_origin_ajeno_se_rechaza(self):
        r = self.cliente.post("/subir",
                              params={"ruta": "", "nombre": "a.txt"},
                              content=b"hola", headers={"Origin": AJENO})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.subidos)

    def test_subir_con_origin_propio_funciona(self):
        r = self.cliente.post("/subir",
                              params={"ruta": "", "nombre": "a.txt"},
                              content=b"hola",
                              headers={"Origin": "https://files.test"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.subidos))

    def test_subir_sin_origin_funciona(self):
        r = self.cliente.post("/subir", params={"ruta": "", "nombre": "a.txt"},
                              content=b"hola")
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.subidos))

    # --- DELETE /borrar --------------------------------------------------
    def test_borrar_con_origin_ajeno_se_rechaza(self):
        r = self.cliente.request("DELETE", "/borrar", params={"ruta": "a.txt"},
                                 headers={"Origin": AJENO})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.borrados)

    def test_borrar_con_origin_propio_funciona(self):
        r = self.cliente.request("DELETE", "/borrar", params={"ruta": "a.txt"},
                                 headers={"Origin": "https://files.test"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.borrados))

    def test_borrar_sin_origin_funciona(self):
        r = self.cliente.request("DELETE", "/borrar", params={"ruta": "a.txt"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.borrados))

    # --- Cookie de sesion ------------------------------------------------
    def test_cookie_de_sesion_es_samesite_lax(self):
        previo = modulo.validar_credenciales
        modulo.validar_credenciales = lambda correo, password: True
        try:
            r = self.cliente.post("/login", json={"correo": CORREO,
                                                  "password": "x"})
        finally:
            modulo.validar_credenciales = previo
        self.assertEqual(200, r.status_code)
        cookie = r.headers.get("set-cookie", "").lower()
        self.assertIn("samesite=lax", cookie)
        self.assertIn("httponly", cookie)

    # --- Cabeceras Origin hostiles ---------------------------------------
    def test_carpeta_con_origin_null_se_rechaza(self):
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "null"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_carpeta_con_subdominio_suplantado_se_rechaza(self):
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "https://files.test.evil.com"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_carpeta_con_mismo_host_en_otro_puerto_se_rechaza(self):
        # Mismo hostname, puerto distinto: es otro origen y no puede pasar.
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "https://files.test:8443"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_carpeta_con_puerto_443_explicito_funciona(self):
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "https://files.test:443"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))

    def test_origin_https_en_el_puerto_80_se_rechaza(self):
        # El puerto escrito manda: 80 no es el 443 de HTTPS, aunque el Host
        # llegue sin puerto.
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "https://files.test:80"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_origin_http_sin_puerto_se_rechaza(self):
        # Host sin puerto: el servicio publico solo es HTTPS, asi que un
        # Origin http (puerto efectivo 80) es otro origen.
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "http://files.test"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_origin_http_en_el_puerto_443_se_rechaza(self):
        # Host sin puerto + Origin http:443: el esquema no es https.
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "http://files.test:443"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_origin_https_sin_puerto_funciona(self):
        # Lo normal: Origin https sin puerto y Host sin puerto, mismo origen.
        r = self.cliente.post("/carpeta", params={"ruta": "nueva"},
                              headers={"Origin": "https://files.test"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))

    def test_host_con_puerto_y_origin_https_con_el_mismo_puerto_funcionan(self):
        # El Host trae puerto explicito: manda el puerto efectivo del Origin.
        con_puerto = TestClient(modulo.app, base_url="http://files.test:8000")
        con_puerto.cookies.set(modulo.COOKIE, self.cookie)
        r = con_puerto.post("/carpeta", params={"ruta": "nueva"},
                            headers={"Origin": "https://files.test:8000"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))

    def test_origin_y_host_con_el_mismo_puerto_explicito_funcionan(self):
        # Detras del proxy el Host puede traer puerto: si coincide con el del
        # Origin, es el mismo origen.
        con_puerto = TestClient(modulo.app, base_url="http://files.test:8000")
        con_puerto.cookies.set(modulo.COOKIE, self.cookie)
        r = con_puerto.post("/carpeta", params={"ruta": "nueva"},
                            headers={"Origin": "http://files.test:8000"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))

    def test_origin_se_revisa_antes_de_la_autenticacion(self):
        # Cliente nuevo, sin cookie de sesion: el origen se rechaza primero.
        anonimo = TestClient(modulo.app, base_url="http://files.test")
        r = anonimo.post("/carpeta", params={"ruta": "nueva"},
                         headers={"Origin": AJENO}, follow_redirects=False)
        self.assertEqual(403, r.status_code)
        self.assertNotIn("location", {k.lower() for k in r.headers})
        self.assertEqual([], self.b2.carpetas)

    def test_origin_con_esquema_no_http_se_rechaza(self):
        # Solo http y https son origenes de este servicio: un Origin ftp con el
        # mismo host y puerto que el Host no es la misma app.
        con_puerto = TestClient(modulo.app, base_url="http://files.test:8000")
        con_puerto.cookies.set(modulo.COOKIE, self.cookie)
        r = con_puerto.post("/carpeta", params={"ruta": "nueva"},
                            headers={"Origin": "ftp://files.test:8000"})
        self.assertEqual(403, r.status_code)
        self.assertEqual([], self.b2.carpetas)

    def test_origin_https_con_host_y_puerto_iguales_funciona(self):
        # Control: https con el mismo host y el mismo puerto sigue pasando.
        con_puerto = TestClient(modulo.app, base_url="http://files.test:8000")
        con_puerto.cookies.set(modulo.COOKIE, self.cookie)
        r = con_puerto.post("/carpeta", params={"ruta": "nueva"},
                            headers={"Origin": "https://files.test:8000"})
        self.assertEqual(200, r.status_code)
        self.assertEqual(1, len(self.b2.carpetas))


if __name__ == "__main__":
    unittest.main()

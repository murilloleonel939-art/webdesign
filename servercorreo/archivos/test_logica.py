"""Pruebas de las reglas puras. Se corren sin FastAPI y sin red."""

import time
import unittest

from logica import (RutaInvalida, cabe, firmar_sesion, formato_bytes,
                    nombre_archivo_valido, normalizar_correo, raiz_de,
                    resolver_ruta, uso_de, verificar_sesion)


class CorreoTest(unittest.TestCase):

    def test_normaliza_y_valida(self):
        self.assertEqual(normalizar_correo("  AlejoZotta@ZottaWeb.Site "),
                         "alejozotta@zottaweb.site")
        for malo in ("", None, "sin-arroba", "a@b", "@dominio.com", "a@.com"):
            self.assertIsNone(normalizar_correo(malo), malo)


class RutaTest(unittest.TestCase):

    RAIZ = "/usuarios/alejozotta@zottaweb.site"

    def test_raiz(self):
        self.assertEqual(raiz_de("AlejoZotta@ZottaWeb.site"), self.RAIZ)
        with self.assertRaises(RutaInvalida):
            raiz_de("no-es-correo")

    def test_rutas_validas(self):
        self.assertEqual(resolver_ruta(self.RAIZ, ""), self.RAIZ)
        self.assertEqual(resolver_ruta(self.RAIZ, None), self.RAIZ)
        self.assertEqual(resolver_ruta(self.RAIZ, "fotos"), self.RAIZ + "/fotos")
        self.assertEqual(resolver_ruta(self.RAIZ, "a/b/"), self.RAIZ + "/a/b")
        self.assertEqual(resolver_ruta(self.RAIZ, "./a/./b"), self.RAIZ + "/a/b")
        self.assertEqual(resolver_ruta(self.RAIZ, "facturas 2026"),
                         self.RAIZ + "/facturas 2026")

    def test_no_se_sale_de_la_raiz(self):
        for intento in ("..", "../", "a/../..", "../otro@dominio.com",
                        "/etc/passwd", "\\\\servidor", "a\\b",
                        "a\x00b", "..%2f..", "fotos/../../../etc"):
            with self.assertRaises(RutaInvalida, msg=intento):
                resolver_ruta(self.RAIZ, intento)

    def test_nombre_archivo(self):
        self.assertTrue(nombre_archivo_valido("cuentas pateway.txt"))
        for malo in ("", None, "a/b", "..", ".", "a\\b", "x\x00y"):
            self.assertFalse(nombre_archivo_valido(malo), malo)


class SesionTest(unittest.TestCase):

    SECRETO = "secreto-de-prueba"

    def test_ida_y_vuelta(self):
        expira = time.time() + 60
        cookie = firmar_sesion(self.SECRETO, "a@b.com", expira)
        self.assertEqual(verificar_sesion(self.SECRETO, cookie, time.time()),
                         "a@b.com")

    def test_caducada(self):
        cookie = firmar_sesion(self.SECRETO, "a@b.com", time.time() - 1)
        self.assertIsNone(verificar_sesion(self.SECRETO, cookie, time.time()))

    def test_manipulada(self):
        cookie = firmar_sesion(self.SECRETO, "a@b.com", time.time() + 60)
        trozos = cookie.split(".")
        falso = "%s.%s.%s" % (trozos[0], trozos[1], "0" * 64)
        self.assertIsNone(verificar_sesion(self.SECRETO, falso, time.time()))
        otro = firmar_sesion("otro-secreto", "a@b.com", time.time() + 60)
        self.assertIsNone(verificar_sesion(self.SECRETO, otro, time.time()))

    def test_basura(self):
        for valor in (None, "", "a", "a.b", "a.b.c.d"):
            self.assertIsNone(verificar_sesion(self.SECRETO, valor, time.time()))


class CuotaTest(unittest.TestCase):

    def test_suma_solo_archivos(self):
        entradas = [
            {"nombre": "usuarios/a@b.com/uno", "carpeta": False, "tamano": 100},
            {"nombre": "usuarios/a@b.com/fotos", "carpeta": True, "tamano": 0},
            {"nombre": "usuarios/a@b.com/dos", "carpeta": False, "tamano": 50},
            {"nombre": "usuarios/a@b.com/tres", "carpeta": False, "tamano": None},
        ]
        self.assertEqual(uso_de(entradas), 150)
        self.assertEqual(uso_de([]), 0)
        self.assertEqual(uso_de(None), 0)

    def test_cabe(self):
        self.assertTrue(cabe(0, 100, 100))
        self.assertFalse(cabe(1, 100, 100))

    def test_cuota_de_5_gb(self):
        cuota = 5 * 1024 ** 3
        # Justo en el limite entra; un byte mas, no.
        self.assertTrue(cabe(cuota - 10, 10, cuota))
        self.assertFalse(cabe(cuota - 10, 11, cuota))
        # Un archivo mas grande que la cuota entera, tampoco.
        self.assertFalse(cabe(0, cuota + 1, cuota))

    def test_formato(self):
        self.assertEqual(formato_bytes(0), "0 B")
        self.assertEqual(formato_bytes(512), "512 B")
        self.assertEqual(formato_bytes(1536), "1.5 KB")
        self.assertEqual(formato_bytes(5 * 1024 ** 3), "5.0 GB")


if __name__ == "__main__":
    unittest.main()

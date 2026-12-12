#!/usr/bin/env python3
"""Pruebas de las funciones puras del exportador de copias de correo.

Se ejecutan sin red ni servidor: solo se comprueba lo que se puede comprobar sin
tocar Stalwart (huellas, nombres de ruta, agrupacion por dominio, paginacion,
URL de descarga y corte de cabeceras). Lo que necesita el servidor JMAP no se
prueba aqui y no se da por bueno desde aqui.

    python3 -m unittest -v
"""

import unittest

import exportar


CABECERA = (b"Subject: Prueba\r\n"
            b"Date: Mon, 01 Dec 2026 10:00:00 +0000\r\n"
            b"Message-ID: <uno@zottaweb.site>\r\n"
            b"\r\n")


class HuellaTest(unittest.TestCase):
    """La huella decide que se vuelve a bajar: tiene que ser estable."""

    def test_misma_cabecera_da_la_misma_huella(self):
        self.assertEqual(exportar.huella(CABECERA), exportar.huella(CABECERA))

    def test_ignora_mayusculas_y_espacios_de_los_extremos(self):
        # El servidor puede devolver el bloque con otro salto final; la huella
        # no puede cambiar por eso o el incremental copiaria todo otra vez.
        self.assertEqual(exportar.huella(CABECERA),
                         exportar.huella(CABECERA.lower().strip()))
        self.assertEqual(exportar.huella(b"\r\n" + CABECERA + b"\r\n"),
                         exportar.huella(CABECERA))

    def test_cabeceras_distintas_dan_huellas_distintas(self):
        otra = CABECERA.replace(b"Prueba", b"Otra cosa")
        self.assertNotEqual(exportar.huella(CABECERA), exportar.huella(otra))

    def test_forma_sha256(self):
        valor = exportar.huella(CABECERA)
        self.assertEqual(len(valor), 64)
        self.assertEqual(valor, valor.lower())
        int(valor, 16)  # revienta si no es hexadecimal

    def test_vacio_y_none_son_lo_mismo(self):
        self.assertEqual(exportar.huella(b""), exportar.huella(None))
        self.assertEqual(exportar.huella(b"   "), exportar.huella(None))

    def test_acepta_bytes_con_nulos(self):
        self.assertEqual(len(exportar.huella(b"Subject: \x00x")), 64)


class SanearTest(unittest.TestCase):
    """De aqui salen los nombres de directorio: nada puede salirse del arbol."""

    def test_nombres_normales_se_conservan(self):
        for nombre in ("Enviado", "Entrada", "INBOX"):
            self.assertEqual(exportar.sanear(nombre), nombre)

    def test_conserva_espacios_acentos_y_emoji(self):
        self.assertEqual(exportar.sanear("Correo no deseado"), "Correo no deseado")
        self.assertEqual(exportar.sanear("Enviados año pasado"), "Enviados año pasado")
        self.assertEqual(exportar.sanear("📤 Enviados"), "📤 Enviados")
        self.assertEqual(exportar.sanear("Papelera 🗑️"), "Papelera 🗑️")

    def test_barras_se_sustituyen_no_se_borran(self):
        self.assertEqual(exportar.sanear("Archivo/2025"), "Archivo_2025")
        self.assertEqual(exportar.sanear("Archivo\\2025"), "Archivo_2025")
        self.assertEqual(exportar.sanear("a/b/c"), "a_b_c")

    def test_nulos_y_control_fuera(self):
        self.assertEqual(exportar.sanear("a\x00b"), "ab")
        self.assertEqual(exportar.sanear("a\tb"), "ab")
        self.assertEqual(exportar.sanear("a\x7fb"), "ab")

    def test_puntos_que_escalan_la_ruta(self):
        self.assertEqual(exportar.sanear(".."), "_")
        self.assertEqual(exportar.sanear("."), "_")
        self.assertEqual(exportar.sanear("..."), "_")
        self.assertEqual(exportar.sanear(""), "_")
        self.assertEqual(exportar.sanear(None), "_")
        for raro in ("../etc", "..\\..\\windows", "a/../../b", "../../.."):
            saneado = exportar.sanear(raro)
            self.assertNotIn("..", saneado, raro)
            self.assertNotIn("/", saneado, raro)
            self.assertNotIn("\\", saneado, raro)
            self.assertTrue(saneado)

    def test_espacios_y_puntos_de_los_extremos(self):
        self.assertEqual(exportar.sanear("  Enviado  "), "Enviado")
        self.assertEqual(exportar.sanear("Enviado."), "Enviado")
        self.assertEqual(exportar.sanear(".oculto"), "oculto")

    def test_limita_la_longitud_en_bytes(self):
        largo = exportar.sanear("a" * 500)
        self.assertLessEqual(len(largo.encode("utf-8")), exportar.MAX_BYTES)
        self.assertTrue(largo)

    def test_limita_emoji_sin_partir_caracteres(self):
        # Un emoji son cuatro bytes: el recorte tiene que caer en un limite de
        # caracter, no a mitad de uno.
        largo = exportar.sanear("😀" * 100)
        self.assertLessEqual(len(largo.encode("utf-8")), exportar.MAX_BYTES)
        self.assertTrue(largo)
        self.assertEqual(largo, largo.encode("utf-8").decode("utf-8"))


class RutaDeTest(unittest.TestCase):
    """La ruta que se usa para escribir cada mensaje."""

    def test_ruta_corriente(self):
        self.assertEqual(
            exportar.ruta_de("zottaweb.site", "ana@zottaweb.site", "Enviado", 3),
            "zottaweb.site/ana@zottaweb.site/Enviado/3.eml")

    def test_carpetas_con_espacios_acentos_y_emoji(self):
        self.assertEqual(
            exportar.ruta_de("zottaweb.site", "ana@zottaweb.site",
                             "Correo no deseado", 0),
            "zottaweb.site/ana@zottaweb.site/Correo no deseado/0.eml")
        self.assertEqual(
            exportar.ruta_de("zottaweb.site", "ana@zottaweb.site",
                             "Enviados año 📤", 12),
            "zottaweb.site/ana@zottaweb.site/Enviados año 📤/12.eml")

    def test_carpeta_anidada_no_abre_subdirectorios(self):
        ruta = exportar.ruta_de("d.tld", "a@d.tld", "Archivo/2025/Recibos", 1)
        self.assertEqual(ruta, "d.tld/a@d.tld/Archivo_2025_Recibos/1.eml")
        self.assertEqual(ruta.count("/"), 3)

    def test_indice_como_texto(self):
        self.assertEqual(exportar.ruta_de("d.tld", "a@d.tld", "INBOX", "7"),
                         "d.tld/a@d.tld/INBOX/7.eml")

    def test_indice_invalido_o_negativo(self):
        with self.assertRaises(ValueError):
            exportar.ruta_de("d.tld", "a@d.tld", "INBOX", -1)
        with self.assertRaises(ValueError):
            exportar.ruta_de("d.tld", "a@d.tld", "INBOX", "uno")
        with self.assertRaises(ValueError):
            exportar.ruta_de("d.tld", "a@d.tld", "INBOX", None)

    def test_intentos_de_escape(self):
        ruta = exportar.ruta_de("../../etc", "../../../root", "../../passwd", 0)
        partes = ruta.split("/")
        self.assertEqual(len(partes), 4)
        for parte in partes:
            self.assertNotEqual(parte, "..")
            self.assertNotEqual(parte, ".")
            self.assertNotIn("..", parte)
            self.assertFalse(parte.startswith("\\"))
        self.assertFalse(ruta.startswith("/"))

    def test_carpeta_con_nul(self):
        ruta = exportar.ruta_de("d.tld", "a@d.tld", "IN\x00BOX", 2)
        self.assertEqual(ruta, "d.tld/a@d.tld/INBOX/2.eml")


class AgruparTest(unittest.TestCase):
    """Agrupacion por dominio, que decide donde se escribe cada buzon."""

    def test_agrupa_y_ordena(self):
        cuentas = [
            {"correo": "zoe@zottaweb.site"},
            {"correo": "ana@zottaweb.site"},
            {"correo": "beto@otro.tld"},
        ]
        grupos = exportar.agrupar_por_dominio(cuentas)
        self.assertEqual(sorted(grupos), ["otro.tld", "zottaweb.site"])
        self.assertEqual([c["correo"] for c in grupos["zottaweb.site"]],
                         ["ana@zottaweb.site", "zoe@zottaweb.site"])
        self.assertEqual(len(grupos["otro.tld"]), 1)

    def test_conserva_el_resto_de_los_campos(self):
        cuenta = {"correo": "ana@d.tld", "id": "b", "cuota_bytes": 1024}
        grupos = exportar.agrupar_por_dominio([cuenta])
        self.assertEqual(grupos["d.tld"][0]["id"], "b")
        self.assertEqual(grupos["d.tld"][0]["cuota_bytes"], 1024)

    def test_descarta_lo_que_no_es_correo(self):
        cuentas = [{"correo": ""}, {}, {"correo": "sin-arroba"},
                   {"correo": "@d.tld"}, {"correo": "ana@"},
                   {"correo": None}, None, {"correo": "ana@d.tld"}]
        grupos = exportar.agrupar_por_dominio(cuentas)
        self.assertEqual(list(grupos), ["d.tld"])
        self.assertEqual(len(grupos["d.tld"]), 1)

    def test_vacio(self):
        self.assertEqual(exportar.agrupar_por_dominio([]), {})
        self.assertEqual(exportar.agrupar_por_dominio(None), {})

    def test_agrupa_por_el_correo_sin_espacios_sin_tocar_la_cuenta(self):
        # El dominio se resuelve con el correo recortado, pero la cuenta se
        # devuelve tal cual: agrupar no es sitio para reescribir datos ajenos.
        original = {"correo": "  ana@d.tld  "}
        grupos = exportar.agrupar_por_dominio([original])
        self.assertEqual(list(grupos), ["d.tld"])
        self.assertIs(grupos["d.tld"][0], original)


class FechaYAsuntoTest(unittest.TestCase):
    """Datos de apoyo del estado: no deciden nada, pero no deben romper."""

    def test_lee_fecha_y_asunto(self):
        fecha, asunto = exportar.fecha_y_asunto(CABECERA)
        self.assertEqual(fecha, "2026-12-01T10:00:00Z")
        self.assertEqual(asunto, "Prueba")

    def test_asunto_codificado_y_plegado(self):
        cabecera = (b"Subject: =?UTF-8?B?Q29ycmVvIG5vIGRlc2VhZG8=?=\r\n"
                    b"\tde ayer\r\n"
                    b"Date: Tue, 02 Dec 2026 08:30:00 -0500\r\n\r\n")
        fecha, asunto = exportar.fecha_y_asunto(cabecera)
        self.assertEqual(fecha, "2026-12-02T13:30:00Z")
        self.assertIn("Correo no deseado", asunto)

    def test_sin_cabeceras_no_revienta(self):
        self.assertEqual(exportar.fecha_y_asunto(b""), (None, None))
        self.assertEqual(exportar.fecha_y_asunto(None), (None, None))

    def test_fecha_invalida_no_se_inventa(self):
        fecha, _asunto = exportar.fecha_y_asunto(b"Date: no es una fecha\r\n\r\n")
        self.assertIsNone(fecha)


class CabeceraDeTest(unittest.TestCase):
    """El crudo llega entero por JMAP: las cabeceras se cortan aqui."""

    def test_corta_en_la_primera_linea_en_blanco(self):
        self.assertEqual(exportar.cabecera_de(CABECERA), CABECERA[:-4])

    def test_salta_el_cuerpo(self):
        crudo = CABECERA + b"cuerpo que no es cabecera\r\nmas cuerpo\r\n"
        self.assertEqual(exportar.cabecera_de(crudo), CABECERA[:-4])

    def test_acepta_salto_sin_retorno_y_solo_retorno(self):
        self.assertEqual(exportar.cabecera_de(b"Subject: a\n\ncuerpo"),
                         b"Subject: a")
        self.assertEqual(exportar.cabecera_de(b"Subject: a\r\rcuerpo"),
                         b"Subject: a")

    def test_sin_separador_devuelve_todo(self):
        self.assertEqual(exportar.cabecera_de(b"Subject: solo cabeceras"),
                         b"Subject: solo cabeceras")
        self.assertEqual(exportar.cabecera_de(b""), b"")
        self.assertEqual(exportar.cabecera_de(None), b"")

    def test_la_huella_del_crudo_es_la_de_sus_cabeceras(self):
        # Lo que se guarda en estado.json se calcula desde el .eml bajado: si
        # el corte no fuese estable, el incremental copiaria todo otra vez.
        crudo = CABECERA + b"cuerpo\r\n"
        self.assertEqual(exportar.huella(exportar.cabecera_de(crudo)),
                         exportar.huella(CABECERA))
        self.assertNotEqual(exportar.huella(exportar.cabecera_de(crudo)),
                            exportar.huella(crudo))

    def test_fecha_y_asunto_salen_del_mismo_corte(self):
        crudo = CABECERA + b"cuerpo\r\n"
        self.assertEqual(exportar.fecha_y_asunto(exportar.cabecera_de(crudo)),
                         ("2026-12-01T10:00:00Z", "Prueba"))


class SiguientePaginaTest(unittest.TestCase):
    """`Email/query` se recorre por paginas: aqui se decide si quedan mas."""

    def test_pagina_llena_avanza_y_sigue(self):
        self.assertEqual(exportar.siguiente_pagina(0, 500, 1200, 500), (500, True))
        self.assertEqual(exportar.siguiente_pagina(500, 500, 1200, 500), (1000, True))

    def test_pagina_incompleta_termina(self):
        self.assertEqual(exportar.siguiente_pagina(1000, 200, 1200, 500),
                         (1200, False))
        self.assertEqual(exportar.siguiente_pagina(0, 1, None, 500), (1, False))

    def test_pagina_vacia_termina_sin_moverse(self):
        self.assertEqual(exportar.siguiente_pagina(0, 0, 0, 500), (0, False))
        self.assertEqual(exportar.siguiente_pagina(500, 0, 500, 500), (500, False))

    def test_llegar_al_total_termina(self):
        self.assertEqual(exportar.siguiente_pagina(500, 500, 1000, 500),
                         (1000, False))

    def test_total_como_texto(self):
        self.assertEqual(exportar.siguiente_pagina(0, 500, "500", 500),
                         (500, False))

    def test_total_ausente_no_corta_una_pagina_llena(self):
        self.assertEqual(exportar.siguiente_pagina(0, 500, None, 500), (500, True))

    def test_servidor_que_ignora_el_limite(self):
        # Si devuelve mas de lo pedido, se avanza por lo recibido y se sigue:
        # quedarse en la misma posicion repetiria ids para siempre.
        self.assertEqual(exportar.siguiente_pagina(0, 900, 5000, 500), (900, True))

    def test_tope_de_pagina_por_defecto(self):
        self.assertEqual(exportar.PAGE, 500)


class UrlDescargaTest(unittest.TestCase):
    """La URL del crudo: si se arma mal, el mensaje no se baja."""

    def test_url_del_eml(self):
        self.assertEqual(
            exportar.url_descarga("http://stalwart:8080", "acc1", "blob-2",
                                  "mensaje.eml", "message/rfc822"),
            "http://stalwart:8080/jmap/download/acc1/blob-2/mensaje.eml"
            "?type=message/rfc822")

    def test_por_defecto_es_el_mensaje(self):
        self.assertEqual(
            exportar.url_descarga("http://stalwart:8080/", "acc1", "b1"),
            "http://stalwart:8080/jmap/download/acc1/b1/mensaje.eml")

    def test_sin_tipo_no_lleva_query(self):
        # El blob del Sieve se pide como siempre, sin `?type=`.
        self.assertNotIn("?", exportar.url_descarga("http://s:8080", "a", "b",
                                                    "sieve"))

    def test_escapa_lo_que_rompe_la_url(self):
        url = exportar.url_descarga("http://s:8080", "a b", "x#y?z", "n e.eml")
        self.assertNotIn(" ", url)
        self.assertNotIn("#", url)
        self.assertTrue(url.startswith("http://s:8080/jmap/download/"))

    def test_barras_del_tipo_se_conservan(self):
        self.assertTrue(exportar.url_descarga(
            "http://s:8080", "a", "b", "m.eml", "message/rfc822"
        ).endswith("?type=message/rfc822"))


class NormalizarCarpetasTest(unittest.TestCase):
    """`Mailbox/get` da hoja + parentId: la ruta se reconstruye aqui."""

    def test_ordenadas_y_con_rol(self):
        lista = [
            {"id": "b", "name": "Enviado", "role": "sent"},
            {"id": "a", "name": "Entrada", "role": "inbox"},
        ]
        salida = exportar.normalizar_carpetas(lista)
        self.assertEqual([c["ruta"] for c in salida], ["Entrada", "Enviado"])
        self.assertEqual(salida[1]["rol"], "sent")
        self.assertEqual(salida[1]["id"], "b")

    def test_reconstruye_la_ruta_anidada(self):
        lista = [
            {"id": "1", "name": "Archivo"},
            {"id": "2", "name": "2025", "parentId": "1"},
            {"id": "3", "name": "Recibos"},
            {"id": "4", "name": "2025", "parentId": "3"},
        ]
        rutas = {c["id"]: c["ruta"] for c in exportar.normalizar_carpetas(lista)}
        self.assertEqual(rutas["2"], "Archivo/2025")
        self.assertEqual(rutas["4"], "Recibos/2025")
        self.assertEqual(rutas["1"], "Archivo")

    def test_carpetas_distintas_no_comparten_directorio(self):
        lista = [
            {"id": "1", "name": "Archivo"},
            {"id": "2", "name": "2025", "parentId": "1"},
            {"id": "3", "name": "Recibos"},
            {"id": "4", "name": "2025", "parentId": "3"},
        ]
        destinos = {exportar.sanear(c["ruta"])
                    for c in exportar.normalizar_carpetas(lista)}
        self.assertEqual(len(destinos), 4)
        self.assertIn("Archivo_2025", destinos)
        self.assertIn("Recibos_2025", destinos)

    def test_padre_desconocido_o_vacio_queda_como_raiz(self):
        lista = [{"id": "1", "name": "Suelta", "parentId": "999"},
                 {"id": "2", "name": "Otra", "parentId": None},
                 {"id": "3", "name": "Hueca", "parentId": ""}]
        rutas = {c["id"]: c["ruta"] for c in exportar.normalizar_carpetas(lista)}
        self.assertEqual(rutas["1"], "Suelta")
        self.assertEqual(rutas["2"], "Otra")
        self.assertEqual(rutas["3"], "Hueca")

    def test_ciclo_no_cuelga_ni_inventa_rutas(self):
        lista = [{"id": "1", "name": "a", "parentId": "2"},
                 {"id": "2", "name": "b", "parentId": "1"}]
        salida = exportar.normalizar_carpetas(lista)
        self.assertEqual(len(salida), 2)
        for caja in salida:
            self.assertTrue(caja["ruta"])

    def test_sin_rol_y_con_nombre_vacio(self):
        lista = [{"id": "1", "name": "Caja"},
                 {"id": "2", "name": "", "role": "none"}]
        salida = {c["id"]: c for c in exportar.normalizar_carpetas(lista)}
        self.assertIsNone(salida["1"]["rol"])
        self.assertEqual(salida["2"]["rol"], "none")
        self.assertTrue(salida["2"]["ruta"])

    def test_descarta_lo_que_no_es_carpeta(self):
        lista = [None, {}, {"name": "sin id"}, "texto",
                 {"id": "1", "name": "Buena"}]
        salida = exportar.normalizar_carpetas(lista)
        self.assertEqual([c["id"] for c in salida], ["1"])
        self.assertEqual(exportar.normalizar_carpetas(None), [])


if __name__ == "__main__":
    unittest.main()

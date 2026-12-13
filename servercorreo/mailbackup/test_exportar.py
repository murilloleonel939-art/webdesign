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


RESPUESTA_SPF = {
    "Status": 0,
    "Answer": [
        {"name": "zottaweb.site.", "type": 5, "data": "mail.zottaweb.site."},
        {"name": "zottaweb.site.", "type": 16,
         "data": '"google-site-verification=abc"'},
        {"name": "zottaweb.site.", "type": 16, "data": '"v=spf1 mx -all"'},
    ],
}

RESPUESTA_DMARC = {
    "Status": 0,
    "Answer": [
        {"name": "_dmarc.zottaweb.site.", "type": 16,
         "data": '"v=DMARC1; p=quarantine; rua=mailto:postmaster@zottaweb.site"'},
    ],
}


class RegistrosTxtTest(unittest.TestCase):
    """SPF y DMARC se leen de la respuesta de dns.google, tal cual."""

    def test_saca_el_spf_publicado(self):
        self.assertEqual(exportar.registros_txt(RESPUESTA_SPF, "v=spf1"),
                         ["v=spf1 mx -all"])

    def test_saca_el_dmarc_publicado(self):
        self.assertEqual(
            exportar.registros_txt(RESPUESTA_DMARC, "v=DMARC1"),
            ["v=DMARC1; p=quarantine; "
             "rua=mailto:postmaster@zottaweb.site"])

    def test_ignora_otros_txt_y_otros_tipos(self):
        # El TXT de verificacion de Google y el CNAME no son SPF ni DMARC.
        self.assertEqual(exportar.registros_txt(RESPUESTA_SPF, "v=DMARC1"), [])
        self.assertEqual(exportar.registros_txt(RESPUESTA_DMARC, "v=spf1"), [])

    def test_acepta_un_txt_sin_comillas(self):
        respuesta = {"Answer": [{"type": 16, "data": "v=spf1 -all"}]}
        self.assertEqual(exportar.registros_txt(respuesta, "v=spf1"),
                         ["v=spf1 -all"])

    def test_junta_los_trozos_de_un_txt_largo(self):
        # Los TXT de mas de 255 bytes llegan partidos en trozos entrecomillados.
        respuesta = {"Answer": [
            {"type": 16, "data": '"v=spf1 ip4:1.2.3.4 " "ip4:5.6.7.8 -all"'},
        ]}
        self.assertEqual(exportar.registros_txt(respuesta, "v=spf1"),
                         ["v=spf1 ip4:1.2.3.4 ip4:5.6.7.8 -all"])

    def test_no_distingue_mayusculas_en_el_prefijo(self):
        self.assertEqual(exportar.registros_txt(RESPUESTA_SPF, "V=SPF1"),
                         ["v=spf1 mx -all"])

    def test_respuesta_vacia_o_rara(self):
        self.assertEqual(exportar.registros_txt(None, "v=spf1"), [])
        self.assertEqual(exportar.registros_txt({}, "v=spf1"), [])
        self.assertEqual(exportar.registros_txt({"Answer": None}, "v=spf1"), [])
        self.assertEqual(exportar.registros_txt({"Answer": [None, "x", 1]},
                                                "v=spf1"), [])

    def test_la_url_es_la_de_dns_google(self):
        self.assertEqual(exportar.dns_url("zottaweb.site"),
                         "https://dns.google/resolve?name=zottaweb.site"
                         "&type=TXT")
        self.assertEqual(exportar.dns_url("_dmarc.zottaweb.site"),
                         "https://dns.google/resolve?name=_dmarc.zottaweb.site"
                         "&type=TXT")


class FirmasDkimTest(unittest.TestCase):
    """Por dominio: selector, algoritmo y clave publica de cada firma."""

    FIRMAS = [
        {"id": "1", "domainId": "d1", "selector": "v1-rsa-20261203",
         "algorithm": {"@type": "RsaSha256"}, "publicKey": "MIICabc",
         "stage": "Active"},
        {"id": "2", "domainId": "d2", "selector": "v1-rsa-20261203",
         "@type": "Dkim1RsaSha256", "publicKey": "otro"},
        {"id": "3", "domainId": "d1", "selector": "v1-ed25519-20261203",
         "@type": "Dkim1Ed25519Sha256", "publicKey": "xyz"},
        {"id": "4", "domainId": "d1", "selector": "sin-clave"},
        None,
    ]

    def test_solo_las_del_dominio(self):
        salida = exportar.firmas_dkim(self.FIRMAS, "d1")
        self.assertEqual([f["selector"] for f in salida],
                         ["v1-ed25519-20261203", "v1-rsa-20261203"])

    def test_guarda_selector_algoritmo_y_clave(self):
        salida = exportar.firmas_dkim(self.FIRMAS, "d1")
        rsa = [f for f in salida if f["selector"] == "v1-rsa-20261203"][0]
        self.assertEqual(rsa["algoritmo"], "rsa")
        self.assertEqual(rsa["clave_publica"], "MIICabc")
        self.assertEqual(rsa["registro"], "v=DKIM1; k=rsa; p=MIICabc")

    def test_el_algoritmo_sale_del_type(self):
        # Stalwart no manda `algorithm`: el algoritmo va en el `@type`.
        salida = exportar.firmas_dkim(
            [{"domainId": "d1", "selector": "s1",
              "@type": "Dkim1Ed25519Sha256", "publicKey": "p"},
             {"domainId": "d1", "selector": "s2",
              "@type": "Dkim1RsaSha256", "publicKey": "q"}], "d1")
        por_selector = {f["selector"]: f for f in salida}
        self.assertEqual(por_selector["s1"]["algoritmo"], "ed25519")
        self.assertEqual(por_selector["s1"]["registro"], "v=DKIM1; k=ed25519; p=p")
        self.assertEqual(por_selector["s2"]["algoritmo"], "rsa")
        self.assertEqual(por_selector["s2"]["registro"], "v=DKIM1; k=rsa; p=q")

    def test_sin_clave_no_hay_registro(self):
        salida = exportar.firmas_dkim(self.FIRMAS, "d1")
        self.assertEqual([f["selector"] for f in salida].count("sin-clave"), 0)

    def test_sin_dominio_o_sin_firmas(self):
        self.assertEqual(exportar.firmas_dkim(None, "d1"), [])
        self.assertEqual(exportar.firmas_dkim(self.FIRMAS, "no-existe"), [])


class AjustesSpamTest(unittest.TestCase):
    """`x:SpamSettings` es singleton: puede venir en `list` o suelto."""

    def test_singleton_en_lista(self):
        self.assertEqual(
            exportar.ajustes_spam({"list": [{"scoreSpam": 5.0}]}),
            {"scoreSpam": 5.0})

    def test_singleton_suelto(self):
        self.assertEqual(
            exportar.ajustes_spam({"id": "s1", "scoreSpam": 5.0}),
            {"id": "s1", "scoreSpam": 5.0})

    def test_lista_vacia_o_respuesta_rara(self):
        self.assertIsNone(exportar.ajustes_spam({"list": []}))
        self.assertIsNone(exportar.ajustes_spam(None))
        self.assertIsNone(exportar.ajustes_spam({}))

class ContenidoNuevoTest(unittest.TestCase):
    """dominio.json, contactos.json y spam.json salen con lo pedido.

    Se sustituye `jmap` por respuestas fijas: aqui se comprueba que se piden y
    se guardan las cosas correctas, no lo que responda el servidor de verdad.
    """

    def setUp(self):
        exportar.CFG.clear()
        exportar.CFG.update({"admin": "a:b", "url": "http://stalwart:8080",
                             "fecha": "2026-12-12"})

    def tearDown(self):
        exportar.CFG.clear()

    def test_contactos_toma_la_libreta_por_defecto_y_sus_tarjetas(self):
        from unittest import mock
        respuestas = {
            "AddressBook/get": {"list": [
                {"id": "b1", "name": "Otra"},
                {"id": "b2", "name": "Principal", "isDefault": True}]},
            "ContactCard/query": {"ids": ["k1", "k2"]},
            "ContactCard/get": {"list": [{"id": "k1"}, {"id": "k2"}]},
        }
        llamadas = []

        def falso(metodo, argumentos, using=None):
            llamadas.append((metodo, argumentos))
            return respuestas[metodo]

        with mock.patch.object(exportar, "jmap", falso):
            datos = exportar.contactos_de("c1")
        self.assertEqual(datos["libreta"], {"id": "b2", "nombre": "Principal"})
        self.assertEqual(datos["libretas"], 2)
        self.assertEqual(datos["total_tarjetas"], 2)
        self.assertEqual(llamadas[1][1]["filter"], {"inAddressBook": "b2"})
        self.assertEqual(llamadas[2][1]["ids"], ["k1", "k2"])

    def test_contactos_sin_libreta_no_revienta(self):
        from unittest import mock
        with mock.patch.object(exportar, "jmap",
                               lambda *a, **k: {"list": []}):
            datos = exportar.contactos_de("c1")
        self.assertIsNone(datos["libreta"])
        self.assertEqual(datos["total_tarjetas"], 0)

    def test_contactos_no_disponibles_se_anota(self):
        from unittest import mock

        def falla(*args, **kwargs):
            raise RuntimeError("sin extension de contactos")

        with mock.patch.object(exportar, "jmap", falla):
            datos = exportar.contactos_de("c1")
        self.assertIn("RuntimeError", datos["error"])
        self.assertEqual(datos["tarjetas"], [])

    def test_spam_junta_los_cuatro_objetos(self):
        from unittest import mock
        metodos = []

        def falso(metodo, argumentos, using=None):
            metodos.append(metodo)
            if metodo == "x:SpamSettings/get":
                return {"list": [{"scoreSpam": 5.0, "scoreReject": 0.0}]}
            return {"list": [{"nombre": metodo}]}

        with mock.patch.object(exportar, "jmap", falso):
            datos = exportar.datos_spam()
        self.assertEqual(metodos, ["x:BlockedSender/get", "x:SpamRule/get",
                                   "x:SpamTag/get", "x:SpamSettings/get"])
        self.assertEqual(datos["ajustes"], {"scoreSpam": 5.0,
                                            "scoreReject": 0.0})
        for clave in ("bloqueados", "reglas", "etiquetas"):
            self.assertEqual(len(datos[clave]), 1)

    def test_ficha_dominio_lleva_dkim_spf_y_dmarc_reales(self):
        contexto = {
            "fecha": "2026-12-12",
            "dominios": {"d.tld": "d1", "vacio.tld": "d2"},
            "cuentas": [{"correo": "a@d.tld", "dominio": "d.tld"}],
            "firmas": [{"domainId": "d1", "selector": "v1-rsa-20261203",
                        "algorithm": "RsaSha256", "publicKey": "PUB"}],
            "dns": {"d.tld": {"spf": "v=spf1 mx -all",
                              "dmarc": "v=DMARC1; p=quarantine"}},
        }
        datos = exportar.ficha_dominio("d.tld", contexto, 4)
        self.assertEqual(datos["dominio"], "d.tld")
        self.assertEqual(datos["id"], "d1")
        self.assertEqual(datos["cuentas"], ["a@d.tld"])
        self.assertEqual(datos["spf"], "v=spf1 mx -all")
        self.assertEqual(datos["dmarc"], "v=DMARC1; p=quarantine")
        self.assertEqual(datos["mensajes"], 4)
        self.assertEqual(datos["fecha"], "2026-12-12")
        self.assertEqual(datos["dkim"], [{
            "selector": "v1-rsa-20261203", "algoritmo": "rsa",
            "clave_publica": "PUB", "estado": None,
            "registro": "v=DKIM1; k=rsa; p=PUB"}])
        # Un dominio sin buzones tambien tiene ficha, y sin DKIM inventado.
        vacio = exportar.ficha_dominio("vacio.tld", contexto)
        self.assertEqual(vacio["dominio"], "vacio.tld")
        self.assertEqual(vacio["total_cuentas"], 0)
        self.assertEqual(vacio["dkim"], [])
        self.assertIsNone(vacio["spf"])


class NombreArchivoTest(unittest.TestCase):
    """Un fichero por cuenta, con el correo entero en el nombre."""

    def test_lleva_el_correo_y_la_extension(self):
        self.assertEqual(exportar.nombre_archivo("ana@d.tld"),
                         "ana@d.tld.tar.gz")

    def test_cada_dominio_tiene_su_archivo(self):
        self.assertNotEqual(exportar.nombre_archivo("ana@uno.tld"),
                            exportar.nombre_archivo("ana@dos.tld"))

    def test_un_correo_con_barras_no_abre_carpetas(self):
        self.assertNotIn("/", exportar.nombre_archivo("a/b@d.tld"))
        self.assertNotIn("/", exportar.nombre_archivo("../a@d.tld"))


class ArchivoDeCuentaTest(unittest.TestCase):
    """El .tar.gz lleva el buzon completo y las fichas, y no toca el disco."""

    def setUp(self):
        import os
        import tempfile
        exportar.CFG.clear()
        exportar.CFG.update({"admin": "a:b", "url": "http://stalwart:8080",
                             "fecha": "2026-12-12"})
        self.raiz = tempfile.mkdtemp()
        self._entorno = dict(os.environ)
        os.environ["BACKUP_DIR"] = self.raiz
        os.environ["BACKUP_STATE_DIR"] = self.raiz
        self.cuenta = {"id": "c1", "correo": "ana@d.tld", "dominio": "d.tld",
                       "cuota_bytes": None, "uso_bytes": 0, "rol": None,
                       "alias": []}
        self.contexto = {
            "fecha": "2026-12-12",
            "dominios": {"d.tld": "d1"},
            "cuentas": [self.cuenta],
            "firmas": [],
            "spam": {"reglas": []},
            "dns": {"d.tld": {"spf": "v=spf1 mx -all", "dmarc": None}},
        }

    def tearDown(self):
        import os
        import shutil
        os.environ.clear()
        os.environ.update(self._entorno)
        shutil.rmtree(self.raiz, ignore_errors=True)
        exportar.CFG.clear()

    def _jmap(self, carpetas, correos, falla=None):
        def falso(metodo, argumentos, using=None):
            if metodo == "Mailbox/get":
                return {"list": carpetas}
            if metodo == "Email/query":
                return {"ids": list(correos.get(argumentos["filter"]["inMailbox"],
                                                []))}
            if metodo == "Email/get":
                return {"list": [{"id": i, "blobId": "b-" + i}
                                 for i in argumentos["ids"]]}
            if metodo == "SieveScript/get":
                return {"list": []}
            if metodo in ("AddressBook/get", "ContactCard/query",
                          "ContactCard/get"):
                return {"list": [], "ids": []}
            raise AssertionError("llamada inesperada: %s" % metodo)
        return falso

    def _descargar(self, falla=()):
        def falso(account_id, blob_id, nombre=None, tipo=None):
            if blob_id in falla:
                raise RuntimeError("sin blob")
            return ("crudo:" + blob_id).encode()
        return falso

    def _archivo(self, carpetas, correos, falla=None, bloques=()):
        from unittest import mock
        with mock.patch.object(exportar, "jmap",
                               self._jmap(carpetas, correos)), \
                mock.patch.object(exportar, "descargar",
                                  self._descargar(falla or bloques)):
            return exportar.archivo_de_cuenta(self.cuenta, self.contexto)

    def _nombres(self, datos):
        import io
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(datos), mode="r:gz") as tar:
            return sorted(tar.getnames())

    def test_nombre_y_extension(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]})
        self.assertEqual(archivo["archivo"], "ana@d.tld.tar.gz")

    def test_lleva_los_eml_y_las_fichas(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1", "e2"]})
        nombres = self._nombres(archivo["datos"])
        self.assertEqual(nombres, [
            "d.tld/ana@d.tld/Entrada/0.eml",
            "d.tld/ana@d.tld/Entrada/1.eml",
            "d.tld/ana@d.tld/contactos.json",
            "d.tld/ana@d.tld/cuenta.json",
            "d.tld/ana@d.tld/mensajes.json",
            "d.tld/dominio.json",
            "spam.json"])
        self.assertEqual(archivo["mensajes"], 2)
        self.assertEqual(archivo["carpetas"], 1)
        self.assertEqual(archivo["fallos"], 0)

    def test_el_eml_va_byte_a_byte(self):
        import io
        import tarfile
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]})
        with tarfile.open(fileobj=io.BytesIO(archivo["datos"]),
                          mode="r:gz") as tar:
            crudo = tar.extractfile("d.tld/ana@d.tld/Entrada/0.eml").read()
        self.assertEqual(crudo, b"crudo:b-e1")

    def test_dentro_las_fichas_son_json_legible(self):
        import io
        import json
        import tarfile
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]})
        with tarfile.open(fileobj=io.BytesIO(archivo["datos"]),
                          mode="r:gz") as tar:
            cuenta = json.loads(
                tar.extractfile("d.tld/ana@d.tld/cuenta.json").read())
            dominio = json.loads(
                tar.extractfile("d.tld/dominio.json").read())
            spam = json.loads(tar.extractfile("spam.json").read())
        self.assertEqual(cuenta["correo"], "ana@d.tld")
        self.assertEqual(dominio["spf"], "v=spf1 mx -all")
        self.assertEqual(dominio["mensajes"], 1)
        self.assertEqual(spam, {"reglas": []})

    def test_no_escribe_nada_en_disco(self):
        import os
        self._archivo([{"id": "m1", "name": "Entrada"}], {"m1": ["e1"]})
        self.assertEqual(os.listdir(self.raiz), [])

    def test_un_mensaje_que_falla_no_corta_el_buzon(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1", "e2"]}, falla=("b-e1",))
        self.assertEqual(archivo["fallos"], 1)
        self.assertEqual(archivo["mensajes"], 1)
        self.assertEqual(self._nombres(archivo["datos"]), [
            "d.tld/ana@d.tld/Entrada/0.eml",
            "d.tld/ana@d.tld/contactos.json",
            "d.tld/ana@d.tld/cuenta.json",
            "d.tld/ana@d.tld/mensajes.json",
            "d.tld/dominio.json",
            "spam.json"])

    def test_dos_carpetas_que_se_llaman_igual_no_se_pisan(self):
        carpetas = [{"id": "m1", "name": "2025", "parentId": "p1"},
                    {"id": "p1", "name": "Recibos"},
                    {"id": "m2", "name": "Recibos/2025"}]
        archivo = self._archivo(carpetas, {"m1": ["e1"], "m2": ["e2"]})
        self.assertEqual(archivo["mensajes"], 2)
        nombres = self._nombres(archivo["datos"])
        self.assertEqual(len(nombres), 7)
        # El segundo mensaje cae en el indice libre: no pisa al primero.
        self.assertIn("d.tld/ana@d.tld/Recibos_2025/0.eml", nombres)
        self.assertIn("d.tld/ana@d.tld/Recibos_2025/1.eml", nombres)

    def test_el_spam_del_contexto_se_reutiliza(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}], {})
        self.assertEqual(archivo["mensajes"], 0)
        self.assertIn("spam.json", self._nombres(archivo["datos"]))


class MensajesJsonTest(unittest.TestCase):
    """`mensajes.json` lleva las marcas de cada mensaje, emparejables por `n`.

    Las marcas (leido, destacado, spam, fecha de recepcion) no viajan en el
    `.eml` crudo: si no se guardan aparte se pierden al restaurar. Van en un
    fichero del propio archivo de la cuenta, una entrada por mensaje y en el
    mismo orden que los `.eml` de su carpeta.
    """

    # Lo que devuelve el servidor por cada id, aparte del blobId.
    MARCAS = {
        "e1": {"keywords": {"$seen": True, "$flagged": True},
               "receivedAt": "2026-12-01T10:00:00Z",
               "messageId": "<uno@d.tld>"},
        "e2": {"keywords": {"$junk": True},
               "receivedAt": "2026-12-02T11:30:00Z",
               "messageId": "<dos@d.tld>"},
    }

    def setUp(self):
        import os
        import tempfile
        exportar.CFG.clear()
        exportar.CFG.update({"admin": "a:b", "url": "http://stalwart:8080",
                             "fecha": "2026-12-12"})
        self.raiz = tempfile.mkdtemp()
        self._entorno = dict(os.environ)
        os.environ["BACKUP_DIR"] = self.raiz
        os.environ["BACKUP_STATE_DIR"] = self.raiz
        self.cuenta = {"id": "c1", "correo": "ana@d.tld", "dominio": "d.tld",
                       "cuota_bytes": None, "uso_bytes": 0, "rol": None,
                       "alias": []}
        self.contexto = {
            "fecha": "2026-12-12",
            "dominios": {"d.tld": "d1"},
            "cuentas": [self.cuenta],
            "firmas": [],
            "spam": {"reglas": []},
            "dns": {"d.tld": {"spf": None, "dmarc": None}},
        }

    def tearDown(self):
        import os
        import shutil
        os.environ.clear()
        os.environ.update(self._entorno)
        shutil.rmtree(self.raiz, ignore_errors=True)
        exportar.CFG.clear()

    def _jmap(self, carpetas, correos, sin_marcas=False):
        def falso(metodo, argumentos, using=None):
            if metodo == "Mailbox/get":
                return {"list": carpetas}
            if metodo == "Email/query":
                return {"ids": list(correos.get(argumentos["filter"]["inMailbox"],
                                                []))}
            if metodo == "Email/get":
                # El exportador tiene que pedir las marcas en esta llamada: una
                # consulta de mas por mensaje romperia el ciclo.
                for pedida in ("keywords", "receivedAt", "messageId"):
                    self.assertIn(pedida, argumentos["properties"])
                lista = []
                for email_id in argumentos["ids"]:
                    item = {"id": email_id, "blobId": "b-" + email_id,
                            "mailboxIds": {"m1": True}}
                    if not sin_marcas:
                        item.update(self.MARCAS.get(email_id) or {})
                    lista.append(item)
                return {"list": lista}
            if metodo == "SieveScript/get":
                return {"list": []}
            if metodo in ("AddressBook/get", "ContactCard/query",
                          "ContactCard/get"):
                return {"list": [], "ids": []}
            raise AssertionError("llamada inesperada: %s" % metodo)
        return falso

    def _descargar(self, falla=()):
        def falso(account_id, blob_id, nombre=None, tipo=None):
            if blob_id in falla:
                raise RuntimeError("sin blob")
            return ("crudo:" + blob_id).encode()
        return falso

    def _archivo(self, carpetas, correos, falla=(), sin_marcas=False):
        from unittest import mock
        with mock.patch.object(exportar, "jmap",
                               self._jmap(carpetas, correos, sin_marcas)), \
                mock.patch.object(exportar, "descargar",
                                  self._descargar(falla)):
            return exportar.archivo_de_cuenta(self.cuenta, self.contexto)

    def _leer(self, datos, ruta):
        import io
        import json
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(datos), mode="r:gz") as tar:
            return json.loads(tar.extractfile(ruta).read())

    def _bruto(self, datos, ruta):
        import io
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(datos), mode="r:gz") as tar:
            return tar.extractfile(ruta).read()

    def _nombres(self, datos):
        import io
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(datos), mode="r:gz") as tar:
            return tar.getnames()

    def test_mensajes_json_aparece_en_el_archivo(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]})
        self.assertIn("d.tld/ana@d.tld/mensajes.json",
                      self._nombres(archivo["datos"]))

    def test_una_entrada_por_cada_eml(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1", "e2"]})
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        eml = [n for n in self._nombres(archivo["datos"])
               if n.endswith(".eml")]
        self.assertEqual(len(marcas), len(eml))
        self.assertEqual(archivo["mensajes"], len(marcas))

    def test_cada_entrada_empareja_con_su_eml(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1", "e2"]})
        nombres = self._nombres(archivo["datos"])
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        # El `n` de cada entrada es el nombre exacto de su .eml en la carpeta.
        for marca in marcas:
            ruta = "d.tld/ana@d.tld/%s/%d.eml" % (marca["carpeta"], marca["n"])
            self.assertIn(ruta, nombres)
        self.assertEqual([m["n"] for m in marcas], [0, 1])

    def test_conserva_keywords_received_at_y_message_id(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1", "e2"]})
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        self.assertEqual(marcas[0], {
            "carpeta": "Entrada", "n": 0,
            "messageId": "<uno@d.tld>",
            "huella": exportar.huella_eml(b"crudo:b-e1"),
            "keywords": {"$seen": True, "$flagged": True},
            "receivedAt": "2026-12-01T10:00:00Z"})
        self.assertEqual(marcas[1]["keywords"], {"$junk": True})
        self.assertEqual(marcas[1]["receivedAt"], "2026-12-02T11:30:00Z")
        self.assertEqual(marcas[1]["messageId"], "<dos@d.tld>")

    def test_cada_carpeta_lleva_su_nombre_y_su_cuenta(self):
        archivo = self._archivo(
            [{"id": "m1", "name": "Entrada"}, {"id": "m2", "name": "Enviados"}],
            {"m1": ["e1"], "m2": ["e2"]})
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        por_carpeta = {(m["carpeta"], m["n"]): m["messageId"] for m in marcas}
        self.assertEqual(por_carpeta, {("Entrada", 0): "<uno@d.tld>",
                                       ("Enviados", 0): "<dos@d.tld>"})

    def test_un_mensaje_que_falla_no_deja_entrada(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1", "e2"]}, falla=("b-e1",))
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        # Sin .eml no hay nada que emparejar: su marca tampoco se guarda.
        self.assertEqual(len(marcas), 1)
        self.assertEqual(marcas[0]["messageId"], "<dos@d.tld>")
        self.assertEqual(marcas[0]["n"], 0)

    def test_sin_marcas_del_servidor_no_se_inventan(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]}, sin_marcas=True)
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        esperado = {"carpeta": "Entrada", "n": 0, "messageId": None,
                    "huella": exportar.huella_eml(b"crudo:b-e1"),
                    "keywords": {}, "receivedAt": None}
        self.assertEqual(marcas, [esperado])

    def test_la_huella_es_la_del_eml_guardado_en_el_archivo(self):
        # La huella tiene que ser la del contenido que se escribe en el tar, no
        # la de una cabecera retocada: es lo unico que reconoce un mensaje sin
        # `messageId` al restaurarlo.
        import hashlib
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]})
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        crudo = self._bruto(archivo["datos"],
                            "d.tld/ana@d.tld/Entrada/0.eml")
        self.assertEqual(marcas[0]["huella"],
                         hashlib.sha256(crudo).hexdigest())

    def test_un_mensaje_sin_message_id_lleva_huella(self):
        archivo = self._archivo([{"id": "m1", "name": "Entrada"}],
                                {"m1": ["e1"]}, sin_marcas=True)
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        self.assertIsNone(marcas[0]["messageId"])
        self.assertEqual(marcas[0]["huella"],
                         exportar.huella_eml(b"crudo:b-e1"))

    def test_la_carpeta_va_como_quedo_en_la_ruta_del_eml(self):
        # Una carpeta con barra se aplana al sacarla del buzon: la entrada
        # tiene que llevar ese mismo nombre o no empareja con su `.eml`.
        archivo = self._archivo([{"id": "m1", "name": "Recibos/2025"}],
                                {"m1": ["e1"]})
        nombres = self._nombres(archivo["datos"])
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        self.assertEqual(marcas[0]["carpeta"], "Recibos_2025")
        self.assertIn("d.tld/ana@d.tld/Recibos_2025/0.eml", nombres)

    def test_indice_corrido_tambien_empareja(self):
        # Dos carpetas que quedan con el mismo nombre: la segunda corre su
        # indice para no pisar a la primera, y su marca apunta ese indice.
        carpetas = [{"id": "m1", "name": "2025", "parentId": "p1"},
                    {"id": "p1", "name": "Recibos"},
                    {"id": "m2", "name": "Recibos/2025"}]
        archivo = self._archivo(carpetas, {"m1": ["e1"], "m2": ["e2"]})
        nombres = self._nombres(archivo["datos"])
        marcas = self._leer(archivo["datos"], "d.tld/ana@d.tld/mensajes.json")
        self.assertEqual([(m["carpeta"], m["n"], m["messageId"])
                          for m in marcas],
                         [("Recibos_2025", 0, "<uno@d.tld>"),
                          ("Recibos_2025", 1, "<dos@d.tld>")])
        for marca in marcas:
            self.assertIn("d.tld/ana@d.tld/%s/%d.eml"
                          % (marca["carpeta"], marca["n"]), nombres)

    def test_sigue_sin_escribir_nada_en_disco(self):
        import os
        self._archivo([{"id": "m1", "name": "Entrada"}], {"m1": ["e1"]})
        self.assertEqual(os.listdir(self.raiz), [])


if __name__ == "__main__":
    unittest.main()

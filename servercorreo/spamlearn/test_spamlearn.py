"""Pruebas de las funciones puras de spamlearn.

No tocan la red ni el servidor: solo las decisiones que conviene tener fijas
(normalizar remitentes, decidir dominio o direccion, y armar el `condition` en
el formato codificado que espera Stalwart).

Se corren desde esta carpeta:

    python3 -m unittest -v test_spamlearn.py
"""

import unittest

import spamlearn as sl


class ListaDominiosTest(unittest.TestCase):
    def test_ordena_minusculas_y_quita_espacios(self):
        self.assertEqual(
            sl.lista_dominios(" ZottaWeb.site , zottapublicidad.com ", "x.com"),
            ["zottaweb.site", "zottapublicidad.com"],
        )

    def test_quita_puntos_finales_y_repetidos(self):
        self.assertEqual(sl.lista_dominios("a.com.,A.com,a.com", "x.com"),
                         ["a.com"])

    def test_vacio_usa_el_defecto(self):
        self.assertEqual(sl.lista_dominios("", "zottaweb.site"),
                         ["zottaweb.site"])
        self.assertEqual(sl.lista_dominios(None, "zottaweb.site"),
                         ["zottaweb.site"])
        self.assertEqual(sl.lista_dominios(" , , ", "zottaweb.site"),
                         ["zottaweb.site"])

    def test_defecto_de_fabrica_trae_los_gratuitos(self):
        self.assertIn("gmail.com", sl.lista_dominios(None,
                                                     sl.DEFAULT_FREEMAIL_DOMAINS))
        self.assertIn("outlook.com",
                      sl.lista_dominios(None, sl.DEFAULT_FREEMAIL_DOMAINS))


class ExtraerDireccionTest(unittest.TestCase):
    def test_normaliza_a_minusculas(self):
        self.assertEqual(sl.extraer_direccion("Algo@Gmail.COM"), "algo@gmail.com")

    def test_acepta_nombre_delante(self):
        self.assertEqual(sl.extraer_direccion("Nombre Apellido <A@B.COM>"),
                         "a@b.com")
        self.assertEqual(sl.extraer_direccion("<a@b.com>"), "a@b.com")

    def test_rechaza_lo_que_no_es_direccion(self):
        for valor in ["", None, "sin-arroba", "a@b", "@b.com", "a@",
                      "a@@b.com", "a b@c.com", "a@b..com", "a@-b.com",
                      "a@b.c", "a'b@c.com"]:
            self.assertIsNone(sl.extraer_direccion(valor), valor)

    def test_rechaza_ip_como_dominio(self):
        self.assertIsNone(sl.extraer_direccion("a@1.2.3.4"))


class EsDominioValidoTest(unittest.TestCase):
    def test_acepta_dominios_normales(self):
        for valor in ["gmail.com", "zottapublicidad.com", "a.co",
                      "xn--bcher-kva.de", "sub.dominio.com", "gmail.com."]:
            self.assertTrue(sl.es_dominio_valido(valor), valor)

    def test_rechaza_basura(self):
        for valor in ["", None, "localhost", "a", "1.2.3.4", "-a.com",
                      "a-.com", "a_b.com", "a..com", "a@b.com", "ñ.com",
                      "a" * 64 + ".com"]:
            self.assertFalse(sl.es_dominio_valido(valor), valor)


class ClasificarTest(unittest.TestCase):
    PROPIOS = sl.lista_dominios(None, sl.DEFAULT_OWN_DOMAINS)
    FREEMAIL = sl.lista_dominios(None, sl.DEFAULT_FREEMAIL_DOMAINS)

    def test_dominio_propio_no_se_bloquea(self):
        self.assertIsNone(sl.clasificar("alejandro@zottaweb.site", self.PROPIOS,
                                        self.FREEMAIL))
        self.assertIsNone(sl.clasificar("ALGO@ZottaPublicidad.COM",
                                        self.PROPIOS, self.FREEMAIL))

    def test_gratuito_bloquea_la_direccion_exacta(self):
        self.assertEqual(sl.clasificar("Spam@Gmail.com", self.PROPIOS,
                                       self.FREEMAIL),
                         (sl.TIPO_DIRECCION, "spam@gmail.com"))
        self.assertEqual(sl.clasificar("algo@hotmail.es", self.PROPIOS,
                                       self.FREEMAIL),
                         (sl.TIPO_DIRECCION, "algo@hotmail.es"))

    def test_dominio_normal_bloquea_el_dominio(self):
        self.assertEqual(sl.clasificar("ofertas@spam.example.com", self.PROPIOS,
                                       self.FREEMAIL),
                         (sl.TIPO_DOMINIO, "spam.example.com"))

    def test_sin_lista_de_gratuitos_el_dominio_entero_se_bloquearia(self):
        # Documenta por que existe la lista: sin ella, un solo reporte de Gmail
        # bloquearia gmail.com entero.
        self.assertEqual(sl.clasificar("algo@gmail.com", self.PROPIOS, []),
                         (sl.TIPO_DOMINIO, "gmail.com"))

    def test_invalido_no_produce_nada(self):
        for valor in ["", None, "no-es-correo", "a@b", "a@1.2.3.4"]:
            self.assertIsNone(sl.clasificar(valor, self.PROPIOS, self.FREEMAIL),
                              valor)

    def test_dominio_propio_gana_aunque_sea_gratuito(self):
        freemail = sl.lista_dominios(None, "zottaweb.site,gmail.com")
        self.assertIsNone(sl.clasificar("algo@zottaweb.site", self.PROPIOS,
                                        freemail))


class NombreReglaTest(unittest.TestCase):
    def test_prefijos_distinguibles(self):
        self.assertEqual(sl.nombre_regla(sl.TIPO_DOMINIO, "spam.example.com"),
                         "USER_REPORTED_D_spam.example.com")
        self.assertEqual(sl.nombre_regla(sl.TIPO_DIRECCION, "algo@gmail.com"),
                         "USER_REPORTED_A_algo@gmail.com")

    def test_tipo_desconocido(self):
        with self.assertRaises(ValueError):
            sl.nombre_regla("otro", "x.com")


class ConstruirConditionTest(unittest.TestCase):
    def test_dominio(self):
        self.assertEqual(
            sl.construir_condition(sl.TIPO_DOMINIO, "spam.example.com"),
            {
                "match": {"0": {"if": "from_domain == 'spam.example.com'",
                                "then": "'USER_REPORTED'"}},
                "else": "false",
            },
        )

    def test_direccion(self):
        self.assertEqual(
            sl.construir_condition(sl.TIPO_DIRECCION, "algo@gmail.com"),
            {
                "match": {"0": {"if": "from == 'algo@gmail.com'",
                                "then": "'USER_REPORTED'"}},
                "else": "false",
            },
        )

    def test_claves_exactas(self):
        # El servidor deserializa `match` como mapa con claves numericas y
        # exige `else` no vacio: "false" es "no pongo tag".
        condicion = sl.construir_condition(sl.TIPO_DOMINIO, "a.com")
        self.assertEqual(sorted(condicion), ["else", "match"])
        self.assertEqual(list(condicion["match"]), ["0"])
        self.assertEqual(sorted(condicion["match"]["0"]), ["if", "then"])
        self.assertNotEqual(condicion["else"], "")

    def test_tipo_desconocido(self):
        with self.assertRaises(ValueError):
            sl.construir_condition("otro", "a.com")


class LoReportoUnaPersonaTest(unittest.TestCase):
    """El guard: `Yes` lo archivo el filtro, `No` lo movio una persona."""

    def test_yes_no_aprende(self):
        # Lo archivo el filtro: aprender de aqui convertiria su falso positivo
        # en un rebote permanente del dominio.
        self.assertFalse(sl.lo_reporto_una_persona("Yes"))
        self.assertFalse(sl.lo_reporto_una_persona("YES"))
        self.assertFalse(sl.lo_reporto_una_persona("  yes  "))

    def test_no_aprende(self):
        self.assertTrue(sl.lo_reporto_una_persona("No"))
        self.assertTrue(sl.lo_reporto_una_persona("NO"))
        self.assertTrue(sl.lo_reporto_una_persona("  no  "))

    def test_header_ausente_no_aprende(self):
        for valor in [None, "", "   "]:
            self.assertFalse(sl.lo_reporto_una_persona(valor), valor)

    def test_valor_raro_no_aprende(self):
        for valor in ["Maybe", "Yes, reason=calendar-update", "0", "no spam"]:
            self.assertFalse(sl.lo_reporto_una_persona(valor), valor)

    def test_motivo_detras_de_coma(self):
        # El servidor puede añadir ", reason=..." detras del valor.
        self.assertTrue(sl.lo_reporto_una_persona("No, reason=calendar-update"))


class ObjetosTest(unittest.TestCase):
    def test_objeto_regla(self):
        objeto = sl.objeto_regla(sl.TIPO_DOMINIO, "spam.example.com")
        self.assertEqual(objeto["@type"], "Any")
        self.assertEqual(objeto["name"], "USER_REPORTED_D_spam.example.com")
        self.assertIs(objeto["enable"], True)
        self.assertEqual(objeto["priority"], 5000)
        self.assertEqual(objeto["condition"],
                         sl.construir_condition(sl.TIPO_DOMINIO,
                                                "spam.example.com"))

    def test_objeto_regla_direccion(self):
        objeto = sl.objeto_regla(sl.TIPO_DIRECCION, "algo@gmail.com")
        self.assertEqual(objeto["name"], "USER_REPORTED_A_algo@gmail.com")
        self.assertIn("from ==", objeto["condition"]["match"]["0"]["if"])

    def test_objeto_tag(self):
        self.assertEqual(sl.objeto_tag(),
                         {"@type": "Score", "tag": "USER_REPORTED",
                          "score": 20.0})


class ReglasFaltantesTest(unittest.TestCase):
    def test_solo_lo_que_no_existe(self):
        destinos = {(sl.TIPO_DOMINIO, "spam.example.com"),
                    (sl.TIPO_DIRECCION, "algo@gmail.com")}
        existentes = {"USER_REPORTED_D_spam.example.com": True}
        self.assertEqual(sl.reglas_faltantes(destinos, existentes),
                         [(sl.TIPO_DIRECCION, "algo@gmail.com")])

    def test_duplicados_y_orden_estable(self):
        destinos = {(sl.TIPO_DOMINIO, "b.com"), (sl.TIPO_DOMINIO, "a.com"),
                    (sl.TIPO_DOMINIO, "a.com")}
        self.assertEqual(sl.reglas_faltantes(destinos, {}),
                         [(sl.TIPO_DOMINIO, "a.com"),
                          (sl.TIPO_DOMINIO, "b.com")])

    def test_deshabilitada_no_se_recrea(self):
        # Una regla apagada a proposito no se toca ni se duplica.
        existentes = {"USER_REPORTED_A_algo@gmail.com": False}
        self.assertEqual(
            sl.reglas_faltantes({(sl.TIPO_DIRECCION, "algo@gmail.com")},
                                existentes), [])

    def test_sin_destinos(self):
        self.assertEqual(sl.reglas_faltantes(set(), {}), [])


class IntervaloTest(unittest.TestCase):
    def test_defecto_y_basura(self):
        import os
        previo = os.environ.pop("SPAMLEARN_INTERVAL", None)
        try:
            self.assertEqual(sl.intervalo(), sl.SLEEP_SECONDS)
            os.environ["SPAMLEARN_INTERVAL"] = "abc"
            self.assertEqual(sl.intervalo(), sl.SLEEP_SECONDS)
            os.environ["SPAMLEARN_INTERVAL"] = "900"
            self.assertEqual(sl.intervalo(), 900)
            # Un valor absurdo no puede dejar el bucle girando sin pausa.
            os.environ["SPAMLEARN_INTERVAL"] = "0"
            self.assertEqual(sl.intervalo(), sl.MIN_SLEEP_SECONDS)
        finally:
            if previo is None:
                os.environ.pop("SPAMLEARN_INTERVAL", None)
            else:
                os.environ["SPAMLEARN_INTERVAL"] = previo


if __name__ == "__main__":
    unittest.main()

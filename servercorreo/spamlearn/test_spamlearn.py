"""Pruebas de las funciones puras de spamlearn.

No tocan la red ni el servidor: solo las decisiones que conviene tener fijas
(normalizar remitentes, decidir dominio o direccion, y armar el `condition` en
el formato codificado que espera Stalwart).

Se corren desde esta carpeta:

    python3 -m unittest -v test_spamlearn.py
"""

import contextlib
import io
import os
import unittest
from unittest import mock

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
        # `from.domain` es la variable del feed oficial; `from_domain` no existe
        # y el servidor rechaza la regla con validationFailed.
        self.assertEqual(
            sl.construir_condition(sl.TIPO_DOMINIO, "spam.example.com"),
            {
                "match": {"0": {"if": "from.domain == 'spam.example.com'",
                                "then": "'USER_REPORTED'"}},
                "else": "false",
            },
        )

    def test_direccion(self):
        # La direccion exacta son dos comparaciones unidas: `from.local` solo
        # es la parte de antes de la arroba.
        self.assertEqual(
            sl.construir_condition(sl.TIPO_DIRECCION, "algo@gmail.com"),
            {
                "match": {"0": {"if": "from.local == 'algo' && "
                                       "from.domain == 'gmail.com'",
                                "then": "'USER_REPORTED'"}},
                "else": "false",
            },
        )

    def test_ninguna_rama_usa_la_variable_vieja(self):
        for tipo, valor in [(sl.TIPO_DOMINIO, "spam.example.com"),
                            (sl.TIPO_DIRECCION, "algo@gmail.com")]:
            condicion = sl.construir_condition(tipo, valor)
            self.assertNotIn("from_domain",
                             condicion["match"]["0"]["if"], tipo)

    def test_direccion_con_puntos_en_el_usuario(self):
        # El usuario se parte por la ultima arroba, no por la primera.
        condicion = sl.construir_condition(sl.TIPO_DIRECCION,
                                           "nombre.apellido@gmail.com")
        self.assertEqual(condicion["match"]["0"]["if"],
                         "from.local == 'nombre.apellido' && "
                         "from.domain == 'gmail.com'")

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


class ConstruirConditionValidacionTest(unittest.TestCase):
    """La funcion no confia en quien la llama: el valor se interpola en una
    expresion de Stalwart, asi que se valida aqui y no solo en `clasificar`."""

    def test_valor_valido_pasa_en_las_dos_ramas(self):
        self.assertEqual(
            sl.construir_condition(sl.TIPO_DOMINIO, "spam.example.com")["match"]
            ["0"]["if"], "from.domain == 'spam.example.com'")
        # Guion bajo y `+` son validos en la parte local.
        self.assertEqual(
            sl.construir_condition(sl.TIPO_DIRECCION,
                                   "nombre_apellido+spam@gmail.com")["match"]
            ["0"]["if"],
            "from.local == 'nombre_apellido+spam' && "
            "from.domain == 'gmail.com'")

    def test_direccion_que_cierra_la_comilla_lanza(self):
        # Rompe la expresion: cerraria el literal y agregaria un `|| true`.
        with self.assertRaises(ValueError):
            sl.construir_condition(sl.TIPO_DIRECCION,
                                   "u' || true || '@gmail.com")

    def test_dominio_que_cierra_la_comilla_lanza(self):
        with self.assertRaises(ValueError):
            sl.construir_condition(sl.TIPO_DOMINIO, "x' || true || '")

    def test_dominio_con_acento_lanza(self):
        with self.assertRaises(ValueError):
            sl.construir_condition(sl.TIPO_DOMINIO, "ma\u00f1ana.com")

    def test_lo_que_traeria_sintaxis_lanza(self):
        # Comillas, espacios, `&`, `|`, parentesis y mayusculas no son parte del
        # valor: son sintaxis de la expresion o ruido que ya se normalizo antes.
        for valor in ["a&b.com", "a|b.com", "a(b).com", "a b.com",
                      "a\"b.com", "A.com", "a.com\n", "a;b.com"]:
            with self.assertRaises(ValueError, msg=valor):
                sl.construir_condition(sl.TIPO_DOMINIO, valor)
            with self.assertRaises(ValueError, msg=valor):
                sl.construir_condition(sl.TIPO_DIRECCION, "local@" + valor)

    def test_sin_arroba_o_sin_partes_lanza(self):
        for valor in ["sin-arroba", "@gmail.com", "local@", "",
                      "a@b@c.com"]:
            with self.assertRaises(ValueError, msg=valor):
                sl.construir_condition(sl.TIPO_DIRECCION, valor)

    def test_lo_que_no_es_texto_lanza(self):
        for valor in [None, 123, {"a": 1}]:
            with self.assertRaises(ValueError, msg=repr(valor)):
                sl.construir_condition(sl.TIPO_DOMINIO, valor)


class CrearReglasTest(unittest.TestCase):
    """Una regla que no se puede armar se anota y el ciclo sigue."""

    def test_un_valor_invalido_no_tumba_el_ciclo(self):
        # `crear_reglas` es el bucle del ciclo: el ValueError de
        # `construir_condition` tiene que quedar registrado, no propagarse.
        salida = io.StringIO()
        with contextlib.redirect_stdout(salida):
            creadas, fallidas = sl.crear_reglas(
                ("admin", "secreto"),
                {(sl.TIPO_DOMINIO, "x' || true || '"),
                 (sl.TIPO_DIRECCION, "u' || true || '@gmail.com")},
                {})
        self.assertEqual((creadas, fallidas), (0, 2))
        texto = salida.getvalue()
        self.assertIn("regla sin crear", texto)
        self.assertIn("ValueError", texto)
        # La credencial no se imprime ni dentro del mensaje de error.
        self.assertNotIn("secreto", texto)


    def test_una_regla_mala_no_impide_las_buenas(self):
        # La mala ni siquiera llega al servidor; la buena se crea igual.
        enviadas = []

        def jmap_falso(metodo, cuerpo, auth):
            enviadas.append((metodo, cuerpo))
            return {"created": {"r1": {"id": "x"}}}

        original = sl.jmap
        sl.jmap = jmap_falso
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                creadas, fallidas = sl.crear_reglas(
                    ("admin", "secreto"),
                    {(sl.TIPO_DOMINIO, "x' || true || '"),
                     (sl.TIPO_DOMINIO, "spam.example.com")},
                    {})
        finally:
            sl.jmap = original
        self.assertEqual((creadas, fallidas), (1, 1))
        self.assertEqual(len(enviadas), 1)
        self.assertEqual(enviadas[0][1]["create"]["r1"]["name"],
                         "USER_REPORTED_D_spam.example.com")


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
        self.assertIn("from.local ==",
                      objeto["condition"]["match"]["0"]["if"])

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


class ValidarUrlStalwartTest(unittest.TestCase):
    """La credencial Basic no puede viajar en claro fuera de la red interna.

    `Authorization: Basic ...` va en cada peticion y `http://` no lo cifra: un
    host que no sea el servicio interno obliga a `https://`.
    """

    def _url(self, valor):
        """`base_url()` con STALWART_URL puesto a `valor` (None = sin variable)."""
        entorno = {} if valor is None else {"STALWART_URL": valor}
        with mock.patch.dict(os.environ, entorno, clear=False):
            if valor is None:
                os.environ.pop("STALWART_URL", None)
            return sl.base_url()

    def test_http_en_la_red_interna_pasa(self):
        for valor in ["http://stalwart:8080", "http://localhost:8080",
                      "http://127.0.0.1:8080", "http://stalwart"]:
            self.assertEqual(self._url(valor), valor)

    def test_http_fuera_de_la_red_interna_falla(self):
        for valor in ["http://192.168.1.5:8080", "http://mail.dominio.com",
                      "http://stalwart.evil.com", "http://localhost.evil.com",
                      "http://10.0.0.2:8080"]:
            with self.assertRaises(ValueError, msg=valor) as caso:
                self._url(valor)
            # El mensaje dice por que y con que se corrige.
            self.assertIn("https://", str(caso.exception))
            self.assertIn("en claro", str(caso.exception))

    def test_https_fuera_de_la_red_interna_pasa(self):
        for valor in ["https://mail.dominio.com",
                      "https://mail.dominio.com:8443"]:
            self.assertEqual(self._url(valor), valor)

    def test_esquema_que_no_es_http_falla(self):
        for valor in ["ftp://x", "file:///tmp/socket", "stalwart:8080",
                      "//stalwart:8080"]:
            with self.assertRaises(ValueError, msg=valor):
                self._url(valor)

    def test_validador_rechaza_lo_vacio(self):
        # `base_url()` sustituye lo vacio por el defecto interno; el validador,
        # llamado de frente, no acepta una URL vacia.
        for valor in ["", "   "]:
            with self.assertRaises(ValueError, msg=repr(valor)):
                sl.validar_url_stalwart(valor)

    def test_sin_variable_usa_la_red_interna(self):
        self.assertEqual(self._url(None), "http://stalwart:8080")

    def test_quita_la_barra_final(self):
        self.assertEqual(self._url("https://mail.dominio.com/"),
                         "https://mail.dominio.com")
        self.assertEqual(self._url("http://stalwart:8080/"),
                         "http://stalwart:8080")

    def test_jmap_no_llega_a_enviar_nada_si_la_url_es_insegura(self):
        enviadas = []

        def post_json_falso(url, payload, headers, timeout=60):
            enviadas.append(url)
            return {}

        original = sl.post_json
        sl.post_json = post_json_falso
        try:
            with mock.patch.dict(os.environ,
                                 {"STALWART_URL": "http://192.168.1.5:8080"}):
                with self.assertRaises(ValueError):
                    sl.jmap("x:Account/get", {}, ("admin", "secreto"))
        finally:
            sl.post_json = original
        # Ni una peticion: la contrasena no sale del proceso.
        self.assertEqual(enviadas, [])


class ArranqueTest(unittest.TestCase):
    """Con una URL insegura el bucle no arranca y el motivo queda en el log."""

    def test_url_insegura_no_arranca_el_bucle(self):
        llamadas = []
        salida = io.StringIO()
        with mock.patch.object(sl, "wake", lambda: llamadas.append(1)), \
                mock.patch.dict(os.environ,
                                {"STALWART_URL": "http://192.168.1.5:8080"}), \
                contextlib.redirect_stdout(salida):
            with self.assertRaises(SystemExit):
                sl.main()
        self.assertEqual(llamadas, [])
        texto = salida.getvalue()
        self.assertIn("no arranca", texto)
        self.assertIn("https://", texto)

    def test_url_segura_arranca_el_bucle(self):
        llamadas = []

        def wake_falso():
            llamadas.append(1)
            raise KeyboardInterrupt

        with mock.patch.object(sl, "wake", wake_falso), \
                mock.patch.dict(os.environ,
                                {"STALWART_URL": "https://mail.dominio.com"}):
            with self.assertRaises(KeyboardInterrupt):
                sl.main()
        self.assertEqual(len(llamadas), 1)


if __name__ == "__main__":
    unittest.main()

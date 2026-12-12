#!/usr/bin/env python3
"""Pruebas de las decisiones del servicio de backup, sin red ni Dropbox.

Solo se prueba lo puro: que se sube, con que ruta remota, como se llama el dia
y cuando toca el trabajo diario. Lo que necesita Stalwart o Dropbox no se
prueba aqui ni se da por bueno desde aqui.

    python3 -m unittest -v
"""

import datetime
import unittest

import main


class NombreDiaTest(unittest.TestCase):
    """La carpeta del dia tiene que ser la misma en disco y en Dropbox."""

    def test_fecha_iso_se_conserva(self):
        self.assertEqual(main.nombre_dia("2026-12-12"), "2026-12-12")

    def test_acepta_un_date(self):
        self.assertEqual(main.nombre_dia(datetime.date(2026, 12, 12)),
                         "2026-12-12")

    def test_recorta_espacios(self):
        self.assertEqual(main.nombre_dia("  2026-12-12 "), "2026-12-12")

    def test_otro_formato_no_vale(self):
        # Si se colara "12/12/2026" se crearia una carpeta distinta cada dia y
        # el incremental dejaria de encontrarse.
        for malo in ("12/12/2026", "2026-13-01", "ayer", ""):
            with self.assertRaises(ValueError):
                main.nombre_dia(malo)

    def test_none_no_vale(self):
        with self.assertRaises(ValueError):
            main.nombre_dia(None)


class RutaRemotaTest(unittest.TestCase):
    """La ruta de Dropbox es absoluta y no se sale de su raiz."""

    def test_une_la_raiz_y_lo_relativo(self):
        self.assertEqual(
            main.ruta_remota("/backups",
                             "2026-12-12/zottaweb.site/a@b/Entrada/0.eml"),
            "/backups/2026-12-12/zottaweb.site/a@b/Entrada/0.eml")

    def test_raiz_sin_barra_inicial(self):
        self.assertEqual(main.ruta_remota("backups", "2026-12-12/x.json"),
                         "/backups/2026-12-12/x.json")

    def test_no_duplica_barras(self):
        self.assertEqual(main.ruta_remota("/backups/",
                                          "/2026-12-12//x.json"),
                         "/backups/2026-12-12/x.json")

    def test_no_permite_escapar(self):
        with self.assertRaises(ValueError):
            main.ruta_remota("/backups", "../../etc/passwd")
        with self.assertRaises(ValueError):
            main.ruta_remota("/backups", "2026-12-12/../x.eml")

    def test_sin_relativa_no_hay_ruta(self):
        with self.assertRaises(ValueError):
            main.ruta_remota("/backups", "")


class PendientesTest(unittest.TestCase):
    """Solo es nuevo lo que no esta en subido.json y es copia de correo."""

    def test_lo_ya_subido_no_se_repite(self):
        subidos = {"2026-12-12/a@b/Entrada/0.eml": {}}
        self.assertEqual(main.pendientes(
            ["2026-12-12/a@b/Entrada/0.eml",
             "2026-12-12/a@b/Entrada/1.eml"], subidos),
            ["2026-12-12/a@b/Entrada/1.eml"])

    def test_solo_eml_y_json(self):
        self.assertEqual(main.pendientes(
            ["2026-12-12/a@b/Entrada/0.eml",
             "2026-12-12/a@b/Entrada/nota.txt",
             "2026-12-12/a@b/cuenta.json",
             "2026-12-12/a@b/estado.json"], {}),
            ["2026-12-12/a@b/Entrada/0.eml",
             "2026-12-12/a@b/cuenta.json",
             "2026-12-12/a@b/estado.json"])

    def test_la_extension_no_distingue_mayusculas(self):
        self.assertEqual(main.pendientes(["2026-12-12/a@b/0.EML"], {}),
                         ["2026-12-12/a@b/0.EML"])

    def test_ordena_para_que_el_arbol_suba_en_orden(self):
        self.assertEqual(main.pendientes(
            ["2026-12-12/b/1.eml", "2026-12-12/a/2.eml"], {}),
            ["2026-12-12/a/2.eml", "2026-12-12/b/1.eml"])

    def test_no_duplica_la_misma_ruta(self):
        self.assertEqual(main.pendientes(
            ["2026-12-12/a/0.eml", "2026-12-12/a/0.eml"], {}),
            ["2026-12-12/a/0.eml"])

    def test_marca_lo_oculto_y_las_carpetas(self):
        self.assertEqual(main.pendientes(
            ["2026-12-12/a/.oculto.eml", "2026-12-12/a/Entrada/"], {}), [])

    def test_vacio(self):
        self.assertEqual(main.pendientes([], {}), [])


class HorarioTest(unittest.TestCase):
    """Dos copias al dia, a las 08:00 y a las 19:00 de Colombia."""

    def test_por_defecto_dos_horas(self):
        esperado = (datetime.time(8, 0), datetime.time(19, 0))
        for crudo in (None, "", "   "):
            self.assertEqual(main.parse_horas(crudo), esperado)

    def test_varias_horas_separadas_por_coma(self):
        self.assertEqual(main.parse_horas("08:00,19:00"),
                         (datetime.time(8, 0), datetime.time(19, 0)))
        self.assertEqual(main.parse_horas(" 19:00 , 08:00 "),
                         (datetime.time(8, 0), datetime.time(19, 0)))

    def test_quita_las_repetidas(self):
        self.assertEqual(main.parse_horas("08:00,08:00,08:00"),
                         (datetime.time(8, 0),))

    def test_las_piezas_invalidas_se_ignoran(self):
        self.assertEqual(main.parse_horas("08:00,abc,25:00,12,,19:00"),
                         (datetime.time(8, 0), datetime.time(19, 0)))

    def test_todo_invalido_cae_en_el_defecto(self):
        self.assertEqual(main.parse_horas("abc,25:00,03:30:00"),
                         (datetime.time(8, 0), datetime.time(19, 0)))

    def test_una_sola_hora(self):
        self.assertEqual(main.parse_horas("06:15"), (datetime.time(6, 15),))


class HorasDebidasTest(unittest.TestCase):
    """Solo trabaja dentro de la hora de cada copia; nunca al arrancar."""

    HORAS = (datetime.time(8, 0), datetime.time(19, 0))

    def test_antes_de_la_primera_no_toca(self):
        self.assertEqual(main.horas_debidas(
            datetime.datetime(2026, 12, 12, 7, 59), self.HORAS), [])

    def test_al_empezar_la_hora_toca(self):
        self.assertEqual(main.horas_debidas(
            datetime.datetime(2026, 12, 12, 8, 0), self.HORAS),
            ["2026-12-12 08:00"])

    def test_dentro_de_la_hora_sigue_tocando(self):
        self.assertEqual(main.horas_debidas(
            datetime.datetime(2026, 12, 12, 8, 59), self.HORAS),
            ["2026-12-12 08:00"])

    def test_terminada_la_hora_ya_no_toca(self):
        self.assertEqual(main.horas_debidas(
            datetime.datetime(2026, 12, 12, 9, 0), self.HORAS), [])

    def test_la_segunda_hora_toca_aparte(self):
        self.assertEqual(main.horas_debidas(
            datetime.datetime(2026, 12, 12, 19, 10), self.HORAS),
            ["2026-12-12 19:00"])

    def test_si_ya_se_hizo_no_se_repite(self):
        ahora = datetime.datetime(2026, 12, 12, 8, 10)
        self.assertEqual(main.horas_debidas(ahora, self.HORAS,
                                            ["2026-12-12 08:00"]), [])

    def test_la_primera_hecha_no_bloquea_la_segunda(self):
        ahora = datetime.datetime(2026, 12, 12, 19, 5)
        self.assertEqual(main.horas_debidas(ahora, self.HORAS,
                                            ["2026-12-12 08:00"]),
                         ["2026-12-12 19:00"])

    def test_lo_hecho_ayer_no_cuenta(self):
        ahora = datetime.datetime(2026, 12, 12, 8, 5)
        self.assertEqual(main.horas_debidas(ahora, self.HORAS,
                                            ["2026-12-11 08:00"]),
                         ["2026-12-12 08:00"])

    def test_la_clave_lleva_dia_y_hora(self):
        self.assertEqual(main.clave_hora(datetime.date(2026, 12, 12),
                                         datetime.time(8, 0)),
                         "2026-12-12 08:00")


class RetencionTest(unittest.TestCase):
    """Siete dias en Dropbox: se conservan hoy y los seis anteriores."""

    HOY = datetime.date(2026, 12, 12)

    def test_el_corte_deja_siete_dias(self):
        # Corte = hoy-6: hoy y los seis anteriores, siete justos.
        corte = main.corte_retencion(self.HOY, 7)
        self.assertEqual(corte, datetime.date(2026, 12, 6))
        dias = [(corte + datetime.timedelta(days=i)).isoformat()
                for i in range(7)]
        dias.append("2026-12-06")
        self.assertEqual(main.fechas_a_borrar(dias, self.HOY, 7), [])

    def test_borra_solo_lo_anterior_al_corte(self):
        nombres = ["2026-12-12", "2026-12-06", "2026-12-05",
                   "2026-12-04", "2026-11-01"]
        self.assertEqual(main.fechas_a_borrar(nombres, self.HOY, 7),
                         ["2026-11-01", "2026-12-04", "2026-12-05"])

    def test_lo_que_no_es_una_fecha_iso_no_se_toca(self):
        nombres = ["ayer", "2026-12-4", "20261204", "2026-12-04.bak",
                   "_huerfano", "", None, "2026-13-01", "2026-02-31"]
        self.assertEqual(main.fechas_a_borrar(nombres, self.HOY, 7), [])

    def test_sin_nombres(self):
        self.assertEqual(main.fechas_a_borrar([], self.HOY, 7), [])
        self.assertEqual(main.fechas_a_borrar(None, self.HOY, 7), [])

    def test_no_repite_el_mismo_nombre(self):
        self.assertEqual(main.fechas_a_borrar(
            ["2026-12-01", "2026-12-01"], self.HOY, 7), ["2026-12-01"])

    def test_un_dia_de_retencion(self):
        # El corte se conserva: solo se va lo estrictamente anterior.
        self.assertEqual(main.fechas_a_borrar(
            ["2026-12-12", "2026-12-11", "2026-12-10"], self.HOY, 1),
            ["2026-12-10", "2026-12-11"])


class DiasTest(unittest.TestCase):
    """BACKUP_DIAS: un valor raro no puede borrar de mas."""

    def test_valor_valido(self):
        self.assertEqual(main.parse_dias("7"), 7)
        self.assertEqual(main.parse_dias(" 3 "), 3)

    def test_sin_valor_usa_siete(self):
        for crudo in (None, "", "  "):
            self.assertEqual(main.parse_dias(crudo), 7)

    def test_invalido_usa_siete(self):
        for malo in ("abc", "0", "-1", "7.5"):
            self.assertEqual(main.parse_dias(malo), 7)


class HoraColombiaTest(unittest.TestCase):
    """Colombia es UTC-5 fijo: no depende de tzdata."""

    def test_resta_cinco_horas(self):
        local = main.colombia_de(datetime.datetime(2026, 12, 12, 8, 30))
        self.assertEqual(local, datetime.datetime(2026, 12, 12, 3, 30))

    def test_el_dia_anterior_cuenta_como_anterior(self):
        local = main.colombia_de(datetime.datetime(2026, 12, 12, 2, 0))
        self.assertEqual(local, datetime.datetime(2026, 12, 11, 21, 0))


class AjusteExportarTest(unittest.TestCase):
    """El exportador tiene que escribir en la carpeta del dia de hoy."""

    def test_fija_la_fecha_y_la_raiz(self):
        entorno = main.entorno_exportar(
            {"STALWART_ADMIN": "admin:pw", "BACKUP_DIR": "/backups"},
            "2026-12-12")
        self.assertEqual(entorno["BACKUP_FECHA"], "2026-12-12")
        self.assertEqual(entorno["BACKUP_DIR"], "/backups")
        self.assertEqual(entorno["STALWART_ADMIN"], "admin:pw")

    def test_raiz_por_defecto(self):
        entorno = main.entorno_exportar({"STALWART_ADMIN": "admin:pw"},
                                        "2026-12-12")
        self.assertEqual(entorno["BACKUP_DIR"], "/backups")


class PodarTest(unittest.TestCase):
    """Borrar el original solo tiene sentido si ya esta arriba."""

    def test_borra_el_fichero_y_las_carpetas_que_quedan_vacias(self):
        import os
        import tempfile
        with tempfile.TemporaryDirectory() as raiz:
            hondo = os.path.join(raiz, "2026-12-12", "d", "a@b", "Entrada")
            os.makedirs(hondo)
            fichero = os.path.join(hondo, "0.eml")
            with open(fichero, "wb") as fh:
                fh.write(b"crudo")
            main.borrar_local(raiz, "2026-12-12/d/a@b/Entrada/0.eml")
            self.assertFalse(os.path.exists(fichero))
            self.assertFalse(os.path.exists(hondo))
            self.assertFalse(os.path.exists(os.path.join(raiz, "2026-12-12")))
            self.assertTrue(os.path.isdir(raiz))

    def test_no_toca_lo_que_quede_al_lado(self):
        import os
        import tempfile
        with tempfile.TemporaryDirectory() as raiz:
            carpeta = os.path.join(raiz, "2026-12-12")
            os.makedirs(carpeta)
            for nombre in ("0.eml", "1.eml"):
                with open(os.path.join(carpeta, nombre), "wb") as fh:
                    fh.write(b"x")
            main.borrar_local(raiz, "2026-12-12/0.eml")
            self.assertTrue(os.path.exists(os.path.join(carpeta, "1.eml")))
            self.assertTrue(os.path.isdir(carpeta))

    def test_ruta_que_se_escapa_no_se_borra(self):
        import os
        import tempfile
        with tempfile.TemporaryDirectory() as raiz:
            fuera = os.path.join(os.path.dirname(raiz), "no-borrar.eml")
            with open(fuera, "wb") as fh:
                fh.write(b"x")
            try:
                main.borrar_local(raiz, "../no-borrar.eml")
                self.assertTrue(os.path.exists(fuera))
            finally:
                os.unlink(fuera)


class RecorrerTest(unittest.TestCase):
    """Se recorre el arbol del dia, no la raiz entera sin orden."""

    def test_lista_los_ficheros_relativos_con_barra_normal(self):
        import os
        import tempfile
        with tempfile.TemporaryDirectory() as raiz:
            carpeta = os.path.join(raiz, "2026-12-12", "a@b")
            os.makedirs(carpeta)
            with open(os.path.join(carpeta, "cuenta.json"), "wb") as fh:
                fh.write(b"{}")
            with open(os.path.join(carpeta, "0.eml"), "wb") as fh:
                fh.write(b"crudo")
            self.assertEqual(main.recorrer(raiz),
                             ["2026-12-12/a@b/0.eml",
                              "2026-12-12/a@b/cuenta.json"])

    def test_raiz_inexistente_no_revienta(self):
        self.assertEqual(main.recorrer("/no/existe/mailbackup"), [])


class SobrantesTest(unittest.TestCase):
    """Lo que ya esta arriba y sigue en disco solo se borra."""

    def test_devuelve_solo_lo_registrado(self):
        subidos = {"2026-12-12/a/0.eml": {}, "2026-12-12/a/1.eml": {}}
        self.assertEqual(main.sobrantes(
            ["2026-12-12/a/0.eml", "2026-12-12/a/1.eml",
             "2026-12-12/a/2.eml"], subidos),
            ["2026-12-12/a/0.eml", "2026-12-12/a/1.eml"])

    def test_no_cuenta_lo_que_no_es_copia(self):
        subidos = {"2026-12-12/a/nota.txt": {}}
        self.assertEqual(main.sobrantes(["2026-12-12/a/nota.txt"], subidos), [])

    def test_vacio(self):
        self.assertEqual(main.sobrantes([], {}), [])


class WakeTest(unittest.TestCase):
    """Al arrancar no se copia: solo dentro de la hora de una copia."""

    def _wake(self, ahora, hechas=None):
        from unittest import mock
        entorno = {"BACKUP_HORAS": "08:00,19:00"}
        with mock.patch.dict(main.os.environ, entorno), \
                mock.patch.object(main, "colombia_now", lambda: ahora), \
                mock.patch.object(main, "leer_hechas", lambda: list(hechas or [])), \
                mock.patch.object(main, "ciclo", return_value=True) as ciclo, \
                mock.patch.object(main, "guardar_hechas") as guardar, \
                mock.patch.object(main, "latido") as latido:
            main.wake()
        self.assertTrue(latido.called)
        return ciclo, guardar

    def test_al_arrancar_fuera_de_las_horas_no_copia(self):
        for ahora in (datetime.datetime(2026, 12, 12, 3, 40),
                      datetime.datetime(2026, 12, 12, 12, 0),
                      datetime.datetime(2026, 12, 12, 21, 30)):
            ciclo, guardar = self._wake(ahora)
            self.assertFalse(ciclo.called, ahora)
            self.assertFalse(guardar.called, ahora)

    def test_a_las_ocho_trabaja_y_marca_la_hora(self):
        ciclo, guardar = self._wake(datetime.datetime(2026, 12, 12, 8, 10))
        self.assertTrue(ciclo.called)
        guardar.assert_called_once_with(["2026-12-12 08:00"])

    def test_a_las_siete_de_la_tarde_trabaja_otra_vez(self):
        ciclo, guardar = self._wake(datetime.datetime(2026, 12, 12, 19, 5),
                                    ["2026-12-12 08:00"])
        self.assertTrue(ciclo.called)
        guardar.assert_called_once_with(["2026-12-12 08:00", "2026-12-12 19:00"])

    def test_si_el_ciclo_falla_no_se_marca_la_hora(self):
        from unittest import mock
        with mock.patch.dict(main.os.environ, {"BACKUP_HORAS": "08:00,19:00"}), \
                mock.patch.object(main, "colombia_now",
                                  lambda: datetime.datetime(2026, 12, 12, 8, 5)), \
                mock.patch.object(main, "leer_hechas", lambda: []), \
                mock.patch.object(main, "ciclo", lambda: False), \
                mock.patch.object(main, "guardar_hechas") as guardar, \
                mock.patch.object(main, "latido"):
            main.wake()
        self.assertFalse(guardar.called)


class PurgarTest(unittest.TestCase):
    """La retencion borra en Dropbox lo anterior al corte, y solo eso."""

    def _correr(self, nombres, hoy=None, dias=7):
        from unittest import mock
        hoy = hoy or datetime.date(2026, 12, 12)

        class Cliente:
            def __init__(self):
                self.listados = None
                self.borradas = []

            def listar(self, raiz):
                self.listados = raiz
                return nombres

            def borrar(self, ruta):
                self.borradas.append(ruta)

        cliente = Cliente()
        with mock.patch.object(main.dropbox_subida, "desde_entorno",
                               lambda: cliente):
            borradas = main.purgar(hoy, dias)
        return cliente, borradas

    def test_borra_lo_viejo_y_respeta_el_corte(self):
        cliente, borradas = self._correr(
            ["2026-12-12", "2026-12-05", "2026-12-04", "2026-11-20",
             "no-es-una-fecha"])
        self.assertEqual(cliente.listados, "/backups")
        self.assertEqual(cliente.borradas,
                         ["/backups/2026-11-20", "/backups/2026-12-04",
                          "/backups/2026-12-05"])
        self.assertEqual(borradas, 3)

    def test_sin_credenciales_no_borra_nada(self):
        from unittest import mock
        with mock.patch.object(
                main.dropbox_subida, "desde_entorno",
                side_effect=main.dropbox_subida.ErrorCredenciales("falta X")):
            self.assertEqual(main.purgar(datetime.date(2026, 12, 12), 7), 0)

    def test_si_no_se_puede_listar_no_borra_nada(self):
        from unittest import mock

        class Cliente:
            def listar(self, raiz):
                raise main.dropbox_subida.ErrorDropbox(500, "sin servicio")

            def borrar(self, ruta):  # pragma: no cover - no debe llamarse
                raise AssertionError("no se puede borrar sin listar")

        with mock.patch.object(main.dropbox_subida, "desde_entorno",
                               lambda: Cliente()):
            self.assertEqual(main.purgar(datetime.date(2026, 12, 12), 7), 0)

    def test_un_fallo_al_borrar_no_corta_el_resto(self):
        from unittest import mock

        class Cliente:
            def __init__(self):
                self.intentos = []

            def listar(self, raiz):
                return ["2026-12-01", "2026-11-01"]

            def borrar(self, ruta):
                self.intentos.append(ruta)
                if ruta.endswith("2026-11-01"):
                    raise main.dropbox_subida.ErrorDropbox(500, "sin servicio")

        cliente = Cliente()
        with mock.patch.object(main.dropbox_subida, "desde_entorno",
                               lambda: cliente):
            self.assertEqual(main.purgar(datetime.date(2026, 12, 12), 7), 1)
        self.assertEqual(len(cliente.intentos), 2)


class SubidaTest(unittest.TestCase):
    """Subir, guardar y solo despues borrar: el orden es la garantia."""

    def setUp(self):
        import os
        import tempfile
        self.temporal = tempfile.TemporaryDirectory()
        self.raiz = self.temporal.name
        # El estado vive FUERA de /backups, como en el stack: si estuviera
        # dentro, su propio subido.json se subiria y se borraria solo.
        self.estado = tempfile.TemporaryDirectory()
        self.anterior = os.environ.get("BACKUP_STATE_DIR")
        os.environ["BACKUP_STATE_DIR"] = self.estado.name
        self.hondo = os.path.join(self.raiz, "2026-12-12", "a@b", "Entrada")
        os.makedirs(self.hondo)
        self.local = os.path.join(self.hondo, "0.eml")
        with open(self.local, "wb") as fh:
            fh.write(b"crudo")

    def tearDown(self):
        import os
        if self.anterior is None:
            os.environ.pop("BACKUP_STATE_DIR", None)
        else:
            os.environ["BACKUP_STATE_DIR"] = self.anterior
        self.temporal.cleanup()
        self.estado.cleanup()

    def _cliente(self, falla=False):
        class Cliente:
            def __init__(self):
                self.subidas = []
                self.carpetas = []

            def asegurar_carpeta(self, ruta):
                self.carpetas.append(ruta)

            def subir(self, ruta, datos):
                if falla:
                    raise main.dropbox_subida.ErrorDropbox(500, "sin servicio")
                self.subidas.append((ruta, datos))
        return Cliente()

    def _correr(self, cliente):
        from unittest import mock
        with mock.patch.object(main.dropbox_subida, "desde_entorno",
                               lambda: cliente):
            return main.subir_nuevos(self.raiz)

    def test_sube_con_ruta_remota_y_borra_el_original(self):
        import os
        cliente = self._cliente()
        subidos, borrados, fallos = self._correr(cliente)
        self.assertEqual(subidos, 1)
        self.assertEqual(borrados, 1)
        self.assertEqual(fallos, 0)
        self.assertEqual(cliente.subidas,
                         [("/backups/2026-12-12/a@b/Entrada/0.eml",
                           b"crudo")])
        self.assertEqual(cliente.carpetas, ["/backups/2026-12-12/a@b/Entrada"])
        self.assertFalse(os.path.exists(self.local))
        self.assertIn("2026-12-12/a@b/Entrada/0.eml", main.leer_subidos())

    def test_si_la_subida_falla_no_se_borra(self):
        import os
        cliente = self._cliente(falla=True)
        subidos, borrados, fallos = self._correr(cliente)
        self.assertEqual((subidos, borrados, fallos), (0, 0, 1))
        self.assertTrue(os.path.exists(self.local))
        self.assertEqual(main.leer_subidos(), {})

    def test_lo_ya_subido_se_borra_sin_volver_a_subir(self):
        import os
        cliente = self._cliente()
        self.assertEqual(self._correr(cliente)[0], 1)
        # El proceso se corta justo antes de borrar: el fichero sigue abajo.
        os.makedirs(self.hondo, exist_ok=True)
        with open(self.local, "wb") as fh:
            fh.write(b"crudo")
        cliente = self._cliente()
        subidos, borrados, fallos = self._correr(cliente)
        self.assertEqual((subidos, borrados, fallos), (0, 1, 0))
        self.assertEqual(cliente.subidas, [])
        self.assertFalse(os.path.exists(self.local))

    def test_el_estado_dentro_de_la_raiz_no_se_sube(self):
        import os
        viejo = os.environ["BACKUP_STATE_DIR"]
        os.environ["BACKUP_STATE_DIR"] = os.path.join(self.raiz, "state")
        os.makedirs(os.environ["BACKUP_STATE_DIR"], exist_ok=True)
        try:
            cliente = self._cliente()
            self.assertEqual(self._correr(cliente)[0], 1)
            self.assertEqual([r for r, _ in cliente.subidas],
                             ["/backups/2026-12-12/a@b/Entrada/0.eml"])
        finally:
            os.environ["BACKUP_STATE_DIR"] = viejo

    def test_sin_credenciales_no_sube_ni_borra(self):
        import os
        from unittest import mock
        with mock.patch.object(main.dropbox_subida, "desde_entorno",
                               side_effect=main.dropbox_subida.ErrorCredenciales(
                                   "falta la variable DROPBOX_BACKUP_APP_KEY")):
            self.assertEqual(main.subir_nuevos(self.raiz), (0, 0, 0))
        self.assertTrue(os.path.exists(self.local))


if __name__ == "__main__":
    unittest.main()

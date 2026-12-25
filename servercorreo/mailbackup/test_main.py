#!/usr/bin/env python3
"""Pruebas de las decisiones del servicio de backup, sin red ni B2.

Solo se prueba lo puro y lo que se puede falsear: que se sube, con que nombre
remoto, como se llama el dia, cuando toca el trabajo diario, que se limpia en
/backups y que se borra por retencion. Lo que necesita Stalwart o Backblaze no
se prueba aqui ni se da por bueno desde aqui.

    python3 -m unittest -v
"""

import datetime
import os
import shutil
import tempfile
import unittest
from unittest import mock

import main


class NombreDiaTest(unittest.TestCase):
    """La carpeta del dia tiene que ser la misma en B2 y en las fichas."""

    def test_fecha_iso_se_conserva(self):
        self.assertEqual(main.nombre_dia("2026-12-12"), "2026-12-12")

    def test_acepta_un_date(self):
        self.assertEqual(main.nombre_dia(datetime.date(2026, 12, 12)),
                         "2026-12-12")

    def test_recorta_espacios(self):
        self.assertEqual(main.nombre_dia("  2026-12-12 "), "2026-12-12")

    def test_otro_formato_no_vale(self):
        # Si se colara "12/12/2026" se crearia una carpeta distinta cada dia y
        # la retencion dejaria de encontrarlas.
        for malo in ("12/12/2026", "2026-13-01", "ayer", ""):
            with self.assertRaises(ValueError):
                main.nombre_dia(malo)

    def test_none_no_vale(self):
        with self.assertRaises(ValueError):
            main.nombre_dia(None)


class RutaRemotaTest(unittest.TestCase):
    """En B2 la ruta es el prefijo del nombre: sin barra inicial."""

    def test_une_raiz_dia_y_archivo(self):
        self.assertEqual(
            main.ruta_remota("backups", "2026-12-12", "a@d.tld.tar.gz"),
            "backups/2026-12-12/a@d.tld.tar.gz")

    def test_no_duplica_barras(self):
        self.assertEqual(main.ruta_remota("/backups/", "2026-12-12",
                                          "/a.tar.gz"),
                         "backups/2026-12-12/a.tar.gz")

    def test_no_permite_escapar(self):
        with self.assertRaises(ValueError):
            main.ruta_remota("backups", "2026-12-12", "../../etc/passwd")
        with self.assertRaises(ValueError):
            main.ruta_remota("../backups", "2026-12-12", "a.tar.gz")

    def test_sin_archivo_no_hay_ruta(self):
        with self.assertRaises(ValueError):
            main.ruta_remota("backups", "2026-12-12", "")
        with self.assertRaises(ValueError):
            main.ruta_remota("", "2026-12-12", "a.tar.gz")

    def test_un_dia_invalido_no_crea_carpeta(self):
        with self.assertRaises(ValueError):
            main.ruta_remota("backups", "12/12/2026", "a.tar.gz")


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
    """Siete dias en B2: se conservan hoy y los seis anteriores."""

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


class LimpiarRestosTest(unittest.TestCase):
    """/backups ya no se usa: lo que quede dentro se borra, la raiz no."""

    def test_borra_ficheros_y_carpetas(self):
        with tempfile.TemporaryDirectory() as raiz:
            with open(os.path.join(raiz, "suelto.txt"), "w") as fh:
                fh.write("x")
            dentro = os.path.join(raiz, "2026-12-11", "dominio", "buzon")
            os.makedirs(dentro)
            with open(os.path.join(dentro, "0.eml"), "wb") as fh:
                fh.write(b"crudo")
            self.assertEqual(main.limpiar_restos(raiz), 2)
            self.assertTrue(os.path.isdir(raiz))
            self.assertEqual(os.listdir(raiz), [])

    def test_una_raiz_que_no_existe_no_es_error(self):
        with tempfile.TemporaryDirectory() as raiz:
            self.assertEqual(main.limpiar_restos(os.path.join(raiz, "no")), 0)

    def test_una_raiz_ya_vacia_devuelve_cero(self):
        with tempfile.TemporaryDirectory() as raiz:
            self.assertEqual(main.limpiar_restos(raiz), 0)

    def test_nunca_borra_la_raiz_del_sistema(self):
        self.assertEqual(main.limpiar_restos("/"), 0)
        self.assertEqual(main.limpiar_restos(""), 0)
        self.assertEqual(main.limpiar_restos(None), 0)

    def test_una_ruta_relativa_no_se_toca(self):
        # Una relativa se resuelve contra el directorio de trabajo: borraria el
        # codigo o el estado, asi que no se toca nada.
        with tempfile.TemporaryDirectory() as raiz:
            with open(os.path.join(raiz, "vivo.txt"), "w") as fh:
                fh.write("x")
            anterior = os.getcwd()
            os.chdir(raiz)
            try:
                self.assertEqual(main.limpiar_restos("."), 0)
                self.assertEqual(main.limpiar_restos(""), 0)
            finally:
                os.chdir(anterior)
            self.assertTrue(os.path.exists(os.path.join(raiz, "vivo.txt")))

    def test_no_borra_el_directorio_de_estado(self):
        with tempfile.TemporaryDirectory() as raiz:
            estado = os.path.join(raiz, "estado")
            os.makedirs(estado)
            with open(os.path.join(estado, "hechas.json"), "w") as fh:
                fh.write("[]")
            with mock.patch.dict(main.os.environ, {"BACKUP_STATE_DIR": estado}):
                self.assertEqual(main.limpiar_restos(raiz), 0)
            self.assertTrue(os.path.exists(
                os.path.join(estado, "hechas.json")))


class CopiarDiaTest(unittest.TestCase):
    """Un archivo por cuenta, subido a B2; un buzon roto no corta el resto."""

    def _correr(self, cuentas, falla=None):
        contexto = {"fecha": "2026-12-12", "cuentas": cuentas}
        subido = []

        class Cliente:
            def subir(self, nombre, datos):
                if falla and falla in nombre:
                    raise RuntimeError("sin servicio")
                subido.append((nombre, datos))

        def archivo(cuenta, contexto_recibido):
            nombre = cuenta["correo"] + ".tar.gz"
            return {"archivo": nombre, "datos": ("datos:" + nombre).encode(),
                    "bytes": 3, "cuenta": cuenta["correo"], "carpetas": 1,
                    "mensajes": 1, "fallos": 0}

        with mock.patch.object(main.exportar, "contexto_dia",
                               lambda dia: contexto), \
                mock.patch.object(main.exportar, "archivo_de_cuenta", archivo):
            resultado = main.copiar_dia("2026-12-12", Cliente())
        return resultado, subido

    def test_sube_una_ruta_por_cuenta(self):
        cuentas = [{"correo": "ana@d.tld", "id": "c1"},
                   {"correo": "luis@d.tld", "id": "c2"}]
        (subidos, fallos), subido = self._correr(cuentas)
        self.assertEqual((subidos, fallos), (2, 0))
        self.assertEqual([n for n, _ in subido], [
            "backups/2026-12-12/ana@d.tld.tar.gz",
            "backups/2026-12-12/luis@d.tld.tar.gz"])
        self.assertEqual(subido[0][1], b"datos:ana@d.tld.tar.gz")

    def test_un_buzon_que_falla_no_corta_los_demas(self):
        cuentas = [{"correo": "ana@d.tld", "id": "c1"},
                   {"correo": "luis@d.tld", "id": "c2"}]
        (subidos, fallos), subido = self._correr(cuentas, falla="ana@")
        self.assertEqual((subidos, fallos), (1, 1))
        self.assertEqual([n for n, _ in subido],
                         ["backups/2026-12-12/luis@d.tld.tar.gz"])

    def test_sin_cuentas_no_sube_nada(self):
        self.assertEqual(self._correr([])[0], (0, 0))


class PurgarTest(unittest.TestCase):
    """La retencion borra por versiones, y solo dentro de dias con fecha."""

    def _cliente(self, prefijos, versiones=None, falla_listar=False,
                 falla_borrar=()):
        class Cliente:
            def __init__(self):
                self.borrados = []

            def carpetas(self, prefijo):
                if falla_listar:
                    raise RuntimeError("sin servicio")
                return list(prefijos)

            def listar_versiones(self, prefijo):
                return (versiones or {}).get(prefijo, [])

            def borrar(self, nombre, file_id):
                if nombre in falla_borrar:
                    raise RuntimeError("sin permiso")
                self.borrados.append((nombre, file_id))
                return True

        return Cliente()

    def _correr(self, cliente, hoy=None, dias=7):
        hoy = hoy or datetime.date(2026, 12, 12)
        return main.purgar(cliente, hoy, dias)

    def test_borra_los_dias_fuera_de_retencion(self):
        versiones = {
            "backups/2026-12-05/": [
                {"nombre": "backups/2026-12-05/a.tar.gz", "id": "f1",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-05/b.tar.gz", "id": "f2",
                 "uploadTimestamp": 100}],
        }
        cliente = self._cliente(["backups/2026-12-12/", "backups/2026-12-06/",
                                 "backups/2026-12-05/"], versiones=versiones)
        self.assertEqual(self._correr(cliente), 1)
        self.assertEqual(cliente.borrados, [
            ("backups/2026-12-05/a.tar.gz", "f1"),
            ("backups/2026-12-05/b.tar.gz", "f2")])

    def test_un_dia_viejo_con_dos_versiones_borra_las_dos(self):
        versiones = {
            "backups/2026-12-05/": [
                {"nombre": "backups/2026-12-05/a.tar.gz", "id": "f1",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-05/a.tar.gz", "id": "f2",
                 "uploadTimestamp": 200}],
        }
        cliente = self._cliente(["backups/2026-12-05/"], versiones=versiones)
        self.assertEqual(self._correr(cliente), 1)
        self.assertEqual(cliente.borrados, [
            ("backups/2026-12-05/a.tar.gz", "f1"),
            ("backups/2026-12-05/a.tar.gz", "f2")])

    def test_un_dia_retenido_conserva_solo_la_version_mas_reciente(self):
        versiones = {
            "backups/2026-12-12/": [
                {"nombre": "backups/2026-12-12/a.tar.gz", "id": "vieja",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-12/a.tar.gz", "id": "nueva",
                 "uploadTimestamp": 300},
                {"nombre": "backups/2026-12-12/a.tar.gz", "id": "media",
                 "uploadTimestamp": 200},
                {"nombre": "backups/2026-12-12/b.tar.gz", "id": "b1",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-12/b.tar.gz", "id": "b2",
                 "uploadTimestamp": 150}],
        }
        cliente = self._cliente(["backups/2026-12-12/"], versiones=versiones)
        self.assertEqual(self._correr(cliente), 0)
        self.assertEqual(cliente.borrados, [
            ("backups/2026-12-12/a.tar.gz", "media"),
            ("backups/2026-12-12/a.tar.gz", "vieja"),
            ("backups/2026-12-12/b.tar.gz", "b1")])

    def test_lo_que_no_es_un_dia_no_se_toca(self):
        cliente = self._cliente(["backups/manual/", "backups/2026-12-12/"])
        self.assertEqual(self._correr(cliente), 0)
        self.assertEqual(cliente.borrados, [])

    def test_un_fichero_fuera_del_prefijo_no_se_toca(self):
        versiones = {
            "backups/2026-12-05/": [
                {"nombre": "backups/2026-12-05/a.tar.gz", "id": "f1",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-06/ajeno.tar.gz", "id": "ajeno",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-05/../ajeno2", "id": "ajeno2",
                 "uploadTimestamp": 100}],
        }
        cliente = self._cliente(["backups/2026-12-05/"], versiones=versiones)
        self.assertEqual(self._correr(cliente), 1)
        self.assertEqual(cliente.borrados,
                         [("backups/2026-12-05/a.tar.gz", "f1")])

    def test_sin_carpetas_no_se_rompe(self):
        cliente = self._cliente([])
        self.assertEqual(self._correr(cliente), 0)
        self.assertEqual(cliente.borrados, [])

    def test_si_no_se_puede_listar_no_borra_nada(self):
        cliente = self._cliente([], falla_listar=True)
        self.assertEqual(self._correr(cliente), 0)
        self.assertEqual(cliente.borrados, [])

    def test_un_fallo_al_borrar_no_corta_el_resto(self):
        versiones = {
            "backups/2026-12-01/": [
                {"nombre": "backups/2026-12-01/a.tar.gz", "id": "f1",
                 "uploadTimestamp": 100},
                {"nombre": "backups/2026-12-01/b.tar.gz", "id": "f2",
                 "uploadTimestamp": 100}],
        }
        cliente = self._cliente(["backups/2026-12-01/"], versiones=versiones,
                                falla_borrar=("backups/2026-12-01/a.tar.gz",))
        self.assertEqual(self._correr(cliente), 1)
        self.assertEqual(cliente.borrados,
                         [("backups/2026-12-01/b.tar.gz", "f2")])


class CicloTest(unittest.TestCase):
    """El ciclo limpia /backups, sube y purga; sin credenciales no marca."""

    def _correr(self, error_credenciales=False):
        raiz = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, raiz, True)
        os.makedirs(os.path.join(raiz, "2026-12-11"))
        with open(os.path.join(raiz, "2026-12-11", "x.eml"), "wb") as fh:
            fh.write(b"viejo")
        entorno = {"BACKUP_DIR": raiz, "BACKUP_DIAS": "7"}
        cliente = mock.Mock()
        if error_credenciales:
            desde_entorno = mock.Mock(
                side_effect=main.b2_subida.ErrorCredenciales("falta X"))
        else:
            desde_entorno = mock.Mock(return_value=cliente)
        with mock.patch.dict(main.os.environ, entorno), \
                mock.patch.object(main, "colombia_now",
                                  lambda: datetime.datetime(2026, 12, 12, 8, 5)), \
                mock.patch.object(main.b2_subida, "desde_entorno",
                                  desde_entorno), \
                mock.patch.object(main, "copiar_dia",
                                  return_value=(2, 0)) as copiar, \
                mock.patch.object(main, "purgar", return_value=1) as purgar:
            resultado = main.ciclo()
        return resultado, copiar, purgar, cliente, os.listdir(raiz)

    def test_limpia_sube_y_purga(self):
        resultado, copiar, purgar, cliente, restos = self._correr()
        self.assertTrue(resultado)
        copiar.assert_called_once_with("2026-12-12", cliente)
        purgar.assert_called_once()
        self.assertEqual(restos, [])

    def test_sin_credenciales_no_copia_ni_purga(self):
        resultado, copiar, purgar, _, _ = self._correr(error_credenciales=True)
        self.assertFalse(resultado)
        self.assertFalse(copiar.called)
        self.assertFalse(purgar.called)


class WakeTest(unittest.TestCase):
    """Al arrancar no se copia: solo dentro de la hora de una copia."""

    def _wake(self, ahora, hechas=None):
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
        with mock.patch.dict(main.os.environ, {"BACKUP_HORAS": "08:00,19:00"}), \
                mock.patch.object(main, "colombia_now",
                                  lambda: datetime.datetime(2026, 12, 12, 8, 5)), \
                mock.patch.object(main, "leer_hechas", lambda: []), \
                mock.patch.object(main, "ciclo", lambda: False), \
                mock.patch.object(main, "guardar_hechas") as guardar, \
                mock.patch.object(main, "latido"):
            main.wake()
        self.assertFalse(guardar.called)


class IntegracionCicloTest(unittest.TestCase):
    """Ciclo completo sin red: dos buzones, dos ficheros en B2, cero en disco.

    Se falsean JMAP y el transporte de B2, pero no el empaquetado ni la subida:
    lo que se comprueba es justo el camino que se pide (un archivo por cuenta y
    nada escrito en /backups).
    """

    def setUp(self):
        import json as _json
        self.json = _json
        self.raiz = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.raiz, True)
        self.entorno = mock.patch.dict(main.os.environ, {
            "BACKUP_DIR": self.raiz, "BACKUP_DIAS": "7",
            "BACKUP_STATE_DIR": os.path.join(self.raiz, "..", "estado")})
        self.entorno.start()
        self.addCleanup(self.entorno.stop)
        self.addCleanup(main.exportar.CFG.clear)

    def test_dos_buzones_dos_ficheros_y_cero_restos(self):
        def jmap(metodo, argumentos, using=None):
            if metodo == "x:Domain/get":
                return {"list": [{"id": "d1", "name": "d.tld"}]}
            if metodo == "x:Account/get":
                return {"list": [
                    {"id": "c1", "name": "ana", "domainId": "d1",
                     "emailAddress": "ana@d.tld"},
                    {"id": "c2", "name": "luis", "domainId": "d1",
                     "emailAddress": "luis@d.tld"}]}
            if metodo == "x:DkimSignature/get":
                return {"list": []}
            if metodo in ("x:BlockedSender/get", "x:SpamRule/get",
                          "x:SpamTag/get"):
                return {"list": []}
            if metodo == "x:SpamSettings/get":
                return {"list": []}
            if metodo == "Mailbox/get":
                return {"list": [{"id": "m1", "name": "Entrada"}]}
            if metodo == "Email/query":
                return {"ids": [argumentos["accountId"] + "-e1"]}
            if metodo == "Email/get":
                return {"list": [{"id": i, "blobId": "b" + i}
                                 for i in argumentos["ids"]]}
            if metodo == "SieveScript/get":
                return {"list": []}
            if metodo in ("AddressBook/get", "ContactCard/query",
                          "ContactCard/get"):
                return {"list": [], "ids": []}
            raise AssertionError("llamada inesperada: %s" % metodo)

        def descargar(account_id, blob_id, nombre=None, tipo=None):
            return ("Asunto: %s\r\n\r\ncuerpo" % blob_id).encode()

        subidas = []

        def transporte(metodo, url, cabeceras, cuerpo, timeout=120):
            endpoint = url.split("?")[0].rstrip("/").rsplit("/", 1)[-1]
            if endpoint == "b2_authorize_account":
                return 200, self.json.dumps({
                    "accountId": "cuenta1",
                    "authorizationToken": "token-cuenta",
                    "apiInfo": {"storageApi": {
                        "apiUrl": "https://api001.backblazeb2.com",
                        "downloadUrl": "https://f001.backblazeb2.com",
                        "bucketId": "b1"}}}).encode()
            if endpoint == "b2_get_upload_url":
                return 200, self.json.dumps({
                    "uploadUrl": "https://pod001/upload",
                    "authorizationToken": "token-subida"}).encode()
            if endpoint == "upload":
                subidas.append((cabeceras["X-Bz-File-Name"], len(cuerpo)))
                return 200, self.json.dumps({"fileId": "f1"}).encode()
            if endpoint == "b2_list_file_names":
                return 200, self.json.dumps({"files": [],
                                             "folders": []}).encode()
            raise AssertionError("endpoint inesperado: %s" % endpoint)

        cliente = main.b2_subida.B2("k", "s", "", transporte=transporte)
        with mock.patch.object(main.exportar, "jmap", jmap), \
                mock.patch.object(main.exportar, "descargar", descargar), \
                mock.patch.object(main.exportar, "dns_del_dominio",
                                  lambda nombre: {"spf": None, "dmarc": None}):
            subidos, fallos = main.copiar_dia("2026-12-12", cliente)

        self.assertEqual((subidos, fallos), (2, 0))
        import urllib.parse
        self.assertEqual(sorted(urllib.parse.unquote(n) for n, _ in subidas), [
            "backups/2026-12-12/ana@d.tld.tar.gz",
            "backups/2026-12-12/luis@d.tld.tar.gz"])
        self.assertTrue(all(bytes_ > 100 for _, bytes_ in subidas))
        self.assertEqual(os.listdir(self.raiz), [])

    def test_el_archivo_subido_se_abre_y_trae_el_correo(self):
        import io
        import tarfile
        # Un solo buzon, para mirar dentro de lo que se sube.
        datos = {}

        def transporte(metodo, url, cabeceras, cuerpo, timeout=120):
            endpoint = url.split("?")[0].rstrip("/").rsplit("/", 1)[-1]
            if endpoint == "b2_authorize_account":
                return 200, self.json.dumps({
                    "authorizationToken": "t",
                    "apiInfo": {"storageApi": {
                        "apiUrl": "https://api001.backblazeb2.com",
                        "downloadUrl": "https://f001.backblazeb2.com",
                        "bucketId": "b1"}}}).encode()
            if endpoint == "b2_get_upload_url":
                return 200, self.json.dumps({
                    "uploadUrl": "https://pod001/upload",
                    "authorizationToken": "t2"}).encode()
            if endpoint == "upload":
                datos["crudo"] = cuerpo
                return 200, b'{"fileId": "f1"}'
            raise AssertionError("endpoint inesperado: %s" % endpoint)

        contexto = {
            "fecha": "2026-12-12", "dominios": {"d.tld": "d1"},
            "cuentas": [{"id": "c1", "correo": "ana@d.tld",
                         "dominio": "d.tld", "cuota_bytes": None,
                         "uso_bytes": 0, "rol": None, "alias": []}],
            "firmas": [], "spam": {}, "dns": {"d.tld": {}}}

        def jmap(metodo, argumentos, using=None):
            if metodo == "Mailbox/get":
                return {"list": [{"id": "m1", "name": "Entrada"}]}
            if metodo == "Email/query":
                return {"ids": ["e1", "e2"]}
            if metodo == "Email/get":
                return {"list": [{"id": i, "blobId": "b" + i}
                                 for i in argumentos["ids"]]}
            return {"list": []}

        cliente = main.b2_subida.B2("k", "s", "", transporte=transporte)
        with mock.patch.object(main.exportar, "jmap", jmap), \
                mock.patch.object(main.exportar, "descargar",
                                  lambda a, b, n=None, t=None: b"crudo " + b.encode()), \
                mock.patch.object(main.exportar, "contexto_dia",
                                  lambda dia: contexto):
            main.copiar_dia("2026-12-12", cliente)

        with tarfile.open(fileobj=io.BytesIO(datos["crudo"]), mode="r:gz") as tar:
            nombres = sorted(tar.getnames())
            crudo = tar.extractfile("d.tld/ana@d.tld/Entrada/0.eml").read()
        self.assertEqual(nombres, [
            "d.tld/ana@d.tld/Entrada/0.eml",
            "d.tld/ana@d.tld/Entrada/1.eml",
            "d.tld/ana@d.tld/contactos.json",
            "d.tld/ana@d.tld/cuenta.json",
            "d.tld/ana@d.tld/mensajes.json",
            "d.tld/dominio.json",
            "spam.json"])
        self.assertEqual(crudo, b"crudo be1")


if __name__ == "__main__":
    unittest.main()

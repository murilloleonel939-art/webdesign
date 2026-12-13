#!/usr/bin/env python3
"""Pruebas de la restauracion de una cuenta desde B2, sin red ni servidor.

Se inyectan las dos fronteras: el cliente de B2 (un objeto que lista y
devuelve el `.tar.gz`) y el JMAP del buzon destino (una funcion que hace de
servidor). Aqui se comprueba lo que se manda y lo que queda en disco: el
temporal se borra siempre, las marcas se reponen y un relanzamiento no duplica.

    python3 -m unittest -v
"""

import email.parser
import io
import json
import os
import signal
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest import mock

import restaurar

RAIZ = "backups"
DIA = "2026-12-12"
CUENTA = "nueva@d.tld"
ORIGEN = "vieja@d.tld"
DIRECTORIO = os.path.dirname(os.path.abspath(restaurar.__file__))

# Se guarda el mkstemp real antes de que ninguna prueba parchee el modulo: el
# sustituto lo usa para seguir creando el temporal de verdad, pero dentro del
# directorio de la prueba.
_MKSTEMP_REAL = tempfile.mkstemp

CRUDO = (b"Subject: Hola\r\n"
         b"Date: Tue, 01 Dec 2026 10:00:00 +0000\r\n"
         b"Message-ID: <uno@d.tld>\r\n"
         b"\r\n"
         b"cuerpo\r\n")


def _crudo(ident, fecha="Tue, 01 Dec 2026 10:00:00 +0000"):
    return (b"Subject: Prueba\r\n"
            b"Date: " + fecha.encode() + b"\r\n"
            b"Message-ID: <" + ident.encode() + b">\r\n"
            b"\r\n"
            b"cuerpo\r\n")


def _crudo_sin_id(fecha="Tue, 01 Dec 2026 10:00:00 +0000"):
    """Mensaje que JMAP no puede identificar: sin cabecera `Message-ID`."""
    return (b"Subject: Sin identificador\r\n"
            b"Date: " + fecha.encode() + b"\r\n"
            b"\r\n"
            b"cuerpo\r\n")


def _agregar(tar, ruta, datos):
    info = tarfile.TarInfo(name=ruta)
    info.size = len(datos)
    tar.addfile(info, io.BytesIO(datos))


def construir_tar(carpetas, buzon=ORIGEN, dominio="d.tld", marcas=True,
                  extra=None):
    """`.tar.gz` con el arbol de una cuenta, con `mensajes.json` si se pide.

    `carpetas` es {nombre_en_el_tar: [marca, ...]} y cada marca lleva `crudo`,
    `messageId`, `keywords` y `receivedAt`. La marca se escribe tal cual: None
    pasa como None, que es lo que guarda el exportador cuando el servidor no
    devuelve el dato.
    """
    buffer = io.BytesIO()
    base = "%s/%s" % (dominio, buzon)
    entradas = []
    with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
        _agregar(tar, base + "/cuenta.json", b"{}")
        _agregar(tar, "spam.json", b"{}")
        for carpeta, lista in carpetas.items():
            for indice, marca in enumerate(lista):
                _agregar(tar, "%s/%s/%d.eml" % (base, carpeta, indice),
                         marca["crudo"])
                entradas.append({
                    "carpeta": carpeta,
                    "n": indice,
                    "messageId": marca.get("messageId"),
                    "huella": marca.get("huella"),
                    "keywords": marca.get("keywords") or {},
                    "receivedAt": marca.get("receivedAt"),
                })
        if marcas:
            _agregar(tar, base + "/mensajes.json", json.dumps(entradas).encode())
        for ruta, datos in (extra or {}).items():
            _agregar(tar, ruta, datos)
    return buffer.getvalue()


class B2Falso:
    """Cliente de B2 minimo: lista prefijos y devuelve el tar de memoria."""

    def __init__(self, archivos=None, dias=(DIA,), falla=None):
        self.archivos = dict(archivos or {})
        self.dias = list(dias)
        self.falla = falla
        self.llamadas = []

    def carpetas(self, prefijo):
        self.llamadas.append(("carpetas", prefijo))
        return ["%s/%s/" % (RAIZ, dia) for dia in self.dias]

    def listar(self, prefijo):
        self.llamadas.append(("listar", prefijo))
        return [{"nombre": nombre, "id": "id-" + nombre}
                for nombre in sorted(self.archivos)
                if nombre.startswith(prefijo)]

    def descargar(self, nombre):
        self.llamadas.append(("descargar", nombre))
        if self.falla:
            raise self.falla
        return self.archivos[nombre]


class ServidorFalso:
    """JMAP del buzon destino y subida de blobs, con estado entre llamadas."""

    def __init__(self, cajas=()):
        self.cajas = [dict(caja) for caja in cajas]
        self.correos = {}
        self.por_caja = {}
        self.blobs = {}
        self.importados = []
        self.llamadas = []
        self.falla_en = None      # metodo que revienta
        self.rechaza = set()      # messageId que el servidor no importa
        self._siguiente = 0

    # -- utilidades ------------------------------------------------------

    def _id(self, prefijo):
        self._siguiente += 1
        return "%s%d" % (prefijo, self._siguiente)

    def mensajes_de(self, mailbox_id):
        return list(self.por_caja.get(mailbox_id) or [])

    def llamadas_a(self, metodo):
        return [args for nombre, args in self.llamadas if nombre == metodo]

    # -- subida de blobs -------------------------------------------------

    def subir(self, account_id, datos):
        self.blobs["blob%d" % (len(self.blobs) + 1)] = (account_id, bytes(datos))
        return "blob%d" % len(self.blobs)

    def bajar(self, account_id, blob_id, nombre=None, tipo=None, timeout=None):
        """Bytes del blob, como el `descargar` real: sin red, de memoria."""
        self.llamadas.append(("descargar_blob", str(blob_id)))
        return self.blobs.get(str(blob_id), (None, b""))[1]

    # -- JMAP ------------------------------------------------------------

    def __call__(self, metodo, argumentos, using=None):
        self.llamadas.append((metodo, argumentos))
        if self.falla_en == metodo:
            raise RuntimeError("fallo simulado en %s" % metodo)
        if metodo == "Mailbox/get":
            return {"list": [dict(caja) for caja in self.cajas]}
        if metodo == "Mailbox/set":
            return self._crear(argumentos)
        if metodo == "Email/query":
            return self._consulta(argumentos)
        if metodo == "Email/get":
            return self._get(argumentos)
        if metodo == "Email/import":
            return self._importar(argumentos)
        raise AssertionError("metodo JMAP no esperado: %s" % metodo)

    def _crear(self, argumentos):
        creados = {}
        for clave, datos in (argumentos.get("create") or {}).items():
            padre = datos.get("parentId")
            nuevo = {"id": self._id("caja"), "name": datos["name"],
                     "parentId": padre, "role": None}
            self.cajas.append(nuevo)
            creados[clave] = {"id": nuevo["id"]}
        return {"created": creados}

    def _consulta(self, argumentos):
        caja = str((argumentos.get("filter") or {}).get("inMailbox") or "")
        ids = list(self.por_caja.get(caja) or [])
        posicion = int(argumentos.get("position") or 0)
        limite = int(argumentos.get("limit") or 500)
        return {"ids": ids[posicion:posicion + limite], "total": len(ids)}

    def _get(self, argumentos):
        lista = []
        for email_id in argumentos.get("ids") or []:
            correo = self.correos.get(str(email_id))
            if correo:
                lista.append({
                    "id": correo["id"],
                    "messageId": correo["messageId"],
                    "blobId": correo.get("blobId"),
                })
        return {"list": lista}

    def _importar(self, argumentos):
        creados = {}
        rechazos = {}
        for clave, datos in (argumentos.get("emails") or {}).items():
            _, crudo = self.blobs.get(datos.get("blobId"), (None, b""))
            cabecera = email.parser.BytesParser().parsebytes(
                crudo, headersonly=True)
            ident = cabecera.get("Message-ID")
            if ident and ident.strip() in self.rechaza:
                rechazos[clave] = {"type": "invalidEmail"}
                continue
            email_id = self._id("e")
            caja = next(iter((datos.get("mailboxIds") or {}).keys()), "")
            self.correos[email_id] = {
                "id": email_id,
                "messageId": [ident.strip()] if ident else None,
                "blobId": datos.get("blobId"),
            }
            self.por_caja.setdefault(caja, []).append(email_id)
            self.importados.append({
                "email": email_id,
                "caja": caja,
                "blob": datos.get("blobId"),
                "keywords": dict(datos.get("keywords") or {}),
                "receivedAt": datos.get("receivedAt"),
                "messageId": ident.strip() if ident else None,
            })
            creados[clave] = {"id": email_id, "blobId": datos.get("blobId")}
        resultado = {"created": creados}
        if rechazos:
            resultado["notCreated"] = rechazos
        return resultado


CAJAS = [
    {"id": "inbox1", "name": "INBOX", "parentId": None, "role": "inbox"},
    {"id": "sent1", "name": "Enviados", "parentId": None, "role": "sent"},
    {"id": "junk1", "name": "Correo no deseado", "parentId": None,
     "role": "junk"},
]

CUENTAS = [{"id": "a1", "correo": CUENTA}]


class Base(unittest.TestCase):
    """Prepara B2, servidor y el directorio donde cae el temporal."""

    def setUp(self):
        self.raiz = tempfile.mkdtemp(prefix="restaurar-prueba-")
        self.addCleanup(self._limpiar)
        self.servidor = ServidorFalso(CAJAS)
        self.b2 = None

    def _limpiar(self):
        for nombre in os.listdir(self.raiz):
            os.unlink(os.path.join(self.raiz, nombre))
        os.rmdir(self.raiz)

    def preparar(self, datos, dias=(DIA,), dia=None, cuentas=None,
                 archivo=None):
        nombre = archivo or "%s/%s/%s.tar.gz" % (RAIZ, dia or DIA, ORIGEN)
        self.b2 = B2Falso({nombre: datos}, dias=dias)
        return self.b2

    def _mkstemp(self, *args, **kwargs):
        kwargs.pop("dir", None)
        return _MKSTEMP_REAL(*args, dir=self.raiz, **kwargs)

    def restaurar(self, **kwargs):
        kwargs.setdefault("cuenta", CUENTA)
        kwargs.setdefault("origen", ORIGEN)
        kwargs.setdefault("cliente", self.b2)
        kwargs.setdefault("jmap_fn", self.servidor)
        kwargs.setdefault("subir_fn", self.servidor.subir)
        kwargs.setdefault("bajar_fn", self.servidor.bajar)
        with mock.patch.object(restaurar, "cuentas_del_servidor",
                               lambda: CUENTAS), \
                mock.patch.object(restaurar.tempfile, "mkstemp", self._mkstemp):
            return restaurar.restaurar(**kwargs)

    def restos(self):
        return sorted(os.listdir(self.raiz))

    def caja(self, nombre, padre=None):
        for caja in self.servidor.cajas:
            if caja["name"] == nombre and str(caja.get("parentId") or "") == \
                    str(padre or ""):
                return caja
        self.fail("no se creo la carpeta %r" % nombre)


class DiaTest(Base):
    """El dia se valida igual que en la copia: es la carpeta en B2."""

    def test_acepta_iso_y_recorta(self):
        self.assertEqual(restaurar.dia_de("2026-12-12"), "2026-12-12")
        self.assertEqual(restaurar.dia_de(" 2026-12-12 "), "2026-12-12")

    def test_otro_formato_no_vale(self):
        for malo in ("12/12/2026", "2026-13-01", "ayer", "", None):
            with self.assertRaises(ValueError):
                restaurar.dia_de(malo)

    def test_ultimo_dia_es_el_mayor(self):
        cliente = B2Falso(dias=("2026-12-10", "2026-12-12", "2026-12-11"))
        self.assertEqual(restaurar.ultimo_dia(cliente), "2026-12-12")

    def test_sin_dias_no_hay_nada_que_restaurar(self):
        with self.assertRaises(restaurar.ErrorRestaurar):
            restaurar.ultimo_dia(B2Falso(dias=()))

    def test_nombres_que_no_son_dias_se_ignoran(self):
        cliente = B2Falso(dias=("2026-12-10", "suelto", "2026-12-31"))
        self.assertEqual(restaurar.ultimo_dia(cliente), "2026-12-31")

    def test_busca_el_archivo_exacto_de_la_cuenta(self):
        datos = construir_tar({"Entrada": [{"crudo": CRUDO}]})
        cliente = self.preparar(datos)
        self.assertEqual(restaurar.buscar_archivo(cliente, DIA, ORIGEN),
                         "%s/%s/%s.tar.gz" % (RAIZ, DIA, ORIGEN))

    def test_sin_archivo_para_esa_cuenta_falla(self):
        cliente = self.preparar(construir_tar({"Entrada": [{"crudo": CRUDO}]}))
        with self.assertRaises(restaurar.ErrorRestaurar):
            restaurar.buscar_archivo(cliente, DIA, "otra@d.tld")


class MarcasTest(Base):
    """Lo que el `.eml` no lleva se repone; lo que no viene no se inventa."""

    def test_fecha_de_cabecera_en_utc(self):
        self.assertEqual(restaurar.fecha_de_cabecera(CRUDO),
                         "2026-12-01T10:00:00Z")

    def test_fecha_con_desfase_se_pasa_a_utc(self):
        crudo = _crudo("x@d.tld", "Tue, 01 Dec 2026 05:00:00 -0500")
        self.assertEqual(restaurar.fecha_de_cabecera(crudo),
                         "2026-12-01T10:00:00Z")

    def test_sin_fecha_o_fecha_rara_no_hay_fecha(self):
        self.assertIsNone(restaurar.fecha_de_cabecera(
            b"Subject: x\r\nMessage-ID: <x@d.tld>\r\n\r\n"))
        self.assertIsNone(restaurar.fecha_de_cabecera(
            b"Date: no es una fecha\r\n\r\n"))

    def test_claves_de_message_id(self):
        self.assertEqual(restaurar.claves_mensaje("<uno@d.tld>"),
                         {"<uno@d.tld>"})
        # El exportador guarda el valor del servidor tal cual, y JMAP puede
        # devolver una lista de ids: se aceptan las dos formas.
        self.assertEqual(restaurar.claves_mensaje("['<uno@d.tld>']"),
                         {"<uno@d.tld>"})
        self.assertEqual(restaurar.claves_mensaje(["<a@d.tld>", "<b@d.tld>"]),
                         {"<a@d.tld>", "<b@d.tld>"})
        self.assertEqual(restaurar.claves_mensaje(None), set())
        self.assertEqual(restaurar.claves_mensaje(""), set())

    def test_la_comparacion_no_distingue_mayusculas(self):
        self.assertEqual(restaurar.claves_mensaje("<Uno@D.TLD>"),
                         restaurar.claves_mensaje("<uno@d.tld>"))

    def test_marcas_de_la_entrada(self):
        entrada = {"keywords": {"$seen": True, "$flagged": True},
                   "receivedAt": "2026-11-30T09:00:00Z"}
        keywords, recibido = restaurar.marcas_de_entrada(entrada, CRUDO)
        self.assertEqual(keywords, {"$seen": True, "$flagged": True})
        self.assertEqual(recibido, "2026-11-30T09:00:00Z")

    def test_sin_receivedAt_se_usa_la_cabecera(self):
        keywords, recibido = restaurar.marcas_de_entrada(
            {"keywords": {"$seen": True}, "receivedAt": None}, CRUDO)
        self.assertEqual(keywords, {"$seen": True})
        self.assertEqual(recibido, "2026-12-01T10:00:00Z")

    def test_sin_entrada_no_hay_marcas_y_si_fecha(self):
        keywords, recibido = restaurar.marcas_de_entrada({}, CRUDO)
        self.assertEqual(keywords, {})
        self.assertEqual(recibido, "2026-12-01T10:00:00Z")

    def test_message_id_de_la_cabecera(self):
        self.assertEqual(restaurar.message_id_de(CRUDO), {"<uno@d.tld>"})

    def test_rol_por_nombre(self):
        self.assertEqual(restaurar.rol_de_carpeta("INBOX"), "inbox")
        self.assertEqual(restaurar.rol_de_carpeta("Entrada"), "inbox")
        self.assertEqual(restaurar.rol_de_carpeta("bandeja de entrada"),
                         "inbox")
        self.assertEqual(restaurar.rol_de_carpeta("Enviados"), "sent")
        self.assertEqual(restaurar.rol_de_carpeta("Sent"), "sent")
        self.assertEqual(restaurar.rol_de_carpeta("Correo no deseado"), "junk")
        self.assertEqual(restaurar.rol_de_carpeta("Spam"), "junk")
        self.assertIsNone(restaurar.rol_de_carpeta("Recibos_2025"))
        self.assertIsNone(restaurar.rol_de_carpeta("2025"))
        self.assertIsNone(restaurar.rol_de_carpeta(""))


class RestaurarTest(Base):
    """El recorrido completo, con el servidor y B2 falseados."""

    def _tar(self, marcas=True, carpetas=None):
        carpetas = carpetas or {
            "Entrada": [
                {"crudo": _crudo("uno@d.tld"), "messageId": "<uno@d.tld>",
                 "keywords": {"$seen": True, "$flagged": True},
                 "receivedAt": "2026-12-01T10:00:00Z"},
                {"crudo": _crudo("dos@d.tld"), "messageId": "<dos@d.tld>"},
            ],
            "Recibos_2025": [
                {"crudo": _crudo("tres@d.tld"), "messageId": "<tres@d.tld>",
                 "keywords": {"$seen": True},
                 "receivedAt": "2026-11-30T09:00:00Z"},
            ],
        }
        return construir_tar(carpetas, marcas=marcas)

    def test_importa_todos_los_mensajes(self):
        self.preparar(self._tar())
        resumen = self.restaurar()
        self.assertEqual(resumen["importados"], 3)
        self.assertEqual(resumen["saltados"], 0)
        self.assertEqual(resumen["fallos"], 0)
        self.assertEqual(len(self.servidor.importados), 3)

    def test_repone_keywords_y_received_at(self):
        self.preparar(self._tar())
        self.restaurar()
        por_id = {item["messageId"]: item for item in self.servidor.importados}
        self.assertEqual(por_id["<uno@d.tld>"]["keywords"],
                         {"$seen": True, "$flagged": True})
        self.assertEqual(por_id["<uno@d.tld>"]["receivedAt"],
                         "2026-12-01T10:00:00Z")
        # Sin receivedAt en mensajes.json se usa la cabecera Date.
        self.assertEqual(por_id["<dos@d.tld>"]["receivedAt"],
                         "2026-12-01T10:00:00Z")
        self.assertEqual(por_id["<dos@d.tld>"]["keywords"], {})

    def test_sin_mensajes_json_no_hay_marcas_y_si_fecha(self):
        self.preparar(self._tar(marcas=False))
        resumen = self.restaurar()
        self.assertEqual(resumen["importados"], 3)
        for item in self.servidor.importados:
            self.assertEqual(item["keywords"], {})
            self.assertEqual(item["receivedAt"], "2026-12-01T10:00:00Z")

    def test_relanzar_no_duplica(self):
        self.preparar(self._tar())
        primero = self.restaurar()
        segundo = self.restaurar()
        self.assertEqual(primero["importados"], 3)
        self.assertEqual(segundo["importados"], 0)
        self.assertEqual(segundo["saltados"], 3)
        self.assertEqual(len(self.servidor.importados), 3)
        padre = self.caja("RESTAURADO-%s" % DIA)
        # "Entrada" es un nombre de rol, pero sin --roles NO sale del padre.
        entrada = self.caja("Entrada", padre["id"])
        self.assertEqual(len(self.servidor.mensajes_de(entrada["id"])), 2)
        self.assertEqual(self.servidor.mensajes_de("inbox1"), [])
        hijo = self.caja("Recibos_2025", padre["id"])
        self.assertEqual(len(self.servidor.mensajes_de(hijo["id"])), 1)

    def test_crea_la_carpeta_padre_y_una_por_carpeta(self):
        self.preparar(self._tar())
        resumen = self.restaurar()
        self.assertEqual(resumen["carpeta"], "RESTAURADO-%s" % DIA)
        padre = self.caja("RESTAURADO-%s" % DIA)
        # "Recibos_2025" no es un rol: se crea colgando del padre.
        self.caja("Recibos_2025", padre["id"])
        # "Entrada" si es un nombre de rol, pero sin --roles tambien cuelga del
        # padre: el defecto no escribe en ninguna carpeta real del buzon.
        self.caja("Entrada", padre["id"])
        self.assertEqual(self.servidor.mensajes_de("inbox1"), [])

    def test_sin_message_id_la_huella_evita_el_duplicado(self):
        # El mensaje no trae `Message-ID` y el servidor no devuelve ninguno: la
        # huella del `.eml` es la unica clave que queda para no reimportarlo.
        self.preparar(construir_tar(
            {"Recibos_2025": [{"crudo": _crudo_sin_id()}]}))
        primero = self.restaurar()
        segundo = self.restaurar()
        self.assertEqual(primero["importados"], 1)
        self.assertEqual(segundo["importados"], 0)
        self.assertEqual(segundo["saltados"], 1)
        padre = self.caja("RESTAURADO-%s" % DIA)
        hijo = self.caja("Recibos_2025", padre["id"])
        self.assertEqual(len(self.servidor.mensajes_de(hijo["id"])), 1)

    def test_sin_mensajes_json_tambien_reconoce_el_mensaje_sin_id(self):
        # Copia anterior, sin `mensajes.json`: la huella se calcula del crudo,
        # asi que relanzar tampoco duplica.
        self.preparar(construir_tar(
            {"Recibos_2025": [{"crudo": _crudo_sin_id()}]}, marcas=False))
        primero = self.restaurar()
        segundo = self.restaurar()
        self.assertEqual(primero["importados"], 1)
        self.assertEqual(segundo["importados"], 0)
        self.assertEqual(segundo["saltados"], 1)

    def test_dos_mensajes_sin_id_distintos_no_se_pisan(self):
        self.preparar(construir_tar({"Recibos_2025": [
            {"crudo": _crudo_sin_id()},
            {"crudo": _crudo_sin_id("Wed, 02 Dec 2026 10:00:00 +0000")},
        ]}))
        primero = self.restaurar()
        segundo = self.restaurar()
        self.assertEqual(primero["importados"], 2)
        self.assertEqual(segundo["importados"], 0)
        self.assertEqual(segundo["saltados"], 2)
        # Cada mensaje se baja UNA vez por pasada: la huella se cachea.
        self.assertEqual(len(self.servidor.llamadas_a("descargar_blob")), 2)

    def test_mapea_inbox_junk_y_sent_por_rol(self):
        carpetas = {
            "INBOX": [{"crudo": _crudo("a@d.tld"), "messageId": "<a@d.tld>"}],
            "Junk": [{"crudo": _crudo("b@d.tld"), "messageId": "<b@d.tld>"}],
            "Enviados": [{"crudo": _crudo("c@d.tld"), "messageId": "<c@d.tld>"}],
        }
        self.preparar(construir_tar(carpetas))
        self.restaurar(roles=True)
        cajas = {item["messageId"]: item["caja"]
                 for item in self.servidor.importados}
        self.assertEqual(cajas, {"<a@d.tld>": "inbox1",
                                 "<b@d.tld>": "junk1",
                                 "<c@d.tld>": "sent1"})

    def test_borra_el_temporal_al_terminar(self):
        self.preparar(self._tar())
        self.restaurar()
        self.assertEqual(self.restos(), [])

    def test_borra_el_temporal_aunque_falle(self):
        self.preparar(self._tar())
        self.servidor.falla_en = "Mailbox/set"
        with self.assertRaises(RuntimeError):
            self.restaurar()
        self.assertEqual(self.restos(), [])

    def test_borra_el_temporal_si_falla_la_descarga(self):
        self.b2 = B2Falso({"%s/%s/%s.tar.gz" % (RAIZ, DIA, ORIGEN): b""},
                          falla=RuntimeError("sin red"))
        with self.assertRaises(RuntimeError):
            self.restaurar()
        self.assertEqual(self.restos(), [])

    def test_no_queda_ningun_eml_en_disco(self):
        self.preparar(self._tar())
        self.restaurar()
        quedan = [n for n in os.listdir(self.raiz) if n.endswith(".eml")]
        self.assertEqual(quedan, [])

    def test_un_mensaje_que_el_servidor_rechaza_no_corta_el_resto(self):
        self.preparar(self._tar())
        self.servidor.rechaza = {"<dos@d.tld>"}
        resumen = self.restaurar()
        self.assertEqual(resumen["importados"], 2)
        self.assertEqual(resumen["fallos"], 1)
        self.assertEqual(self.restos(), [])

    def test_usa_el_dia_pedido(self):
        dato_viejo = construir_tar(
            {"Entrada": [{"crudo": _crudo("viejo@d.tld"),
                          "messageId": "<viejo@d.tld>"}]})
        self.preparar(dato_viejo, dias=("2026-12-10", DIA),
                      archivo="%s/2026-12-10/%s.tar.gz" % (RAIZ, ORIGEN))
        resumen = self.restaurar(dia="2026-12-10")
        self.assertEqual(resumen["dia"], "2026-12-10")
        self.assertIn("2026-12-10", resumen["archivo"])

    def test_sin_dia_coge_el_mas_reciente(self):
        self.preparar(self._tar(), dias=("2026-12-10", DIA))
        resumen = self.restaurar()
        self.assertEqual(resumen["dia"], DIA)

    def test_sin_origen_usa_la_cuenta_destino(self):
        datos = construir_tar(
            {"Entrada": [{"crudo": _crudo("misma@d.tld"),
                          "messageId": "<misma@d.tld>"}]},
            buzon=CUENTA)
        self.preparar(datos,
                      archivo="%s/%s/%s.tar.gz" % (RAIZ, DIA, CUENTA))
        resumen = self.restaurar(origen=None)
        self.assertEqual(resumen["origen"], CUENTA)
        self.assertEqual(resumen["importados"], 1)

    def test_solo_restaura_la_cuenta_del_origen(self):
        # Dos arboles de cuenta dentro del mismo archivo: solo se restaura el
        # del --origen, que es el buzon del que salio la copia.
        datos = construir_tar(
            {"Entrada": [{"crudo": _crudo("de-origen@d.tld"),
                          "messageId": "<de-origen@d.tld>"}]},
            extra={"d.tld/otra@d.tld/Entrada/0.eml":
                   _crudo("de-otra@d.tld"),
                   "d.tld/otra@d.tld/mensajes.json": b"[]"})
        self.preparar(datos)
        resumen = self.restaurar(origen=ORIGEN)
        self.assertEqual(resumen["importados"], 1)
        self.assertEqual(self.servidor.importados[0]["messageId"],
                         "<de-origen@d.tld>")

    def test_carpeta_personalizada(self):
        self.preparar(self._tar())
        resumen = self.restaurar(carpeta="COPIAS/2026")
        self.assertEqual(resumen["carpeta"], "COPIAS/2026")
        nombres = [caja["name"] for caja in self.servidor.cajas]
        self.assertIn("COPIAS/2026", nombres)

    def test_cuenta_destino_inexistente_falla(self):
        self.preparar(self._tar())
        with mock.patch.object(restaurar, "cuentas_del_servidor",
                               lambda: CUENTAS), \
                mock.patch.object(restaurar.tempfile, "mkstemp", self._mkstemp):
            with self.assertRaises(restaurar.ErrorRestaurar):
                restaurar.restaurar(cuenta="nadie@d.tld", cliente=self.b2,
                                    jmap_fn=self.servidor,
                                    subir_fn=self.servidor.subir)
        self.assertEqual(self.restos(), [])


class CuentaTest(unittest.TestCase):
    """La cuenta destino se busca por correo, sin inventarla."""

    def test_encuentra_el_id(self):
        self.assertEqual(
            restaurar.id_de_cuenta("Nueva@D.tld", [{"id": "a1",
                                                    "correo": CUENTA}]), "a1")

    def test_falta_la_cuenta(self):
        with self.assertRaises(restaurar.ErrorRestaurar):
            restaurar.id_de_cuenta("nadie@d.tld", CUENTAS)


class RolesTest(Base):
    """Por defecto NADA sale de `--carpeta`; el rol solo con `--roles`."""

    def _tar_inbox(self):
        return construir_tar(
            {"Inbox": [{"crudo": _crudo("inbox@d.tld"),
                        "messageId": "<inbox@d.tld>"}]})

    def test_inbox_sin_roles_queda_bajo_la_carpeta_padre(self):
        self.preparar(self._tar_inbox())
        resumen = self.restaurar()
        self.assertFalse(resumen["roles"])
        padre = self.caja("RESTAURADO-%s" % DIA)
        hija = self.caja("Inbox", padre["id"])
        self.assertEqual(len(self.servidor.mensajes_de(hija["id"])), 1)
        # El INBOX real del buzon no se toca ni se crea nada con ese rol.
        self.assertEqual(self.servidor.mensajes_de("inbox1"), [])
        self.assertEqual(len(self.servidor.cajas), len(CAJAS) + 2)

    def test_inbox_con_roles_va_al_buzon_real(self):
        self.preparar(self._tar_inbox())
        resumen = self.restaurar(roles=True)
        self.assertTrue(resumen["roles"])
        self.assertEqual([item["caja"] for item in self.servidor.importados],
                         ["inbox1"])
        self.assertEqual(len(self.servidor.mensajes_de("inbox1")), 1)
        # No se creo ninguna "Inbox" colgando del padre.
        padre = self.caja("RESTAURADO-%s" % DIA)
        self.assertFalse([c for c in self.servidor.cajas
                          if str(c.get("parentId") or "") == padre["id"]])

    def test_con_roles_lo_que_no_es_rol_sigue_bajo_el_padre(self):
        self.preparar(construir_tar({
            "Inbox": [{"crudo": _crudo("inbox@d.tld"),
                       "messageId": "<inbox@d.tld>"}],
            "Recibos_2025": [{"crudo": _crudo("recibo@d.tld"),
                              "messageId": "<recibo@d.tld>"}],
        }))
        self.restaurar(roles=True)
        padre = self.caja("RESTAURADO-%s" % DIA)
        hija = self.caja("Recibos_2025", padre["id"])
        self.assertEqual(len(self.servidor.mensajes_de(hija["id"])), 1)
        self.assertEqual(len(self.servidor.mensajes_de("inbox1")), 1)


class SenalesTest(Base):
    """Un stop del contenedor no puede dejar el `.tar.gz` en /tmp."""

    PROGRAMA = (
        "import time, restaurar\n"
        "def lento(ruta):\n"
        "    print(ruta, flush=True)\n"
        "    time.sleep(60)\n"
        "restaurar.con_temporal(b'x' * 32, lento)\n"
    )

    def _lanzar(self):
        proceso = subprocess.Popen(
            [sys.executable, "-c", self.PROGRAMA], cwd=DIRECTORIO,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(self._matar, proceso)
        linea = proceso.stdout.readline()
        self.assertTrue(linea, "el hijo no dijo donde dejo el temporal")
        return proceso, linea.decode().strip()

    def _matar(self, proceso):
        if proceso.poll() is None:
            proceso.kill()
            proceso.wait()
        proceso.stdout.close()
        proceso.stderr.close()

    def _muere_por_senal(self, numero):
        proceso, ruta = self._lanzar()
        self.assertTrue(os.path.exists(ruta), "no se creo el temporal")
        proceso.send_signal(numero)
        proceso.wait(timeout=20)
        self.assertFalse(os.path.exists(ruta),
                         "el temporal sobrevivio a la senal")
        return proceso.returncode

    def test_sigterm_borra_el_temporal(self):
        self.assertEqual(self._muere_por_senal(signal.SIGTERM), -signal.SIGTERM)

    def test_sigint_borra_el_temporal(self):
        self.assertEqual(self._muere_por_senal(signal.SIGINT), -signal.SIGINT)

    def test_borra_los_restos_previos(self):
        resto = os.path.join(self.raiz, "restaurar-viejo.tar.gz")
        with open(resto, "wb") as fh:
            fh.write(b"viejo")
        otro = os.path.join(self.raiz, "otro.tar.gz")
        with open(otro, "wb") as fh:
            fh.write(b"ajeno")
        carpeta = os.path.join(self.raiz, "restaurar-dir")
        os.mkdir(carpeta)

        self.assertEqual(restaurar.limpiar_temporales(self.raiz), 1)
        self.assertEqual(self.restos(), ["otro.tar.gz", "restaurar-dir"])
        os.rmdir(carpeta)

    def test_la_restauracion_barre_los_restos_previos(self):
        self.preparar(self._tar_uno())
        resto = os.path.join(self.raiz, "restaurar-viejo.tar.gz")
        with open(resto, "wb") as fh:
            fh.write(b"viejo")
        with mock.patch.object(restaurar.tempfile, "gettempdir",
                               lambda: self.raiz):
            self.restaurar()
        self.assertEqual(self.restos(), [])

    def _tar_uno(self):
        return construir_tar(
            {"Entrada": [{"crudo": _crudo("uno@d.tld"),
                          "messageId": "<uno@d.tld>"}]})


class LogTest(Base):
    """El nombre de carpeta viene del tar: no puede partir la linea del log."""

    def test_nombre_seguro_quita_saltos_y_control(self):
        self.assertEqual(restaurar.nombre_seguro("a\nb\tc\x07d"), "a b c d")
        self.assertEqual(restaurar.nombre_seguro("  Inbox  "), "Inbox")
        self.assertEqual(restaurar.nombre_seguro(None), "?")
        self.assertEqual(restaurar.nombre_seguro(""), "?")
        largo = restaurar.nombre_seguro("x" * 400)
        self.assertEqual(len(largo), 120)
        self.assertTrue(largo.endswith("…"))
        self.assertNotIn("\n", restaurar.nombre_seguro("a\r\nb"))

    def test_un_fallo_con_salto_de_linea_no_ensucia_el_log(self):
        self.preparar(construir_tar(
            {"Malo\nSegunda\x07 line": [
                {"crudo": _crudo("malo@d.tld"), "messageId": "<malo@d.tld>"}]}))
        self.servidor.rechaza = {"<malo@d.tld>"}
        salida = io.StringIO()
        with mock.patch("sys.stdout", new=salida):
            resumen = self.restaurar()
        self.assertEqual(resumen["fallos"], 1)
        texto = salida.getvalue()
        self.assertIn("carpeta=Malo Segunda line", texto)
        self.assertNotIn("\nSegunda", texto)
        self.assertEqual(len(texto.strip().splitlines()), 1)


if __name__ == "__main__":
    unittest.main()

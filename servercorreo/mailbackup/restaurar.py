#!/usr/bin/env python3
"""Restaura una cuenta de correo de Stalwart desde su copia de Backblaze B2.

La vuelta atras del exportador. Baja UN `.tar.gz` del bucket, lo deja en un
temporal, lo abre y repone cada mensaje en el buzon destino por JMAP. El
temporal se borra SIEMPRE al terminar (tambien si falla, y tambien con SIGTERM
o SIGINT) y ningun `.eml` se escribe en disco: cada mensaje se lee del archivo
a memoria y se sube como blob. Al arrancar se borran los `restaurar-*` que
dejara una ejecucion anterior.

    python3 restaurar.py --cuenta nueva@d.tld --dia 2026-12-12

Dentro del archivo, las rutas son las que dejo el exportador:

    <dominio>/<buzon>/mensajes.json
    <dominio>/<buzon>/<carpeta>/<n>.eml

`--origen` es el correo que hay DENTRO del archivo y `--cuenta` el buzon donde
se repone; si no se pasa, son el mismo. `--dia` es la carpeta del dia en B2; si
no se pasa se usa la mas reciente del bucket. `--carpeta` es la carpeta padre
que se crea en el buzon destino (`RESTAURADO-<dia>` por defecto).

Marcas: `keywords` y `receivedAt` se reponen desde `mensajes.json`. Si el
archivo no trae ese fichero, o la entrada no trae la fecha, se usa la cabecera
`Date` del `.eml` y el mensaje se importa sin marcas. No se inventa ninguna.

Carpetas: se crea la carpeta padre y una hija por cada carpeta del archivo.
NADA sale de ahi por defecto: una carpeta del archivo llamada "Inbox" se crea
como hija de la carpeta padre. Solo con `--roles` (restauracion completa) las
carpetas cuyo nombre corresponde a un rol de JMAP (`inbox`, `junk`, `sent`) NO
se duplican y el mensaje va a la carpeta que ya tiene ese rol en el destino.
Sin ese flag no se usa nunca un id de rol.

Idempotente: antes de importar se leen los `messageId` que ya estan en la
carpeta destino y se saltan los repetidos, asi que relanzar la restauracion no
duplica el correo. Un mensaje sin `Message-ID` no tiene esa clave: para ese se
usa la `huella` (SHA-256 del `.eml`) que apunta `mensajes.json`, y si la copia
es anterior y no la trae, se calcula del propio crudo.

Variables de entorno: las mismas que la copia (`STALWART_ADMIN`, `STALWART_URL`,
`B2_BACKUP_KEY_ID`, `B2_BACKUP_APP_KEY` y, si la clave no esta restringida,
`B2_BUCKET`). Aqui no hay credenciales en el codigo.
"""

import argparse
import datetime
import email.parser
import email.utils
import json
import os
import re
import signal
import tarfile
import tempfile
import unicodedata
import urllib.parse
import urllib.request

import b2_subida
import exportar

# Misma raiz que la copia: en B2 no hay carpetas, es el prefijo del nombre.
RAIZ = "backups"

# Paginas al leer los `messageId` ya presentes en la carpeta destino.
PAGE = 500
LOTE = 100
MAX_PAGINAS = 1000

# Prefijo y sufijo del `.tar.gz` temporal: con el se reconocen los restos de una
# ejecucion anterior al arrancar.
PREFIJO_TEMPORAL = "restaurar-"
SUFIJO_TEMPORAL = ".tar.gz"

# Senales que tienen que dejar el disco limpio: un `docker stop` manda SIGTERM
# y un Ctrl-C manda SIGINT. Si el temporal se queda, el correo se queda en /tmp.
SENALES = ("SIGTERM", "SIGINT")

# Nombres de carpeta que JMAP reconoce como rol. Se comparan sin acentos, sin
# mayusculas y con los espacios colapsados. Lo que no este aqui es una carpeta
# normal y se crea colgando de la carpeta padre.
NOMBRES_ROL = {
    "inbox": ("inbox", "entrada", "bandeja de entrada", "recibidos",
              "inbox mail"),
    "junk": ("junk", "spam", "correo no deseado", "no deseado", "junk mail",
             "basura", "bulk"),
    "sent": ("sent", "enviados", "enviado", "sent items", "sent mail",
             "elementos enviados"),
}


class ErrorRestaurar(Exception):
    """No se puede restaurar: falta la copia, la cuenta o el dato pedido."""


def log(msg):
    """Una linea al registro, sin buffering: quien lanza el CLI la ve al momento."""
    print(msg, flush=True)


# --- funciones puras --------------------------------------------------------

def dia_de(valor):
    """Dia YYYY-MM-DD validado. Es la carpeta del dia en B2: otro formato
    apuntaria a un prefijo que no existe."""
    if isinstance(valor, datetime.datetime):
        return valor.date().isoformat()
    if isinstance(valor, datetime.date):
        return valor.isoformat()
    texto = str(valor if valor is not None else "").strip()
    try:
        return datetime.date.fromisoformat(texto).isoformat()
    except ValueError:
        raise ValueError("el dia no es una fecha YYYY-MM-DD: %r" % (valor,))


def base_de(origen):
    """Prefijo del arbol de la cuenta dentro del archivo: `<dominio>/<buzon>`.

    Es el mismo saneado que aplica el exportador, para que las rutas de dentro
    coincidan aunque el correo traiga caracteres raros.
    """
    origen = str(origen or "").strip()
    usuario, arroba, dominio = origen.rpartition("@")
    if not arroba or not usuario or not dominio:
        raise ErrorRestaurar("el --origen no es un correo: %r" % (origen,))
    return "%s/%s" % (exportar.sanear(dominio), exportar.sanear(origen))


def claves_mensaje(valor):
    """Ids de mensaje normalizados de lo que guarda `mensajes.json`.

    JMAP devuelve `messageId` como lista de ids y el exportador lo guarda tal
    cual, asi que puede llegar `"<uno@d.tld>"`, una lista o su representacion.
    Se extraen los `<...>` de cualquier forma y se comparan en minusculas: un
    mismo mensaje no puede quedar duplicado por como venga escrito.
    """
    if valor is None:
        return set()
    if isinstance(valor, (list, tuple, set)):
        textos = [str(item) for item in valor if item is not None]
    else:
        textos = [str(valor)]
    claves = set()
    for texto in textos:
        trozos = re.findall(r"<[^<>]+>", texto)
        for trozo in trozos or [texto]:
            clave = trozo.strip().lower()
            if clave:
                claves.add(clave)
    return claves


def fecha_de_cabecera(crudo):
    """`Date` del mensaje en UTC ISO (`2026-12-01T10:00:00Z`), o None.

    Solo se leen las cabeceras, cortadas como en la copia: no se parsea el
    cuerpo. Una fecha que no se puede leer no se inventa.
    """
    cabecera = exportar.cabecera_de(crudo)
    try:
        mensaje = email.parser.BytesParser().parsebytes(cabecera,
                                                        headersonly=True)
        valor = mensaje.get("Date")
    except Exception:
        return None
    if not valor:
        return None
    try:
        fecha = email.utils.parsedate_to_datetime(str(valor))
    except (TypeError, ValueError):
        return None
    if fecha is None:
        return None
    if fecha.tzinfo is None:
        fecha = fecha.replace(tzinfo=datetime.timezone.utc)
    return fecha.astimezone(datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")


def message_id_de(crudo):
    """Claves del `Message-ID` de la cabecera, para no reimportar sin marcas."""
    cabecera = exportar.cabecera_de(crudo)
    try:
        mensaje = email.parser.BytesParser().parsebytes(cabecera,
                                                        headersonly=True)
    except Exception:
        return set()
    return claves_mensaje(mensaje.get("Message-ID"))


def huella_de(entrada, crudo):
    """Huella del `.eml` que se va a importar, para los que no traen id.

    Se prefiere la que apunto el exportador en `mensajes.json` y, si la copia
    es anterior y no la trae, se calcula del crudo con el mismo algoritmo. Asi
    una copia vieja tambien se restaura sin duplicar.
    """
    entrada = entrada if isinstance(entrada, dict) else {}
    guardada = entrada.get("huella")
    texto = str(guardada).strip().lower() if guardada is not None else ""
    return texto or exportar.huella_eml(crudo)


def marcas_de_entrada(entrada, crudo):
    """(keywords, receivedAt) de un mensaje: lo guardado o la cabecera Date.

    Lo que el archivo no trae no se inventa: sin `keywords` el mensaje va sin
    marcas, y sin `receivedAt` se usa la fecha de la cabecera.
    """
    entrada = entrada if isinstance(entrada, dict) else {}
    keywords = entrada.get("keywords")
    keywords = dict(keywords) if isinstance(keywords, dict) else {}
    recibido = entrada.get("receivedAt")
    recibido = str(recibido).strip() if recibido else ""
    return keywords, recibido or fecha_de_cabecera(crudo)


def _plano(nombre):
    """Nombre comparable: sin acentos, sin mayusculas y con espacios simples."""
    texto = unicodedata.normalize("NFKD", str(nombre or ""))
    texto = "".join(c for c in texto if not unicodedata.combining(c))
    return " ".join(texto.casefold().split())


def nombre_seguro(valor, maximo=120):
    """Nombre de carpeta listo para el registro: UNA linea y sin control.

    El nombre viene de dentro del `.tar.gz`, o sea que lo escribio quien hizo
    la copia: un salto de linea o un caracter de control partiria la linea del
    registro y podria falsear lo que se lee. Se cambian por espacios, se
    colapsan los espacios y se corta si es larguisimo.
    """
    texto = str(valor if valor is not None else "")
    texto = "".join(" " if ord(c) < 32 or ord(c) == 127 else c
                    for c in texto)
    texto = " ".join(texto.split())
    if len(texto) > maximo:
        texto = texto[:maximo - 1] + "…"
    return texto or "?"


def rol_de_carpeta(nombre):
    """Rol de JMAP que corresponde a ese nombre de carpeta, o None.

    Solo cuando el nombre lo permite: una carpeta llamada "2025" o
    "Recibos_2025" no es INBOX, ni Enviados, ni Spam.
    """
    plano = _plano(nombre)
    for rol, nombres in NOMBRES_ROL.items():
        if plano in nombres:
            return rol
    return None


def leer_entradas(tar, base):
    """[(carpeta, n, miembro)] de los `.eml` de la cuenta, en orden.

    El orden es por carpeta y por numero para que dos ejecuciones hagan lo
    mismo: `mensajes.json` empareja por `(carpeta, n)`, no por posicion en el
    archivo.
    """
    prefijo = base + "/"
    entradas = []
    for miembro in tar.getmembers():
        if not miembro.isfile():
            continue
        nombre = miembro.name
        if nombre.startswith("./"):
            nombre = nombre[2:]
        if not nombre.startswith(prefijo):
            continue
        relativa = nombre[len(prefijo):]
        if not relativa.lower().endswith(".eml"):
            continue
        carpeta, _, fichero = relativa.rpartition("/")
        numero = fichero[:-4]
        if not carpeta or not numero.isdigit():
            continue
        entradas.append((carpeta, int(numero), miembro))
    entradas.sort(key=lambda item: (item[0].lower(), item[1]))
    return entradas


def leer_marcas(tar, base):
    """{(carpeta, n): entrada} de `mensajes.json`, o {} si el archivo no lo trae."""
    try:
        miembro = tar.getmember(base + "/mensajes.json")
    except KeyError:
        return {}
    datos = json.loads(tar.extractfile(miembro).read().decode("utf-8") or "[]")
    marcas = {}
    for entrada in datos if isinstance(datos, list) else []:
        if not isinstance(entrada, dict):
            continue
        try:
            numero = int(entrada.get("n"))
        except (TypeError, ValueError):
            continue
        marcas[(str(entrada.get("carpeta") or ""), numero)] = entrada
    return marcas


def _borrar(ruta):
    """Borra un temporal sin que un fallo de disco tape el error de verdad."""
    try:
        os.unlink(ruta)
    except OSError:
        pass


def limpiar_temporales(directorio=None):
    """Borra los `restaurar-*` que dejo una ejecucion anterior. Devuelve cuantos.

    Al arrancar el contenedor puede quedar el `.tar.gz` de un stop anterior: es
    correo del buzon y no se deja en `/tmp`. Se mira el prefijo, que es lo unico
    que este modulo crea ahi.
    """
    directorio = directorio or tempfile.gettempdir()
    try:
        nombres = os.listdir(directorio)
    except OSError:
        return 0
    borrados = 0
    for nombre in nombres:
        if not nombre.startswith(PREFIJO_TEMPORAL):
            continue
        ruta = os.path.join(directorio, nombre)
        if not os.path.isfile(ruta):
            continue
        try:
            os.unlink(ruta)
        except OSError:
            continue
        borrados += 1
    return borrados


# Ruta del temporal vivo. El manejador de senales no recibe argumentos utiles,
# asi que la ruta se guarda aqui mientras dura la restauracion.
_TEMPORAL = {"ruta": None}


def _al_senal(numero, marco):
    """Borra el temporal y muere por la misma senal, como sin manejador.

    Despues de limpiar se vuelve a poner el manejador por defecto y se relanza
    la senal: el proceso termina con el mismo codigo que si no hubiera
    manejador, pero sin dejar el `.tar.gz` en disco.
    """
    _borrar(_TEMPORAL.get("ruta") or "")
    _TEMPORAL["ruta"] = None
    try:
        signal.signal(numero, signal.SIG_DFL)
    except (ValueError, OSError, RuntimeError):
        pass
    os.kill(os.getpid(), numero)


def _poner_senales(ruta):
    """Instala el manejador mientras viva ese temporal. Devuelve los previos."""
    _TEMPORAL["ruta"] = ruta
    previos = {}
    for nombre in SENALES:
        numero = getattr(signal, nombre, None)
        if numero is None:
            continue
        try:
            previos[numero] = signal.getsignal(numero)
            signal.signal(numero, _al_senal)
        except (ValueError, OSError, RuntimeError):
            # Fuera del hilo principal no se pueden poner manejadores: el
            # `finally` sigue borrando el temporal.
            previos.pop(numero, None)
    return previos


def _quitar_senales(previos):
    """Devuelve los manejadores que habia y olvida la ruta."""
    _TEMPORAL["ruta"] = None
    for numero, manejador in (previos or {}).items():
        try:
            signal.signal(numero, manejador)
        except (ValueError, OSError, RuntimeError):
            pass


def con_temporal(datos, funcion):
    """Vuelca los bytes en un temporal, llama a `funcion(ruta)` y lo borra.

    El borrado va en `finally` (fallos normales) y ademas en el manejador de
    SIGTERM/SIGINT (stop del contenedor y Ctrl-C): el `.tar.gz` no se queda en
    disco por ninguna via. Lo que haya que leer del archivo se lee dentro de
    `funcion`, en memoria.
    """
    limpiar_temporales()
    descriptor, ruta = tempfile.mkstemp(prefix=PREFIJO_TEMPORAL,
                                        suffix=SUFIJO_TEMPORAL)
    previos = _poner_senales(ruta)
    try:
        with os.fdopen(descriptor, "wb") as fh:
            fh.write(datos)
        return funcion(ruta)
    finally:
        _quitar_senales(previos)
        _borrar(ruta)


# --- B2 y cuentas -----------------------------------------------------------

def ultimo_dia(cliente):
    """Dia mas reciente que hay en el bucket, para no obligar a pedirlo."""
    dias = []
    for prefijo in cliente.carpetas(RAIZ + "/"):
        nombre = str(prefijo or "").rstrip("/").rsplit("/", 1)[-1]
        try:
            dias.append(dia_de(nombre))
        except ValueError:
            continue
    if not dias:
        raise ErrorRestaurar("no hay ninguna copia en %s/ del bucket" % RAIZ)
    return max(dias)


def buscar_archivo(cliente, dia, origen):
    """Nombre remoto del `.tar.gz` de esa cuenta en ese dia."""
    prefijo = "%s/%s/" % (RAIZ, dia)
    objetivo = exportar.nombre_archivo(str(origen or "").strip())
    for fichero in cliente.listar(prefijo):
        nombre = str((fichero or {}).get("nombre") or "")
        if nombre.rsplit("/", 1)[-1] == objetivo:
            return nombre
    raise ErrorRestaurar("no hay copia de %r en %s" % (origen, prefijo))


def cuentas_del_servidor():
    """Cuentas de Stalwart, con su id, para encontrar el buzon destino."""
    return exportar.listar_cuentas(exportar.listar_dominios())


def id_de_cuenta(correo, cuentas=None):
    """accountId del buzon destino. Sin id no se puede importar nada."""
    buscado = str(correo or "").strip().lower()
    if not buscado:
        raise ErrorRestaurar("falta la cuenta destino")
    for cuenta in (cuentas if cuentas is not None else cuentas_del_servidor()):
        cuenta = cuenta or {}
        if str(cuenta.get("correo") or "").strip().lower() != buscado:
            continue
        ident = cuenta.get("id")
        if ident is not None:
            return str(ident)
    raise ErrorRestaurar("no existe la cuenta %r en el servidor" % (correo,))


def subir_blob(account_id, datos, timeout=120):
    """Sube el crudo de un mensaje como blob y devuelve su id.

    `Email/import` no acepta el mensaje en linea: primero el blob, despues la
    importacion con ese `blobId`.
    """
    url = "%s/jmap/upload/%s/" % (exportar.cfg("url"),
                                  urllib.parse.quote(str(account_id)))
    peticion = urllib.request.Request(
        url, data=datos,
        headers={"Authorization": exportar.token(),
                 "Content-Type": exportar.TIPO_EML},
        method="POST")
    with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
        return json.loads(respuesta.read().decode() or "{}").get("blobId")


# --- buzon destino ----------------------------------------------------------

class Destino:
    """El buzon destino por JMAP: carpetas, `messageId` presentes e importacion.

    Guarda lo que ya se ha leido (carpetas y marcas) para no repetir consultas
    por cada mensaje, y para que las carpetas creadas se reconozcan al vuelo.
    Para los mensajes sin `messageId` guarda tambien su huella, bajando el blob
    una sola vez aunque haya varios mensajes en la misma carpeta.
    """

    def __init__(self, correo, jmap_fn=None, subir_fn=None, bajar_fn=None):
        self.correo = str(correo or "").strip()
        self.account_id = id_de_cuenta(self.correo)
        self._jmap = jmap_fn or exportar.jmap
        self._subir = subir_fn or subir_blob
        self._bajar = bajar_fn or exportar.descargar
        self._cajas = None
        self._presentes = {}
        self._huellas = {}

    # -- carpetas --------------------------------------------------------

    def cajas(self):
        """{id: caja cruda de `Mailbox/get`} del buzon destino."""
        if self._cajas is None:
            self._cajas = {}
            for caja in self._jmap(
                    "Mailbox/get",
                    {"accountId": self.account_id}).get("list") or []:
                if isinstance(caja, dict) and caja.get("id") is not None:
                    self._cajas[str(caja["id"])] = caja
        return self._cajas

    def _buscar(self, nombre, padre_id):
        """Id de la carpeta con ese nombre y ese padre, si ya existe."""
        padre = str(padre_id or "")
        for caja_id, caja in self.cajas().items():
            if str(caja.get("name") or "") != str(nombre):
                continue
            if str(caja.get("parentId") or "") == padre:
                return caja_id
        return None

    def caja_por_rol(self, rol):
        """Id de la carpeta que ya tiene ese rol, o None si no hay ninguna."""
        if not rol:
            return None
        for caja_id, caja in self.cajas().items():
            if str(caja.get("role") or "").strip() == rol:
                return caja_id
        return None

    def crear_carpeta(self, nombre, padre_id=None):
        """Id de la carpeta, creandola si no existe (idempotente)."""
        nombre = str(nombre or "").strip()
        if not nombre:
            raise ErrorRestaurar("no se puede crear una carpeta sin nombre")
        existente = self._buscar(nombre, padre_id)
        if existente:
            return existente
        datos = {"name": nombre}
        if padre_id:
            datos["parentId"] = str(padre_id)
        resultado = self._jmap("Mailbox/set", {
            "accountId": self.account_id,
            "create": {"nueva": datos},
        })
        fallo = (resultado.get("notCreated") or {}).get("nueva")
        if fallo:
            raise ErrorRestaurar(
                "no se pudo crear la carpeta %r: %s"
                % (nombre, fallo.get("type") or fallo.get("description")
                   or "error"))
        creada = (resultado.get("created") or {}).get("nueva") or {}
        ident = creada.get("id")
        if ident is None:
            raise ErrorRestaurar(
                "el servidor no devolvio la carpeta %r" % nombre)
        ident = str(ident)
        self._cajas[ident] = {"id": ident, "name": nombre,
                              "parentId": padre_id or None, "role": None}
        return ident

    # -- marcas ya presentes ---------------------------------------------

    def existentes(self, mailbox_id):
        """Claves de los `messageId` que ya estan en la carpeta destino."""
        self._cargar(mailbox_id)
        return self._presentes[mailbox_id]

    def huellas(self, mailbox_id):
        """Huellas de lo que ya esta en la carpeta y no trae `messageId`."""
        self._cargar(mailbox_id)
        return self._huellas[mailbox_id]

    def _cargar(self, mailbox_id):
        """Lee una sola vez por carpeta lo que ya hay: ids y huellas."""
        if mailbox_id in self._presentes:
            return
        claves, huellas = self._leer_existentes(mailbox_id)
        self._presentes[mailbox_id] = claves
        self._huellas[mailbox_id] = huellas

    def _leer_existentes(self, mailbox_id):
        """(claves, huellas) de la carpeta destino.

        La huella solo se calcula para los mensajes que no traen `messageId`,
        que son los unicos que la necesitan: se baja su blob UNA vez aqui y el
        resultado se queda cacheado para el resto de la pasada.
        """
        ids = []
        posicion = 0
        for _ in range(MAX_PAGINAS):
            resultado = self._jmap("Email/query", {
                "accountId": self.account_id,
                "filter": {"inMailbox": str(mailbox_id)},
                "position": posicion,
                "limit": PAGE,
                "calculateTotal": True,
            })
            pagina = [str(i) for i in resultado.get("ids") or []]
            ids.extend(pagina)
            posicion, seguir = exportar.siguiente_pagina(
                posicion, len(pagina), resultado.get("total"), PAGE)
            if not seguir:
                break
        claves = set()
        huellas = set()
        for inicio in range(0, len(ids), LOTE):
            resultado = self._jmap("Email/get", {
                "accountId": self.account_id,
                "ids": ids[inicio:inicio + LOTE],
                "properties": ["messageId", "blobId"],
            })
            for correo in resultado.get("list") or []:
                if not isinstance(correo, dict):
                    continue
                suyas = claves_mensaje(correo.get("messageId"))
                claves |= suyas
                if suyas:
                    continue
                blob_id = correo.get("blobId")
                if not blob_id:
                    continue
                try:
                    huellas.add(exportar.huella_eml(
                        self._bajar(self.account_id, str(blob_id))))
                except Exception as exc:
                    # Sin huella se importa: un fallo de red no puede dejar el
                    # mensaje fuera de la restauracion.
                    log("restaurar: buzon=%s sin huella del blob %s: %s: %s"
                        % (self.correo, blob_id, exc.__class__.__name__, exc))
        return claves, huellas

    def apuntar(self, mailbox_id, claves, huella=None):
        """Anota lo recien importado para que no se repita en esta pasada."""
        self._presentes.setdefault(mailbox_id, set()).update(claves)
        if huella:
            self._huellas.setdefault(mailbox_id, set()).add(str(huella))

    # -- importacion -----------------------------------------------------

    def importar(self, mailbox_id, crudo, keywords=None, recibido=None):
        """Repone UN mensaje crudo en la carpeta, con sus marcas."""
        blob = self._subir(self.account_id, crudo)
        if not blob:
            raise ErrorRestaurar("el servidor no devolvio blobId")
        carga = {"blobId": str(blob),
                 "mailboxIds": {str(mailbox_id): True}}
        if keywords:
            carga["keywords"] = dict(keywords)
        if recibido:
            carga["receivedAt"] = str(recibido)
        resultado = self._jmap("Email/import", {
            "accountId": self.account_id,
            "emails": {"uno": carga},
        })
        fallo = (resultado.get("notCreated") or {}).get("uno")
        if fallo:
            raise ErrorRestaurar(
                "el servidor no importo el mensaje: %s"
                % (fallo.get("type") or fallo.get("description") or "error"))
        return (resultado.get("created") or {}).get("uno") or {}


# --- restauracion -----------------------------------------------------------

def restaurar(cuenta, origen=None, dia=None, carpeta=None, roles=False,
              cliente=None, jmap_fn=None, subir_fn=None, bajar_fn=None):
    """Repone una cuenta desde su copia de B2. Devuelve el resumen.

    El `.tar.gz` se baja a memoria, se vuelca en un temporal y se borra al
    terminar. Los mensajes se importan uno a uno: un fallo se anota y no corta
    el resto. Lo que ya estaba (mismo `messageId` en la carpeta, o la misma
    huella cuando el mensaje no tiene id) se salta. Por defecto TODO va dentro
    de `--carpeta`; el mapeo por rol solo se activa con `roles=True`.
    """
    correo = str(cuenta or "").strip()
    if "@" not in correo:
        raise ErrorRestaurar("la cuenta destino no es un correo: %r"
                             % (cuenta,))
    origen = str(origen if origen is not None else correo).strip()
    if "@" not in origen:
        raise ErrorRestaurar("el origen no es un correo: %r" % (origen,))
    # El dia se valida antes de tocar la red: un formato malo no gasta
    # credenciales ni deja medio temporal.
    pedido = dia_de(dia) if dia is not None else None
    cliente = cliente or b2_subida.desde_entorno()
    dia = pedido or ultimo_dia(cliente)
    carpeta = str(carpeta or "").strip() or ("RESTAURADO-%s" % dia)
    remoto = buscar_archivo(cliente, dia, origen)
    datos = cliente.descargar(remoto)
    buzon = Destino(correo, jmap_fn=jmap_fn, subir_fn=subir_fn,
                    bajar_fn=bajar_fn)
    resumen = {"cuenta": correo, "origen": origen, "dia": dia,
               "carpeta": carpeta, "archivo": remoto,
               "bytes": len(datos or b""), "roles": bool(roles),
               "carpetas": 0, "importados": 0, "saltados": 0, "fallos": 0}

    def procesar(ruta):
        base = base_de(origen)
        with tarfile.open(ruta, "r:gz") as tar:
            entradas = leer_entradas(tar, base)
            marcas = leer_marcas(tar, base)
            padre = buzon.crear_carpeta(carpeta)
            destinos = {}

            def destino_de(nombre):
                """Carpeta del buzon para una carpeta del archivo."""
                if nombre in destinos:
                    return destinos[nombre]
                # Sin `--roles` no se toca ninguna carpeta real: el correo
                # restaurado se queda entero bajo la carpeta padre.
                caja = buzon.caja_por_rol(rol_de_carpeta(nombre)) if roles \
                    else None
                if caja is None:
                    caja = buzon.crear_carpeta(nombre, padre)
                destinos[nombre] = caja
                resumen["carpetas"] = len(destinos)
                return caja

            for carpeta_tar, indice, miembro in entradas:
                crudo = tar.extractfile(miembro).read()
                entrada = marcas.get((carpeta_tar, indice)) or {}
                keywords, recibido = marcas_de_entrada(entrada, crudo)
                claves = (claves_mensaje(entrada.get("messageId"))
                          or message_id_de(crudo))
                huella = huella_de(entrada, crudo)
                destino = destino_de(carpeta_tar)
                if claves and claves & buzon.existentes(destino):
                    resumen["saltados"] += 1
                    continue
                # Sin `messageId` en ninguna parte no hay clave con la que
                # emparejar: decide la huella del `.eml`.
                if not claves and huella in buzon.huellas(destino):
                    resumen["saltados"] += 1
                    continue
                try:
                    buzon.importar(destino, crudo, keywords, recibido)
                except Exception as exc:
                    resumen["fallos"] += 1
                    log("restaurar: buzon=%s carpeta=%s n=%d sin reponer: "
                        "%s: %s" % (correo, nombre_seguro(carpeta_tar), indice,
                                    exc.__class__.__name__, exc))
                    continue
                buzon.apuntar(destino, claves, huella)
                resumen["importados"] += 1
        return resumen

    return con_temporal(datos, procesar)


# --- CLI --------------------------------------------------------------------

def argumentos(argv=None):
    """Opciones del CLI. `--roles` es el unico que toca carpetas reales."""
    parser = argparse.ArgumentParser(
        prog="restaurar.py",
        description="Restaura una cuenta de correo desde su copia de B2.")
    parser.add_argument("--cuenta", required=True,
                        help="correo destino en Stalwart")
    parser.add_argument("--dia",
                        help="dia de la copia (YYYY-MM-DD); por defecto, el "
                             "mas reciente del bucket")
    parser.add_argument("--carpeta",
                        help="carpeta padre en el buzon (defecto "
                             "RESTAURADO-<dia>)")
    parser.add_argument("--origen",
                        help="correo que hay dentro del tar (defecto: el de "
                             "--cuenta)")
    parser.add_argument("--roles", action="store_true",
                        help="restauracion completa: las carpetas que "
                             "corresponden a un rol de JMAP (Inbox, Junk, "
                             "Enviados) van a la carpeta real de ese rol; sin "
                             "este flag todo va bajo --carpeta")
    return parser.parse_args(argv)


def main(argv=None):
    """Entrada del CLI. Devuelve 0 si restauro y 1 si no pudo."""
    opciones = argumentos(argv)
    try:
        resumen = restaurar(opciones.cuenta, origen=opciones.origen,
                            dia=opciones.dia, carpeta=opciones.carpeta,
                            roles=opciones.roles)
    except Exception as exc:
        log("restaurar: cuenta=%s error=%s: %s"
            % (opciones.cuenta, exc.__class__.__name__, exc))
        return 1
    log("restaurar: cuenta=%s origen=%s dia=%s carpeta=%s archivo=%s "
        "carpetas=%d importados=%d saltados=%d fallos=%d"
        % (resumen["cuenta"], resumen["origen"], resumen["dia"],
           resumen["carpeta"], resumen["archivo"], resumen["carpetas"],
           resumen["importados"], resumen["saltados"], resumen["fallos"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

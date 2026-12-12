#!/usr/bin/env python3
"""Copia de seguridad del correo, por dominio y por buzon, a disco.

FASE 1 (esto): el exportador. Recorre cada cuenta de Stalwart, entra en su
correo por JMAP con la credencial de administrador y baja cada mensaje TAL CUAL
llega: el byte crudo, sin reescribir una sola cabecera, sin reordenar campos y
sin tocar el cuerpo. La subida a Dropbox va en otra fase; aqui solo se deja el
arbol listo para empaquetar.

Que deja en disco (BACKUP_DIR, /backups por defecto):

    <BACKUP_DIR>/<BACKUP_FECHA>/<dominio>/<buzon>/<carpeta>/<n>.eml
    <BACKUP_DIR>/<BACKUP_FECHA>/<dominio>/<buzon>/cuenta.json
    <BACKUP_DIR>/<BACKUP_FECHA>/<dominio>/<buzon>/contactos.json
    <BACKUP_DIR>/<BACKUP_FECHA>/<dominio>/<buzon>/... (el estado va a /state)
    <BACKUP_DIR>/<BACKUP_FECHA>/<dominio>/dominio.json
    <BACKUP_DIR>/<BACKUP_FECHA>/spam.json

`dominio.json` lleva, ademas de las cuentas, las firmas DKIM reales del dominio
(`x:DkimSignature`: selector, algoritmo y clave publica) y el SPF y el DMARC que
hay PUBLICADOS en el DNS, leidos por HTTPS contra `dns.google` y guardados tal
cual. `contactos.json` es la libreta por defecto de cada buzon con sus tarjetas
(`AddressBook/get` y `ContactCard/get`). `spam.json`, uno por servidor, es la
copia de `x:BlockedSender/get`, `x:SpamRule/get`, `x:SpamTag/get` y el ajuste
singleton `x:SpamSettings/get`.

`<buzon>` es el correo completo (ana@dominio.tld) y `<carpeta>` la ruta de la
carpeta dentro del buzon; si la carpeta es anidada, las barras se sustituyen
por guiones bajos para que no se salga de su directorio.

Recorrido, todo con la credencial de administrador y `accountId` de cada buzon:

    1. `Mailbox/get`              -> carpetas, con su nombre y su rol.
    2. `Email/query` por carpeta  -> ids, paginando (`position` y `limit`).
    3. `Email/get` por lotes      -> `blobId` de cada mensaje.
    4. `GET /jmap/download/...`   -> el crudo del mensaje, byte a byte.

Configuracion (todo por entorno, sin credenciales en el codigo):

    STALWART_ADMIN       usuario:contrasena del administrador (Basic auth JMAP)
    STALWART_URL         base del admin/JMAP   (def http://stalwart:8080)
    BACKUP_DIR           raiz de la copia      (def /backups)
    BACKUP_FECHA         carpeta del dia, YYYY-MM-DD (def hoy)

Incremental: cada buzon guarda un `estado.json` con la huella SHA-256 del bloque
de cabeceras crudo de lo ya escrito, junto con su fecha y su asunto. Al relanzar,
lo que ya tiene su copia no se vuelve a escribir ni se duplica; solo se escriben
los mensajes nuevos y se les da el siguiente indice libre. Se compara por CONTEO,
igual que `migrate.py`: dos mensajes distintos que compartan cabeceras suman dos
copias y no se pierde ninguno.

Autenticacion: SIEMPRE la credencial de administrador, igual que `janitor.py`,
pasando el `accountId` del buzon en cada llamada. No se entra con el correo de
cada buzon ni con su contrasena: Stalwart no deja que la cuenta admin se
autentique como otra, y un fallo de credencial por buzon tumbaria la copia de
cada cuenta. Si una cuenta falla, se anota en el resumen y el resto sigue.

Lo que NO hace: no sube nada, no borra nada en el servidor y no marca leido
(JMAP solo lee; el mensaje se pide como blob y no se toca su estado).
"""

import base64
import datetime
import email.header
import email.parser
import email.utils
import hashlib
import json
import os
import urllib.parse
import urllib.request

# Extensiones JMAP de las llamadas de correo: las mismas que usa `janitor.py`.
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"]

# `x:Account/get` y `x:Domain/get` van por la extension propia de Stalwart,
# igual que en `api/app.py`.
USING_STALWART = ["urn:stalwart:jmap"]
USING_SIEVE = ["urn:ietf:params:jmap:sieve", "urn:ietf:params:jmap:core"]
USING_CONTACTOS = ["urn:ietf:params:jmap:contacts", "urn:ietf:params:jmap:core"]

# DNS por HTTPS de Google: resuelve sin depender del resolver de la imagen.
DNS_URL = "https://dns.google/resolve"
TIPO_TXT = 16

PAGE = 500          # ids por pagina al consultar (tope pedido por la orden)
LOTE = 100          # ids por Email/get al pedir los blobId
MAX_PAGINAS = 1000  # cordura por si el servidor ignora `position`

NOMBRE_EML = "mensaje.eml"
TIPO_EML = "message/rfc822"

# Longitud maxima de un componente de ruta, en bytes UTF-8: los sistemas de
# ficheros cortan en 255 y un emoji ocupa cuatro, asi que se mide en bytes y no
# en caracteres.
MAX_BYTES = 120

# Configuracion ya cargada. `main()` la refresca del entorno; las funciones puras
# no la necesitan, y asi importar el modulo no falla aunque falte STALWART_ADMIN.
CFG = {}


def log(msg):
    """Una linea al registro, sin buffering: el contenedor la ve al momento."""
    print(msg, flush=True)


def ahora():
    """Instante actual en ISO UTC, para saber cuando se genero cada fichero."""
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# --- configuracion ----------------------------------------------------------

def config(entorno=None):
    """Configuracion del servicio leida del entorno (o del dict que se pase).

    BACKUP_FECHA se valida aqui: una fecha con otro formato crearia una carpeta
    silenciosamente distinta cada dia, y el incremental dejaria de encontrarse.
    """
    fuente = os.environ if entorno is None else entorno
    fecha = (fuente.get("BACKUP_FECHA") or "").strip()
    if not fecha:
        fecha = datetime.date.today().isoformat()
    try:
        datetime.date.fromisoformat(fecha)
    except ValueError:
        raise SystemExit("BACKUP_FECHA no es una fecha YYYY-MM-DD: %r" % fecha)
    return {
        "admin": fuente.get("STALWART_ADMIN") or "",
        "url": (fuente.get("STALWART_URL") or "http://stalwart:8080").rstrip("/"),
        "backup_dir": fuente.get("BACKUP_DIR") or "/backups",
        "fecha": fecha,
    }


def cfg(clave):
    """Valor de configuracion; si aun no se cargo, se carga del entorno."""
    if not CFG:
        CFG.update(config())
    return CFG[clave]


def admin():
    """(usuario, contrasena) de STALWART_ADMIN.

    Se corta por el primer dos puntos porque la contrasena puede llevarlos.
    """
    usuario, sep, secreto = cfg("admin").partition(":")
    if not sep or not usuario.strip():
        raise SystemExit("STALWART_ADMIN vacio o sin el formato usuario:contrasena")
    return usuario.strip(), secreto


# --- funciones puras --------------------------------------------------------

def huella(cabecera):
    """Huella estable del mensaje a partir de sus cabeceras CRUDAS (SHA-256).

    Se calcula siempre desde el bloque de cabeceras tal como llega el crudo,
    nunca desde el mensaje ya parseado: el parser cambia mayusculas y pliega
    lineas, y entonces la huella no coincidiria con la guardada y todo se
    copiaria otra vez. Se normaliza a minusculas y se recortan los extremos,
    igual que en `migrate.py`.
    """
    limpio = (cabecera or b"").strip().lower()
    return hashlib.sha256(limpio).hexdigest()


def cabecera_de(crudo):
    """Bloque de cabeceras crudo de un mensaje completo.

    JMAP no entrega las cabeceras sueltas: se baja el `.eml` entero y de aqui se
    corta hasta la primera linea en blanco, sin reescribir nada. Si el mensaje
    no trae separador (solo cabeceras, o cuerpo sin ellas), se devuelve entero.
    """
    datos = crudo or b""
    cortes = [pos for pos in (datos.find(b"\r\n\r\n"), datos.find(b"\n\n"),
                              datos.find(b"\r\r")) if pos >= 0]
    return datos[:min(cortes)] if cortes else datos


def sanear(nombre):
    """Componente de ruta seguro a partir de un nombre de buzon o carpeta.

    Sustituye, no borra: quien mire el arbol reconoce la carpeta de la que salio
    cada cosa. Se van los separadores de ruta (`/`, `\\`), los bytes de control
    (NUL incluido) y los puntos que podrian escalar (`..`, o un nombre hecho solo
    de puntos). Los acentos y los emoji se conservan: son parte del nombre real.
    """
    texto = str(nombre if nombre is not None else "")
    # Bytes de control: no forman parte de ninguna ruta valida y algunos cortan
    # la cadena en el sistema de ficheros.
    texto = "".join(c for c in texto if c >= " " and c != "\x7f")
    # Las barras separan rutas: dentro de un nombre se convierten en guion bajo.
    texto = texto.replace("/", "_").replace("\\", "_")
    # ".." escalaria la ruta; se aplasta hasta que no quede ninguno, y los puntos
    # de los extremos se recortan para no crear ficheros ocultos.
    while ".." in texto:
        texto = texto.replace("..", ".")
    texto = texto.strip().strip(".").strip()
    if not texto:
        texto = "_"
    if len(texto.encode("utf-8")) > MAX_BYTES:
        texto = texto.encode("utf-8")[:MAX_BYTES].decode("utf-8", "ignore")
        texto = texto.strip().strip(".").strip() or "_"
    return texto


def ruta_de(dominio, buzon, carpeta, indice):
    """Ruta relativa de un mensaje dentro del arbol de copia.

    Se usa siempre la barra normal porque quien escribe el arbol es el contenedor
    Linux; no depende del sistema donde se ejecute la prueba.
    """
    try:
        numero = int(indice)
    except (TypeError, ValueError):
        raise ValueError("el indice del mensaje tiene que ser un numero: %r" % (indice,))
    if numero < 0:
        raise ValueError("el indice del mensaje no puede ser negativo: %d" % numero)
    return "/".join([sanear(dominio), sanear(buzon), sanear(carpeta),
                     "%d.eml" % numero])


def siguiente_pagina(posicion, recibidos, total=None, tope=PAGE):
    """(posicion siguiente, ¿quedan paginas?) tras una pagina de `Email/query`.

    Una pagina incompleta es el final: si el servidor devolvio menos ids de los
    pedidos no hay nada mas que traer, aunque `total` diga otra cosa. Si el
    servidor ignorase `limit` y devolviera mas de `tope`, se sigue avanzando por
    lo realmente recibido para no repetir ids ni quedarse en el mismo sitio.
    """
    recibidos = int(recibidos or 0)
    if recibidos <= 0:
        return int(posicion or 0), False
    siguiente = int(posicion or 0) + recibidos
    if recibidos < int(tope):
        return siguiente, False
    if total is not None and siguiente >= int(total):
        return siguiente, False
    return siguiente, True


def normalizar_carpetas(lista):
    """[{id, ruta, nombre, rol}] a partir de la lista de `Mailbox/get`.

    JMAP da el nombre de la hoja y la jerarquia en `parentId`, no la ruta
    completa como IMAP: las carpetas anidadas `Archivo/2025` y `Recibos/2025`
    llegarian las dos como "2025" y los mensajes se pisarian en el mismo
    directorio. Aqui se reconstruye la ruta subiendo por `parentId`; si el padre
    no viene en la respuesta o la cadena se muerde (un ciclo), se corta ahi en
    vez de colgarse.
    """
    por_id = {}
    for caja in lista or []:
        if not isinstance(caja, dict):
            continue
        caja_id = caja.get("id")
        if caja_id is None:
            continue
        por_id[str(caja_id)] = caja

    def ruta(caja_id, visitados):
        caja = por_id.get(caja_id) or {}
        nombre = str(caja.get("name") or "").strip()
        padre = caja.get("parentId")
        padre = str(padre) if padre not in (None, "") else ""
        if not padre or padre in visitados or padre not in por_id:
            return nombre
        return ruta(padre, visitados | {padre}) + "/" + nombre

    salida = []
    for caja_id, caja in por_id.items():
        nombre = str(caja.get("name") or "").strip()
        ruta_caja = ruta(caja_id, {caja_id}).strip("/")
        salida.append({
            "id": caja_id,
            # Sin nombre no hay directorio: se usa el id, que siempre existe.
            "ruta": ruta_caja or nombre or caja_id,
            "nombre": nombre,
            "rol": (str(caja.get("role") or "").strip() or None),
        })
    salida.sort(key=lambda c: (c["ruta"].lower(), c["id"]))
    return salida


def url_descarga(base, account_id, blob_id, nombre=NOMBRE_EML, tipo=None):
    """URL del `/jmap/download` de un blob (aqui, el crudo de un mensaje).

    Cada id va como un segmento de ruta codificado. `?type=` solo se anade si se
    pide un tipo: el `.eml` va como `message/rfc822`, y el blob del Sieve se pide
    como siempre, sin tipo.
    """
    url = "%s/jmap/download/%s/%s/%s" % (
        str(base or "").rstrip("/"),
        urllib.parse.quote(str(account_id)),
        urllib.parse.quote(str(blob_id)),
        urllib.parse.quote(str(nombre)))
    if tipo:
        url += "?type=" + urllib.parse.quote(str(tipo))
    return url


def agrupar_por_dominio(cuentas):
    """{dominio: [cuentas]} ordenado por dominio y por correo.

    Descarta lo que no es un correo usable (sin arroba, sin usuario o sin
    dominio) en lugar de agruparlo bajo una clave vacia: una cuenta sin dominio
    es un fallo de datos, no un dominio.
    """
    grupos = {}
    for cuenta in cuentas or []:
        correo = str((cuenta or {}).get("correo") or "").strip()
        usuario, arroba, dominio = correo.rpartition("@")
        if not arroba or not usuario or not dominio:
            continue
        grupos.setdefault(dominio, []).append(cuenta)
    for lista in grupos.values():
        lista.sort(key=lambda c: str(c.get("correo") or "").lower())
    return dict(sorted(grupos.items()))


def fecha_y_asunto(cabecera):
    """(fecha ISO, asunto) legibles a partir del bloque de cabeceras crudo.

    Solo sirve para que el estado y `cuenta.json` se puedan leer a ojo y para
    llevar la misma informacion que `migrate.py`. No se usa para decidir nada:
    las decisiones las toma la huella. Si la fecha viene mal, se devuelve None en
    vez de inventar una.
    """
    mensaje = email.parser.BytesParser().parsebytes(cabecera or b"", headersonly=True)
    fecha = None
    crudo = mensaje.get("Date")
    if crudo:
        try:
            momento = email.utils.parsedate_to_datetime(crudo)
        except (TypeError, ValueError):
            momento = None
        if momento is not None:
            if momento.tzinfo is None:
                momento = momento.replace(tzinfo=datetime.timezone.utc)
            fecha = momento.astimezone(
                datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    asunto = None
    crudo = mensaje.get("Subject")
    if crudo:
        try:
            asunto = str(email.header.make_header(email.header.decode_header(crudo)))
        except (UnicodeDecodeError, LookupError):
            asunto = crudo
    return fecha, asunto


def texto_jmap(valor):
    """Texto de un campo de Stalwart, que a veces viene como `{"@type": "..."}`."""
    if isinstance(valor, dict):
        valor = valor.get("@type") or valor.get("name") or ""
    return str(valor if valor is not None else "").strip()


def dns_url(nombre, tipo="TXT"):
    """URL de la consulta DNS por HTTPS (JSON) de dns.google."""
    return "%s?name=%s&type=%s" % (DNS_URL,
                                   urllib.parse.quote(str(nombre or "")),
                                   urllib.parse.quote(str(tipo or "TXT")))


def _txt_limpio(datos):
    """Contenido del TXT sin las comillas de presentacion del DNS.

    Un TXT de mas de 255 bytes llega partido en trozos entrecomillados
    (`"parte1" "parte2"`); el registro real es la concatenacion. Si lo que llega
    no viene entrecomillado, se devuelve tal cual.
    """
    texto = str(datos if datos is not None else "")
    if '"' not in texto:
        return texto.strip()
    trozos = []
    for i, parte in enumerate(texto.split('"')):
        if i % 2 == 1:
            trozos.append(parte)
    return "".join(trozos).strip()


def registros_txt(respuesta, prefijo):
    """TXT de una respuesta de dns.google cuyo contenido empieza por `prefijo`.

    Se filtra por tipo (16 = TXT) para no tomar un CNAME ni un A, y se compara
    el prefijo sin distinguir mayusculas. Devuelve la lista de coincidencias en
    el orden en que llegan, ya sin comillas: lo publicado, tal cual.
    """
    salida = []
    for item in (respuesta or {}).get("Answer") or ():
        if not isinstance(item, dict):
            continue
        try:
            tipo = int(item.get("type") or 0)
        except (TypeError, ValueError):
            continue
        if tipo != TIPO_TXT:
            continue
        contenido = _txt_limpio(item.get("data"))
        if contenido.lower().startswith(str(prefijo or "").lower()):
            salida.append(contenido)
    return salida


def firmas_dkim(lista, dominio_id):
    """Firmas DKIM del dominio, a partir de `x:DkimSignature/get`.

    Solo las del dominio pedido y solo las que tienen selector y clave: una
    firma a medias no sirve para publicar el registro. El algoritmo de Stalwart
    **no** viene en un campo `algorithm`: esta en el `@type` del objeto
    (`Dkim1RsaSha256`, `Dkim1Ed25519Sha256`). Deducirlo mal publicaria una clave
    ed25519 como `k=rsa`, que no verifica nada.
    """
    salida = []
    for firma in lista or ():
        if not isinstance(firma, dict):
            continue
        if str(firma.get("domainId")) != str(dominio_id):
            continue
        selector = str(firma.get("selector") or "").strip()
        publica = str(firma.get("publicKey") or "").strip()
        if not selector or not publica:
            continue
        tipo = texto_jmap(firma.get("@type")).lower()
        # El selector tambien delata el algoritmo, pero el `@type` es la fuente.
        if "ed25519" in tipo or "ed25519" in selector.lower():
            algoritmo, k = "ed25519", "ed25519"
        elif "rsa" in tipo or "rsa" in selector.lower():
            algoritmo, k = "rsa", "rsa"
        else:
            algoritmo, k = (tipo or None), "rsa"
        salida.append({
            "selector": selector,
            "algoritmo": algoritmo or None,
            "clave_publica": publica,
            "estado": texto_jmap(firma.get("stage") or firma.get("state")) or None,
            "registro": "v=DKIM1; k=%s; p=%s" % (k, publica),
        })
    salida.sort(key=lambda f: (f["selector"], f["algoritmo"] or ""))
    return salida


def ajustes_spam(respuesta):
    """Ajustes de `x:SpamSettings/get`, que es un objeto singleton.

    Segun la version viene dentro de `list` o suelto. Si no hay nada, None: no
    se inventan umbrales.
    """
    if not isinstance(respuesta, dict):
        return None
    if "list" in respuesta:
        lista = respuesta.get("list") or []
        primero = lista[0] if lista else None
        return primero if isinstance(primero, dict) else None
    return respuesta or None


# --- ficheros ---------------------------------------------------------------

def escribir(ruta, datos):
    """Escribe el fichero de una vez: un corte no deja un .eml a medias."""
    carpeta = os.path.dirname(ruta)
    if carpeta:
        os.makedirs(carpeta, exist_ok=True)
    temporal = ruta + ".part"
    with open(temporal, "wb") as fh:
        fh.write(datos)
    os.replace(temporal, ruta)


def escribir_json(ruta, datos):
    """Escribe un JSON legible, sin escapes raros en acentos y emoji."""
    texto = json.dumps(datos, ensure_ascii=False, indent=2, sort_keys=True)
    escribir(ruta, (texto + "\n").encode("utf-8"))


def leer_estado(ruta, correo):
    """Estado previo del buzon, o uno vacio si no existe o no vale.

    Un estado de otro buzon no se reutiliza: si los nombres saneados de dos
    cuentas coincidieran, heredar el estado haria que se saltara correo ajeno.
    """
    base = {"buzon": correo, "fecha": cfg("fecha"), "carpetas": {}, "siguiente": 0}
    try:
        with open(ruta, encoding="utf-8") as fh:
            datos = json.load(fh)
    except FileNotFoundError:
        return base
    except (OSError, ValueError) as exc:
        log("estado ilegible en %s (%s): se empieza de cero" % (ruta, exc))
        return base
    if not isinstance(datos, dict) or str(datos.get("buzon")) != correo:
        log("estado de otro buzon en %s: se empieza de cero" % ruta)
        return base
    datos["carpetas"] = datos.get("carpetas") if isinstance(
        datos.get("carpetas"), dict) else {}
    try:
        datos["siguiente"] = int(datos.get("siguiente") or 0)
    except (TypeError, ValueError):
        datos["siguiente"] = 0
    datos["fecha"] = cfg("fecha")
    return datos


# --- JMAP (administracion) ---------------------------------------------------

def token():
    """Cabecera Authorization con la credencial de administrador."""
    usuario, secreto = admin()
    return "Basic " + base64.b64encode(("%s:%s" % (usuario, secreto)).encode()).decode()


def post_json(url, payload, timeout=60):
    """POST JSON con la credencial de administrador y respuesta ya decodificada."""
    peticion = urllib.request.Request(
        url, data=json.dumps(payload).encode(),
        headers={"Authorization": token(),
                 "Content-Type": "application/json",
                 "Accept": "application/json"},
        method="POST")
    with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
        return json.loads(respuesta.read().decode() or "{}")


def jmap(metodo, argumentos, using=None):
    """Una llamada JMAP y su resultado. Los `error` del servidor se lanzan."""
    respuesta = post_json(cfg("url") + "/jmap/",
                          {"using": using or USING,
                           "methodCalls": [[metodo, argumentos, "0"]]})
    for nombre, resultado, _llamada in respuesta.get("methodResponses") or []:
        if nombre == "error":
            detalle = resultado.get("description") or resultado.get("type") or "error"
            raise RuntimeError("%s: %s" % (metodo, detalle))
        if nombre == metodo:
            return resultado
    raise RuntimeError("%s: respuesta sin resultado" % metodo)


def descargar(account_id, blob_id, nombre=NOMBRE_EML, tipo=None, timeout=120):
    """Bytes de un blob de la cuenta, tal cual los devuelve el servidor."""
    url = url_descarga(cfg("url"), account_id, blob_id, nombre, tipo)
    peticion = urllib.request.Request(url, headers={"Authorization": token()})
    with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
        return respuesta.read()


def consultar_dns(nombre, tipo="TXT", timeout=20):
    """Respuesta JSON de dns.google para un nombre y un tipo de registro."""
    peticion = urllib.request.Request(
        dns_url(nombre, tipo), headers={"Accept": "application/dns-json"})
    with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
        return json.loads(respuesta.read().decode() or "{}")


def dns_del_dominio(nombre):
    """SPF y DMARC PUBLICADOS del dominio, leidos por HTTPS (dns.google).

    Es lo que hay de verdad en el DNS, no lo que dice la configuracion: sirve
    para comparar despues. Un fallo de red no tumba la copia: queda el error
    anotado y el valor vacio.
    """
    datos = {"spf": None, "dmarc": None}
    for clave, consulta, prefijo in (
            ("spf", nombre, "v=spf1"),
            ("dmarc", "_dmarc." + str(nombre or ""), "v=DMARC1")):
        try:
            encontrados = registros_txt(consultar_dns(consulta), prefijo)
            datos[clave] = encontrados[0] if encontrados else None
        except Exception as exc:
            datos[clave + "_error"] = "%s: %s" % (exc.__class__.__name__, exc)
            log("dominio=%s dns %s no disponible: %s"
                % (nombre, clave.upper(), datos[clave + "_error"]))
    return datos


def listar_firmas():
    """Lista cruda de `x:DkimSignature/get`, una sola vez para todo el ciclo."""
    return jmap("x:DkimSignature/get", {"limit": 500},
                USING_STALWART).get("list") or []


def listar_dominios():
    """{nombre: id} de los dominios que ve el administrador."""
    salida = {}
    for dominio in jmap("x:Domain/get", {}, USING_STALWART).get("list") or []:
        nombre = dominio.get("name")
        if nombre:
            salida[str(nombre)] = str(dominio.get("id"))
    return salida


def alias_de(cuenta, dominios):
    """Correos de los alias de la cuenta, sin repetir y ordenados.

    Los alias llegan como mapa de id a {name (parte local), domainId}: hay que
    resolver el dominio a mano o se quedan en "info" a secas.
    """
    salida = set()
    for alias in (cuenta.get("aliases") or {}).values():
        alias = alias or {}
        local = alias.get("name") or ""
        dominio = dominios.get(str(alias.get("domainId"))) or ""
        if local and dominio:
            salida.add("%s@%s" % (local, dominio))
    return sorted(salida)


def listar_cuentas(dominios):
    """Cuentas de correo con su cuota, rol y alias, listas para guardar."""
    salida = []
    for item in jmap("x:Account/get", {}, USING_STALWART).get("list") or []:
        dominio = dominios.get(str(item.get("domainId"))) or ""
        nombre = item.get("name") or ""
        correo = item.get("emailAddress") or ""
        if not correo and nombre and dominio:
            # En Stalwart `emailAddress` lo calcula el servidor; si la version no
            # lo devuelve, se arma con name + dominio.
            correo = "%s@%s" % (nombre, dominio)
        correo = str(correo).strip()
        if "@" not in correo:
            log("cuenta sin correo util, se omite: %r" % (item.get("id"),))
            continue
        cuota = (item.get("quotas") or {}).get("maxDiskQuota")
        salida.append({
            "id": item.get("id"),
            "correo": correo,
            "dominio": correo.rpartition("@")[2],
            "cuota_bytes": int(cuota) if cuota else None,
            "uso_bytes": int(item.get("usedDiskQuota") or 0),
            "rol": (item.get("roles") or {}).get("@type"),
            "alias": alias_de(item, dominios),
        })
    return salida


def sieve_activo(account_id):
    """{nombre, id, texto} del Sieve activo de la cuenta, o None si no tiene.

    La API no entrega el script en linea: hay que bajar su blob. Si la cuenta no
    soporta Sieve, la llamada falla y quien invoca lo anota como aviso; no se
    inventa un script vacio.
    """
    resultado = jmap("SieveScript/get", {"accountId": account_id}, USING_SIEVE)
    activo = None
    for script in resultado.get("list") or []:
        if script.get("isActive"):
            activo = script
            break
    if activo is None:
        return None
    texto = None
    if activo.get("blobId"):
        crudo = descargar(account_id, activo["blobId"],
                          activo.get("name") or "sieve")
        texto = crudo.decode("utf-8", "replace")
    return {"id": activo.get("id"), "nombre": activo.get("name"), "texto": texto}


def datos_cuenta(cuenta):
    """Lo que se guarda como cuenta.json: correo, cuota, rol, alias y Sieve."""
    sieve, error = None, None
    try:
        sieve = sieve_activo(cuenta["id"])
    except Exception as exc:
        error = "%s: %s" % (exc.__class__.__name__, exc)
        log("buzon=%s sieve no disponible: %s" % (cuenta["correo"], error))
    cuota = cuenta["cuota_bytes"]
    datos = {
        "correo": cuenta["correo"],
        "id": cuenta["id"],
        "dominio": cuenta["dominio"],
        "cuota_bytes": cuota,
        "cuota_mb": (cuota // 1024 // 1024) if cuota else None,
        "uso_bytes": cuenta["uso_bytes"],
        "rol": cuenta["rol"],
        "alias": cuenta["alias"],
        "sieve": sieve,
        "fecha": cfg("fecha"),
        "generado": ahora(),
    }
    if error:
        datos["sieve_error"] = error
    return datos


def ids_de_libreta(account_id, libreta_id):
    """Ids de las tarjetas de una libreta, paginando de PAGE en PAGE."""
    ids = []
    posicion = 0
    for _ in range(MAX_PAGINAS):
        resultado = jmap("ContactCard/query", {
            "accountId": account_id,
            "filter": {"inAddressBook": str(libreta_id)},
            "position": posicion,
            "limit": PAGE,
            "calculateTotal": True,
        }, USING_CONTACTOS)
        pagina = [str(i) for i in resultado.get("ids") or []]
        ids.extend(pagina)
        posicion, seguir = siguiente_pagina(posicion, len(pagina),
                                            resultado.get("total"), PAGE)
        if not seguir:
            break
    return ids


def contactos_de(account_id):
    """Libreta por defecto del buzon y sus tarjetas, para `contactos.json`.

    `AddressBook/get` da las libretas y se toma la marcada como predeterminada
    (o la primera). Las tarjetas se piden por `ContactCard/query` filtrado por
    esa libreta y se traen por `ContactCard/get`; si el servidor no pagina la
    consulta, se piden todas y se guardan las que devuelva. Un fallo de la
    extension de contactos no tumba la copia del correo: se anota y se sigue.
    """
    datos = {"libreta": None, "libretas": 0, "tarjetas": [],
             "total_tarjetas": 0, "fecha": cfg("fecha"), "generado": ahora()}
    try:
        libretas = [l for l in jmap("AddressBook/get", {
            "accountId": account_id}, USING_CONTACTOS).get("list") or []
            if isinstance(l, dict)]
        datos["libretas"] = len(libretas)
        elegida = next((l for l in libretas if l.get("isDefault")),
                       libretas[0] if libretas else None)
        if elegida is None:
            # Sin libreta no hay tarjetas que copiar; no es un fallo.
            return datos
        datos["libreta"] = {"id": elegida.get("id"),
                            "nombre": elegida.get("name")}
        ids = ids_de_libreta(account_id, elegida.get("id"))
        peticion = {"accountId": account_id}
        tarjetas = []
        if ids:
            for inicio in range(0, len(ids), LOTE):
                resultado = jmap("ContactCard/get", {
                    "accountId": account_id,
                    "ids": ids[inicio:inicio + LOTE]}, USING_CONTACTOS)
                tarjetas.extend(c for c in resultado.get("list") or []
                                if isinstance(c, dict))
        else:
            resultado = jmap("ContactCard/get", peticion, USING_CONTACTOS)
            tarjetas = [c for c in resultado.get("list") or []
                        if isinstance(c, dict)]
        datos["tarjetas"] = tarjetas
        datos["total_tarjetas"] = len(tarjetas)
    except Exception as exc:
        datos["error"] = "%s: %s" % (exc.__class__.__name__, exc)
        log("cuenta=%s contactos no disponibles: %s"
            % (account_id, datos["error"]))
    return datos


def datos_spam():
    """`spam.json`: lo bloqueado, las reglas, los tags y los ajustes del servidor.

    Los tres listados y el singleton se piden por separado: si uno falla, los
    demas se guardan igual y el que fallo queda con su error al lado, en vez de
    dejar el fichero entero sin contenido.
    """
    datos = {"fecha": cfg("fecha"), "generado": ahora()}
    for clave, metodo in (("bloqueados", "x:BlockedSender/get"),
                          ("reglas", "x:SpamRule/get"),
                          ("etiquetas", "x:SpamTag/get")):
        try:
            datos[clave] = [e for e in jmap(metodo, {}, USING).get("list") or []
                            if isinstance(e, dict)]
        except Exception as exc:
            datos[clave] = []
            datos[clave + "_error"] = "%s: %s" % (exc.__class__.__name__, exc)
            log("spam: %s no disponible: %s" % (metodo, datos[clave + "_error"]))
    try:
        datos["ajustes"] = ajustes_spam(jmap("x:SpamSettings/get", {}, USING))
    except Exception as exc:
        datos["ajustes"] = None
        datos["ajustes_error"] = "%s: %s" % (exc.__class__.__name__, exc)
        log("spam: x:SpamSettings/get no disponible: %s"
            % datos["ajustes_error"])
    return datos


# --- JMAP (lectura del correo de cada buzon) --------------------------------

def carpetas_de(account_id):
    """Carpetas del buzon, con su ruta completa y su rol, ordenadas."""
    return normalizar_carpetas(
        jmap("Mailbox/get", {"accountId": account_id}).get("list"))


def ids_de_carpeta(account_id, mailbox_id):
    """Ids de todos los correos de una carpeta, paginando de PAGE en PAGE.

    El id del buzon va literal en el filtro: una referencia como "#0" da
    invalidArguments. `calculateTotal` viene en la misma pagina, asi que no hay
    una llamada extra para saber cuando parar.
    """
    ids = []
    posicion = 0
    for _ in range(MAX_PAGINAS):
        resultado = jmap("Email/query", {
            "accountId": account_id,
            "filter": {"inMailbox": str(mailbox_id)},
            "position": posicion,
            "limit": PAGE,
            "calculateTotal": True,
        })
        pagina = [str(i) for i in resultado.get("ids") or []]
        ids.extend(pagina)
        posicion, seguir = siguiente_pagina(posicion, len(pagina),
                                            resultado.get("total"), PAGE)
        if not seguir:
            break
    return ids


def blobs_de(account_id, ids):
    """[(id, blobId)] de los correos pedidos, en el orden en que se pidieron.

    Se piden solo las propiedades que hacen falta; el crudo no viaja aqui, se
    baja aparte por `/jmap/download`. Un id que el servidor no devuelve (borrado
    entre la consulta y la lectura) se salta, no revienta el buzon.
    """
    pedidos = [str(i) for i in ids or []]
    if not pedidos:
        return []
    resultado = jmap("Email/get", {
        "accountId": account_id,
        "ids": pedidos,
        "properties": ["blobId", "mailboxIds", "keywords"],
    })
    por_id = {}
    for item in resultado.get("list") or []:
        if isinstance(item, dict) and item.get("id") is not None:
            por_id[str(item["id"])] = item
    salida = []
    for email_id in pedidos:
        item = por_id.get(email_id) or {}
        blob_id = item.get("blobId")
        if blob_id:
            salida.append((email_id, str(blob_id)))
    return salida


# --- exportacion ------------------------------------------------------------

def exportar_buzon(cuenta, raiz):
    """Baja lo que falte de un buzon y deja cuenta, contactos y estado.

    El estado se escribe tambien si la descarga se corta a medias: lo que ya
    estaba bajado no se vuelve a pedir en la siguiente pasada.
    """
    correo = cuenta["correo"]
    account_id = str(cuenta["id"])
    destino = os.path.join(raiz, sanear(cuenta["dominio"]), sanear(correo))
    os.makedirs(destino, exist_ok=True)
    escribir_json(os.path.join(destino, "cuenta.json"), datos_cuenta(cuenta))
    escribir_json(os.path.join(destino, "contactos.json"),
                  contactos_de(account_id))
    # El estado va al volumen persistente, NO al arbol que se sube y se borra:
    # si viajara con la copia, cada ciclo perderia las huellas y volveria a
    # bajar el buzon entero.
    carpeta_estado = os.path.join(os.environ.get("BACKUP_STATE_DIR") or "/state",
                                  "estados")
    os.makedirs(carpeta_estado, exist_ok=True)
    ruta_estado = os.path.join(carpeta_estado, sanear(correo) + ".json")
    estado = leer_estado(ruta_estado, correo)
    resumen = {"buzon": correo, "carpetas": 0, "nuevos": 0,
               "repetidos": 0, "fallos": 0}
    try:
        for carpeta in carpetas_de(account_id):
            resumen["carpetas"] += 1
            nombre_carpeta = carpeta["ruta"]
            conocidas = estado["carpetas"].setdefault(nombre_carpeta, {})
            vistos = {}
            ids = ids_de_carpeta(account_id, carpeta["id"])
            for inicio in range(0, len(ids), LOTE):
                for email_id, blob_id in blobs_de(
                        account_id, ids[inicio:inicio + LOTE]):
                    try:
                        crudo = descargar(account_id, blob_id, NOMBRE_EML, TIPO_EML)
                    except Exception as exc:
                        resumen["fallos"] += 1
                        log("buzon=%s carpeta=%s id=%s sin crudo: %s: %s"
                            % (correo, nombre_carpeta, email_id,
                               exc.__class__.__name__, exc))
                        continue
                    # La huella se saca del bloque de cabeceras del crudo, que
                    # es lo unico que viaja tal cual desde el servidor.
                    cabecera = cabecera_de(crudo)
                    h = huella(cabecera)
                    vistos[h] = vistos.get(h, 0) + 1
                    entrada = conocidas.get(h) or {}
                    if vistos[h] <= len(entrada.get("copias") or []):
                        resumen["repetidos"] += 1
                        continue
                    indice = int(estado.get("siguiente") or 0)
                    relativa = ruta_de(cuenta["dominio"], correo,
                                       nombre_carpeta, indice)
                    escribir(os.path.join(raiz, relativa), crudo)
                    estado["siguiente"] = indice + 1
                    fecha, asunto = fecha_y_asunto(cabecera)
                    entrada.setdefault("copias", []).append(relativa)
                    entrada["fecha"] = fecha
                    entrada["asunto"] = asunto
                    conocidas[h] = entrada
                    resumen["nuevos"] += 1
    finally:
        estado["actualizado"] = ahora()
        escribir_json(ruta_estado, estado)
    return resumen


def exportar():
    """Recorre dominios y buzones y deja la copia del dia en disco.

    El `dominio.json` se escribe para CADA dominio del servidor, tenga buzones o
    no: sus firmas DKIM y su SPF/DMARC publicados son parte de la copia.
    """
    raiz = os.path.join(cfg("backup_dir"), cfg("fecha"))
    dominios = listar_dominios()
    cuentas = listar_cuentas(dominios)
    firmas = listar_firmas()
    grupos = agrupar_por_dominio(cuentas)
    log("backup=%s dominios=%d cuentas=%d" % (raiz, len(grupos), len(cuentas)))
    total = {"cuentas": 0, "nuevos": 0, "repetidos": 0, "fallos": 0}
    for dominio in sorted(set(dominios) | set(grupos)):
        lista = grupos.get(dominio) or []
        mensajes = 0
        for cuenta in lista:
            try:
                resumen = exportar_buzon(cuenta, raiz)
            except Exception as exc:
                # Una cuenta caida no puede tumbar la copia de las demas.
                total["fallos"] += 1
                log("buzon=%s FALLO %s: %s"
                    % (cuenta["correo"], exc.__class__.__name__, exc))
                continue
            total["cuentas"] += 1
            total["nuevos"] += resumen["nuevos"]
            total["repetidos"] += resumen["repetidos"]
            total["fallos"] += resumen["fallos"]
            mensajes += resumen["nuevos"]
            log("buzon=%s carpetas=%d nuevos=%d ya_estaban=%d fallos=%d"
                % (cuenta["correo"], resumen["carpetas"], resumen["nuevos"],
                   resumen["repetidos"], resumen["fallos"]))
        dns = dns_del_dominio(dominio)
        escribir_json(os.path.join(raiz, sanear(dominio), "dominio.json"), {
            "dominio": dominio,
            "id": dominios.get(dominio),
            "cuentas": [c["correo"] for c in lista],
            "total_cuentas": len(lista),
            "mensajes_nuevos": mensajes,
            "dkim": firmas_dkim(firmas, dominios.get(dominio)),
            "spf": dns.get("spf"),
            "dmarc": dns.get("dmarc"),
            "fecha": cfg("fecha"),
            "generado": ahora(),
        })
        log("dominio=%s cuentas=%d mensajes_nuevos=%d"
            % (dominio, len(lista), mensajes))
    escribir_json(os.path.join(raiz, "spam.json"), datos_spam())
    log("MAILBACKUP_RESULT=ok cuentas=%d nuevos=%d repetidos=%d fallos=%d"
        % (total["cuentas"], total["nuevos"], total["repetidos"], total["fallos"]))


def main():
    CFG.update(config())
    try:
        exportar()
    except Exception as exc:
        log("MAILBACKUP_RESULT=error %s: %s" % (exc.__class__.__name__, exc))
        raise


if __name__ == "__main__":
    main()

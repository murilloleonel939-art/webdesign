"""Aprende una regla de spam de lo que el usuario reporta en el webmail.

El cliente no quiere mantener listas de dominios a mano. Su forma de decir "esto
es spam" ya existe y no cuesta trabajo: mover el mensaje a la carpeta con rol
`junk` desde el webmail deja el mensaje con la palabra clave `$junk`. Esa es la
senal que este worker lee. Con ella crea objetos `x:SpamRule` en Stalwart para
que el remitente quede marcado desde el correo siguiente, sin que nadie escriba
listas.

`$junk` dice "esta en spam"; `X-Spam-Status` dice "quien lo puso ahi". Las dos
cosas hacen falta, porque el propio filtro tambien archiva en Junk y tambien
pone `$junk`: aprender de un mensaje que archivo el filtro convertiria un falso
positivo suyo en un rebote permanente de un dominio entero. Asi que solo cuenta
lo que tiene `$junk` **y** `X-Spam-Status: No` (lo paso una persona). Los
mensajes con `Yes` (los archivo el filtro) y los que no traen la cabecera
(correo viejo o migrado) se descartan.

Por que una regla y no una lista de bloqueo propia: Stalwart no tiene un objeto
de "remitentes bloqueados" por nombre que se pueda crear por JMAP sin tocar el
resto del filtro. Lo que si tiene es el motor de reglas del filtro de spam: una
regla que devuelve un tag, y un tag al que se le da puntaje. Es el unico camino
que no obliga a modificar `x:SpamSettings` (umbrales), Sieve ni DNSBL.

Como se puntua:

- Un unico tag global `USER_REPORTED` con 20.0 puntos (`x:SpamTag`).
- Una regla por remitente reportado que, cuando coincide, devuelve ese tag.
- 20 puntos pasan de sobra el umbral de spam (5.0): el correo va a la carpeta de
  spam. Y si el umbral de rechazo (`scoreReject`) esta en 8.0, tambien lo pasan
  y el mensaje se **rebota** en el SMTP, no se guarda. Este worker NO toca esos
  umbrales; el efecto que se ve depende del valor que tenga el servidor.

Bloqueo mixto (dominio o direccion exacta):

Bloquear el dominio entero de un proveedor gratuito es un error caro: si alguien
reporta un unico spam de `algo@gmail.com` y se bloquea `gmail.com`, el cliente
deja de recibir todo Gmail. Por eso:

- dominio normal o de empresa -> la regla casa el **dominio** del remitente;
- dominio de la lista `SPAMLEARN_FREEMAIL_DOMAINS` -> la regla casa la
  **direccion exacta**, solo ese remitente.

Las reglas se llaman `USER_REPORTED_D_<dominio>` y `USER_REPORTED_A_<direccion>`
para poder distinguirlas al leer el panel.

Forma del objeto `condition` (esto se comprobo en el codigo de la version que
corre, no se adivino): `condition` es un objeto con dos campos, `match` y
`else`; `match` es un mapa con claves numericas "0", "1"... y cada valor lleva
`if` y `then`, que son **expresiones** en texto. El "if" y el "then" NO son un
bloque `if ... { ... }` completo: el bloque ya lo arma el servidor con
`match`/`else`. Por eso se envia:

    {"match": {"0": {"if": "from.domain == 'ejemplo.com'",
                     "then": "'USER_REPORTED'"}},
     "else": "false"}

Ojo con las variables (esto costo una tanda con 0 reglas): `from_domain` NO
existe. Stalwart responde `validationFailed: Error parsing 'if' expression in
condition #1: Invalid variable or constant "from_domain"` y la regla no se
crea. Las variables son las del feed oficial (`from.domain`, `from.local`,
`from.name`): el dominio se casa con `from.domain == 'ejemplo.com'` y la
direccion exacta, con `from.local == 'usuario' && from.domain == 'gmail.com'`.

`else: "false"` es lo que usa el propio conjunto de reglas de Stalwart para "no
pongo tag": la condicion devuelve un booleano, el tag no se agrega. Enviar una
cadena vacia agregaria un tag vacio.

Variante `Any` y no `Domain`: la variante `Domain` solo se evalua por cada
dominio que el filtro extrae del mensaje, y la extraccion **se salta los
dominios de la lista de confianza** que el propio Stalwart descarga (hoy incluye
`aol.com`, `mail.com`, `gmx.net`). Una regla `Domain` para uno de esos dominios
no se dispararia nunca. La variante `Any` se evalua una vez por mensaje y ve
`from.domain` y `from.local` sin depender de esa lista.

Nada de esto borra ni modifica lo ajeno. Por ciclo:

1. `x:Account/get` para listar cuentas.
2. `Mailbox/get` por cuenta para el buzon con `role == "junk"`.
3. `Email/query` en ese buzon (`hasKeyword: "$junk"`, orden `receivedAt`
   descendente, tope por cuenta) y `Email/get` para leer `from`, `keywords` y
   la cabecera `X-Spam-Status` (`header:X-Spam-Status:asText`).
   El filtro por `$junk` se comprueba tambien en el cliente: si el servidor
   ignorase `hasKeyword`, no se aprende de un mensaje sin la senal. Si el
   servidor responde `unsupportedFilter` o `unsupportedSort`, se reintenta sin
   ese filtro y sin ese orden, una sola vez por ciclo, en vez de dejar de
   aprender para siempre.
4. Se descarta lo que no reporto una persona: `X-Spam-Status: Yes` (lo archivo
   el filtro) y los mensajes sin esa cabecera. Es el guard que evita el bucle
   de realimentacion.
5. Se descartan los dominios propios (`MAIL_OWN_DOMAINS`) y lo invalido: el
   correo interno nunca se bloquea.
6. Se crea el tag `USER_REPORTED` solo si no existe; si existe, no se toca
   aunque su puntaje sea otro.
7. Se crea la regla de cada remitente que aun no la tenga. Nunca se borra nada,
   nunca se actualiza una regla existente, nunca se tocan umbrales, tags
   existentes, Sieve ni DNSBL.
8. Si hubo cambios, `x:Action/set` con `ReloadSettings` para que el servidor
   aplique las reglas sin reiniciar.

Variables:

    STALWART_ADMIN              usuario:contrasena del administrador (Basic)
    STALWART_URL                base de la API (por defecto http://stalwart:8080).
                               `http://` solo vale contra la red interna
                               (`stalwart`, `localhost`, `127.0.0.1`); cualquier
                               otro host exige `https://` porque la credencial
                               Basic viajaria en claro. Si no cumple, el worker
                               no arranca y lo dice en el log.
    SPAMLEARN_INTERVAL          segundos entre ciclos (por defecto 900)
    SPAMLEARN_STATE_DIR         directorio del latido (/state)
    MAIL_OWN_DOMAINS            dominios propios, separados por comas
    SPAMLEARN_FREEMAIL_DOMAINS  proveedores gratuitos: se bloquea la direccion

El latido se escribe en cada despertar, antes de trabajar, para que el
healthcheck no dependa de que el ciclo termine.

Nunca se imprime STALWART_ADMIN: si un mensaje de error la contuviera, se tacha.
Un error en una cuenta, en un dominio o al crear una regla se anota y el ciclo
sigue con lo demas.

Lineas de log: una de resumen por ciclo y una por cada cambio. En el resumen:

- `reportados` los que contaron como reporte de una persona;
- `del_filtro` los que llevan `X-Spam-Status: Yes` (los archivo el filtro);
- `sin_cabecera` los que no traen `X-Spam-Status`;
- `sin_senal` los que estan en la carpeta de spam sin la palabra clave `$junk`.

Si `sin_senal` sube y no se crean reglas, la senal no esta llegando. Si sube
`sin_cabecera`, hay correo viejo o migrado que nunca va a producir reglas: es
esperado, no un fallo.
"""

import base64
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"]

TAG = "USER_REPORTED"
PUNTOS = 20.0
PRIORIDAD = 5000

TIPO_DOMINIO = "dominio"
TIPO_DIRECCION = "direccion"

PREFIJO_DOMINIO = "USER_REPORTED_D_"
PREFIJO_DIRECCION = "USER_REPORTED_A_"

PAGE = 200              # mensajes por pagina al consultar
TOPE_POR_CUENTA = 200   # mensajes reportados que se miran por cuenta y ciclo
LOTE_GET = 100          # ids por Email/get

SLEEP_SECONDS = 900
MIN_SLEEP_SECONDS = 60

DEFAULT_STATE_DIR = "/state"
DEFAULT_OWN_DOMAINS = "zottaweb.site,zottapublicidad.com"
DEFAULT_FREEMAIL_DOMAINS = ",".join([
    "gmail.com", "googlemail.com", "hotmail.com", "hotmail.es", "outlook.com",
    "outlook.es", "live.com", "msn.com", "yahoo.com", "yahoo.es", "icloud.com",
    "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net",
    "mail.com", "yandex.com", "zoho.com",
])

# Hosts de la red interna de confianza: el unico sitio donde se acepta
# `http://`. Son los que no salen del host de Docker ni pasan por la red
# publica; cualquier otro nombre sale fuera y exige `https://`.
HOSTS_INTERNOS = ("stalwart", "localhost", "127.0.0.1")


# --- funciones puras: se prueban en test_spamlearn.py ------------------------

def lista_dominios(valor, defecto):
    """Lista de dominios en minusculas a partir de "a.com, B.com".

    Los espacios y las entradas vacias se descartan. Si no queda nada, se usa
    el defecto: un valor mal puesto no deja la lista vacia por accidente.
    """
    crudo = valor if valor is not None and str(valor).strip() else defecto
    vistos = []
    for parte in str(crudo).split(","):
        dominio = parte.strip().strip(".").lower()
        if dominio and dominio not in vistos:
            vistos.append(dominio)
    if not vistos:
        for parte in str(defecto).split(","):
            dominio = parte.strip().strip(".").lower()
            if dominio and dominio not in vistos:
                vistos.append(dominio)
    return vistos


def extraer_direccion(valor):
    """Direccion normalizada a minusculas, o None si no sirve.

    Se acepta "Nombre <a@b.com>" y "<a@b.com>". Se rechaza lo que no tiene una
    arroba con algo a cada lado o lo que trae espacios o comillas: la direccion
    termina dentro de una expresion entre comillas simples, asi que un caracter
    raro ahi rompe la regla.
    """
    if not valor:
        return None
    texto = str(valor).strip().lower()
    if "<" in texto and ">" in texto:
        texto = texto.rsplit("<", 1)[1].split(">", 1)[0].strip()
    texto = texto.strip().strip("<>").strip()
    if texto.count("@") != 1:
        return None
    local, _, dominio = texto.partition("@")
    if not local or not dominio:
        return None
    if any(c in texto for c in " '\"\\,;()[]{}"):
        return None
    if not es_dominio_valido(dominio):
        return None
    return "%s@%s" % (local, dominio)


def es_dominio_valido(valor):
    """Un dominio que se puede poner en una regla sin romper nada."""
    if not valor:
        return False
    dominio = str(valor).strip().strip(".").lower()
    if len(dominio) < 4 or len(dominio) > 253:
        return False
    if "@" in dominio or ".." in dominio:
        return False
    etiquetas = dominio.split(".")
    if len(etiquetas) < 2:
        return False
    for etiqueta in etiquetas:
        if not etiqueta or len(etiqueta) > 63:
            return False
        if etiqueta[0] == "-" or etiqueta[-1] == "-":
            return False
        for caracter in etiqueta:
            # Solo ASCII: un dominio internacionalizado llega en punycode
            # (xn--...), y asi no se cuela nada raro en la expresion.
            if caracter not in "abcdefghijklmnopqrstuvwxyz0123456789-":
                return False
    # Una terminacion solo de digitos es una IP o basura: no es un dominio.
    return not etiquetas[-1].isdigit()


def extraer_dominio(direccion):
    """Dominio de una direccion ya normalizada, o None."""
    if not direccion or "@" not in direccion:
        return None
    dominio = direccion.rsplit("@", 1)[1].strip().strip(".").lower()
    return dominio if es_dominio_valido(dominio) else None


def clasificar(direccion, propios, freemail):
    """Que hay que bloquear para esta direccion reportada.

    Devuelve (tipo, valor) o None si no hay que bloquear nada. El orden importa:
    primero los dominios propios (el correo interno no se bloquea nunca),
    despues los proveedores gratuitos (solo la direccion) y al final el resto
    (el dominio entero).
    """
    normalizada = extraer_direccion(direccion)
    if normalizada is None:
        return None
    dominio = extraer_dominio(normalizada)
    if dominio is None:
        return None
    if dominio in propios:
        return None
    if dominio in freemail:
        return TIPO_DIRECCION, normalizada
    return TIPO_DOMINIO, dominio


def nombre_regla(tipo, valor):
    """Nombre de la regla. El nombre es inmutable y unico en el servidor."""
    if tipo == TIPO_DOMINIO:
        return PREFIJO_DOMINIO + valor
    if tipo == TIPO_DIRECCION:
        return PREFIJO_DIRECCION + valor
    raise ValueError("tipo de regla desconocido: %r" % (tipo,))


# Caracteres que pueden ir DENTRO de un literal entre comillas simples en una
# expresion de Stalwart, sin cerrarlo ni agregar sintaxis. Se listan en positivo
# y no al contrario: una lista de prohibidos siempre se deja algo, y un caracter
# que no este aqui nunca llega a la expresion.
CARACTERES_DOMINIO = "abcdefghijklmnopqrstuvwxyz0123456789.-"
# La parte local, ademas de eso, lleva guion bajo y `+` (etiquetas de Gmail).
CARACTERES_LOCAL = CARACTERES_DOMINIO + "_+"


def validar_dominio_para_condicion(valor):
    """El dominio tal cual se va a interpolar, o ValueError.

    No normaliza: lo que se valida es lo mismo que se escribe en la expresion.
    Una mayuscula, un acento, una comilla o un espacio no son parte del valor,
    son ruido que ya se quito antes (o sintaxis que no debe llegar aqui).
    """
    if not isinstance(valor, str):
        raise ValueError("dominio no es texto: %r" % (valor,))
    if not valor:
        raise ValueError("dominio vacio")
    for caracter in valor:
        if caracter not in CARACTERES_DOMINIO:
            raise ValueError("dominio con caracter no permitido %r: %r"
                             % (caracter, valor))
    return valor


def validar_direccion_para_condicion(valor):
    """(local, dominio) de la direccion, o ValueError.

    Se parte por la ULTIMA arroba, igual que `construir_condition`: el local
    puede traer arrobas en la teoria, asi que la validacion cubre exactamente
    lo que se interpolara en cada lado.
    """
    if not isinstance(valor, str):
        raise ValueError("direccion no es texto: %r" % (valor,))
    local, sep, dominio = valor.rpartition("@")
    if not sep:
        raise ValueError("direccion sin arroba: %r" % (valor,))
    if not local:
        raise ValueError("direccion sin parte local: %r" % (valor,))
    for caracter in local:
        if caracter not in CARACTERES_LOCAL:
            raise ValueError("direccion con caracter no permitido en la parte "
                             "local %r: %r" % (caracter, valor))
    validar_dominio_para_condicion(dominio)
    return local, dominio


def construir_condition(tipo, valor):
    """El `condition` codificado que espera Stalwart.

    `if` compara variables del mensaje (`from.domain`, `from.local`, que son las
    del feed oficial) y `then` devuelve el nombre del tag entre comillas
    simples, que es un literal de texto en el lenguaje de expresiones.
    `else: "false"` es "ningun tag".

    `from_domain` NO existe: el servidor rechaza la regla con
    `validationFailed: Invalid variable or constant "from_domain"`. El dominio
    es `from.domain` y la parte de antes de la arroba es `from.local`.

    El valor se interpola, asi que se valida AQUI y no en quien llama: hoy
    `clasificar` ya lo filtra, pero un valor con una comilla cerraria el literal
    y agregaria codigo a la expresion del filtro. Un valor que no cumple lanza
    `ValueError` y no llega al servidor.
    """
    if tipo == TIPO_DOMINIO:
        condicion = "from.domain == '%s'" % validar_dominio_para_condicion(valor)
    elif tipo == TIPO_DIRECCION:
        local, dominio = validar_direccion_para_condicion(valor)
        condicion = "from.local == '%s' && from.domain == '%s'" % (local,
                                                                   dominio)
    else:
        raise ValueError("tipo de regla desconocido: %r" % (tipo,))
    return {
        "match": {"0": {"if": condicion, "then": "'%s'" % TAG}},
        "else": "false",
    }


def lo_reporto_una_persona(cabecera_estado):
    """Si el mensaje lo movio una persona, segun `X-Spam-Status`.

    La palabra clave `$junk` solo dice "esta en la carpeta de spam". Quien lo
    puso ahi lo dice esta cabecera, que el filtro escribe al entregar:

    - `Yes`: lo archivo el filtro. Aprender de el convertiria un falso positivo
      del propio filtro en un rebote permanente, asi que NO se aprende.
    - `No`: no lo entrego el filtro a Junk (lo movio una persona, o el Sieve lo
      dejo en otra carpeta y luego alguien lo paso a spam). Se aprende.
    - sin cabecera (correo viejo o migrado): no hay evidencia de que lo reportara
      una persona, asi que NO se aprende.
    - cualquier otro valor: tampoco, por las dudas.

    El valor llega como `Yes` o `No`, y puede traer un motivo detras de una coma
    (`No, reason=...`), asi que se mira solo lo de antes de la primera coma.
    """
    if cabecera_estado is None:
        return False
    valor = str(cabecera_estado).split(",", 1)[0].strip().lower()
    return valor == "no"


def objeto_regla(tipo, valor):
    """Cuerpo de `x:SpamRule/set` para crear una regla nuestra."""
    return {
        "@type": "Any",
        "name": nombre_regla(tipo, valor),
        "description": "Aprendida de un reporte de spam en el webmail",
        "enable": True,
        "priority": PRIORIDAD,
        "condition": construir_condition(tipo, valor),
    }


def objeto_tag():
    """Cuerpo de `x:SpamTag/set` para crear el tag con su puntaje."""
    return {
        "@type": "Score",
        "tag": TAG,
        "score": PUNTOS,
    }


def reglas_faltantes(destinos, existentes):
    """Pares (tipo, valor) que hay que crear, en orden estable.

    `existentes` son los nombres de regla que ya estan en el servidor. Lo que ya
    existe se deja como esta, aunque este deshabilitado: no es nuestro.
    """
    faltan = []
    for tipo, valor in sorted(set(destinos)):
        if nombre_regla(tipo, valor) not in existentes:
            faltan.append((tipo, valor))
    return faltan


# --- JMAP --------------------------------------------------------------------

def admin():
    """(usuario, contrasena) de STALWART_ADMIN, o None si no esta bien puesto.
    Se corta por el primer dos puntos: la contrasena puede llevarlos."""
    crudo = os.environ.get("STALWART_ADMIN", "")
    usuario, sep, contrasena = crudo.partition(":")
    if not sep or not usuario.strip():
        return None
    return usuario.strip(), contrasena


def base_url():
    crudo = os.environ.get("STALWART_URL", "") or "http://stalwart:8080"
    return validar_url_stalwart(crudo)


def validar_url_stalwart(crudo):
    """La base de la API ya normalizada, o `ValueError` si es insegura.

    La credencial Basic (`usuario:contrasena`) va en la cabecera `Authorization`
    de cada peticion. Sobre `http://` viaja sin cifrar: quien pueda leer la red
    lee la contrasena del administrador y se queda con el servidor de correo
    entero. Por eso `http://` solo se acepta contra la red interna de confianza
    (`stalwart`, `localhost`, `127.0.0.1`); cualquier otro host exige `https://`.

    Un esquema que no sea http ni https (`ftp://`, `file://` o una URL sin
    esquema) tampoco sirve: aqui solo se habla JMAP por HTTP.
    """
    valor = str(crudo or "").strip()
    if not valor:
        raise ValueError("STALWART_URL esta vacio: hay que indicar la base de "
                         "la API")
    try:
        partes = urllib.parse.urlsplit(valor)
    except ValueError as exc:
        raise ValueError("STALWART_URL=%s no es una URL valida: %s"
                         % (valor, exc))
    esquema = partes.scheme.lower()
    if esquema not in ("http", "https"):
        raise ValueError(
            "STALWART_URL=%s usa el esquema %r: solo se acepta http:// contra "
            "la red interna o https://"
            % (valor, esquema or "(ninguno)"))
    host = (partes.hostname or "").lower()
    if not host:
        raise ValueError("STALWART_URL=%s no dice contra que host hablar"
                         % valor)
    if esquema == "http" and host not in HOSTS_INTERNOS:
        raise ValueError(
            "STALWART_URL=%s usa http:// contra %r, que no es la red interna: "
            "la credencial Basic (usuario:contrasena) viajaria en claro y "
            "cualquiera en la red la leeria. Solo se permite http:// para "
            "%s; para cualquier otro host hay que usar https://"
            % (valor, host, ", ".join(HOSTS_INTERNOS)))
    return valor.rstrip("/")


def post_json(url, payload, headers, timeout=60):
    cuerpo = json.dumps(payload).encode()
    peticion = urllib.request.Request(url, data=cuerpo, headers=headers,
                                      method="POST")
    with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
        return json.loads(respuesta.read().decode() or "{}")


def jmap(metodo, argumentos, auth):
    """Una llamada y su resultado. Los `error` del servidor se lanzan."""
    payload = {"using": USING, "methodCalls": [[metodo, argumentos, "0"]]}
    # La URL se valida antes de tocar la credencial: si no es segura, el token
    # no se arma siquiera.
    destino = base_url()
    token = base64.b64encode(("%s:%s" % auth).encode()).decode()
    respuesta = post_json(destino + "/jmap/", payload, {
        "Authorization": "Basic " + token,
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    for nombre, resultado, _call in respuesta.get("methodResponses") or []:
        if nombre == "error":
            detalle = (resultado.get("description") or resultado.get("type")
                       or "error")
            raise RuntimeError("%s: %s" % (metodo, detalle))
        if nombre == metodo:
            return resultado
    raise RuntimeError("%s: respuesta sin resultado" % metodo)


def cuentas(auth):
    """[(id, nombre)] de todas las cuentas que el administrador ve."""
    resultado = jmap("x:Account/get", {}, auth)
    lista = []
    for elemento in resultado.get("list") or []:
        cuenta_id = elemento.get("id")
        if cuenta_id is None:
            continue
        lista.append((str(cuenta_id), elemento.get("name") or str(cuenta_id)))
    return lista


def buzon_junk(auth, account_id):
    """Id del buzon con role "junk", o None. Se busca por rol, no por nombre."""
    resultado = jmap("Mailbox/get", {"accountId": account_id}, auth)
    for buzon in resultado.get("list") or []:
        if str(buzon.get("role") or "").lower() == "junk":
            return str(buzon.get("id"))
    return None


def ids_reportados(auth, account_id, mailbox_id, tope, con_keyword=True,
                   con_orden=True):
    """Ids de los mensajes mas recientes del buzon, hasta `tope`.

    Se pide el filtro `hasKeyword` porque es el que dice "esto lo reporto una
    persona", y se pagina por si el servidor no respeta `limit`. El orden es
    `receivedAt` descendente para quedarse con los ultimos.
    """
    filtro = {"inMailbox": mailbox_id}
    if con_keyword:
        filtro["hasKeyword"] = "$junk"

    consulta = {
        "accountId": account_id,
        "filter": filtro,
        "position": 0,
        "limit": PAGE,
        "calculateTotal": True,
    }
    if con_orden:
        consulta["sort"] = [{"property": "receivedAt", "isAscending": False}]

    ids = []
    posicion = 0
    while len(ids) < tope:
        limite = min(PAGE, tope - len(ids))
        consulta["position"] = posicion
        consulta["limit"] = limite
        resultado = jmap("Email/query", consulta, auth)
        pagina = [str(i) for i in resultado.get("ids") or []]
        total = resultado.get("total")
        if not pagina:
            break
        ids.extend(pagina)
        posicion += len(pagina)
        if len(pagina) < limite:
            break
        if total is not None and posicion >= int(total):
            break
    return ids[:tope]


def remitentes(auth, account_id, ids):
    """[(direccion, tiene_junk, cabecera_estado)] de los mensajes pedidos.

    `tiene_junk` comprueba en el cliente la palabra clave `$junk`: si el
    servidor hubiera ignorado `hasKeyword`, aqui se descarta el mensaje que no
    lleva la senal.

    `cabecera_estado` es el valor de `X-Spam-Status` tal cual, o None si el
    mensaje no la trae (correos viejos o migrados sin cabecera).
    """
    salida = []
    for inicio in range(0, len(ids), LOTE_GET):
        resultado = jmap("Email/get", {
            "accountId": account_id,
            "ids": ids[inicio:inicio + LOTE_GET],
            "properties": ["from", "keywords",
                           "header:X-Spam-Status:asText"],
        }, auth)
        for mensaje in resultado.get("list") or []:
            palabras = mensaje.get("keywords") or {}
            tiene = bool(palabras.get("$junk"))
            primero = (mensaje.get("from") or [{}])[0] or {}
            salida.append((primero.get("email") or "", tiene,
                           mensaje.get("header:X-Spam-Status:asText")))
    return salida


def nombres_de_reglas(auth):
    """{nombre: enable} de las reglas del filtro que hay hoy en el servidor."""
    resultado = jmap("x:SpamRule/get", {"properties": ["name", "enable"]}, auth)
    reglas = {}
    for elemento in resultado.get("list") or []:
        nombre = elemento.get("name")
        if nombre:
            reglas[str(nombre)] = bool(elemento.get("enable", True))
    return reglas


def tags_existentes(auth):
    """Nombres de los `x:SpamTag` del servidor, para no tocar los que ya hay."""
    resultado = jmap("x:SpamTag/get", {"properties": ["tag"]}, auth)
    nombres = set()
    for elemento in resultado.get("list") or []:
        if elemento.get("tag"):
            nombres.add(str(elemento.get("tag")))
    return nombres


def crear_tag(auth):
    """Crea el tag `USER_REPORTED` con su puntaje. Devuelve True si lo creo."""
    resultado = jmap("x:SpamTag/set", {"create": {"t1": objeto_tag()}}, auth)
    error = (resultado.get("notCreated") or {}).get("t1")
    if error:
        raise RuntimeError("no se pudo crear el tag %s: %s"
                           % (TAG, error.get("description") or error.get("type")
                              or "error"))
    return bool(resultado.get("created"))


def crear_regla(auth, tipo, valor):
    """Crea una regla.

    Devuelve el nombre creado; lanza si el servidor la nego.
    """
    objeto = objeto_regla(tipo, valor)
    resultado = jmap("x:SpamRule/set", {"create": {"r1": objeto}}, auth)
    error = (resultado.get("notCreated") or {}).get("r1")
    if error:
        raise RuntimeError("no se pudo crear %s: %s"
                           % (objeto["name"],
                              error.get("description") or error.get("type")
                              or "error"))
    return objeto["name"]


def crear_reglas(auth, destinos, existentes):
    """Crea las reglas que faltan. Devuelve (creadas, fallidas).

    Un destino que no se puede armar (`construir_condition` lanza) o que el
    servidor niega se cuenta y se anota: se sigue con el resto en vez de cortar
    el ciclo. El nombre que se valida es el mismo que se interpola, asi que un
    valor invalido no llega a la expresion ni al servidor.
    """
    creadas = 0
    fallidas = 0
    for tipo, valor in reglas_faltantes(destinos, existentes):
        try:
            nombre_regla_creada = crear_regla(auth, tipo, valor)
            creadas += 1
            print("spamlearn: regla creada name=%s" % nombre_regla_creada,
                  flush=True)
        except Exception as exc:
            fallidas += 1
            print("spamlearn: regla sin crear tipo=%s valor=%s error=%s"
                  % (tipo, valor,
                     redact("%s: %s" % (exc.__class__.__name__, exc), auth[1])),
                  flush=True)
    return creadas, fallidas


def recargar(auth):
    """Pide al servidor que aplique los cambios sin reiniciar."""
    jmap("x:Action/set", {"create": {"a1": {"@type": "ReloadSettings"}}}, auth)


def redact(texto, secreto):
    if secreto and secreto in texto:
        return texto.replace(secreto, "***")
    return texto


# --- ciclo -------------------------------------------------------------------

def state_path(nombre):
    return os.path.join(os.environ.get("SPAMLEARN_STATE_DIR", DEFAULT_STATE_DIR),
                        nombre)


def latido():
    try:
        os.makedirs(os.path.dirname(state_path("spamlearn.heartbeat")),
                    exist_ok=True)
        with open(state_path("spamlearn.heartbeat"), "w") as fh:
            fh.write(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()) + "\n")
    except OSError as exc:
        print("spamlearn: no se pudo escribir el latido: %s" % exc, flush=True)


def intervalo():
    """SPAMLEARN_INTERVAL con cordura: nunca menos de un minuto."""
    try:
        valor = int(os.environ.get("SPAMLEARN_INTERVAL", "") or SLEEP_SECONDS)
    except (TypeError, ValueError):
        return SLEEP_SECONDS
    return max(MIN_SLEEP_SECONDS, valor)


def run_cycle():
    """Una pasada por todas las cuentas.

    Devuelve False si no se pudo ni empezar (sin credencial o sin lista de
    cuentas). Un fallo de una cuenta, de un mensaje o de una regla se anota y no
    detiene el ciclo.
    """
    auth = admin()
    if auth is None:
        print("spamlearn: STALWART_ADMIN no configurado, nada que hacer",
              flush=True)
        return False

    propios = lista_dominios(os.environ.get("MAIL_OWN_DOMAINS"),
                             DEFAULT_OWN_DOMAINS)
    freemail = lista_dominios(os.environ.get("SPAMLEARN_FREEMAIL_DOMAINS"),
                              DEFAULT_FREEMAIL_DOMAINS)

    try:
        todo = cuentas(auth)
    except Exception as exc:
        print("spamlearn: no se pudieron listar las cuentas: %s"
              % redact("%s: %s" % (exc.__class__.__name__, exc), auth[1]),
              flush=True)
        return False

    # El tag primero: sin el, las reglas no puntuan nada.
    tag_creado = False
    tag_error = None
    try:
        if TAG not in tags_existentes(auth):
            tag_creado = crear_tag(auth)
            if tag_creado:
                print("spamlearn: tag creado tag=%s score=%.1f"
                      % (TAG, PUNTOS), flush=True)
    except Exception as exc:
        tag_error = redact("%s: %s" % (exc.__class__.__name__, exc), auth[1])
        print("spamlearn: tag sin crear error=%s" % tag_error, flush=True)

    try:
        existentes = nombres_de_reglas(auth)
    except Exception as exc:
        print("spamlearn: no se pudieron listar las reglas: %s"
              % redact("%s: %s" % (exc.__class__.__name__, exc), auth[1]),
              flush=True)
        return False

    destinos = set()
    reportados = 0
    sin_senal = 0
    del_filtro = 0
    sin_cabecera = 0
    cuentas_vistas = 0
    # Si el servidor no acepta el filtro `hasKeyword` ni el orden por
    # `receivedAt`, se sigue con el buzon entero y la comprobacion de `$junk` se
    # hace en el cliente. Se prueba una sola vez por ciclo para no repetir el
    # error en cada cuenta.
    con_keyword = True
    con_orden = True

    for account_id, nombre in todo:
        cuentas_vistas += 1
        try:
            box_id = buzon_junk(auth, account_id)
            if box_id is None:
                continue
            try:
                ids = ids_reportados(auth, account_id, box_id, TOPE_POR_CUENTA,
                                     con_keyword, con_orden)
            except RuntimeError as exc:
                # Solo se reintenta cuando el servidor dice que no acepta el
                # filtro o el orden. Un fallo de verdad se anota en la cuenta.
                texto = str(exc).lower()
                if con_keyword and "unsupportedfilter" in texto:
                    con_keyword = False
                    print("spamlearn: el servidor no acepta hasKeyword "
                          "(%s), se sigue con el buzon entero y la palabra "
                          "clave se comprueba en el cliente"
                          % redact(str(exc), auth[1]), flush=True)
                elif con_orden and "unsupportedsort" in texto:
                    con_orden = False
                    print("spamlearn: el servidor no acepta el orden por "
                          "receivedAt (%s), se consulta en el orden que "
                          "devuelva" % redact(str(exc), auth[1]), flush=True)
                else:
                    raise
                ids = ids_reportados(auth, account_id, box_id, TOPE_POR_CUENTA,
                                     con_keyword, con_orden)
            if not ids:
                continue
            for direccion, tiene_junk, estado in remitentes(auth, account_id,
                                                            ids):
                if not tiene_junk:
                    sin_senal += 1
                    continue
                if estado is None or not str(estado).strip():
                    sin_cabecera += 1
                    continue
                if not lo_reporto_una_persona(estado):
                    del_filtro += 1
                    continue
                reportados += 1
                destino = clasificar(direccion, propios, freemail)
                if destino is not None:
                    destinos.add(destino)
        except Exception as exc:
            detalle = redact("%s: %s" % (exc.__class__.__name__, exc), auth[1])
            print("cuenta=%s error=%s" % (nombre, detalle), flush=True)

    creadas, fallidas = crear_reglas(auth, destinos, existentes)

    recarga = "-"
    if tag_creado or creadas:
        try:
            recargar(auth)
            recarga = "si"
        except Exception as exc:
            recarga = "error"
            print("spamlearn: recarga fallida: %s"
                  % redact("%s: %s" % (exc.__class__.__name__, exc), auth[1]),
                  flush=True)

    print("spamlearn: ciclo cuentas=%d reportados=%d del_filtro=%d "
          "sin_cabecera=%d sin_senal=%d destinos=%d reglas_nuevas=%d "
          "reglas_fallidas=%d tag=%s recarga=%s"
          % (cuentas_vistas, reportados, del_filtro, sin_cabecera, sin_senal,
             len(destinos), creadas, fallidas,
             "creado" if tag_creado else ("existente" if tag_error is None
                                           else "error"),
             recarga), flush=True)

    # Las reglas que ya existian pero estan deshabilitadas se avisan, no se
    # tocan: pueden haberlas desactivado a proposito.
    for nombre_regla_actual, habilitada in sorted(existentes.items()):
        es_nuestra = (nombre_regla_actual.startswith(PREFIJO_DOMINIO)
                      or nombre_regla_actual.startswith(PREFIJO_DIRECCION))
        if not habilitada and es_nuestra:
            print("spamlearn: regla deshabilitada (no se toca) name=%s"
                  % nombre_regla_actual, flush=True)

    return True


def wake():
    """Un despertar: latido y un ciclo."""
    latido()
    try:
        run_cycle()
    except Exception as exc:
        print("spamlearn: ciclo fallido: %s: %s"
              % (exc.__class__.__name__, exc), flush=True)


def main():
    # La configuracion se comprueba antes del bucle: una URL que manda la
    # credencial en claro no se arregla reintentando cada 15 minutos, y es
    # mejor no arrancar que arrancar filtrando la contrasena. El mensaje dice
    # que pasa y con que se corrige.
    try:
        base_url()
    except ValueError as exc:
        print("spamlearn: no arranca: %s" % exc, flush=True)
        raise SystemExit(2)
    while True:
        wake()
        time.sleep(intervalo())


if __name__ == "__main__":
    main()

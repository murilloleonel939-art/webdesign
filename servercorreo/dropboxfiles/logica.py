"""Reglas puras de la app de archivos: rutas, sesion y cuota.

Todo lo que decide *que puede hacer un usuario* vive aqui, sin FastAPI y sin
red, para poder probarlo sin levantar nada. Es la parte que mas cuidado
necesita: Dropbox no tiene permisos por carpeta dentro de una cuenta, asi que
el unico cerrojo que impide que un buzon vea los archivos de otro es esta
funcion de rutas.

Regla de oro: la raiz sale SIEMPRE de la sesion (el correo autenticado) y la
parte que llega del cliente se resuelve *dentro* de ella. Cualquier intento de
salir (`..`, ruta absoluta, barra invertida, NUL) se rechaza.
"""

import base64
import hashlib
import hmac
import re

# Un correo de buzon: local@dominio, en minusculas y sin espacios.
_CORREO = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$")

# Partes de una ruta que se aceptan tal cual. Se rechaza lo que no encaje, en
# vez de intentar limpiarlo: limpiar es como se cuelan las rutas.
_PARTE = re.compile(r"^[^/\x00\\]+$")

# Separadores o puntos codificados: si algo se decodifica dos veces, `%2f`
# vuelve a ser una barra y `%2e%2e` vuelve a ser `..`. Se rechazan de frente.
_CODIFICADO = re.compile(r"%2[ef]|%5c", re.IGNORECASE)


class RutaInvalida(ValueError):
    """La ruta pedida no es un descendiente valido de la raiz."""


def normalizar_correo(correo):
    """Correo en minusculas y validado, o None si no es un buzon."""
    if not correo or not isinstance(correo, str):
        return None
    limpio = correo.strip().lower()
    if not _CORREO.match(limpio):
        return None
    return limpio


def raiz_de(correo):
    """Raiz de Dropbox del buzon. Sin barra final."""
    normalizado = normalizar_correo(correo)
    if normalizado is None:
        raise RutaInvalida("correo invalido: %r" % (correo,))
    return "/usuarios/" + normalizado


def resolver_ruta(raiz, pedida):
    """Ruta absoluta dentro de `raiz`, o lanza RutaInvalida.

    `pedida` es relativa a la raiz. Cadena vacia o None devuelve la propia raiz
    (la carpeta del usuario).
    """
    base = (raiz or "").rstrip("/")
    if not base.startswith("/"):
        raise RutaInvalida("raiz invalida: %r" % (raiz,))

    if pedida is None:
        pedida = ""
    if not isinstance(pedida, str):
        raise RutaInvalida("ruta no es texto")
    if "\x00" in pedida:
        raise RutaInvalida("ruta con NUL")
    if _CODIFICADO.search(pedida):
        raise RutaInvalida("ruta con separadores codificados")

    # Se rechaza explicitamente lo que podria escapar; no se "arregla".
    if pedida.startswith("/") or pedida.startswith("\\"):
        raise RutaInvalida("ruta absoluta no permitida")
    if "\\" in pedida:
        raise RutaInvalida("barra invertida no permitida")

    partes = []
    for trozo in pedida.split("/"):
        if trozo in ("", "."):
            continue
        if trozo == "..":
            raise RutaInvalida("no se permite subir de carpeta")
        if not _PARTE.match(trozo):
            raise RutaInvalida("parte de ruta no valida: %r" % (trozo,))
        partes.append(trozo)

    candidata = base + ("/" + "/".join(partes) if partes else "")
    # Cinturon y tirantes: aunque la construccion sea correcta, se comprueba.
    if candidata != base and not candidata.startswith(base + "/"):
        raise RutaInvalida("la ruta se sale de la raiz")
    return candidata


def nombre_archivo_valido(nombre):
    """Nombre suelto de archivo (sin carpetas)."""
    if not nombre or not isinstance(nombre, str):
        return False
    if "/" in nombre or "\\" in nombre or "\x00" in nombre:
        return False
    if nombre in (".", ".."):
        return False
    return len(nombre) <= 255


# --- sesion ----------------------------------------------------------------

def _firma(secreto, contenido):
    return hmac.new(secreto.encode(), contenido.encode(), hashlib.sha256).hexdigest()


def firmar_sesion(secreto, correo, expira):
    """Valor de cookie: correo en base64, caducidad y firma."""
    return firmar_dato(secreto, correo, expira)


def firmar_dato(secreto, texto, expira):
    """Cookie firmada con cualquier texto (correo, estado de OAuth...)."""
    crudo = base64.urlsafe_b64encode(texto.encode()).decode().rstrip("=")
    contenido = "%s.%d" % (crudo, int(expira))
    return contenido + "." + _firma(secreto, contenido)


def verificar_sesion(secreto, valor, ahora):
    """Correo autenticado si la cookie es valida y no ha caducado, o None."""
    texto = verificar_dato(secreto, valor, ahora)
    if texto is None:
        return None
    return normalizar_correo(texto)


def verificar_dato(secreto, valor, ahora):
    """Texto de una cookie firmada, o None si no vale o caduco."""
    if not valor or not isinstance(valor, str):
        return None
    trozos = valor.split(".")
    if len(trozos) != 3:
        return None
    crudo, expira, firma = trozos
    contenido = "%s.%s" % (crudo, expira)
    if not hmac.compare_digest(firma, _firma(secreto, contenido)):
        return None
    try:
        caducidad = int(expira)
    except ValueError:
        return None
    if caducidad <= int(ahora):
        return None
    relleno = "=" * (-len(crudo) % 4)
    try:
        return base64.urlsafe_b64decode(crudo + relleno).decode()
    except Exception:
        return None


# --- cuota -----------------------------------------------------------------

def uso_de(entradas):
    """Suma de tamanos de una lista de entradas de Dropbox."""
    total = 0
    for entrada in entradas or []:
        if entrada.get("is_folder") or entrada.get("".join([".", "tag"])) == "folder":
            continue
        try:
            total += int(entrada.get("size") or 0)
        except (TypeError, ValueError):
            continue
    return total


def cabe(usado, nuevo, cuota):
    """Si `nuevo` bytes caben en la cuota del usuario."""
    return int(usado) + int(nuevo) <= int(cuota)


def formato_bytes(cantidad):
    """Tamano legible: 512 B, 1.5 KB, 3.2 GB."""
    valor = float(cantidad or 0)
    for unidad in ("B", "KB", "MB", "GB", "TB"):
        if valor < 1024 or unidad == "TB":
            if unidad == "B":
                return "%d B" % int(valor)
            return "%.1f %s" % (valor, unidad)
        valor /= 1024.0
    return "%.1f TB" % valor

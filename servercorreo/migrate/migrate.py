"""Copia correo de un servidor IMAP a otro, conservando carpetas, fechas y marcas.

Se usa para migrar buzones de proveedores externos (Zoho, Gmail, cPanel...) a
nuestro Stalwart. No hay dependencias: solo la libreria estandar.

Configuracion: un fichero JSON cuya ruta llega en MIGRATE_JOB. Si no existe, se
lee el propio JSON de la variable MIGRATE_JOB_JSON.

    {
      "origen":  {"proveedor": "zoho", "usuario": "...", "secreto": "..."},
      "destino": {"usuario": "...", "secreto": "..."},
      "excluir": ["spam", "junk", "papelera", "trash", "no deseado"],
      "carpetas": null
    }

`proveedor` resuelve el servidor: zoho, gmail u otro (con host/puerto
explicitos). `carpetas` a null significa todas.

Que conserva: nombre de carpeta, fecha interna del mensaje y las marcas
importantes (\\Seen, \\Answered, \\Flagged, \\Draft). Que NO hace: borrar nada en
el destino, ni duplicar. Si un mensaje ya esta (mismo Message-ID en la misma
carpeta), se salta, asi que se puede relanzar sin miedo.

Sin credenciales en el codigo: llegan por el JSON.
"""

import email
import email.utils
import hashlib
import imaplib
import json
import os
import re
import ssl
import sys
import time

PRESETS = {
    "zoho": ("imappro.zoho.com", 993),
    "gmail": ("imap.gmail.com", 993),
    "stalwart": ("stalwart", 993),
}

EXCLUIR_POR_DEFECTO = ["spam", "junk", "papelera", "trash", "no deseado",
                       "correo no deseado", "deleted", "eliminados"]

# Carpetas con rol: en Stalwart se llaman en ingles. Sin este mapeo, una
# migracion desde Zoho crea "Enviado" al lado de "Sent Items" y el correo
# enviado queda partido en dos sitios.
MAPEO = {
    "enviado": "Sent Items",
    "enviados": "Sent Items",
    "sent": "Sent Items",
    "borrador": "Drafts",
    "borradores": "Drafts",
    "drafts": "Drafts",
    "plantillas": "Templates",
    "templates": "Templates",
    "papelera": "Deleted Items",
    "trash": "Deleted Items",
    "correo no deseado": "Junk Mail",
    "spam": "Junk Mail",
    "junk": "Junk Mail",
}

MARCAS = ("\\Seen", "\\Answered", "\\Flagged", "\\Draft")


def log(msg):
    print(msg, flush=True)


def leer_trabajo():
    ruta = os.environ.get("MIGRATE_JOB", "/jobs/job.json")
    if ruta and os.path.exists(ruta):
        with open(ruta, encoding="utf-8") as fh:
            return json.load(fh)
    crudo = os.environ.get("MIGRATE_JOB_JSON", "")
    if not crudo:
        raise SystemExit("MIGRATE_JOB o MIGRATE_JOB_JSON sin contenido")
    return json.loads(crudo)


def servidor(cfg):
    host = cfg.get("host")
    puerto = cfg.get("puerto")
    if not host:
        preset = PRESETS.get(str(cfg.get("proveedor", "otro")).lower())
        if preset:
            host, puerto = preset
    if not host:
        raise SystemExit("falta host para el servidor del trabajo")
    return host, int(puerto or 993)


def conectar(cfg):
    host, puerto = servidor(cfg)
    ctx = ssl.create_default_context()
    if cfg.get("verificar_tls") is False or str(cfg.get("proveedor", "")).lower() == "stalwart":
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    M = imaplib.IMAP4_SSL(host, puerto, ssl_context=ctx, timeout=120)
    M.login(cfg["usuario"], cfg["secreto"])
    return M


def parse_list(linea):
    """Devuelve (flags, separador, nombre) de una respuesta LIST de IMAP.

    El formato es: (\\Flags) "sep" "Nombre". El separador y el nombre pueden ir
    sin comillas o ser NIL, y el nombre puede llevar el separador dentro.
    """
    texto = linea.decode(errors="ignore").strip()
    flags = ""
    if texto.startswith("(") and ")" in texto:
        flags = texto[1:texto.index(")")]
        texto = texto[texto.index(")") + 1:].strip()
    if texto.startswith('"') and '"' in texto[1:]:
        fin = texto.index('"', 1)
        sep = texto[1:fin]
        texto = texto[fin + 1:].strip()
    else:
        sep, _, texto = texto.partition(" ")
        texto = texto.strip()
    nombre = texto.strip()
    if nombre.startswith('"') and nombre.endswith('"') and len(nombre) > 1:
        nombre = nombre[1:-1]
    if sep == "NIL":
        sep = ""
    return flags, sep, nombre


def carpetas(M):
    typ, data = M.list()
    out = []
    for patron in data or []:
        if not isinstance(patron, bytes):
            continue
        flags, sep, nombre = parse_list(patron)
        if "\\Noselect" in flags or not nombre:
            continue
        if sep and sep in nombre:
            nombre = nombre.split(sep)[-1]
        nombre = nombre.strip().strip('"')
        if nombre:
            out.append((nombre, patron))
    return out


def excluida(nombre, patrones):
    bajo = nombre.lower()
    return any(p.lower() in bajo for p in patrones)


def existe_carpeta(M, nombre):
    typ, _ = M.select('"%s"' % nombre, readonly=True)
    if typ == "OK":
        M.close()
        return True
    return False


def crear_carpeta(M, nombre):
    if not existe_carpeta(M, nombre):
        typ, data = M.create('"%s"' % nombre)
        if typ != "OK":
            raise RuntimeError("no se pudo crear %s: %s" % (nombre, data))
        log("  carpeta creada: %s" % nombre)


CABECERAS = "(BODY.PEEK[HEADER.FIELDS (MESSAGE-ID DATE SUBJECT FROM TO)])"


def huella(cabecera):
    """Huella estable del mensaje a partir de sus cabeceras.

    Message-ID no sirve solo: muchos avisos automaticos no lo llevan, y otros
    lo repiten entre dos mensajes distintos. Se usa tambien Fecha, Asunto y
    remitente, y se compara por CONTEO: dos copias del mismo mensaje suman dos,
    y la segunda se descarta.
    """
    limpio = (cabecera or b"").strip().lower()
    return hashlib.sha256(limpio).hexdigest()


def huellas_destino(M, nombre):
    """{huella: cuantas copias} de lo que ya hay en la carpeta del destino."""
    typ, _ = M.select('"%s"' % nombre)
    if typ != "OK":
        # La carpeta aun no existe en el destino: no hay nada que comparar.
        return {}
    typ, data = M.uid("SEARCH", None, "ALL")
    uids = data[0].split()
    cuenta = {}
    for i in range(0, len(uids), 300):
        lote = uids[i:i + 300]
        typ, datos = M.uid("FETCH", b",".join(lote), CABECERAS)
        for pieza in datos or []:
            if not isinstance(pieza, tuple):
                continue
            h = huella(pieza[1])
            cuenta[h] = cuenta.get(h, 0) + 1
    return cuenta


def copiar_carpeta(src, dst, origen, destino, ya_hay):
    crear_carpeta(dst, destino)
    src.select('"%s"' % origen, readonly=True)
    typ, data = src.uid("SEARCH", None, "ALL")
    uids = data[0].split()
    copiados = saltados = 0
    ya_hay = dict(ya_hay)
    for uid in uids:
        # La huella se calcula SIEMPRE desde el bloque de cabeceras crudo, igual
        # que huellas_destino(). Si se reconstruye con el parser, el texto cambia
        # (mayusculas, plegado de lineas) y la huella no coincide nunca: eso
        # provocaba copiar todo como si fuera nuevo.
        typ, datos_cab = src.uid("FETCH", uid, CABECERAS)
        cab_cruda = None
        for pieza in datos_cab or []:
            if isinstance(pieza, tuple):
                cab_cruda = pieza[1]
        h = huella(cab_cruda)
        if ya_hay.get(h, 0) > 0:
            ya_hay[h] -= 1
            saltados += 1
            continue
        typ, datos = src.uid("FETCH", uid,
                             "(FLAGS INTERNALDATE BODY.PEEK[])")
        if typ != "OK":
            continue
        cabecera, cuerpo = None, None
        for pieza in datos or []:
            if isinstance(pieza, tuple):
                cabecera, cuerpo = pieza[0], pieza[1]
        if cuerpo is None:
            continue
        msg = email.message_from_bytes(cuerpo)
        # marcas
        marcas = re.search(rb"FLAGS \(([^)]*)\)", cabecera or b"")
        flags = []
        if marcas:
            for f in marcas.group(1).split():
                f = f.decode(errors="ignore")
                if f in MARCAS:
                    flags.append(f)
        # fecha interna
        fecha = None
        fi = re.search(rb'INTERNALDATE "([^"]+)"', cabecera or b"")
        if fi:
            fecha = '"%s"' % fi.group(1).decode()
        if fecha is None:
            fecha = imaplib.Time2Internaldate(time.mktime(
                email.utils.parsedate(msg.get("Date") or "")) if msg.get("Date")
                else time.time())
        typ, data = dst.append('"%s"' % destino, " ".join(flags) or None,
                               fecha, cuerpo)
        if typ == "OK":
            copiados += 1
        else:
            log("  fallo al copiar uid=%s: %s" % (uid.decode(), data))
    src.close()
    return len(uids), copiados, saltados


def main():
    trabajo = leer_trabajo()
    patrones = trabajo.get("excluir") or EXCLUIR_POR_DEFECTO
    solo = trabajo.get("carpetas")
    log("origen:  %s" % trabajo["origen"].get("usuario"))
    log("destino: %s" % trabajo["destino"].get("usuario"))
    src = conectar(trabajo["origen"])
    dst = conectar(trabajo["destino"])
    try:
        total_src = total_cp = total_sk = 0
        for nombre, _patron in carpetas(src):
            if solo and nombre not in solo:
                continue
            if excluida(nombre, patrones):
                log("carpeta=%s OMITIDA (excluida)" % nombre)
                continue
            destino = MAPEO.get(nombre.lower(), nombre)
            crear_carpeta(dst, destino)
            ya_hay = huellas_destino(dst, destino)
            n, copiados, saltados = copiar_carpeta(src, dst, nombre, destino,
                                                   ya_hay)
            total_src += n
            total_cp += copiados
            total_sk += saltados
            log("carpeta=%s -> %s origen=%d copiados=%d ya_estaban=%d"
                % (nombre, destino, n, copiados, saltados))
        log("TOTAL origen=%d copiados=%d ya_estaban=%d"
            % (total_src, total_cp, total_sk))
        log("MIGRATE_RESULT=ok")
    except Exception as exc:
        log("MIGRATE_RESULT=error %s: %s" % (exc.__class__.__name__, exc))
        raise
    finally:
        for M in (src, dst):
            try:
                M.logout()
            except Exception:
                pass


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Copia de seguridad del correo a Dropbox, como servicio del stack.

FASE 2: encima del exportador (`exportar.py`, que deja el arbol del dia en
disco), este proceso sube a Dropbox lo nuevo y **borra del disco lo que ya
esta arriba**, para que el volumen no crezca sin freno.

Que copia, y donde:

    disco:   /backups/<dia>/<dominio>/<buzon>/<carpeta>/<n>.eml
    Dropbox: /backups/<dia>/<dominio>/<buzon>/<carpeta>/<n>.eml

Solo viajan los `.eml` y los `.json` (las fichas de cada buzon y de cada
dominio). Cualquier otro fichero que aparezca se queda quieto y hace ruido en
el registro, en vez de subirse a ciegas.

Incremental por estado propio: `/state/subido.json` guarda que rutas relativas ya
estan en Dropbox. Un fichero se sube si y solo si no esta en ese registro; el
registro se escribe ANTES de borrar el original, asi que un corte entre subir y
borrar deja el mismo bytes en el mismo sitio en el reintento (`overwrite`) y
nunca una copia con sufijo.

Horario: dos copias incrementales al dia, a las `BACKUP_HORAS` de Colombia
(08:00 y 19:00 por defecto, separadas por comas). **No se arranca una copia al
levantar el servicio**: el primer ciclo es la proxima hora que toque. El proceso
despierta cada 10 minutos y escribe el latido en /state/mailbackup.heartbeat en
cada despertar, para que el healthcheck no se queje aunque solo trabaje a esas
horas. Colombia es UTC-5 fijo y sin horario de verano: la hora local se calcula
con el desfase, sin tzdata, que no esta en la imagen alpine.

Retencion: solo en Dropbox, `BACKUP_DIAS` dias (7 por defecto). En cada ciclo,
despues de subir, se borran las carpetas `/backups/<YYYY-MM-DD>` con fecha
anterior a hoy menos esos dias. El nombre se parsea: lo que no sea una fecha
`YYYY-MM-DD` valida no se toca, para no borrar una carpeta ajena. En local no se
guarda nada: cada fichero se borra del disco en cuanto esta arriba y consta en el
registro, que es lo que mantiene chico el volumen.

Un fallo no tumba el bucle: si la exportacion falla se intenta subir lo que ya
haya en disco; si falla una subida se anota, se deja el original en su sitio y
se reintenta en el siguiente despertar.

Variables:
    STALWART_ADMIN              usuario:contrasena del administrador (JMAP)
    STALWART_URL                base de la API (def http://stalwart:8080)
    BACKUP_DIR                  raiz de la copia local (def /backups)
    BACKUP_HORAS                horas de Colombia, por comas (def 08:00,19:00)
    BACKUP_DIAS                 dias que se guardan en Dropbox (def 7)
    DROPBOX_BACKUP_APP_KEY      app key de la app de Dropbox del backup
    DROPBOX_BACKUP_APP_SECRET   secreto de esa app
    DROPBOX_BACKUP_REFRESH_TOKEN  token de larga duracion

No imprime credenciales: ni el refresh token ni la contrasena del admin salen
al registro, solo la clase del error.
"""

import datetime
import json
import os
import re
import time

import dropbox_subida
import exportar

SLEEP_SEGUNDOS = 600                            # despertar cada 10 minutos
COLOMBIA_OFFSET = datetime.timedelta(hours=-5)  # UTC-5 fijo, sin tzdata
VENTANA = datetime.timedelta(hours=1)           # margen de cada hora de copia
HORAS_DEFECTO = "08:00,19:00"
DIAS_DEFECTO = 7
DIA_DEFECTO = "/backups"
ESTADO_DEFECTO = "/state"
RAIZ_REMOTA = "/backups"
EXTENSIONES = (".eml", ".json")

# Un nombre de carpeta de dia, y solo eso: ni subrayados, ni sufijos, ni horas.
NOMBRE_DIA = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")


def log(msg):
    """Una linea al registro, sin buffering: el contenedor la ve al momento."""
    print(msg, flush=True)


# --- funciones puras --------------------------------------------------------

def colombia_de(instante):
    """Hora de Colombia a partir de un instante UTC *naive* (UTC-5 fijo)."""
    return instante + COLOMBIA_OFFSET


def colombia_now():
    """Hora de Colombia (UTC-5) sin tzdata: UTC naive menos cinco horas."""
    return colombia_de(datetime.datetime.now(datetime.timezone.utc)
                       .replace(tzinfo=None))


def nombre_dia(dia):
    """Carpeta del dia, YYYY-MM-DD.

    Se valida aqui: una fecha con otro formato crearia una carpeta distinta
    cada dia y el incremental dejaria de encontrarse.
    """
    if isinstance(dia, datetime.date):
        return dia.isoformat()
    texto = str(dia if dia is not None else "").strip()
    try:
        return datetime.date.fromisoformat(texto).isoformat()
    except ValueError:
        raise ValueError("el dia no es una fecha YYYY-MM-DD: %r" % dia)


def ruta_remota(raiz, relativa):
    """Ruta de Dropbox a partir de la raiz remota y la ruta relativa local.

    Se normaliza a barras y a una sola barra inicial. Un `..` en la relativa se
    rechaza: la copia nunca puede escribir fuera de su carpeta.
    """
    partes = [p for p in str(raiz or "").split("/") if p]
    relativa = str(relativa or "")
    if ".." in [p for p in relativa.replace("\\", "/").split("/")]:
        raise ValueError("la ruta relativa se sale de la copia: %r" % relativa)
    rel = [p for p in relativa.replace("\\", "/").split("/") if p and p != "."]
    if not rel:
        raise ValueError("falta la ruta relativa del fichero")
    return "/" + "/".join(partes + rel)


def es_copia(ruta):
    """Solo el correo crudo y las fichas JSON viajan al backup."""
    texto = str(ruta or "")
    if not texto or texto.endswith("/"):
        return False
    nombre = texto.rsplit("/", 1)[-1]
    if nombre.startswith("."):
        return False
    return nombre.lower().endswith(EXTENSIONES)


def pendientes(relativas, subidos):
    """Las rutas que hay que subir: copia valida y que no este en el registro."""
    subidos = subidos or {}
    vistos = set()
    nuevos = []
    for ruta in relativas:
        if not es_copia(ruta) or ruta in subidos or ruta in vistos:
            continue
        vistos.add(ruta)
        nuevos.append(ruta)
    return sorted(nuevos)


def sobrantes(relativas, subidos):
    """Lo que ya esta en Dropbox y sigue en disco: solo hay que borrarlo.

    Pasa si el proceso se corta entre guardar el registro y borrar el original.
    """
    subidos = subidos or {}
    return sorted({r for r in relativas if es_copia(r) and r in subidos})


def parse_horas(raw):
    """Horas de Colombia de las copias, ordenadas y sin repetir.

    `BACKUP_HORAS` llega separada por comas. Se descarta lo que no sea `HH:MM`
    en vez de tumbar el servicio; si nada vale, quedan las 08:00 y las 19:00,
    que son las horas pedidas.
    """
    texto = str(raw if raw is not None else "").strip() or HORAS_DEFECTO
    horas = []
    for trozo in texto.split(","):
        trozo = trozo.strip()
        if not trozo:
            continue
        try:
            partes, minutos = trozo.split(":")
            hora = datetime.time(int(partes), int(minutos))
        except (TypeError, ValueError):
            continue
        if hora not in horas:
            horas.append(hora)
    if not horas:
        return (datetime.time(8, 0), datetime.time(19, 0))
    return tuple(sorted(horas))


def clave_hora(dia, hora):
    """Marca de la copia hecha: dia y hora, para no repetirla el mismo dia."""
    return "%s %02d:%02d" % (dia.isoformat(), hora.hour, hora.minute)


def horas_debidas(ahora, horas, hechas=()):
    """Claves de las horas que tocan en este despertar, dentro de su hora.

    La ventana es de una hora a partir de la hora exacta: el proceso despierta
    cada 10 minutos, asi que un despertar cae dentro aunque el anterior se
    retrasara. Pasada la hora, ya no se corre: si el servicio estaba caido, esa
    copia se pierde y vale la proxima; al levantar no se copia nada.
    """
    hechas = set(hechas or ())
    salida = []
    for hora in horas:
        inicio = datetime.datetime.combine(ahora.date(), hora)
        if ahora < inicio or ahora - inicio >= VENTANA:
            continue
        clave = clave_hora(ahora.date(), hora)
        if clave in hechas:
            continue
        salida.append(clave)
    return salida


def parse_dias(raw):
    """Dias de retencion en Dropbox. Un valor raro cae en los 7 pedidos."""
    try:
        dias = int(str(raw if raw is not None else "").strip())
    except (TypeError, ValueError):
        return DIAS_DEFECTO
    return dias if dias >= 1 else DIAS_DEFECTO


def corte_retencion(hoy, dias=DIAS_DEFECTO):
    """Primera fecha que se conserva: hoy y los `dias`-1 anteriores.

    Con 7 dias quedan exactamente 7 carpetas (hoy-6 .. hoy); la de hoy-7 se
    borra. Se calcula asi, y no como "hoy menos dias", porque esa cuenta deja 8.
    """
    dias = max(1, int(dias))
    return hoy - datetime.timedelta(days=dias - 1)


def fechas_a_borrar(nombres, hoy, dias=DIAS_DEFECTO):
    """Carpetas de dia (`YYYY-MM-DD`) anteriores a hoy menos `dias`.

    Solo se mira el nombre: lo que no sea exactamente una fecha ISO valida se
    deja quieto, porque en `/backups` puede haber carpetas que no son nuestras y
    borrar es lo unico que no se puede deshacer.
    """
    corte = corte_retencion(hoy, dias)
    fuera = set()
    for nombre in nombres or ():
        texto = str(nombre if nombre is not None else "").strip()
        if not NOMBRE_DIA.match(texto):
            continue
        try:
            dia = datetime.date.fromisoformat(texto)
        except ValueError:
            continue
        if dia < corte:
            fuera.add(texto)
    return sorted(fuera)


def entorno_exportar(entorno, dia):
    """Lo que necesita `exportar.config`, con la carpeta del dia ya fijada."""
    fuente = os.environ if entorno is None else entorno
    return {
        "STALWART_ADMIN": fuente.get("STALWART_ADMIN") or "",
        "STALWART_URL": fuente.get("STALWART_URL") or "http://stalwart:8080",
        "BACKUP_DIR": fuente.get("BACKUP_DIR") or DIA_DEFECTO,
        "BACKUP_FECHA": nombre_dia(dia),
    }


# --- disco ------------------------------------------------------------------

def recorrer(raiz):
    """Rutas relativas (barra normal) de todos los ficheros, en orden."""
    encontrados = []
    for actual, carpetas, ficheros in os.walk(raiz):
        carpetas[:] = sorted(c for c in carpetas if not c.startswith("."))
        for nombre in ficheros:
            if nombre.startswith("."):
                continue
            completo = os.path.join(actual, nombre)
            relativa = os.path.relpath(completo, raiz)
            encontrados.append(relativa.replace(os.sep, "/"))
    return sorted(encontrados)


def borrar_local(raiz, relativa):
    """Borra el original y poda las carpetas que quedan vacias.

    Si la ruta apunta fuera de la raiz no se borra nada: es una copia, no una
    herramienta de limpieza general.
    """
    raiz = os.path.abspath(raiz)
    completo = os.path.abspath(os.path.join(raiz, str(relativa or "")))
    if not completo.startswith(raiz + os.sep):
        return
    try:
        os.unlink(completo)
    except FileNotFoundError:
        return
    carpeta = os.path.dirname(completo)
    while carpeta.startswith(raiz + os.sep):
        try:
            os.rmdir(carpeta)
        except OSError:
            # Queda algo dentro (o no esta vacia): se para de podar.
            return
        carpeta = os.path.dirname(carpeta)


def state_path(nombre):
    return os.path.join(os.environ.get("BACKUP_STATE_DIR") or ESTADO_DEFECTO,
                        nombre)


def leer_subidos():
    """Rutas relativas que ya estan en Dropbox, con su ficha."""
    try:
        with open(state_path("subido.json")) as fh:
            datos = json.load(fh)
    except (OSError, ValueError):
        return {}
    subidos = datos.get("subidos") if isinstance(datos, dict) else None
    return subidos if isinstance(subidos, dict) else {}


def guardar_subidos(subidos):
    """Escribe el registro de forma atomica: un corte no lo deja a medias."""
    ruta = state_path("subido.json")
    try:
        os.makedirs(os.path.dirname(ruta), exist_ok=True)
        temporal = ruta + ".tmp"
        with open(temporal, "w") as fh:
            json.dump({"actualizado": ahora_utc(), "subidos": subidos}, fh,
                      indent=1, sort_keys=True)
        os.replace(temporal, ruta)
    except OSError as exc:
        log("mailbackup: no se pudo guardar subido.json: %s" % exc)


def leer_hechas():
    """Claves de las copias ya hechas, en el orden en que se hicieron."""
    try:
        with open(state_path("hechas.json")) as fh:
            datos = json.load(fh)
    except (OSError, ValueError):
        return []
    if not isinstance(datos, list):
        return []
    return [str(clave) for clave in datos if clave]


def guardar_hechas(claves):
    """Guarda lo hecho de forma atomica y recorta la lista a lo reciente."""
    ruta = state_path("hechas.json")
    try:
        os.makedirs(os.path.dirname(ruta), exist_ok=True)
        temporal = ruta + ".tmp"
        with open(temporal, "w") as fh:
            json.dump(sorted(set(claves))[-40:], fh, indent=1)
        os.replace(temporal, ruta)
    except OSError as exc:
        log("mailbackup: no se pudo guardar hechas.json: %s" % exc)


def latido():
    try:
        ruta = state_path("mailbackup.heartbeat")
        os.makedirs(os.path.dirname(ruta), exist_ok=True)
        with open(ruta, "w") as fh:
            fh.write(ahora_utc() + "\n")
    except OSError as exc:
        log("mailbackup: no se pudo escribir el latido: %s" % exc)


def ahora_utc():
    return datetime.datetime.now(datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")


# --- ciclo ------------------------------------------------------------------

def exportar_dia(dia):
    """Deja en disco la copia del dia. Devuelve False si la exportacion fallo."""
    try:
        exportar.CFG.clear()
        exportar.CFG.update(exportar.config(entorno_exportar(os.environ, dia)))
        exportar.exportar()
    except Exception as exc:
        log("mailbackup: exportacion fallida %s: %s"
            % (exc.__class__.__name__, exc))
        return False
    return True


def subir_nuevos(raiz):
    """Sube a Dropbox lo nuevo y borra el original. (subidos, borrados, fallos).

    Orden a proposito: primero se sube, despues se guarda el registro y solo
    entonces se borra. Un corte antes de guardar deja el fichero en disco y el
    reintento lo reescribe en la misma ruta (`overwrite`), sin duplicar; un
    corte entre guardar y borrar lo recoge `sobrantes` en el ciclo siguiente.
    """
    subidos = leer_subidos()
    todas = recorrer(raiz)
    # Si alguien apunta el estado dentro de /backups, su propio subido.json se
    # subiria y se borraria en cada ciclo. Aqui se ignora.
    estado = os.path.abspath(state_path(""))
    todas = [r for r in todas
             if not os.path.abspath(os.path.join(raiz, r)).startswith(
                 estado + os.sep)]
    ya_arriba = sobrantes(todas, subidos)
    nuevos = pendientes(todas, subidos)

    hechos = 0
    fallos = 0
    if nuevos:
        try:
            cliente = dropbox_subida.desde_entorno()
        except dropbox_subida.ErrorCredenciales as exc:
            log("mailbackup: sin credenciales de Dropbox (%s); %d ficheros se "
                "quedan en disco" % (exc, len(nuevos)))
            return 0, 0, 0

        carpetas = set()
        for relativa in nuevos:
            try:
                destino = ruta_remota(RAIZ_REMOTA, relativa)
                padre = destino.rsplit("/", 1)[0]
                if padre not in carpetas:
                    cliente.asegurar_carpeta(padre)
                    carpetas.add(padre)
                with open(os.path.join(raiz, relativa), "rb") as fh:
                    datos = fh.read()
                cliente.subir(destino, datos)
            except Exception as exc:
                fallos += 1
                log("mailbackup: fichero=%s sin subir: %s: %s"
                    % (relativa, exc.__class__.__name__, exc))
                continue
            subidos[relativa] = {"remoto": destino, "bytes": len(datos),
                                 "subido": ahora_utc()}
            hechos += 1
        guardar_subidos(subidos)

    # Solo se borra lo que consta en el registro, nunca lo que fallo.
    borrados = 0
    for relativa in sorted(set(nuevos) | set(ya_arriba)):
        if relativa not in subidos:
            continue
        borrar_local(raiz, relativa)
        borrados += 1
    log("mailbackup: subidos=%d borrados=%d fallos=%d"
        % (hechos, borrados, fallos))
    return hechos, borrados, fallos


def purgar(hoy, dias):
    """Borra en Dropbox las carpetas de dia anteriores a hoy menos `dias`.

    Se listan las carpetas que hay de verdad en `/backups` en vez de suponerlas:
    en local ya no quedan, porque cada fichero se borra al subirlo. Sin
    credenciales, o si no se puede listar, no se borra nada: la copia manda
    sobre la limpieza.
    """
    try:
        cliente = dropbox_subida.desde_entorno()
    except dropbox_subida.ErrorCredenciales as exc:
        log("mailbackup: sin credenciales de Dropbox (%s); no se purga" % exc)
        return 0
    try:
        nombres = cliente.listar(RAIZ_REMOTA)
    except Exception as exc:
        log("mailbackup: no se pudo listar %s: %s: %s"
            % (RAIZ_REMOTA, exc.__class__.__name__, exc))
        return 0
    borradas = 0
    for nombre in fechas_a_borrar(nombres, hoy, dias):
        try:
            cliente.borrar(RAIZ_REMOTA + "/" + nombre)
        except Exception as exc:
            log("mailbackup: carpeta=%s sin borrar: %s: %s"
                % (nombre, exc.__class__.__name__, exc))
            continue
        borradas += 1
        log("mailbackup: borrada la carpeta /backups/%s (retencion %d dias)"
            % (nombre, dias))
    return borradas


def ciclo():
    """Exporta el dia, sube lo nuevo y purga Dropbox. True si exporto bien."""
    hoy = colombia_now().date()
    dia = nombre_dia(hoy)
    raiz = os.environ.get("BACKUP_DIR") or DIA_DEFECTO
    log("mailbackup: copia del dia %s" % dia)
    ok = exportar_dia(dia)
    subidos, borrados, fallos = subir_nuevos(raiz)
    purgadas = purgar(hoy, parse_dias(os.environ.get("BACKUP_DIAS")))
    log("MAILBACKUP_SUBIDA=export=%s subidos=%d borrados=%d fallos=%d "
        "purgadas=%d" % ("ok" if ok else "error", subidos, borrados, fallos,
                         purgadas))
    return ok


def wake():
    """Un despertar: trabaja si toca la hora, y latido siempre."""
    ahora = colombia_now()
    debidas = horas_debidas(ahora, parse_horas(os.environ.get("BACKUP_HORAS")),
                            leer_hechas())
    if debidas:
        log("mailbackup: arranque %sZ (Colombia %s -05)"
            % ((ahora - COLOMBIA_OFFSET).strftime("%Y-%m-%dT%H:%M:%S"),
               ahora.strftime("%Y-%m-%d %H:%M")))
        try:
            if ciclo():
                guardar_hechas(leer_hechas() + debidas)
        except Exception as exc:
            # Sin marcar la hora: se reintenta en el siguiente despertar, que
            # cae dentro de la misma ventana de una hora.
            log("mailbackup: ciclo fallido %s: %s"
                % (exc.__class__.__name__, exc))
    latido()


def main():
    while True:
        try:
            wake()
        except Exception as exc:
            log("mailbackup: despertar fallido %s: %s"
                % (exc.__class__.__name__, exc))
        time.sleep(SLEEP_SEGUNDOS)


if __name__ == "__main__":
    main()

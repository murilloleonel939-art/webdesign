#!/usr/bin/env python3
"""Copia de seguridad del correo a Backblaze B2, como servicio del stack.

Un fichero por cuenta: el exportador (`exportar.py`) baja el buzon COMPLETO por
JMAP con la credencial de administrador y devuelve UN `.tar.gz` en memoria, con
los `.eml` y las fichas (cuenta, contactos, dominio y spam) dentro. Aqui se sube
tal cual:

    B2: backups/<dia>/<buzon>.tar.gz

Nada se escribe en disco: no hay arbol que subir ni que vaciar. Si al empezar un
ciclo queda algo en `/backups` (de la version anterior, o de un contenedor
viejo), se borra: ese volumen ya no se usa.

Horario: dos copias al dia, a las `BACKUP_HORAS` de Colombia (08:00 y 19:00 por
defecto, separadas por comas). **No se arranca una copia al levantar el
servicio**: el primer ciclo es la proxima hora que toque. El proceso despierta
cada 10 minutos y escribe el latido en /state/mailbackup.heartbeat en cada
despertar, para que el healthcheck no se queje aunque solo trabaje a esas horas.
Colombia es UTC-5 fijo y sin horario de verano: la hora local se calcula con el
desfase, sin tzdata, que no esta en la imagen alpine.

Retencion: solo en B2, `BACKUP_DIAS` dias (7 por defecto). En cada ciclo,
despues de subir, se borran los ficheros de los dias `backups/<YYYY-MM-DD>/`
anteriores a hoy menos esos dias. El nombre se parsea: lo que no sea una fecha
`YYYY-MM-DD` valida no se toca, para no borrar nada ajeno.

Un fallo no tumba el bucle: si falla un buzon se anota y los demas siguen; si
faltan credenciales no se marca la hora y se reintenta en el siguiente
despertar, que cae dentro de la misma ventana.

Variables:
    STALWART_ADMIN              usuario:contrasena del administrador (JMAP)
    STALWART_URL                base de la API (def http://stalwart:8080)
    BACKUP_HORAS                horas de Colombia, por comas (def 08:00,19:00)
    BACKUP_DIAS                 dias que se guardan en B2 (def 7)
    BACKUP_DIR                  carpeta que ya no se usa; solo se limpia
                                (def /backups)
    B2_BACKUP_KEY_ID            key id de la app-key del backup
    B2_BACKUP_APP_KEY           app-key de esa clave
    B2_BUCKET                   bucket, solo si la clave no esta restringida

No imprime credenciales: ni la app-key ni la contrasena del admin salen al
registro, solo la clase del error.
"""

import datetime
import json
import os
import re
import shutil
import time

import b2_subida
import exportar

SLEEP_SEGUNDOS = 600                            # despertar cada 10 minutos
COLOMBIA_OFFSET = datetime.timedelta(hours=-5)  # UTC-5 fijo, sin tzdata
VENTANA = datetime.timedelta(hours=1)           # margen de cada hora de copia
HORAS_DEFECTO = "08:00,19:00"
DIAS_DEFECTO = 7
DIA_DEFECTO = "/backups"
ESTADO_DEFECTO = "/state"
RAIZ_REMOTA = "backups"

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
    cada dia y la retencion dejaria de encontrarlas.
    """
    if isinstance(dia, datetime.date):
        return dia.isoformat()
    texto = str(dia if dia is not None else "").strip()
    try:
        return datetime.date.fromisoformat(texto).isoformat()
    except ValueError:
        raise ValueError("el dia no es una fecha YYYY-MM-DD: %r" % dia)


def ruta_remota(raiz, dia, archivo):
    """Ruta en B2 del archivo de una cuenta: `raiz/dia/archivo`.

    En B2 no hay carpetas: esto es el prefijo del nombre. Se normaliza a una
    sola barra y sin barra inicial, que B2 no admite. Un `..` se rechaza: la
    copia nunca puede escribir fuera de su prefijo.
    """
    partes = [p for p in str(raiz or "").split("/") if p and p != "."]
    if not partes or ".." in partes:
        raise ValueError("falta la raiz remota o se sale de ella: %r" % raiz)
    nombre = str(archivo or "").strip()
    piezas = [p for p in nombre.replace("\\", "/").split("/") if p and p != "."]
    if not piezas or any(p == ".." for p in piezas):
        raise ValueError("el nombre del archivo se sale de la copia: %r"
                         % archivo)
    return "/".join(partes + [nombre_dia(dia)] + piezas)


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
    """Dias de retencion en B2. Un valor raro cae en los 7 pedidos."""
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
    deja quieto, porque en el bucket puede haber prefijos que no son nuestros y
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


# --- disco (solo para limpiar) ---------------------------------------------

def state_path(nombre):
    return os.path.join(os.environ.get("BACKUP_STATE_DIR") or ESTADO_DEFECTO,
                        nombre)


def limpiar_restos(raiz):
    """Vacia `/backups`: la copia ya no deja nada en disco.

    Borra el CONTENIDO, nunca la raiz. Se niega a tocar nada si la ruta no es
    absoluta, si es `/` o si contiene el directorio de estado: una ruta relativa
    se resuelve contra el directorio de trabajo y aqui borrar de mas no se puede
    deshacer. Devuelve cuantas entradas se borraron.
    """
    texto = str(raiz if raiz is not None else "").strip()
    if not texto or not os.path.isabs(texto):
        return 0
    ruta = os.path.abspath(texto)
    if ruta == os.sep:
        return 0
    estado = os.path.abspath(state_path(""))
    if ruta == estado or ruta.startswith(estado + os.sep) \
            or estado.startswith(ruta + os.sep):
        return 0
    try:
        entradas = sorted(os.listdir(ruta))
    except FileNotFoundError:
        return 0
    except OSError as exc:
        log("mailbackup: no se pudo mirar %s: %s" % (ruta, exc))
        return 0
    borrados = 0
    for entrada in entradas:
        completo = os.path.join(ruta, entrada)
        try:
            if os.path.isdir(completo) and not os.path.islink(completo):
                shutil.rmtree(completo)
            else:
                os.unlink(completo)
        except OSError as exc:
            log("mailbackup: resto=%s sin borrar: %s" % (entrada, exc))
            continue
        borrados += 1
    return borrados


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

def copiar_dia(dia, cliente):
    """Un archivo por cuenta, subido a B2. (subidos, fallos).

    Cada cuenta se empaqueta y se sube por separado: un buzon que falle no deja
    sin copia a los demas, y su archivo se suelta en cuanto esta arriba.
    """
    contexto = exportar.contexto_dia(dia)
    subidos = 0
    fallos = 0
    for cuenta in contexto.get("cuentas") or []:
        try:
            archivo = exportar.archivo_de_cuenta(cuenta, contexto)
            remoto = ruta_remota(RAIZ_REMOTA, dia, archivo["archivo"])
            cliente.subir(remoto, archivo["datos"])
        except Exception as exc:
            fallos += 1
            log("mailbackup: buzon=%s sin copia: %s: %s"
                % ((cuenta or {}).get("correo"), exc.__class__.__name__, exc))
            continue
        subidos += 1
        log("mailbackup: buzon=%s subido=%s bytes=%d"
            % (cuenta["correo"], remoto, archivo["bytes"]))
    return subidos, fallos


def _fecha_de_dia(nombre):
    """Fecha valida de un nombre de carpeta de dia, o None."""
    texto = str(nombre if nombre is not None else "").strip()
    if not NOMBRE_DIA.match(texto):
        return None
    try:
        return datetime.date.fromisoformat(texto)
    except ValueError:
        return None


def _clave_version(version):
    """Orden de versiones: mas reciente primero, con el id como desempate."""
    try:
        sello = int((version or {}).get("uploadTimestamp") or 0)
    except (TypeError, ValueError):
        sello = 0
    return (sello, str((version or {}).get("id") or ""))


def purgar(cliente, hoy, dias):
    """Borra en B2 por retencion, version a version.

    Fuera de retencion se borran TODAS las versiones de cada fichero del dia;
    en los dias retenidos se conserva solo la version mas reciente de cada
    nombre y se borran las antiguas. Solo se toca `backups/YYYY-MM-DD/` con una
    fecha valida. Un fallo al listar o al borrar se anota y no corta el resto:
    la copia manda sobre la limpieza.
    """
    try:
        prefijos = cliente.carpetas(RAIZ_REMOTA + "/")
    except Exception as exc:
        log("mailbackup: no se pudo listar %s: %s: %s"
            % (RAIZ_REMOTA, exc.__class__.__name__, exc))
        return 0
    corte = corte_retencion(hoy, dias)
    dias_validos = {}
    for prefijo in prefijos or []:
        texto = str(prefijo or "").strip()
        if not texto.startswith(RAIZ_REMOTA + "/"):
            continue
        nombre = texto[len(RAIZ_REMOTA) + 1:].rstrip("/")
        if not nombre or "/" in nombre:
            continue
        dia = _fecha_de_dia(nombre)
        if dia is not None:
            dias_validos[nombre] = dia
    borradas = 0
    for nombre in sorted(dias_validos):
        dia = dias_validos[nombre]
        prefijo = "%s/%s/" % (RAIZ_REMOTA, nombre)
        try:
            versiones = cliente.listar_versiones(prefijo)
        except Exception as exc:
            log("mailbackup: no se pudo listar %s: %s: %s"
                % (prefijo, exc.__class__.__name__, exc))
            continue
        por_fichero = {}
        for version in versiones or []:
            fichero = version or {}
            ruta = str(fichero.get("nombre") or "")
            if not ruta.startswith(prefijo):
                continue
            resto = ruta[len(prefijo):]
            if not resto or ".." in resto.split("/"):
                continue
            por_fichero.setdefault(ruta, []).append(fichero)
        if dia < corte:
            for ruta in sorted(por_fichero):
                for version in por_fichero[ruta]:
                    try:
                        cliente.borrar(ruta, version.get("id"))
                    except Exception as exc:
                        log("mailbackup: fichero=%s sin borrar: %s: %s"
                            % (ruta, exc.__class__.__name__, exc))
            borradas += 1
            log("mailbackup: borrada la carpeta %s (retencion %d dias)"
                % (prefijo, dias))
            continue
        for ruta in sorted(por_fichero):
            antiguas = sorted(por_fichero[ruta], key=_clave_version,
                              reverse=True)[1:]
            for version in antiguas:
                try:
                    cliente.borrar(ruta, version.get("id"))
                except Exception as exc:
                    log("mailbackup: fichero=%s sin borrar: %s: %s"
                        % (ruta, exc.__class__.__name__, exc))
    return borradas


def ciclo():
    """Borra restos en disco, sube el dia a B2 y purga. False si no se pudo."""
    hoy = colombia_now().date()
    dia = nombre_dia(hoy)
    log("mailbackup: copia del dia %s" % dia)
    restos = limpiar_restos(os.environ.get("BACKUP_DIR") or DIA_DEFECTO)
    if restos:
        log("mailbackup: borrados %d restos en /backups" % restos)
    try:
        cliente = b2_subida.desde_entorno()
    except b2_subida.ErrorCredenciales as exc:
        # Sin credenciales no se marca la hora: se reintenta en el siguiente
        # despertar, dentro de la misma ventana.
        log("mailbackup: sin credenciales de B2 (%s); no se copia" % exc)
        return False
    subidos, fallos = copiar_dia(dia, cliente)
    purgadas = purgar(cliente, hoy, parse_dias(os.environ.get("BACKUP_DIAS")))
    log("MAILBACKUP_SUBIDA=cuentas=%d fallos=%d purgadas=%d"
        % (subidos, fallos, purgadas))
    return True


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

"""Vacia la carpeta de spam de todos los buzones de Stalwart, por JMAP.

Una vez al dia, a la hora configurada en Colombia, entra con la credencial de
administrador y, por cada cuenta que devuelve `x:Account/get`, localiza el
buzon con role "junk" (`Mailbox/get`), pide los correos anteriores a
JANITOR_RETENTION_DAYS (`Email/query`, `before` dentro de `filter`) y los
destruye en lotes de 100 (`Email/set` con `destroy`).

Horario: el proceso despierta cada 10 minutos y escribe el latido en cada
despertar, para que el healthcheck no se queje aunque solo trabaje una vez al
dia. La purga solo ocurre si ya pasaron las JANITOR_RUN_AT (03:00 por defecto)
de ese dia en Colombia, y dentro de la hora siguiente: asi un reinicio a media
manana no dispara una purga, y se espera a la madrugada siguiente. La fecha
del ultimo trabajo queda en /state/last_run para no repetirlo el mismo dia.

Zona horaria: Colombia es UTC-5 fijo y no tiene horario de verano, asi que la
hora local se calcula con el desfase COLOMBIA_OFFSET en vez de depender de
tzdata, que no esta en la imagen alpine.

Variables:
    STALWART_ADMIN          usuario:contrasena del administrador (Basic auth)
    STALWART_URL            base de la API (por defecto http://stalwart:8080)
    JANITOR_RETENTION_DAYS  dias de retencion (por defecto 30)
    JANITOR_RUN_AT          hora local de Colombia (por defecto 03:00)
    JANITOR_STATE_DIR       directorio del latido y de last_run (/state)

No hay credenciales por cuenta ni IMAP: el administrador opera sobre el correo
de los demas buzones pasando su `accountId`. El id del buzon va literal en el
filtro; una referencia como "#0" da invalidArguments.

Nunca se imprime la contrasena: si un error del servidor la contiene, se tacha
antes de escribir. Un error en una cuenta no detiene el ciclo ni el proceso; se
anota en stdout y se sigue con la siguiente.

Por cada cuenta y ciclo se escribe exactamente una linea de resumen:

    cuenta=<correo> carpeta=<carpeta> borrados=<n>

y, si la cuenta fallo, una linea previa con la causa:

    cuenta=<correo> error=<Clase>: <detalle>
"""

import base64
import datetime
import json
import os
import time
import urllib.error
import urllib.request

USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"]
PAGE = 500          # correos por pagina al consultar
BATCH = 100         # correos por Email/set al destruir
MAX_PAGES = 1000    # cordura por si el servidor ignora `position`

SLEEP_SECONDS = 600                      # despertar cada 10 minutos
COLOMBIA_OFFSET = datetime.timedelta(hours=-5)   # UTC-5 fijo, sin tzdata
PURGE_WINDOW = datetime.timedelta(hours=1)       # margen tras la hora de purga
DEFAULT_RUN_AT = "03:00"
DEFAULT_STATE_DIR = "/state"


def colombia_now():
    """Hora de Colombia (UTC-5) sin tzdata: UTC naive menos cinco horas."""
    utc = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
    return utc + COLOMBIA_OFFSET


def parse_run_at():
    """Hora local de purga, JANITOR_RUN_AT. Si no vale, las 03:00."""
    raw = os.environ.get("JANITOR_RUN_AT", DEFAULT_RUN_AT) or DEFAULT_RUN_AT
    try:
        horas, minutos = raw.strip().split(":")
        return datetime.time(int(horas), int(minutos))
    except (TypeError, ValueError):
        return datetime.time(3, 0)


def should_purge(now_local, run_at, last_run):
    """Solo en la hora que abre `run_at`, y una vez por dia."""
    inicio = datetime.datetime.combine(now_local.date(), run_at)
    if now_local < inicio:
        return False
    if now_local - inicio >= PURGE_WINDOW:
        return False
    return last_run != now_local.date().isoformat()


def state_path(name):
    return os.path.join(os.environ.get("JANITOR_STATE_DIR", DEFAULT_STATE_DIR),
                        name)


def read_last_run():
    """Fecha ISO del ultimo trabajo, o None."""
    try:
        with open(state_path("last_run")) as fh:
            return fh.read().strip() or None
    except OSError:
        return None


def write_last_run(day):
    try:
        os.makedirs(os.path.dirname(state_path("last_run")), exist_ok=True)
        with open(state_path("last_run"), "w") as fh:
            fh.write(day + "\n")
    except OSError as exc:
        print("janitor: no se pudo guardar last_run: %s" % exc, flush=True)


def admin():
    """(usuario, contrasena) de STALWART_ADMIN, o None si no esta bien puesto.
    Se corta por el primer dos puntos: la contrasena puede llevarlos."""
    raw = os.environ.get("STALWART_ADMIN", "")
    user, sep, password = raw.partition(":")
    if not sep or not user.strip():
        return None
    return user.strip(), password


def base_url():
    return (os.environ.get("STALWART_URL", "") or "http://stalwart:8080").rstrip("/")


def before_date(days):
    """Fecha ISO UTC de hace `days` dias (JMAP usa UTCDate)."""
    day = (datetime.datetime.now(datetime.timezone.utc).date()
           - datetime.timedelta(days=days))
    return "%04d-%02d-%02dT00:00:00Z" % (day.year, day.month, day.day)


def post_json(url, payload, headers, timeout=60):
    body = json.dumps(payload).encode()
    request = urllib.request.Request(url, data=body, headers=headers,
                                     method="POST")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode() or "{}")


def jmap(method, arguments, auth):
    """Una llamada y su resultado. Los `error` del servidor se lanzan."""
    payload = {"using": USING, "methodCalls": [[method, arguments, "c0"]]}
    token = base64.b64encode(("%s:%s" % auth).encode()).decode()
    response = post_json(base_url() + "/jmap/", payload, {
        "Authorization": "Basic " + token,
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    for name, result, _call in response.get("methodResponses") or []:
        if name == "error":
            detalle = (result.get("description") or result.get("type")
                       or "error")
            raise RuntimeError("%s: %s" % (method, detalle))
        if name == method:
            return result
    raise RuntimeError("%s: respuesta sin resultado" % method)


def accounts(auth):
    """[(id, nombre)] de todas las cuentas que el administrador ve."""
    result = jmap("x:Account/get", {}, auth)
    cuentas = []
    for item in result.get("list") or []:
        cuenta_id = item.get("id")
        if cuenta_id is None:
            continue
        nombre = item.get("name") or str(cuenta_id)
        cuentas.append((str(cuenta_id), nombre))
    return cuentas


def junk_mailbox(auth, account_id):
    """(id, nombre) del buzon con role "junk", o (None, None)."""
    result = jmap("Mailbox/get", {"accountId": account_id}, auth)
    for box in result.get("list") or []:
        if str(box.get("role") or "").lower() == "junk":
            return str(box.get("id")), (box.get("name") or "junk")
    return None, None


def email_ids(auth, account_id, mailbox_id, before):
    """Ids de los correos del buzon anteriores a `before`, paginando."""
    ids = []
    position = 0
    for _ in range(MAX_PAGES):
        result = jmap("Email/query", {
            "accountId": account_id,
            "filter": {"inMailbox": mailbox_id, "before": before},
            "position": position,
            "limit": PAGE,
            "calculateTotal": True,
        }, auth)
        pagina = [str(i) for i in result.get("ids") or []]
        ids.extend(pagina)
        position += len(pagina)
        total = result.get("total")
        if not pagina or (total is not None and position >= int(total)):
            break
    return ids


def destroy(auth, account_id, ids):
    """Destruye en lotes de BATCH. Devuelve cuantos acepto el servidor."""
    borrados = 0
    for start in range(0, len(ids), BATCH):
        result = jmap("Email/set", {
            "accountId": account_id,
            "destroy": ids[start:start + BATCH],
        }, auth)
        borrados += len(result.get("destroyed") or [])
    return borrados


def redact(text, secret):
    if secret and secret in text:
        return text.replace(secret, "***")
    return text


def heartbeat():
    try:
        os.makedirs(os.path.dirname(state_path("janitor.heartbeat")),
                    exist_ok=True)
        with open(state_path("janitor.heartbeat"), "w") as fh:
            fh.write(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()) + "\n")
    except OSError as exc:
        print("janitor: no se pudo escribir el latido: %s" % exc, flush=True)


def run_cycle():
    """Una pasada por todas las cuentas. Devuelve False si no se pudo ni
    empezar (sin credencial o sin lista de cuentas), para que el dia no se
    marque como hecho y se reintente en el siguiente despertar."""
    auth = admin()
    if auth is None:
        print("janitor: STALWART_ADMIN no configurado, nada que hacer",
              flush=True)
        return False

    days = int(os.environ.get("JANITOR_RETENTION_DAYS", "30") or 30)
    before = before_date(days)

    try:
        todo = accounts(auth)
    except Exception as exc:
        print("janitor: no se pudieron listar las cuentas: %s"
              % redact("%s: %s" % (exc.__class__.__name__, exc), auth[1]),
              flush=True)
        return False

    if not todo:
        print("janitor: sin cuentas que revisar", flush=True)

    for account_id, nombre in todo:
        carpeta = "-"
        borrados = 0
        try:
            box_id, box_name = junk_mailbox(auth, account_id)
            if box_id is not None:
                carpeta = box_name
                ids = email_ids(auth, account_id, box_id, before)
                if ids:
                    borrados = destroy(auth, account_id, ids)
        except Exception as exc:
            detalle = redact("%s: %s" % (exc.__class__.__name__, exc), auth[1])
            print("cuenta=%s error=%s" % (nombre, detalle), flush=True)
            carpeta, borrados = "-", 0
        print("cuenta=%s carpeta=%s borrados=%d"
              % (nombre, carpeta, borrados), flush=True)
    return True


def main():
    while True:
        try:
            wake()
        except Exception as exc:
            print("janitor: despertar fallido: %s: %s"
                  % (exc.__class__.__name__, exc), flush=True)
        time.sleep(SLEEP_SECONDS)


def wake():
    """Un despertar: purga si toca, y latido siempre."""
    now_local = colombia_now()
    run_at = parse_run_at()
    if should_purge(now_local, run_at, read_last_run()):
        utc = now_local - COLOMBIA_OFFSET
        print("janitor: purga %sZ (Colombia %s -05)"
              % (utc.strftime("%Y-%m-%dT%H:%M:%S"),
                 now_local.strftime("%Y-%m-%d %H:%M")), flush=True)
        try:
            if run_cycle():
                write_last_run(now_local.date().isoformat())
            else:
                print("janitor: purga incompleta, se reintenta", flush=True)
        except Exception as exc:
            # No se marca el dia: se reintenta en el siguiente despertar
            # dentro de la ventana.
            print("janitor: purga fallida: %s: %s"
                  % (exc.__class__.__name__, exc), flush=True)
    heartbeat()


if __name__ == "__main__":
    main()

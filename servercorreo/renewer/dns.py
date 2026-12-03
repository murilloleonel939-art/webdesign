"""Mantiene los registros DNS de cada dominio de correo en su proveedor.

Configuracion: /config/domains.json

    {
      "zottaweb.site":  {"provider": "cloudflare", "token": "cfut_..."},
      "otrodominio.com": {"provider": "cloudflare"}
    }

Si el fichero no existe, se construye con MAIL_DOMAINS (separados por comas) y
el token CF_TOKEN del entorno.

Dos caminos por dominio:

- Con token: aplica en la zona de Cloudflare del cliente los registros MX, SPF,
  DMARC y los DKIM activos de Stalwart. Actualiza lo que exista con valor
  distinto, crea lo que falte y nunca duplica.
- Sin token: no toca nada y escribe la lista que el cliente debe pegar, en
  `/config/records/<dominio>.json`, con nombre, tipo, valor y prioridad.

El token por dominio tiene prioridad sobre CF_TOKEN. Esa es la pieza que
permite que cada cliente traiga su propio token, y lo que un panel futuro
escribira en el volumen de configuracion.
"""

import base64
import json
import os
import time
import urllib.error
import urllib.request

CONFIG = "/config/domains.json"
CONFIG_DIR = "/config"
RECORDS_DIR = "/config/records"
HEARTBEAT = "/state/dns.heartbeat"
DEFAULT_TOKEN = os.environ.get("CF_TOKEN", "")
ADMIN = os.environ.get("STALWART_ADMIN", "")
DEFAULT_MX = os.environ.get("MAIL_HOST", "servercorreo.zottaweb.site")
MAIL_DOMAINS = [d.strip() for d in os.environ.get("MAIL_DOMAINS", "").split(",") if d.strip()]
BASE = "http://stalwart:8080"
INTERVAL = 15 * 60


def jmap(method, arguments):
    body = {"using": ["urn:ietf:params:jmap:core"], "methodCalls": [[method, arguments, "0"]]}
    request = urllib.request.Request(
        BASE + "/jmap/",
        data=json.dumps(body).encode(),
        headers={
            "Authorization": "Basic " + base64.b64encode(ADMIN.encode()).decode(),
            "Content-Type": "application/json",
        },
        method="POST",
    )
    return json.load(urllib.request.urlopen(request, timeout=60))["methodResponses"][0][1]


def cloudflare(token, path, method="GET", body=None):
    request = urllib.request.Request(
        "https://api.cloudflare.com/client/v4/" + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        method=method,
    )
    try:
        return json.load(urllib.request.urlopen(request, timeout=30))
    except urllib.error.HTTPError as error:
        return json.loads(error.read().decode())


def find_zone(token, name):
    parts = name.split(".")
    for index in range(len(parts) - 1):
        candidate = ".".join(parts[index:])
        found = cloudflare(token, "zones?name=" + candidate)
        if found.get("success") and found.get("result"):
            return found["result"][0]["id"], candidate
    return None, None


def load_config():
    if os.path.exists(CONFIG):
        with open(CONFIG, encoding="utf-8") as handle:
            return json.load(handle)
    return {domain: {} for domain in MAIL_DOMAINS}


def required_records(zone, mx, signatures, domain_id):
    records = [
        {
            "name": zone,
            "type": "MX",
            "value": mx,
            "priority": 10,
            "note": "Servidor de correo del dominio",
        },
        {"name": zone, "type": "TXT", "value": "v=spf1 mx -all", "note": "SPF: autoriza a este servidor"},
        {
            "name": "_dmarc." + zone,
            "type": "TXT",
            "value": "v=DMARC1; p=quarantine; rua=mailto:postmaster@" + zone,
            "note": "DMARC: aplica la politica a los correos falsos",
        },
    ]
    for signature in signatures:
        if signature.get("domainId") != domain_id or signature.get("stage") != "active":
            continue
        algorithm = "rsa" if "rsa" in signature["@type"].lower() else "ed25519"
        records.append(
            {
                "name": "%s._domainkey.%s" % (signature["selector"], zone),
                "type": "TXT",
                "value": "v=DKIM1; k=%s; p=%s" % (algorithm, signature["publicKey"]),
                "note": "DKIM %s: firma de los correos salientes" % algorithm,
            }
        )
    return records


def write_pending(domain, records):
    os.makedirs(RECORDS_DIR, exist_ok=True)
    with open(os.path.join(RECORDS_DIR, domain + ".json"), "w", encoding="utf-8") as handle:
        json.dump({"domain": domain, "records": records}, handle, indent=2)
    print("%s: sin token, lista de registros escrita" % domain, flush=True)


def apply_records(token, zone, domain, records):
    for record in records:
        payload = {
            "type": record["type"],
            "name": record["name"],
            "content": record["value"],
            "ttl": 1,
        }
        if record.get("priority"):
            payload["priority"] = record["priority"]
        listing = cloudflare(
            token,
            "zones/%s/dns_records?per_page=200&type=%s&name=%s"
            % (zone, record["type"], record["name"]),
        ).get("result", [])
        if not listing:
            cloudflare(token, "zones/%s/dns_records" % zone, "POST", payload)
            print("%s: creado %s %s" % (domain, record["type"], record["name"]), flush=True)
        elif listing[0]["content"].strip('"') != record["value"]:
            cloudflare(
                token,
                "zones/%s/dns_records/%s" % (zone, listing[0]["id"]),
                "PATCH",
                {k: v for k, v in payload.items() if k != "type"},
            )
            print("%s: actualizado %s %s" % (domain, record["type"], record["name"]), flush=True)


def reconcile():
    config = load_config()
    if not config:
        return
    domains = {item["name"]: item for item in jmap("x:Domain/get", {}).get("list", [])}
    signatures = jmap("x:DkimSignature/get", {}).get("list", [])

    for domain, options in config.items():
        options = options or {}
        mx = options.get("mx") or DEFAULT_MX
        local = domains.get(domain) or {}
        records = required_records(domain, mx, signatures, local.get("id"))

        token = options.get("token") or DEFAULT_TOKEN
        if not token:
            write_pending(domain, records)
            continue

        zone, zone_name = find_zone(token, domain)
        if not zone:
            print("%s: zona no encontrada en Cloudflare" % domain, flush=True)
            write_pending(domain, records)
            continue
        if zone_name != domain:
            records = required_records(zone_name, mx, signatures, local.get("id"))
        apply_records(token, zone, domain, records)


while True:
    try:
        reconcile()
    except Exception as error:
        print("error dns: %s %s" % (type(error).__name__, error), flush=True)
    with open(HEARTBEAT, "w", encoding="utf-8") as handle:
        handle.write(str(int(time.time())))
    time.sleep(INTERVAL)

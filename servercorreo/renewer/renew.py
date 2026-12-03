"""Renueva el certificado de correo y lo publica en Stalwart por su API.

Bucle infinito: certbot con reto DNS-01 de Cloudflare, y si el certificado
cambia de huella, se importa en Stalwart como certificado por defecto y se
recargan los listeners de TLS.

Variables: CF_TOKEN, ACME_EMAIL, MAIL_HOST, STALWART_ADMIN (usuario:secreto).
"""

import base64
import hashlib
import json
import os
import subprocess
import time
import urllib.request

MAIL_HOST = os.environ.get("MAIL_HOST", "servercorreo.zottaweb.site")
ACME_EMAIL = os.environ.get("ACME_EMAIL", "postmaster@zottaweb.site")
CF_TOKEN = os.environ.get("CF_TOKEN", "")
ADMIN = os.environ.get("STALWART_ADMIN", "")

BASE = "http://stalwart:8080"
LIVE = "/etc/letsencrypt/live/" + MAIL_HOST
STATE = "/state/hash"
CHECK_EVERY = 12 * 60 * 60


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
    return json.load(urllib.request.urlopen(request, timeout=90))["methodResponses"][0][1]


def renew():
    with open("/run/cf.ini", "w", encoding="utf-8") as handle:
        handle.write("dns_cloudflare_api_token = %s\n" % CF_TOKEN)
    os.chmod("/run/cf.ini", 0o600)
    subprocess.run(
        [
            "certbot", "certonly",
            "--dns-cloudflare",
            "--dns-cloudflare-credentials", "/run/cf.ini",
            "--dns-cloudflare-propagation-seconds", "40",
            "-d", MAIL_HOST,
            "--non-interactive", "--agree-tos",
            "-m", ACME_EMAIL,
            "--keep-until-expiring",
            "--config-dir", "/etc/letsencrypt",
        ],
        check=False,
    )


def publish():
    with open(LIVE + "/fullchain.pem", encoding="utf-8") as handle:
        certificate = handle.read()
    with open(LIVE + "/privkey.pem", encoding="utf-8") as handle:
        private_key = handle.read()

    previous = [item["id"] for item in jmap("x:Certificate/get", {}).get("list", [])]

    created = jmap(
        "x:Certificate/set",
        {
            "create": {
                "nuevo": {
                    "certificate": {"@type": "Text", "value": certificate},
                    "privateKey": {"@type": "Text", "secret": private_key},
                }
            }
        },
    )
    new_id = (created.get("created") or {}).get("nuevo", {}).get("id")
    if not new_id:
        print("no se pudo crear el certificado: %s" % json.dumps(created)[:300], flush=True)
        return False

    jmap("x:SystemSettings/set", {"update": {"singleton": {"defaultCertificateId": new_id}}})
    jmap("x:Action/set", {"create": {"recarga": {"@type": "ReloadTlsCertificates"}}})

    if previous:
        jmap("x:Certificate/set", {"destroy": previous})

    print("certificado publicado: %s" % new_id, flush=True)
    return True


while True:
    try:
        renew()
        with open(LIVE + "/fullchain.pem", "rb") as handle:
            digest = hashlib.sha256(handle.read()).hexdigest()
        stored = ""
        if os.path.exists(STATE):
            with open(STATE, encoding="utf-8") as handle:
                stored = handle.read().strip()
        if digest != stored and publish():
            with open(STATE, "w", encoding="utf-8") as handle:
                handle.write(digest)
    except Exception as error:  # el bucle no debe morir por un fallo puntual
        print("error: %s %s" % (type(error).__name__, error), flush=True)
    with open("/state/renew.heartbeat", "w", encoding="utf-8") as handle:
        handle.write(str(int(time.time())))
    time.sleep(CHECK_EVERY)

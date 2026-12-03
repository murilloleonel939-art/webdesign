FROM python:3.12-alpine

RUN apk add --no-cache openssl \
 && pip install --no-cache-dir certbot certbot-dns-cloudflare

COPY renew.py /renew.py
COPY dns.py /dns.py

ENTRYPOINT ["python3", "-u", "/renew.py"]

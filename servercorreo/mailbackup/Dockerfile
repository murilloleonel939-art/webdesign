FROM python:3.12-alpine

# Sin dependencias extra: la copia va por JMAP y por la API de Dropbox, las dos
# con urllib de la biblioteca estandar.
COPY exportar.py dropbox_subida.py main.py /app/
WORKDIR /app

ENTRYPOINT ["python3", "-u", "/app/main.py"]

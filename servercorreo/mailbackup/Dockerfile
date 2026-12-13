FROM python:3.12-alpine

# Sin dependencias extra: la copia va por JMAP y por la API de Backblaze B2,
# las dos con urllib de la biblioteca estandar.
COPY exportar.py b2_subida.py main.py restaurar.py /app/
WORKDIR /app

ENTRYPOINT ["python3", "-u", "/app/main.py"]

# Servicio de migracion IMAP -> IMAP. Se levanta a proposito, no arranca con el
# stack: usa el perfil `migrate` de compose para no quedarse corriendo.
FROM python:3.12-alpine

COPY migrate.py /migrate.py

ENTRYPOINT ["python3", "-u", "/migrate.py"]

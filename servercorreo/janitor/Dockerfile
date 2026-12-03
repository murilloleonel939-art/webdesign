FROM python:3.12-alpine

# Sin dependencias extra: imaplib y ssl vienen en la biblioteca estandar.
COPY janitor.py /janitor.py

ENTRYPOINT ["python3", "-u", "/janitor.py"]

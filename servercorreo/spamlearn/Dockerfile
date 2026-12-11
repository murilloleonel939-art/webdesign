FROM python:3.12-alpine

# Sin dependencias extra: urllib, base64 y json vienen en la biblioteca
# estandar. El servicio solo habla JMAP contra Stalwart.
COPY spamlearn.py /spamlearn.py

ENTRYPOINT ["python3", "-u", "/spamlearn.py"]

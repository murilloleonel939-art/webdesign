# API de gestion del correo para la plataforma. NO se publica: vive solo en la
# red interna de Coolify y se llama por nombre (http://correo-api:8000).
FROM python:3.12-slim

RUN pip install --no-cache-dir fastapi "uvicorn[standard]"

COPY app.py /app/app.py
WORKDIR /app

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]

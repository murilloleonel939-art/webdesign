FROM python:3.12-slim

RUN pip install --no-cache-dir fastapi "uvicorn[standard]"

COPY logica.py b2_cliente.py app.py /app/
WORKDIR /app

EXPOSE 80

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "80"]

# El estudio de páginas web.
#
# El contexto de build es la RAÍZ del repo: la imagen necesita el medidor y el
# generador, que son proyectos hermanos. Se construye desde /root/proyectos:
#
#   docker build -f estudio/Dockerfile -t estudio .
#
# No instala dependencias npm: el proyecto usa node:http y las librerías de los
# otros dos proyectos, todas sin paquetes externos.

FROM node:24-bookworm-slim

# Chromium para medir, y las fuentes que las tres estructuras usan. Debian slim no
# trae ninguna de las dos.
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     chromium \
     ca-certificates \
     fonts-liberation \
     fonts-dejavu-core \
     fonts-noto-core \
     fonts-noto-color-emoji \
     libnss3 \
     libatk1.0-0 \
     libatk-bridge2.0-0 \
     libcups2 \
     libdrm2 \
     libxkbcommon0 \
     libxcomposite1 \
     libxdamage1 \
     libxfixes3 \
     libxrandr2 \
     libgbm1 \
     libasound2 \
     libpango-1.0-0 \
     libcairo2 \
     tini \
  && rm -rf /var/lib/apt/lists/*

ENV CHROMIUM_PATH=/usr/bin/chromium \
    NODE_ENV=production \
    PORT=4500 \
    DATA_DIR=/data

COPY calificador/ /app/calificador/
COPY obras/generador/ /app/generador/
COPY estudio/ /app/estudio/

# El replicador es la fuente de las tres propuestas, y sin él la obra sale con
# plantilla. Se copia solo el código, no `tests/` (1,1 MB de fixtures que la
# imagen no usa).
COPY obras/replicador/replicar.mjs obras/replicador/README.md /app/obras/replicador/
COPY obras/replicador/lib/ /app/obras/replicador/lib/

# `replicar.mjs` y `lib/esqueleto.mjs` importan `calificador/lib/cdp.mjs` por ruta
# relativa (`../../` y `../../../`). Para que esa ruta siga siendo
# /app/calificador, el replicador tiene que colgar dos niveles de /app. En
# /app/replicador `config()` lo encuentra pero el import revienta, así que la
# ruta va declarada.
ENV REPLICADOR_DIR=/app/obras/replicador

WORKDIR /app/estudio

# Sin privilegios. /data es el único sitio donde se escribe: sesiones, obras y
# biblioteca de fotos.
RUN groupadd --system --gid 10001 estudio \
  && useradd --system --uid 10001 --gid estudio --home-dir /app estudio \
  && mkdir -p /data/sesiones /data/obras /data/biblioteca /data/mediciones \
  && chown -R estudio:estudio /data /app/estudio \
  && chmod -R a-w /app/calificador /app/generador /app/obras/replicador

USER estudio

EXPOSE 4500

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4500)+'/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/estudio/server.mjs"]

# Calificador web — imagen para Coolify.
#
# Sin dependencias npm: solo Node y Chromium. El contexto de build es la carpeta
# calificador/, así que el Dockerfile vive a su lado.

FROM node:24-bookworm-slim

# Chromium de Debian más las fuentes que necesita para renderizar texto. Sin
# fonts-liberation y fonts-dejavu-core, las metricas de texto salen distintas y
# las medidas de tipografia dejan de valer.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      chromium \
      ca-certificates \
      fonts-liberation \
      fonts-dejavu-core \
      fonts-noto-color-emoji \
      libglib2.0-0 \
      libnss3 \
      libx11-6 \
      libxcomposite1 \
      libxdamage1 \
      libxext6 \
      libxfixes3 \
      libxrandr2 \
      libxkbcommon0 \
      libgbm1 \
      libasound2 \
      libatk1.0-0 \
      libatk-bridge2.0-0 \
      libcups2 \
      libpango-1.0-0 \
      libcairo2 \
      libdrm2 \
 && rm -rf /var/lib/apt/lists/*

# cdp.mjs lee primero CALIFICADOR_CHROME y después CHROMIUM_PATH.
ENV CHROMIUM_PATH=/usr/bin/chromium
ENV NODE_ENV=production
ENV PORT=4500

WORKDIR /app

# Solo lo que el servidor usa. tests/ y skills/ quedan fuera por .dockerignore.
COPY server.mjs calificar.mjs rubrica.json umbrales.md ./
COPY lib ./lib

# Los informes se escriben en disco: el usuario sin privilegios tiene que poder.
RUN mkdir -p /app/informes/calificador \
 && chown -R node:node /app

USER node

EXPOSE 4500

# El servidor cierra Chromium ante SIGTERM; `exec` lo deja como PID 1 del contenedor.
CMD ["node", "server.mjs"]

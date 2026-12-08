# syntax=docker/dockerfile:1

# ---------- etapa 1: compilación ----------
FROM node:24-bookworm AS builder
WORKDIR /app

# Skill Hallmark: clonado en el commit fijado, sin fixtures ni node_modules.
RUN mkdir -p /root/.agents/skills \
 && git clone --quiet https://github.com/nutlope/hallmark /tmp/hallmark \
 && git -C /tmp/hallmark checkout --quiet 04977e15f3dfd6ee4b74c887dac3eb52665d6c92 \
 && cp -a /tmp/hallmark/skills/hallmark /root/.agents/skills/hallmark \
 && rm -rf /root/.agents/skills/hallmark/fixtures /root/.agents/skills/hallmark/scripts/fixtures \
 && rm -rf /tmp/hallmark

# Dependencias del servidor: cambia solo si cambian los manifiestos.
COPY package.json package-lock.json ./
RUN npm ci

# Dependencias del frontend: capa propia para no reinstalar todo al tocar el servidor.
COPY web/package.json web/package-lock.json ./web/
RUN npm --prefix web ci

# Código y compilación: deja dist/ (servidor) y web/dist/ (cliente).
COPY server ./server
COPY web ./web
RUN npm run build

# ---------- etapa 2: ejecución ----------
FROM node:24-bookworm-slim AS runtime

# Chromium y las fuentes que necesita para el tier --render de sloplint.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      chromium \
      fonts-liberation \
      fonts-dejavu-core \
      fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*

# Envoltorio de Chromium: root dentro del contenedor exige --no-sandbox, y los
# contenedores traen solo 64 MB de /dev/shm, así que --disable-dev-shm-usage
# evita que los renders se caigan.
RUN mkdir -p /root/.local/bin \
 && printf '%s\n' '#!/bin/sh' 'exec /usr/bin/chromium --no-sandbox --disable-dev-shm-usage "$@"' > /root/.local/bin/chrome-nosandbox \
 && chmod 0755 /root/.local/bin/chrome-nosandbox

# puppeteer-core global con prefijo fijo: el skill lo resuelve por ruta absoluta.
RUN npm install -g --prefix /root/.npm-global puppeteer-core@26.0.0 \
 && test -d /root/.npm-global/lib/node_modules/puppeteer-core

WORKDIR /app

# Dependencias de producción: solo los manifiestos, nada de devDependencies.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Artefactos compilados: dist/ y web/dist/ están en .gitignore, así que se toman
# del builder y no del contexto de build (Coolify construye desde el repo).
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/web/dist ./web/dist

# Fuentes y datos que el servidor sirve en producción.
COPY templates ./templates
# data/clientes está en .dockerignore, así que la carpeta llega vacía al contexto
# y un COPY sería frágil: el servidor escribe en /data/clientes, creado más abajo.
RUN mkdir -p /app/data
COPY web/public ./web/public

# Skill Hallmark tal como quedó instalado en el builder.
COPY --from=builder /root/.agents/skills/hallmark /root/.agents/skills/hallmark

# Rutas y variables que lee el servidor.
ENV NODE_ENV=production \
    WEBDESIGN_TEMPLATES_DIR=/app/templates \
    WEBDESIGN_DATA_DIR=/data/clientes \
    WEBDESIGN_PUBLIC_DIR=/app/web/public \
    WEBDESIGN_WEB_DIR=/app/web/dist \
    WEBDESIGN_PORT=3000 \
    CHROME_PATH=/root/.local/bin/chrome-nosandbox \
    HALLMARK_PUPPETEER=/root/.npm-global/lib/node_modules/puppeteer-core

# Volumen de clientes: se crea aquí para que Coolify pueda montarlo ya escribible.
RUN mkdir -p /data/clientes

EXPOSE 3000

# Healthcheck con el fetch global de Node 24: la imagen slim no trae curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WEBDESIGN_PORT||3000)+'/health').then(r=>r.ok?r.json():Promise.reject(new Error('HTTP '+r.status))).then(j=>process.exit(j.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node","dist/server/src/index.js"]

# Imagen de `atelier`: app independiente (estudio de diseño por chat). Coolify: base
# directory "/", Dockerfile "/apps/atelier/Dockerfile", puerto 4400.
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @webdesign/atelier... build

# pnpm deploy genera una carpeta autocontenida (sin symlinks al monorepo). `dist` y
# `public` se copian aparte porque `dist` está en .gitignore y el deploy los omite.
FROM build AS bundle
RUN pnpm --filter @webdesign/atelier --prod deploy /out

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=4400
COPY --from=bundle /out ./
COPY --from=build /repo/apps/atelier/dist ./dist
COPY --from=build /repo/apps/atelier/public ./public
# El volumen de `ATELIER_DATA` se monta sobre `/data` y hereda el dueño del
# directorio de la imagen. Sin esto es root:root, `USER node` no puede escribir
# y todo `POST /api/publicar` responde 503 mientras el healthcheck sigue en verde.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4400
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://127.0.0.1:4400/ || exit 1
CMD ["node", "dist/servidor.js"]

# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production TZ=America/Sao_Paulo
RUN apt-get update && apt-get install -y --no-install-recommends clamdscan ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY --from=build --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend/dist ./dist
COPY --from=build --chown=node:node /app/backend/package.json ./package.json
COPY --chown=node:node backend/scripts ./scripts
COPY --chown=node:node backend/schema.json ./schema.json
COPY --chown=node:node frontend /app/frontend
COPY --chown=node:node database /app/database
COPY --chown=node:node deploy/container /app/deploy/container
COPY deploy/clamd-client.conf /etc/clamav/lexmanager-client.conf
RUN mkdir -p /app/backend/arquivos_privados && chown node:node /app/backend/arquivos_privados \
    && chmod 700 /app/backend/arquivos_privados \
    && chmod 755 /app/deploy/container/scan.sh
USER node
EXPOSE 3001
ENTRYPOINT ["node", "/app/deploy/container/entrypoint.mjs"]
CMD ["dist/server.js"]

# Multi-stage production Dockerfile for OmniDocs Studio (with optional LibreOffice Headless for .doc/.odt/.ods/.odp)
FROM node:24-bookworm-slim AS builder
WORKDIR /app

COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/

RUN npm ci --prefix server && npm ci --prefix client

COPY server ./server
COPY client ./client

RUN npm --prefix server run build && npm --prefix client run build

FROM node:24-bookworm-slim AS runtime
ARG INSTALL_LIBREOFFICE=true
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
  && if [ "$INSTALL_LIBREOFFICE" = "true" ]; then \
       apt-get install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress fonts-dejavu-core; \
     fi \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=4000
ENV OMNIDOCS_DB_PATH=/app/data/omnidocs.sqlite
ENV OMNIDOCS_BLOB_DIR=/app/data/blobs
ENV LIBREOFFICE_PATH=/usr/bin/soffice

COPY --from=builder /app/server/package*.json ./server/
COPY --from=builder /app/server/node_modules ./server/node_modules
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/data/blobs
VOLUME ["/app/data"]
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD curl -fsS http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "server/dist/index.js"]

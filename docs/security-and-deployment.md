# Security, RBAC & Self-Hosted Deployment Guide

---

## 1. Security Model

### Password Storage & Session Tokens
- **Passwords**: Salted `scrypt` (64-byte key, 16-byte random salt per user) verified with `crypto.timingSafeEqual`.
- **User JWTs**: Standard RFC 7519 `HS256` tokens (7-day TTL) signed with `OMNIDOCS_JWT_SECRET`.
- **Scoped Embed JWTs**: Short-lived `HS256` tokens (`POST /api/integration/embed-token`) pinned to a single `docId` and `mode` (`view` or `edit`).
- **Integration API Keys (`ods_live_...`)**: Validated on every request against SQLite `api_keys` with per-key scope enforcement (`documents:read`, `documents:write`, `convert`, `builder:run`, `rooms:manage`, `plugins:manage`, `integration:manage`). Revoked keys immediately return `401`.
- **Rate Limiting**: Fixed-window per-client rate limiter across `/api/*` returning standard `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `429 Too Many Requests`.

### Room RBAC Permission Matrix

| Capability | `viewer` | `filler` | `editor` | `admin` |
|---|---|---|---|---|
| Read & Export Documents | ✅ | ✅ | ✅ | ✅ |
| View Version History & Diff | ✅ | ✅ | ✅ | ✅ |
| Watch Real-Time Yjs Edits & Cursors | ✅ | ✅ | ✅ | ✅ |
| Submit Fillable Forms | ❌ (`403`) | ✅ | ✅ | ✅ |
| Create / Edit / Save / Comment / Restore | ❌ (`403`) | ❌ (`403`) | ✅ | ✅ |
| Mail Merge / PDF Split / PDF Seal | ❌ (`403`) | ❌ (`403`) | ✅ | ✅ |
| Delete Documents | ❌ (`403`) | ❌ (`403`) | ❌ (`403`) | ✅ |
| Manage Room Members / Delete Room | ❌ (`403`) | ❌ (`403`) | ❌ (`403`) | ✅ |
| Audit Trail / White-Label Branding / API Keys | ❌ (`403`) | ❌ (`403`) | ❌ (`403`) | ✅ *(Global Admin)* |

### Room Types
- `collaboration` — Shared editing space for teams.
- `public` — Read-only external showcase (`?room=<shareToken>`).
- `form-filling` — Intake hub with isolated guest submission route (`?form=<docId>&guest=1`).
- `vdr` — Virtual Data Room for sensitive deal/legal rooms paired with watermarks & audit trail.
- `custom` — Custom per-member role assignments.

---

## 2. Environment Variables Reference

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | HTTP & WebSocket server listening port |
| `OMNIDOCS_JWT_SECRET` | Auto-generated in `data/.jwt-secret` | **Required in production** — 32+ byte random hex secret for User & Embed JWT signing |
| `OMNIDOCS_DB_PATH` | `./data/omnidocs.sqlite` | Path to SQLite WAL database file |
| `OMNIDOCS_BLOB_DIR` | `./data/blobs` | Local directory for PDF binaries when S3 is not configured |
| `S3_ENDPOINT` | *(unset)* | S3 / MinIO / Cloudflare R2 endpoint URL (e.g. `http://minio:9000`) |
| `S3_BUCKET` | *(unset)* | Target object storage bucket name |
| `S3_REGION` | `us-east-1` | AWS SigV4 signing region |
| `S3_ACCESS_KEY` | *(unset)* | S3 access key ID |
| `S3_SECRET_KEY` | *(unset)* | S3 secret access key |
| `OMNIDOCS_RATE_LIMIT_MAX` | `300` | Max `/api/*` requests per client per window |
| `OMNIDOCS_RATE_LIMIT_WINDOW_MS` | `60000` | Rate limiter window duration in milliseconds |
| `OMNIDOCS_SIGNING_KEY` | Local default | Secret key used to derive PDF digital verification seal certificate fingerprints |
| `LIBREOFFICE_PATH` | Auto-detected (`soffice`) | Optional path to LibreOffice binary for legacy `.doc`/`.odt`/`.ods`/`.odp` import |

---

## 3. Production Deployment (Docker & Reverse Proxy)

### Docker Compose
```bash
# 1. Start OmniDocs Studio with persistent SQLite volume
OMNIDOCS_JWT_SECRET=$(openssl rand -hex 32) docker compose up -d

# 2. Optional: start with MinIO S3-compatible object storage
docker compose --profile s3 up -d
```

### Nginx Reverse Proxy (HTTPS + WebSocket `/ws` + SSE `/api/ai/stream`)
```nginx
server {
    listen 443 ssl http2;
    server_name docs.your-saas.com;

    client_max_body_size 50m;

    # Real-time Yjs CRDT WebSocket
    location /ws {
        proxy_pass http://127.0.0.1:4000/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }

    # AI Agent Server-Sent Events (disable buffering)
    location /api/ai/stream {
        proxy_pass http://127.0.0.1:4000/api/ai/stream;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
    }

    # REST API, SDK & Frontend SPA
    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

---

## 4. Native Desktop Packaging (Electron Builder)

Build native installers with OS file associations (`.docx`, `.xlsx`, `.pptx`, `.pdf`, `.oform`):

```bash
# Build server + client assets first
npm run build

# Install desktop builder deps & package for your OS
npm --prefix desktop install
npm --prefix desktop run dist:win     # Windows NSIS (.exe)
npm --prefix desktop run dist:mac     # macOS (.dmg)
npm --prefix desktop run dist:linux   # Linux (.AppImage)
```

Artifacts are written to `release/`.

---

## 5. Verification & Automated Testing

```bash
# Full TypeScript + Vite production build (with React.lazy code-splitting)
npm run build

# Unit & Integration Tests (10 server tests + 6 client formula tests)
npm test

# Full 7-Pillar + Enterprise End-to-End API Smoke Suite
node server/src/e2e.smoke.mjs

# Browser E2E Suite (Playwright)
npx playwright test
```

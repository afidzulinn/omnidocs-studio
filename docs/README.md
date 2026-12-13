# OmniDocs Studio — Official Documentation

Welcome to the complete developer, integrator, and operations documentation for **OmniDocs Studio v2.2** — a 100% clean-room, self-hosted office suite for **Word (`.docx`)**, **Spreadsheet (`.xlsx`)**, **Presentation (`.pptx`)**, **PDF (`.pdf`)**, and **Fillable Forms (`.oform`)** designed for standalone deployment or direct in-browser embedding inside any SaaS application.

---

## Documentation Map

| Guide | What You'll Find |
|---|---|
| **[Docs API & SaaS Integration](./docs-api-and-embed.md)** | Embed editors inside any SaaS app via `/sdk/omnidocs-api.js`, Signed Embed JWTs, React/Next.js/Laravel/Go integration examples, Save Webhooks & WOPI adapter |
| **[REST API & WebSocket Reference](./rest-api-reference.md)** | Every HTTP endpoint (`/api/*`), request/response schemas, query parameters, Yjs CRDT WebSocket protocol (`/ws`), rate limits & error codes |
| **[Editors & Formats Guide](./editors-and-formats.md)** | Complete format matrix, Word Track Changes/Mail Merge/Compare, **50+ Excel formulas**, Presentation animations/PNG export, PDF AcroForm/Merge/Split/Digital Seal |
| **[Plugins, Document Builder & AI/MCP](./plugins-and-ai-mcp.md)** | Sandboxed `iframe` Plugin SDK (`postMessage` bridge), JSON Document Builder blueprints, AI SSE Streaming, Cross-Document Room RAG & MCP server |
| **[Security, RBAC & Deployment](./security-and-deployment.md)** | JWT/API-Key/RBAC permission matrix, SQLite + S3/MinIO setup, environment variables, Docker Compose, Nginx/Caddy WebSocket proxy & Electron Desktop packaging |
| **[Copy-Paste Feature Kit](../examples/onlyoffice-features/README.md)** | 10 standalone clean-room TypeScript/TSX/YAML modules ready to drop directly into external projects |

---

## High-Level Architecture

```mermaid
flowchart LR
  subgraph SaaS["Your SaaS / Browser Clients"]
    UI["React / Vue / Next.js App\n(<OmniDocsEditor /> iframe)"]
    BE["Your SaaS Backend\n(API Key: ods_live_...)"]
  end

  subgraph OmniDocs["OmniDocs Studio Server (Node.js + Express + WS)"]
    AUTH["Auth / JWT / Embed JWT\nRBAC & Rate Limiter"]
    API["REST API + File Converters\nDOCX / XLSX / PPTX / PDF / Builder"]
    YJS["Yjs CRDT Sync Server\n(WS /ws + Live Cursors)"]
    AI["AI Agents (SSE Stream)\n& Cross-Doc Room RAG"]
  end

  subgraph Storage["Scalable Persistence"]
    DB[("SQLite WAL\n(Users, Rooms, Docs,\nVersions, Audit Logs)")]
    BLOB[("BlobStore\n(Local FS or S3 / MinIO)")]
  end

  BE -->|"Upload / Mint Embed JWT / Export"| AUTH
  UI -->|"Embed ?docId=&token=&mode="| AUTH
  UI <-->|"Binary CRDT & Cursors"| YJS
  AUTH --> API
  AUTH --> AI
  API --> DB
  API --> BLOB
  YJS --> DB
```

---

## Quick Start (5 Minutes)

### Option A — Local Development
```bash
npm install
npm --prefix server install
npm --prefix client install
npm run dev
```
- **Web App**: `http://localhost:5173`
- **API & WebSocket Server**: `http://localhost:4000`
- **Health Check**: `GET http://localhost:4000/api/health`

### Option B — Production Docker (1 Command)
```bash
docker compose up -d
# With bundled MinIO S3 object storage:
docker compose --profile s3 up -d
```

### Default Seeded Demo Accounts (RBAC Testing)

| Role | Email | Password | Permissions |
|---|---|---|---|
| **Admin (Owner)** | `owner@omnidocs.local` | `admin123` | Full workspace, rooms, branding, audit logs, API keys, delete |
| **Editor** | `reviewer@omnidocs.local` | `editor123` | Create, edit, save, comment, restore versions in `room-collab` |
| **Form Filler** | `guest@client.local` | `filler123` | View & submit forms in `room-forms` (cannot edit schema) |
| **Viewer** | `viewer@omnidocs.local` | `viewer123` | Strict read-only & export in `room-collab` and `room-public` |

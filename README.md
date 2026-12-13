<div align="center">

# OmniDocs Studio

### Enterprise Self-Hosted Office Suite & Embeddable SaaS Document Platform

**In-browser collaborative editors for `.docx`, `.xlsx`, `.pptx`, `.pdf`, and Fillable Forms — 100% clean-room, multi-tenant ready, and free of AGPL copyleft restrictions.**

[![Node.js](https://img.shields.io/badge/Node.js-24%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![CRDT](https://img.shields.io/badge/Co--Authoring-Yjs%20CRDT-7C3AED)](#real-time-collaboration--crdt)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](./Dockerfile)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](./LICENSE)

[Documentation](./docs/README.md) · [SaaS Embed Guide](./docs/docs-api-and-embed.md) · [REST API Reference](./docs/rest-api-reference.md) · [Security Policy](./SECURITY.md) · [Mini SaaS Demo](./examples/saas-host-demo/README.md)

</div>

---

## Why OmniDocs Studio?

Modern SaaS teams and self-hosted enterprises need full in-browser document editing (Word, Excel, PowerPoint, PDF, Forms) without leaking sensitive data to third-party clouds or inheriting restrictive **AGPLv3** copyleft obligations.

**OmniDocs Studio** delivers a complete, modular document platform engineered from scratch on permissive open-source foundations:

- **Zero AGPL Lock-In** — 100% clean-room codebase licensed under **MIT**; safe to embed directly inside proprietary commercial SaaS products.
- **Built for Multi-Tenant SaaS** — Native `tenant_id` isolation across documents, rooms, audit logs, and white-label branding, paired with single-document **Scoped Embed JWTs**.
- **True Real-Time CRDT Co-Authoring** — Powered by **Yjs** binary sync over WebSockets (`/ws`) with live multi-user carets, spreadsheet cell highlights, and presentation canvas cursors.
- **Production-Ready Footprint** — Lazy-loaded frontend (**79.8 kB gzipped** initial JS bundle), SQLite WAL persistence, S3/MinIO AWS SigV4 blob storage, and single-command Docker deployment.

---

## Platform Capabilities

| Suite Pillar | Capabilities |
|---|---|
| **Document Editor (`.docx`)** | TipTap rich text, tables, embedded images in `.docx` export, headers/footers, multi-column layout (`1/2/3`), Auto-TOC, footnotes, diagonal watermarks, **Track Changes (Accept/Reject)**, **Document Compare**, **Batch Mail Merge**, export `.docx`/`.pdf`/`.html`/`.md`/`.txt` |
| **Spreadsheet Editor (`.xlsx`)** | Multi-sheet workbook, **50+ Excel formulas** (`VLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`, `SUMIFS`, `COUNTIFS`, `STDEV`, `PMT`, `NPV`, `DATEDIF`, cross-sheet `Sheet2!A1:B5`), Freeze Panes, Merge Cells, Conditional Formatting, Drag-Fill, TSV Paste, Charts, **Pivot Summary**, **Virtualized Grid** |
| **Presentation Editor (`.pptx`)** | Interactive 16:9 canvas, magnetic **Alignment Snap Guides**, Undo/Redo stack, shapes & images, themes, per-element animations, speaker notes, fullscreen Presenter Mode, `.pptx` import (backgrounds, images, shapes), **1080p PNG**, `.pptx` & `.pdf` export |
| **PDF Studio (`.pdf`)** | `pdfjs-dist` canvas renderer, highlights, notes, ink draw, signatures, **permanent redaction**, **Native AcroForm detection & filling**, **Multi-PDF Merge**, **Split/Extract**, Page Reorder, Watermarks, **Cryptographic SHA-256 Digital Verification Seal** |
| **DocSpace, Forms & Enterprise** | Collaboration, Public, Form-Filling, Custom & **Virtual Data Rooms (VDR)**, **Isolated Guest Share & Form Portal**, 4-tier Room RBAC (`admin`/`editor`/`filler`/`viewer`), **White-Label Branding**, **Security Audit Trail**, full **Version History Snapshots + Diff + Restore** |
| **AI Agents, Plugins & Builder** | **SSE Streaming AI Agents** with inline Accept/Reject diff, **Cross-Document Room RAG**, external Ollama/OpenAI support, **Sandboxed `iframe` Plugin SDK** (`sandbox="allow-scripts"`), JSON **Document Builder**, Standalone File Converter (optional LibreOffice headless for `.doc`/`.odt`/`.ods`/`.odp`) |
| **Desktop & SaaS Integration** | `/sdk/omnidocs-api.js`, React `<OmniDocsEditor />`, Scoped Embed JWTs, Webhooks, API Keys (`ods_live_...`), Rate Limiting, Electron Builder installers (`.exe`, `.dmg`, `.AppImage`) |

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Clients["Browser, Desktop & SaaS Embeds"]
    WEB["OmniDocs Web SPA\n(React 19 + Lazy Editors)"]
    SAAS["Host SaaS App\n(<OmniDocsEditor /> + API Key)"]
    DESK["Electron Desktop App\n(.exe / .dmg / .AppImage)"]
  end

  subgraph Core["OmniDocs Document Server (Node 24 + Express 5)"]
    SEC["Security Layer\nHS256 JWT · Embed JWT · API Keys\nMulti-Tenant · Room RBAC · Rate Limit"]
    REST["REST API & Converters\nDOCX · XLSX · PPTX · PDF · Builder · Legacy LO"]
    CRDT["Real-Time Engine\nYjs Binary Sync + Live Cursors (/ws)"]
    AI["AI & Search\nSSE Streaming · Cross-Doc Room RAG"]
  end

  subgraph Data["Persistence Layer"]
    SQL[("SQLite WAL\nTenants · Users · Rooms · Docs\nVersions · Yjs State · Audit Logs")]
    OBJ[("BlobStore\nLocal Disk or S3 / MinIO (SigV4)")]
  end

  WEB --> SEC
  SAAS --> SEC
  DESK --> SEC
  WEB <--> CRDT
  SAAS <--> CRDT
  SEC --> REST
  SEC --> AI
  REST --> SQL
  REST --> OBJ
  CRDT --> SQL
```

---

## Quick Start

### 1. Docker Compose *(Recommended for Staging & Production)*

```bash
cp .env.example .env
# Edit OMNIDOCS_JWT_SECRET in .env to a 32-byte random secret
docker compose up -d
```

To include **MinIO S3-compatible object storage** alongside OmniDocs:

```bash
docker compose --profile s3 up -d
```

### 2. Local Development

```bash
npm install
npm --prefix server install
npm --prefix client install
npm run dev
```

| Service | URL |
|---|---|
| Web Workspace (Vite HMR) | `http://localhost:5173` |
| Document Server API & WebSocket | `http://localhost:4000` |
| Health & Diagnostics | `http://localhost:4000/api/health` |
| Embeddable Integration SDK | `http://localhost:4000/sdk/omnidocs-api.js` |

### 3. Try the Multi-Tenant SaaS Host Demo

Experience a real external SaaS app switching between isolated customer tenants (`acme-corp` vs `nusantara-tech`), minting scoped Embed JWTs, and syncing saved files via webhooks:

```bash
# Terminal 1: Build & start OmniDocs Studio (:4000)
npm run build && npm start

# Terminal 2: Launch the zero-dependency Mini SaaS Host (:5050)
node examples/saas-host-demo/server.mjs
```

---

## Embedding in Your SaaS (30-Second Example)

```tsx
import { OmniDocsEditor } from './examples/onlyoffice-features/01-react-embed-editor';

export function DocumentWorkspace({ docId, embedJwt }: { docId: string; embedJwt: string }) {
  return (
    <OmniDocsEditor
      serverUrl="https://docs.your-saas.com"
      config={{
        documentId: docId,
        mode: 'edit', // or 'view' for strict read-only across all 5 editors
        token: embedJwt,
        height: '82vh',
        events: {
          onDocumentSaved: ({ id }) => console.log('Synced document:', id),
        },
      }}
    />
  );
}
```

See the full step-by-step backend examples for **Node.js/Express**, **React/Next.js**, **Laravel/PHP**, **Webhooks**, and **WOPI** in [docs/docs-api-and-embed.md](./docs/docs-api-and-embed.md).

---

## Quality, Security & Verification

Every release is verified by automated build, unit, integration, and end-to-end suites:

```bash
npm run build                  # Server tsc + Client code-split Vite bundle (79.8 kB gzip initial)
npm test                       # 11 server security/CRDT/tenant/converter tests + 6 Excel formula tests
node server/src/e2e.smoke.mjs  # End-to-end 7-pillar + Enterprise API smoke suite
npx playwright test            # Browser E2E suite (e2e/omnidocs.spec.ts)
```

| Security Control | Implementation |
|---|---|
| Password Hashing | Salted `scrypt` (64-byte derived key) + `crypto.timingSafeEqual` |
| Session & Embed Auth | RFC 7519 `HS256` JWT + single-document Scoped Embed JWT (`view` / `edit`) |
| API Keys & Throttling | Scoped `ods_live_...` Bearer keys + `/api/*` rate limiter (`429` + `X-RateLimit-*`) |
| Multi-Tenancy & RBAC | Strict `tenant_id` isolation + Room RBAC (`admin`, `editor`, `filler`, `viewer`) |
| Plugin Isolation | Third-party plugin UIs locked inside `<iframe sandbox="allow-scripts">` |
| Audit & Integrity | Persistent SQLite Audit Trail + SHA-256 PDF Digital Verification Seals |

---

## Documentation Index

- **[Documentation Hub](./docs/README.md)** — Architecture, demo credentials & navigation
- **[Docs API & SaaS Embed Guide](./docs/docs-api-and-embed.md)** — Embed SDK, Scoped JWT, React/Express/Laravel/WOPI
- **[Complete REST API & WebSocket Reference](./docs/rest-api-reference.md)** — All endpoints & Yjs `/ws` binary protocol
- **[Editors & 50+ Excel Formulas Reference](./docs/editors-and-formats.md)** — Format matrix & complete editor guide
- **[Plugins SDK, Document Builder & AI/MCP](./docs/plugins-and-ai-mcp.md)** — Sandboxed `iframe` SDK, blueprints & Room RAG
- **[Security, RBAC & Production Deployment](./docs/security-and-deployment.md)** — Env vars, Docker, Nginx proxy & Electron packaging
- **[Copy-Paste Clean-Room Feature Kit](./examples/onlyoffice-features/README.md)** — 10 standalone modules ready for external projects
- **[Clean-Room Architecture Map](./ARCHITECTURE.md)** — Subsystem boundary & design notes

---

## Contributing, Security & License

- **Security Advisories**: Please review [SECURITY.md](./SECURITY.md) before reporting vulnerabilities.
- **Contributing**: Read [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Code of Conduct](./CODE_OF_CONDUCT.md).
- **Release History**: See [CHANGELOG.md](./CHANGELOG.md).
- **License**: Released under the [MIT License](./LICENSE).

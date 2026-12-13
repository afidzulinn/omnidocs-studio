# OmniDocs Studio

A 100% clean-room, self-hosted Office Suite & SaaS Embeddable Document Platform inspired by ONLYOFFICE architecture — built on permissive open-source packages (no AGPL copyleft dependencies).

## Suite Pillars & Enterprise Capabilities
1. **Online Document Editors**: Word (`.docx` + Track Changes, TOC, Footnotes, Multi-Column, Mail Merge, Watermark), Spreadsheet (`.xlsx` + 50+ Excel formulas, cross-sheet refs, Freeze Panes, Merge, Conditional Formatting, Pivot Summary, Virtualized Grid), Presentation (`.pptx` + Snap Guides, Undo/Redo, Animations, HD PNG Export), PDF Studio (`.pdf` + AcroForm, Redaction, Merge/Split/Reorder, Cryptographic Digital Seal), and Fillable Forms (`.oform`).
2. **Real-Time Co-Authoring (CRDT)**: Yjs binary sync over WebSocket (`/ws`) with live multi-user carets, cell selection highlights, and slide canvas cursors.
3. **Security, Auth, RBAC & Enterprise**: HS256 JWT auth, Scoped Embed JWTs, API Key (`ods_live_...`) enforcement, Room RBAC (`admin`/`editor`/`filler`/`viewer` + `vdr`), Rate Limiting, SQLite WAL + S3/MinIO BlobStore, Version History Diff & Restore, Document Comparison, White-Label Branding, Audit Trail, and Isolated Guest Share/Form Portal.
4. **AI Agents, Sandboxed Plugins & Document Builder**: SSE Streaming AI with Inline Accept/Reject Diff, Cross-Document Room RAG, Sandboxed `iframe` Plugin SDK, JSON Document Builder, and Standalone File Converter.
5. **Packaging & DevOps**: `React.lazy` code-splitting (260 kB / 79 kB gzip initial bundle), Electron Builder desktop packaging (`.exe`/`.dmg`/`.AppImage`), Docker & Docker Compose, and Playwright E2E tests.

## Full Documentation

Start here → **[docs/README.md](./docs/README.md)**

- **[Docs API & SaaS Embed Integration](./docs/docs-api-and-embed.md)** — Embed editors into React, Next.js, Express, Laravel, or WOPI apps
- **[Complete REST API & WebSocket Reference](./docs/rest-api-reference.md)** — Every `/api/*` endpoint & `/ws` Yjs binary protocol
- **[Editors & 50+ Excel Formulas Guide](./docs/editors-and-formats.md)** — All 5 editors, formats & formula reference
- **[Plugins SDK, Document Builder & AI/MCP](./docs/plugins-and-ai-mcp.md)** — Sandboxed `iframe` plugins, blueprints & Room RAG
- **[Security, RBAC & Deployment](./docs/security-and-deployment.md)** — Env vars, Docker Compose, Nginx proxy & Electron Builder
- **[Copy-Paste Clean-Room Examples](./examples/onlyoffice-features/README.md)** — 10 self-contained modules ready to drop into external projects

## Quick Start

```bash
# Development (Server :4000 + Vite Client :5173)
npm run dev

# Production Build + Full Verification
npm run build
npm test
node server/src/e2e.smoke.mjs

# 1-Command Docker Deployment
docker compose up -d
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the clean-room architecture map.

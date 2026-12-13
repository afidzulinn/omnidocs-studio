# Changelog

All notable changes to **OmniDocs Studio** are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/).

---

## [2.2.0] — 2026-12-13

### Added — Production SaaS, Multi-Tenancy & DevOps
- **Multi-Tenant Isolation (`tenant_id`)**: Isolated `tenants` table, non-destructive SQLite auto-migration, `GET/POST /api/tenants` provisioning API, strict cross-tenant `403` enforcement, and per-tenant White-Label Branding & Audit Logs.
- **Signed Embed JWTs & Strict Read-Only Mode**: `POST /api/integration/embed-token` mints single-document HS256 embed tokens; `/?embed=1&mode=view` locks edit controls across all 5 editors.
- **Performance Optimization**: `React.lazy` code-splitting for all 5 editors & hub panels plus Vite `manualChunks` — reduced initial JS bundle by **80%** (`1,321 kB` → `260 kB` / `79.8 kB gzip`).
- **AI Agents Lanjutan**: SSE Streaming (`POST /api/ai/stream`), Inline Accept/Reject Diff preview, and Cross-Document Room RAG (`POST /api/ai/room-rag`).
- **Sandboxed `iframe` Plugin SDK**: `<iframe sandbox="allow-scripts">` runtime with typed `postMessage` bridge (`omnidocs-plugin` ↔ `omnidocs-host`).
- **50+ Excel Formulas & Virtualized Grid**: Added `SUMIFS`, `COUNTIFS`, `STDEV`, `VAR`, `PMT`, `FV`, `PV`, `NPV`, `ROUNDUP`, `ROUNDDOWN`, `INT`, `MOD`, `PRODUCT`, `LN`, `LOG`, `EXP`, `PI`, `PROPER`, `SUBSTITUTE`, `FIND`, `SEARCH`, `REPT`, `VALUE`, `YEAR`, `MONTH`, `DAY`, `DATEDIF`, `UNIQUE` + windowed row virtualization for large sheets.
- **Optional LibreOffice Headless Bridge**: Legacy `.doc`, `.odt`, `.ods`, `.odp` import support integrated into `Dockerfile`.
- **Packaging, CI/CD & Demo**: Electron Builder config (`.exe`/`.dmg`/`.AppImage`), GitHub Actions CI & Desktop Release workflows, Playwright E2E spec, runnable **Mini SaaS Host Demo** (`examples/saas-host-demo/`), and complete `docs/` portal.

---

## [2.1.0] — 2026-12-13

### Added — Enterprise Premium Suite & Deep Editors
- **Enterprise Hub**: Document Comparison (`POST /api/documents/compare`), Batch Mail Merge (`POST /api/documents/:id/mail-merge`), White-Label Branding, Security Audit Trail, Virtual Data Rooms (`vdr`), and Isolated Guest Share & Form Portal (`?room=<shareToken>`, `?form=<docId>&guest=1`).
- **Word Editor**: Track Changes (Accept/Reject), Auto-TOC, Footnotes, Multi-Column layout (`1/2/3`), Diagonal Watermarks, and base64 embedded image export in `.docx`.
- **Spreadsheet Editor**: `VLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`, `SUMIF`, `COUNTIF`, `AVERAGEIF`, `IFERROR`, cross-sheet references (`Sheet2!A1:B5`), Freeze Panes, Merge Cells, Conditional Formatting, Drag-Fill, TSV Paste, and Pivot Summary.
- **Presentation Editor**: Undo/Redo stack, Magnetic Alignment Snap Guides, Per-Element Animations, 1080p PNG export, and enhanced `.pptx` import (backgrounds, embedded images, shapes).
- **PDF Studio**: Native AcroForm detection & filling, Multi-PDF Merge, Split/Extract Pages, Page Reordering, Diagonal Watermark, and SHA-256 Cryptographic Digital Verification Seal.
- **Copy-Paste Feature Kit**: 10 standalone clean-room example modules under `examples/onlyoffice-features/`.

---

## [2.0.0] — 2026-12-13

### Added — Security, SQLite/S3 & Real-Time CRDT Collaboration
- **Auth, RBAC, API Keys & Rate Limiting**: `scrypt` password hashing, HS256 JWT register/login/session, Room RBAC (`admin`/`editor`/`filler`/`viewer`), enforced `Authorization: Bearer ods_live_...` API Key scopes, and `/api/*` rate limiter (`429` + `X-RateLimit-*`).
- **Scalable Persistence**: Migrated from JSON files to **SQLite WAL** (`node:sqlite`) + `BlobStore` abstraction supporting local storage and **S3 / MinIO / R2** (pure `node:crypto` AWS SigV4).
- **Real-Time CRDT Co-Authoring**: Integrated **Yjs** over WebSocket (`/ws`) with live multi-user carets (Word), remote cell selection highlights (Spreadsheet), and live canvas cursors (Presentation).
- **Version History Diff & Restore**: Full content snapshots stored in `document_versions` with line/structural diff viewer and one-click restore.

---

## [1.0.0] — 2026-12-13

### Added
- Initial clean-room release of OmniDocs Studio covering all 7 suite pillars: Online Editors (Word, Spreadsheet, Presentation, PDF, Form), DocSpace Rooms & AI Agents, Desktop Wrapper, Document Builder, Standalone Converter, Plugins Store, and Integration API.

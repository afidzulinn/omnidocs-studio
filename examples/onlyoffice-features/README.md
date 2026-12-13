# ONLYOFFICE Ecosystem Clean-Room Copy-Paste Feature Kit

All 9 modules in this folder are **100% clean-room, self-contained examples** modeled after the full capability map across all **279 repositories** under `https://github.com/ONLYOFFICE`.

> **License Note**: Core ONLYOFFICE repositories (`DocumentServer`, `web-apps`, `sdkjs`, `core`, `server`, `DocSpace`, `DesktopEditors`) are **AGPL-3.0**. Integration SDKs, React/Vue/Angular/Svelte wrappers, `document-formats`, and `sdkjs-plugins` are **Apache-2.0**, while `docspace-mcp`, `docs-mcp`, `onlyoffice-strapi`, and `onlyoffice-n8n` are **MIT**. Every file below is freshly authored clean-room code you can copy-paste directly into your own project without inheriting AGPL-3.0 copyleft restrictions.

## Modules Included

| File | ONLYOFFICE Reference Repo(s) | What You Can Copy-Paste |
|---|---|---|
| `01-react-embed-editor.tsx` | `document-editor-react`, `document-server-integration` | `<OmniDocsEditor />` React iframe wrapper with JWT, edit/view mode & lifecycle callbacks |
| `02-document-builder.ts` | `DocumentBuilder`, `document-builder-samples` | Programmatic DOCX Invoice, XLSX Budget & PPTX Deck generation client |
| `03-formats-and-converter.ts` | `document-formats`, `FileConverter` | Complete 85-format matrix (`word`/`cell`/`slide`/`pdf`/`diagram`/`media`) + file converter API |
| `04-plugin-sdk-examples.ts` | `sdkjs-plugins`, `onlyoffice.github.io` | Words Counter, Batch Search & Replace, Content Controls, PII Redactor, Doc2MD, Sandboxed Macros |
| `05-docspace-rooms-forms-rbac.ts` | `DocSpace`, `docspace-mcp` | 5 Room Types, 7-tier RBAC role matrix, Fillable Forms API & HMAC webhook verification |
| `06-realtime-yjs-coauthoring.ts` | `DocumentServer` CoAuthoring | Yjs CRDT real-time multi-user sync + live cursor/cell awareness over WebSocket |
| `07-mcp-ai-agent-server.ts` | `docspace-mcp`, `docs-mcp` | MCP toolset exposing Rooms, Docs, Version Diff & Restore to AI coding agents |
| `08-wopi-and-connector-adapter.ts` | `onlyoffice-nextcloud`, `onlyoffice-strapi`, `onlyoffice-owncloud-wopi` | Express WOPI (`CheckFileInfo`/`GetFile`/`PutFile`) + HS256 JWT + Save Callback adapter |
| `09-docker-compose.yml` | `Docker-DocumentServer`, `Docker-CommunityServer` | Production Docker Compose with SQLite + MinIO S3-compatible object storage |
| `10-enterprise-premium-features.ts` | ONLYOFFICE Enterprise & DocSpace Business | Document Compare, Batch Mail Merge, Multi-PDF Merge/Split/Digital Seal, White-Label Branding, Audit Trail & Guest Form API |

# Complete REST API & WebSocket Reference

Base URL: `http://localhost:4000` (or your production domain)

## Authentication & Rate Limiting

All `/api/*` endpoints (except `/api/health`, `/api/auth/register`, `/api/auth/login`, `/api/public/*`, and `/sdk/*`) require a Bearer token:

```http
Authorization: Bearer <USER_JWT | EMBED_JWT | ods_live_API_KEY>
```

For browser download/PDF links (`/api/documents/:id/export`, `/api/documents/:id/raw`) and WebSockets (`/ws`), the token may also be passed as `?token=<token>`.

### Rate Limiting Headers (all `/api/*`)
- `X-RateLimit-Limit`: Max requests per window (default `300`)
- `X-RateLimit-Remaining`: Remaining requests in current window
- `X-RateLimit-Reset`: Unix epoch timestamp (seconds) when the window resets
- On limit exceeded: HTTP `429 Too Many Requests` with `Retry-After` header

### Standard Error Response
```json
{ "error": "Human-readable error description" }
```
Common status codes: `400` Bad Request · `401` Unauthenticated / Invalid Token / Revoked API Key · `403` Insufficient Room Role or API Key Scope · `404` Not Found · `429` Rate Limit Exceeded.

---

## 1. Health & Diagnostics

### `GET /api/health` *(Public)*
Returns server capabilities, storage drivers (`sqlite`, `local`/`s3`), security posture, collaboration engine (`yjs-crdt`), and supported format registry.

---

## 2. Authentication & Users

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a new user (`{ name, email, password }`) → returns `{ user, token }` (`201`) |
| `POST` | `/api/auth/login` | Public | Sign in (`{ email, password }`) → returns `{ user, token }` (`200`) |
| `GET` | `/api/auth/me` | Bearer | Current user/key identity and resolved `roomRoles` map |
| `GET` | `/api/auth/users` | Bearer | List workspace users |

---

## 3. Documents CRUD, Upload & Export

| Method | Path | Required Role / API Scope | Description |
|---|---|---|---|
| `GET` | `/api/documents?roomId=` | Room `read` / `documents:read` | List accessible documents (filtered by caller's room permissions) |
| `POST` | `/api/documents` | Room `write` / `documents:write` | Create blank/seeded document (`{ title, type: "word"\|"cell"\|"slide"\|"pdf"\|"form", extension?, roomId? }`) |
| `POST` | `/api/documents/upload` | Room `write` / `documents:write` | `multipart/form-data` (`file`, optional `roomId`) — parses `.docx`, `.xlsx`, `.pptx`, `.pdf`, `.csv`, `.md`, `.html`, `.txt`, `.rtf`, `.oform` (+ `.doc`/`.odt`/`.ods`/`.odp` via optional LibreOffice) |
| `GET` | `/api/documents/:id` | Room `read` / `documents:read` | Fetch full document + `{ permission: { role, canWrite } }` |
| `PUT` | `/api/documents/:id` | Room `write` / `documents:write` | Save document content (`{ content, snapshotLabel? }`). Passing `snapshotLabel` creates a persistent Version History snapshot |
| `PATCH` | `/api/documents/:id` | Room `write` / `documents:write` | Update metadata (`{ title?, favorite?, comments?, roomId? }`) |
| `DELETE` | `/api/documents/:id` | Room `admin` / `documents:write` | Permanently delete document, version snapshots & PDF blob |
| `GET` | `/api/documents/:id/raw` | Room `read` / `documents:read` | Stream raw PDF binary (`application/pdf`) |
| `GET` | `/api/documents/:id/export?format=` | Room `read` / `documents:read` | Convert & download document (`docx`, `xlsx`, `pptx`, `pdf`, `html`, `md`, `txt`, `csv`, `json`, `odsp`, `oform`) |

---

## 4. Version History (Snapshots, Diff & Restore)

| Method | Path | Required Role / API Scope | Description |
|---|---|---|---|
| `GET` | `/api/documents/:id/versions` | Room `read` / `documents:read` | List stored version snapshots (up to 50 per doc) |
| `GET` | `/api/documents/:id/versions/:versionId?compareTo=` | Room `read` / `documents:read` | Return full snapshot content + line/structural diff against current working version (or `compareTo` version ID) |
| `POST` | `/api/documents/:id/versions/:versionId/restore` | Room `write` / `documents:write` | Restore document to snapshot, create new `Restored from "..."` snapshot, reset Yjs baseline, and notify live collaborators |

---

## 5. DocSpace Rooms & Form Submissions

| Method | Path | Required Role / API Scope | Description |
|---|---|---|---|
| `GET` | `/api/rooms` | Bearer | List rooms visible to caller, annotated with `currentUserRole` |
| `POST` | `/api/rooms` | Bearer / `rooms:manage` | Create room (`{ name, description?, roomType: "collaboration"\|"public"\|"form-filling"\|"custom"\|"vdr", color? }`) |
| `POST` | `/api/rooms/:id/members` | Room `admin` / `rooms:manage` | Invite or update member role (`{ name, email, role: "admin"\|"editor"\|"filler"\|"viewer" }`) |
| `DELETE` | `/api/rooms/:id/members/:memberId` | Room `admin` / `rooms:manage` | Remove member from room |
| `DELETE` | `/api/rooms/:id` | Room `admin` / `rooms:manage` | Delete room |
| `POST` | `/api/documents/:id/submissions` | Room `fill` / `documents:write` | Submit fillable form response (`{ submittedBy, answers }`) |

---

## 6. Public Share & Isolated Guest Form API *(No Auth Required)*

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/public/branding` | Fetch workspace white-label branding configuration |
| `GET` | `/api/public/rooms/:shareToken` | Inspect a `public` or `form-filling` room by share token (returns strictly scoped metadata) |
| `GET` | `/api/public/forms/:id` | Fetch public form schema (`title`, `description`, `fields`) — strips `submissions` for respondent privacy |
| `POST` | `/api/public/forms/:id/submit` | Submit anonymous/guest form response (`{ submittedBy, answers }`) |

---

## 7. Enterprise Premium API

| Method | Path | Required Role / API Scope | Description |
|---|---|---|---|
| `POST` | `/api/documents/compare` | Room `read` on both / `documents:read` | Compare any 2 documents (`{ sourceDocId, targetDocId }`) → redline diff `{ lines, summary }` |
| `POST` | `/api/documents/:id/mail-merge` | Room `write` / `documents:write` | Batch merge `{{placeholder}}` tags in a Word template (`{ records: Array<Record<string,string>>, createDocs?: boolean }`) |
| `POST` | `/api/pdf/merge` | Room `read` + target `write` | Merge 2+ PDFs into one (`{ docIds: string[], title?, roomId? }`) |
| `POST` | `/api/documents/:id/pdf/split` | Room `write` / `documents:write` | Extract 1-based page numbers into a new PDF (`{ pages: number[], title? }`) |
| `POST` | `/api/documents/:id/pdf/seal` | Room `write` / `documents:write` | Compute SHA-256 & HMAC certificate fingerprint and apply tamper-evident verification seal (`{ signerName?, signerEmail?, reason? }`) |
| `GET` | `/api/enterprise/audit-logs?limit=100` | Global `admin` | Retrieve security & activity audit log |
| `PUT` | `/api/enterprise/branding` | Global `admin` | Update white-label branding (`{ brandName, tagline, primaryColor, accentColor, logoUrl, defaultWatermark }`) |

---

## 8. Document Builder & Standalone Converter

| Method | Path | Required Role / API Scope | Description |
|---|---|---|---|
| `GET` | `/api/builder/templates` | Bearer | List built-in JSON document generation blueprints |
| `POST` | `/api/builder/run` | Room `write` / `builder:run` | Generate Word/Sheet/Slide from template or custom blueprint (`{ templateId?, targetType, title?, roomId?, data, blueprint? }`) |
| `POST` | `/api/convert` | Bearer / `convert` | `multipart/form-data` (`file`, `targetFormat`) — convert buffer directly without persisting |

---

## 9. AI Agents (Standard, SSE Streaming & Room RAG)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/ai/run` | Bearer | Run AI agent (`{ agent, prompt, contextText?, externalConfig? }`) → `{ agent, mode, output, insertableHtml? }` |
| `POST` | `/api/ai/stream` | Bearer | **SSE Streaming** (`text/event-stream`) emitting `data: {"type":"chunk","chunk":"..."}` followed by `{"type":"done","result":{...}}` |
| `POST` | `/api/ai/room-rag` | Bearer / `documents:read` | Cross-document search & citation synthesis across all readable docs in a Room (`{ roomId?, query }`) |

---

## 10. Plugins & Integration API

| Method | Path | Required Role / API Scope | Description |
|---|---|---|---|
| `GET` | `/api/plugins` | Bearer | List installed plugins |
| `POST` | `/api/plugins` | Global `admin` / `plugins:manage` | Register custom plugin manifest |
| `PATCH` | `/api/plugins/:id` | Global `admin` / `plugins:manage` | Enable/disable plugin (`{ enabled: boolean }`) |
| `DELETE` | `/api/plugins/:id` | Global `admin` / `plugins:manage` | Uninstall custom plugin |
| `GET` | `/sdk/omnidocs-api.js` | Public | Dynamic embeddable JS SDK script |
| `POST` | `/api/integration/embed-token` | Room `read`/`write` | Mint scoped HS256 Embed JWT (`{ docId, mode: "view"\|"edit", userName?, ttlSeconds? }`) |
| `GET` | `/api/integration` | Global `admin` / `integration:manage` | List API keys and webhooks |
| `POST` | `/api/integration/keys` | Global `admin` / `integration:manage` | Create scoped API key (`{ name, scopes? }`) |
| `DELETE` | `/api/integration/keys/:id` | Global `admin` / `integration:manage` | Revoke API key immediately |
| `POST` | `/api/integration/webhooks` | Global `admin` / `integration:manage` | Register webhook (`{ url, events }`) |
| `DELETE` | `/api/integration/webhooks/:id` | Global `admin` / `integration:manage` | Delete webhook |

---

## 11. Real-Time Co-Authoring WebSocket Protocol (`/ws`)

Connect to:
```text
ws://<host>/ws?docId=<DOC_UUID>&token=<JWT_OR_EMBED_JWT>&userName=<NAME>&color=<HEX>
```

### Close Codes
- `4400`: Missing `docId`
- `4401`: Missing or invalid token
- `4403`: User lacks `read` permission on the document's room
- `4404`: Document not found

### Binary Frames (`y-protocols` + `lib0`)
- Message type `0` (`MSG_SYNC`): Standard Yjs `SyncStep1`, `SyncStep2`, and incremental `Update` frames. Read-only (`viewer` / `mode=view`) connections receive updates in real time, while outgoing mutations are rejected with a JSON `{ "type": "error" }` frame.
- Message type `1` (`MSG_AWARENESS`): Live multi-user cursor, active spreadsheet cell (`sheetId`, `cellRef`), and presentation stage pointer (`slideIndex`, `slideCursor`) awareness frames.

### JSON Control Frames
- `{ "type": "presence", "docId": "...", "activeCount": 2, "users": [{ "name": "...", "color": "#2563eb", "canWrite": true }] }`
- `{ "type": "version-restored", "docId": "..." }` (signals connected editors to reload the restored baseline)
- `{ "type": "saved", "docId": "...", "updatedAt": "..." }`

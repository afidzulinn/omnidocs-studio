# OmniDocs Studio — Clean-Room Architecture & REA Reconstruction Map

## 1. Reference Evidence & Clean-Room Boundary
This architecture was designed as a **100% independent, clean-room office suite** inspired by the structural capabilities observed in:
- **REA Artifact Inventory Evidence**: `ev_08c038740e028185330f7ef0db354ee14932bf3dc1643e32316de065a2aba709` (`onlyoffice-server`, 165 files, SHA-256 `89eeed9058358c98c2fa4d49693e558f44f7c15b4dec3480c0f87dd96096e543`).
  - *Observed REA Limitation*: Windows static JS AST worker (`native/windows/build/manifest.json`) was absent in the installed REA runtime, so static JS call-graph extraction remained partial and was complemented by direct open-source inspection of `ONLYOFFICE/server` and `ONLYOFFICE/web-apps` (AGPLv3).
- **Clean-Room Rule**: Zero code, assets, or licensing modules are copied from ONLYOFFICE. All frontend editors, formula engine, slide canvas, PDF annotator, and backend conversion services are freshly authored on permissive open-source packages.

## 2. Observed Structural Modules → OmniDocs Studio Mapping

| Observed Reference Subsystem | OmniDocs Studio Clean-Room Equivalent |
|---|---|
| `DocService` (Express + WS Co-Authoring + Storage) | `server/src/index.ts` + `server/src/storage.ts` + `ws` live document sync |
| `FileConverter` + `documentFormats.js` | `server/src/formats.ts` + `server/src/converters/` (`docx`, `xlsx`, `pptx`, `pdf`, `text/md/html/csv`) |
| `apps/api/documents/api.js` (`word` / `cell` / `slide` / `pdf`) | `shared/types.ts` unified `DocumentType` & `StudioDocument` contract |
| `apps/common` Shell (`Toolbar`, `LeftMenu`, `RightMenu`, `Statusbar`, `Viewport`) | `client/src/components/Shell/` unified ribbon, rails, status bar, multi-tab workspace |
| `apps/documenteditor` | `client/src/editors/DocumentEditor/` (TipTap rich text + A4/Letter pagination + header/footer + outline + comments + DOCX/PDF/MD/HTML/TXT) |
| `apps/spreadsheeteditor` | `client/src/editors/SpreadsheetEditor/` (multi-sheet grid + custom formula engine + formatting + charts + XLSX/CSV/PDF) |
| `apps/presentationeditor` | `client/src/editors/PresentationEditor/` (16:9 interactive canvas + drag/resize + shapes/images + themes/transitions + presenter mode + PPTX/PDF) |
| `apps/pdfeditor` | `client/src/editors/PdfEditor/` (`pdfjs-dist` canvas renderer + annotations/redaction/signature + `pdf-lib` real PDF flattening/export) |

## 3. Supported File Extensions
- **Word / Text (`word`)**: `.docx`, `.md`, `.html`, `.htm`, `.txt`, `.rtf`
- **Spreadsheet (`cell`)**: `.xlsx`, `.csv`, `.tsv`, `.json`
- **Presentation (`slide`)**: `.pptx`, `.odsp` (native studio presentation JSON)
- **PDF (`pdf`)**: `.pdf`

## 4. API Endpoints (`http://localhost:4000/api`)
- `GET /api/health` — Server status & supported format matrix
- `GET /api/documents` — List all workspace documents
- `POST /api/documents` — Create new blank/template document (`word` | `cell` | `slide` | `pdf`)
- `POST /api/documents/upload` — Upload any supported file extension and auto-parse into editable Studio model
- `GET /api/documents/:id` — Get full document metadata & editable content payload
- `PUT /api/documents/:id` — Save updated document content (and persist native file on disk)
- `PATCH /api/documents/:id` — Rename / update metadata / comments / versions
- `DELETE /api/documents/:id` — Delete document
- `GET /api/documents/:id/export?format=docx|xlsx|pptx|pdf|html|md|txt|csv|json` — Export/convert to requested target extension
- `GET /api/documents/:id/raw` — Stream raw binary PDF/file
- `WS /ws` — Real-time multi-tab synchronization & presence updates

# Editors & Supported Formats Guide

---

## 1. Supported File Formats Matrix

| Editor | Import Formats | Export Formats | Notes |
|---|---|---|---|
| **Document (`word`)** | `.docx`, `.md`, `.html`, `.htm`, `.txt`, `.rtf`, `.doc`\*, `.odt`\* | `.docx`, `.pdf`, `.html`, `.md`, `.txt` | Supports embedded base64 images, multi-column layout, footnotes, headers/footers & diagonal watermarks |
| **Spreadsheet (`cell`)** | `.xlsx`, `.csv`, `.tsv`, `.json`, `.ods`\* | `.xlsx`, `.csv`, `.json`, `.pdf` | Multi-sheet workbook, cross-sheet formulas, cell formatting & styles |
| **Presentation (`slide`)** | `.pptx`, `.odsp`, `.odp`\* | `.pptx`, `.pdf`, `.odsp`, `.png` (per slide) | Reads slide backgrounds, embedded media (`ppt/media/*`), shapes & text boxes |
| **PDF Studio (`pdf`)** | `.pdf` | `.pdf` (flattened with annotations, AcroForm, watermark & seal) | Supports multi-PDF merge, page extraction/split & page reordering |
| **Fillable Form (`form`)** | `.oform` | `.pdf`, `.xlsx`, `.csv`, `.oform` | Supports anonymous guest portal (`?form=<id>&guest=1`) |

*\* Legacy `.doc`, `.odt`, `.ods`, `.odp` import uses optional LibreOffice Headless (`soffice`) when installed on the server.*

---

## 2. Document Editor (`.docx`)

### Key Capabilities
- **Rich Text & Structure**: Headings (H1–H3), font family, bold/italic/underline/strikethrough, highlight, text color, alignments, bullet/numbered/task checklists, blockquotes, code blocks, resizable tables, hyperlinks, inline images (base64 & URL), Find & Replace, live Document Outline sidebar.
- **Page Layout**: `A4`, `Letter`, `Legal`, portrait/landscape, margins (mm), headers, footers, page numbers, **Multi-Column Layout (`1 | 2 | 3` columns)**, **Enterprise Diagonal Watermark**.
- **Auto Table of Contents (TOC) & Footnotes**: One-click TOC generated from document headings and numbered footnotes persisted into `.docx` export.
- **Review & Track Changes**: Toggle Track Changes, insert suggested additions (`[+INS: ...]`) and deletions (`[-DEL: ...]`), then **Accept All** or **Reject All** revisions.
- **Enterprise Mail Merge**: Place `{{name}}`, `{{company}}`, etc. inside any Word document, supply a JSON array of records, preview dry-run output, or batch-generate personalized Word documents directly in the Room.
- **Real-Time CRDT Co-Authoring**: Powered by Yjs + `@tiptap/extension-collaboration` + live colored multi-user carets.

---

## 3. Spreadsheet Editor (`.xlsx`) — 50+ Formula Reference

### Spreadsheet Features
- **Multi-Sheet Tabs & Cross-Sheet Formulas**: Reference other tabs via `Sheet2!A1`, `Sheet2!B1:B10`, or `'Q3 Summary'!E4`.
- **Freeze Panes (Sheet Views)**: Sticky top header row toggle.
- **Merge / Unmerge Cells** & **Conditional Formatting** (`gt`, `lt`, `eq`, `contains` color highlights).
- **Drag-Fill Handle**: Auto-increment numeric series or shift formula references down N rows.
- **Multi-Cell Paste (TSV)**: Copy/paste rectangular ranges directly from Excel/Google Sheets.
- **Windowed Virtualized Grid**: Automatically activates viewport virtualization for sheets > 80 rows for smooth 60fps scrolling on large tables.
- **Quick Bar Chart & Pivot Summary Panel**: Instant aggregation by Category (`Count`, `Sum`, `Avg`).
- **Live Per-Cell CRDT Collaboration**: Yjs `Y.Map` merges concurrent edits to different cells with live remote cell highlights & name tags.

### Complete Formula Function Library

| Category | Supported Functions | Example |
|---|---|---|
| **Lookup & Reference** | `VLOOKUP`, `XLOOKUP`, `INDEX`, `MATCH`, `UNIQUE` | `=VLOOKUP("Sheets", A2:C10, 3, FALSE)` · `=XLOOKUP("PDF", A2:A10, C2:C10, "N/A")` · `=INDEX(C2:C10, MATCH("Docs", A2:A10, 0))` |
| **Conditional Aggregation** | `SUMIF`, `SUMIFS`, `COUNTIF`, `COUNTIFS`, `AVERAGEIF` | `=SUMIFS(C1:C50, A1:A50, "East", B1:B50, "Pro")` · `=COUNTIF(C1:C50, ">1000")` |
| **Math & Aggregation** | `SUM`, `AVERAGE`, `AVG`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `MEDIAN`, `PRODUCT`, `ROUND`, `ROUNDUP`, `ROUNDDOWN`, `ABS`, `SQRT`, `POWER`, `INT`, `MOD`, `LN`, `LOG`, `EXP`, `PI` | `=SUM(Data!B1:B12)` · `=ROUNDUP(A1/3, 2)` |
| **Financial & Statistical** | `PMT`, `FV`, `PV`, `NPV`, `STDEV`, `STDEV.S`, `VAR`, `VAR.S` | `=PMT(0.05/12, 12, 12000)` · `=NPV(0.1, B2:B6)` · `=STDEV(C1:C20)` |
| **Logical & Error** | `IF`, `IFERROR`, `AND`, `OR`, `NOT` | `=IFERROR(A1/B1, 0)` · `=IF(AND(A1>0, B1<100), "OK", "Check")` |
| **Text** | `CONCAT`, `CONCATENATE`, `TEXTJOIN`, `LEFT`, `RIGHT`, `MID`, `UPPER`, `LOWER`, `PROPER`, `LEN`, `TRIM`, `SUBSTITUTE`, `FIND`, `SEARCH`, `REPT`, `VALUE` | `=TEXTJOIN(", ", TRUE, A1:A5)` · `=PROPER("omnidocs studio")` |
| **Date & Time** | `TODAY`, `NOW`, `YEAR`, `MONTH`, `DAY`, `DATEDIF` | `=DATEDIF("2026-01-01", "2026-12-31", "D")` |

---

## 4. Presentation Editor (`.pptx`)

- **Interactive 16:9 Canvas**: Drag & resize text boxes, rectangles, circles, triangles, lines, and images.
- **Alignment Snap Guides**: Live cyan magnetic snap guides to canvas center (X/Y) and sibling edges while dragging.
- **Undo / Redo Stack**: 30-step local history stack alongside real-time Yjs `Y.Map` slide synchronization & live multi-user canvas cursors.
- **Themes, Transitions & Per-Element Animations**: 4 built-in themes (`light`, `executive`, `editorial`, `midnight`), slide transitions (`none`, `fade`, `slide`, `zoom`), entrance animations (`none`, `fade-in`, `slide-up`, `zoom-in`), speaker notes, and fullscreen Presenter Mode (`ArrowLeft`/`ArrowRight`/`Esc`).
- **HD PNG Export & PPTX Round-Trip**: Export individual slides at 1920×1080 PNG, full `.pptx`, or `.pdf`.

---

## 5. PDF Studio (`.pdf`)

- **Canvas Renderer**: Client-side rendering via `pdfjs-dist` with zoom (`60%–220%`), page thumbnails, and page rotation.
- **Annotations & Redaction**: Highlight rectangles, sticky review notes, text stamps, freehand ink draw, handwritten signature, and **permanent black redaction boxes** burned into the exported PDF via `pdf-lib`.
- **Native AcroForm Support**: Automatically detects PDF `PDFTextField`, `PDFCheckBox`, and `PDFDropdown` fields, renders a sidebar filler, and writes values back into the exported PDF.
- **Enterprise Page Operations**: Add blank pages, reorder pages up/down, **Split / Extract pages** into a new PDF, and **Merge multiple PDFs** from the Enterprise Hub.
- **Watermark & Cryptographic Digital Seal**: Apply diagonal watermarks across all pages and stamp a tamper-evident **SHA-256 + HMAC Certificate Fingerprint** verification seal onto the PDF and document metadata.

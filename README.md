# OmniDocs Studio

A clean-room, self-hosted browser Office Suite (Document, Spreadsheet, Presentation, and PDF Studio) with an Express + WebSocket Document Server, inspired by the modular architecture of ONLYOFFICE (`DocService` + `FileConverter` + 4 unified web editors).

## Features
- **Document Editor (`word`)**: Paginated A4/Letter/Legal WYSIWYG canvas, ribbon toolbar (Home, Insert, Layout, View), headings, fonts, colors, tables, checklists, images, links, outline panel, find & replace, headers/footers, print, and real import/export for `.docx`, `.pdf`, `.html`, `.md`, `.txt`, `.rtf`.
- **Spreadsheet Editor (`cell`)**: Multi-sheet interactive grid, formula bar (`fx`) with live formula engine (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `MEDIAN`, `IF`, `ROUND`, `ABS`, `SQRT`, `POWER`, `CONCAT`, `UPPER`, `LOWER`, `LEN`, `TRIM`, `TODAY`, `NOW`, cell/range references & circular-ref detection), formatting, column sorting, inline quick chart preview, and real import/export for `.xlsx`, `.csv`, `.tsv`, `.json`, `.pdf`.
- **Presentation Editor (`slide`)**: 16:9 interactive drag-and-resize slide canvas, slide thumbnails, text boxes, shapes, images, themes, transitions, speaker notes, fullscreen presenter mode, and real import/export for `.pptx`, `.pdf`, `.odsp`.
- **PDF Studio (`pdf`)**: Local `pdfjs-dist` canvas rendering, page thumbnails, zoom, rotation, add blank page, interactive Highlight / Text / Sticky Note / Freehand Draw / Signature / Redaction annotations, and real flattened `.pdf` export via `pdf-lib`.
- **Unified Workspace & Document Server**: Multi-tab editor shell, file hub, upload any supported extension, autosave, version snapshots, comments drawer, and WebSocket presence sync.

## Quick Start

```bash
cd e:\devxlabs\omnidocs-studio

# Development mode (Server :4000 + Vite Client :5173)
npm run dev

# Or Production mode (single server at http://localhost:4000)
npm run build
npm start
```

## Verification & Tests

```bash
npm test
```

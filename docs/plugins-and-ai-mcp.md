# Plugins SDK (Sandboxed `iframe`), Document Builder & AI/MCP Guide

---

## 1. Sandboxed `iframe` Plugin Runtime

Third-party UI plugins run inside a strictly isolated `<iframe sandbox="allow-scripts">` container inside the **Editor Plugins Drawer**. Sandboxed plugins have **no access** to host cookies, `localStorage`, JWT session tokens, or the parent DOM. All communication occurs over a typed `window.postMessage` bridge.

### Host ↔ Plugin Message Protocol

| Direction | Message Payload | Effect |
|---|---|---|
| Plugin → Host | `{ source: "omnidocs-plugin", type: "getStats" }` | Requests metadata of the active document |
| Host → Plugin | `{ source: "omnidocs-host", payload: { docId, title, type, sizeBytes, versions } }` | Delivers active document statistics safely |
| Plugin → Host | `{ source: "omnidocs-plugin", type: "insertHtml", html: "<p>...</p>" }` | Inserts sanitized HTML fragment into active Word document |

### Minimal Custom Plugin HTML Template
```html
<!doctype html>
<html>
<body>
  <button id="insertBtn">Insert Approval Block</button>
  <script>
    document.getElementById('insertBtn').onclick = () => {
      parent.postMessage({
        source: 'omnidocs-plugin',
        type: 'insertHtml',
        html: '<blockquote><strong>Approved</strong> on ' + new Date().toISOString().slice(0, 10) + '</blockquote>'
      }, '*');
    };
  </script>
</body>
</html>
```

### Built-In Plugins
1. **Readability & Word Insights** (`plugin-readability`) — Word count, sentences, avg words/sentence, estimated reading time.
2. **Pro Templates & Snippets** (`plugin-snippets`) — One-click Meeting Minutes & table block insertion.
3. **PII Scanner & Masker** (`plugin-pii-redactor`) — Detects and masks email addresses and phone numbers.
4. **QR / Verification Badge** (`plugin-qr-stamp`) — Inserts a timestamped document verification block.
5. **HTML / JSON Source Inspector** (`plugin-source-inspector`) — Inspects underlying document payload.
6. **AI Agent Bridge** (`plugin-ai-copilot`) — Opens the AI Agents & Room RAG drawer.

Register custom plugins via `POST /api/plugins` (requires Admin role or `plugins:manage` API key scope).

---

## 2. Document Builder API

Programmatically generate Word, Spreadsheet, or Presentation files from JSON data without user interaction — clean-room equivalent to ONLYOFFICE Document Builder.

```bash
curl -X POST http://localhost:4000/api/builder/run \
  -H "Authorization: Bearer ods_live_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "templateId": "tpl-invoice",
    "targetType": "word",
    "title": "Invoice INV-2026-042",
    "roomId": "room-collab",
    "data": {
      "invoiceNo": "INV-2026-042",
      "company": "Acme Cloud Inc.",
      "client": "Nusantara Tech",
      "date": "2026-12-13",
      "items": [
        { "desc": "OmniDocs Enterprise License", "qty": 1, "rate": 2400 }
      ]
    }
  }'
```

Inspect all built-in templates and their `sampleData` via `GET /api/builder/templates`. See [02-document-builder.ts](../examples/onlyoffice-features/02-document-builder.ts) for Word, Excel, and PowerPoint examples.

---

## 3. AI Agents (SSE Streaming, Inline Diff & Cross-Document Room RAG)

### Supported Agent Modes
- `summarize` — Executive summary with insertable bullet HTML
- `action-items` — Extracts checklist tasks (`<ul data-type="taskList">`)
- `rewrite` — Copy polishing with inline Accept/Reject diff preview
- `formula` — Suggests Excel formulas (`SUM`, `AVERAGE`, `IF`, `VLOOKUP`, `XLOOKUP`)
- `slide-outline` — Generates structured presentation outlines
- `chat` — Free-form Q&A over active document context

### Connecting an External LLM (Ollama / OpenAI / Compatible)
Pass `externalConfig` on `/api/ai/run` or `/api/ai/stream` (or configure via the gear icon in the AI drawer):
```json
{
  "agent": "summarize",
  "prompt": "Highlight financial risks",
  "contextText": "...",
  "externalConfig": {
    "endpoint": "http://localhost:11434/v1/chat/completions",
    "model": "llama3.2",
    "apiKey": ""
  }
}
```
If the external endpoint is omitted or unreachable, OmniDocs falls back cleanly to its deterministic built-in engine.

### Cross-Document Room RAG (`POST /api/ai/room-rag`)
Searches across **every readable document in the Room** (Word, Sheets, Slides, Forms, PDF annotations), ranks matches, and returns cited snippets with direct jump links:
```json
{
  "roomId": "room-collab",
  "query": "Q3 budget forecast"
}
```

### Model Context Protocol (MCP) Integration
Expose OmniDocs Rooms, Files, Version Diff, and Version Restore directly to AI coding agents using [07-mcp-ai-agent-server.ts](../examples/onlyoffice-features/07-mcp-ai-agent-server.ts).

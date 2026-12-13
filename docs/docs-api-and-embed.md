# Docs API & SaaS Integration Guide

This guide explains how to embed **OmniDocs Studio** as an in-browser `.docx`, `.xlsx`, `.pptx`, `.pdf`, and `.oform` editor directly inside your own SaaS application — mirroring the ONLYOFFICE Docs API integration lifecycle with clean-room HS256 Embed JWT security.

---

## 1. End-to-End SaaS Integration Flow

```mermaid
sequenceDiagram
  autonumber
  participant User as SaaS User Browser
  participant SaaS as Your SaaS Backend
  participant Omni as OmniDocs Studio Server

  User->>SaaS: Clicks "Edit contract.docx"
  SaaS->>Omni: POST /api/documents/upload (Bearer ods_live_...)
  Omni-->>SaaS: { document: { id: "doc-123" } }
  SaaS->>Omni: POST /api/integration/embed-token { docId, mode: "edit", userName }
  Omni-->>SaaS: { token: "<scoped HS256 Embed JWT>" }
  SaaS-->>User: Renders <OmniDocsEditor documentId="doc-123" token="..." />
  User->>Omni: Opens /?embed=1&docId=doc-123&mode=edit&token=...
  User<-->Omni: Real-time Yjs CRDT edits over WS /ws
  User->>Omni: Saves document
  Omni-->>User: postMessage({ source: "omnidocs-studio", type: "saved" })
  Omni->>SaaS: Webhook POST (X-OmniDocs-Event: document.saved)
  SaaS->>Omni: GET /api/documents/doc-123/export?format=docx (Bearer ods_live_...)
  Omni-->>SaaS: Updated .docx binary -> saved to SaaS storage
```

---

## 2. JavaScript Embed SDK (`/sdk/omnidocs-api.js`)

Include the dynamically served SDK script from your OmniDocs instance:

```html
<div id="editor-container"></div>
<script src="https://docs.your-saas.com/sdk/omnidocs-api.js"></script>
<script>
  const editor = new window.OmniDocsAPI.DocEditor('editor-container', {
    serverUrl: 'https://docs.your-saas.com',
    documentId: '550e8400-e29b-41d4-a716-446655440000',
    mode: 'edit',            // 'edit' | 'view' (strict read-only across all 5 editors)
    token: '<EMBED_JWT>',    // Minted via POST /api/integration/embed-token
    width: '100%',
    height: '780px',
    events: {
      onDocumentReady(payload) {
        console.log('Editor loaded:', payload.id, payload.title, payload.type);
      },
      onDocumentSaved(payload) {
        console.log('Saved at:', payload.updatedAt);
      },
    },
  });

  // Clean up on unmount:
  // editor.destroy();
</script>
```

### Configuration Parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `serverUrl` | `string` | Script origin | Base URL of your OmniDocs Studio instance |
| `documentId` | `string` | *required* | Target document UUID created or uploaded via REST API |
| `mode` | `'edit' \| 'view'` | `'edit'` | `'view'` locks editing UI across all 5 editors and pairs with a view-only Embed JWT |
| `token` | `string` | *recommended* | Signed Embed JWT (`POST /api/integration/embed-token`) scoped to one `docId` |
| `width` | `string` | `'100%'` | CSS width of the editor iframe |
| `height` | `string` | `'720px'` | CSS height of the editor iframe |
| `events.onDocumentReady` | `(payload) => void` | — | Fired via `postMessage` when the document finishes loading |
| `events.onDocumentSaved` | `(payload) => void` | — | Fired via `postMessage` after every auto-save or manual save |

---

## 3. Framework & Backend Integration Examples

### A. React / Next.js Component
Copy [01-react-embed-editor.tsx](../examples/onlyoffice-features/01-react-embed-editor.tsx) directly into your project:

```tsx
import { OmniDocsEditor } from './components/OmniDocsEditor';

export function ContractEditorPage({ docId, embedToken }: { docId: string; embedToken: string }) {
  return (
    <OmniDocsEditor
      serverUrl={process.env.NEXT_PUBLIC_OMNIDOCS_URL!}
      config={{
        documentId: docId,
        mode: 'edit',
        token: embedToken,
        height: '82vh',
        events: {
          onDocumentSaved: async ({ id }) => {
            await fetch(`/api/contracts/${id}/sync-from-omnidocs`, { method: 'POST' });
          },
        },
      }}
    />
  );
}
```

### B. Node.js / Express SaaS Backend (Upload → Mint Embed Token → Export)
```ts
const OMNIDOCS_URL = process.env.OMNIDOCS_URL!;
const OMNIDOCS_API_KEY = process.env.OMNIDOCS_API_KEY!; // ods_live_...

export async function openInOmniDocs(fileBuffer: Buffer, filename: string, userName: string, canEdit: boolean) {
  // 1. Upload file to OmniDocs
  const form = new FormData();
  form.append('file', new Blob([fileBuffer]), filename);
  const upRes = await fetch(`${OMNIDOCS_URL}/api/documents/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${OMNIDOCS_API_KEY}` },
    body: form,
  });
  const { document } = await upRes.json();

  // 2. Mint a single-document scoped Embed JWT (expires in 1 hour)
  const tokRes = await fetch(`${OMNIDOCS_URL}/api/integration/embed-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OMNIDOCS_API_KEY}`,
    },
    body: JSON.stringify({
      docId: document.id,
      mode: canEdit ? 'edit' : 'view',
      userName,
      ttlSeconds: 3600,
    }),
  });
  const { token } = await tokRes.json();

  return { documentId: document.id, embedToken: token };
}

export async function downloadUpdatedBinary(docId: string, format: 'docx' | 'xlsx' | 'pptx' | 'pdf') {
  const res = await fetch(`${OMNIDOCS_URL}/api/documents/${docId}/export?format=${format}`, {
    headers: { Authorization: `Bearer ${OMNIDOCS_API_KEY}` },
  });
  return Buffer.from(await res.arrayBuffer());
}
```

### C. Laravel / PHP Backend Example
```php
$upload = Http::withToken(config('services.omnidocs.api_key'))
    ->attach('file', Storage::get($path), basename($path))
    ->post(config('services.omnidocs.url') . '/api/documents/upload')
    ->throw()
    ->json('document');

$embed = Http::withToken(config('services.omnidocs.api_key'))
    ->post(config('services.omnidocs.url') . '/api/integration/embed-token', [
        'docId' => $upload['id'],
        'mode' => $user->can('edit', $record) ? 'edit' : 'view',
        'userName' => $user->name,
        'ttlSeconds' => 3600,
    ])
    ->throw()
    ->json();

return view('documents.editor', [
    'docId' => $upload['id'],
    'embedToken' => $embed['token'],
]);
```

### D. Webhook Receiver (Auto-Sync Saved Files Back to SaaS)
Register your webhook URL via `POST /api/integration/webhooks` with events `["document.saved", "document.created", "form.submitted"]`:

```ts
app.post('/webhooks/omnidocs', async (req, res) => {
  const event = req.header('X-OmniDocs-Event');
  const { payload } = req.body;

  if (event === 'document.saved') {
    const docxBuffer = await downloadUpdatedBinary(payload.id, 'docx');
    await saveToSaasS3Bucket(payload.id, docxBuffer);
  }
  res.json({ received: true });
});
```

---

## 4. Scoped Embed JWT Security Guarantees

When a token is minted by `POST /api/integration/embed-token`:
- **Single-Document Isolation**: Requesting any other `/api/documents/:otherId` returns `403 Forbidden`.
- **Server-Side Read-Only Enforcement**: A `mode: "view"` token can call `GET /api/documents/:id`, `GET /api/documents/:id/raw`, and `GET /api/documents/:id/export`, but `PUT`, `PATCH`, `DELETE`, `restore`, and Yjs WebSocket write frames are rejected with `403` / WS error.
- **UI Lockout**: Opening `/?embed=1&mode=view&docId=<id>&token=<jwt>` hides the top studio chrome and locks editing toolbars across all 5 editors (Word, Spreadsheet, Presentation, PDF, and Form).

---

## 5. WOPI & Generic DMS Connector Adapter

If your existing DMS/CMS speaks WOPI (`CheckFileInfo`, `GetFile`, `PutFile`), see the ready-to-drop Express adapter in [08-wopi-and-connector-adapter.ts](../examples/onlyoffice-features/08-wopi-and-connector-adapter.ts).

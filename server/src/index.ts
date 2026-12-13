import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { FORMAT_REGISTRY, getExportMime } from './formats.js';
import {
  addFormSubmission,
  convertBufferStandalone,
  createDocument,
  deleteDocument,
  ensureStorage,
  exportDocument,
  getDocument,
  getRawPdfBuffer,
  importUploadedDocument,
  listDocuments,
  patchDocumentMeta,
  saveDocumentContent,
} from './storage.js';
import { addRoomMember, createRoom, deleteRoom, listRooms } from './docspace.js';
import { BUILDER_TEMPLATES, runDocumentBuilder } from './builder.js';
import { installCustomPlugin, listPlugins, togglePlugin, uninstallPlugin } from './plugins.js';
import {
  addWebhook,
  buildEmbedSdkScript,
  createApiKey,
  deleteWebhook,
  dispatchWebhookEvent,
  getIntegrationState,
  revokeApiKey,
} from './integration.js';
import { runAiAgent, type AiAgentRequest } from './aiAgent.js';
import type { DocumentType } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '50mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface ClientSession {
  ws: WebSocket;
  docId?: string;
  userName?: string;
}

const sessions = new Set<ClientSession>();

function broadcastDocEvent(docId: string, event: Record<string, unknown>, exclude?: WebSocket) {
  const payload = JSON.stringify({ docId, ...event });
  for (const s of sessions) {
    if (s.ws !== exclude && s.ws.readyState === WebSocket.OPEN && (!s.docId || s.docId === docId)) {
      s.ws.send(payload);
    }
  }
}

wss.on('connection', (ws) => {
  const session: ClientSession = { ws };
  sessions.add(session);

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'subscribe' && typeof msg.docId === 'string') {
        session.docId = msg.docId;
        session.userName = msg.userName || 'Local Author';
        const activeCount = Array.from(sessions).filter((s) => s.docId === msg.docId).length;
        broadcastDocEvent(msg.docId, { type: 'presence', activeCount });
      }
    } catch {
      // ignore malformed ws frame
    }
  });

  ws.on('close', () => {
    const docId = session.docId;
    sessions.delete(session);
    if (docId) {
      const activeCount = Array.from(sessions).filter((s) => s.docId === docId).length;
      broadcastDocEvent(docId, { type: 'presence', activeCount });
    }
  });
});

// ========================
// Health & Capabilities
// ========================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: 'OmniDocs Studio Document Server',
    version: '2.0.0',
    pillars: [
      'docs-editor',
      'docspace-rooms-forms-ai',
      'desktop-editors',
      'document-builder',
      'document-converter',
      'plugins',
      'integration-api',
    ],
    formats: FORMAT_REGISTRY,
  });
});

// ========================
// Pillar 1: Documents CRUD + Upload + Export
// ========================
app.get('/api/documents', async (req, res) => {
  try {
    const roomId = typeof req.query.roomId === 'string' && req.query.roomId ? req.query.roomId : undefined;
    const docs = await listDocuments(roomId);
    res.json({ documents: docs });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/documents', async (req, res) => {
  try {
    const { title, type, extension, roomId } = req.body as {
      title?: string;
      type?: DocumentType;
      extension?: string;
      roomId?: string;
    };
    if (!type || !['word', 'cell', 'slide', 'pdf', 'form'].includes(type)) {
      res.status(400).json({ error: 'Invalid document type. Expected word, cell, slide, pdf, or form.' });
      return;
    }
    const doc = await createDocument({ title, type, extension, roomId });
    void dispatchWebhookEvent('document.created', { id: doc.id, title: doc.title, type: doc.type });
    res.status(201).json({ document: doc });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/documents/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : undefined;
    const doc = await importUploadedDocument(originalName, req.file.buffer, roomId);
    void dispatchWebhookEvent('document.created', { id: doc.id, title: doc.title, type: doc.type, imported: true });
    res.status(201).json({ document: doc });
  } catch (err) {
    res.status(500).json({ error: `Failed to import file: ${(err as Error).message}` });
  }
});

app.get('/api/documents/:id', async (req, res) => {
  const doc = await getDocument(req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  res.json({ document: doc });
});

app.put('/api/documents/:id', async (req, res) => {
  try {
    const { content, snapshotLabel } = req.body as { content: unknown; snapshotLabel?: string };
    const updated = await saveDocumentContent(req.params.id, content as never, snapshotLabel);
    if (!updated) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    broadcastDocEvent(updated.id, { type: 'saved', updatedAt: updated.updatedAt });
    void dispatchWebhookEvent('document.saved', { id: updated.id, title: updated.title, updatedAt: updated.updatedAt });
    res.json({ document: updated });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.patch('/api/documents/:id', async (req, res) => {
  try {
    const updated = await patchDocumentMeta(req.params.id, req.body);
    if (!updated) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    broadcastDocEvent(updated.id, { type: 'meta-updated', updatedAt: updated.updatedAt });
    res.json({ document: updated });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.delete('/api/documents/:id', async (req, res) => {
  const ok = await deleteDocument(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  res.json({ deleted: true });
});

app.get('/api/documents/:id/raw', async (req, res) => {
  const raw = await getRawPdfBuffer(req.params.id);
  if (!raw) {
    res.status(404).json({ error: 'Raw PDF binary not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.send(raw);
});

app.get('/api/documents/:id/export', async (req, res) => {
  try {
    const format = String(req.query.format || 'pdf');
    const result = await exportDocument(req.params.id, format);
    if (!result) {
      res.status(404).json({ error: 'Document not found or unsupported export format' });
      return;
    }
    res.setHeader('Content-Type', getExportMime(format));
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(result.filename)}"`);
    res.send(result.buffer);
  } catch (err) {
    res.status(500).json({ error: `Export failed: ${(err as Error).message}` });
  }
});

// ========================
// Pillar 2: DocSpace Rooms, Forms Submissions & AI Agents
// ========================
app.get('/api/rooms', async (_req, res) => {
  res.json({ rooms: await listRooms() });
});

app.post('/api/rooms', async (req, res) => {
  try {
    const room = await createRoom(req.body);
    res.status(201).json({ room });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/rooms/:id/members', async (req, res) => {
  const room = await addRoomMember(req.params.id, req.body);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  res.json({ room });
});

app.delete('/api/rooms/:id', async (req, res) => {
  const ok = await deleteRoom(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/documents/:id/submissions', async (req, res) => {
  const { submittedBy, answers } = req.body as {
    submittedBy?: string;
    answers?: Record<string, string | boolean>;
  };
  const resObj = await addFormSubmission(req.params.id, submittedBy || 'Form Filler', answers || {});
  if (!resObj) {
    res.status(404).json({ error: 'Form document not found' });
    return;
  }
  void dispatchWebhookEvent('form.submitted', {
    documentId: resObj.document.id,
    submissionId: resObj.submission.id,
    submittedBy: resObj.submission.submittedBy,
  });
  res.status(201).json(resObj);
});

app.post('/api/ai/run', async (req, res) => {
  try {
    const result = await runAiAgent(req.body as AiAgentRequest);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ========================
// Pillar 4: Document Builder
// ========================
app.get('/api/builder/templates', (_req, res) => {
  res.json({ templates: BUILDER_TEMPLATES });
});

app.post('/api/builder/run', async (req, res) => {
  try {
    const doc = await runDocumentBuilder(req.body);
    void dispatchWebhookEvent('document.created', { id: doc.id, title: doc.title, type: doc.type, via: 'builder' });
    res.status(201).json({ document: doc });
  } catch (err) {
    res.status(400).json({ error: `Document Builder failed: ${(err as Error).message}` });
  }
});

// ========================
// Pillar 5: Standalone Document Converter
// ========================
app.post('/api/convert', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Upload a file in field "file".' });
      return;
    }
    const targetFormat = String(req.body?.targetFormat || req.query.targetFormat || 'pdf');
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const out = await convertBufferStandalone(originalName, req.file.buffer, targetFormat);
    res.setHeader('Content-Type', getExportMime(targetFormat));
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(out.filename)}"`);
    res.send(out.buffer);
  } catch (err) {
    res.status(500).json({ error: `Conversion failed: ${(err as Error).message}` });
  }
});

// ========================
// Pillar 6: Plugins Registry
// ========================
app.get('/api/plugins', async (_req, res) => {
  res.json({ plugins: await listPlugins() });
});

app.patch('/api/plugins/:id', async (req, res) => {
  const updated = await togglePlugin(req.params.id, Boolean(req.body?.enabled));
  if (!updated) {
    res.status(404).json({ error: 'Plugin not found' });
    return;
  }
  res.json({ plugin: updated });
});

app.post('/api/plugins', async (req, res) => {
  if (!req.body?.name) {
    res.status(400).json({ error: 'Plugin name is required' });
    return;
  }
  const plugin = await installCustomPlugin(req.body);
  res.status(201).json({ plugin });
});

app.delete('/api/plugins/:id', async (req, res) => {
  const ok = await uninstallPlugin(req.params.id);
  if (!ok) {
    res.status(400).json({ error: 'Built-in plugins cannot be uninstalled or plugin not found' });
    return;
  }
  res.json({ deleted: true });
});

// ========================
// Pillar 7: Integration API + Embeddable SDK
// ========================
app.get('/sdk/omnidocs-api.js', (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.send(buildEmbedSdkScript(origin));
});

app.get('/api/integration', async (_req, res) => {
  res.json(await getIntegrationState());
});

app.post('/api/integration/keys', async (req, res) => {
  const key = await createApiKey(req.body?.name || 'External App', req.body?.scopes);
  res.status(201).json({ key });
});

app.delete('/api/integration/keys/:id', async (req, res) => {
  const ok = await revokeApiKey(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'API key not found' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/integration/webhooks', async (req, res) => {
  if (!req.body?.url) {
    res.status(400).json({ error: 'Webhook URL is required' });
    return;
  }
  const webhook = await addWebhook(req.body.url, req.body.events || []);
  res.status(201).json({ webhook });
});

app.delete('/api/integration/webhooks/:id', async (req, res) => {
  const ok = await deleteWebhook(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Webhook not found' });
    return;
  }
  res.json({ deleted: true });
});

// Serve built frontend in production
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

await ensureStorage();

server.listen(PORT, () => {
  console.log(`OmniDocs Studio Document Server v2 running at http://localhost:${PORT}`);
});

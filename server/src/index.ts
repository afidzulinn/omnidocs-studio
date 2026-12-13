import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { FORMAT_REGISTRY, getExportMime } from './formats.js';
import { getDbInfo } from './db.js';
import { getBlobStore } from './blobStore.js';
import { ensureAuthUsers, listUsers, loginUser, registerUser, signEmbedJwt } from './auth.js';
import {
  checkRoomPermission,
  createRateLimiter,
  requireApiScope,
  requireAuth,
  resolveHeaderTenantId,
} from './middleware.js';
import {
  addFormSubmission,
  convertBufferStandalone,
  createDocument,
  deleteDocument,
  ensureStorage,
  exportDocument,
  getDocument,
  getDocumentVersionDiff,
  getRawPdfBuffer,
  importUploadedDocument,
  listDocuments,
  listDocumentVersions,
  patchDocumentMeta,
  restoreDocumentVersion,
  saveDocumentContent,
} from './storage.js';
import {
  addRoomMember,
  createRoom,
  deleteRoom,
  ensureRoomsSeeded,
  getRoomByShareToken,
  getUserRoomRole,
  listRooms,
  removeRoomMember,
} from './docspace.js';
import {
  createTenant,
  getBrandingConfig,
  listAuditLogs,
  listTenants,
  recordAuditEvent,
  renderMailMergeHtml,
  updateBrandingConfig,
} from './enterprise.js';
import { computeLineDiff, contentToReadableLines } from './versionDiff.js';
import { createCryptographicSeal, mergePdfBuffers, splitPdfBuffer } from './converters/pdfConverter.js';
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
import { runAiAgent, runRoomRagQuery, streamAiAgent, type AiAgentRequest } from './aiAgent.js';
import { attachCollaborationServer, broadcastDocEvent, resetYjsRoom } from './collab.js';
import type { DocumentType } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  // Rate limiting on all /api/* endpoints
  app.use('/api', createRateLimiter());

  // ========================
  // Health & Capabilities (Public)
  // ========================
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      name: 'OmniDocs Studio Document Server',
      version: '2.1.0',
      pillars: [
        'docs-editor',
        'docspace-rooms-forms-ai',
        'desktop-editors',
        'document-builder',
        'document-converter',
        'plugins',
        'integration-api',
      ],
      security: {
        auth: 'jwt-hs256',
        rbac: ['admin', 'editor', 'filler', 'viewer'],
        apiKeyEnforcement: true,
        rateLimit: true,
      },
      collaboration: {
        engine: 'yjs-crdt',
        liveCursors: true,
      },
      storage: {
        database: getDbInfo(),
        blobStore: getBlobStore().info(),
      },
      formats: FORMAT_REGISTRY,
    });
  });

  // ========================
  // Authentication (Register / Login / Session)
  // ========================
  app.post('/api/auth/register', (req, res) => {
    try {
      const { name, email, password, tenantId } = req.body as {
        name?: string;
        email?: string;
        password?: string;
        tenantId?: string;
      };
      const result = registerUser({
        name: name || '',
        email: email || '',
        password: password || '',
        tenantId: tenantId || resolveHeaderTenantId(req),
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const result = loginUser({ email, password });
    if (!result) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    recordAuditEvent({
      actor: result.user.name,
      actorEmail: result.user.email,
      action: 'auth.login',
      targetType: 'user',
      targetId: result.user.id,
      details: 'Signed in via JWT',
    });
    res.json(result);
  });

  app.get('/api/auth/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const rooms = await listRooms(auth.tenantId);
    const roomRoles: Record<string, string> = {};
    if (auth.kind === 'user' && auth.user) {
      for (const r of rooms) {
        if (auth.user.globalRole === 'admin') {
          roomRoles[r.id] = 'admin';
        } else {
          const role = await getUserRoomRole(r.id, auth.user.email);
          if (role) roomRoles[r.id] = role;
        }
      }
    }
    res.json({
      kind: auth.kind,
      tenantId: auth.tenantId,
      user: auth.user || null,
      apiKey: auth.apiKey ? { id: auth.apiKey.id, name: auth.apiKey.name, prefix: auth.apiKey.prefix, scopes: auth.apiKey.scopes } : null,
      roomRoles,
    });
  });

  // ========================
  // Multi-Tenant Provisioning (SaaS Platform Admin)
  // ========================
  app.get('/api/tenants', requireAuth, (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only platform admins can list tenants.' });
      return;
    }
    res.json({ tenants: listTenants() });
  });

  app.post('/api/tenants', requireAuth, (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only platform admins can provision tenants.' });
      return;
    }
    try {
      const tenant = createTenant(req.body || {});
      recordAuditEvent({
        tenantId: tenant.id,
        actor: req.auth?.displayName || 'Admin',
        actorEmail: req.auth?.user?.email,
        action: 'tenant.create',
        targetType: 'tenant',
        targetId: tenant.id,
        details: `Provisioned tenant "${tenant.name}" (${tenant.plan})`,
      });
      res.status(201).json({ tenant });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/auth/users', requireAuth, (_req, res) => {
    res.json({ users: listUsers() });
  });

  // ========================
  // Public Guest Share & Isolated Form Routes (No Auth Required)
  // ========================
  app.get('/api/public/branding', (req, res) => {
    const tenantId = resolveHeaderTenantId(req);
    res.json({ branding: getBrandingConfig(tenantId), tenantId });
  });

  app.get('/api/public/rooms/:shareToken', async (req, res) => {
    const room = await getRoomByShareToken(String(req.params.shareToken));
    if (!room || (room.roomType !== 'public' && room.roomType !== 'form-filling')) {
      res.status(404).json({ error: 'Public share room not found or not externally shared.' });
      return;
    }
    const docs = await listDocuments(room.id);
    res.json({
      room: {
        id: room.id,
        name: room.name,
        description: room.description,
        roomType: room.roomType,
        color: room.color,
      },
      documents: docs.map((d) => ({
        id: d.id,
        title: d.title,
        type: d.type,
        extension: d.extension,
        updatedAt: d.updatedAt,
      })),
    });
  });

  app.get('/api/public/forms/:id', async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc || doc.type !== 'form') {
      res.status(404).json({ error: 'Public form not found.' });
      return;
    }
    const fc = doc.content as { description: string; fields: unknown[] };
    // Guest route isolates respondents: never expose other submissions or workspace files
    res.json({
      form: {
        id: doc.id,
        title: doc.title,
        description: fc.description || '',
        fields: fc.fields || [],
      },
    });
  });

  app.post('/api/public/forms/:id/submit', async (req, res) => {
    const { submittedBy, answers } = req.body as {
      submittedBy?: string;
      answers?: Record<string, string | boolean>;
    };
    const result = await addFormSubmission(String(req.params.id), submittedBy || 'Guest Respondent', answers || {});
    if (!result) {
      res.status(404).json({ error: 'Public form not found.' });
      return;
    }
    recordAuditEvent({
      actor: result.submission.submittedBy,
      action: 'form.guest_submit',
      targetType: 'form',
      targetId: result.document.id,
      details: `Guest submission ${result.submission.id}`,
    });
    res.status(201).json({ submitted: true, submissionId: result.submission.id });
  });

  // ========================
  // Enterprise Premium: Audit Trail, White-Label Branding, Document Compare, Mail Merge, PDF Tools
  // ========================
  app.get('/api/enterprise/audit-logs', requireAuth, (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can inspect the Enterprise Audit Trail.' });
      return;
    }
    const limit = Number(req.query.limit || 100);
    res.json({ logs: listAuditLogs(limit, req.auth?.tenantId || 'default') });
  });

  app.put('/api/enterprise/branding', requireAuth, (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can update White-Label Branding.' });
      return;
    }
    const tenantId = req.auth?.tenantId || 'default';
    const branding = updateBrandingConfig(req.body || {}, tenantId);
    recordAuditEvent({
      tenantId,
      actor: req.auth?.displayName || 'Admin',
      actorEmail: req.auth?.user?.email,
      action: 'enterprise.branding_update',
      targetType: 'workspace',
      targetId: `branding:${tenantId}`,
      details: `Brand set to "${branding.brandName}"`,
    });
    res.json({ branding, tenantId });
  });

  app.post('/api/documents/compare', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    const { sourceDocId, targetDocId } = req.body as { sourceDocId?: string; targetDocId?: string };
    if (!sourceDocId || !targetDocId) {
      res.status(400).json({ error: 'sourceDocId and targetDocId are required.' });
      return;
    }
    const [srcDoc, tgtDoc] = await Promise.all([getDocument(sourceDocId), getDocument(targetDocId)]);
    if (!srcDoc || !tgtDoc) {
      res.status(404).json({ error: 'One or both documents not found.' });
      return;
    }
    const [p1, p2] = await Promise.all([
      checkRoomPermission(req.auth, srcDoc.roomId, 'read', 'documents:read'),
      checkRoomPermission(req.auth, tgtDoc.roomId, 'read', 'documents:read'),
    ]);
    if (!p1.ok || !p2.ok) {
      res.status(403).json({ error: 'Read access required for both documents.' });
      return;
    }
    const leftLines = contentToReadableLines(srcDoc.type, srcDoc.content);
    const rightLines = contentToReadableLines(tgtDoc.type, tgtDoc.content);
    const diff = computeLineDiff(leftLines, rightLines);
    recordAuditEvent({
      actor: req.auth?.displayName || 'User',
      actorEmail: req.auth?.user?.email,
      action: 'document.compare',
      targetType: 'document',
      targetId: `${srcDoc.id}:${tgtDoc.id}`,
      details: `Compared "${srcDoc.title}" vs "${tgtDoc.title}" (+${diff.summary.added}/-${diff.summary.removed})`,
    });
    res.json({
      source: { id: srcDoc.id, title: srcDoc.title, type: srcDoc.type },
      target: { id: tgtDoc.id, title: tgtDoc.title, type: tgtDoc.type },
      ...diff,
    });
  });

  app.post('/api/documents/:id/mail-merge', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc || doc.type !== 'word') {
      res.status(404).json({ error: 'Word template document not found.' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const { records, createDocs = false } = req.body as {
      records?: Array<Record<string, string>>;
      createDocs?: boolean;
    };
    if (!Array.isArray(records) || records.length === 0) {
      res.status(400).json({ error: 'Provide a non-empty records array for Mail Merge.' });
      return;
    }
    const baseContent = doc.content as import('./types.js').WordContent;
    const merged: Array<{ index: number; title: string; html: string; documentId?: string }> = [];
    for (let i = 0; i < Math.min(records.length, 25); i++) {
      const rec = records[i];
      const html = renderMailMergeHtml(baseContent.html, rec);
      const label = rec.name || rec.client || rec.email || `Record ${i + 1}`;
      const mergedTitle = `${doc.title} — ${label}`;
      let documentId: string | undefined;
      if (createDocs) {
        const created = await createDocument({
          title: mergedTitle,
          type: 'word',
          roomId: doc.roomId,
          author: req.auth?.displayName,
        });
        await saveDocumentContent(created.id, { ...baseContent, html }, 'Mail Merge generated', req.auth?.displayName);
        documentId = created.id;
      }
      merged.push({ index: i + 1, title: mergedTitle, html, documentId });
    }
    recordAuditEvent({
      actor: req.auth?.displayName || 'User',
      actorEmail: req.auth?.user?.email,
      action: 'document.mail_merge',
      targetType: 'document',
      targetId: doc.id,
      details: `Generated ${merged.length} merged document(s) (persisted=${createDocs})`,
    });
    res.json({ count: merged.length, results: merged });
  });

  app.post('/api/pdf/merge', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    try {
      const { docIds, title, roomId } = req.body as { docIds?: string[]; title?: string; roomId?: string };
      if (!Array.isArray(docIds) || docIds.length < 2) {
        res.status(400).json({ error: 'Provide at least 2 PDF docIds to merge.' });
        return;
      }
      const buffers: Buffer[] = [];
      for (const id of docIds) {
        const d = await getDocument(id);
        if (!d || d.type !== 'pdf') {
          res.status(404).json({ error: `PDF document not found: ${id}` });
          return;
        }
        const perm = await checkRoomPermission(req.auth, d.roomId, 'read', 'documents:read');
        if (!perm.ok) {
          res.status(perm.status).json({ error: perm.error });
          return;
        }
        const buf = await getRawPdfBuffer(id);
        if (buf) buffers.push(buf);
      }
      const targetRoom = roomId || 'room-collab';
      const writePerm = await checkRoomPermission(req.auth, targetRoom, 'write', 'documents:write');
      if (!writePerm.ok) {
        res.status(writePerm.status).json({ error: writePerm.error });
        return;
      }
      const merged = await mergePdfBuffers(buffers);
      const created = await importUploadedDocument(
        `${(title || 'Merged PDF').replace(/\.pdf$/i, '')}.pdf`,
        merged.buffer,
        targetRoom,
        req.auth?.displayName
      );
      recordAuditEvent({
        actor: req.auth?.displayName || 'User',
        actorEmail: req.auth?.user?.email,
        action: 'pdf.merge',
        targetType: 'document',
        targetId: created.id,
        details: `Merged ${docIds.length} PDFs (${merged.pageCount} pages)`,
      });
      res.status(201).json({ document: created });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/documents/:id/pdf/split', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    try {
      const doc = await getDocument(String(req.params.id));
      if (!doc || doc.type !== 'pdf') {
        res.status(404).json({ error: 'PDF document not found.' });
        return;
      }
      const perm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const raw = await getRawPdfBuffer(doc.id);
      if (!raw) {
        res.status(404).json({ error: 'Raw PDF binary not found.' });
        return;
      }
      const { pages, title } = req.body as { pages?: number[]; title?: string };
      const split = await splitPdfBuffer(raw, Array.isArray(pages) ? pages : [1]);
      const created = await importUploadedDocument(
        `${(title || `${doc.title} (Extracted)`).replace(/\.pdf$/i, '')}.pdf`,
        split.buffer,
        doc.roomId,
        req.auth?.displayName
      );
      recordAuditEvent({
        actor: req.auth?.displayName || 'User',
        actorEmail: req.auth?.user?.email,
        action: 'pdf.split',
        targetType: 'document',
        targetId: created.id,
        details: `Extracted pages [${(pages || [1]).join(',')}] from ${doc.title}`,
      });
      res.status(201).json({ document: created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/documents/:id/pdf/seal', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    try {
      const doc = await getDocument(String(req.params.id));
      if (!doc || doc.type !== 'pdf') {
        res.status(404).json({ error: 'PDF document not found.' });
        return;
      }
      const perm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const raw = await getRawPdfBuffer(doc.id);
      if (!raw) {
        res.status(404).json({ error: 'Raw PDF binary not found.' });
        return;
      }
      const seal = createCryptographicSeal(raw, {
        signerName: req.body?.signerName || req.auth?.displayName || 'Verified Signer',
        signerEmail: req.body?.signerEmail || req.auth?.user?.email || 'signer@omnidocs.local',
        reason: req.body?.reason,
      });
      const pc = doc.content as import('./types.js').PdfContent;
      const updated = await saveDocumentContent(
        doc.id,
        { ...pc, digitalSeal: seal },
        `Digitally Sealed by ${seal.signerName}`,
        req.auth?.displayName
      );
      recordAuditEvent({
        actor: req.auth?.displayName || 'User',
        actorEmail: req.auth?.user?.email,
        action: 'pdf.digital_seal',
        targetType: 'document',
        targetId: doc.id,
        details: `SHA-256 ${seal.sha256.slice(0, 16)}... FP ${seal.certificateFingerprint.slice(0, 12)}`,
      });
      res.json({ document: updated, seal });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ========================
  // Pillar 1: Documents CRUD + Upload + Export + Version History Diff/Restore
  // ========================
  app.get('/api/documents', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    try {
      const tenantId = req.auth?.tenantId || 'default';
      const roomId = typeof req.query.roomId === 'string' && req.query.roomId ? req.query.roomId : undefined;
      if (roomId) {
        const perm = await checkRoomPermission(req.auth, roomId, 'read', 'documents:read');
        if (!perm.ok) {
          res.status(perm.status).json({ error: perm.error });
          return;
        }
      }
      const docs = await listDocuments(roomId, tenantId);
      const accessible = [];
      for (const d of docs) {
        const perm = await checkRoomPermission(req.auth, d.roomId, 'read', 'documents:read');
        if (perm.ok) accessible.push(d);
      }
      res.json({ documents: accessible, tenantId });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/documents', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    try {
      const tenantId = req.auth?.tenantId || 'default';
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
      const targetRoomId =
        roomId ||
        (tenantId !== 'default' ? `room-${tenantId}-main` : type === 'form' ? 'room-forms' : 'room-collab');
      const perm = await checkRoomPermission(req.auth, targetRoomId, 'write', 'documents:write');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const doc = await createDocument({
        title,
        type,
        extension,
        roomId: targetRoomId,
        author: req.auth?.displayName,
        tenantId,
      });
      recordAuditEvent({
        tenantId,
        actor: req.auth?.displayName || 'User',
        actorEmail: req.auth?.user?.email,
        action: 'document.create',
        targetType: doc.type,
        targetId: doc.id,
        details: `Created "${doc.title}.${doc.extension}" in ${targetRoomId}`,
      });
      void dispatchWebhookEvent('document.created', { id: doc.id, title: doc.title, type: doc.type, tenantId });
      res.status(201).json({ document: doc });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post(
    '/api/documents/upload',
    requireAuth,
    requireApiScope('documents:write'),
    upload.single('file'),
    async (req, res) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'No file uploaded.' });
          return;
        }
        const tenantId = req.auth?.tenantId || 'default';
        const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
        const roomId =
          typeof req.body?.roomId === 'string' && req.body.roomId
            ? req.body.roomId
            : tenantId !== 'default'
              ? `room-${tenantId}-main`
              : 'room-collab';
        const perm = await checkRoomPermission(req.auth, roomId, 'write', 'documents:write');
        if (!perm.ok) {
          res.status(perm.status).json({ error: perm.error });
          return;
        }
        const doc = await importUploadedDocument(originalName, req.file.buffer, roomId, req.auth?.displayName, tenantId);
        void dispatchWebhookEvent('document.created', { id: doc.id, title: doc.title, type: doc.type, imported: true, tenantId });
        res.status(201).json({ document: doc });
      } catch (err) {
        res.status(500).json({ error: `Failed to import file: ${(err as Error).message}` });
      }
    }
  );

  app.get('/api/documents/:id', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    const id = String(req.params.id);
    if (req.auth?.kind === 'embed' && req.auth.embed?.docId !== id) {
      res.status(403).json({ error: 'Signed embed token is scoped to a different document.' });
      return;
    }
    const doc = await getDocument(id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    if (req.auth?.kind !== 'embed' && (doc.tenantId || 'default') !== (req.auth?.tenantId || 'default')) {
      res.status(403).json({ error: 'Cross-tenant access denied.' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'read', 'documents:read');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const writePerm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
    res.json({ document: doc, permission: { role: perm.role, canWrite: writePerm.ok } });
  });

  app.put('/api/documents/:id', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    try {
      const id = String(req.params.id);
      if (req.auth?.kind === 'embed' && req.auth.embed?.docId !== id) {
        res.status(403).json({ error: 'Signed embed token is scoped to a different document.' });
        return;
      }
      const doc = await getDocument(id);
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      const perm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const { content, snapshotLabel } = req.body as { content: unknown; snapshotLabel?: string };
      const updated = await saveDocumentContent(
        String(req.params.id),
        content as never,
        snapshotLabel,
        req.auth?.displayName
      );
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

  app.patch('/api/documents/:id', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    try {
      const doc = await getDocument(String(req.params.id));
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      const perm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      if (typeof req.body?.roomId === 'string' && req.body.roomId !== doc.roomId) {
        const destPerm = await checkRoomPermission(req.auth, req.body.roomId, 'write', 'documents:write');
        if (!destPerm.ok) {
          res.status(destPerm.status).json({ error: destPerm.error });
          return;
        }
      }
      const updated = await patchDocumentMeta(String(req.params.id), req.body);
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

  app.delete('/api/documents/:id', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'admin', 'documents:write');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const ok = await deleteDocument(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    resetYjsRoom(String(req.params.id));
    res.json({ deleted: true });
  });

  // Version History: List, Preview/Diff, Restore
  app.get('/api/documents/:id/versions', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'read', 'documents:read');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const versions = await listDocumentVersions(doc.id);
    res.json({ versions: versions || [] });
  });

  app.get('/api/documents/:id/versions/:versionId', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'read', 'documents:read');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const compareTo = typeof req.query.compareTo === 'string' && req.query.compareTo ? req.query.compareTo : undefined;
    const diff = await getDocumentVersionDiff(doc.id, String(req.params.versionId), compareTo);
    if (!diff) {
      res.status(404).json({ error: 'Version snapshot not found' });
      return;
    }
    res.json(diff);
  });

  app.post(
    '/api/documents/:id/versions/:versionId/restore',
    requireAuth,
    requireApiScope('documents:write'),
    async (req, res) => {
      const doc = await getDocument(String(req.params.id));
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      const perm = await checkRoomPermission(req.auth, doc.roomId, 'write', 'documents:write');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const restored = await restoreDocumentVersion(doc.id, String(req.params.versionId), req.auth?.displayName);
      if (!restored) {
        res.status(404).json({ error: 'Version snapshot not found' });
        return;
      }
      resetYjsRoom(doc.id);
      void dispatchWebhookEvent('document.saved', {
        id: restored.id,
        title: restored.title,
        updatedAt: restored.updatedAt,
        restoredVersionId: String(req.params.versionId),
      });
      res.json({ document: restored });
    }
  );

  app.get('/api/documents/:id/raw', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'read', 'documents:read');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const raw = await getRawPdfBuffer(String(req.params.id));
    if (!raw) {
      res.status(404).json({ error: 'Raw PDF binary not found' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.send(raw);
  });

  app.get('/api/documents/:id/export', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    try {
      const doc = await getDocument(String(req.params.id));
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      const perm = await checkRoomPermission(req.auth, doc.roomId, 'read', 'documents:read');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const format = String(req.query.format || 'pdf');
      const result = await exportDocument(String(req.params.id), format);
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
  app.get('/api/rooms', requireAuth, async (req, res) => {
    const tenantId = req.auth?.tenantId || 'default';
    const allRooms = await listRooms(tenantId);
    const visible = [];
    for (const r of allRooms) {
      const perm = await checkRoomPermission(req.auth, r.id, 'read', 'documents:read');
      if (perm.ok) {
        visible.push({ ...r, currentUserRole: perm.role });
      }
    }
    res.json({ rooms: visible, tenantId });
  });

  app.post('/api/rooms', requireAuth, requireApiScope('rooms:manage'), async (req, res) => {
    try {
      const tenantId = req.auth?.tenantId || 'default';
      const owner = req.auth?.user ? { name: req.auth.user.name, email: req.auth.user.email } : undefined;
      const room = await createRoom(req.body, owner, tenantId);
      res.status(201).json({ room });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/rooms/:id/members', requireAuth, requireApiScope('rooms:manage'), async (req, res) => {
    const perm = await checkRoomPermission(req.auth, String(req.params.id), 'admin', 'rooms:manage');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const room = await addRoomMember(String(req.params.id), req.body);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ room });
  });

  app.delete('/api/rooms/:id/members/:memberId', requireAuth, requireApiScope('rooms:manage'), async (req, res) => {
    const perm = await checkRoomPermission(req.auth, String(req.params.id), 'admin', 'rooms:manage');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const room = await removeRoomMember(String(req.params.id), String(req.params.memberId));
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ room });
  });

  app.delete('/api/rooms/:id', requireAuth, requireApiScope('rooms:manage'), async (req, res) => {
    const perm = await checkRoomPermission(req.auth, String(req.params.id), 'admin', 'rooms:manage');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const ok = await deleteRoom(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/documents/:id/submissions', requireAuth, requireApiScope('documents:write'), async (req, res) => {
    const doc = await getDocument(String(req.params.id));
    if (!doc || doc.type !== 'form') {
      res.status(404).json({ error: 'Form document not found' });
      return;
    }
    const perm = await checkRoomPermission(req.auth, doc.roomId, 'fill', 'documents:write');
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const { submittedBy, answers } = req.body as {
      submittedBy?: string;
      answers?: Record<string, string | boolean>;
    };
    const resObj = await addFormSubmission(
      String(req.params.id),
      submittedBy || req.auth?.displayName || 'Form Filler',
      answers || {}
    );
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

  app.post('/api/ai/run', requireAuth, async (req, res) => {
    try {
      const result = await runAiAgent(req.body as AiAgentRequest);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ai/stream', requireAuth, async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    try {
      const finalResult = await streamAiAgent(req.body as AiAgentRequest, (chunk) => {
        res.write(`data: ${JSON.stringify({ type: 'chunk', chunk })}\n\n`);
      });
      res.write(`data: ${JSON.stringify({ type: 'done', result: finalResult })}\n\n`);
      res.end();
    } catch (err) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: (err as Error).message })}\n\n`);
      res.end();
    }
  });

  app.post('/api/ai/room-rag', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    try {
      const { roomId, query } = req.body as { roomId?: string; query?: string };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Query is required for Room RAG search.' });
        return;
      }
      const metas = await listDocuments(roomId);
      const searchable: Array<{ id: string; title: string; type: string; searchableText: string }> = [];
      for (const m of metas) {
        const perm = await checkRoomPermission(req.auth, m.roomId, 'read', 'documents:read');
        if (!perm.ok) continue;
        const full = await getDocument(m.id);
        if (!full) continue;
        searchable.push({
          id: full.id,
          title: full.title,
          type: full.type,
          searchableText: contentToReadableLines(full.type, full.content).join('\n'),
        });
      }
      res.json(runRoomRagQuery(query, searchable));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ========================
  // Pillar 4: Document Builder
  // ========================
  app.get('/api/builder/templates', requireAuth, (_req, res) => {
    res.json({ templates: BUILDER_TEMPLATES });
  });

  app.post('/api/builder/run', requireAuth, requireApiScope('builder:run'), async (req, res) => {
    try {
      const targetRoomId = typeof req.body?.roomId === 'string' && req.body.roomId ? req.body.roomId : 'room-collab';
      const perm = await checkRoomPermission(req.auth, targetRoomId, 'write', 'builder:run');
      if (!perm.ok) {
        res.status(perm.status).json({ error: perm.error });
        return;
      }
      const doc = await runDocumentBuilder({ ...req.body, roomId: targetRoomId });
      void dispatchWebhookEvent('document.created', { id: doc.id, title: doc.title, type: doc.type, via: 'builder' });
      res.status(201).json({ document: doc });
    } catch (err) {
      res.status(400).json({ error: `Document Builder failed: ${(err as Error).message}` });
    }
  });

  // ========================
  // Pillar 5: Standalone Document Converter
  // ========================
  app.post('/api/convert', requireAuth, requireApiScope('convert'), upload.single('file'), async (req, res) => {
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
  app.get('/api/plugins', requireAuth, async (_req, res) => {
    res.json({ plugins: await listPlugins() });
  });

  app.patch('/api/plugins/:id', requireAuth, requireApiScope('plugins:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can toggle plugins.' });
      return;
    }
    const updated = await togglePlugin(String(req.params.id), Boolean(req.body?.enabled));
    if (!updated) {
      res.status(404).json({ error: 'Plugin not found' });
      return;
    }
    res.json({ plugin: updated });
  });

  app.post('/api/plugins', requireAuth, requireApiScope('plugins:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can install plugins.' });
      return;
    }
    if (!req.body?.name) {
      res.status(400).json({ error: 'Plugin name is required' });
      return;
    }
    const plugin = await installCustomPlugin(req.body);
    res.status(201).json({ plugin });
  });

  app.delete('/api/plugins/:id', requireAuth, requireApiScope('plugins:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can uninstall plugins.' });
      return;
    }
    const ok = await uninstallPlugin(String(req.params.id));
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

  app.post('/api/integration/embed-token', requireAuth, requireApiScope('documents:read'), async (req, res) => {
    const { docId, mode = 'view', userName, ttlSeconds } = req.body as {
      docId?: string;
      mode?: 'view' | 'edit';
      userName?: string;
      ttlSeconds?: number;
    };
    if (!docId) {
      res.status(400).json({ error: 'docId is required to mint a signed embed token.' });
      return;
    }
    const doc = await getDocument(docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const perm = await checkRoomPermission(
      req.auth,
      doc.roomId,
      mode === 'edit' ? 'write' : 'read',
      mode === 'edit' ? 'documents:write' : 'documents:read'
    );
    if (!perm.ok) {
      res.status(perm.status).json({ error: perm.error });
      return;
    }
    const token = signEmbedJwt(
      { docId, mode: mode === 'edit' ? 'edit' : 'view', userName: userName || req.auth?.displayName },
      Math.max(60, Math.min(Number(ttlSeconds) || 3600, 86400))
    );
    res.status(201).json({ token, docId, mode: mode === 'edit' ? 'edit' : 'view' });
  });

  app.get('/api/integration', requireAuth, requireApiScope('integration:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can manage API keys and webhooks.' });
      return;
    }
    res.json(await getIntegrationState());
  });

  app.post('/api/integration/keys', requireAuth, requireApiScope('integration:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can create API keys.' });
      return;
    }
    const key = await createApiKey(req.body?.name || 'External App', req.body?.scopes);
    res.status(201).json({ key });
  });

  app.delete('/api/integration/keys/:id', requireAuth, requireApiScope('integration:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can revoke API keys.' });
      return;
    }
    const ok = await revokeApiKey(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'API key not found' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/integration/webhooks', requireAuth, requireApiScope('integration:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can configure webhooks.' });
      return;
    }
    if (!req.body?.url) {
      res.status(400).json({ error: 'Webhook URL is required' });
      return;
    }
    const webhook = await addWebhook(req.body.url, req.body.events || []);
    res.status(201).json({ webhook });
  });

  app.delete('/api/integration/webhooks/:id', requireAuth, requireApiScope('integration:manage'), async (req, res) => {
    if (req.auth?.kind === 'user' && req.auth.user?.globalRole !== 'admin') {
      res.status(403).json({ error: 'Only workspace admins can remove webhooks.' });
      return;
    }
    const ok = await deleteWebhook(String(req.params.id));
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

  return app;
}

export async function startServer(port = PORT) {
  ensureRoomsSeeded();
  ensureAuthUsers();
  await ensureStorage();
  const app = createApp();
  const server = http.createServer(app);
  const wss = attachCollaborationServer(server);

  await new Promise<void>((resolve) => {
    server.listen(port, () => resolve());
  });
  console.log(`OmniDocs Studio Document Server v2.1 running at http://localhost:${port}`);
  return { app, server, wss };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  await startServer(PORT);
}

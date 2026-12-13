import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { initDbForTests, closeDb } from './db.js';
import { buildSigV4Headers, resetBlobStoreForTests } from './blobStore.js';
import { ensureAuthUsers } from './auth.js';
import { ensureStorage } from './storage.js';
import { createApp } from './index.js';
import { attachCollaborationServer } from './collab.js';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

async function startTestServer(rateLimitMax = 500) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omnidocs-test-'));
  process.env.OMNIDOCS_RATE_LIMIT_MAX = String(rateLimitMax);
  process.env.OMNIDOCS_RATE_LIMIT_WINDOW_MS = '60000';
  initDbForTests(path.join(tmpDir, 'test.sqlite'));
  resetBlobStoreForTests(path.join(tmpDir, 'blobs'));
  ensureAuthUsers();
  await ensureStorage();

  const app = createApp();
  const server = http.createServer(app);
  const wss = attachCollaborationServer(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  return {
    baseUrl,
    wsUrl,
    async cleanup() {
      for (const client of wss.clients) client.terminate();
      wss.close();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      closeDb();
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

async function login(baseUrl: string, email: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as { token: string; user: { id: string; email: string; name: string } };
}

test('Auth (JWT register/login), Room RBAC (admin/editor/filler/viewer), API Keys & Scopes', async () => {
  const srv = await startTestServer();
  try {
    // 1. Unauthenticated access rejected with 401
    const unauth = await fetch(`${srv.baseUrl}/api/documents`);
    assert.equal(unauth.status, 401);

    // 2. Register a new user and verify /api/auth/me
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New Author', email: 'newauthor@omnidocs.local', password: 'secret123' }),
    });
    assert.equal(regRes.status, 201);
    const regData = (await regRes.json()) as { token: string; user: { email: string } };
    assert.equal(regData.user.email, 'newauthor@omnidocs.local');

    const meRes = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(meRes.status, 200);

    // 3. Login with seeded RBAC accounts
    const owner = await login(srv.baseUrl, 'owner@omnidocs.local', 'admin123');
    const editor = await login(srv.baseUrl, 'reviewer@omnidocs.local', 'editor123');
    const filler = await login(srv.baseUrl, 'guest@client.local', 'filler123');
    const viewer = await login(srv.baseUrl, 'viewer@omnidocs.local', 'viewer123');

    // Create a word doc in room-collab as editor (allowed)
    const createRes = await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${editor.token}` },
      body: JSON.stringify({ title: 'RBAC Spec', type: 'word', roomId: 'room-collab' }),
    });
    assert.equal(createRes.status, 201);
    const { document: doc } = (await createRes.json()) as { document: { id: string; content: { html: string } } };

    // Viewer can read, cannot edit (403), cannot delete (403)
    const viewerRead = await fetch(`${srv.baseUrl}/api/documents/${doc.id}`, {
      headers: { Authorization: `Bearer ${viewer.token}` },
    });
    assert.equal(viewerRead.status, 200);
    const viewerReadBody = (await viewerRead.json()) as { permission: { role: string; canWrite: boolean } };
    assert.equal(viewerReadBody.permission.role, 'viewer');
    assert.equal(viewerReadBody.permission.canWrite, false);

    const viewerEdit = await fetch(`${srv.baseUrl}/api/documents/${doc.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewer.token}` },
      body: JSON.stringify({ content: { ...doc.content, html: '<p>Hacked</p>' } }),
    });
    assert.equal(viewerEdit.status, 403);

    // Editor cannot delete document (requires room admin)
    const editorDel = await fetch(`${srv.baseUrl}/api/documents/${doc.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${editor.token}` },
    });
    assert.equal(editorDel.status, 403);

    // Filler can submit to form in room-forms, but cannot edit form schema
    const formsRes = await fetch(`${srv.baseUrl}/api/documents?roomId=room-forms`, {
      headers: { Authorization: `Bearer ${filler.token}` },
    });
    assert.equal(formsRes.status, 200);
    const formsList = (await formsRes.json()) as { documents: Array<{ id: string; type: string }> };
    const formDoc = formsList.documents.find((d) => d.type === 'form');
    assert.ok(formDoc, 'Expected seeded form in room-forms');

    const submitRes = await fetch(`${srv.baseUrl}/api/documents/${formDoc.id}/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${filler.token}` },
      body: JSON.stringify({ submittedBy: 'Guest Client', answers: { f_name: 'Client A' } }),
    });
    assert.equal(submitRes.status, 201);

    const fillerEditForm = await fetch(`${srv.baseUrl}/api/documents/${formDoc.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${filler.token}` },
      body: JSON.stringify({ content: { description: 'tampered', fields: [], submissions: [] } }),
    });
    assert.equal(fillerEditForm.status, 403);

    // 4. API Key enforcement + scope check + revocation
    const keyCreate = await fetch(`${srv.baseUrl}/api/integration/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ name: 'ReadOnly CI Key', scopes: ['documents:read'] }),
    });
    assert.equal(keyCreate.status, 201);
    const { key } = (await keyCreate.json()) as { key: { id: string; token: string } };
    assert.ok(key.token.startsWith('ods_live_'));

    // Read works with read-only API key
    const apiRead = await fetch(`${srv.baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${key.token}` },
    });
    assert.equal(apiRead.status, 200);

    // Write blocked (403 missing scope)
    const apiWrite = await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.token}` },
      body: JSON.stringify({ title: 'Blocked', type: 'word' }),
    });
    assert.equal(apiWrite.status, 403);

    // Revoke key -> now returns 401
    const revokeRes = await fetch(`${srv.baseUrl}/api/integration/keys/${key.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    assert.equal(revokeRes.status, 200);

    const afterRevoke = await fetch(`${srv.baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${key.token}` },
    });
    assert.equal(afterRevoke.status, 401);
  } finally {
    await srv.cleanup();
  }
});

test('Rate limiting enforces 429 with standard X-RateLimit headers', async () => {
  const srv = await startTestServer(4);
  try {
    let lastStatus = 0;
    for (let i = 0; i < 6; i++) {
      const res = await fetch(`${srv.baseUrl}/api/health`);
      lastStatus = res.status;
      assert.equal(res.headers.get('x-ratelimit-limit'), '4');
      if (i < 4) assert.equal(res.status, 200);
    }
    assert.equal(lastStatus, 429);
  } finally {
    await srv.cleanup();
  }
});

test('Version History stores full snapshots, computes Diff, and Restores cleanly', async () => {
  const srv = await startTestServer();
  try {
    const owner = await login(srv.baseUrl, 'owner@omnidocs.local', 'admin123');
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` };

    const createRes = await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ title: 'Versioned Doc', type: 'word' }),
    });
    const { document: v1Doc } = (await createRes.json()) as {
      document: { id: string; content: Record<string, unknown>; versions: Array<{ id: string; label: string }> };
    };
    const v1Id = v1Doc.versions[0].id;

    // Save v2 snapshot
    const v2Res = await fetch(`${srv.baseUrl}/api/documents/${v1Doc.id}`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({
        content: { ...v1Doc.content, html: '<h1>Version Two</h1><p>Original line</p><p>New paragraph added</p>' },
        snapshotLabel: 'Draft v2',
      }),
    });
    assert.equal(v2Res.status, 200);

    // Save v3 snapshot
    const v3Res = await fetch(`${srv.baseUrl}/api/documents/${v1Doc.id}`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({
        content: { ...v1Doc.content, html: '<h1>Version Three</h1><p>Completely rewritten</p>' },
        snapshotLabel: 'Draft v3',
      }),
    });
    assert.equal(v3Res.status, 200);
    const { document: v3Doc } = (await v3Res.json()) as {
      document: { versions: Array<{ id: string; label: string }> };
    };
    assert.equal(v3Doc.versions.length, 3);
    const v2Id = v3Doc.versions.find((v) => v.label === 'Draft v2')!.id;

    // Fetch Diff between v2 and current (v3)
    const diffRes = await fetch(`${srv.baseUrl}/api/documents/${v1Doc.id}/versions/${v2Id}`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    assert.equal(diffRes.status, 200);
    const diff = (await diffRes.json()) as {
      summary: { added: number; removed: number };
      lines: Array<{ type: string; text: string }>;
    };
    assert.ok(diff.summary.added > 0);
    assert.ok(diff.summary.removed > 0);
    assert.ok(diff.lines.some((l) => l.type === 'remove' && l.text.includes('Version Two')));
    assert.ok(diff.lines.some((l) => l.type === 'add' && l.text.includes('Version Three')));

    // Restore back to v2
    const restoreRes = await fetch(`${srv.baseUrl}/api/documents/${v1Doc.id}/versions/${v2Id}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    assert.equal(restoreRes.status, 200);
    const { document: restored } = (await restoreRes.json()) as {
      document: { content: { html: string }; versions: Array<{ label: string }> };
    };
    assert.match(restored.content.html, /Version Two/);
    assert.match(restored.versions[0].label, /Restored from "Draft v2"/);
    assert.ok(v1Id);
  } finally {
    await srv.cleanup();
  }
});

test('Real-Time CRDT Co-Authoring (Yjs) merges concurrent edits from 2 clients over /ws', async () => {
  const srv = await startTestServer();
  try {
    const owner = await login(srv.baseUrl, 'owner@omnidocs.local', 'admin123');
    const editor = await login(srv.baseUrl, 'reviewer@omnidocs.local', 'editor123');

    const createRes = await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ title: 'CRDT Sheet', type: 'cell', roomId: 'room-collab' }),
    });
    const { document: doc } = (await createRes.json()) as { document: { id: string } };

    function connectYjsClient(token: string) {
      const ydoc = new Y.Doc();
      const awareness = new awarenessProtocol.Awareness(ydoc);
      const ws = new WebSocket(`${srv.wsUrl}?docId=${doc.id}&token=${encodeURIComponent(token)}`);
      ws.binaryType = 'arraybuffer';

      const ready = new Promise<void>((resolve, reject) => {
        ws.on('open', () => {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, MSG_SYNC);
          syncProtocol.writeSyncStep1(enc, ydoc);
          ws.send(encoding.toUint8Array(enc));
          resolve();
        });
        ws.on('error', reject);
      });

      ws.on('message', (data, isBinary) => {
        if (!isBinary) return;
        const buf = data instanceof Buffer ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data as ArrayBuffer);
        const decoder = decoding.createDecoder(buf);
        const type = decoding.readVarUint(decoder);
        if (type === MSG_SYNC) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, MSG_SYNC);
          syncProtocol.readSyncMessage(decoder, enc, ydoc, 'remote');
          if (encoding.length(enc) > 1 && ws.readyState === WebSocket.OPEN) {
            ws.send(encoding.toUint8Array(enc));
          }
        } else if (type === MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), 'remote');
        }
      });

      ydoc.on('update', (update, origin) => {
        if (origin === 'remote') return;
        if (ws.readyState === WebSocket.OPEN) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, MSG_SYNC);
          syncProtocol.writeUpdate(enc, update);
          ws.send(encoding.toUint8Array(enc));
        }
      });

      return { ydoc, awareness, ws, ready };
    }

    const c1 = connectYjsClient(owner.token);
    const c2 = connectYjsClient(editor.token);
    await Promise.all([c1.ready, c2.ready]);

    // Concurrent edits to two different cells simultaneously (no last-write-wins!)
    c1.ydoc.getMap<string>('cell-entries').set('s1::A1', JSON.stringify({ raw: 'Revenue' }));
    c2.ydoc.getMap<string>('cell-entries').set('s1::B1', JSON.stringify({ raw: '42000' }));

    // Wait briefly for CRDT sync propagation
    await new Promise((r) => setTimeout(r, 250));

    // Both clients must converge to the exact merged state containing BOTH cells
    assert.equal(c1.ydoc.getMap<string>('cell-entries').get('s1::A1'), JSON.stringify({ raw: 'Revenue' }));
    assert.equal(c1.ydoc.getMap<string>('cell-entries').get('s1::B1'), JSON.stringify({ raw: '42000' }));
    assert.equal(c2.ydoc.getMap<string>('cell-entries').get('s1::A1'), JSON.stringify({ raw: 'Revenue' }));
    assert.equal(c2.ydoc.getMap<string>('cell-entries').get('s1::B1'), JSON.stringify({ raw: '42000' }));

    c1.awareness.destroy();
    c2.awareness.destroy();
    c1.ydoc.destroy();
    c2.ydoc.destroy();
    c1.ws.close();
    c2.ws.close();
  } finally {
    await srv.cleanup();
  }
});

test('S3 SigV4 header signer generates valid AWS4-HMAC-SHA256 Authorization header', () => {
  const headers = buildSigV4Headers({
    method: 'PUT',
    url: new URL('https://s3.us-east-1.amazonaws.com/omnidocs-bucket/doc-1.pdf'),
    region: 'us-east-1',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    payload: Buffer.from('%PDF-1.7'),
    contentType: 'application/pdf',
    now: new Date('2026-12-13T10:00:00Z'),
  });
  assert.match(headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20261213\/us-east-1\/s3\/aws4_request/);
  assert.ok(headers['x-amz-content-sha256'].length === 64);
  assert.equal(headers['x-amz-date'], '20261213T100000Z');
});

test('Enterprise Premium Suite: Compare, Mail Merge, PDF Merge/Split/Seal, Branding, Audit Trail & Guest Share', async () => {
  const srv = await startTestServer();
  try {
    const owner = await login(srv.baseUrl, 'owner@omnidocs.local', 'admin123');
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` };

    // 1. White-Label Branding update & public read
    const brandRes = await fetch(`${srv.baseUrl}/api/enterprise/branding`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ brandName: 'Garuda Enterprise Docs', primaryColor: '#0f172a', defaultWatermark: 'CONFIDENTIAL' }),
    });
    assert.equal(brandRes.status, 200);
    const pubBrand = await (await fetch(`${srv.baseUrl}/api/public/branding`)).json() as { branding: { brandName: string } };
    assert.equal(pubBrand.branding.brandName, 'Garuda Enterprise Docs');

    // 2. Document Compare (2 word docs)
    const d1 = (await (await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST', headers: auth, body: JSON.stringify({ title: 'Contract v1', type: 'word' }),
    })).json()) as { document: { id: string; content: Record<string, unknown> } };
    const d2 = (await (await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST', headers: auth, body: JSON.stringify({ title: 'Contract v2', type: 'word' }),
    })).json()) as { document: { id: string; content: Record<string, unknown> } };

    await fetch(`${srv.baseUrl}/api/documents/${d1.document.id}`, {
      method: 'PUT', headers: auth,
      body: JSON.stringify({ content: { ...d1.document.content, html: '<h1>Agreement</h1><p>Hello {{name}} from {{company}}</p>' } }),
    });
    await fetch(`${srv.baseUrl}/api/documents/${d2.document.id}`, {
      method: 'PUT', headers: auth,
      body: JSON.stringify({ content: { ...d2.document.content, html: '<h1>Agreement Revised</h1><p>Updated clause</p>' } }),
    });

    const cmp = (await (await fetch(`${srv.baseUrl}/api/documents/compare`, {
      method: 'POST', headers: auth, body: JSON.stringify({ sourceDocId: d1.document.id, targetDocId: d2.document.id }),
    })).json()) as { summary: { added: number; removed: number } };
    assert.ok(cmp.summary.added > 0 && cmp.summary.removed > 0);

    // 3. Enterprise Mail Merge
    const mergeRes = (await (await fetch(`${srv.baseUrl}/api/documents/${d1.document.id}/mail-merge`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ records: [{ name: 'Ayu', company: 'PT Maju' }], createDocs: false }),
    })).json()) as { count: number; results: Array<{ html: string }> };
    assert.equal(mergeRes.count, 1);
    assert.match(mergeRes.results[0].html, /Hello Ayu from PT Maju/);

    // 4. PDF Merge, Split & Cryptographic Digital Seal
    const p1 = (await (await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST', headers: auth, body: JSON.stringify({ title: 'PDF One', type: 'pdf' }),
    })).json()) as { document: { id: string } };
    const p2 = (await (await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST', headers: auth, body: JSON.stringify({ title: 'PDF Two', type: 'pdf' }),
    })).json()) as { document: { id: string } };

    const mergedPdf = (await (await fetch(`${srv.baseUrl}/api/pdf/merge`, {
      method: 'POST', headers: auth, body: JSON.stringify({ docIds: [p1.document.id, p2.document.id], title: 'Packet' }),
    })).json()) as { document: { id: string; content: { pageCount: number } } };
    assert.equal(mergedPdf.document.content.pageCount, 2);

    const splitPdf = (await (await fetch(`${srv.baseUrl}/api/documents/${mergedPdf.document.id}/pdf/split`, {
      method: 'POST', headers: auth, body: JSON.stringify({ pages: [2], title: 'Page 2 Only' }),
    })).json()) as { document: { id: string; content: { pageCount: number } } };
    assert.equal(splitPdf.document.content.pageCount, 1);

    const sealed = (await (await fetch(`${srv.baseUrl}/api/documents/${splitPdf.document.id}/pdf/seal`, {
      method: 'POST', headers: auth, body: JSON.stringify({ signerName: 'Legal Director', reason: 'Executed' }),
    })).json()) as { seal: { sha256: string; certificateFingerprint: string } };
    assert.equal(sealed.seal.sha256.length, 64);
    assert.ok(sealed.seal.certificateFingerprint.length >= 32);

    // 5. Public Guest Room & Isolated Form Submission (NO auth header!)
    const pubRoom = await fetch(`${srv.baseUrl}/api/public/rooms/share-forms-01`);
    assert.equal(pubRoom.status, 200);
    const pubRoomData = (await pubRoom.json()) as { documents: Array<{ id: string; type: string }> };
    const formDoc = pubRoomData.documents.find((d) => d.type === 'form');
    assert.ok(formDoc);

    const guestForm = await fetch(`${srv.baseUrl}/api/public/forms/${formDoc.id}`);
    assert.equal(guestForm.status, 200);
    const guestSub = await fetch(`${srv.baseUrl}/api/public/forms/${formDoc.id}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submittedBy: 'Anonymous Guest', answers: { f_name: 'Guest User' } }),
    });
    assert.equal(guestSub.status, 201);

    // 6. Enterprise Audit Trail recorded all actions
    const auditRes = (await (await fetch(`${srv.baseUrl}/api/enterprise/audit-logs`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    })).json()) as { logs: Array<{ action: string }> };
    const actions = new Set(auditRes.logs.map((l) => l.action));
    assert.ok(actions.has('enterprise.branding_update'));
    assert.ok(actions.has('document.compare'));
    assert.ok(actions.has('document.mail_merge'));
    assert.ok(actions.has('pdf.merge'));
    assert.ok(actions.has('pdf.digital_seal'));
    assert.ok(actions.has('form.guest_submit'));

    // 7. Signed Embed JWT (mode=view enforces single-doc read-only)
    const embedTokenRes = (await (await fetch(`${srv.baseUrl}/api/integration/embed-token`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ docId: d1.document.id, mode: 'view', userName: 'External Partner' }),
    })).json()) as { token: string };
    assert.ok(embedTokenRes.token);

    // Can read d1 with view token
    const embedReadOk = await fetch(`${srv.baseUrl}/api/documents/${d1.document.id}`, {
      headers: { Authorization: `Bearer ${embedTokenRes.token}` },
    });
    assert.equal(embedReadOk.status, 200);

    // Cannot read d2 with d1's embed token (403)
    const embedReadOther = await fetch(`${srv.baseUrl}/api/documents/${d2.document.id}`, {
      headers: { Authorization: `Bearer ${embedTokenRes.token}` },
    });
    assert.equal(embedReadOther.status, 403);

    // Cannot write d1 with view-only embed token (403)
    const embedWriteBlocked = await fetch(`${srv.baseUrl}/api/documents/${d1.document.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${embedTokenRes.token}` },
      body: JSON.stringify({ content: d1.document.content }),
    });
    assert.equal(embedWriteBlocked.status, 403);

    // 8. AI SSE Streaming + Cross-Document Room RAG
    const streamRes = await fetch(`${srv.baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ agent: 'summarize', prompt: 'Summarize', contextText: 'OmniDocs Studio delivers real-time collaboration.' }),
    });
    assert.equal(streamRes.status, 200);
    const streamBody = await streamRes.text();
    assert.match(streamBody, /"type":"chunk"/);
    assert.match(streamBody, /"type":"done"/);

    const ragRes = (await (await fetch(`${srv.baseUrl}/api/ai/room-rag`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ roomId: 'room-collab', query: 'Agreement Revised' }),
    })).json()) as { citations: Array<{ docId: string; title: string }> };
    assert.ok(ragRes.citations.some((c) => c.docId === d2.document.id));
  } finally {
    await srv.cleanup();
  }
});

test('Multi-Tenant SaaS Isolation: tenant provisioning, document/room isolation, and per-tenant branding', async () => {
  const srv = await startTestServer();
  try {
    const owner = await login(srv.baseUrl, 'owner@omnidocs.local', 'admin123');
    const adminAuth = { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` };

    // 1. Provision two customer tenants
    const tA = await fetch(`${srv.baseUrl}/api/tenants`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ id: 'acme-corp', name: 'Acme Corp', plan: 'enterprise' }),
    });
    assert.equal(tA.status, 201);

    const tB = await fetch(`${srv.baseUrl}/api/tenants`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ id: 'nusantara-tech', name: 'Nusantara Tech', plan: 'enterprise' }),
    });
    assert.equal(tB.status, 201);

    // 2. Register isolated users in each tenant
    const userA = (await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alice Acme', email: 'alice@acme.local', password: 'password1', tenantId: 'acme-corp' }),
    })).json()) as { token: string; user: { tenantId: string } };
    assert.equal(userA.user.tenantId, 'acme-corp');

    const userB = (await (await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Budi Nusantara', email: 'budi@nusantara.local', password: 'password1', tenantId: 'nusantara-tech' }),
    })).json()) as { token: string; user: { tenantId: string } };
    assert.equal(userB.user.tenantId, 'nusantara-tech');

    // 3. Alice creates a confidential doc in acme-corp
    const docARes = await fetch(`${srv.baseUrl}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.token}` },
      body: JSON.stringify({ title: 'Acme Secret Plan', type: 'word' }),
    });
    assert.equal(docARes.status, 201);
    const { document: docA } = (await docARes.json()) as { document: { id: string; tenantId: string } };
    assert.equal(docA.tenantId, 'acme-corp');

    // 4. Budi (nusantara-tech) CANNOT see docA in list or read it directly (403)
    const listB = (await (await fetch(`${srv.baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${userB.token}` },
    })).json()) as { documents: Array<{ id: string }> };
    assert.equal(listB.documents.some((d) => d.id === docA.id), false);

    const crossRead = await fetch(`${srv.baseUrl}/api/documents/${docA.id}`, {
      headers: { Authorization: `Bearer ${userB.token}` },
    });
    assert.equal(crossRead.status, 403);

    // 5. SaaS API Key with X-Tenant-ID scopes branding & documents cleanly per tenant
    const keyRes = (await (await fetch(`${srv.baseUrl}/api/integration/keys`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ name: 'SaaS Platform Key', scopes: ['documents:read', 'documents:write'] }),
    })).json()) as { key: { token: string } };

    const setAcmeBrand = await fetch(`${srv.baseUrl}/api/enterprise/branding`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keyRes.key.token}`, 'X-Tenant-ID': 'acme-corp' },
      body: JSON.stringify({ brandName: 'Acme Docs Portal' }),
    });
    assert.equal(setAcmeBrand.status, 200);

    const acmeBrand = (await (await fetch(`${srv.baseUrl}/api/public/branding?tenantId=acme-corp`)).json()) as { branding: { brandName: string } };
    const nusaBrand = (await (await fetch(`${srv.baseUrl}/api/public/branding?tenantId=nusantara-tech`)).json()) as { branding: { brandName: string } };
    assert.equal(acmeBrand.branding.brandName, 'Acme Docs Portal');
    assert.equal(nusaBrand.branding.brandName, 'OmniDocs Studio');
  } finally {
    await srv.cleanup();
  }
});

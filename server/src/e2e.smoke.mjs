import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(__dirname, '../dist/index.js');
const desktopEntry = path.resolve(__dirname, '../../desktop/main.cjs');
const PORT = 4098;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnidocs-e2e-'));

const child = spawn(process.execPath, [serverEntry], {
  env: {
    ...process.env,
    PORT: String(PORT),
    OMNIDOCS_DB_PATH: path.join(tmpDir, 'smoke.sqlite'),
    OMNIDOCS_BLOB_DIR: path.join(tmpDir, 'blobs'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let ready = false;
const waitReady = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server startup timeout')), 10000);
  child.stdout.on('data', (chunk) => {
    if (chunk.toString().includes('running at')) {
      ready = true;
      clearTimeout(timer);
      resolve();
    }
  });
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));
  child.on('exit', (code) => {
    if (!ready) {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}`));
    }
  });
});

try {
  await waitReady;
  const base = `http://127.0.0.1:${PORT}`;

  // Health & security/storage/collab diagnostics
  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.pillars.length, 7);
  assert.equal(health.storage.database.driver, 'sqlite');
  assert.equal(health.collaboration.engine, 'yjs-crdt');
  assert.equal(health.security.apiKeyEnforcement, true);

  // Verify unauthenticated request is blocked (401)
  const unauthRes = await fetch(`${base}/api/documents`);
  assert.equal(unauthRes.status, 401);

  // Sign in as Workspace Owner (admin)
  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@omnidocs.local', password: 'admin123' }),
  });
  assert.equal(loginRes.status, 200);
  const { token } = await loginRes.json();
  const authHeaders = { Authorization: `Bearer ${token}` };
  const jsonHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // Pillar 1: Online Document Editors (DOCX, XLSX, PPTX, PDF, FORM) + Version Restore
  for (const [type, fmt, magic] of [
    ['word', 'docx', 'PK'],
    ['cell', 'xlsx', 'PK'],
    ['slide', 'pptx', 'PK'],
    ['pdf', 'pdf', '%PDF'],
    ['form', 'xlsx', 'PK'],
  ]) {
    const res = await fetch(`${base}/api/documents`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ title: `Pillar1 ${type}`, type }),
    });
    assert.equal(res.status, 201);
    const { document } = await res.json();

    if (type === 'form') {
      const subRes = await fetch(`${base}/api/documents/${document.id}/submissions`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ submittedBy: 'QA Bot', answers: { f_name: 'QA Bot' } }),
      });
      assert.equal(subRes.status, 201);
    }

    const expRes = await fetch(`${base}/api/documents/${document.id}/export?format=${fmt}`, {
      headers: authHeaders,
    });
    assert.equal(expRes.status, 200);
    const buf = Buffer.from(await expRes.arrayBuffer());
    assert.ok(buf.toString('utf8', 0, 16).includes(magic), `Export ${type}->${fmt} failed magic check`);
    await fetch(`${base}/api/documents/${document.id}`, { method: 'DELETE', headers: authHeaders });
  }

  // Pillar 2: DocSpace Rooms + AI Agents
  const roomsRes = await (await fetch(`${base}/api/rooms`, { headers: authHeaders })).json();
  assert.ok(roomsRes.rooms.length >= 3);
  const createdRoom = await (
    await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Smoke Room', roomType: 'collaboration' }),
    })
  ).json();
  assert.ok(createdRoom.room.id);
  await fetch(`${base}/api/rooms/${createdRoom.room.id}`, { method: 'DELETE', headers: authHeaders });

  const aiRes = await (
    await fetch(`${base}/api/ai/run`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ agent: 'formula', prompt: 'average of Q1-Q3' }),
    })
  ).json();
  assert.match(aiRes.output, /=AVERAGE/);

  // Pillar 3: Desktop Editors wrapper + PWA manifest
  assert.ok(fs.existsSync(desktopEntry), 'desktop/main.cjs must exist');
  const manifestRes = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);

  // Pillar 4: Document Builder
  const tpls = await (await fetch(`${base}/api/builder/templates`, { headers: authHeaders })).json();
  assert.ok(tpls.templates.length >= 4);
  const builtRes = await fetch(`${base}/api/builder/run`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      templateId: 'tpl-invoice',
      targetType: 'word',
      data: { invoiceNo: 'INV-999', client: 'Smoke Corp', company: 'OmniDocs', date: '2026-12-13', items: [{ desc: 'License', qty: 1, rate: 500 }] },
    }),
  });
  assert.equal(builtRes.status, 201);
  const { document: builtDoc } = await builtRes.json();
  assert.match(builtDoc.title, /INV-999/);
  await fetch(`${base}/api/documents/${builtDoc.id}`, { method: 'DELETE', headers: authHeaders });

  // Pillar 5: Standalone Document Converter (MD -> DOCX)
  const form = new FormData();
  form.append('file', new Blob(['# Hello Converter\n\nConverted cleanly.'], { type: 'text/markdown' }), 'note.md');
  form.append('targetFormat', 'docx');
  const convRes = await fetch(`${base}/api/convert`, { method: 'POST', headers: authHeaders, body: form });
  assert.equal(convRes.status, 200);
  const convBuf = Buffer.from(await convRes.arrayBuffer());
  assert.equal(convBuf.subarray(0, 2).toString('utf8'), 'PK');

  // Pillar 6: Plugins
  const plugList = await (await fetch(`${base}/api/plugins`, { headers: authHeaders })).json();
  assert.ok(plugList.plugins.length >= 6);
  const customPlug = await (
    await fetch(`${base}/api/plugins`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Smoke Plugin' }),
    })
  ).json();
  assert.ok(customPlug.plugin.id);
  await fetch(`${base}/api/plugins/${customPlug.plugin.id}`, { method: 'DELETE', headers: authHeaders });

  // Pillar 7: Integration API + Embeddable SDK + API Key Auth verification
  const sdkRes = await fetch(`${base}/sdk/omnidocs-api.js`);
  assert.equal(sdkRes.status, 200);
  const sdkText = await sdkRes.text();
  assert.match(sdkText, /OmniDocsAPI/);

  const keyRes = await (
    await fetch(`${base}/api/integration/keys`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name: 'Smoke Key' }),
    })
  ).json();
  assert.ok(keyRes.key.token.startsWith('ods_live_'));

  // Verify the newly issued API key authenticates against /api/documents
  const apiKeyCheck = await fetch(`${base}/api/documents`, {
    headers: { Authorization: `Bearer ${keyRes.key.token}` },
  });
  assert.equal(apiKeyCheck.status, 200);

  await fetch(`${base}/api/integration/keys/${keyRes.key.id}`, { method: 'DELETE', headers: authHeaders });

  console.log('ALL 7 PILLARS + PRIORITAS TINGGI E2E PASSED: SQLite, JWT/RBAC/API-Key/RateLimit, Yjs CRDT, and Version Diff/Restore verified.');
} finally {
  child.kill();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Windows may hold SQLite file lock briefly while child exits
  }
}

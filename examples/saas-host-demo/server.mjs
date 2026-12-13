/**
 * Runnable Mini SaaS Host Demo (Zero Dependencies — Pure Node.js)
 *
 * Demonstrates a real multi-tenant SaaS application embedding OmniDocs Studio:
 *   1. Provisions two isolated SaaS customer tenants ("acme-corp" & "nusantara-tech")
 *   2. Uploads or creates documents scoped by X-Tenant-ID using an OmniDocs API key
 *   3. Mints single-document Scoped Embed JWTs (mode: "edit" or "view")
 *   4. Receives "document.saved" webhooks and pulls the updated .docx/.xlsx/.pptx/.pdf back into ./synced-files/
 *
 * Run:
 *   Terminal 1: npm start                           (starts OmniDocs Studio on :4000)
 *   Terminal 2: node examples/saas-host-demo/server.mjs  (starts Demo SaaS Host on :5050)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SAAS_DEMO_PORT || 5050);
const OMNIDOCS_URL = (process.env.OMNIDOCS_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');
const SYNC_DIR = path.join(__dirname, 'synced-files');
fs.mkdirSync(SYNC_DIR, { recursive: true });

let apiKey = process.env.OMNIDOCS_API_KEY || '';
const webhookLog = [];

async function bootstrapOmniDocsConnection() {
  if (!apiKey) {
    // Auto-authenticate with local default admin to provision a dev integration API key
    const loginRes = await fetch(`${OMNIDOCS_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@omnidocs.local', password: 'admin123' }),
    });
    if (!loginRes.ok) {
      throw new Error(`Could not connect to OmniDocs at ${OMNIDOCS_URL}. Start OmniDocs first ("npm start").`);
    }
    const { token } = await loginRes.json();

    // Provision two demo SaaS customer tenants
    for (const t of [
      { id: 'acme-corp', name: 'Acme Corporation', plan: 'enterprise' },
      { id: 'nusantara-tech', name: 'Nusantara Tech ID', plan: 'enterprise' },
    ]) {
      await fetch(`${OMNIDOCS_URL}/api/tenants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(t),
      });
    }

    // Create a dedicated API key for this SaaS host
    const keyRes = await fetch(`${OMNIDOCS_URL}/api/integration/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Mini SaaS Host Demo Key',
        scopes: ['documents:read', 'documents:write', 'convert', 'builder:run', 'rooms:manage'],
      }),
    });
    const { key } = await keyRes.json();
    apiKey = key.token;

    // Register webhook so OmniDocs pushes document.saved back to this SaaS host
    await fetch(`${OMNIDOCS_URL}/api/integration/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        url: `http://127.0.0.1:${PORT}/saas-webhook`,
        events: ['document.saved', 'document.created'],
      }),
    });
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const tenantId = url.searchParams.get('tenantId') || 'acme-corp';

  try {
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs
        .readFileSync(path.join(__dirname, 'index.html'), 'utf8')
        .replaceAll('__OMNIDOCS_URL__', OMNIDOCS_URL);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // List tenant-isolated documents from OmniDocs
    if (req.method === 'GET' && url.pathname === '/api/saas/documents') {
      const r = await fetch(`${OMNIDOCS_URL}/api/documents`, {
        headers: { Authorization: `Bearer ${apiKey}`, 'X-Tenant-ID': tenantId },
      });
      return sendJson(res, r.status, await r.json());
    }

    // Create a new document inside the active SaaS tenant
    if (req.method === 'POST' && url.pathname === '/api/saas/create') {
      const body = await readJsonBody(req);
      const r = await fetch(`${OMNIDOCS_URL}/api/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Tenant-ID': body.tenantId || tenantId,
        },
        body: JSON.stringify({ title: body.title, type: body.type }),
      });
      return sendJson(res, r.status, await r.json());
    }

    // Mint a single-document Scoped Embed JWT for the SaaS frontend
    if (req.method === 'POST' && url.pathname === '/api/saas/embed-session') {
      const body = await readJsonBody(req);
      const r = await fetch(`${OMNIDOCS_URL}/api/integration/embed-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Tenant-ID': body.tenantId || tenantId,
        },
        body: JSON.stringify({
          docId: body.docId,
          mode: body.mode || 'edit',
          userName: body.userName || `${body.tenantId || tenantId} Member`,
        }),
      });
      return sendJson(res, r.status, await r.json());
    }

    // Receive OmniDocs webhook and pull updated file binary back into SaaS storage
    if (req.method === 'POST' && url.pathname === '/saas-webhook') {
      const event = req.headers['x-omnidocs-event'] || 'unknown';
      const body = await readJsonBody(req);
      const docId = body?.payload?.id;
      const docTitle = body?.payload?.title || docId;
      let syncedFile = null;

      if (event === 'document.saved' && docId) {
        const exp = await fetch(`${OMNIDOCS_URL}/api/documents/${docId}/export?format=pdf`, {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (exp.ok) {
          const safe = String(docTitle).replace(/[^a-zA-Z0-9_-]+/g, '_');
          const outName = `${safe}_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(SYNC_DIR, outName), Buffer.from(await exp.arrayBuffer()));
          syncedFile = outName;
        }
      }

      webhookLog.unshift({
        receivedAt: new Date().toISOString(),
        event,
        docId,
        docTitle,
        syncedFile,
      });
      if (webhookLog.length > 30) webhookLog.pop();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/saas/webhooks') {
      return sendJson(res, 200, { logs: webhookLog });
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

await bootstrapOmniDocsConnection();
server.listen(PORT, () => {
  console.log(`Mini SaaS Host Demo running at http://127.0.0.1:${PORT} (connected to ${OMNIDOCS_URL})`);
});

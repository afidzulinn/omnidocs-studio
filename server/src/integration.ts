import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { v4 as uuid } from 'uuid';
import { DATA_DIR, getDb } from './db.js';
import type { IntegrationApiKey, IntegrationWebhook } from './types.js';

const LEGACY_INT_FILE = path.join(DATA_DIR, 'integration.json');

interface IntegrationStore {
  keys: IntegrationApiKey[];
  webhooks: IntegrationWebhook[];
}

function seedIntegrationIfNeeded(): void {
  const db = getDb();
  const keyCount = (db.prepare('SELECT COUNT(*) AS cnt FROM api_keys').get() as { cnt: number }).cnt;
  const whCount = (db.prepare('SELECT COUNT(*) AS cnt FROM webhooks').get() as { cnt: number }).cnt;
  if (keyCount > 0 || whCount > 0) return;

  if (fs.existsSync(LEGACY_INT_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(LEGACY_INT_FILE, 'utf8')) as Partial<IntegrationStore>;
      if (Array.isArray(parsed.keys) && parsed.keys.length > 0) {
        const insKey = db.prepare(
          'INSERT OR IGNORE INTO api_keys (id, name, prefix, token, scopes_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const k of parsed.keys) {
          insKey.run(k.id, k.name, k.prefix, k.token, JSON.stringify(k.scopes || []), k.createdAt || new Date().toISOString());
        }
        const insWh = db.prepare(
          'INSERT OR IGNORE INTO webhooks (id, url, events_json, active, created_at, last_triggered_at, last_status) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        for (const w of parsed.webhooks || []) {
          insWh.run(
            w.id,
            w.url,
            JSON.stringify(w.events || []),
            w.active ? 1 : 0,
            w.createdAt || new Date().toISOString(),
            w.lastTriggeredAt ?? null,
            w.lastStatus ?? null
          );
        }
        return;
      }
    } catch {
      // fall through to default key seed
    }
  }

  const token = `ods_live_${crypto.randomBytes(16).toString('hex')}`;
  db.prepare(
    'INSERT OR IGNORE INTO api_keys (id, name, prefix, token, scopes_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    'key-default',
    'Default Local Integration Key',
    token.slice(0, 14),
    token,
    JSON.stringify(['documents:read', 'documents:write', 'convert', 'builder:run', 'rooms:manage', 'plugins:manage', 'integration:manage']),
    new Date().toISOString()
  );
}

function mapKey(row: Record<string, unknown>): IntegrationApiKey {
  return {
    id: String(row.id),
    name: String(row.name),
    prefix: String(row.prefix),
    token: String(row.token),
    scopes: JSON.parse(String(row.scopes_json || '[]')) as string[],
    createdAt: String(row.created_at),
  };
}

function mapWebhook(row: Record<string, unknown>): IntegrationWebhook {
  return {
    id: String(row.id),
    url: String(row.url),
    events: JSON.parse(String(row.events_json || '[]')) as string[],
    active: Boolean(row.active),
    createdAt: String(row.created_at),
    lastTriggeredAt: row.last_triggered_at ? String(row.last_triggered_at) : undefined,
    lastStatus: row.last_status != null ? Number(row.last_status) : undefined,
  };
}

export async function getIntegrationState(): Promise<IntegrationStore> {
  seedIntegrationIfNeeded();
  const db = getDb();
  const keys = (db.prepare('SELECT * FROM api_keys ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapKey);
  const webhooks = (db.prepare('SELECT * FROM webhooks ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapWebhook);
  return { keys, webhooks };
}

export function findApiKeyByToken(token: string): IntegrationApiKey | null {
  seedIntegrationIfNeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM api_keys WHERE token = ?').get(token) as Record<string, unknown> | undefined;
  return row ? mapKey(row) : null;
}

export async function createApiKey(name: string, scopes?: string[]): Promise<IntegrationApiKey> {
  seedIntegrationIfNeeded();
  const db = getDb();
  const token = `ods_live_${crypto.randomBytes(18).toString('hex')}`;
  const key: IntegrationApiKey = {
    id: `key-${uuid().slice(0, 8)}`,
    name: name.trim() || 'App Key',
    prefix: token.slice(0, 14),
    token,
    scopes: scopes?.length ? scopes : ['documents:read', 'documents:write', 'convert', 'builder:run'],
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    'INSERT INTO api_keys (id, name, prefix, token, scopes_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(key.id, key.name, key.prefix, key.token, JSON.stringify(key.scopes), key.createdAt);
  return key;
}

export async function revokeApiKey(id: string): Promise<boolean> {
  seedIntegrationIfNeeded();
  const db = getDb();
  const res = db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export async function addWebhook(url: string, events: string[]): Promise<IntegrationWebhook> {
  seedIntegrationIfNeeded();
  const db = getDb();
  const hook: IntegrationWebhook = {
    id: `wh-${uuid().slice(0, 8)}`,
    url: url.trim(),
    events: events.length ? events : ['document.created', 'document.saved', 'form.submitted'],
    active: true,
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    'INSERT INTO webhooks (id, url, events_json, active, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(hook.id, hook.url, JSON.stringify(hook.events), 1, hook.createdAt);
  return hook;
}

export async function deleteWebhook(id: string): Promise<boolean> {
  seedIntegrationIfNeeded();
  const db = getDb();
  const res = db.prepare('DELETE FROM webhooks WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export async function dispatchWebhookEvent(event: string, payload: Record<string, unknown>): Promise<void> {
  seedIntegrationIfNeeded();
  const db = getDb();
  const webhooks = (db.prepare('SELECT * FROM webhooks WHERE active = 1').all() as Array<Record<string, unknown>>).map(mapWebhook);
  const matching = webhooks.filter((w) => w.events.includes(event) || w.events.includes('*'));
  if (matching.length === 0) return;

  const updateStmt = db.prepare('UPDATE webhooks SET last_triggered_at = ?, last_status = ? WHERE id = ?');
  await Promise.all(
    matching.map(async (hook) => {
      try {
        const res = await fetch(hook.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-OmniDocs-Event': event },
          body: JSON.stringify({ event, timestamp: new Date().toISOString(), payload }),
          signal: AbortSignal.timeout(4000),
        });
        updateStmt.run(new Date().toISOString(), res.status, hook.id);
      } catch {
        updateStmt.run(new Date().toISOString(), 0, hook.id);
      }
    })
  );
}

/**
 * Generates the embeddable client SDK script (/sdk/omnidocs-api.js)
 */
export function buildEmbedSdkScript(origin: string): string {
  return `/* OmniDocs Studio Embeddable Integration SDK v2.0.0 */
(function (global) {
  function DocEditor(containerId, config) {
    var container = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
    if (!container) throw new Error('OmniDocsAPI: container not found: ' + containerId);
    config = config || {};
    var baseUrl = (config.serverUrl || ${JSON.stringify(origin)}).replace(/\\/$/, '');
    var params = new URLSearchParams();
    params.set('embed', '1');
    if (config.documentId) params.set('docId', config.documentId);
    if (config.mode) params.set('mode', config.mode);
    if (config.token) params.set('token', config.token);

    var iframe = document.createElement('iframe');
    iframe.src = baseUrl + '/?' + params.toString();
    iframe.style.width = config.width || '100%';
    iframe.style.height = config.height || '720px';
    iframe.style.border = '1px solid #cbd5e1';
    iframe.style.borderRadius = '8px';
    iframe.setAttribute('allow', 'clipboard-read; clipboard-write');
    container.innerHTML = '';
    container.appendChild(iframe);

    var onMessage = function (ev) {
      if (!ev.data || ev.data.source !== 'omnidocs-studio') return;
      var events = config.events || {};
      if (ev.data.type === 'ready' && typeof events.onDocumentReady === 'function') {
        events.onDocumentReady(ev.data.payload);
      }
      if (ev.data.type === 'saved' && typeof events.onDocumentSaved === 'function') {
        events.onDocumentSaved(ev.data.payload);
      }
    };
    window.addEventListener('message', onMessage);

    return {
      iframe: iframe,
      destroy: function () {
        window.removeEventListener('message', onMessage);
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }
    };
  }

  global.OmniDocsAPI = { version: '2.0.0', DocEditor: DocEditor };
})(typeof window !== 'undefined' ? window : globalThis);
`;
}

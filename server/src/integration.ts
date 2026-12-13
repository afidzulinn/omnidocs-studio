import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { v4 as uuid } from 'uuid';
import type { IntegrationApiKey, IntegrationWebhook } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INT_FILE = path.resolve(__dirname, '../../data/integration.json');

interface IntegrationStore {
  keys: IntegrationApiKey[];
  webhooks: IntegrationWebhook[];
}

async function readStore(): Promise<IntegrationStore> {
  await fs.mkdir(path.dirname(INT_FILE), { recursive: true });
  try {
    const raw = await fs.readFile(INT_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.keys) && Array.isArray(parsed.webhooks)) return parsed;
  } catch {
    // seed default dev key
  }
  const token = `ods_live_${crypto.randomBytes(16).toString('hex')}`;
  const initial: IntegrationStore = {
    keys: [
      {
        id: 'key-default',
        name: 'Default Local Integration Key',
        prefix: token.slice(0, 14),
        token,
        scopes: ['documents:read', 'documents:write', 'convert', 'builder:run', 'rooms:manage'],
        createdAt: new Date().toISOString(),
      },
    ],
    webhooks: [],
  };
  await fs.writeFile(INT_FILE, JSON.stringify(initial, null, 2), 'utf8');
  return initial;
}

async function writeStore(store: IntegrationStore): Promise<void> {
  await fs.mkdir(path.dirname(INT_FILE), { recursive: true });
  await fs.writeFile(INT_FILE, JSON.stringify(store, null, 2), 'utf8');
}

export async function getIntegrationState(): Promise<IntegrationStore> {
  return readStore();
}

export async function createApiKey(name: string, scopes?: string[]): Promise<IntegrationApiKey> {
  const store = await readStore();
  const token = `ods_live_${crypto.randomBytes(18).toString('hex')}`;
  const key: IntegrationApiKey = {
    id: `key-${uuid().slice(0, 8)}`,
    name: name.trim() || 'App Key',
    prefix: token.slice(0, 14),
    token,
    scopes: scopes?.length ? scopes : ['documents:read', 'documents:write', 'convert', 'builder:run'],
    createdAt: new Date().toISOString(),
  };
  store.keys.unshift(key);
  await writeStore(store);
  return key;
}

export async function revokeApiKey(id: string): Promise<boolean> {
  const store = await readStore();
  const next = store.keys.filter((k) => k.id !== id);
  if (next.length === store.keys.length) return false;
  store.keys = next;
  await writeStore(store);
  return true;
}

export async function addWebhook(url: string, events: string[]): Promise<IntegrationWebhook> {
  const store = await readStore();
  const hook: IntegrationWebhook = {
    id: `wh-${uuid().slice(0, 8)}`,
    url: url.trim(),
    events: events.length ? events : ['document.created', 'document.saved', 'form.submitted'],
    active: true,
    createdAt: new Date().toISOString(),
  };
  store.webhooks.unshift(hook);
  await writeStore(store);
  return hook;
}

export async function deleteWebhook(id: string): Promise<boolean> {
  const store = await readStore();
  const next = store.webhooks.filter((w) => w.id !== id);
  if (next.length === store.webhooks.length) return false;
  store.webhooks = next;
  await writeStore(store);
  return true;
}

export async function dispatchWebhookEvent(event: string, payload: Record<string, unknown>): Promise<void> {
  const store = await readStore();
  const matching = store.webhooks.filter((w) => w.active && (w.events.includes(event) || w.events.includes('*')));
  if (matching.length === 0) return;

  let changed = false;
  await Promise.all(
    matching.map(async (hook) => {
      try {
        const res = await fetch(hook.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-OmniDocs-Event': event },
          body: JSON.stringify({ event, timestamp: new Date().toISOString(), payload }),
          signal: AbortSignal.timeout(4000),
        });
        hook.lastTriggeredAt = new Date().toISOString();
        hook.lastStatus = res.status;
        changed = true;
      } catch {
        hook.lastTriggeredAt = new Date().toISOString();
        hook.lastStatus = 0;
        changed = true;
      }
    })
  );
  if (changed) await writeStore(store);
}

/**
 * Generates the embeddable client SDK script (/sdk/omnidocs-api.js)
 * Clean-room equivalent to an embeddable Document Editor API:
 *   new window.OmniDocsAPI.DocEditor("placeholder", { documentId, mode, width, height, events })
 */
export function buildEmbedSdkScript(origin: string): string {
  return `/* OmniDocs Studio Embeddable Integration SDK v1.0.0 */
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

  global.OmniDocsAPI = { version: '1.0.0', DocEditor: DocEditor };
})(typeof window !== 'undefined' ? window : globalThis);
`;
}

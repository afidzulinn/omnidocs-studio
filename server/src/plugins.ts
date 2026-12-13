import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import { DATA_DIR, getDb } from './db.js';
import type { DocumentType, StudioPlugin } from './types.js';

const LEGACY_PLUGINS_FILE = path.join(DATA_DIR, 'plugins.json');

const BUILTIN_PLUGINS: StudioPlugin[] = [
  {
    id: 'plugin-readability',
    name: 'Readability & Word Insights',
    version: '1.0.0',
    description: 'Calculates word count, reading time, sentence density, and readability grade for active documents.',
    author: 'OmniDocs Core',
    category: 'analysis',
    supportedTypes: ['word', 'slide'],
    enabled: true,
    builtIn: true,
    actionLabel: 'Analyze Readability',
  },
  {
    id: 'plugin-snippets',
    name: 'Pro Templates & Snippets',
    version: '1.0.0',
    description: 'One-click insertion of Meeting Minutes, Executive Summary, SWOT Table, and Sign-Off blocks.',
    author: 'OmniDocs Core',
    category: 'templates',
    supportedTypes: ['word'],
    enabled: true,
    builtIn: true,
    actionLabel: 'Insert Snippet',
  },
  {
    id: 'plugin-pii-redactor',
    name: 'PII Scanner & Masker',
    version: '1.0.0',
    description: 'Detects emails, phone numbers, and ID-like tokens inside documents and masks them in one click.',
    author: 'OmniDocs Security',
    category: 'security',
    supportedTypes: ['word', 'cell'],
    enabled: true,
    builtIn: true,
    actionLabel: 'Scan & Mask PII',
  },
  {
    id: 'plugin-qr-stamp',
    name: 'QR / Verification Badge',
    version: '1.0.0',
    description: 'Generates and inserts an inline SVG document verification stamp into documents or presentations.',
    author: 'OmniDocs Core',
    category: 'productivity',
    supportedTypes: ['word', 'slide'],
    enabled: true,
    builtIn: true,
    actionLabel: 'Insert Verification Badge',
  },
  {
    id: 'plugin-source-inspector',
    name: 'HTML / JSON Source Inspector',
    version: '1.0.0',
    description: 'Inspect and copy raw underlying HTML/JSON structure of any active document.',
    author: 'OmniDocs DevTools',
    category: 'productivity',
    supportedTypes: ['word', 'cell', 'slide', 'pdf', 'form'],
    enabled: true,
    builtIn: true,
    actionLabel: 'Inspect Source',
  },
  {
    id: 'plugin-ai-copilot',
    name: 'AI Agent Bridge',
    version: '1.0.0',
    description: 'Connects editor selections directly to the built-in AI Agent drawer (local or OpenAI/Ollama endpoint).',
    author: 'OmniDocs AI',
    category: 'ai',
    supportedTypes: ['word', 'cell', 'slide', 'form'],
    enabled: true,
    builtIn: true,
    actionLabel: 'Open AI Agent',
  },
];

function seedPluginsIfNeeded(): void {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM plugins').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  let source = BUILTIN_PLUGINS;
  if (fs.existsSync(LEGACY_PLUGINS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(LEGACY_PLUGINS_FILE, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) source = parsed as StudioPlugin[];
    } catch {
      // fallback
    }
  }

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO plugins
      (id, name, version, description, author, category, supported_types_json, enabled, built_in, action_label, webhook_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const p of source) {
    stmt.run(
      p.id,
      p.name,
      p.version,
      p.description,
      p.author,
      p.category,
      JSON.stringify(p.supportedTypes || []),
      p.enabled ? 1 : 0,
      p.builtIn ? 1 : 0,
      p.actionLabel,
      p.webhookUrl ?? null
    );
  }
}

function mapPlugin(row: Record<string, unknown>): StudioPlugin {
  return {
    id: String(row.id),
    name: String(row.name),
    version: String(row.version),
    description: String(row.description),
    author: String(row.author),
    category: row.category as StudioPlugin['category'],
    supportedTypes: JSON.parse(String(row.supported_types_json || '[]')) as DocumentType[],
    enabled: Boolean(row.enabled),
    builtIn: Boolean(row.built_in),
    actionLabel: String(row.action_label),
    webhookUrl: row.webhook_url ? String(row.webhook_url) : undefined,
  };
}

export async function listPlugins(): Promise<StudioPlugin[]> {
  seedPluginsIfNeeded();
  const db = getDb();
  const rows = db.prepare('SELECT * FROM plugins ORDER BY built_in DESC, rowid ASC').all() as Array<Record<string, unknown>>;
  return rows.map(mapPlugin);
}

export async function togglePlugin(id: string, enabled: boolean): Promise<StudioPlugin | null> {
  seedPluginsIfNeeded();
  const db = getDb();
  const res = db.prepare('UPDATE plugins SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  if (Number(res.changes) === 0) return null;
  const row = db.prepare('SELECT * FROM plugins WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapPlugin(row) : null;
}

export async function installCustomPlugin(input: {
  name: string;
  version?: string;
  description?: string;
  author?: string;
  category?: StudioPlugin['category'];
  supportedTypes?: DocumentType[];
  actionLabel?: string;
  webhookUrl?: string;
}): Promise<StudioPlugin> {
  seedPluginsIfNeeded();
  const db = getDb();
  const plugin: StudioPlugin = {
    id: `plugin-${uuid().slice(0, 8)}`,
    name: input.name.trim(),
    version: input.version || '1.0.0',
    description: input.description || 'Custom user-installed plugin extension.',
    author: input.author || 'Custom Author',
    category: input.category || 'productivity',
    supportedTypes: input.supportedTypes?.length ? input.supportedTypes : ['word', 'cell', 'slide', 'pdf', 'form'],
    enabled: true,
    builtIn: false,
    actionLabel: input.actionLabel || 'Run Plugin',
    webhookUrl: input.webhookUrl,
  };
  db.prepare(
    `INSERT INTO plugins
      (id, name, version, description, author, category, supported_types_json, enabled, built_in, action_label, webhook_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    plugin.id,
    plugin.name,
    plugin.version,
    plugin.description,
    plugin.author,
    plugin.category,
    JSON.stringify(plugin.supportedTypes),
    1,
    0,
    plugin.actionLabel,
    plugin.webhookUrl ?? null
  );
  return plugin;
}

export async function uninstallPlugin(id: string): Promise<boolean> {
  seedPluginsIfNeeded();
  const db = getDb();
  const row = db.prepare('SELECT built_in FROM plugins WHERE id = ?').get(id) as { built_in?: number } | undefined;
  if (!row || row.built_in) return false;
  const res = db.prepare('DELETE FROM plugins WHERE id = ? AND built_in = 0').run(id);
  return Number(res.changes) > 0;
}

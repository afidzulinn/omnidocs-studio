import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuid } from 'uuid';
import type { DocumentType, StudioPlugin } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGINS_FILE = path.resolve(__dirname, '../../data/plugins.json');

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

async function readPlugins(): Promise<StudioPlugin[]> {
  await fs.mkdir(path.dirname(PLUGINS_FILE), { recursive: true });
  try {
    const raw = await fs.readFile(PLUGINS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // seed defaults
  }
  await fs.writeFile(PLUGINS_FILE, JSON.stringify(BUILTIN_PLUGINS, null, 2), 'utf8');
  return BUILTIN_PLUGINS;
}

async function writePlugins(plugins: StudioPlugin[]): Promise<void> {
  await fs.mkdir(path.dirname(PLUGINS_FILE), { recursive: true });
  await fs.writeFile(PLUGINS_FILE, JSON.stringify(plugins, null, 2), 'utf8');
}

export async function listPlugins(): Promise<StudioPlugin[]> {
  return readPlugins();
}

export async function togglePlugin(id: string, enabled: boolean): Promise<StudioPlugin | null> {
  const plugins = await readPlugins();
  const target = plugins.find((p) => p.id === id);
  if (!target) return null;
  target.enabled = enabled;
  await writePlugins(plugins);
  return target;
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
  const plugins = await readPlugins();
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
  plugins.push(plugin);
  await writePlugins(plugins);
  return plugin;
}

export async function uninstallPlugin(id: string): Promise<boolean> {
  const plugins = await readPlugins();
  const target = plugins.find((p) => p.id === id);
  if (!target || target.builtIn) return false;
  await writePlugins(plugins.filter((p) => p.id !== id));
  return true;
}

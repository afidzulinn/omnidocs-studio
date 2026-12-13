import type {
  DocSpaceRoom,
  DocumentType,
  IntegrationApiKey,
  IntegrationWebhook,
  RoomMember,
  RoomType,
  StudioContent,
  StudioDocument,
  StudioDocumentMeta,
  StudioPlugin,
} from './types';

const API_BASE = '/api';

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

// Pillar 1: Documents
export async function fetchDocuments(roomId?: string): Promise<StudioDocumentMeta[]> {
  const q = roomId ? `?roomId=${encodeURIComponent(roomId)}` : '';
  const data = await jsonFetch<{ documents: StudioDocumentMeta[] }>(`${API_BASE}/documents${q}`);
  return data.documents;
}

export async function fetchDocument(id: string): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents/${id}`);
  return data.document;
}

export async function createDocument(params: {
  title?: string;
  type: DocumentType;
  extension?: string;
  roomId?: string;
}): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return data.document;
}

export async function uploadDocument(file: File, roomId?: string): Promise<StudioDocument> {
  const form = new FormData();
  form.append('file', file);
  if (roomId) form.append('roomId', roomId);
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents/upload`, {
    method: 'POST',
    body: form,
  });
  return data.document;
}

export async function saveDocument(
  id: string,
  content: StudioContent,
  snapshotLabel?: string
): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, snapshotLabel }),
  });
  return data.document;
}

export async function patchDocument(
  id: string,
  patch: Partial<Pick<StudioDocument, 'title' | 'favorite' | 'comments' | 'roomId'>>
): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return data.document;
}

export async function deleteDocument(id: string): Promise<void> {
  await jsonFetch<{ deleted: boolean }>(`${API_BASE}/documents/${id}`, { method: 'DELETE' });
}

export function getExportUrl(id: string, format: string): string {
  return `${API_BASE}/documents/${id}/export?format=${encodeURIComponent(format)}`;
}

export function getRawPdfUrl(id: string): string {
  return `${API_BASE}/documents/${id}/raw`;
}

// Pillar 2: DocSpace Rooms, Forms & AI Agents
export async function fetchRooms(): Promise<DocSpaceRoom[]> {
  const data = await jsonFetch<{ rooms: DocSpaceRoom[] }>(`${API_BASE}/rooms`);
  return data.rooms;
}

export async function createRoomApi(input: {
  name: string;
  description?: string;
  roomType: RoomType;
  color?: string;
}): Promise<DocSpaceRoom> {
  const data = await jsonFetch<{ room: DocSpaceRoom }>(`${API_BASE}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.room;
}

export async function addRoomMemberApi(roomId: string, member: Omit<RoomMember, 'id'>): Promise<DocSpaceRoom> {
  const data = await jsonFetch<{ room: DocSpaceRoom }>(`${API_BASE}/rooms/${roomId}/members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(member),
  });
  return data.room;
}

export async function deleteRoomApi(roomId: string): Promise<void> {
  await jsonFetch<{ deleted: boolean }>(`${API_BASE}/rooms/${roomId}`, { method: 'DELETE' });
}

export async function submitFormApi(
  docId: string,
  submittedBy: string,
  answers: Record<string, string | boolean>
): Promise<{ document: StudioDocument }> {
  return jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents/${docId}/submissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ submittedBy, answers }),
  });
}

export async function runAiAgentApi(payload: {
  agent: 'summarize' | 'rewrite' | 'action-items' | 'formula' | 'slide-outline' | 'chat';
  prompt: string;
  contextText?: string;
  externalConfig?: { endpoint?: string; apiKey?: string; model?: string };
}): Promise<{ agent: string; mode: string; output: string; insertableHtml?: string }> {
  return jsonFetch(`${API_BASE}/ai/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

// Pillar 4: Document Builder
export interface BuilderTemplateDto {
  id: string;
  name: string;
  description: string;
  targetType: 'word' | 'cell' | 'slide';
  defaultExtension: string;
  sampleData: Record<string, unknown>;
  blueprint: Record<string, unknown>;
}

export async function fetchBuilderTemplates(): Promise<BuilderTemplateDto[]> {
  const data = await jsonFetch<{ templates: BuilderTemplateDto[] }>(`${API_BASE}/builder/templates`);
  return data.templates;
}

export async function runBuilderApi(payload: {
  templateId?: string;
  targetType: 'word' | 'cell' | 'slide';
  title?: string;
  roomId?: string;
  data: Record<string, unknown>;
  blueprint?: Record<string, unknown>;
}): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/builder/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return data.document;
}

// Pillar 5: Standalone Document Converter
export async function convertFileStandaloneApi(file: File, targetFormat: string): Promise<{ blob: Blob; filename: string }> {
  const form = new FormData();
  form.append('file', file);
  form.append('targetFormat', targetFormat);
  const res = await fetch(`${API_BASE}/convert`, { method: 'POST', body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Conversion failed');
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename="?([^"]+)"?/i);
  const filename = m ? decodeURIComponent(m[1]) : `converted.${targetFormat}`;
  return { blob: await res.blob(), filename };
}

// Pillar 6: Plugins
export async function fetchPlugins(): Promise<StudioPlugin[]> {
  const data = await jsonFetch<{ plugins: StudioPlugin[] }>(`${API_BASE}/plugins`);
  return data.plugins;
}

export async function togglePluginApi(id: string, enabled: boolean): Promise<StudioPlugin> {
  const data = await jsonFetch<{ plugin: StudioPlugin }>(`${API_BASE}/plugins/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  return data.plugin;
}

export async function installPluginApi(payload: {
  name: string;
  description?: string;
  author?: string;
  category?: StudioPlugin['category'];
  actionLabel?: string;
  webhookUrl?: string;
}): Promise<StudioPlugin> {
  const data = await jsonFetch<{ plugin: StudioPlugin }>(`${API_BASE}/plugins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return data.plugin;
}

export async function uninstallPluginApi(id: string): Promise<void> {
  await jsonFetch(`${API_BASE}/plugins/${id}`, { method: 'DELETE' });
}

// Pillar 7: Integration API
export async function fetchIntegrationState(): Promise<{
  keys: IntegrationApiKey[];
  webhooks: IntegrationWebhook[];
}> {
  return jsonFetch(`${API_BASE}/integration`);
}

export async function createApiKeyApi(name: string): Promise<IntegrationApiKey> {
  const data = await jsonFetch<{ key: IntegrationApiKey }>(`${API_BASE}/integration/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return data.key;
}

export async function revokeApiKeyApi(id: string): Promise<void> {
  await jsonFetch(`${API_BASE}/integration/keys/${id}`, { method: 'DELETE' });
}

export async function addWebhookApi(url: string, events: string[]): Promise<IntegrationWebhook> {
  const data = await jsonFetch<{ webhook: IntegrationWebhook }>(`${API_BASE}/integration/webhooks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, events }),
  });
  return data.webhook;
}

export async function deleteWebhookApi(id: string): Promise<void> {
  await jsonFetch(`${API_BASE}/integration/webhooks/${id}`, { method: 'DELETE' });
}

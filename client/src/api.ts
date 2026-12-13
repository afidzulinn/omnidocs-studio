import type {
  AuthUser,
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
  VersionDiffResult,
} from './types';

const API_BASE = '/api';
const TOKEN_STORAGE_KEY = 'omnidocs_auth_token';

export function getAuthToken(): string | null {
  const urlToken = new URLSearchParams(window.location.search).get('token');
  if (urlToken) return urlToken;
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function authHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  const token = getAuthToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: authHeaders(init?.headers),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

// Authentication
export async function loginApi(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
  const data = await jsonFetch<{ user: AuthUser; token: string }>(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export async function registerApi(
  name: string,
  email: string,
  password: string
): Promise<{ user: AuthUser; token: string }> {
  const data = await jsonFetch<{ user: AuthUser; token: string }>(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export async function fetchMeApi(): Promise<{
  kind: 'user' | 'apikey';
  user: AuthUser | null;
  roomRoles: Record<string, string>;
}> {
  return jsonFetch(`${API_BASE}/auth/me`);
}

// Pillar 1: Documents
export async function fetchDocuments(roomId?: string): Promise<StudioDocumentMeta[]> {
  const q = roomId ? `?roomId=${encodeURIComponent(roomId)}` : '';
  const data = await jsonFetch<{ documents: StudioDocumentMeta[] }>(`${API_BASE}/documents${q}`);
  return data.documents;
}

export async function fetchDocumentWithPermission(id: string): Promise<{
  document: StudioDocument;
  canWrite: boolean;
  role: string;
}> {
  const data = await jsonFetch<{
    document: StudioDocument;
    permission?: { role: string; canWrite: boolean };
  }>(`${API_BASE}/documents/${id}`);
  return {
    document: data.document,
    canWrite: data.permission?.canWrite ?? true,
    role: data.permission?.role ?? 'admin',
  };
}

export async function fetchDocument(id: string): Promise<StudioDocument> {
  const res = await fetchDocumentWithPermission(id);
  return res.document;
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

// Version History: Preview / Diff / Restore
export async function fetchVersionDiffApi(
  docId: string,
  versionId: string,
  compareTo?: string
): Promise<VersionDiffResult> {
  const q = compareTo ? `?compareTo=${encodeURIComponent(compareTo)}` : '';
  return jsonFetch<VersionDiffResult>(`${API_BASE}/documents/${docId}/versions/${versionId}${q}`);
}

export async function restoreVersionApi(docId: string, versionId: string): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(
    `${API_BASE}/documents/${docId}/versions/${versionId}/restore`,
    { method: 'POST' }
  );
  return data.document;
}

export function getExportUrl(id: string, format: string): string {
  const token = getAuthToken();
  const qs = new URLSearchParams({ format });
  if (token) qs.set('token', token);
  return `${API_BASE}/documents/${id}/export?${qs.toString()}`;
}

export function getRawPdfUrl(id: string): string {
  const token = getAuthToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${API_BASE}/documents/${id}/raw${qs}`;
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

export async function streamAiAgentApi(
  payload: {
    agent: 'summarize' | 'rewrite' | 'action-items' | 'formula' | 'slide-outline' | 'chat';
    prompt: string;
    contextText?: string;
    externalConfig?: { endpoint?: string; apiKey?: string; model?: string };
  },
  onChunk: (chunk: string) => void
): Promise<{ agent: string; mode: string; output: string; insertableHtml?: string }> {
  const res = await fetch(`${API_BASE}/ai/stream`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) throw new Error(`Stream request failed (${res.status})`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: { agent: string; mode: string; output: string; insertableHtml?: string } = {
    agent: payload.agent,
    mode: 'local-engine',
    output: '',
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';
    for (const block of lines) {
      const m = block.match(/^data:\s*(.+)$/m);
      if (!m) continue;
      const evt = JSON.parse(m[1]) as {
        type: string;
        chunk?: string;
        result?: { agent: string; mode: string; output: string; insertableHtml?: string };
        error?: string;
      };
      if (evt.type === 'chunk' && evt.chunk) onChunk(evt.chunk);
      if (evt.type === 'done' && evt.result) finalResult = evt.result;
      if (evt.type === 'error') throw new Error(evt.error || 'AI stream error');
    }
  }
  return finalResult;
}

export async function runRoomRagApi(roomId: string | undefined, query: string): Promise<{
  answer: string;
  citations: Array<{ docId: string; title: string; type: string; score: number; snippet: string }>;
}> {
  return jsonFetch(`${API_BASE}/ai/room-rag`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId, query }),
  });
}

export async function createEmbedTokenApi(docId: string, mode: 'view' | 'edit' = 'view') {
  return jsonFetch<{ token: string; docId: string; mode: string }>(`${API_BASE}/integration/embed-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docId, mode }),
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
  const res = await fetch(`${API_BASE}/convert`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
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

// Enterprise Premium & Guest Routes
export async function fetchBrandingApi(): Promise<import('./types').WorkspaceBranding> {
  const res = await fetch(`${API_BASE}/public/branding`);
  if (!res.ok) throw new Error('Failed to load branding');
  const data = (await res.json()) as { branding: import('./types').WorkspaceBranding };
  return data.branding;
}

export async function updateBrandingApi(
  patch: Partial<import('./types').WorkspaceBranding>
): Promise<import('./types').WorkspaceBranding> {
  const data = await jsonFetch<{ branding: import('./types').WorkspaceBranding }>(`${API_BASE}/enterprise/branding`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return data.branding;
}

export async function fetchAuditLogsApi(limit = 100): Promise<import('./types').AuditLogEntry[]> {
  const data = await jsonFetch<{ logs: import('./types').AuditLogEntry[] }>(
    `${API_BASE}/enterprise/audit-logs?limit=${limit}`
  );
  return data.logs;
}

export async function compareDocumentsApi(sourceDocId: string, targetDocId: string) {
  return jsonFetch<{
    source: { id: string; title: string; type: string };
    target: { id: string; title: string; type: string };
    summary: { added: number; removed: number; unchanged: number };
    lines: import('./types').VersionDiffLine[];
  }>(`${API_BASE}/documents/compare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceDocId, targetDocId }),
  });
}

export async function runMailMergeApi(
  docId: string,
  records: Array<Record<string, string>>,
  createDocs = false
) {
  return jsonFetch<{
    count: number;
    results: Array<{ index: number; title: string; html: string; documentId?: string }>;
  }>(`${API_BASE}/documents/${docId}/mail-merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ records, createDocs }),
  });
}

export async function mergePdfsApi(docIds: string[], title?: string, roomId?: string): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/pdf/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docIds, title, roomId }),
  });
  return data.document;
}

export async function splitPdfApi(docId: string, pages: number[], title?: string): Promise<StudioDocument> {
  const data = await jsonFetch<{ document: StudioDocument }>(`${API_BASE}/documents/${docId}/pdf/split`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages, title }),
  });
  return data.document;
}

export async function sealPdfApi(
  docId: string,
  payload: { signerName?: string; signerEmail?: string; reason?: string }
): Promise<{ document: StudioDocument; seal: import('./types').PdfDigitalSeal }> {
  return jsonFetch(`${API_BASE}/documents/${docId}/pdf/seal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function fetchPublicRoomApi(shareToken: string) {
  const res = await fetch(`${API_BASE}/public/rooms/${encodeURIComponent(shareToken)}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Room not found');
  return res.json() as Promise<{
    room: { id: string; name: string; description: string; roomType: string; color: string };
    documents: Array<{ id: string; title: string; type: DocumentType; extension: string; updatedAt: string }>;
  }>;
}

export async function fetchPublicFormApi(docId: string) {
  const res = await fetch(`${API_BASE}/public/forms/${encodeURIComponent(docId)}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Form not found');
  return res.json() as Promise<{
    form: { id: string; title: string; description: string; fields: import('./types').FormField[] };
  }>;
}

export async function submitPublicFormApi(
  docId: string,
  submittedBy: string,
  answers: Record<string, string | boolean>
) {
  const res = await fetch(`${API_BASE}/public/forms/${encodeURIComponent(docId)}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ submittedBy, answers }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Submission failed');
  return res.json() as Promise<{ submitted: boolean; submissionId: string }>;
}

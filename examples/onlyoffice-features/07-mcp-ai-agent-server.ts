/**
 * 07. Minimal MCP Server for AI Agents (Docs & Rooms Tools) — Copy-Paste Ready
 * Clean-room equivalent inspired by:
 *   - ONLYOFFICE/docspace-mcp (MIT, REA ev_abb7b348b0032995070dc4d2b8cf5356f09d7d90749b8f57747ca544b651b0fe)
 *   - ONLYOFFICE/docs-mcp (MIT)
 *
 * Exposes JSON-RPC 2.0 MCP tools over stdio or HTTP so AI coding agents can list rooms,
 * create documents, inspect version diffs, and run AI summarization.
 */

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

export function createOmniDocsMcpToolset(opts: {
  serverUrl: string;
  apiKeyOrJwt: string;
}): McpToolDefinition[] {
  const base = opts.serverUrl.replace(/\/$/, '');
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKeyOrJwt}`,
  };

  async function api(path: string, init?: RequestInit) {
    const res = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init?.headers } });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    return res.json();
  }

  return [
    {
      name: 'rooms_list',
      description: 'List all accessible DocSpace rooms and your role in each room.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => api('/api/rooms'),
    },
    {
      name: 'files_list',
      description: 'List documents in the workspace or filtered by roomId.',
      inputSchema: {
        type: 'object',
        properties: { roomId: { type: 'string', description: 'Optional room ID filter' } },
      },
      execute: (args) =>
        api(args.roomId ? `/api/documents?roomId=${encodeURIComponent(String(args.roomId))}` : '/api/documents'),
    },
    {
      name: 'files_create',
      description: 'Create a new Word, Spreadsheet, Presentation, PDF, or Form document.',
      inputSchema: {
        type: 'object',
        required: ['title', 'type'],
        properties: {
          title: { type: 'string' },
          type: { type: 'string', enum: ['word', 'cell', 'slide', 'pdf', 'form'] },
          roomId: { type: 'string' },
        },
      },
      execute: (args) => api('/api/documents', { method: 'POST', body: JSON.stringify(args) }),
    },
    {
      name: 'files_diff_version',
      description: 'Compare a historical document snapshot against the current working version.',
      inputSchema: {
        type: 'object',
        required: ['documentId', 'versionId'],
        properties: {
          documentId: { type: 'string' },
          versionId: { type: 'string' },
        },
      },
      execute: (args) => api(`/api/documents/${args.documentId}/versions/${args.versionId}`),
    },
    {
      name: 'files_restore_version',
      description: 'Restore a document to a previous snapshot version.',
      inputSchema: {
        type: 'object',
        required: ['documentId', 'versionId'],
        properties: {
          documentId: { type: 'string' },
          versionId: { type: 'string' },
        },
      },
      execute: (args) =>
        api(`/api/documents/${args.documentId}/versions/${args.versionId}/restore`, { method: 'POST' }),
    },
  ];
}

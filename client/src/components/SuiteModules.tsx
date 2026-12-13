import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Code2,
  Copy,
  Download,
  FolderKanban,
  KeyRound,
  Monitor,
  Play,
  Plug,
  Plus,
  Trash2,
  UserPlus,
  Webhook,
  Wand2,
} from 'lucide-react';
import type {
  DocSpaceRoom,
  IntegrationApiKey,
  IntegrationWebhook,
  RoomType,
  StudioDocument,
  StudioDocumentMeta,
  StudioPlugin,
} from '../types';
import {
  addRoomMemberApi,
  addWebhookApi,
  convertFileStandaloneApi,
  createApiKeyApi,
  createRoomApi,
  deleteRoomApi,
  deleteWebhookApi,
  fetchBuilderTemplates,
  fetchIntegrationState,
  installPluginApi,
  revokeApiKeyApi,
  runBuilderApi,
  togglePluginApi,
  uninstallPluginApi,
  type BuilderTemplateDto,
} from '../api';

/* ============================================================
   PILLAR 2: DOCSPACE ROOMS PANEL
   ============================================================ */
export const RoomsPanel: React.FC<{
  rooms: DocSpaceRoom[];
  docs: StudioDocumentMeta[];
  onRefreshRooms: () => void;
  onOpenDoc: (id: string) => void;
  onCreateInRoom: (roomId: string, type: 'word' | 'cell' | 'slide' | 'pdf' | 'form') => void;
  onToast: (msg: string) => void;
}> = ({ rooms, docs, onRefreshRooms, onOpenDoc, onCreateInRoom, onToast }) => {
  const [selectedRoomId, setSelectedRoomId] = useState<string>(rooms[0]?.id || '');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newType, setNewType] = useState<RoomType>('collaboration');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'admin' | 'editor' | 'filler' | 'viewer'>('editor');

  const activeRoom = rooms.find((r) => r.id === selectedRoomId) || rooms[0];
  const roomDocs = docs.filter((d) => d.roomId === activeRoom?.id);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const room = await createRoomApi({ name: newName, description: newDesc, roomType: newType });
    setNewName('');
    setNewDesc('');
    setSelectedRoomId(room.id);
    onRefreshRooms();
    onToast(`Room "${room.name}" created`);
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !memberEmail.trim()) return;
    await addRoomMemberApi(activeRoom.id, {
      name: memberEmail.split('@')[0],
      email: memberEmail.trim(),
      role: memberRole,
    });
    setMemberEmail('');
    onRefreshRooms();
    onToast(`Invited ${memberEmail} as ${memberRole}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FolderKanban className="w-5 h-5 text-blue-600" /> DocSpace Rooms
          </h2>
          <p className="text-xs text-slate-500">Organize files into Collaboration, Public, Form-Filling, or Custom rooms with role-based access.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Rooms list + Create */}
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Your Rooms ({rooms.length})
            </div>
            {rooms.map((room) => (
              <div
                key={room.id}
                onClick={() => setSelectedRoomId(room.id)}
                className={`p-3 rounded-lg border cursor-pointer transition flex items-start justify-between gap-2 ${
                  activeRoom?.id === room.id
                    ? 'border-blue-500 bg-blue-50/50'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-slate-900 truncate">{room.name}</div>
                  <div className="text-[11px] text-slate-500 capitalize">
                    {room.roomType} · {docs.filter((d) => d.roomId === room.id).length} files · {room.members.length} members
                  </div>
                </div>
                {rooms.length > 1 && (
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      await deleteRoomApi(room.id);
                      onRefreshRooms();
                      onToast('Room deleted');
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateRoom} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5 text-xs">
            <div className="font-semibold text-slate-800">Create New Room</div>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Room name (e.g. Legal Contracts)"
              required
              className="w-full border border-slate-200 rounded px-2.5 py-1.5"
            />
            <input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Description..."
              className="w-full border border-slate-200 rounded px-2.5 py-1.5"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as RoomType)}
              className="w-full border border-slate-200 rounded px-2.5 py-1.5 bg-white"
            >
              <option value="collaboration">Collaboration Room</option>
              <option value="form-filling">Form Filling Room</option>
              <option value="public">Public Share Room</option>
              <option value="custom">Custom Room</option>
            </select>
            <button type="submit" className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700">
              <Plus className="w-3.5 h-3.5" /> Create Room
            </button>
          </form>
        </div>

        {/* Right: Active Room Details */}
        {activeRoom && (
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] uppercase font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                    {activeRoom.roomType}
                  </span>
                  <h3 className="text-lg font-bold text-slate-900 mt-1">{activeRoom.name}</h3>
                  <p className="text-xs text-slate-500">{activeRoom.description || 'No description'}</p>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(`${window.location.origin}/?room=${activeRoom.shareToken}`);
                    onToast('Room share link copied!');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Share Link
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 text-xs">
                {(['word', 'cell', 'slide', 'pdf', 'form'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => onCreateInRoom(activeRoom.id, t)}
                    className="px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-900 hover:text-white font-medium capitalize transition"
                  >
                    + New {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Room Files */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Files in {activeRoom.name} ({roomDocs.length})
              </div>
              {roomDocs.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No files in this room yet. Create one using the buttons above.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {roomDocs.map((d) => (
                    <div
                      key={d.id}
                      onClick={() => onOpenDoc(d.id)}
                      className="py-2.5 px-2 flex items-center justify-between hover:bg-slate-50 rounded cursor-pointer text-xs"
                    >
                      <span className="font-medium text-slate-800">{d.title}.{d.extension}</span>
                      <span className="text-slate-400">{new Date(d.updatedAt).toLocaleDateString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Room Members */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3 text-xs">
              <div className="font-semibold uppercase tracking-wider text-slate-500">
                Room Members &amp; Roles ({activeRoom.members.length})
              </div>
              <div className="space-y-1.5">
                {activeRoom.members.map((m) => (
                  <div key={m.id} className="flex items-center justify-between py-1.5 px-2.5 rounded bg-slate-50">
                    <div>
                      <span className="font-semibold text-slate-800">{m.name}</span>{' '}
                      <span className="text-slate-400">({m.email})</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-medium capitalize">
                      {m.role}
                    </span>
                  </div>
                ))}
              </div>
              <form onSubmit={handleInvite} className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <input
                  type="email"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="member@company.com"
                  required
                  className="flex-1 border border-slate-200 rounded px-2.5 py-1.5"
                />
                <select
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value as typeof memberRole)}
                  className="border border-slate-200 rounded px-2 py-1.5 bg-white"
                >
                  <option value="editor">Editor</option>
                  <option value="filler">Form Filler</option>
                  <option value="viewer">Viewer</option>
                  <option value="admin">Admin</option>
                </select>
                <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-900 text-white font-semibold">
                  <UserPlus className="w-3.5 h-3.5" /> Invite
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================
   PILLAR 4: DOCUMENT BUILDER PANEL
   ============================================================ */
export const DocBuilderPanel: React.FC<{
  onGenerated: (doc: StudioDocument) => void;
  onToast: (msg: string) => void;
}> = ({ onGenerated, onToast }) => {
  const [templates, setTemplates] = useState<BuilderTemplateDto[]>([]);
  const [selected, setSelected] = useState<BuilderTemplateDto | null>(null);
  const [jsonInput, setJsonInput] = useState('{}');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    fetchBuilderTemplates().then((list) => {
      setTemplates(list);
      if (list[0]) {
        setSelected(list[0]);
        setJsonInput(JSON.stringify(list[0].sampleData, null, 2));
      }
    });
  }, []);

  const handleRun = async () => {
    if (!selected) return;
    setRunning(true);
    try {
      const parsed = JSON.parse(jsonInput);
      const doc = await runBuilderApi({
        templateId: selected.id,
        targetType: selected.targetType,
        data: parsed,
        blueprint: selected.blueprint,
      });
      onToast(`Generated ${doc.title}.${doc.extension}`);
      onGenerated(doc);
    } catch (err) {
      onToast(`Builder error: ${(err as Error).message}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Wand2 className="w-5 h-5 text-indigo-600" /> Document Builder (Automated Generation)
        </h2>
        <p className="text-xs text-slate-500">
          Generate real <code>.docx</code>, <code>.xlsx</code>, or <code>.pptx</code> documents automatically from structured JSON payloads or API calls (<code>POST /api/builder/run</code>).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="space-y-2.5">
          {templates.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => {
                setSelected(tpl);
                setJsonInput(JSON.stringify(tpl.sampleData, null, 2));
              }}
              className={`w-full text-left p-4 rounded-xl border transition ${
                selected?.id === tpl.id
                  ? 'border-indigo-500 bg-indigo-50/60 shadow-xs'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-slate-900">{tpl.name}</span>
                <span className="text-[11px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  .{tpl.defaultExtension}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">{tpl.description}</p>
            </button>
          ))}
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-sm text-slate-900">{selected?.name || 'Select a Template'}</div>
              <div className="text-xs text-slate-500">Edit JSON variables below and click Generate to compile a live editable document.</div>
            </div>
            <button
              onClick={handleRun}
              disabled={running || !selected}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Play className="w-3.5 h-3.5" /> {running ? 'Generating...' : 'Generate & Open'}
            </button>
          </div>

          <textarea
            rows={14}
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            className="w-full font-mono text-xs bg-slate-950 text-emerald-300 p-4 rounded-lg border border-slate-800 outline-none"
          />

          <div className="text-[11px] text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono overflow-x-auto">
            curl -X POST {window.location.origin}/api/builder/run -H &quot;Content-Type: application/json&quot; -d &apos;{`{"templateId":"${selected?.id || 'tpl-invoice'}","targetType":"${selected?.targetType || 'word'}","data":{...}}`}&apos;
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================
   PILLAR 5: STANDALONE DOCUMENT CONVERTER PANEL
   ============================================================ */
export const ConverterPanel: React.FC<{ onToast: (msg: string) => void }> = ({ onToast }) => {
  const [file, setFile] = useState<File | null>(null);
  const [targetFormat, setTargetFormat] = useState('pdf');
  const [converting, setConverting] = useState(false);

  const handleConvert = async () => {
    if (!file) return;
    setConverting(true);
    try {
      const { blob, filename } = await convertFileStandaloneApi(file, targetFormat);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Converted & downloaded ${filename}`);
    } catch (err) {
      onToast(`Conversion error: ${(err as Error).message}`);
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <ArrowRightLeft className="w-5 h-5 text-emerald-600" /> Universal Document Converter
        </h2>
        <p className="text-xs text-slate-500">
          Convert files on-the-fly via <code>POST /api/convert</code> between DOCX, XLSX, PPTX, PDF, CSV, HTML, Markdown, TXT, RTF, and JSON.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
        <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50">
          <input
            type="file"
            accept=".docx,.xlsx,.pptx,.pdf,.csv,.tsv,.md,.html,.htm,.txt,.rtf,.json"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="text-xs"
          />
          {file && (
            <div className="mt-2 text-xs font-semibold text-slate-800">
              Selected: {file.name} ({(file.size / 1024).toFixed(1)} KB)
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-semibold text-slate-700">Target Output Format:</label>
          <select
            value={targetFormat}
            onChange={(e) => setTargetFormat(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white font-semibold uppercase"
          >
            <option value="pdf">PDF (.pdf)</option>
            <option value="docx">Word (.docx)</option>
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="pptx">PowerPoint (.pptx)</option>
            <option value="csv">CSV (.csv)</option>
            <option value="html">HTML (.html)</option>
            <option value="md">Markdown (.md)</option>
            <option value="txt">Plain Text (.txt)</option>
            <option value="json">JSON (.json)</option>
          </select>

          <button
            onClick={handleConvert}
            disabled={!file || converting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" /> {converting ? 'Converting...' : 'Convert & Download'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================
   PILLAR 6: PLUGINS MARKETPLACE PANEL
   ============================================================ */
export const PluginsMarketplacePanel: React.FC<{
  plugins: StudioPlugin[];
  onRefresh: () => void;
  onToast: (msg: string) => void;
}> = ({ plugins, onRefresh, onToast }) => {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [actionLabel, setActionLabel] = useState('Run Extension');

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await installPluginApi({ name, description: desc, actionLabel });
    setName('');
    setDesc('');
    onRefresh();
    onToast(`Installed plugin "${name}"`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Plug className="w-5 h-5 text-teal-600" /> Editor Plugins &amp; Extensions
        </h2>
        <p className="text-xs text-slate-500">
          Enable built-in extensions or install custom plugins. Enabled plugins appear inside the Plugins drawer of every open editor.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {plugins.map((p) => (
          <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-slate-900">{p.name}</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  v{p.version}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">{p.description}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {p.supportedTypes.map((t) => (
                  <span key={t} className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 font-medium">
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={p.enabled}
                  onChange={async (e) => {
                    await togglePluginApi(p.id, e.target.checked);
                    onRefresh();
                    onToast(`${p.name} ${e.target.checked ? 'enabled' : 'disabled'}`);
                  }}
                />
                <span>{p.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
              {!p.builtIn && (
                <button
                  onClick={async () => {
                    await uninstallPluginApi(p.id);
                    onRefresh();
                    onToast('Plugin uninstalled');
                  }}
                  className="text-red-500 hover:text-red-700"
                >
                  Uninstall
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={handleInstall} className="max-w-xl bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5 text-xs">
        <div className="font-semibold text-slate-800">Install Custom Plugin Manifest</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Plugin name" required className="border border-slate-200 rounded px-2.5 py-1.5" />
          <input value={actionLabel} onChange={(e) => setActionLabel(e.target.value)} placeholder="Button label" className="border border-slate-200 rounded px-2.5 py-1.5" />
        </div>
        <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What does this plugin do?" className="w-full border border-slate-200 rounded px-2.5 py-1.5" />
        <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700">
          <Plus className="w-3.5 h-3.5" /> Install Plugin
        </button>
      </form>
    </div>
  );
};

/* ============================================================
   PILLAR 7 + PILLAR 3: INTEGRATION API, EMBED SDK & DESKTOP APP
   ============================================================ */
export const IntegrationApiPanel: React.FC<{
  docs: StudioDocumentMeta[];
  onToast: (msg: string) => void;
}> = ({ docs, onToast }) => {
  const [keys, setKeys] = useState<IntegrationApiKey[]>([]);
  const [webhooks, setWebhooks] = useState<IntegrationWebhook[]>([]);
  const [keyName, setKeyName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const load = () => {
    fetchIntegrationState().then((s) => {
      setKeys(s.keys);
      setWebhooks(s.webhooks);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const sampleDocId = docs[0]?.id || '<DOCUMENT_ID>';
  const sdkSnippet = `<div id="omnidocs-editor"></div>
<script src="${window.location.origin}/sdk/omnidocs-api.js"></script>
<script>
  new window.OmniDocsAPI.DocEditor("omnidocs-editor", {
    documentId: "${sampleDocId}",
    mode: "edit",
    height: "700px",
    events: {
      onDocumentReady: (info) => console.log("Loaded", info),
      onDocumentSaved: (info) => console.log("Saved", info)
    }
  });
</script>`;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Code2 className="w-5 h-5 text-blue-600" /> Integration API, Embed SDK &amp; Desktop Editors
        </h2>
        <p className="text-xs text-slate-500">
          Embed OmniDocs editors in any external web application using our JS SDK, automate via REST API keys &amp; webhooks, or launch as a native Desktop App.
        </p>
      </div>

      {/* Embeddable JS SDK */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-semibold text-sm text-slate-900">Embeddable JavaScript SDK (<code>/sdk/omnidocs-api.js</code>)</div>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(sdkSnippet);
              setCopied(true);
              onToast('Embed snippet copied!');
              window.setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs font-medium"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} Copy Snippet
          </button>
        </div>
        <pre className="bg-slate-950 text-sky-300 p-4 rounded-lg text-xs overflow-x-auto font-mono">{sdkSnippet}</pre>
      </div>

      {/* API Keys & Webhooks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3 text-xs">
          <div className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-amber-600" /> API Keys ({keys.length})
          </div>
          <div className="space-y-2">
            {keys.map((k) => (
              <div key={k.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800">{k.name}</div>
                  <div className="font-mono text-[11px] text-slate-500 truncate">{k.token}</div>
                </div>
                <button
                  onClick={async () => {
                    await revokeApiKeyApi(k.id);
                    load();
                    onToast('API Key revoked');
                  }}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 pt-2">
            <input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Key label (e.g. ERP Portal)" className="flex-1 border border-slate-200 rounded px-2.5 py-1.5" />
            <button
              onClick={async () => {
                if (!keyName.trim()) return;
                await createApiKeyApi(keyName);
                setKeyName('');
                load();
                onToast('New API Key created');
              }}
              className="px-3 py-1.5 rounded bg-slate-900 text-white font-semibold"
            >
              Create Key
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3 text-xs">
          <div className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
            <Webhook className="w-4 h-4 text-purple-600" /> Outbound Webhooks ({webhooks.length})
          </div>
          <div className="space-y-2">
            {webhooks.length === 0 ? (
              <p className="text-slate-400">No webhooks configured yet. Register a URL to receive real-time POST callbacks on document.created, document.saved, and form.submitted.</p>
            ) : (
              webhooks.map((w) => (
                <div key={w.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-slate-800 truncate">{w.url}</div>
                    <div className="text-[11px] text-slate-500">{w.events.join(', ')}</div>
                  </div>
                  <button
                    onClick={async () => {
                      await deleteWebhookApi(w.id);
                      load();
                      onToast('Webhook removed');
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
          <div className="flex gap-2 pt-2">
            <input value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://your-app.com/webhooks/omnidocs" className="flex-1 border border-slate-200 rounded px-2.5 py-1.5" />
            <button
              onClick={async () => {
                if (!hookUrl.trim()) return;
                await addWebhookApi(hookUrl, ['document.created', 'document.saved', 'form.submitted']);
                setHookUrl('');
                load();
                onToast('Webhook registered');
              }}
              className="px-3 py-1.5 rounded bg-purple-600 text-white font-semibold"
            >
              Add Webhook
            </button>
          </div>
        </div>
      </div>

      {/* Pillar 3: Desktop Editors Info Card */}
      <div className="bg-slate-900 text-slate-100 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Monitor className="w-4 h-4 text-sky-400" /> OmniDocs Desktop Editors (Electron + Installable PWA)
          </div>
          <p className="text-xs text-slate-300">
            Install directly from your browser address bar (PWA), or run the bundled native Electron Desktop App via{' '}
            <code className="text-sky-300">npm --prefix desktop install &amp;&amp; npm run desktop</code>.
          </p>
        </div>
        <span className="text-xs font-mono px-3 py-1.5 rounded bg-white/10 text-sky-300">desktop/main.cjs ready</span>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Code2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderKanban,
  FolderOpen,
  History,
  Home,
  MessageSquare,
  Pencil,
  Plug,
  Presentation,
  Save,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CellContent,
  CommentItem,
  DocSpaceRoom,
  DocumentType,
  FormContent,
  PdfContent,
  SlideContent,
  StudioContent,
  StudioDocument,
  StudioDocumentMeta,
  StudioPlugin,
  WordContent,
} from './types';
import {
  createDocument,
  deleteDocument,
  fetchDocument,
  fetchDocuments,
  fetchPlugins,
  fetchRooms,
  getExportUrl,
  patchDocument,
  saveDocument,
  uploadDocument,
} from './api';
import { DocumentEditor } from './editors/DocumentEditor/DocumentEditor';
import { SpreadsheetEditor } from './editors/SpreadsheetEditor/SpreadsheetEditor';
import { PresentationEditor } from './editors/PresentationEditor/PresentationEditor';
import { PdfEditor } from './editors/PdfEditor/PdfEditor';
import { FormEditor } from './editors/FormEditor/FormEditor';
import { AiAgentDrawer, EditorPluginsDrawer } from './components/WorkspaceDrawers';
import {
  ConverterPanel,
  DocBuilderPanel,
  IntegrationApiPanel,
  PluginsMarketplacePanel,
  RoomsPanel,
} from './components/SuiteModules';

const TYPE_META: Record<
  DocumentType,
  { label: string; ext: string; color: string; bg: string; badge: string; icon: React.ReactNode }
> = {
  word: {
    label: 'Document',
    ext: '.docx',
    color: 'text-blue-600',
    bg: 'bg-blue-50',
    badge: 'bg-blue-600',
    icon: <FileText className="w-4 h-4" />,
  },
  cell: {
    label: 'Spreadsheet',
    ext: '.xlsx',
    color: 'text-emerald-600',
    bg: 'bg-emerald-50',
    badge: 'bg-emerald-600',
    icon: <FileSpreadsheet className="w-4 h-4" />,
  },
  slide: {
    label: 'Presentation',
    ext: '.pptx',
    color: 'text-orange-600',
    bg: 'bg-orange-50',
    badge: 'bg-orange-600',
    icon: <Presentation className="w-4 h-4" />,
  },
  pdf: {
    label: 'PDF Studio',
    ext: '.pdf',
    color: 'text-rose-600',
    bg: 'bg-rose-50',
    badge: 'bg-rose-600',
    icon: <FileCheck2 className="w-4 h-4" />,
  },
  form: {
    label: 'Fillable Form',
    ext: '.oform',
    color: 'text-violet-600',
    bg: 'bg-violet-50',
    badge: 'bg-violet-600',
    icon: <ClipboardCheck className="w-4 h-4" />,
  },
};

type HomeSection = 'files' | 'rooms' | 'builder' | 'converter' | 'plugins' | 'integration';

export function App() {
  const urlParams = new URLSearchParams(window.location.search);
  const isEmbedMode = urlParams.get('embed') === '1';
  const initialDocId = urlParams.get('docId');

  const [docs, setDocs] = useState<StudioDocumentMeta[]>([]);
  const [rooms, setRooms] = useState<DocSpaceRoom[]>([]);
  const [plugins, setPlugins] = useState<StudioPlugin[]>([]);
  const [homeSection, setHomeSection] = useState<HomeSection>('files');
  const [openTabs, setOpenTabs] = useState<StudioDocument[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'fav' | DocumentType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'dirty'>('idle');
  const [rightDrawer, setRightDrawer] = useState<'none' | 'comments' | 'history' | 'ai' | 'plugins'>('none');
  const [newComment, setNewComment] = useState('');
  const [wordZoom, setWordZoom] = useState(100);
  const [presenceCount, setPresenceCount] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);

  const activeDoc = openTabs.find((t) => t.id === activeTabId) || null;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3000);
  };

  const refreshList = useCallback(async () => {
    try {
      setDocs(await fetchDocuments());
    } catch (err) {
      showToast(`Failed to load documents: ${(err as Error).message}`);
    }
  }, []);

  const refreshRooms = useCallback(async () => {
    try {
      setRooms(await fetchRooms());
    } catch {
      // ignore
    }
  }, []);

  const refreshPlugins = useCallback(async () => {
    try {
      setPlugins(await fetchPlugins());
    } catch {
      // ignore
    }
  }, []);

  const openDocument = useCallback(
    async (id: string) => {
      const existing = openTabs.find((t) => t.id === id);
      if (existing) {
        setActiveTabId(id);
        return;
      }
      try {
        const full = await fetchDocument(id);
        setOpenTabs((prev) => (prev.some((t) => t.id === full.id) ? prev : [...prev, full]));
        setActiveTabId(full.id);
        setSaveState('saved');
        if (isEmbedMode && window.parent !== window) {
          window.parent.postMessage({ source: 'omnidocs-studio', type: 'ready', payload: { id: full.id, title: full.title, type: full.type } }, '*');
        }
      } catch (err) {
        showToast(`Could not open document: ${(err as Error).message}`);
      }
    },
    [openTabs, isEmbedMode]
  );

  useEffect(() => {
    refreshList();
    refreshRooms();
    refreshPlugins();
  }, [refreshList, refreshRooms, refreshPlugins]);

  useEffect(() => {
    if (initialDocId) {
      openDocument(initialDocId);
    }
  }, [initialDocId]);

  // WebSocket live session sync
  useEffect(() => {
    if (!activeTabId) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'subscribe', docId: activeTabId, userName: 'Workspace Author' }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.docId === activeTabId && msg.type === 'presence') {
          setPresenceCount(msg.activeCount || 1);
        }
      } catch {
        // ignore
      }
    };
    return () => ws.close();
  }, [activeTabId]);

  const handleCreate = async (type: DocumentType, roomId?: string) => {
    const defaultTitles: Record<DocumentType, string> = {
      word: 'Untitled Document',
      cell: 'Untitled Spreadsheet',
      slide: 'Untitled Presentation',
      pdf: 'Untitled PDF',
      form: 'Untitled Intake Form',
    };
    try {
      const created = await createDocument({ title: defaultTitles[type], type, roomId });
      setOpenTabs((prev) => [...prev, created]);
      setActiveTabId(created.id);
      setSaveState('saved');
      refreshList();
      showToast(`Created ${created.title}.${created.extension}`);
    } catch (err) {
      showToast(`Create failed: ${(err as Error).message}`);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      let lastOpened: StudioDocument | null = null;
      for (const file of Array.from(files)) {
        lastOpened = await uploadDocument(file);
        setOpenTabs((prev) => [...prev, lastOpened!]);
      }
      if (lastOpened) {
        setActiveTabId(lastOpened.id);
        showToast(`Imported ${lastOpened.title}.${lastOpened.extension}`);
      }
      refreshList();
    } catch (err) {
      showToast(`Import failed: ${(err as Error).message}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const persistActiveDoc = useCallback(
    async (docToSave: StudioDocument, snapshotLabel?: string) => {
      setSaveState('saving');
      try {
        const updated = await saveDocument(docToSave.id, docToSave.content, snapshotLabel);
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.id === updated.id
              ? { ...t, updatedAt: updated.updatedAt, versions: updated.versions, sizeBytes: updated.sizeBytes }
              : t
          )
        );
        setSaveState('saved');
        refreshList();
        if (isEmbedMode && window.parent !== window) {
          window.parent.postMessage({ source: 'omnidocs-studio', type: 'saved', payload: { id: updated.id, updatedAt: updated.updatedAt } }, '*');
        }
        if (snapshotLabel) showToast(`Saved snapshot: ${snapshotLabel}`);
      } catch (err) {
        setSaveState('dirty');
        showToast(`Save error: ${(err as Error).message}`);
      }
    },
    [refreshList, isEmbedMode]
  );

  const handleContentChange = (nextContent: StudioContent) => {
    if (!activeDoc) return;
    const updatedDoc: StudioDocument = { ...activeDoc, content: nextContent };
    setOpenTabs((prev) => prev.map((t) => (t.id === activeDoc.id ? updatedDoc : t)));
    setSaveState('dirty');

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      persistActiveDoc(updatedDoc);
    }, 1000);
  };

  const handleManualSave = () => {
    if (!activeDoc) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    persistActiveDoc(activeDoc, `Manual save (${new Date().toLocaleTimeString()})`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && activeDoc) {
        e.preventDefault();
        handleManualSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleExport = async (format: string) => {
    if (!activeDoc) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    await persistActiveDoc(activeDoc);
    const url = getExportUrl(activeDoc.id, format);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDoc.title}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Exporting ${activeDoc.title}.${format}...`);
  };

  const handleRename = async (docId: string, currentTitle: string) => {
    const next = window.prompt('Rename file:', currentTitle);
    if (!next?.trim() || next.trim() === currentTitle) return;
    const updated = await patchDocument(docId, { title: next.trim() });
    setOpenTabs((prev) => prev.map((t) => (t.id === docId ? { ...t, title: updated.title } : t)));
    refreshList();
  };

  const handleToggleFav = async (meta: StudioDocumentMeta) => {
    await patchDocument(meta.id, { favorite: !meta.favorite });
    refreshList();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this document permanently?')) return;
    await deleteDocument(id);
    setOpenTabs((prev) => prev.filter((t) => t.id !== id));
    if (activeTabId === id) setActiveTabId(null);
    refreshList();
    showToast('Document deleted');
  };

  const closeTab = (id: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) setActiveTabId(next.length ? next[next.length - 1].id : null);
      return next;
    });
  };

  const handleAddComment = async () => {
    if (!activeDoc || !newComment.trim()) return;
    const item: CommentItem = {
      id: `c-${Date.now()}`,
      author: 'Workspace Author',
      text: newComment.trim(),
      createdAt: new Date().toISOString(),
    };
    const updated = await patchDocument(activeDoc.id, { comments: [item, ...activeDoc.comments] });
    setNewComment('');
    setOpenTabs((prev) => prev.map((t) => (t.id === activeDoc.id ? { ...t, comments: updated.comments } : t)));
  };

  const handleInsertHtmlIntoWord = (htmlFragment: string) => {
    if (!activeDoc || activeDoc.type !== 'word') return;
    const wc = activeDoc.content as WordContent;
    handleContentChange({ ...wc, html: `${wc.html}\n${htmlFragment}` });
    showToast('Inserted into document');
  };

  const handleExecutePlugin = (plugin: StudioPlugin): string => {
    if (!activeDoc) return 'No active document.';
    if (plugin.id === 'plugin-ai-copilot') {
      setRightDrawer('ai');
      return 'Switched to AI Agents drawer.';
    }
    if (plugin.id === 'plugin-readability') {
      const rawText =
        activeDoc.type === 'word'
          ? (activeDoc.content as WordContent).html.replace(/<[^>]+>/g, ' ')
          : JSON.stringify(activeDoc.content);
      const words = rawText.trim().split(/\s+/).filter(Boolean).length;
      const sentences = Math.max(1, rawText.split(/[.!?]+/).filter((s) => s.trim()).length);
      const minutes = Math.max(1, Math.ceil(words / 220));
      return `Words: ${words}\nSentences: ${sentences}\nAvg words/sentence: ${(words / sentences).toFixed(1)}\nEstimated reading time: ~${minutes} min`;
    }
    if (plugin.id === 'plugin-snippets' && activeDoc.type === 'word') {
      handleInsertHtmlIntoWord(
        `<h2>Meeting Minutes — ${new Date().toISOString().slice(0, 10)}</h2><table><thead><tr><th>Topic</th><th>Owner</th><th>Status</th></tr></thead><tbody><tr><td>Milestone Review</td><td>Product Team</td><td>In Progress</td></tr></tbody></table>`
      );
      return 'Inserted Meeting Minutes table snippet into active document.';
    }
    if (plugin.id === 'plugin-pii-redactor' && activeDoc.type === 'word') {
      const wc = activeDoc.content as WordContent;
      const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
      const phoneRe = /\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
      const emails = wc.html.match(emailRe)?.length ?? 0;
      const phones = wc.html.match(phoneRe)?.length ?? 0;
      if (emails + phones > 0) {
        const masked = wc.html.replace(emailRe, '[REDACTED-EMAIL]').replace(phoneRe, '[REDACTED-PHONE]');
        handleContentChange({ ...wc, html: masked });
      }
      return `Scanned document:\nEmails masked: ${emails}\nPhone numbers masked: ${phones}`;
    }
    if (plugin.id === 'plugin-qr-stamp' && activeDoc.type === 'word') {
      const stamp = `<blockquote><strong>Verified Document Stamp</strong> · ID: <code>${activeDoc.id.slice(0, 8)}</code> · Timestamp: ${new Date().toISOString()}</blockquote>`;
      handleInsertHtmlIntoWord(stamp);
      return 'Inserted Verification Stamp block into document.';
    }
    if (plugin.id === 'plugin-source-inspector') {
      return JSON.stringify(activeDoc.content, null, 2).slice(0, 1400);
    }
    return `Executed plugin "${plugin.name}" (v${plugin.version}) on ${activeDoc.title}.${activeDoc.extension}.`;
  };

  const filteredDocs = docs.filter((d) => {
    if (filterType === 'fav' && !d.favorite) return false;
    if (filterType !== 'all' && filterType !== 'fav' && d.type !== filterType) return false;
    if (
      searchQuery.trim() &&
      !d.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
      !d.extension.includes(searchQuery.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="h-screen flex flex-col bg-[#f4f5f7] text-slate-900 overflow-hidden">
      {/* Unified Multi-Tab Top Chrome (hidden in ?embed=1 mode) */}
      {!isEmbedMode && (
        <header className="no-print h-11 bg-[#1e2430] text-slate-100 flex items-center justify-between px-2 shrink-0 select-none">
          <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto">
            <button
              onClick={() => setActiveTabId(null)}
              className={`inline-flex items-center gap-1.5 px-3 h-8 rounded text-xs font-semibold shrink-0 transition ${
                activeTabId === null ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Home className="w-3.5 h-3.5" /> OmniDocs Studio
            </button>

            {openTabs.map((tab) => {
              const tm = TYPE_META[tab.type];
              const isActive = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`group inline-flex items-center gap-2 pl-2.5 pr-1.5 h-8 rounded-t text-xs cursor-pointer max-w-[210px] shrink-0 transition ${
                    isActive ? 'bg-white text-slate-900 font-semibold' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${tm.badge}`} />
                  <span className="truncate">{tab.title}.{tab.extension}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    className="p-0.5 rounded hover:bg-slate-200/60 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 pl-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".docx,.xlsx,.pptx,.pdf,.csv,.tsv,.md,.html,.htm,.txt,.rtf,.json,.odsp,.oform"
              className="hidden"
              onChange={(e) => handleUploadFiles(e.target.files)}
            />
            {activeDoc ? (
              <>
                <button
                  onClick={() => handleRename(activeDoc.id, activeDoc.title)}
                  className="hidden xl:inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white px-2 py-1 rounded hover:bg-white/10"
                >
                  <Pencil className="w-3 h-3" /> {activeDoc.title}
                </button>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-300 bg-white/10 px-2 py-1 rounded">
                  <Users className="w-3 h-3 text-emerald-400" /> {presenceCount}
                </span>
                <span className="text-[11px] text-slate-400 hidden sm:inline">
                  {saveState === 'saving' ? 'Saving...' : saveState === 'dirty' ? 'Unsaved' : 'Saved'}
                </span>
                <button
                  onClick={handleManualSave}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                >
                  <Save className="w-3.5 h-3.5" /> Save
                </button>
                <button
                  onClick={() => setRightDrawer((d) => (d === 'ai' ? 'none' : 'ai'))}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition ${
                    rightDrawer === 'ai' ? 'bg-indigo-500 text-white' : 'text-indigo-300 hover:bg-white/10'
                  }`}
                  title="AI Agents"
                >
                  <Bot className="w-3.5 h-3.5" /> AI
                </button>
                <button
                  onClick={() => setRightDrawer((d) => (d === 'plugins' ? 'none' : 'plugins'))}
                  className={`p-1.5 rounded transition ${rightDrawer === 'plugins' ? 'bg-teal-500 text-white' : 'text-teal-300 hover:bg-white/10'}`}
                  title="Editor Plugins"
                >
                  <Plug className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setRightDrawer((d) => (d === 'comments' ? 'none' : 'comments'))}
                  className={`p-1.5 rounded transition ${rightDrawer === 'comments' ? 'bg-white text-slate-900' : 'text-slate-300 hover:bg-white/10'}`}
                  title="Comments"
                >
                  <MessageSquare className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setRightDrawer((d) => (d === 'history' ? 'none' : 'history'))}
                  className={`p-1.5 rounded transition ${rightDrawer === 'history' ? 'bg-white text-slate-900' : 'text-slate-300 hover:bg-white/10'}`}
                  title="Version History"
                >
                  <History className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                <FileUp className="w-3.5 h-3.5" /> {uploading ? 'Importing...' : 'Open / Import File'}
              </button>
            )}
          </div>
        </header>
      )}

      {/* Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!activeDoc ? (
          <div className="flex flex-1 min-h-0 overflow-hidden">
            {/* Home Hub Left Platform Sidebar (All 7 Pillars) */}
            <aside className="w-56 shrink-0 bg-white border-r border-slate-200 p-3 flex flex-col justify-between select-none">
              <nav className="space-y-1 text-xs">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  OmniDocs Suite
                </div>
                {(
                  [
                    ['files', 'Docs & Files', <FileText className="w-4 h-4" />],
                    ['rooms', 'DocSpace Rooms', <FolderKanban className="w-4 h-4" />],
                    ['builder', 'Document Builder', <Wand2 className="w-4 h-4" />],
                    ['converter', 'File Converter', <ArrowRightLeft className="w-4 h-4" />],
                    ['plugins', 'Plugins Store', <Plug className="w-4 h-4" />],
                    ['integration', 'Integration API & Desktop', <Code2 className="w-4 h-4" />],
                  ] as Array<[HomeSection, string, React.ReactNode]>
                ).map(([sec, label, icon]) => (
                  <button
                    key={sec}
                    onClick={() => setHomeSection(sec)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-medium transition ${
                      homeSection === sec
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
              </nav>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="font-semibold text-slate-800">All 7 Suite Modules Active</div>
                <div>Docs · DocSpace · Desktop · Builder · Converter · Plugins · API</div>
              </div>
            </aside>

            {/* Right Main Panel */}
            <main className="flex-1 overflow-y-auto p-6 md:p-8">
              <div className="max-w-6xl mx-auto">
                {homeSection === 'files' && (
                  <div className="space-y-8">
                    <section className="space-y-4">
                      <div className="flex flex-wrap items-end justify-between gap-4">
                        <div>
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full mb-2">
                            <Sparkles className="w-3.5 h-3.5" /> Complete Self-Hosted Office Platform
                          </div>
                          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                            Create, Edit, Automate &amp; Convert Office Files
                          </h1>
                          <p className="text-sm text-slate-500 mt-1">
                            Full browser editors for <code>.docx</code>, <code>.xlsx</code>, <code>.pptx</code>, <code>.pdf</code>, <code>.oform</code>, <code>.csv</code>, <code>.md</code>, <code>.html</code>, <code>.txt</code>, and <code>.rtf</code>.
                          </p>
                        </div>
                        <button
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold shadow-xs transition"
                        >
                          <FolderOpen className="w-4 h-4" /> Upload &amp; Edit File
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                        {(['word', 'cell', 'slide', 'pdf', 'form'] as DocumentType[]).map((type) => {
                          const tm = TYPE_META[type];
                          return (
                            <button
                              key={type}
                              onClick={() => handleCreate(type)}
                              className="group text-left bg-white border border-slate-200 hover:border-slate-400 rounded-xl p-4 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-3"
                            >
                              <div className="flex items-center justify-between">
                                <div className={`w-9 h-9 rounded-lg ${tm.bg} ${tm.color} flex items-center justify-center`}>
                                  {tm.icon}
                                </div>
                                <span className="text-[11px] font-mono text-slate-400 group-hover:text-slate-700">
                                  New {tm.ext}
                                </span>
                              </div>
                              <div>
                                <div className="font-semibold text-sm text-slate-900">{tm.label}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {type === 'word' && 'DOCX, PDF, MD, HTML'}
                                  {type === 'cell' && 'Formulas, Charts, XLSX'}
                                  {type === 'slide' && '16:9 Canvas & PPTX'}
                                  {type === 'pdf' && 'Annotate, Sign & Redact'}
                                  {type === 'form' && 'Fillable Forms & Export'}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {(
                            [
                              ['all', 'All Files'],
                              ['word', 'Docs'],
                              ['cell', 'Sheets'],
                              ['slide', 'Slides'],
                              ['pdf', 'PDFs'],
                              ['form', 'Forms'],
                              ['fav', 'Favorites'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              onClick={() => setFilterType(key)}
                              className={`px-3 py-1.5 rounded-md font-medium transition ${
                                filterType === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
                          <input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search files or extensions..."
                            className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md w-56 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      </div>

                      {filteredDocs.length === 0 ? (
                        <div className="p-12 text-center text-sm text-slate-400">
                          No documents found. Create a new file above or upload one from your computer.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {filteredDocs.map((item) => {
                            const tm = TYPE_META[item.type];
                            const roomName = rooms.find((r) => r.id === item.roomId)?.name;
                            return (
                              <div
                                key={item.id}
                                onClick={() => openDocument(item.id)}
                                className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 cursor-pointer transition"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className={`w-9 h-9 rounded-lg ${tm.bg} ${tm.color} flex items-center justify-center shrink-0`}>
                                    {tm.icon}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-medium text-sm text-slate-900 truncate">
                                      {item.title}
                                      <span className="ml-1.5 text-[11px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                        .{item.extension}
                                      </span>
                                      {roomName && (
                                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">
                                          {roomName}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-slate-400 flex items-center gap-3 mt-0.5">
                                      <span>Updated {new Date(item.updatedAt).toLocaleString()}</span>
                                      <span>{(item.sizeBytes / 1024).toFixed(1)} KB</span>
                                      <span>{item.versions.length} version(s)</span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    onClick={() => handleToggleFav(item)}
                                    className={`p-1.5 rounded hover:bg-slate-200/70 ${item.favorite ? 'text-amber-500' : 'text-slate-400'}`}
                                  >
                                    <Star className="w-4 h-4" fill={item.favorite ? 'currentColor' : 'none'} />
                                  </button>
                                  <button
                                    onClick={() => handleRename(item.id, item.title)}
                                    className="p-1.5 rounded hover:bg-slate-200/70 text-slate-400 hover:text-slate-700"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => handleDelete(item.id)}
                                    className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {homeSection === 'rooms' && (
                  <RoomsPanel
                    rooms={rooms}
                    docs={docs}
                    onRefreshRooms={refreshRooms}
                    onOpenDoc={openDocument}
                    onCreateInRoom={(roomId, type) => handleCreate(type, roomId)}
                    onToast={showToast}
                  />
                )}

                {homeSection === 'builder' && (
                  <DocBuilderPanel
                    onGenerated={(doc) => {
                      setOpenTabs((prev) => [...prev, doc]);
                      setActiveTabId(doc.id);
                      refreshList();
                    }}
                    onToast={showToast}
                  />
                )}

                {homeSection === 'converter' && <ConverterPanel onToast={showToast} />}

                {homeSection === 'plugins' && (
                  <PluginsMarketplacePanel plugins={plugins} onRefresh={refreshPlugins} onToast={showToast} />
                )}

                {homeSection === 'integration' && <IntegrationApiPanel docs={docs} onToast={showToast} />}
              </div>
            </main>
          </div>
        ) : (
          <>
            <div className="flex-1 min-w-0 h-full overflow-hidden">
              {activeDoc.type === 'word' && (
                <DocumentEditor
                  key={activeDoc.id}
                  content={activeDoc.content as WordContent}
                  onChange={handleContentChange}
                  onExport={handleExport}
                  zoom={wordZoom}
                  onZoomChange={setWordZoom}
                />
              )}
              {activeDoc.type === 'cell' && (
                <SpreadsheetEditor
                  key={activeDoc.id}
                  content={activeDoc.content as CellContent}
                  onChange={handleContentChange}
                  onExport={handleExport}
                />
              )}
              {activeDoc.type === 'slide' && (
                <PresentationEditor
                  key={activeDoc.id}
                  content={activeDoc.content as SlideContent}
                  onChange={handleContentChange}
                  onExport={handleExport}
                />
              )}
              {activeDoc.type === 'pdf' && (
                <PdfEditor
                  key={activeDoc.id}
                  docId={activeDoc.id}
                  content={activeDoc.content as PdfContent}
                  onChange={handleContentChange}
                  onExport={handleExport}
                />
              )}
              {activeDoc.type === 'form' && (
                <FormEditor
                  key={activeDoc.id}
                  docId={activeDoc.id}
                  title={activeDoc.title}
                  content={activeDoc.content as FormContent}
                  onChange={handleContentChange}
                  onExport={handleExport}
                />
              )}
            </div>

            {rightDrawer === 'ai' && (
              <AiAgentDrawer
                doc={activeDoc}
                onInsertHtml={handleInsertHtmlIntoWord}
                onClose={() => setRightDrawer('none')}
              />
            )}

            {rightDrawer === 'plugins' && (
              <EditorPluginsDrawer
                doc={activeDoc}
                plugins={plugins}
                onExecutePlugin={handleExecutePlugin}
                onClose={() => setRightDrawer('none')}
              />
            )}

            {(rightDrawer === 'comments' || rightDrawer === 'history') && (
              <aside className="no-print w-72 shrink-0 bg-white border-l border-slate-200 flex flex-col">
                <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    {rightDrawer === 'comments'
                      ? `Comments (${activeDoc.comments.length})`
                      : `Version History (${activeDoc.versions.length})`}
                  </span>
                  <button onClick={() => setRightDrawer('none')} className="text-slate-400 hover:text-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {rightDrawer === 'comments' ? (
                  <>
                    <div className="p-3 border-b border-slate-100 flex gap-1.5">
                      <input
                        value={newComment}
                        onChange={(e) => setNewComment(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddComment();
                        }}
                        placeholder="Add a review comment..."
                        className="flex-1 text-xs border border-slate-200 rounded px-2 py-1.5"
                      />
                      <button onClick={handleAddComment} className="p-1.5 rounded bg-blue-600 text-white hover:bg-blue-700">
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                      {activeDoc.comments.length === 0 ? (
                        <p className="text-slate-400">No comments yet.</p>
                      ) : (
                        activeDoc.comments.map((c) => (
                          <div key={c.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                              <span className="font-semibold text-slate-700">{c.author}</span>
                              <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
                            </div>
                            <p className="text-slate-700">{c.text}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
                    {activeDoc.versions.map((v) => (
                      <div key={v.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-blue-600" /> {v.label}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {new Date(v.savedAt).toLocaleString()} · {(v.sizeBytes / 1024).toFixed(1)} KB
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            )}
          </>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 bg-slate-900 text-white text-xs px-3.5 py-2.5 rounded-lg shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
export default App;

import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, Plug, Play, Search, Settings2, Shield, Sparkles, X } from 'lucide-react';
import type { StudioDocument, StudioPlugin, WordContent } from '../types';
import { runRoomRagApi, streamAiAgentApi } from '../api';

export const AiAgentDrawer: React.FC<{
  doc: StudioDocument;
  onInsertHtml: (html: string) => void;
  onOpenDoc?: (docId: string) => void;
  onClose: () => void;
}> = ({ doc, onInsertHtml, onOpenDoc, onClose }) => {
  const [tab, setTab] = useState<'agent' | 'rag'>('agent');
  const [agent, setAgent] = useState<'summarize' | 'rewrite' | 'action-items' | 'formula' | 'slide-outline' | 'chat'>('summarize');
  const [prompt, setPrompt] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [running, setRunning] = useState(false);
  const [streamedText, setStreamedText] = useState('');
  const [result, setResult] = useState<{ mode: string; output: string; insertableHtml?: string } | null>(null);
  const [diffDecision, setDiffDecision] = useState<'pending' | 'accepted' | 'rejected'>('pending');

  // Cross-Document Room RAG state
  const [ragQuery, setRagQuery] = useState('');
  const [ragResult, setRagResult] = useState<{
    answer: string;
    citations: Array<{ docId: string; title: string; type: string; score: number; snippet: string }>;
  } | null>(null);

  const extractDocText = (): string => {
    if (doc.type === 'word') return (doc.content as WordContent).html;
    return JSON.stringify(doc.content).slice(0, 4000);
  };

  const handleRunStream = async () => {
    setRunning(true);
    setStreamedText('');
    setResult(null);
    setDiffDecision('pending');
    try {
      const res = await streamAiAgentApi(
        {
          agent,
          prompt: prompt || `Run ${agent} on "${doc.title}"`,
          contextText: extractDocText(),
          externalConfig: endpoint && model ? { endpoint, model, apiKey } : undefined,
        },
        (chunk) => setStreamedText((prev) => prev + chunk)
      );
      setResult(res);
    } catch (err) {
      setResult({ mode: 'error', output: (err as Error).message });
    } finally {
      setRunning(false);
    }
  };

  const handleRunRag = async () => {
    if (!ragQuery.trim()) return;
    setRunning(true);
    try {
      setRagResult(await runRoomRagApi(doc.roomId, ragQuery));
    } catch (err) {
      setRagResult({ answer: (err as Error).message, citations: [] });
    } finally {
      setRunning(false);
    }
  };

  return (
    <aside className="no-print w-84 shrink-0 bg-white border-l border-slate-200 flex flex-col">
      <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700">
          <Bot className="w-4 h-4" /> AI Agents + Room RAG
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowSettings((v) => !v)}
            className={`p-1 rounded ${showSettings ? 'bg-indigo-100 text-indigo-700' : 'text-slate-400 hover:text-slate-700'}`}
            title="Optional External LLM Endpoint (Ollama / OpenAI)"
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode Switcher: Active Doc Agent vs Cross-Document Room RAG */}
      <div className="grid grid-cols-2 gap-1 p-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold">
        <button
          onClick={() => setTab('agent')}
          className={`py-1.5 rounded ${tab === 'agent' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-200/70'}`}
        >
          Streaming Agent
        </button>
        <button
          onClick={() => setTab('rag')}
          className={`py-1.5 rounded inline-flex items-center justify-center gap-1 ${
            tab === 'rag' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-200/70'
          }`}
        >
          <Search className="w-3 h-3" /> Room RAG
        </button>
      </div>

      {showSettings && (
        <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-1.5 text-[11px]">
          <div className="font-semibold text-slate-700">External LLM Provider (Optional)</div>
          <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="http://localhost:11434/v1/chat/completions" className="w-full border border-slate-200 rounded px-2 py-1 bg-white" />
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model name (e.g. llama3.2, gpt-4o-mini)" className="w-full border border-slate-200 rounded px-2 py-1 bg-white" />
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API Key (optional for Ollama)" className="w-full border border-slate-200 rounded px-2 py-1 bg-white" />
        </div>
      )}

      {tab === 'agent' ? (
        <>
          <div className="p-3 space-y-2.5 border-b border-slate-100 text-xs">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['summarize', 'Summarize'],
                  ['action-items', 'Action Items'],
                  ['rewrite', 'Polish Text'],
                  ['formula', 'Formula Helper'],
                  ['slide-outline', 'Slide Outline'],
                  ['chat', 'Ask Agent'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setAgent(id)}
                  className={`px-2 py-1.5 rounded border text-left font-medium transition ${
                    agent === id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Instruction (e.g., 'Summarize key risks', 'XLOOKUP formula for product sales')..."
              className="w-full border border-slate-200 rounded p-2 text-xs"
            />
            <button
              onClick={handleRunStream}
              disabled={running}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
            >
              <Sparkles className="w-3.5 h-3.5" /> {running ? 'Streaming Response...' : 'Stream AI Agent'}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 text-xs space-y-2">
            {running || result ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Engine: {result?.mode || 'streaming...'}</span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-slate-800 leading-relaxed">
                  {result ? result.output : streamedText}
                </pre>

                {/* Inline Accept / Reject Diff proposal before inserting into Word */}
                {doc.type === 'word' && result?.insertableHtml && diffDecision === 'pending' && (
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                      Proposed Inline Insertion (Diff Preview)
                    </div>
                    <div
                      className="p-2 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 max-h-32 overflow-auto"
                      dangerouslySetInnerHTML={{ __html: result.insertableHtml }}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => {
                          onInsertHtml(result.insertableHtml!);
                          setDiffDecision('accepted');
                        }}
                        className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                      >
                        Accept Diff
                      </button>
                      <button
                        onClick={() => setDiffDecision('rejected')}
                        className="px-2.5 py-1.5 rounded bg-white border border-slate-300 hover:bg-rose-50 hover:text-rose-700 text-slate-700 font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}
                {diffDecision === 'accepted' && (
                  <div className="text-[11px] text-emerald-700 font-medium">✓ Accepted and inserted into document.</div>
                )}
                {diffDecision === 'rejected' && (
                  <div className="text-[11px] text-slate-500">Suggestion dismissed.</div>
                )}
              </div>
            ) : (
              <p className="text-slate-400">
                Stream AI suggestions directly into your document with inline Accept/Reject diff, or switch to Room RAG to search across every file in this Room.
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 border-b border-slate-100 space-y-2 text-xs">
            <input
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRunRag()}
              placeholder="Search across all docs in this Room..."
              className="w-full border border-slate-200 rounded px-2.5 py-1.5"
            />
            <button
              onClick={handleRunRag}
              disabled={running}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
            >
              <Search className="w-3.5 h-3.5" /> {running ? 'Searching Room...' : 'Search Room Knowledge (RAG)'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 text-xs space-y-2.5">
            {ragResult ? (
              <>
                <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-950 whitespace-pre-wrap">
                  {ragResult.answer}
                </div>
                {ragResult.citations.map((c) => (
                  <div key={c.docId} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">{c.title}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                        score {c.score}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">{c.snippet}</p>
                    {onOpenDoc && c.docId !== doc.id && (
                      <button
                        onClick={() => onOpenDoc(c.docId)}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        Open cited document →
                      </button>
                    )}
                  </div>
                ))}
              </>
            ) : (
              <p className="text-slate-400">
                Ask a question or search keywords across all Word, Sheet, Slide, Form, and PDF documents inside this Room.
              </p>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};

const SANDBOX_PLUGIN_SRCDOC = `<!doctype html>
<html>
<head>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; padding: 10px; font-size: 12px; color: #0f172a; background: #f8fafc; }
  button { background: #0d9488; color: #fff; border: 0; border-radius: 6px; padding: 6px 10px; font-weight: 600; cursor: pointer; font-size: 11px; }
  button:hover { background: #0f766e; }
  pre { background: #fff; border: 1px solid #cbd5e1; padding: 6px; border-radius: 4px; font-size: 10px; overflow: auto; max-height: 80px; }
</style>
</head>
<body>
  <div style="font-weight:700;margin-bottom:6px;">Sandboxed iframe Plugin SDK v1</div>
  <div style="color:#475569;margin-bottom:8px;">Runs with <code>sandbox="allow-scripts"</code> (no cookies, no localStorage, no parent DOM access).</div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
    <button onclick="parent.postMessage({source:'omnidocs-plugin',type:'getStats'},'*')">Read Doc Stats</button>
    <button onclick="parent.postMessage({source:'omnidocs-plugin',type:'insertHtml',html:'<blockquote><strong>Inserted from Sandboxed Plugin</strong> · '+new Date().toLocaleTimeString()+'</blockquote>'},'*')">Insert Callout</button>
  </div>
  <pre id="out">Waiting for host bridge reply...</pre>
  <script>
    window.addEventListener('message', function(ev) {
      if (ev.data && ev.data.source === 'omnidocs-host') {
        document.getElementById('out').textContent = JSON.stringify(ev.data.payload, null, 2);
      }
    });
  </script>
</body>
</html>`;

export const EditorPluginsDrawer: React.FC<{
  doc: StudioDocument;
  plugins: StudioPlugin[];
  onExecutePlugin: (plugin: StudioPlugin) => string;
  onInsertHtml?: (html: string) => void;
  onClose: () => void;
}> = ({ doc, plugins, onExecutePlugin, onInsertHtml, onClose }) => {
  const [lastOutput, setLastOutput] = useState<{ name: string; text: string } | null>(null);
  const [showSandbox, setShowSandbox] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const available = plugins.filter((p) => p.enabled && p.supportedTypes.includes(doc.type));

  // Host <-> Sandboxed iframe Plugin SDK message bridge
  useEffect(() => {
    if (!showSandbox) return;
    const onMsg = (ev: MessageEvent) => {
      if (!ev.data || ev.data.source !== 'omnidocs-plugin') return;
      if (ev.data.type === 'getStats') {
        iframeRef.current?.contentWindow?.postMessage(
          {
            source: 'omnidocs-host',
            payload: {
              docId: doc.id,
              title: doc.title,
              type: doc.type,
              sizeBytes: doc.sizeBytes,
              versions: doc.versions.length,
            },
          },
          '*'
        );
      } else if (ev.data.type === 'insertHtml' && typeof ev.data.html === 'string') {
        onInsertHtml?.(ev.data.html);
        setLastOutput({ name: 'Sandboxed Plugin Bridge', text: 'Inserted HTML safely via postMessage SDK.' });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [showSandbox, doc, onInsertHtml]);

  return (
    <aside className="no-print w-80 shrink-0 bg-white border-l border-slate-200 flex flex-col">
      <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal-700">
          <Plug className="w-4 h-4" /> Active Plugins ({available.length})
        </span>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
        <div className="p-2.5 rounded-lg border border-teal-200 bg-teal-50/50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-teal-900 inline-flex items-center gap-1">
              <Shield className="w-3.5 h-3.5" /> Sandboxed Plugin Runtime
            </span>
            <button
              onClick={() => setShowSandbox((v) => !v)}
              className="text-[11px] font-semibold text-teal-700 hover:underline"
            >
              {showSandbox ? 'Hide' : 'Launch Sandbox'}
            </button>
          </div>
          {showSandbox && (
            <iframe
              ref={iframeRef}
              title="OmniDocs Sandboxed Plugin"
              sandbox="allow-scripts"
              srcDoc={SANDBOX_PLUGIN_SRCDOC}
              className="w-full h-48 rounded border border-teal-300 bg-white"
            />
          )}
        </div>

        {available.length === 0 ? (
          <p className="text-slate-400">No enabled plugins support this editor type. Enable plugins from Home Hub → Plugins.</p>
        ) : (
          available.map((plugin) => (
            <div key={plugin.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2">
              <div>
                <div className="font-semibold text-slate-800">{plugin.name}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{plugin.description}</div>
              </div>
              <button
                onClick={() => {
                  const output = onExecutePlugin(plugin);
                  setLastOutput({ name: plugin.name, text: output });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-teal-600 hover:bg-teal-700 text-white font-medium"
              >
                <Play className="w-3 h-3" /> {plugin.actionLabel}
              </button>
            </div>
          ))
        )}

        {lastOutput && (
          <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 space-y-1">
            <div className="font-semibold text-teal-900 flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> {lastOutput.name}
            </div>
            <pre className="whitespace-pre-wrap font-mono text-[11px] text-teal-900 max-h-56 overflow-auto">
              {lastOutput.text}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
};

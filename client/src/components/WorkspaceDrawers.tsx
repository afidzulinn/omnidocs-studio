import React, { useState } from 'react';
import { Bot, Plug, Settings2, Sparkles, X, Play, Check } from 'lucide-react';
import type { StudioDocument, StudioPlugin, WordContent } from '../types';
import { runAiAgentApi } from '../api';

export const AiAgentDrawer: React.FC<{
  doc: StudioDocument;
  onInsertHtml: (html: string) => void;
  onClose: () => void;
}> = ({ doc, onInsertHtml, onClose }) => {
  const [agent, setAgent] = useState<'summarize' | 'rewrite' | 'action-items' | 'formula' | 'slide-outline' | 'chat'>('summarize');
  const [prompt, setPrompt] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [endpoint, setEndpoint] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ mode: string; output: string; insertableHtml?: string } | null>(null);

  const extractDocText = (): string => {
    if (doc.type === 'word') return (doc.content as WordContent).html;
    return JSON.stringify(doc.content).slice(0, 4000);
  };

  const handleRun = async () => {
    setRunning(true);
    try {
      const res = await runAiAgentApi({
        agent,
        prompt: prompt || `Run ${agent} on "${doc.title}"`,
        contextText: extractDocText(),
        externalConfig: endpoint && model ? { endpoint, model, apiKey } : undefined,
      });
      setResult(res);
    } catch (err) {
      setResult({ mode: 'error', output: (err as Error).message });
    } finally {
      setRunning(false);
    }
  };

  return (
    <aside className="no-print w-80 shrink-0 bg-white border-l border-slate-200 flex flex-col">
      <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700">
          <Bot className="w-4 h-4" /> AI Agents
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowSettings((v) => !v)}
            className={`p-1 rounded ${showSettings ? 'bg-indigo-100 text-indigo-700' : 'text-slate-400 hover:text-slate-700'}`}
            title="Optional External LLM Endpoint (Ollama / OpenAI)"
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>
      </div>

      {showSettings && (
        <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-1.5 text-[11px]">
          <div className="font-semibold text-slate-700">External LLM Provider (Optional)</div>
          <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="http://localhost:11434/v1/chat/completions" className="w-full border border-slate-200 rounded px-2 py-1 bg-white" />
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model name (e.g. llama3.2, gpt-4o-mini)" className="w-full border border-slate-200 rounded px-2 py-1 bg-white" />
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API Key (optional for Ollama)" className="w-full border border-slate-200 rounded px-2 py-1 bg-white" />
        </div>
      )}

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
          placeholder="Optional instruction (e.g., 'Summarize key risks', 'Average formula for Q1-Q3')..."
          className="w-full border border-slate-200 rounded p-2 text-xs"
        />
        <button
          onClick={handleRun}
          disabled={running}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
        >
          <Sparkles className="w-3.5 h-3.5" /> {running ? 'Running Agent...' : 'Run AI Agent'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 text-xs space-y-2">
        {result ? (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
              <span>Engine: {result.mode}</span>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-slate-800 leading-relaxed">{result.output}</pre>
            {doc.type === 'word' && result.insertableHtml && (
              <button
                onClick={() => onInsertHtml(result.insertableHtml!)}
                className="w-full mt-2 px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
              >
                Insert into Document
              </button>
            )}
          </div>
        ) : (
          <p className="text-slate-400">
            Select an AI agent above to analyze, summarize, generate spreadsheet formulas, draft outlines, or connect your own local Ollama / OpenAI model.
          </p>
        )}
      </div>
    </aside>
  );
};

export const EditorPluginsDrawer: React.FC<{
  doc: StudioDocument;
  plugins: StudioPlugin[];
  onExecutePlugin: (plugin: StudioPlugin) => string;
  onClose: () => void;
}> = ({ doc, plugins, onExecutePlugin, onClose }) => {
  const [lastOutput, setLastOutput] = useState<{ name: string; text: string } | null>(null);
  const available = plugins.filter((p) => p.enabled && p.supportedTypes.includes(doc.type));

  return (
    <aside className="no-print w-80 shrink-0 bg-white border-l border-slate-200 flex flex-col">
      <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal-700">
          <Plug className="w-4 h-4" /> Active Plugins ({available.length})
        </span>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
        {available.length === 0 ? (
          <p className="text-slate-400">No enabled plugins support this editor type. Enable plugins from the Home Hub → Plugins tab.</p>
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

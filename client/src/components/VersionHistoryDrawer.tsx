import React, { useState } from 'react';
import { Clock, Eye, GitCompare, RotateCcw, X } from 'lucide-react';
import type { StudioDocument, VersionDiffResult, VersionEntry } from '../types';
import { fetchVersionDiffApi, restoreVersionApi } from '../api';

export const VersionHistoryDrawer: React.FC<{
  doc: StudioDocument;
  canWrite: boolean;
  onRestored: (doc: StudioDocument) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}> = ({ doc, canWrite, onRestored, onToast, onClose }) => {
  const [selectedVer, setSelectedVer] = useState<VersionEntry | null>(null);
  const [diff, setDiff] = useState<VersionDiffResult | null>(null);
  const [viewMode, setViewMode] = useState<'diff' | 'preview'>('diff');
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const inspectVersion = async (v: VersionEntry) => {
    setSelectedVer(v);
    setLoading(true);
    try {
      const res = await fetchVersionDiffApi(doc.id, v.id);
      setDiff(res);
    } catch (err) {
      onToast(`Failed to load snapshot: ${(err as Error).message}`);
      setDiff(null);
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (v: VersionEntry) => {
    if (!canWrite) return;
    if (!window.confirm(`Restore "${doc.title}" to version "${v.label}"? A backup snapshot will be preserved.`)) {
      return;
    }
    setRestoringId(v.id);
    try {
      const restored = await restoreVersionApi(doc.id, v.id);
      onRestored(restored);
      setSelectedVer(null);
      setDiff(null);
      onToast(`Restored to "${v.label}"`);
    } catch (err) {
      onToast(`Restore failed: ${(err as Error).message}`);
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <aside className="no-print w-96 shrink-0 bg-white border-l border-slate-200 flex flex-col">
      <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
          Version History ({doc.versions.length})
        </span>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
        {doc.versions.map((v, idx) => {
          const isSelected = selectedVer?.id === v.id;
          return (
            <div
              key={v.id}
              className={`p-2.5 rounded-lg border transition ${
                isSelected ? 'bg-blue-50/60 border-blue-400' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="truncate">{v.label}</span>
                    {idx === 0 && (
                      <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">
                        Latest
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {new Date(v.savedAt).toLocaleString()} · {(v.sizeBytes / 1024).toFixed(1)} KB
                    {v.author ? ` · ${v.author}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 mt-2">
                <button
                  onClick={() => inspectVersion(v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-300 hover:border-blue-500 text-slate-700 text-[11px] font-medium"
                >
                  <GitCompare className="w-3 h-3" /> Compare / Preview
                </button>
                {canWrite && (
                  <button
                    onClick={() => handleRestore(v)}
                    disabled={restoringId === v.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" /> {restoringId === v.id ? 'Restoring...' : 'Restore'}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {selectedVer && (
          <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800 text-[11px]">
                Snapshot: {selectedVer.label}
              </span>
              <div className="inline-flex rounded border border-slate-200 overflow-hidden text-[10px]">
                <button
                  onClick={() => setViewMode('diff')}
                  className={`px-2 py-0.5 font-medium ${
                    viewMode === 'diff' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  <GitCompare className="w-3 h-3 inline mr-0.5" /> Diff
                </button>
                <button
                  onClick={() => setViewMode('preview')}
                  className={`px-2 py-0.5 font-medium ${
                    viewMode === 'preview' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  <Eye className="w-3 h-3 inline mr-0.5" /> Raw Snapshot
                </button>
              </div>
            </div>

            {loading ? (
              <div className="p-3 text-center text-slate-400">Computing version diff...</div>
            ) : diff ? (
              viewMode === 'diff' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[10px] font-mono">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      +{diff.summary.added} added
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800">
                      -{diff.summary.removed} removed
                    </span>
                    <span className="text-slate-400">vs {diff.compareLabel}</span>
                  </div>
                  <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 text-slate-100 font-mono text-[11px] p-2 space-y-0.5">
                    {diff.lines.length === 0 ? (
                      <div className="text-slate-400">No differences detected.</div>
                    ) : (
                      diff.lines.map((line, i) => (
                        <div
                          key={i}
                          className={`px-1.5 py-0.5 rounded-xs whitespace-pre-wrap break-words ${
                            line.type === 'add'
                              ? 'bg-emerald-950/80 text-emerald-300'
                              : line.type === 'remove'
                                ? 'bg-red-950/80 text-red-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                          {line.text}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-[10px] font-mono text-slate-700 whitespace-pre-wrap">
                  {JSON.stringify(diff.version.content, null, 2).slice(0, 6000)}
                </pre>
              )
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
};

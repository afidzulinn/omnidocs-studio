import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  FileStack,
  GitCompare,
  Palette,
  RefreshCw,
  Send,
  Shield,
} from 'lucide-react';
import type {
  AuditLogEntry,
  FormField,
  StudioDocument,
  StudioDocumentMeta,
  VersionDiffLine,
  WorkspaceBranding,
} from '../types';
import {
  compareDocumentsApi,
  fetchAuditLogsApi,
  fetchPublicFormApi,
  fetchPublicRoomApi,
  mergePdfsApi,
  submitPublicFormApi,
  updateBrandingApi,
} from '../api';

export const EnterpriseHubPanel: React.FC<{
  docs: StudioDocumentMeta[];
  branding: WorkspaceBranding;
  onBrandingUpdated: (b: WorkspaceBranding) => void;
  onDocCreated: (doc: StudioDocument) => void;
  onToast: (msg: string) => void;
}> = ({ docs, branding, onBrandingUpdated, onDocCreated, onToast }) => {
  const [subTab, setSubTab] = useState<'compare' | 'pdf-merge' | 'branding' | 'audit'>('compare');

  // Document Compare state
  const [srcId, setSrcId] = useState(docs[0]?.id || '');
  const [tgtId, setTgtId] = useState(docs[1]?.id || docs[0]?.id || '');
  const [compareResult, setCompareResult] = useState<{
    source: { title: string };
    target: { title: string };
    summary: { added: number; removed: number; unchanged: number };
    lines: VersionDiffLine[];
  } | null>(null);

  // Multi-PDF merge state
  const pdfDocs = docs.filter((d) => d.type === 'pdf');
  const [selectedPdfIds, setSelectedPdfIds] = useState<string[]>([]);
  const [mergeTitle, setMergeTitle] = useState('Merged Enterprise Packet');

  // White-Label Branding state
  const [brandDraft, setBrandDraft] = useState<WorkspaceBranding>(branding);
  useEffect(() => setBrandDraft(branding), [branding]);

  // Audit Trail state
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditErr, setAuditErr] = useState<string | null>(null);

  const loadAudit = async () => {
    setAuditErr(null);
    try {
      setAuditLogs(await fetchAuditLogsApi(100));
    } catch (err) {
      setAuditErr((err as Error).message);
    }
  };

  useEffect(() => {
    if (subTab === 'audit') loadAudit();
  }, [subTab]);

  const handleCompare = async () => {
    if (!srcId || !tgtId) return;
    try {
      const res = await compareDocumentsApi(srcId, tgtId);
      setCompareResult(res);
    } catch (err) {
      onToast(`Compare failed: ${(err as Error).message}`);
    }
  };

  const handleMergePdfs = async () => {
    if (selectedPdfIds.length < 2) {
      onToast('Select at least 2 PDF files to merge');
      return;
    }
    try {
      const created = await mergePdfsApi(selectedPdfIds, mergeTitle);
      onDocCreated(created);
      onToast(`Merged ${selectedPdfIds.length} PDFs into "${created.title}.pdf"`);
    } catch (err) {
      onToast(`PDF Merge failed: ${(err as Error).message}`);
    }
  };

  const handleSaveBranding = async () => {
    try {
      const updated = await updateBrandingApi(brandDraft);
      onBrandingUpdated(updated);
      onToast('Enterprise White-Label Branding updated');
    } catch (err) {
      onToast(`Branding update failed: ${(err as Error).message}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full mb-1.5">
            <Crown className="w-3.5 h-3.5" /> Enterprise Premium Suite
          </div>
          <h2 className="text-xl font-bold text-slate-900">
            Document Compare, PDF Merger, White-Label Branding &amp; Audit Trail
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Clean-room Enterprise features modeled after ONLYOFFICE Docs Enterprise &amp; DocSpace Business.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              ['compare', 'Document Compare', <GitCompare className="w-3.5 h-3.5" />],
              ['pdf-merge', 'Multi-PDF Merge', <FileStack className="w-3.5 h-3.5" />],
              ['branding', 'White-Label Branding', <Palette className="w-3.5 h-3.5" />],
              ['audit', 'Audit Trail', <Activity className="w-3.5 h-3.5" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition ${
                subTab === id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'compare' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <label className="block">
              <span className="font-semibold text-slate-700 block mb-1">Original Document (Left)</span>
              <select
                value={srcId}
                onChange={(e) => setSrcId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              >
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}.{d.extension}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700 block mb-1">Revised Document (Right)</span>
              <select
                value={tgtId}
                onChange={(e) => setTgtId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
              >
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}.{d.extension}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={handleCompare}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
            >
              Run Redline Compare
            </button>
          </div>

          {compareResult && (
            <div className="space-y-2 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span className="font-semibold text-slate-800">
                  {compareResult.source.title} → {compareResult.target.title}
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                  +{compareResult.summary.added} added
                </span>
                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800">
                  -{compareResult.summary.removed} removed
                </span>
                <span className="text-slate-500">{compareResult.summary.unchanged} unchanged</span>
              </div>
              <div className="max-h-96 overflow-auto rounded-lg bg-slate-950 text-slate-100 p-3 font-mono text-[11px] space-y-0.5">
                {compareResult.lines.map((l, i) => (
                  <div
                    key={i}
                    className={`px-1.5 py-0.5 rounded-xs whitespace-pre-wrap ${
                      l.type === 'add'
                        ? 'bg-emerald-950/80 text-emerald-300'
                        : l.type === 'remove'
                          ? 'bg-red-950/80 text-red-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {l.type === 'add' ? '+ ' : l.type === 'remove' ? '- ' : '  '}
                    {l.text}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'pdf-merge' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-800 text-sm">Merge Multiple PDF Files</h3>
              <p className="text-slate-500">Select 2 or more PDF documents in order to combine into a single packet.</p>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={mergeTitle}
                onChange={(e) => setMergeTitle(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5 w-56"
                placeholder="Output PDF title..."
              />
              <button
                onClick={handleMergePdfs}
                disabled={selectedPdfIds.length < 2}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-40"
              >
                Merge ({selectedPdfIds.length}) PDFs
              </button>
            </div>
          </div>

          {pdfDocs.length < 2 ? (
            <p className="text-slate-400">Create or upload at least 2 PDF documents in the workspace to merge them.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {pdfDocs.map((d) => {
                const checked = selectedPdfIds.includes(d.id);
                return (
                  <label
                    key={d.id}
                    className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer ${
                      checked ? 'border-rose-500 bg-rose-50/50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedPdfIds((prev) =>
                            e.target.checked ? [...prev, d.id] : prev.filter((id) => id !== d.id)
                          )
                        }
                      />
                      <span className="font-medium text-slate-800">{d.title}.pdf</span>
                    </div>
                    <span className="text-[11px] text-slate-400">{(d.sizeBytes / 1024).toFixed(1)} KB</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'branding' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs max-w-2xl">
          <h3 className="font-semibold text-slate-800 text-sm">Enterprise White-Label Branding</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="font-medium text-slate-700 block mb-1">Workspace Brand Name</span>
              <input
                value={brandDraft.brandName}
                onChange={(e) => setBrandDraft({ ...brandDraft, brandName: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700 block mb-1">Tagline</span>
              <input
                value={brandDraft.tagline}
                onChange={(e) => setBrandDraft({ ...brandDraft, tagline: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700 block mb-1">Top Chrome Color</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={brandDraft.primaryColor}
                  onChange={(e) => setBrandDraft({ ...brandDraft, primaryColor: e.target.value })}
                  className="w-10 h-8 border border-slate-300 rounded cursor-pointer"
                />
                <input
                  value={brandDraft.primaryColor}
                  onChange={(e) => setBrandDraft({ ...brandDraft, primaryColor: e.target.value })}
                  className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono"
                />
              </div>
            </label>
            <label className="block">
              <span className="font-medium text-slate-700 block mb-1">Default VDR Watermark</span>
              <input
                value={brandDraft.defaultWatermark}
                onChange={(e) => setBrandDraft({ ...brandDraft, defaultWatermark: e.target.value })}
                placeholder="CONFIDENTIAL — DO NOT DISTRIBUTE"
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2"
              />
            </label>
          </div>
          <button
            onClick={handleSaveBranding}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
          >
            Save White-Label Branding
          </button>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden text-xs">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <span className="font-semibold text-slate-800 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-blue-600" /> Enterprise Security &amp; Activity Audit Trail
            </span>
            <button
              onClick={loadAudit}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
          {auditErr ? (
            <div className="p-6 text-rose-600">{auditErr}</div>
          ) : auditLogs.length === 0 ? (
            <div className="p-6 text-slate-400">No audit events recorded yet.</div>
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-500 text-[11px] sticky top-0">
                  <tr>
                    <th className="px-3 py-2">Time</th>
                    <th className="px-3 py-2">Actor</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Target</th>
                    <th className="px-3 py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">{log.actor}</td>
                      <td className="px-3 py-2">
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-mono text-[10px]">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                        {log.targetType}:{log.targetId.slice(0, 12)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Isolated Public Guest Share Portal (?room=<shareToken> or ?form=<docId>&guest=1)
 * Respondents can fill & submit forms or view public room lists without seeing any private files.
 */
export const GuestSharePortal: React.FC<{
  shareToken?: string | null;
  guestFormId?: string | null;
}> = ({ shareToken, guestFormId }) => {
  const [roomData, setRoomData] = useState<Awaited<ReturnType<typeof fetchPublicRoomApi>> | null>(null);
  const [formData, setFormData] = useState<Awaited<ReturnType<typeof fetchPublicFormApi>>['form'] | null>(null);
  const [submitter, setSubmitter] = useState('');
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (guestFormId) {
      fetchPublicFormApi(guestFormId)
        .then((res) => setFormData(res.form))
        .catch((e) => setError((e as Error).message));
    } else if (shareToken) {
      fetchPublicRoomApi(shareToken)
        .then(setRoomData)
        .catch((e) => setError((e as Error).message));
    }
  }, [shareToken, guestFormId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData) return;
    try {
      const res = await submitPublicFormApi(formData.id, submitter || 'Guest', answers);
      setSubmittedId(res.submissionId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f5f7] p-6 flex items-center justify-center">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
        <div className="bg-[#1e2430] text-white px-6 py-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-semibold">
              Isolated Guest Portal
            </div>
            <h1 className="text-lg font-bold">
              {formData ? formData.title : roomData ? roomData.room.name : 'OmniDocs Public Share'}
            </h1>
          </div>
          <ClipboardCheck className="w-6 h-6 text-emerald-400" />
        </div>

        <div className="p-6 text-xs space-y-4">
          {error && <div className="p-3 rounded-lg bg-red-50 text-red-700 border border-red-200">{error}</div>}

          {submittedId ? (
            <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <div className="font-bold text-sm text-emerald-900">Response Submitted Successfully</div>
              <div className="text-emerald-700 font-mono">Reference ID: {submittedId}</div>
            </div>
          ) : formData ? (
            <form onSubmit={handleSubmit} className="space-y-3">
              {formData.description && <p className="text-slate-600">{formData.description}</p>}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Your Name / Email *</label>
                <input
                  required
                  value={submitter}
                  onChange={(e) => setSubmitter(e.target.value)}
                  placeholder="Guest Respondent"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              {formData.fields.map((f: FormField) => (
                <div key={f.id}>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {f.label} {f.required && <span className="text-red-500">*</span>}
                  </label>
                  {f.type === 'checkbox' ? (
                    <input
                      type="checkbox"
                      checked={Boolean(answers[f.id])}
                      onChange={(e) => setAnswers({ ...answers, [f.id]: e.target.checked })}
                    />
                  ) : f.type === 'textarea' ? (
                    <textarea
                      required={f.required}
                      rows={3}
                      value={String(answers[f.id] || '')}
                      onChange={(e) => setAnswers({ ...answers, [f.id]: e.target.value })}
                      placeholder={f.placeholder}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2"
                    />
                  ) : (
                    <input
                      required={f.required}
                      type={f.type === 'email' || f.type === 'number' || f.type === 'date' ? f.type : 'text'}
                      value={String(answers[f.id] || '')}
                      onChange={(e) => setAnswers({ ...answers, [f.id]: e.target.value })}
                      placeholder={f.placeholder}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2"
                    />
                  )}
                </div>
              ))}
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold"
              >
                <Send className="w-3.5 h-3.5" /> Submit Response Securely
              </button>
            </form>
          ) : roomData ? (
            <div className="space-y-3">
              <p className="text-slate-600">{roomData.room.description}</p>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {roomData.documents.map((d) => (
                  <div key={d.id} className="p-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-800">{d.title}.{d.extension}</div>
                      <div className="text-[11px] text-slate-400">Updated {new Date(d.updatedAt).toLocaleString()}</div>
                    </div>
                    {d.type === 'form' && (
                      <a
                        href={`?form=${encodeURIComponent(d.id)}&guest=1`}
                        className="px-3 py-1.5 rounded bg-violet-600 text-white font-semibold hover:bg-violet-700"
                      >
                        Fill Form
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-slate-400 text-center py-6">Loading public share...</div>
          )}
        </div>
      </div>
    </div>
  );
};

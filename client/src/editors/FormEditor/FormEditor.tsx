import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  Plus,
  Send,
  SlidersHorizontal,
  Table2,
  Trash2,
} from 'lucide-react';
import type { FormContent, FormField, FormFieldType } from '../../types';
import { submitFormApi } from '../../api';

interface Props {
  docId: string;
  title: string;
  content: FormContent;
  onChange: (next: FormContent) => void;
  onExport: (format: string) => void;
  readOnly?: boolean;
}

export const FormEditor: React.FC<Props> = ({ docId, title, content, onChange, onExport, readOnly = false }) => {
  const [mode, setMode] = useState<'design' | 'fill' | 'responses'>(readOnly ? 'fill' : 'design');
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [fillerName, setFillerName] = useState('Workspace Guest');
  const [submittedOk, setSubmittedOk] = useState(false);

  const addField = (type: FormFieldType) => {
    const field: FormField = {
      id: `f_${Date.now()}`,
      label: `New ${type.charAt(0).toUpperCase() + type.slice(1)} Field`,
      type,
      required: false,
      placeholder: type === 'checkbox' ? undefined : 'Enter value...',
      options: type === 'select' ? ['Option A', 'Option B', 'Option C'] : undefined,
    };
    onChange({ ...content, fields: [...content.fields, field] });
  };

  const updateField = (id: string, patch: Partial<FormField>) => {
    onChange({
      ...content,
      fields: content.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
  };

  const removeField = (id: string) => {
    onChange({ ...content, fields: content.fields.filter((f) => f.id !== id) });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await submitFormApi(docId, fillerName, answers);
    onChange(res.document.content as FormContent);
    setAnswers({});
    setSubmittedOk(true);
    window.setTimeout(() => setSubmittedOk(false), 3000);
  };

  return (
    <div className="flex flex-col h-full bg-[#f1f3f8]">
      {/* Form Studio Toolbar */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1">
          {!readOnly && (
            <button
              onClick={() => setMode('design')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium ${
                mode === 'design' ? 'bg-violet-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Form Designer
            </button>
          )}
          <button
            onClick={() => setMode('fill')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium ${
              mode === 'fill' ? 'bg-violet-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" /> Fill Form Mode
          </button>
          <button
            onClick={() => setMode('responses')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium ${
              mode === 'responses' ? 'bg-violet-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" /> Responses ({content.submissions.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {(['pdf', 'xlsx', 'csv', 'json'] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => onExport(fmt)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 hover:bg-violet-600 hover:text-white text-slate-700 font-medium uppercase transition"
            >
              <Download className="w-3 h-3" /> {fmt}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-auto p-6">
        {mode === 'design' && (
          <div className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-3">
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs border-t-4 border-t-violet-600">
                <h2 className="text-lg font-bold text-slate-900">{title}</h2>
                <textarea
                  value={content.description}
                  onChange={(e) => onChange({ ...content, description: e.target.value })}
                  rows={2}
                  className="mt-2 w-full text-xs text-slate-600 border border-slate-200 rounded p-2"
                />
              </div>

              {content.fields.map((field) => (
                <div key={field.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={field.label}
                      onChange={(e) => updateField(field.id, { label: e.target.value })}
                      className="font-semibold text-sm text-slate-800 border-b border-transparent hover:border-slate-300 focus:border-violet-500 outline-none flex-1"
                    />
                    <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-700 font-mono text-[11px]">
                      {field.type}
                    </span>
                    <label className="inline-flex items-center gap-1 text-slate-600">
                      <input
                        type="checkbox"
                        checked={Boolean(field.required)}
                        onChange={(e) => updateField(field.id, { required: e.target.checked })}
                      />
                      Required
                    </label>
                    <button onClick={() => removeField(field.id)} className="text-slate-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {field.type === 'select' ? (
                    <input
                      value={(field.options || []).join(', ')}
                      onChange={(e) =>
                        updateField(field.id, {
                          options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                        })
                      }
                      placeholder="Comma-separated options..."
                      className="w-full border border-slate-200 rounded px-2.5 py-1.5"
                    />
                  ) : field.type !== 'checkbox' ? (
                    <input
                      value={field.placeholder || ''}
                      onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                      placeholder="Placeholder hint..."
                      className="w-full border border-slate-200 rounded px-2.5 py-1.5 text-slate-500"
                    />
                  ) : null}
                </div>
              ))}
            </div>

            <aside className="bg-white border border-slate-200 rounded-xl p-4 h-fit shadow-xs space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Add Form Field
              </div>
              {(
                [
                  ['text', 'Short Text'],
                  ['textarea', 'Paragraph / Notes'],
                  ['email', 'Email Address'],
                  ['number', 'Number / Currency'],
                  ['date', 'Date Picker'],
                  ['select', 'Dropdown Select'],
                  ['checkbox', 'Checkbox Agreement'],
                  ['signature', 'Signature Box'],
                ] as Array<[FormFieldType, string]>
              ).map(([type, label]) => (
                <button
                  key={type}
                  onClick={() => addField(type)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 hover:border-violet-400 hover:bg-violet-50 text-xs font-medium text-slate-700 transition"
                >
                  <span>{label}</span>
                  <Plus className="w-3.5 h-3.5 text-violet-600" />
                </button>
              ))}
            </aside>
          </div>
        )}

        {mode === 'fill' && (
          <form onSubmit={handleSubmit} className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 bg-violet-50 px-2 py-0.5 rounded mb-1">
                <ClipboardCheck className="w-3.5 h-3.5" /> Interactive Fillable Form
              </div>
              <h2 className="text-xl font-bold text-slate-900">{title}</h2>
              <p className="text-xs text-slate-500 mt-1">{content.description}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Your Name (Submitter)</label>
              <input
                value={fillerName}
                onChange={(e) => setFillerName(e.target.value)}
                required
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              />
            </div>

            {content.fields.map((field) => (
              <div key={field.id}>
                {field.type !== 'checkbox' && (
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {field.label} {field.required && <span className="text-rose-500">*</span>}
                  </label>
                )}

                {field.type === 'textarea' ? (
                  <textarea
                    rows={3}
                    required={field.required}
                    placeholder={field.placeholder}
                    value={String(answers[field.id] ?? '')}
                    onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.value })}
                    className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                  />
                ) : field.type === 'select' ? (
                  <select
                    required={field.required}
                    value={String(answers[field.id] ?? '')}
                    onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.value })}
                    className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select an option...</option>
                    {(field.options || []).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                ) : field.type === 'checkbox' ? (
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      required={field.required}
                      checked={Boolean(answers[field.id])}
                      onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.checked })}
                    />
                    <span>{field.label} {field.required && <span className="text-rose-500">*</span>}</span>
                  </label>
                ) : (
                  <input
                    type={field.type === 'signature' ? 'text' : field.type}
                    required={field.required}
                    placeholder={field.placeholder}
                    value={String(answers[field.id] ?? '')}
                    onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.value })}
                    className={`w-full border border-slate-300 rounded-md px-3 py-2 text-sm ${
                      field.type === 'signature' ? 'font-serif italic text-lg text-blue-900 bg-slate-50' : ''
                    }`}
                  />
                )}
              </div>
            ))}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"
              >
                <Send className="w-4 h-4" /> Submit Response
              </button>
              {submittedOk && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                  <CheckCircle2 className="w-4 h-4" /> Response recorded!
                </span>
              )}
            </div>
          </form>
        )}

        {mode === 'responses' && (
          <div className="max-w-6xl mx-auto bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-semibold text-sm text-slate-800">
                Collected Form Submissions ({content.submissions.length})
              </h3>
              <button
                onClick={() => onExport('xlsx')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> Export to Excel (.xlsx)
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Submitted By</th>
                    <th className="px-3 py-2">Timestamp</th>
                    {content.fields.map((f) => (
                      <th key={f.id} className="px-3 py-2">{f.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {content.submissions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-medium text-slate-800">{sub.submittedBy}</td>
                      <td className="px-3 py-2 text-slate-500">{new Date(sub.submittedAt).toLocaleString()}</td>
                      {content.fields.map((f) => (
                        <td key={f.id} className="px-3 py-2 text-slate-700">
                          {String(sub.answers[f.id] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

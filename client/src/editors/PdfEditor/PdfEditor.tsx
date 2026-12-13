import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ArrowDown,
  ArrowUp,
  Download,
  EyeOff,
  FilePlus2,
  Highlighter,
  MousePointer2,
  PenTool,
  RotateCw,
  Scissors,
  ShieldCheck,
  Signature,
  Stamp,
  StickyNote,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PdfAnnotation, PdfAnnotationType, PdfContent, StudioDocument } from '../../types';
import { getRawPdfUrl, sealPdfApi, splitPdfApi } from '../../api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface Props {
  docId: string;
  content: PdfContent;
  onChange: (next: PdfContent) => void;
  onExport: (format: string) => void;
  onCreatedDoc?: (doc: StudioDocument) => void;
  readOnly?: boolean;
}

type ToolMode = 'select' | PdfAnnotationType;

export const PdfEditor: React.FC<Props> = ({ docId, content, onChange, onExport, onCreatedDoc, readOnly = false }) => {
  const [activePage, setActivePage] = useState(1);
  const [zoom, setZoom] = useState(1.15);
  const [tool, setTool] = useState<ToolMode>('select');
  const [color, setColor] = useState('#fde047');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [draftStroke, setDraftStroke] = useState<Array<{ x: number; y: number }>>([]);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const task = pdfjsLib.getDocument(getRawPdfUrl(docId));
    task.promise
      .then((loaded) => {
        if (cancelled) return;
        setPdfDoc(loaded);
        setLoading(false);
        if (content.pageCount < loaded.numPages) {
          onChange({ ...content, pageCount: loaded.numPages });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err?.message || err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [docId]);

  const rotation = content.rotations?.[activePage] || 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Render blank page if user added pages beyond original binary PDF
    if (!pdfDoc || activePage > pdfDoc.numPages) {
      const w = Math.round(595 * zoom);
      const h = Math.round(842 * zoom);
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px sans-serif';
      ctx.fillText(`Blank Page ${activePage} (will be saved on export)`, 32, 48);
      return;
    }

    let cancelled = false;
    pdfDoc.getPage(activePage).then((page) => {
      if (cancelled) return;
      const viewport = page.getViewport({ scale: zoom, rotation });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      page.render({ canvasContext: ctx, viewport }).promise.catch(() => undefined);
    });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, activePage, zoom, rotation]);

  const getNormPoint = (e: React.MouseEvent): { x: number; y: number } => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const addAnnotation = (ann: PdfAnnotation) => {
    onChange({ ...content, annotations: [...content.annotations, ann] });
  };

  const removeAnnotation = (id: string) => {
    onChange({ ...content, annotations: content.annotations.filter((a) => a.id !== id) });
  };

  const handleOverlayMouseDown = (e: React.MouseEvent) => {
    if (readOnly || tool === 'select') return;
    const start = getNormPoint(e);

    if (tool === 'text' || tool === 'note') {
      const text = window.prompt(tool === 'text' ? 'Enter text to place on PDF:' : 'Enter sticky note text:');
      if (!text?.trim()) return;
      addAnnotation({
        id: `ann-${Date.now()}`,
        page: activePage,
        type: tool,
        x: start.x,
        y: start.y,
        w: tool === 'note' ? 0.25 : 0.3,
        h: tool === 'note' ? 0.08 : 0.04,
        text: text.trim(),
        color: tool === 'text' ? '#1d4ed8' : '#fef08a',
        fontSize: 14,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (tool === 'draw' || tool === 'signature') {
      const pts = [start];
      setDraftStroke(pts);

      const onMove = (ev: MouseEvent) => {
        const rect = overlayRef.current!.getBoundingClientRect();
        const pt = {
          x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)),
          y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height)),
        };
        pts.push(pt);
        setDraftStroke([...pts]);
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setDraftStroke([]);
        if (pts.length > 1) {
          addAnnotation({
            id: `ann-${Date.now()}`,
            page: activePage,
            type: tool,
            x: start.x,
            y: start.y,
            color: tool === 'signature' ? '#0f172a' : '#dc2626',
            points: pts,
            createdAt: new Date().toISOString(),
          });
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (tool === 'highlight' || tool === 'redact') {
      let currentBox = { x: start.x, y: start.y, w: 0.01, h: 0.01 };
      setDraftBox(currentBox);

      const onMove = (ev: MouseEvent) => {
        const rect = overlayRef.current!.getBoundingClientRect();
        const curX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        const curY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
        currentBox = {
          x: Math.min(start.x, curX),
          y: Math.min(start.y, curY),
          w: Math.max(0.01, Math.abs(curX - start.x)),
          h: Math.max(0.01, Math.abs(curY - start.y)),
        };
        setDraftBox(currentBox);
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setDraftBox(null);
        addAnnotation({
          id: `ann-${Date.now()}`,
          page: activePage,
          type: tool,
          x: currentBox.x,
          y: currentBox.y,
          w: currentBox.w,
          h: currentBox.h,
          color: tool === 'redact' ? '#000000' : color,
          createdAt: new Date().toISOString(),
        });
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
  };

  const pageList = Array.from({ length: Math.max(1, content.pageCount) }, (_, i) => i + 1).filter(
    (p) => !(content.deletedPages || []).includes(p)
  );
  const pageAnnotations = content.annotations.filter((a) => a.page === activePage);

  return (
    <div className="flex flex-col h-full bg-[#e8ecf2] select-none">
      {/* PDF Toolbar */}
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {!readOnly && (
            <>
              <PdfToolBtn active={tool === 'select'} onClick={() => setTool('select')} icon={<MousePointer2 className="w-4 h-4" />} label="Select" />
          <PdfToolBtn active={tool === 'highlight'} onClick={() => setTool('highlight')} icon={<Highlighter className="w-4 h-4" />} label="Highlight" />
          <PdfToolBtn active={tool === 'text'} onClick={() => setTool('text')} icon={<Type className="w-4 h-4" />} label="Text" />
          <PdfToolBtn active={tool === 'note'} onClick={() => setTool('note')} icon={<StickyNote className="w-4 h-4" />} label="Note" />
          <PdfToolBtn active={tool === 'draw'} onClick={() => setTool('draw')} icon={<PenTool className="w-4 h-4" />} label="Draw" />
          <PdfToolBtn active={tool === 'signature'} onClick={() => setTool('signature')} icon={<Signature className="w-4 h-4" />} label="Sign" />
          <PdfToolBtn active={tool === 'redact'} onClick={() => setTool('redact')} icon={<EyeOff className="w-4 h-4" />} label="Redact" />
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            title="Highlight color"
            className="w-6 h-6 rounded border border-slate-200 cursor-pointer"
          />
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <button
            onClick={() =>
              onChange({
                ...content,
                rotations: { ...(content.rotations || {}), [activePage]: (rotation + 90) % 360 },
              })
            }
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700"
            title="Rotate page 90°"
          >
            <RotateCw className="w-4 h-4" /> Rotate
          </button>
          <button
            onClick={() => {
              const nextCount = content.pageCount + 1;
              onChange({ ...content, pageCount: nextCount });
              setActivePage(nextCount);
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700"
            title="Add blank page"
          >
            <FilePlus2 className="w-4 h-4" /> + Page
          </button>
          <button
            onClick={() => {
              const wm = window.prompt('Enterprise Watermark text (leave empty to clear):', content.watermarkText || 'CONFIDENTIAL');
              if (wm !== null) onChange({ ...content, watermarkText: wm.trim() });
            }}
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded ${
              content.watermarkText ? 'bg-amber-100 text-amber-800' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Apply Enterprise Diagonal Watermark"
          >
            <Stamp className="w-4 h-4" /> Watermark
          </button>
          <button
            onClick={async () => {
              const pagesStr = window.prompt(`Extract pages (comma-separated, e.g. 1 or 1,2):`, String(activePage));
              if (!pagesStr) return;
              const nums = pagesStr
                .split(',')
                .map((s) => Number(s.trim()))
                .filter((n) => Number.isInteger(n) && n >= 1);
              if (nums.length === 0) return;
              try {
                const created = await splitPdfApi(docId, nums);
                setStatusMsg(`Extracted pages [${nums.join(',')}] into "${created.title}.pdf"`);
                onCreatedDoc?.(created);
              } catch (err) {
                setStatusMsg(`Split error: ${(err as Error).message}`);
              }
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700"
            title="Split / Extract Pages into new PDF"
          >
            <Scissors className="w-4 h-4" /> Split
          </button>
          <button
            onClick={async () => {
              const reason = window.prompt('Digital Seal reason:', 'Approved & verified for release');
              if (reason === null) return;
              try {
                const res = await sealPdfApi(docId, { reason });
                onChange(res.document.content as PdfContent);
                setStatusMsg(`Digitally sealed! Cert FP: ${res.seal.certificateFingerprint.slice(0, 16)}...`);
              } catch (err) {
                setStatusMsg(`Seal error: ${(err as Error).message}`);
              }
            }}
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded font-medium ${
              content.digitalSeal ? 'bg-emerald-100 text-emerald-800' : 'hover:bg-slate-100 text-emerald-700'
            }`}
            title="Apply Cryptographic SHA-256 Digital Verification Seal"
          >
            <ShieldCheck className="w-4 h-4" /> {content.digitalSeal ? 'Sealed' : 'Digital Seal'}
          </button>
            </>
          )}
          {readOnly && <span className="text-amber-700 font-semibold px-2">View-Only PDF Mode</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))} className="p-1.5 rounded hover:bg-slate-100"><ZoomOut className="w-4 h-4" /></button>
          <span className="w-11 text-center font-medium text-slate-700">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))} className="p-1.5 rounded hover:bg-slate-100"><ZoomIn className="w-4 h-4" /></button>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <button
            onClick={() => onExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-semibold transition"
          >
            <Download className="w-3.5 h-3.5" /> Export Flattened PDF
          </button>
        </div>
      </div>

      {/* Main 3-Pane PDF View */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Page Thumbnails + Reorder + AcroForm Fields Sidebar */}
        <aside className="w-56 shrink-0 bg-white border-r border-slate-200 p-2.5 overflow-y-auto space-y-3">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-1">
              Pages ({pageList.length})
            </div>
            {(content.pageOrder && content.pageOrder.length === pageList.length ? content.pageOrder : pageList).map((p, idx, arr) => (
              <div
                key={p}
                onClick={() => setActivePage(p)}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs ${
                  p === activePage
                    ? 'border-rose-500 bg-rose-50 text-rose-700 font-semibold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <span>Page {p}</span>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {idx > 0 && (
                    <button
                      onClick={() => {
                        const next = [...arr];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        onChange({ ...content, pageOrder: next });
                      }}
                      className="p-0.5 text-slate-400 hover:text-slate-700"
                      title="Move page up"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                  )}
                  {idx < arr.length - 1 && (
                    <button
                      onClick={() => {
                        const next = [...arr];
                        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                        onChange({ ...content, pageOrder: next });
                      }}
                      className="p-0.5 text-slate-400 hover:text-slate-700"
                      title="Move page down"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  )}
                  <span className="text-[10px] text-slate-400 ml-0.5">
                    {content.annotations.filter((a) => a.page === p).length}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {content.acroFormFields && content.acroFormFields.length > 0 && (
            <div className="pt-2.5 border-t border-slate-200 space-y-2 text-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">
                Native AcroForm Fields
              </div>
              {content.acroFormFields.map((f, idx) => (
                <div key={f.name} className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-700">{f.name}</label>
                  {f.type === 'checkbox' ? (
                    <label className="inline-flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={Boolean(f.value)}
                        onChange={(e) => {
                          const next = [...(content.acroFormFields || [])];
                          next[idx] = { ...f, value: e.target.checked };
                          onChange({ ...content, acroFormFields: next });
                        }}
                      />
                      <span>Checked</span>
                    </label>
                  ) : (
                    <input
                      value={String(f.value ?? '')}
                      onChange={(e) => {
                        const next = [...(content.acroFormFields || [])];
                        next[idx] = { ...f, value: e.target.value };
                        onChange({ ...content, acroFormFields: next });
                      }}
                      placeholder={`Fill ${f.name}...`}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-[11px]"
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {content.digitalSeal && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] text-emerald-900 space-y-0.5">
              <div className="font-bold flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Verified Digital Seal
              </div>
              <div>Signer: {content.digitalSeal.signerName}</div>
              <div className="font-mono truncate">FP: {content.digitalSeal.certificateFingerprint}</div>
              <div className="font-mono truncate">SHA256: {content.digitalSeal.sha256.slice(0, 18)}...</div>
            </div>
          )}

          {statusMsg && (
            <div className="p-2 rounded bg-slate-100 text-[11px] text-slate-700">{statusMsg}</div>
          )}
        </aside>

        {/* Center PDF Canvas + Annotation Layer */}
        <div className="flex-1 overflow-auto p-6 flex justify-center items-start">
          {loading && <div className="text-sm text-slate-500 py-10">Rendering PDF...</div>}
          {error && <div className="text-sm text-red-600 bg-red-50 px-4 py-3 rounded border border-red-200">{error}</div>}
          {!error && (
            <div className="relative inline-block shadow-xl bg-white border border-slate-300">
              <canvas ref={canvasRef} className="block" />
              <div
                ref={overlayRef}
                onMouseDown={handleOverlayMouseDown}
                className={`absolute inset-0 ${tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
              >
                {/* Rendered Annotations */}
                {pageAnnotations.map((ann) => {
                  if (ann.type === 'highlight' || ann.type === 'redact') {
                    return (
                      <div
                        key={ann.id}
                        style={{
                          position: 'absolute',
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          width: `${(ann.w || 0.2) * 100}%`,
                          height: `${(ann.h || 0.04) * 100}%`,
                          background: ann.type === 'redact' ? '#000000' : ann.color || '#fde047',
                          opacity: ann.type === 'redact' ? 1 : 0.45,
                        }}
                      />
                    );
                  }
                  if (ann.type === 'text') {
                    return (
                      <div
                        key={ann.id}
                        style={{
                          position: 'absolute',
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          color: ann.color || '#1d4ed8',
                          fontSize: `${Math.round((ann.fontSize || 14) * zoom)}px`,
                          fontWeight: 600,
                        }}
                        className="pointer-events-none"
                      >
                        {ann.text}
                      </div>
                    );
                  }
                  if (ann.type === 'note') {
                    return (
                      <div
                        key={ann.id}
                        style={{
                          position: 'absolute',
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                        }}
                        className="max-w-[200px] bg-amber-100 border border-amber-400 rounded px-2 py-1 text-[11px] text-amber-950 shadow-sm"
                      >
                        {ann.text}
                      </div>
                    );
                  }
                  return null;
                })}

                {/* SVG Layer for Ink & Signature Strokes */}
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
                  {pageAnnotations
                    .filter((a) => (a.type === 'draw' || a.type === 'signature') && a.points?.length)
                    .map((a) => (
                      <polyline
                        key={a.id}
                        fill="none"
                        stroke={a.color || '#0f172a'}
                        strokeWidth={a.type === 'signature' ? 0.45 : 0.4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={a.points!.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                      />
                    ))}
                  {draftStroke.length > 1 && (
                    <polyline
                      fill="none"
                      stroke={tool === 'signature' ? '#0f172a' : '#dc2626'}
                      strokeWidth={0.45}
                      points={draftStroke.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                    />
                  )}
                </svg>

                {/* Live Drag Preview Box */}
                {draftBox && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${draftBox.x * 100}%`,
                      top: `${draftBox.y * 100}%`,
                      width: `${draftBox.w * 100}%`,
                      height: `${draftBox.h * 100}%`,
                      background: tool === 'redact' ? '#000000' : color,
                      opacity: tool === 'redact' ? 0.85 : 0.4,
                    }}
                    className="border border-dashed border-slate-700 pointer-events-none"
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Annotation Inspector */}
        <aside className="w-60 shrink-0 bg-white border-l border-slate-200 p-3 overflow-y-auto text-xs space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Annotations ({content.annotations.length})
          </div>
          {content.annotations.length === 0 ? (
            <p className="text-slate-400">
              Pick a tool above (Highlight, Text, Note, Draw, Sign, Redact) and click or drag directly on the PDF page.
            </p>
          ) : (
            content.annotations.map((ann) => (
              <div
                key={ann.id}
                onClick={() => setActivePage(ann.page)}
                className="flex items-start justify-between gap-2 p-2 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-700 capitalize">
                    {ann.type} · p.{ann.page}
                  </div>
                  {ann.text && <div className="text-slate-500 truncate">{ann.text}</div>}
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeAnnotation(ann.id);
                  }}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </aside>
      </div>
    </div>
  );
};

const PdfToolBtn: React.FC<{ active: boolean; onClick: () => void; icon: React.ReactNode; label: string }> = ({
  active,
  onClick,
  icon,
  label,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded font-medium transition ${
      active ? 'bg-rose-100 text-rose-700' : 'text-slate-700 hover:bg-slate-100'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);

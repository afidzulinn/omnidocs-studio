import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Camera,
  Circle,
  Copy,
  Download,
  Image as ImageIcon,
  Italic,
  Layers,
  Minus,
  Play,
  Plus,
  Redo2,
  Square,
  Trash2,
  Triangle,
  Type,
  Undo2,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { SlideContent, SlideElement, SlidePage } from '../../types';
import type { OmniDocsYjsProvider, RemoteCursorState } from '../../collab/yjsProvider';

interface Props {
  content: SlideContent;
  onChange: (next: SlideContent) => void;
  onExport: (format: string) => void;
  yjsProvider?: OmniDocsYjsProvider | null;
  readOnly?: boolean;
}

const THEMES: Record<SlideContent['theme'], { label: string; bg: string; fg: string; accent: string }> = {
  light: { label: 'Light Clean', bg: '#ffffff', fg: '#0f172a', accent: '#2563eb' },
  executive: { label: 'Slate Executive', bg: '#0f172a', fg: '#f8fafc', accent: '#38bdf8' },
  editorial: { label: 'Warm Editorial', bg: '#faf6f0', fg: '#1c1917', accent: '#c2410c' },
  midnight: { label: 'Deep Indigo', bg: '#1e1b4b', fg: '#eef2ff', accent: '#818cf8' },
};

export const PresentationEditor: React.FC<Props> = ({
  content,
  onChange,
  onExport,
  yjsProvider,
  readOnly = false,
}) => {
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [selectedElId, setSelectedElId] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [remoteCursors, setRemoteCursors] = useState<RemoteCursorState[]>([]);
  const [undoStack, setUndoStack] = useState<SlideContent[]>([]);
  const [redoStack, setRedoStack] = useState<SlideContent[]>([]);
  const [snapGuide, setSnapGuide] = useState<{ x?: number; y?: number }>({});
  const canvasRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef(content);
  contentRef.current = content;

  const safeIdx = Math.min(activeSlideIdx, Math.max(0, content.slides.length - 1));
  const activeSlide = content.slides[safeIdx];
  const selectedEl = activeSlide?.elements.find((e) => e.id === selectedElId) || null;

  // Real-time Yjs Y.Map sync for slides & elements + live cursor awareness
  useEffect(() => {
    if (!yjsProvider) return;
    const ySlides = yjsProvider.doc.getMap<string>('slide-pages');
    const yMeta = yjsProvider.doc.getMap<string>('slide-meta');

    const applyRemote = () => {
      const orderRaw = yMeta.get('order');
      if (!orderRaw) return;
      const order = JSON.parse(orderRaw) as string[];
      const slides: SlidePage[] = [];
      for (const id of order) {
        const raw = ySlides.get(id);
        if (raw) {
          try {
            slides.push(JSON.parse(raw) as SlidePage);
          } catch {
            // ignore
          }
        }
      }
      if (slides.length > 0) {
        const theme = (yMeta.get('theme') as SlideContent['theme']) || contentRef.current.theme;
        onChange({ theme, slides });
      }
    };

    const unsubSync = yjsProvider.onSync(() => {
      if (!yMeta.get('order')) {
        yjsProvider.doc.transact(() => {
          const cur = contentRef.current;
          yMeta.set('theme', cur.theme);
          yMeta.set('order', JSON.stringify(cur.slides.map((s) => s.id)));
          for (const s of cur.slides) {
            ySlides.set(s.id, JSON.stringify(s));
          }
        }, 'seed');
      } else {
        applyRemote();
      }
    });

    const onMapEvent = (_ev: unknown, tr: { local: boolean }) => {
      if (!tr.local) applyRemote();
    };
    ySlides.observe(onMapEvent);
    yMeta.observe(onMapEvent);
    const unsubAw = yjsProvider.onAwarenessChange(setRemoteCursors);

    return () => {
      unsubSync();
      unsubAw();
      ySlides.unobserve(onMapEvent);
      yMeta.unobserve(onMapEvent);
    };
  }, [yjsProvider]);

  useEffect(() => {
    if (!yjsProvider) return;
    yjsProvider.setLocalField('slideIndex', safeIdx);
    yjsProvider.setLocalField('selectedElementId', selectedElId);
  }, [yjsProvider, safeIdx, selectedElId]);

  const emitSlideChange = (next: SlideContent, changedSlideId?: string, pushHistory = true) => {
    if (readOnly) return;
    if (pushHistory) {
      setUndoStack((prev) => [...prev.slice(-29), contentRef.current]);
      setRedoStack([]);
    }
    onChange(next);
    if (!yjsProvider) return;
    const ySlides = yjsProvider.doc.getMap<string>('slide-pages');
    const yMeta = yjsProvider.doc.getMap<string>('slide-meta');
    yjsProvider.doc.transact(() => {
      yMeta.set('theme', next.theme);
      yMeta.set('order', JSON.stringify(next.slides.map((s) => s.id)));
      if (changedSlideId) {
        const slide = next.slides.find((s) => s.id === changedSlideId);
        if (slide) ySlides.set(slide.id, JSON.stringify(slide));
      } else {
        for (const s of next.slides) {
          ySlides.set(s.id, JSON.stringify(s));
        }
      }
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || readOnly) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), content]);
    emitSlideChange(prev, undefined, false);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || readOnly) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), content]);
    emitSlideChange(next, undefined, false);
  };

  const exportActiveSlidePng = () => {
    if (!activeSlide) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(2, 2);
    ctx.fillStyle = activeSlide.background || '#ffffff';
    ctx.fillRect(0, 0, 960, 540);
    for (const el of activeSlide.elements) {
      if (el.type === 'rect' || el.type === 'line') {
        ctx.fillStyle = el.fill || '#2563eb';
        ctx.fillRect(el.x, el.y, el.w, el.h);
      } else if (el.type === 'ellipse') {
        ctx.fillStyle = el.fill || '#2563eb';
        ctx.beginPath();
        ctx.ellipse(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, el.h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (el.type === 'triangle') {
        ctx.fillStyle = el.fill || '#2563eb';
        ctx.beginPath();
        ctx.moveTo(el.x + el.w / 2, el.y);
        ctx.lineTo(el.x + el.w, el.y + el.h);
        ctx.lineTo(el.x, el.y + el.h);
        ctx.closePath();
        ctx.fill();
      } else if (el.type === 'text' && el.text) {
        ctx.fillStyle = el.color || '#0f172a';
        ctx.font = `${el.italic ? 'italic ' : ''}${el.bold ? 'bold ' : ''}${el.fontSize || 20}px Inter, sans-serif`;
        const lines = el.text.split('\n');
        lines.forEach((line, i) => {
          ctx.fillText(line, el.x + 6, el.y + (el.fontSize || 20) + i * ((el.fontSize || 20) * 1.35));
        });
      }
    }
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${(activeSlide.title || `slide-${safeIdx + 1}`).replace(/[^a-zA-Z0-9_-]+/g, '_')}.png`;
    a.click();
  };

  const updateSlide = (updater: (slide: SlidePage) => SlidePage) => {
    const nextSlides = content.slides.map((s, idx) => (idx === safeIdx ? updater(s) : s));
    emitSlideChange({ ...content, slides: nextSlides }, activeSlide?.id);
  };

  const updateElement = (elId: string, patch: Partial<SlideElement>) => {
    updateSlide((slide) => ({
      ...slide,
      elements: slide.elements.map((el) => (el.id === elId ? { ...el, ...patch } : el)),
    }));
  };

  const addElement = (type: SlideElement['type']) => {
    const id = `el-${Date.now()}`;
    const theme = THEMES[content.theme] || THEMES.light;
    let el: SlideElement;

    if (type === 'text') {
      el = {
        id,
        type: 'text',
        x: 120,
        y: 160,
        w: 420,
        h: 90,
        text: 'Double-click or edit in inspector',
        fontSize: 24,
        color: activeSlide.background === '#0f172a' || activeSlide.background === '#1e1b4b' ? '#f8fafc' : '#0f172a',
        align: 'left',
      };
    } else if (type === 'image') {
      const src = window.prompt('Enter image URL (https://... or data:image/...):');
      if (!src) return;
      el = { id, type: 'image', x: 240, y: 120, w: 380, h: 240, src };
    } else if (type === 'line') {
      el = { id, type: 'line', x: 140, y: 270, w: 320, h: 6, fill: theme.accent, stroke: theme.accent, strokeWidth: 3 };
    } else {
      el = {
        id,
        type,
        x: 280,
        y: 160,
        w: 200,
        h: 140,
        fill: theme.accent,
        stroke: '#1e293b',
        strokeWidth: 0,
        borderRadius: type === 'rect' ? 10 : 0,
      };
    }

    updateSlide((s) => ({ ...s, elements: [...s.elements, el] }));
    setSelectedElId(id);
  };

  const addSlide = (preset: 'blank' | 'title' | 'two-col') => {
    const theme = THEMES[content.theme] || THEMES.light;
    const id = `slide-${Date.now()}`;
    const elements: SlideElement[] =
      preset === 'title'
        ? [
            { id: `e-${Date.now()}-1`, type: 'text', x: 70, y: 170, w: 820, h: 90, text: 'Section Title', fontSize: 40, bold: true, color: theme.fg, align: 'left' },
            { id: `e-${Date.now()}-2`, type: 'text', x: 70, y: 270, w: 720, h: 60, text: 'Subtitle or key takeaway message', fontSize: 20, color: theme.fg, align: 'left' },
          ]
        : preset === 'two-col'
          ? [
              { id: `e-${Date.now()}-1`, type: 'text', x: 60, y: 40, w: 840, h: 60, text: 'Comparison Slide', fontSize: 30, bold: true, color: theme.fg, align: 'left' },
              { id: `e-${Date.now()}-2`, type: 'rect', x: 60, y: 125, w: 405, h: 350, fill: '#f1f5f9', stroke: '#cbd5e1', strokeWidth: 1, borderRadius: 10 },
              { id: `e-${Date.now()}-3`, type: 'text', x: 84, y: 150, w: 355, h: 300, text: 'Left Column\n\n• Key point 1\n• Key point 2', fontSize: 18, color: '#0f172a', align: 'left' },
              { id: `e-${Date.now()}-4`, type: 'rect', x: 495, y: 125, w: 405, h: 350, fill: '#f1f5f9', stroke: '#cbd5e1', strokeWidth: 1, borderRadius: 10 },
              { id: `e-${Date.now()}-5`, type: 'text', x: 519, y: 150, w: 355, h: 300, text: 'Right Column\n\n• Key point 1\n• Key point 2', fontSize: 18, color: '#0f172a', align: 'left' },
            ]
          : [];

    const newSlide: SlidePage = {
      id,
      title: `Slide ${content.slides.length + 1}`,
      background: preset === 'title' ? theme.bg : '#ffffff',
      transition: 'fade',
      notes: '',
      elements,
    };

    const nextSlides = [...content.slides];
    nextSlides.splice(safeIdx + 1, 0, newSlide);
    emitSlideChange({ ...content, slides: nextSlides });
    setActiveSlideIdx(safeIdx + 1);
    setSelectedElId(null);
  };

  const duplicateSlide = () => {
    if (!activeSlide) return;
    const copy: SlidePage = {
      ...activeSlide,
      id: `slide-${Date.now()}`,
      title: `${activeSlide.title} (Copy)`,
      elements: activeSlide.elements.map((el, i) => ({ ...el, id: `el-${Date.now()}-${i}` })),
    };
    const nextSlides = [...content.slides];
    nextSlides.splice(safeIdx + 1, 0, copy);
    emitSlideChange({ ...content, slides: nextSlides });
    setActiveSlideIdx(safeIdx + 1);
  };

  const deleteSlide = (idx: number) => {
    if (content.slides.length <= 1) return;
    const nextSlides = content.slides.filter((_, i) => i !== idx);
    emitSlideChange({ ...content, slides: nextSlides });
    setActiveSlideIdx(Math.max(0, Math.min(safeIdx, nextSlides.length - 1)));
    setSelectedElId(null);
  };

  const startDrag = (e: React.MouseEvent, el: SlideElement, mode: 'move' | 'resize') => {
    e.stopPropagation();
    setSelectedElId(el.id);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = 960 / rect.width;
    const scaleY = 540 / rect.height;
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: el.x, y: el.y, w: el.w, h: el.h };

    const onMove = (ev: MouseEvent) => {
      const dx = Math.round((ev.clientX - startX) * scaleX);
      const dy = Math.round((ev.clientY - startY) * scaleY);
      if (mode === 'move') {
        let nextX = Math.max(0, Math.min(960 - orig.w, orig.x + dx));
        let nextY = Math.max(0, Math.min(540 - orig.h, orig.y + dy));
        const guides: { x?: number; y?: number } = {};
        const SNAP = 10;
        // Center X/Y alignment snap guides
        if (Math.abs(nextX + orig.w / 2 - 480) <= SNAP) {
          nextX = Math.round(480 - orig.w / 2);
          guides.x = 480;
        }
        if (Math.abs(nextY + orig.h / 2 - 270) <= SNAP) {
          nextY = Math.round(270 - orig.h / 2);
          guides.y = 270;
        }
        // Snap to sibling edges
        for (const other of activeSlide.elements) {
          if (other.id === el.id) continue;
          if (Math.abs(nextX - other.x) <= SNAP) {
            nextX = other.x;
            guides.x = other.x;
          }
          if (Math.abs(nextY - other.y) <= SNAP) {
            nextY = other.y;
            guides.y = other.y;
          }
        }
        setSnapGuide(guides);
        updateElement(el.id, { x: nextX, y: nextY });
      } else {
        updateElement(el.id, {
          w: Math.max(32, orig.w + dx),
          h: Math.max(20, orig.h + dy),
        });
      }
    };

    const onUp = () => {
      setSnapGuide({});
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Presenter mode keyboard controls
  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresenting(false);
      if (e.key === 'ArrowRight' || e.key === ' ') {
        setActiveSlideIdx((i) => Math.min(content.slides.length - 1, i + 1));
      }
      if (e.key === 'ArrowLeft') {
        setActiveSlideIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, content.slides.length]);

  if (!activeSlide) return null;

  return (
    <div className="flex flex-col h-full bg-[#eef1f5] select-none">
      {/* Top Presentation Toolbar */}
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handleUndo}
            disabled={undoStack.length === 0 || readOnly}
            className="p-1.5 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-35"
            title="Undo (Slide History)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={redoStack.length === 0 || readOnly}
            className="p-1.5 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-35"
            title="Redo (Slide History)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <PBtn onClick={() => addSlide('title')} label="+ Title Slide" />
          <PBtn onClick={() => addSlide('two-col')} label="+ 2-Col Slide" />
          <PBtn onClick={() => addSlide('blank')} label="+ Blank" />
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <button onClick={() => addElement('text')} className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700" title="Add Text Box"><Type className="w-4 h-4" /> Text</button>
          <button onClick={() => addElement('rect')} className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700" title="Add Rectangle"><Square className="w-4 h-4" /> Rect</button>
          <button onClick={() => addElement('ellipse')} className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700" title="Add Circle"><Circle className="w-4 h-4" /> Circle</button>
          <button onClick={() => addElement('triangle')} className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700" title="Add Triangle"><Triangle className="w-4 h-4" /> Triangle</button>
          <button onClick={() => addElement('line')} className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700" title="Add Line"><Minus className="w-4 h-4" /> Line</button>
          <button onClick={() => addElement('image')} className="inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-slate-100 text-slate-700" title="Add Image"><ImageIcon className="w-4 h-4" /> Image</button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setPresenting(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-orange-600 hover:bg-orange-700 text-white font-semibold transition"
          >
            <Play className="w-3.5 h-3.5" /> Present
          </button>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <button
            onClick={exportActiveSlidePng}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded font-medium bg-slate-100 hover:bg-slate-800 hover:text-white text-slate-700 transition"
            title="Export active slide as high-res PNG image"
          >
            <Camera className="w-3.5 h-3.5" /> PNG
          </button>
          {(['pptx', 'pdf', 'json'] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => onExport(fmt)}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded font-medium bg-slate-100 hover:bg-orange-600 hover:text-white text-slate-700 transition uppercase"
            >
              <Download className="w-3 h-3" /> {fmt}
            </button>
          ))}
        </div>
      </div>

      {/* Main 3-Pane Slide Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Slide Thumbnail Rail */}
        <aside className="w-52 shrink-0 bg-white border-r border-slate-200 p-2.5 overflow-y-auto space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-1">
            <span>Slides ({content.slides.length})</span>
            <button onClick={duplicateSlide} title="Duplicate active slide" className="text-slate-500 hover:text-slate-800">
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
          {content.slides.map((slide, idx) => (
            <div
              key={slide.id}
              onClick={() => {
                setActiveSlideIdx(idx);
                setSelectedElId(null);
              }}
              className={`group relative rounded-lg border-2 p-1.5 cursor-pointer transition ${
                idx === safeIdx ? 'border-orange-500 bg-orange-50/40' : 'border-slate-200 hover:border-slate-300 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                <span className="font-semibold">{idx + 1}. {slide.title || 'Slide'}</span>
                {content.slides.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSlide(idx);
                    }}
                    className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div
                className="relative w-full aspect-video rounded overflow-hidden border border-slate-200"
                style={{ background: slide.background }}
              >
                {slide.elements.slice(0, 6).map((el) => (
                  <div
                    key={el.id}
                    style={{
                      position: 'absolute',
                      left: `${(el.x / 960) * 100}%`,
                      top: `${(el.y / 540) * 100}%`,
                      width: `${(el.w / 960) * 100}%`,
                      height: `${(el.h / 540) * 100}%`,
                      background: el.type === 'text' ? 'transparent' : el.fill,
                      color: el.color || '#0f172a',
                      fontSize: '5px',
                      overflow: 'hidden',
                      borderRadius: el.type === 'ellipse' ? '999px' : '2px',
                    }}
                  >
                    {el.type === 'text' ? el.text : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </aside>

        {/* Center 16:9 Stage + Speaker Notes */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div
            className="flex-1 overflow-auto p-6 flex items-center justify-center"
            onClick={() => setSelectedElId(null)}
          >
            <div
              ref={canvasRef}
              onMouseMove={(e) => {
                if (!yjsProvider || !canvasRef.current) return;
                const rect = canvasRef.current.getBoundingClientRect();
                const x = Math.round(((e.clientX - rect.left) / rect.width) * 960);
                const y = Math.round(((e.clientY - rect.top) / rect.height) * 540);
                yjsProvider.setLocalField('slideCursor', { x, y });
              }}
              className="relative w-full max-w-[960px] aspect-video shadow-xl rounded-md overflow-hidden border border-slate-300"
              style={{ background: activeSlide.background }}
            >
              {activeSlide.elements.map((el) => (
                <SlideElementBox
                  key={el.id}
                  el={el}
                  selected={el.id === selectedElId}
                  onMouseDown={(e) => !readOnly && startDrag(e, el, 'move')}
                  onResizeDown={(e) => !readOnly && startDrag(e, el, 'resize')}
                  onTextChange={(txt) => !readOnly && updateElement(el.id, { text: txt })}
                />
              ))}

              {/* Alignment Snap Guides */}
              {snapGuide.x !== undefined && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-cyan-500 z-20"
                  style={{ left: `${(snapGuide.x / 960) * 100}%` }}
                />
              )}
              {snapGuide.y !== undefined && (
                <div
                  className="pointer-events-none absolute left-0 right-0 h-px bg-cyan-500 z-20"
                  style={{ top: `${(snapGuide.y / 540) * 100}%` }}
                />
              )}

              {/* Live multi-user remote cursors on slide canvas */}
              {remoteCursors
                .filter((rc) => rc.slideIndex === safeIdx && rc.slideCursor && rc.user)
                .map((rc) => (
                  <div
                    key={rc.clientId}
                    className="pointer-events-none absolute z-30 transition-all duration-75"
                    style={{
                      left: `${(rc.slideCursor!.x / 960) * 100}%`,
                      top: `${(rc.slideCursor!.y / 540) * 100}%`,
                    }}
                  >
                    <div
                      className="w-2.5 h-2.5 rounded-full border-2 border-white shadow"
                      style={{ backgroundColor: rc.user!.color }}
                    />
                    <span
                      className="ml-2 -mt-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold text-white whitespace-nowrap shadow"
                      style={{ backgroundColor: rc.user!.color }}
                    >
                      {rc.user!.name}
                    </span>
                  </div>
                ))}
            </div>
          </div>

          {/* Speaker Notes */}
          <div className="h-24 bg-white border-t border-slate-200 px-4 py-2 flex flex-col">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Speaker Notes
            </span>
            <textarea
              value={activeSlide.notes}
              onChange={(e) => updateSlide((s) => ({ ...s, notes: e.target.value }))}
              placeholder="Add presenter notes for this slide..."
              className="flex-1 text-xs text-slate-700 resize-none outline-none"
            />
          </div>
        </div>

        {/* Right Properties Inspector */}
        <aside className="w-64 shrink-0 bg-white border-l border-slate-200 p-3 overflow-y-auto text-xs space-y-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" /> Slide Properties
            </div>
            <div className="space-y-2">
              <label className="block">
                <span className="text-slate-600">Title</span>
                <input
                  value={activeSlide.title}
                  onChange={(e) => updateSlide((s) => ({ ...s, title: e.target.value }))}
                  className="mt-1 w-full border border-slate-200 rounded px-2 py-1"
                />
              </label>
              <label className="flex items-center justify-between">
                <span className="text-slate-600">Background</span>
                <input
                  type="color"
                  value={activeSlide.background.startsWith('#') ? activeSlide.background : '#ffffff'}
                  onChange={(e) => updateSlide((s) => ({ ...s, background: e.target.value }))}
                  className="w-8 h-6 border border-slate-200 rounded cursor-pointer"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Transition</span>
                <select
                  value={activeSlide.transition}
                  onChange={(e) => updateSlide((s) => ({ ...s, transition: e.target.value as SlidePage['transition'] }))}
                  className="mt-1 w-full border border-slate-200 rounded px-2 py-1 bg-white"
                >
                  <option value="none">None</option>
                  <option value="fade">Fade</option>
                  <option value="slide">Slide</option>
                  <option value="zoom">Zoom</option>
                </select>
              </label>
              <div>
                <span className="text-slate-600 block mb-1">Apply Theme</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(THEMES) as Array<SlideContent['theme']>).map((tk) => (
                    <button
                      key={tk}
                      onClick={() => {
                        const th = THEMES[tk];
                        onChange({ ...content, theme: tk });
                        updateSlide((s) => ({ ...s, background: th.bg }));
                      }}
                      className={`px-2 py-1.5 rounded border text-[11px] font-medium ${
                        content.theme === tk ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {THEMES[tk].label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {selectedEl && (
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Element ({selectedEl.type})
                </span>
                <button
                  onClick={() => {
                    updateSlide((s) => ({ ...s, elements: s.elements.filter((e) => e.id !== selectedEl.id) }));
                    setSelectedElId(null);
                  }}
                  className="text-red-500 hover:text-red-700"
                  title="Delete element"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <label className="block">
                <span className="text-slate-600">Entrance Animation</span>
                <select
                  value={selectedEl.animation || 'none'}
                  onChange={(e) =>
                    updateElement(selectedEl.id, {
                      animation: e.target.value as SlideElement['animation'],
                    })
                  }
                  className="mt-1 w-full border border-slate-200 rounded px-2 py-1 bg-white"
                >
                  <option value="none">None</option>
                  <option value="fade-in">Fade In</option>
                  <option value="slide-up">Slide Up</option>
                  <option value="zoom-in">Zoom In</option>
                </select>
              </label>

              {selectedEl.type === 'text' && (
                <>
                  <textarea
                    rows={4}
                    value={selectedEl.text || ''}
                    onChange={(e) => updateElement(selectedEl.id, { text: e.target.value })}
                    className="w-full border border-slate-200 rounded p-1.5 text-xs"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={10}
                      max={96}
                      value={selectedEl.fontSize || 18}
                      onChange={(e) => updateElement(selectedEl.id, { fontSize: Number(e.target.value) || 18 })}
                      className="w-16 border border-slate-200 rounded px-1.5 py-1"
                    />
                    <button
                      onClick={() => updateElement(selectedEl.id, { bold: !selectedEl.bold })}
                      className={`p-1.5 rounded ${selectedEl.bold ? 'bg-orange-100 text-orange-700' : 'hover:bg-slate-100'}`}
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => updateElement(selectedEl.id, { italic: !selectedEl.italic })}
                      className={`p-1.5 rounded ${selectedEl.italic ? 'bg-orange-100 text-orange-700' : 'hover:bg-slate-100'}`}
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => updateElement(selectedEl.id, { align: 'left' })} className="p-1.5 rounded hover:bg-slate-100"><AlignLeft className="w-3.5 h-3.5" /></button>
                    <button onClick={() => updateElement(selectedEl.id, { align: 'center' })} className="p-1.5 rounded hover:bg-slate-100"><AlignCenter className="w-3.5 h-3.5" /></button>
                    <button onClick={() => updateElement(selectedEl.id, { align: 'right' })} className="p-1.5 rounded hover:bg-slate-100"><AlignRight className="w-3.5 h-3.5" /></button>
                  </div>
                  <label className="flex items-center justify-between">
                    <span className="text-slate-600">Text Color</span>
                    <input
                      type="color"
                      value={selectedEl.color || '#0f172a'}
                      onChange={(e) => updateElement(selectedEl.id, { color: e.target.value })}
                      className="w-8 h-6 border border-slate-200 rounded"
                    />
                  </label>
                </>
              )}

              {selectedEl.type !== 'text' && selectedEl.type !== 'image' && (
                <>
                  <label className="flex items-center justify-between">
                    <span className="text-slate-600">Fill Color</span>
                    <input
                      type="color"
                      value={selectedEl.fill || '#38bdf8'}
                      onChange={(e) => updateElement(selectedEl.id, { fill: e.target.value })}
                      className="w-8 h-6 border border-slate-200 rounded"
                    />
                  </label>
                  <label className="flex items-center justify-between">
                    <span className="text-slate-600">Stroke</span>
                    <input
                      type="color"
                      value={selectedEl.stroke || '#0f172a'}
                      onChange={(e) => updateElement(selectedEl.id, { stroke: e.target.value, strokeWidth: selectedEl.strokeWidth || 2 })}
                      className="w-8 h-6 border border-slate-200 rounded"
                    />
                  </label>
                </>
              )}

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <label>X <input type="number" value={selectedEl.x} onChange={(e) => updateElement(selectedEl.id, { x: Number(e.target.value) })} className="w-full border border-slate-200 rounded px-1.5 py-0.5" /></label>
                <label>Y <input type="number" value={selectedEl.y} onChange={(e) => updateElement(selectedEl.id, { y: Number(e.target.value) })} className="w-full border border-slate-200 rounded px-1.5 py-0.5" /></label>
                <label>W <input type="number" value={selectedEl.w} onChange={(e) => updateElement(selectedEl.id, { w: Number(e.target.value) })} className="w-full border border-slate-200 rounded px-1.5 py-0.5" /></label>
                <label>H <input type="number" value={selectedEl.h} onChange={(e) => updateElement(selectedEl.id, { h: Number(e.target.value) })} className="w-full border border-slate-200 rounded px-1.5 py-0.5" /></label>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Fullscreen Presenter Mode */}
      {presenting && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-6">
          <div
            className="relative w-full max-w-[1200px] aspect-video shadow-2xl overflow-hidden rounded"
            style={{ background: activeSlide.background }}
          >
            {activeSlide.elements.map((el) => (
              <SlideElementBox key={el.id} el={el} selected={false} readOnly />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-4 text-white text-sm">
            <button
              onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span>Slide {safeIdx + 1} / {content.slides.length}</span>
            <button
              onClick={() => setActiveSlideIdx((i) => Math.min(content.slides.length - 1, i + 1))}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              onClick={() => setPresenting(false)}
              className="ml-6 inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white/15 hover:bg-white/25"
            >
              <X className="w-4 h-4" /> Exit (ESC)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const SlideElementBox: React.FC<{
  el: SlideElement;
  selected: boolean;
  readOnly?: boolean;
  onMouseDown?: (e: React.MouseEvent) => void;
  onResizeDown?: (e: React.MouseEvent) => void;
  onTextChange?: (txt: string) => void;
}> = ({ el, selected, readOnly, onMouseDown, onResizeDown, onTextChange }) => {
  const [inlineEdit, setInlineEdit] = useState(false);

  const style: React.CSSProperties = {
    position: 'absolute',
    left: `${(el.x / 960) * 100}%`,
    top: `${(el.y / 540) * 100}%`,
    width: `${(el.w / 960) * 100}%`,
    height: `${(el.h / 540) * 100}%`,
    cursor: readOnly ? 'default' : 'move',
  };

  return (
    <div
      style={style}
      onMouseDown={readOnly || inlineEdit ? undefined : onMouseDown}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={() => {
        if (!readOnly && el.type === 'text') setInlineEdit(true);
      }}
      className={selected && !readOnly ? 'ring-2 ring-orange-500' : ''}
    >
      {el.type === 'text' && (
        inlineEdit ? (
          <textarea
            autoFocus
            value={el.text || ''}
            onChange={(e) => onTextChange?.(e.target.value)}
            onBlur={() => setInlineEdit(false)}
            style={{
              fontSize: `${el.fontSize || 18}px`,
              fontWeight: el.bold ? 700 : 400,
              fontStyle: el.italic ? 'italic' : 'normal',
              color: el.color || '#0f172a',
              textAlign: el.align || 'left',
            }}
            className="w-full h-full bg-white/10 outline-none resize-none leading-snug"
          />
        ) : (
          <div
            style={{
              fontSize: `${el.fontSize || 18}px`,
              fontWeight: el.bold ? 700 : 400,
              fontStyle: el.italic ? 'italic' : 'normal',
              color: el.color || '#0f172a',
              textAlign: el.align || 'left',
              whiteSpace: 'pre-wrap',
            }}
            className="w-full h-full leading-snug overflow-hidden"
          >
            {el.text}
          </div>
        )
      )}

      {el.type === 'rect' && (
        <div
          className="w-full h-full"
          style={{
            background: el.fill || '#38bdf8',
            border: el.strokeWidth ? `${el.strokeWidth}px solid ${el.stroke || '#0f172a'}` : undefined,
            borderRadius: `${el.borderRadius || 0}px`,
          }}
        />
      )}

      {el.type === 'ellipse' && (
        <div
          className="w-full h-full rounded-full"
          style={{
            background: el.fill || '#38bdf8',
            border: el.strokeWidth ? `${el.strokeWidth}px solid ${el.stroke || '#0f172a'}` : undefined,
          }}
        />
      )}

      {el.type === 'triangle' && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full">
          <polygon points="50,4 96,96 4,96" fill={el.fill || '#38bdf8'} stroke={el.stroke} strokeWidth={el.strokeWidth || 0} />
        </svg>
      )}

      {el.type === 'line' && (
        <div className="w-full h-full flex items-center">
          <div className="w-full" style={{ height: `${Math.max(2, el.strokeWidth || 3)}px`, background: el.fill || el.stroke || '#0f172a' }} />
        </div>
      )}

      {el.type === 'image' && el.src && (
        <img src={el.src} alt="" className="w-full h-full object-contain pointer-events-none" />
      )}

      {selected && !readOnly && (
        <div
          onMouseDown={onResizeDown}
          className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 bg-white border-2 border-orange-600 rounded-xs cursor-nwse-resize"
        />
      )}
    </div>
  );
};

const PBtn: React.FC<{ onClick: () => void; label: string }> = ({ onClick, label }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium"
  >
    <Plus className="w-3 h-3" /> {label.replace(/^\+\s*/, '')}
  </button>
);

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import FontFamily from '@tiptap/extension-font-family';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  Code,
  Columns,
  Download,
  FileCheck,
  FileText,
  GitPullRequest,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Mail,
  Minus,
  Printer,
  Quote,
  Redo2,
  Search,
  Stamp,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import type { WordContent } from '../../types';
import type { OmniDocsYjsProvider } from '../../collab/yjsProvider';
import { runMailMergeApi } from '../../api';

interface Props {
  docId?: string;
  content: WordContent;
  onChange: (next: WordContent) => void;
  onExport: (format: string) => void;
  zoom: number;
  onZoomChange: (z: number) => void;
  yjsProvider?: OmniDocsYjsProvider | null;
  readOnly?: boolean;
}

type RibbonTab = 'home' | 'insert' | 'layout' | 'review' | 'view';

const PAGE_DIMS = {
  A4: { w: 794, h: 1123 },
  Letter: { w: 816, h: 1056 },
  Legal: { w: 816, h: 1344 },
};

export const DocumentEditor: React.FC<Props> = ({
  docId,
  content,
  onChange,
  onExport,
  zoom,
  onZoomChange,
  yjsProvider,
  readOnly = false,
}) => {
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('home');
  const [showOutline, setShowOutline] = useState(true);
  const [showFind, setShowFind] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [replaceMsg, setReplaceMsg] = useState('');
  const [mailMergeOpen, setMailMergeOpen] = useState(false);
  const [mailMergeJson, setMailMergeJson] = useState(
    JSON.stringify(
      [
        { name: 'Rina Kusuma', company: 'Nusantara Cloud', plan: 'Enterprise' },
        { name: 'Budi Santoso', company: 'Garuda FinTech', plan: 'Pro' },
      ],
      null,
      2
    )
  );
  const [mailMergeResult, setMailMergeResult] = useState<string | null>(null);
  const latestContentRef = useRef(content);
  latestContentRef.current = content;

  const editor = useEditor(
    {
      editable: !readOnly,
      extensions: [
        StarterKit.configure(yjsProvider ? { history: false } : {}),
        Underline,
        TextStyle,
        Color,
        FontFamily,
        Highlight.configure({ multicolor: true }),
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        Image.configure({ allowBase64: true }),
        Link.configure({ openOnClick: false }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({ placeholder: 'Start typing your document...' }),
        CharacterCount,
        ...(yjsProvider
          ? [
              Collaboration.configure({ document: yjsProvider.doc }),
              CollaborationCursor.configure({
                provider: yjsProvider,
                user: yjsProvider.user,
              }),
            ]
          : []),
      ],
      content: yjsProvider ? undefined : content.html,
      editorProps: {
        attributes: {
          class: 'omnidocs-prose',
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (readOnly) return;
        const html = ed.getHTML();
        if (html !== latestContentRef.current.html) {
          onChange({ ...latestContentRef.current, html });
        }
      },
    },
    [yjsProvider, readOnly]
  );

  // Seed Yjs XmlFragment from persisted HTML once initial CRDT sync completes if the Yjs doc is empty
  useEffect(() => {
    if (!editor || !yjsProvider) return;
    const unsub = yjsProvider.onSync(() => {
      const frag = yjsProvider.doc.getXmlFragment('default');
      if (frag.length === 0 && latestContentRef.current.html) {
        editor.commands.setContent(latestContentRef.current.html, false);
      }
    });
    return unsub;
  }, [editor, yjsProvider]);

  // Sync external document changes when not in Yjs CRDT mode
  useEffect(() => {
    if (!yjsProvider && editor && editor.getHTML() !== content.html) {
      editor.commands.setContent(content.html, false);
    }
  }, [content.html, editor, yjsProvider]);

  const headings = useMemo(() => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(content.html || '', 'text/html');
    return Array.from(doc.querySelectorAll('h1, h2, h3')).map((el, i) => ({
      id: i,
      level: Number(el.tagName[1]),
      text: el.textContent?.trim() || 'Untitled Heading',
    }));
  }, [content.html]);

  const pageSize = PAGE_DIMS[content.pageSize] || PAGE_DIMS.A4;
  const paperWidth = content.orientation === 'landscape' ? pageSize.h : pageSize.w;
  const paperMinHeight = content.orientation === 'landscape' ? pageSize.w : pageSize.h;

  const insertImage = () => {
    if (!editor) return;
    const url = window.prompt('Enter image URL (https://... or data:image/...):');
    if (url) editor.chain().focus().setImage({ src: url }).run();
  };

  const insertLink = () => {
    if (!editor) return;
    const prev = editor.getAttributes('link').href || '';
    const url = window.prompt('Enter link URL:', prev);
    if (url === null) return;
    if (url === '') editor.chain().focus().unsetLink().run();
    else editor.chain().focus().setLink({ href: url }).run();
  };

  const runReplaceAll = () => {
    if (!editor || !findText) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    const matches = content.html.match(regex)?.length ?? 0;
    if (matches === 0) {
      setReplaceMsg('No matches found');
      return;
    }
    const nextHtml = content.html.replace(regex, replaceText);
    editor.commands.setContent(nextHtml, true);
    setReplaceMsg(`Replaced ${matches} occurrence(s)`);
  };

  // Enterprise Word helpers: Auto-TOC, Footnotes, Track Changes, Mail Merge
  const insertAutoToc = () => {
    if (!editor || readOnly) return;
    if (headings.length === 0) {
      window.alert('Add H1/H2/H3 headings first to generate a Table of Contents.');
      return;
    }
    const items = headings
      .map((h) => `<li style="margin-left:${(h.level - 1) * 16}px">${h.text}</li>`)
      .join('');
    editor
      .chain()
      .focus()
      .insertContent(`<blockquote><strong>Table of Contents</strong><ul>${items}</ul></blockquote>`)
      .run();
  };

  const addFootnote = () => {
    if (!editor || readOnly) return;
    const text = window.prompt('Enter footnote text:');
    if (!text?.trim()) return;
    const nextNotes = [...(content.footnotes || []), { id: `fn-${Date.now()}`, text: text.trim() }];
    editor.chain().focus().insertContent(`<sup>[${nextNotes.length}]</sup>`).run();
    onChange({ ...content, footnotes: nextNotes });
  };

  const insertTrackedSuggestion = (kind: 'insert' | 'delete') => {
    if (!editor || readOnly) return;
    const text = window.prompt(kind === 'insert' ? 'Suggested text to insert:' : 'Suggested text to mark for deletion:');
    if (!text?.trim()) return;
    const snippet =
      kind === 'insert'
        ? `<mark style="background:#dcfce7;color:#166534">[+INS: ${text.trim()}]</mark> `
        : `<mark style="background:#fee2e2;color:#991b1b"><s>[-DEL: ${text.trim()}]</s></mark> `;
    editor.chain().focus().insertContent(snippet).run();
  };

  const resolveAllTrackedChanges = (mode: 'accept' | 'reject') => {
    if (!editor || readOnly) return;
    let html = editor.getHTML();
    if (mode === 'accept') {
      html = html
        .replace(/<mark[^>]*>\[\+INS:\s*([^\]]+)\]<\/mark>/gi, '$1')
        .replace(/<mark[^>]*>(?:<s>)?\[-DEL:\s*[^\]]+\](?:<\/s>)?<\/mark>/gi, '');
    } else {
      html = html
        .replace(/<mark[^>]*>\[\+INS:\s*[^\]]+\]<\/mark>/gi, '')
        .replace(/<mark[^>]*>(?:<s>)?\[-DEL:\s*([^\]]+)\](?:<\/s>)?<\/mark>/gi, '$1');
    }
    editor.commands.setContent(html, true);
  };

  const handleRunMailMerge = async (createDocs: boolean) => {
    if (!docId) return;
    try {
      const records = JSON.parse(mailMergeJson) as Array<Record<string, string>>;
      const res = await runMailMergeApi(docId, records, createDocs);
      setMailMergeResult(
        createDocs
          ? `Created ${res.count} merged document(s) in this Room!`
          : `Previewed ${res.count} merged record(s): ${res.results.map((r) => r.title).join(', ')}`
      );
    } catch (err) {
      setMailMergeResult(`Mail Merge error: ${(err as Error).message}`);
    }
  };

  const words = editor?.storage.characterCount.words() ?? 0;
  const chars = editor?.storage.characterCount.characters() ?? 0;

  return (
    <div className="flex flex-col h-full bg-[#eef1f5]">
      {/* Ribbon Tabs + Toolbar */}
      <div className="no-print bg-white border-b border-slate-200 select-none">
        <div className="flex items-center justify-between px-3 pt-1.5 border-b border-slate-100 text-xs font-medium">
          <div className="flex items-center gap-1">
            {(['home', 'insert', 'layout', 'review', 'view'] as RibbonTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setRibbonTab(t)}
                className={`px-3 py-1.5 rounded-t-md capitalize transition ${
                  ribbonTab === t
                    ? 'bg-blue-50 text-blue-700 border-b-2 border-blue-600 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pb-1">
            <button
              onClick={() => setShowFind((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs ${
                showFind ? 'bg-blue-100 text-blue-700' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Search className="w-3.5 h-3.5" /> Find &amp; Replace
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-600 hover:bg-slate-100"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <div className="h-4 w-px bg-slate-200 mx-1" />
            {(['docx', 'pdf', 'html', 'md', 'txt'] as const).map((fmt) => (
              <button
                key={fmt}
                onClick={() => onExport(fmt)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700 transition uppercase"
                title={`Export as .${fmt}`}
              >
                <Download className="w-3 h-3" /> {fmt}
              </button>
            ))}
          </div>
        </div>

        {/* Active Ribbon Row */}
        <div className="flex flex-wrap items-center gap-1 px-3 py-2 min-h-[44px]">
          {ribbonTab === 'home' && editor && (
            <>
              <Btn onClick={() => editor.chain().focus().undo().run()} title="Undo"><Undo2 className="w-4 h-4" /></Btn>
              <Btn onClick={() => editor.chain().focus().redo().run()} title="Redo"><Redo2 className="w-4 h-4" /></Btn>
              <Sep />
              <select
                className="h-7 px-2 text-xs border border-slate-200 rounded bg-white text-slate-700"
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'default') editor.chain().focus().unsetFontFamily().run();
                  else editor.chain().focus().setFontFamily(val).run();
                }}
                defaultValue="default"
              >
                <option value="default">Inter (Default)</option>
                <option value="Georgia, serif">Georgia Serif</option>
                <option value="'Times New Roman', serif">Times New Roman</option>
                <option value="Arial, sans-serif">Arial</option>
                <option value="'Courier New', monospace">Courier New</option>
              </select>
              <Sep />
              <Btn active={editor.isActive('heading', { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} title="Heading 1"><Heading1 className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} title="Heading 2"><Heading2 className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('heading', { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} title="Heading 3"><Heading3 className="w-4 h-4" /></Btn>
              <Sep />
              <Btn active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} title="Bold"><Bold className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} title="Italic"><Italic className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} title="Underline"><UnderlineIcon className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()} title="Strikethrough"><Strikethrough className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('highlight')} onClick={() => editor.chain().focus().toggleHighlight().run()} title="Highlight"><Highlighter className="w-4 h-4" /></Btn>
              <input
                type="color"
                title="Text Color"
                className="w-6 h-6 p-0.5 rounded border border-slate-200 cursor-pointer"
                onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
                defaultValue="#0f172a"
              />
              <Sep />
              <Btn active={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()} title="Align Left"><AlignLeft className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()} title="Align Center"><AlignCenter className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()} title="Align Right"><AlignRight className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive({ textAlign: 'justify' })} onClick={() => editor.chain().focus().setTextAlign('justify').run()} title="Justify"><AlignJustify className="w-4 h-4" /></Btn>
              <Sep />
              <Btn active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} title="Bullet List"><List className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} title="Numbered List"><ListOrdered className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('taskList')} onClick={() => editor.chain().focus().toggleTaskList().run()} title="Checklist"><CheckSquare className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()} title="Blockquote"><Quote className="w-4 h-4" /></Btn>
              <Btn active={editor.isActive('codeBlock')} onClick={() => editor.chain().focus().toggleCodeBlock().run()} title="Code Block"><Code className="w-4 h-4" /></Btn>
            </>
          )}

          {ribbonTab === 'insert' && editor && (
            <>
              <ActionBtn
                icon={<TableIcon className="w-4 h-4" />}
                label="Table (3×3)"
                onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              />
              <ActionBtn
                icon={<TableIcon className="w-4 h-4" />}
                label="+ Row"
                onClick={() => editor.chain().focus().addRowAfter().run()}
              />
              <ActionBtn
                icon={<TableIcon className="w-4 h-4" />}
                label="+ Column"
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              />
              <Sep />
              <ActionBtn icon={<ImageIcon className="w-4 h-4" />} label="Image" onClick={insertImage} />
              <ActionBtn icon={<Link2 className="w-4 h-4" />} label="Hyperlink" onClick={insertLink} />
              <ActionBtn
                icon={<Minus className="w-4 h-4" />}
                label="Divider / Break"
                onClick={() => editor.chain().focus().setHorizontalRule().run()}
              />
              <Sep />
              <ActionBtn icon={<ListTree className="w-4 h-4" />} label="Auto TOC" onClick={insertAutoToc} />
              <ActionBtn icon={<FileText className="w-4 h-4" />} label="Footnote" onClick={addFootnote} />
              <ActionBtn
                icon={<Mail className="w-4 h-4" />}
                label="Mail Merge"
                onClick={() => setMailMergeOpen((v) => !v)}
              />
            </>
          )}

          {ribbonTab === 'layout' && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
              <label className="flex items-center gap-1.5">
                <span className="font-medium">Size:</span>
                <select
                  value={content.pageSize}
                  onChange={(e) => onChange({ ...content, pageSize: e.target.value as WordContent['pageSize'] })}
                  className="border border-slate-200 rounded px-2 py-1 bg-white"
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="Letter">US Letter</option>
                  <option value="Legal">US Legal</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-medium">Orientation:</span>
                <select
                  value={content.orientation}
                  onChange={(e) => onChange({ ...content, orientation: e.target.value as WordContent['orientation'] })}
                  className="border border-slate-200 rounded px-2 py-1 bg-white"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-medium">Margin (mm):</span>
                <input
                  type="number"
                  min={10}
                  max={50}
                  value={content.margins.left}
                  onChange={(e) => {
                    const m = Number(e.target.value) || 20;
                    onChange({ ...content, margins: { top: m, right: m, bottom: m, left: m } });
                  }}
                  className="w-16 border border-slate-200 rounded px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-medium">Header:</span>
                <input
                  type="text"
                  value={content.headerText}
                  onChange={(e) => onChange({ ...content, headerText: e.target.value })}
                  className="w-40 border border-slate-200 rounded px-2 py-1"
                  placeholder="Header text..."
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-medium">Footer:</span>
                <input
                  type="text"
                  value={content.footerText}
                  onChange={(e) => onChange({ ...content, footerText: e.target.value })}
                  className="w-40 border border-slate-200 rounded px-2 py-1"
                  placeholder="Footer text..."
                />
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={content.showPageNumbers}
                  onChange={(e) => onChange({ ...content, showPageNumbers: e.target.checked })}
                />
                <span>Page numbers</span>
              </label>
              <label className="flex items-center gap-1.5">
                <Columns className="w-3.5 h-3.5 text-slate-500" />
                <span className="font-medium">Columns:</span>
                <select
                  value={content.columns || 1}
                  onChange={(e) => onChange({ ...content, columns: Number(e.target.value) as 1 | 2 | 3 })}
                  className="border border-slate-200 rounded px-2 py-1 bg-white"
                >
                  <option value={1}>1 Column</option>
                  <option value={2}>2 Columns</option>
                  <option value={3}>3 Columns</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <Stamp className="w-3.5 h-3.5 text-slate-500" />
                <span className="font-medium">Watermark:</span>
                <input
                  type="text"
                  value={content.watermarkText || ''}
                  onChange={(e) => onChange({ ...content, watermarkText: e.target.value })}
                  placeholder="CONFIDENTIAL..."
                  className="w-32 border border-slate-200 rounded px-2 py-1"
                />
              </label>
            </div>
          )}

          {ribbonTab === 'review' && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <button
                onClick={() => onChange({ ...content, trackChanges: !content.trackChanges })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-medium ${
                  content.trackChanges
                    ? 'bg-amber-50 border-amber-400 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <GitPullRequest className="w-3.5 h-3.5" />
                Track Changes: {content.trackChanges ? 'ON' : 'OFF'}
              </button>
              <ActionBtn
                icon={<FileCheck className="w-3.5 h-3.5 text-emerald-600" />}
                label="Suggest Insert"
                onClick={() => insertTrackedSuggestion('insert')}
              />
              <ActionBtn
                icon={<Strikethrough className="w-3.5 h-3.5 text-rose-600" />}
                label="Suggest Delete"
                onClick={() => insertTrackedSuggestion('delete')}
              />
              <Sep />
              <button
                onClick={() => resolveAllTrackedChanges('accept')}
                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
              >
                Accept All Revisions
              </button>
              <button
                onClick={() => resolveAllTrackedChanges('reject')}
                className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium"
              >
                Reject All Revisions
              </button>
            </div>
          )}

          {ribbonTab === 'view' && (
            <div className="flex items-center gap-3 text-xs text-slate-700">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showOutline} onChange={(e) => setShowOutline(e.target.checked)} />
                <span>Document Outline Panel</span>
              </label>
              <Sep />
              <span className="font-medium">Zoom:</span>
              {[75, 100, 125, 150].map((z) => (
                <button
                  key={z}
                  onClick={() => onZoomChange(z)}
                  className={`px-2 py-1 rounded ${zoom === z ? 'bg-blue-600 text-white' : 'bg-slate-100 hover:bg-slate-200'}`}
                >
                  {z}%
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Mail Merge Drawer (Enterprise) */}
        {mailMergeOpen && (
          <div className="px-3 py-2.5 bg-indigo-50/70 border-t border-indigo-200 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-900">
                Enterprise Mail Merge — Use <code>{'{{name}}'}</code>, <code>{'{{company}}'}</code> placeholders in document
              </span>
              <button onClick={() => setMailMergeOpen(false)} className="text-indigo-600 hover:underline">Close</button>
            </div>
            <div className="flex flex-wrap gap-2 items-start">
              <textarea
                rows={3}
                value={mailMergeJson}
                onChange={(e) => setMailMergeJson(e.target.value)}
                className="flex-1 min-w-[280px] font-mono text-[11px] bg-white border border-indigo-200 rounded p-2"
              />
              <div className="flex flex-col gap-1.5">
                <button
                  onClick={() => handleRunMailMerge(false)}
                  className="px-3 py-1.5 rounded bg-white border border-indigo-300 text-indigo-700 font-medium hover:bg-indigo-100"
                >
                  Dry-Run Preview
                </button>
                <button
                  onClick={() => handleRunMailMerge(true)}
                  className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                >
                  Generate Merged Docs
                </button>
              </div>
            </div>
            {mailMergeResult && <div className="text-indigo-800 font-medium">{mailMergeResult}</div>}
          </div>
        )}

        {/* Find & Replace Drawer */}
        {showFind && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-50 border-t border-slate-200 text-xs">
            <input
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              placeholder="Find text..."
              className="border border-slate-300 rounded px-2 py-1 bg-white w-44"
            />
            <input
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="Replace with..."
              className="border border-slate-300 rounded px-2 py-1 bg-white w-44"
            />
            <button
              onClick={runReplaceAll}
              className="px-3 py-1 rounded bg-blue-600 text-white font-medium hover:bg-blue-700"
            >
              Replace All
            </button>
            {replaceMsg && <span className="text-slate-600">{replaceMsg}</span>}
          </div>
        )}
      </div>

      {/* Main Workspace: Outline + Paginated Canvas */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {showOutline && (
          <aside className="no-print w-56 shrink-0 bg-white border-r border-slate-200 p-3 overflow-y-auto hidden md:block">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              <FileText className="w-3.5 h-3.5" /> Document Outline
            </div>
            {headings.length === 0 ? (
              <p className="text-xs text-slate-400">Add H1/H2/H3 headings to navigate your document.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {headings.map((h) => (
                  <li
                    key={h.id}
                    style={{ paddingLeft: `${(h.level - 1) * 12}px` }}
                    className="truncate text-slate-700 py-1 px-1.5 rounded hover:bg-slate-100"
                  >
                    {h.text}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        <div className="flex-1 overflow-auto p-6 md:p-10 flex justify-center">
          <div
            className="print-surface bg-white shadow-md border border-slate-200/80 transition-transform origin-top flex flex-col justify-between"
            style={{
              width: `${paperWidth}px`,
              minHeight: `${paperMinHeight}px`,
              transform: `scale(${zoom / 100})`,
              marginBottom: zoom > 100 ? `${(zoom - 100) * 6}px` : '40px',
            }}
          >
            {/* Header Zone */}
            <div className="px-10 pt-5 pb-2 border-b border-dashed border-slate-100 text-[11px] text-slate-400 flex justify-between">
              <span>{content.headerText}</span>
              <span>{content.pageSize} • {content.orientation}</span>
            </div>

            {/* Editable Page Body (supports Multi-Column Layout + Watermark + Footnotes) */}
            <div
              className="relative flex-1"
              style={{
                paddingTop: `${Math.max(16, content.margins.top * 1.5)}px`,
                paddingRight: `${Math.max(24, content.margins.right * 2)}px`,
                paddingBottom: `${Math.max(24, content.margins.bottom * 1.5)}px`,
                paddingLeft: `${Math.max(24, content.margins.left * 2)}px`,
              }}
            >
              {content.watermarkText && (
                <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden">
                  <span className="text-6xl font-black tracking-widest uppercase text-slate-400/20 -rotate-30 whitespace-nowrap">
                    {content.watermarkText}
                  </span>
                </div>
              )}
              <div
                style={{
                  columnCount: content.columns || 1,
                  columnGap: content.columns && content.columns > 1 ? '28px' : undefined,
                }}
              >
                <EditorContent editor={editor} />
              </div>

              {content.footnotes && content.footnotes.length > 0 && (
                <div className="mt-8 pt-3 border-t border-slate-200 space-y-1 text-[11px] text-slate-600">
                  {content.footnotes.map((fn, i) => (
                    <div key={fn.id} className="flex items-start justify-between gap-2">
                      <span><strong>[{i + 1}]</strong> {fn.text}</span>
                      {!readOnly && (
                        <button
                          onClick={() =>
                            onChange({
                              ...content,
                              footnotes: (content.footnotes || []).filter((f) => f.id !== fn.id),
                            })
                          }
                          className="text-slate-400 hover:text-red-500 text-[10px]"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer Zone */}
            <div className="px-10 py-4 border-t border-dashed border-slate-100 text-[11px] text-slate-400 flex justify-between">
              <span>{content.footerText}</span>
              {content.showPageNumbers && <span>Page 1</span>}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <div className="no-print h-7 bg-white border-t border-slate-200 px-3 flex items-center justify-between text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span>Document Editor (OOXML / DOCX)</span>
          <span>Words: <strong className="text-slate-700">{words}</strong></span>
          <span>Characters: <strong className="text-slate-700">{chars}</strong></span>
        </div>
        <div className="flex items-center gap-2">
          <span>Zoom</span>
          <input
            type="range"
            min={60}
            max={160}
            value={zoom}
            onChange={(e) => onZoomChange(Number(e.target.value))}
            className="w-24 accent-blue-600"
          />
          <span className="w-9 text-right font-medium text-slate-700">{zoom}%</span>
        </div>
      </div>
    </div>
  );
};

const Btn: React.FC<{ active?: boolean; onClick: () => void; title: string; children: React.ReactNode }> = ({
  active,
  onClick,
  title,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`p-1.5 rounded transition ${
      active ? 'bg-blue-100 text-blue-700' : 'text-slate-700 hover:bg-slate-100'
    }`}
  >
    {children}
  </button>
);

const ActionBtn: React.FC<{ icon: React.ReactNode; label: string; onClick: () => void }> = ({
  icon,
  label,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
  >
    {icon}
    {label}
  </button>
);

const Sep: React.FC = () => <div className="h-5 w-px bg-slate-200 mx-1" />;

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuid } from 'uuid';
import type {
  CellContent,
  DocumentType,
  FormContent,
  FormSubmission,
  PdfContent,
  SlideContent,
  StudioContent,
  StudioDocument,
  StudioDocumentMeta,
  WordContent,
} from './types.js';
import { detectFormatByExtension } from './formats.js';
import {
  createDefaultWordContent,
  exportWordToDocx,
  exportWordToHtml,
  exportWordToMarkdown,
  exportWordToPdf,
  exportWordToTxt,
  importWordBuffer,
} from './converters/wordConverter.js';
import {
  createDefaultCellContent,
  exportCellToCsv,
  exportCellToPdf,
  exportCellToXlsx,
  importCellBuffer,
} from './converters/cellConverter.js';
import {
  createDefaultSlideContent,
  exportSlideToPdf,
  exportSlideToPptx,
  importSlideBuffer,
} from './converters/slideConverter.js';
import {
  createDefaultPdfBuffer,
  flattenPdfWithAnnotations,
  inspectPdfBuffer,
} from './converters/pdfConverter.js';
import {
  createDefaultFormContent,
  exportFormResponsesToCsv,
  exportFormResponsesToXlsx,
  exportFormToPdf,
} from './converters/formConverter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const META_DIR = path.join(DATA_DIR, 'meta');
const BLOB_DIR = path.join(DATA_DIR, 'blobs');

export async function ensureStorage(): Promise<void> {
  await fs.mkdir(META_DIR, { recursive: true });
  await fs.mkdir(BLOB_DIR, { recursive: true });

  const existing = (await fs.readdir(META_DIR)).filter((f) => f.endsWith('.json'));
  if (existing.length === 0) {
    await createDocument({ title: 'Project Proposal', type: 'word', extension: 'docx', roomId: 'room-collab' });
    await createDocument({ title: 'Q3 Financial Model', type: 'cell', extension: 'xlsx', roomId: 'room-collab' });
    await createDocument({ title: 'Product Roadmap Deck', type: 'slide', extension: 'pptx', roomId: 'room-public' });
    await createDocument({ title: 'Contract Review', type: 'pdf', extension: 'pdf', roomId: 'room-public' });
    await createDocument({ title: 'Client Onboarding Form', type: 'form', extension: 'oform', roomId: 'room-forms' });
  } else {
    // Ensure at least one sample form exists if upgrading from initial seed
    const all = await listDocuments();
    if (!all.some((d) => d.type === 'form')) {
      await createDocument({ title: 'Client Onboarding Form', type: 'form', extension: 'oform', roomId: 'room-forms' });
    }
  }
}

function metaPath(id: string): string {
  return path.join(META_DIR, `${id}.json`);
}

function blobPath(id: string): string {
  return path.join(BLOB_DIR, `${id}.pdf`);
}

function toMeta(doc: StudioDocument): StudioDocumentMeta {
  const { content: _content, ...meta } = doc;
  return meta;
}

export async function listDocuments(roomId?: string): Promise<StudioDocumentMeta[]> {
  await fs.mkdir(META_DIR, { recursive: true });
  const files = (await fs.readdir(META_DIR)).filter((f) => f.endsWith('.json'));
  const items: StudioDocumentMeta[] = [];

  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(META_DIR, file), 'utf8');
      const doc = JSON.parse(raw) as StudioDocument;
      if (roomId && doc.roomId !== roomId) continue;
      items.push(toMeta(doc));
    } catch {
      // skip corrupted entry
    }
  }

  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getDocument(id: string): Promise<StudioDocument | null> {
  try {
    const raw = await fs.readFile(metaPath(id), 'utf8');
    return JSON.parse(raw) as StudioDocument;
  } catch {
    return null;
  }
}

export async function getRawPdfBuffer(id: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(blobPath(id));
  } catch {
    return null;
  }
}

export async function createDocument(opts: {
  title?: string;
  type: DocumentType;
  extension?: string;
  roomId?: string;
}): Promise<StudioDocument> {
  const id = uuid();
  const now = new Date().toISOString();
  const defaultExt: Record<DocumentType, string> = {
    word: 'docx',
    cell: 'xlsx',
    slide: 'pptx',
    pdf: 'pdf',
    form: 'oform',
  };
  const ext = (opts.extension || defaultExt[opts.type]).toLowerCase();
  const title = (opts.title || `Untitled ${opts.type.toUpperCase()}`).trim();

  let content: StudioContent;
  let sizeBytes = 0;

  if (opts.type === 'word') {
    content = createDefaultWordContent(title);
    sizeBytes = Buffer.byteLength(JSON.stringify(content));
  } else if (opts.type === 'cell') {
    content = createDefaultCellContent(title);
    sizeBytes = Buffer.byteLength(JSON.stringify(content));
  } else if (opts.type === 'slide') {
    content = createDefaultSlideContent(title);
    sizeBytes = Buffer.byteLength(JSON.stringify(content));
  } else if (opts.type === 'form') {
    content = createDefaultFormContent(title);
    sizeBytes = Buffer.byteLength(JSON.stringify(content));
  } else {
    const created = await createDefaultPdfBuffer(title);
    content = created.content;
    sizeBytes = created.buffer.length;
    await fs.writeFile(blobPath(id), created.buffer);
  }

  const doc: StudioDocument = {
    id,
    title,
    type: opts.type,
    extension: ext,
    roomId: opts.roomId || (opts.type === 'form' ? 'room-forms' : 'room-collab'),
    createdAt: now,
    updatedAt: now,
    sizeBytes,
    favorite: false,
    comments: [],
    versions: [{ id: uuid(), label: 'Initial version', savedAt: now, sizeBytes }],
    content,
  };

  await fs.writeFile(metaPath(id), JSON.stringify(doc, null, 2), 'utf8');
  return doc;
}

export async function importUploadedDocument(
  filename: string,
  buffer: Buffer,
  roomId?: string
): Promise<StudioDocument> {
  const id = uuid();
  const now = new Date().toISOString();
  const spec = detectFormatByExtension(filename);
  const title = filename.replace(/\.[^.]+$/, '') || 'Imported File';

  let content: StudioContent;
  if (spec.type === 'word') {
    content = await importWordBuffer(buffer, spec.ext, title);
  } else if (spec.type === 'cell') {
    content = await importCellBuffer(buffer, spec.ext);
  } else if (spec.type === 'slide') {
    content = await importSlideBuffer(buffer, spec.ext);
  } else if (spec.type === 'form') {
    try {
      content = JSON.parse(buffer.toString('utf8')) as FormContent;
    } catch {
      content = createDefaultFormContent(title);
    }
  } else {
    content = await inspectPdfBuffer(buffer);
    await fs.writeFile(blobPath(id), buffer);
  }

  const doc: StudioDocument = {
    id,
    title,
    type: spec.type,
    extension: spec.ext,
    roomId: roomId || 'room-collab',
    createdAt: now,
    updatedAt: now,
    sizeBytes: buffer.length,
    favorite: false,
    comments: [],
    versions: [{ id: uuid(), label: `Imported .${spec.ext}`, savedAt: now, sizeBytes: buffer.length }],
    content,
  };

  await fs.writeFile(metaPath(id), JSON.stringify(doc, null, 2), 'utf8');
  return doc;
}

export async function saveDocumentContent(
  id: string,
  content: StudioContent,
  snapshotLabel?: string
): Promise<StudioDocument | null> {
  const doc = await getDocument(id);
  if (!doc) return null;

  const now = new Date().toISOString();
  doc.content = content;
  doc.updatedAt = now;
  doc.sizeBytes = Buffer.byteLength(JSON.stringify(content));

  if (snapshotLabel) {
    doc.versions.unshift({
      id: uuid(),
      label: snapshotLabel,
      savedAt: now,
      sizeBytes: doc.sizeBytes,
    });
    doc.versions = doc.versions.slice(0, 30);
  }

  await fs.writeFile(metaPath(id), JSON.stringify(doc, null, 2), 'utf8');
  return doc;
}

export async function addFormSubmission(
  id: string,
  submittedBy: string,
  answers: Record<string, string | boolean>
): Promise<{ document: StudioDocument; submission: FormSubmission } | null> {
  const doc = await getDocument(id);
  if (!doc || doc.type !== 'form') return null;
  const fc = doc.content as FormContent;
  const submission: FormSubmission = {
    id: `sub-${uuid().slice(0, 8)}`,
    submittedBy: submittedBy.trim() || 'Anonymous Filler',
    submittedAt: new Date().toISOString(),
    answers,
  };
  fc.submissions = [submission, ...(fc.submissions || [])];
  doc.updatedAt = submission.submittedAt;
  doc.sizeBytes = Buffer.byteLength(JSON.stringify(fc));
  await fs.writeFile(metaPath(id), JSON.stringify(doc, null, 2), 'utf8');
  return { document: doc, submission };
}

export async function patchDocumentMeta(
  id: string,
  patch: Partial<Pick<StudioDocument, 'title' | 'favorite' | 'comments' | 'roomId'>>
): Promise<StudioDocument | null> {
  const doc = await getDocument(id);
  if (!doc) return null;

  if (typeof patch.title === 'string' && patch.title.trim()) doc.title = patch.title.trim();
  if (typeof patch.favorite === 'boolean') doc.favorite = patch.favorite;
  if (typeof patch.roomId === 'string') doc.roomId = patch.roomId;
  if (Array.isArray(patch.comments)) doc.comments = patch.comments;
  doc.updatedAt = new Date().toISOString();

  await fs.writeFile(metaPath(id), JSON.stringify(doc, null, 2), 'utf8');
  return doc;
}

export async function deleteDocument(id: string): Promise<boolean> {
  try {
    await fs.unlink(metaPath(id));
    await fs.unlink(blobPath(id)).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

export async function exportDocument(id: string, format: string): Promise<{ buffer: Buffer; filename: string } | null> {
  const doc = await getDocument(id);
  if (!doc) return null;

  const target = format.toLowerCase();
  const safeBase = doc.title.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'document';

  if (doc.type === 'word') {
    const wc = doc.content as WordContent;
    if (target === 'docx') return { buffer: await exportWordToDocx(wc), filename: `${safeBase}.docx` };
    if (target === 'pdf') return { buffer: await exportWordToPdf(wc, doc.title), filename: `${safeBase}.pdf` };
    if (target === 'html') return { buffer: Buffer.from(exportWordToHtml(wc, doc.title), 'utf8'), filename: `${safeBase}.html` };
    if (target === 'md') return { buffer: Buffer.from(exportWordToMarkdown(wc), 'utf8'), filename: `${safeBase}.md` };
    return { buffer: Buffer.from(exportWordToTxt(wc), 'utf8'), filename: `${safeBase}.txt` };
  }

  if (doc.type === 'cell') {
    const cc = doc.content as CellContent;
    if (target === 'xlsx') return { buffer: await exportCellToXlsx(cc), filename: `${safeBase}.xlsx` };
    if (target === 'csv') return { buffer: Buffer.from(exportCellToCsv(cc), 'utf8'), filename: `${safeBase}.csv` };
    if (target === 'pdf') return { buffer: await exportCellToPdf(cc, doc.title), filename: `${safeBase}.pdf` };
    return { buffer: Buffer.from(JSON.stringify(cc, null, 2), 'utf8'), filename: `${safeBase}.json` };
  }

  if (doc.type === 'slide') {
    const sc = doc.content as SlideContent;
    if (target === 'pptx') return { buffer: await exportSlideToPptx(sc, doc.title), filename: `${safeBase}.pptx` };
    if (target === 'pdf') return { buffer: await exportSlideToPdf(sc, doc.title), filename: `${safeBase}.pdf` };
    return { buffer: Buffer.from(JSON.stringify(sc, null, 2), 'utf8'), filename: `${safeBase}.odsp` };
  }

  if (doc.type === 'form') {
    const fc = doc.content as FormContent;
    if (target === 'csv') return { buffer: Buffer.from(exportFormResponsesToCsv(fc), 'utf8'), filename: `${safeBase}_responses.csv` };
    if (target === 'xlsx') return { buffer: await exportFormResponsesToXlsx(fc, doc.title), filename: `${safeBase}_responses.xlsx` };
    if (target === 'pdf') return { buffer: await exportFormToPdf(fc, doc.title), filename: `${safeBase}.pdf` };
    return { buffer: Buffer.from(JSON.stringify(fc, null, 2), 'utf8'), filename: `${safeBase}.oform` };
  }

  if (doc.type === 'pdf') {
    const pc = doc.content as PdfContent;
    const raw = await getRawPdfBuffer(id);
    if (!raw) return null;
    const flattened = await flattenPdfWithAnnotations(raw, pc);
    return { buffer: flattened, filename: `${safeBase}.pdf` };
  }

  return null;
}

/**
 * Standalone Universal Document Converter (Pillar 5)
 * Converts any uploaded buffer directly to targetFormat without persisting to workspace.
 */
export async function convertBufferStandalone(
  filename: string,
  buffer: Buffer,
  targetFormat: string
): Promise<{ buffer: Buffer; filename: string }> {
  const spec = detectFormatByExtension(filename);
  const base = filename.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]+/g, '_') || 'converted';
  const target = targetFormat.toLowerCase();

  if (spec.type === 'word') {
    const wc = await importWordBuffer(buffer, spec.ext, base);
    if (target === 'docx') return { buffer: await exportWordToDocx(wc), filename: `${base}.docx` };
    if (target === 'pdf') return { buffer: await exportWordToPdf(wc, base), filename: `${base}.pdf` };
    if (target === 'html') return { buffer: Buffer.from(exportWordToHtml(wc, base), 'utf8'), filename: `${base}.html` };
    if (target === 'md') return { buffer: Buffer.from(exportWordToMarkdown(wc), 'utf8'), filename: `${base}.md` };
    return { buffer: Buffer.from(exportWordToTxt(wc), 'utf8'), filename: `${base}.txt` };
  }

  if (spec.type === 'cell') {
    const cc = await importCellBuffer(buffer, spec.ext);
    if (target === 'xlsx') return { buffer: await exportCellToXlsx(cc), filename: `${base}.xlsx` };
    if (target === 'csv') return { buffer: Buffer.from(exportCellToCsv(cc), 'utf8'), filename: `${base}.csv` };
    if (target === 'pdf') return { buffer: await exportCellToPdf(cc, base), filename: `${base}.pdf` };
    return { buffer: Buffer.from(JSON.stringify(cc, null, 2), 'utf8'), filename: `${base}.json` };
  }

  if (spec.type === 'slide') {
    const sc = await importSlideBuffer(buffer, spec.ext);
    if (target === 'pptx') return { buffer: await exportSlideToPptx(sc, base), filename: `${base}.pptx` };
    if (target === 'pdf') return { buffer: await exportSlideToPdf(sc, base), filename: `${base}.pdf` };
    return { buffer: Buffer.from(JSON.stringify(sc, null, 2), 'utf8'), filename: `${base}.json` };
  }

  return { buffer, filename: `${base}.${target}` };
}

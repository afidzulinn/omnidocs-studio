import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import { DATA_DIR, getDb, isDefaultDbPath } from './db.js';
import { getBlobStore } from './blobStore.js';
import { computeLineDiff, contentToReadableLines } from './versionDiff.js';
import type {
  CellContent,
  CommentItem,
  DocumentType,
  FormContent,
  FormSubmission,
  PdfContent,
  SlideContent,
  StudioContent,
  StudioDocument,
  StudioDocumentMeta,
  VersionDiffResult,
  VersionEntry,
  VersionSnapshot,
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
import { convertLegacyWithLibreOffice } from './converters/legacyConverter.js';

const LEGACY_META_DIR = path.join(DATA_DIR, 'meta');
const MAX_VERSIONS_PER_DOC = 50;

function pdfBlobKey(id: string): string {
  return `${id}.pdf`;
}

function getVersionEntries(documentId: string): VersionEntry[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, label, saved_at, size_bytes, author
       FROM document_versions
       WHERE document_id = ?
       ORDER BY saved_at DESC, rowid DESC`
    )
    .all(documentId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    savedAt: String(r.saved_at),
    sizeBytes: Number(r.size_bytes),
    author: r.author ? String(r.author) : undefined,
    hasSnapshot: true,
  }));
}

function hydrateDocumentMeta(row: Record<string, unknown>): StudioDocumentMeta {
  const id = String(row.id);
  return {
    id,
    tenantId: String(row.tenant_id || 'default'),
    title: String(row.title),
    type: row.type as DocumentType,
    extension: String(row.extension),
    roomId: row.room_id ? String(row.room_id) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    sizeBytes: Number(row.size_bytes),
    favorite: Boolean(row.favorite),
    comments: JSON.parse(String(row.comments_json || '[]')) as CommentItem[],
    versions: getVersionEntries(id),
  };
}

function hydrateDocument(row: Record<string, unknown>): StudioDocument {
  return {
    ...hydrateDocumentMeta(row),
    content: JSON.parse(String(row.content_json)) as StudioContent,
  };
}

function insertVersionSnapshot(opts: {
  documentId: string;
  label: string;
  savedAt: string;
  sizeBytes: number;
  author?: string;
  content: StudioContent;
  versionId?: string;
}): VersionEntry {
  const db = getDb();
  const id = opts.versionId || uuid();
  const author = opts.author || 'Workspace Author';
  db.prepare(
    `INSERT INTO document_versions (id, document_id, label, saved_at, size_bytes, author, content_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, opts.documentId, opts.label, opts.savedAt, opts.sizeBytes, author, JSON.stringify(opts.content));

  // Keep only the most recent MAX_VERSIONS_PER_DOC snapshots per document
  db.prepare(
    `DELETE FROM document_versions
     WHERE document_id = ? AND id NOT IN (
       SELECT id FROM document_versions WHERE document_id = ? ORDER BY saved_at DESC, rowid DESC LIMIT ?
     )`
  ).run(opts.documentId, opts.documentId, MAX_VERSIONS_PER_DOC);

  return {
    id,
    label: opts.label,
    savedAt: opts.savedAt,
    sizeBytes: opts.sizeBytes,
    author,
    hasSnapshot: true,
  };
}

async function migrateLegacyJsonDocumentsIfNeeded(): Promise<number> {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS cnt FROM documents').get() as { cnt: number }).cnt;
  if (count > 0 || !isDefaultDbPath() || !fsSync.existsSync(LEGACY_META_DIR)) return count;

  const files = (await fs.readdir(LEGACY_META_DIR)).filter((f) => f.endsWith('.json'));
  let migrated = 0;
  for (const file of files) {
    try {
      const raw = await fs.readFile(path.join(LEGACY_META_DIR, file), 'utf8');
      const doc = JSON.parse(raw) as StudioDocument;
      if (!doc?.id || !doc?.type || !doc?.content) continue;
      db.prepare(
        `INSERT OR IGNORE INTO documents
          (id, title, type, extension, room_id, created_at, updated_at, size_bytes, favorite, comments_json, content_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        doc.id,
        doc.title,
        doc.type,
        doc.extension,
        doc.roomId ?? null,
        doc.createdAt,
        doc.updatedAt,
        doc.sizeBytes || 0,
        doc.favorite ? 1 : 0,
        JSON.stringify(doc.comments || []),
        JSON.stringify(doc.content)
      );

      // Seed an initial snapshot with the migrated content so version restore works immediately
      const latestVer = doc.versions?.[0];
      insertVersionSnapshot({
        documentId: doc.id,
        versionId: latestVer?.id,
        label: latestVer?.label || 'Migrated snapshot',
        savedAt: latestVer?.savedAt || doc.updatedAt,
        sizeBytes: doc.sizeBytes || Buffer.byteLength(JSON.stringify(doc.content)),
        author: 'Migration',
        content: doc.content,
      });
      migrated++;
    } catch {
      // skip corrupted legacy entry
    }
  }
  return migrated;
}

export async function ensureStorage(): Promise<void> {
  getDb();
  const migrated = await migrateLegacyJsonDocumentsIfNeeded();
  const db = getDb();
  const existingCount = (db.prepare('SELECT COUNT(*) AS cnt FROM documents').get() as { cnt: number }).cnt;

  if (existingCount === 0 && migrated === 0) {
    await createDocument({ title: 'Project Proposal', type: 'word', extension: 'docx', roomId: 'room-collab', author: 'Workspace Owner' });
    await createDocument({ title: 'Q3 Financial Model', type: 'cell', extension: 'xlsx', roomId: 'room-collab', author: 'Workspace Owner' });
    await createDocument({ title: 'Product Roadmap Deck', type: 'slide', extension: 'pptx', roomId: 'room-public', author: 'Workspace Owner' });
    await createDocument({ title: 'Contract Review', type: 'pdf', extension: 'pdf', roomId: 'room-public', author: 'Workspace Owner' });
    await createDocument({ title: 'Client Onboarding Form', type: 'form', extension: 'oform', roomId: 'room-forms', author: 'Workspace Owner' });
  } else {
    const hasForm = db.prepare("SELECT id FROM documents WHERE type = 'form' LIMIT 1").get();
    if (!hasForm) {
      await createDocument({ title: 'Client Onboarding Form', type: 'form', extension: 'oform', roomId: 'room-forms', author: 'Workspace Owner' });
    }
  }
}

export async function listDocuments(roomId?: string, tenantId?: string): Promise<StudioDocumentMeta[]> {
  const db = getDb();
  let rows: Array<Record<string, unknown>>;
  if (roomId && tenantId) {
    rows = db
      .prepare('SELECT * FROM documents WHERE room_id = ? AND tenant_id = ? ORDER BY updated_at DESC')
      .all(roomId, tenantId) as Array<Record<string, unknown>>;
  } else if (roomId) {
    rows = db
      .prepare('SELECT * FROM documents WHERE room_id = ? ORDER BY updated_at DESC')
      .all(roomId) as Array<Record<string, unknown>>;
  } else if (tenantId) {
    rows = db
      .prepare('SELECT * FROM documents WHERE tenant_id = ? ORDER BY updated_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare('SELECT * FROM documents ORDER BY updated_at DESC')
      .all() as Array<Record<string, unknown>>;
  }
  return rows.map(hydrateDocumentMeta);
}

export async function getDocument(id: string): Promise<StudioDocument | null> {
  const db = getDb();
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? hydrateDocument(row) : null;
}

export async function getRawPdfBuffer(id: string): Promise<Buffer | null> {
  return getBlobStore().get(pdfBlobKey(id));
}

export function getYjsState(id: string): Uint8Array | null {
  const db = getDb();
  const row = db.prepare('SELECT yjs_state FROM documents WHERE id = ?').get(id) as { yjs_state?: Uint8Array | null } | undefined;
  if (!row?.yjs_state) return null;
  return row.yjs_state instanceof Uint8Array ? row.yjs_state : new Uint8Array(row.yjs_state);
}

export function saveYjsState(id: string, state: Uint8Array): void {
  const db = getDb();
  db.prepare('UPDATE documents SET yjs_state = ? WHERE id = ?').run(state, id);
}

export async function createDocument(opts: {
  title?: string;
  type: DocumentType;
  extension?: string;
  roomId?: string;
  author?: string;
  tenantId?: string;
}): Promise<StudioDocument> {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();
  const tenantId = opts.tenantId || 'default';
  const defaultExt: Record<DocumentType, string> = {
    word: 'docx',
    cell: 'xlsx',
    slide: 'pptx',
    pdf: 'pdf',
    form: 'oform',
  };
  const ext = (opts.extension || defaultExt[opts.type]).toLowerCase();
  const title = (opts.title || `Untitled ${opts.type.toUpperCase()}`).trim();
  const roomId =
    opts.roomId ||
    (tenantId !== 'default' ? `room-${tenantId}-main` : opts.type === 'form' ? 'room-forms' : 'room-collab');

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
    await getBlobStore().put(pdfBlobKey(id), created.buffer, 'application/pdf');
  }

  db.prepare(
    `INSERT INTO documents
      (id, tenant_id, title, type, extension, room_id, created_at, updated_at, size_bytes, favorite, comments_json, content_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', ?)`
  ).run(id, tenantId, title, opts.type, ext, roomId, now, now, sizeBytes, JSON.stringify(content));

  insertVersionSnapshot({
    documentId: id,
    label: 'Initial version',
    savedAt: now,
    sizeBytes,
    author: opts.author || 'Workspace Author',
    content,
  });

  return (await getDocument(id))!;
}

export async function importUploadedDocument(
  filename: string,
  buffer: Buffer,
  roomId?: string,
  author?: string,
  tenantId = 'default'
): Promise<StudioDocument> {
  const db = getDb();
  const id = uuid();
  const now = new Date().toISOString();
  const spec = detectFormatByExtension(filename);
  const title = filename.replace(/\.[^.]+$/, '') || 'Imported File';

  let content: StudioContent;
  if (spec.type === 'word') {
    if (spec.ext === 'doc' || spec.ext === 'odt') {
      const converted = await convertLegacyWithLibreOffice(buffer, spec.ext, 'docx');
      content = await importWordBuffer(converted, 'docx', title);
    } else {
      content = await importWordBuffer(buffer, spec.ext, title);
    }
  } else if (spec.type === 'cell') {
    if (spec.ext === 'ods') {
      const converted = await convertLegacyWithLibreOffice(buffer, spec.ext, 'xlsx');
      content = await importCellBuffer(converted, 'xlsx');
    } else {
      content = await importCellBuffer(buffer, spec.ext);
    }
  } else if (spec.type === 'slide') {
    if (spec.ext === 'odp') {
      const converted = await convertLegacyWithLibreOffice(buffer, spec.ext, 'pptx');
      content = await importSlideBuffer(converted, 'pptx');
    } else {
      content = await importSlideBuffer(buffer, spec.ext);
    }
  } else if (spec.type === 'form') {
    try {
      content = JSON.parse(buffer.toString('utf8')) as FormContent;
    } catch {
      content = createDefaultFormContent(title);
    }
  } else {
    content = await inspectPdfBuffer(buffer);
    await getBlobStore().put(pdfBlobKey(id), buffer, 'application/pdf');
  }

  const targetRoomId = roomId || (tenantId !== 'default' ? `room-${tenantId}-main` : 'room-collab');
  db.prepare(
    `INSERT INTO documents
      (id, tenant_id, title, type, extension, room_id, created_at, updated_at, size_bytes, favorite, comments_json, content_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', ?)`
  ).run(id, tenantId, title, spec.type, spec.ext, targetRoomId, now, now, buffer.length, JSON.stringify(content));

  insertVersionSnapshot({
    documentId: id,
    label: `Imported .${spec.ext}`,
    savedAt: now,
    sizeBytes: buffer.length,
    author: author || 'Workspace Author',
    content,
  });

  return (await getDocument(id))!;
}

export async function saveDocumentContent(
  id: string,
  content: StudioContent,
  snapshotLabel?: string,
  author?: string
): Promise<StudioDocument | null> {
  const doc = await getDocument(id);
  if (!doc) return null;

  const db = getDb();
  const now = new Date().toISOString();
  const contentJson = JSON.stringify(content);
  const sizeBytes = Buffer.byteLength(contentJson);

  db.prepare('UPDATE documents SET content_json = ?, updated_at = ?, size_bytes = ? WHERE id = ?').run(
    contentJson,
    now,
    sizeBytes,
    id
  );

  if (snapshotLabel) {
    insertVersionSnapshot({
      documentId: id,
      label: snapshotLabel,
      savedAt: now,
      sizeBytes,
      author,
      content,
    });
  }

  return getDocument(id);
}

export async function listDocumentVersions(documentId: string): Promise<VersionEntry[] | null> {
  const doc = await getDocument(documentId);
  if (!doc) return null;
  return getVersionEntries(documentId);
}

export async function getDocumentVersionSnapshot(
  documentId: string,
  versionId: string
): Promise<VersionSnapshot | null> {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, document_id, label, saved_at, size_bytes, author, content_json
       FROM document_versions
       WHERE document_id = ? AND id = ?`
    )
    .get(documentId, versionId) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    id: String(row.id),
    documentId: String(row.document_id),
    label: String(row.label),
    savedAt: String(row.saved_at),
    sizeBytes: Number(row.size_bytes),
    author: row.author ? String(row.author) : undefined,
    hasSnapshot: true,
    content: JSON.parse(String(row.content_json)) as StudioContent,
  };
}

export async function getDocumentVersionDiff(
  documentId: string,
  versionId: string,
  compareToVersionId?: string
): Promise<VersionDiffResult | null> {
  const doc = await getDocument(documentId);
  if (!doc) return null;

  const version = await getDocumentVersionSnapshot(documentId, versionId);
  if (!version) return null;

  let compareContent = doc.content;
  let compareLabel = 'Current working version';
  if (compareToVersionId) {
    const targetVer = await getDocumentVersionSnapshot(documentId, compareToVersionId);
    if (!targetVer) return null;
    compareContent = targetVer.content;
    compareLabel = `${targetVer.label} (${targetVer.savedAt})`;
  }

  const oldLines = contentToReadableLines(doc.type, version.content);
  const newLines = contentToReadableLines(doc.type, compareContent);
  const diff = computeLineDiff(oldLines, newLines);

  return {
    version,
    compareLabel,
    summary: diff.summary,
    lines: diff.lines,
  };
}

export async function restoreDocumentVersion(
  documentId: string,
  versionId: string,
  author?: string
): Promise<StudioDocument | null> {
  const snapshot = await getDocumentVersionSnapshot(documentId, versionId);
  if (!snapshot) return null;

  const db = getDb();
  // Clear persisted Yjs state so restored content becomes the canonical baseline on next sync
  db.prepare('UPDATE documents SET yjs_state = NULL WHERE id = ?').run(documentId);

  return saveDocumentContent(
    documentId,
    snapshot.content,
    `Restored from "${snapshot.label}"`,
    author
  );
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
  const updated = await saveDocumentContent(id, fc);
  return updated ? { document: updated, submission } : null;
}

export async function patchDocumentMeta(
  id: string,
  patch: Partial<Pick<StudioDocument, 'title' | 'favorite' | 'comments' | 'roomId'>>
): Promise<StudioDocument | null> {
  const doc = await getDocument(id);
  if (!doc) return null;

  const title = typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : doc.title;
  const favorite = typeof patch.favorite === 'boolean' ? patch.favorite : Boolean(doc.favorite);
  const roomId = typeof patch.roomId === 'string' ? patch.roomId : doc.roomId;
  const comments = Array.isArray(patch.comments) ? patch.comments : doc.comments;
  const updatedAt = new Date().toISOString();

  const db = getDb();
  db.prepare(
    'UPDATE documents SET title = ?, favorite = ?, room_id = ?, comments_json = ?, updated_at = ? WHERE id = ?'
  ).run(title, favorite ? 1 : 0, roomId ?? null, JSON.stringify(comments), updatedAt, id);

  return getDocument(id);
}

export async function deleteDocument(id: string): Promise<boolean> {
  const db = getDb();
  const res = db.prepare('DELETE FROM documents WHERE id = ?').run(id);
  if (Number(res.changes) === 0) return false;
  await getBlobStore().delete(pdfBlobKey(id));
  return true;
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

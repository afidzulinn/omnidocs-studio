import type { DocumentType } from './types.js';

export interface FormatSpec {
  ext: string;
  type: DocumentType;
  mime: string;
  canEdit: boolean;
  exportTargets: string[];
}

export const FORMAT_REGISTRY: FormatSpec[] = [
  // Word / Text formats
  { ext: 'docx', type: 'word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', canEdit: true, exportTargets: ['docx', 'pdf', 'html', 'md', 'txt'] },
  { ext: 'md', type: 'word', mime: 'text/markdown', canEdit: true, exportTargets: ['md', 'docx', 'pdf', 'html', 'txt'] },
  { ext: 'html', type: 'word', mime: 'text/html', canEdit: true, exportTargets: ['html', 'docx', 'pdf', 'md', 'txt'] },
  { ext: 'htm', type: 'word', mime: 'text/html', canEdit: true, exportTargets: ['html', 'docx', 'pdf', 'md', 'txt'] },
  { ext: 'txt', type: 'word', mime: 'text/plain', canEdit: true, exportTargets: ['txt', 'docx', 'pdf', 'html', 'md'] },
  { ext: 'rtf', type: 'word', mime: 'application/rtf', canEdit: true, exportTargets: ['docx', 'pdf', 'html', 'md', 'txt'] },
  { ext: 'doc', type: 'word', mime: 'application/msword', canEdit: true, exportTargets: ['docx', 'pdf', 'html', 'md', 'txt'] },
  { ext: 'odt', type: 'word', mime: 'application/vnd.oasis.opendocument.text', canEdit: true, exportTargets: ['docx', 'pdf', 'html', 'md', 'txt'] },

  // Spreadsheet formats
  { ext: 'xlsx', type: 'cell', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', canEdit: true, exportTargets: ['xlsx', 'csv', 'json', 'pdf'] },
  { ext: 'csv', type: 'cell', mime: 'text/csv', canEdit: true, exportTargets: ['csv', 'xlsx', 'json', 'pdf'] },
  { ext: 'tsv', type: 'cell', mime: 'text/tab-separated-values', canEdit: true, exportTargets: ['csv', 'xlsx', 'json', 'pdf'] },
  { ext: 'json', type: 'cell', mime: 'application/json', canEdit: true, exportTargets: ['json', 'xlsx', 'csv', 'pdf'] },
  { ext: 'ods', type: 'cell', mime: 'application/vnd.oasis.opendocument.spreadsheet', canEdit: true, exportTargets: ['xlsx', 'csv', 'json', 'pdf'] },

  // Presentation formats
  { ext: 'pptx', type: 'slide', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', canEdit: true, exportTargets: ['pptx', 'pdf', 'json'] },
  { ext: 'odsp', type: 'slide', mime: 'application/json', canEdit: true, exportTargets: ['pptx', 'pdf', 'json'] },
  { ext: 'odp', type: 'slide', mime: 'application/vnd.oasis.opendocument.presentation', canEdit: true, exportTargets: ['pptx', 'pdf', 'json'] },

  // PDF formats
  { ext: 'pdf', type: 'pdf', mime: 'application/pdf', canEdit: true, exportTargets: ['pdf'] },

  // Fillable Form formats (DocSpace Forms)
  { ext: 'oform', type: 'form', mime: 'application/json', canEdit: true, exportTargets: ['pdf', 'xlsx', 'csv', 'json'] },
];

export function detectFormatByExtension(filenameOrExt: string): FormatSpec {
  const clean = filenameOrExt.includes('.')
    ? filenameOrExt.split('.').pop()!.toLowerCase()
    : filenameOrExt.toLowerCase();
  const found = FORMAT_REGISTRY.find((f) => f.ext === clean);
  if (found) return found;
  // Fallback unknown text-like extensions to word editor so any text file can be opened/edited
  return {
    ext: clean || 'txt',
    type: 'word',
    mime: 'text/plain',
    canEdit: true,
    exportTargets: ['txt', 'docx', 'pdf', 'html', 'md'],
  };
}

export function getExportMime(format: string): string {
  const map: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    pdf: 'application/pdf',
    html: 'text/html; charset=utf-8',
    md: 'text/markdown; charset=utf-8',
    txt: 'text/plain; charset=utf-8',
    csv: 'text/csv; charset=utf-8',
    json: 'application/json; charset=utf-8',
  };
  return map[format.toLowerCase()] ?? 'application/octet-stream';
}

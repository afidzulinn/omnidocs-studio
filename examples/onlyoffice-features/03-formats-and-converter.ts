/**
 * 03. Complete 85-Format Matrix & Standalone File Converter — Copy-Paste Ready
 * Derived from REA inventory (ev_1d8e44b58c6a5bb7a64be0541e18368598217b2ae6f3a1b8f4dcdeb106684070)
 * of ONLYOFFICE/document-formats (Apache-2.0).
 */

export type OfficeFormatGroup = 'word' | 'cell' | 'slide' | 'pdf' | 'diagram' | 'media';

export interface FormatCatalog {
  group: OfficeFormatGroup;
  editable: string[];
  viewOrConvert: string[];
}

/** All 85 formats observed in ONLYOFFICE/document-formats */
export const ONLYOFFICE_FORMAT_MATRIX: FormatCatalog[] = [
  {
    group: 'word',
    editable: ['docx', 'docm', 'dotx', 'dotm'],
    viewOrConvert: [
      'doc', 'dot', 'odt', 'ott', 'fodt', 'rtf', 'txt', 'md', 'html', 'htm',
      'mht', 'mhtml', 'epub', 'fb2', 'pages', 'hwp', 'hwpx', 'hml', 'gdoc',
      'stw', 'sxw', 'wps', 'wpt', 'xml',
    ],
  },
  {
    group: 'cell',
    editable: ['xlsx', 'xlsm', 'xlsb', 'xltx', 'xltm'],
    viewOrConvert: ['xls', 'xlt', 'ods', 'ots', 'fods', 'csv', 'tsv', 'numbers', 'gsheet', 'et', 'ett', 'sxc'],
  },
  {
    group: 'slide',
    editable: ['pptx', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm'],
    viewOrConvert: ['ppt', 'pot', 'pps', 'odp', 'otp', 'fodp', 'odg', 'key', 'gslides', 'dps', 'dpt', 'sxi'],
  },
  {
    group: 'pdf',
    editable: ['pdf'],
    viewOrConvert: ['djvu', 'oxps', 'xps', 'ofd'],
  },
  {
    group: 'diagram',
    editable: [],
    viewOrConvert: ['vsdx', 'vsdm', 'vssx', 'vssm', 'vstx', 'vstm'],
  },
  {
    group: 'media',
    editable: [],
    viewOrConvert: ['bmp', 'gif', 'heic', 'heif', 'jpg', 'pdfa', 'png', 'tif', 'tiff', 'webp', 'zip'],
  },
];

export function detectOfficeGroup(filename: string): OfficeFormatGroup | 'unknown' {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  for (const entry of ONLYOFFICE_FORMAT_MATRIX) {
    if (entry.editable.includes(ext) || entry.viewOrConvert.includes(ext)) return entry.group;
  }
  return 'unknown';
}

/** Standalone file conversion client (POST /api/convert) */
export async function convertDocumentFile(opts: {
  serverUrl: string;
  bearerToken: string;
  file: Blob;
  filename: string;
  targetFormat: 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'html' | 'md' | 'txt' | 'csv';
}): Promise<Blob> {
  const form = new FormData();
  form.append('file', opts.file, opts.filename);
  form.append('targetFormat', opts.targetFormat);

  const res = await fetch(`${opts.serverUrl.replace(/\/$/, '')}/api/convert`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${opts.bearerToken}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Convert failed (${res.status}): ${await res.text()}`);
  return res.blob();
}

/**
 * 10. Enterprise / Premium Office Suite Features — Copy-Paste Ready
 * Clean-room implementations covering ONLYOFFICE Docs Enterprise & DocSpace Business:
 *   1. Document Comparison (Side-by-Side Redline Diff between 2 docs)
 *   2. Enterprise Mail Merge (Batch {{placeholder}} personalization)
 *   3. Multi-PDF Merge, Split/Extract Pages & Cryptographic Digital Seal
 *   4. White-Label Branding Customizer & Security Audit Trail
 *   5. Isolated Public Guest Share & Anonymous Form Submission
 */

export interface EnterpriseClientConfig {
  serverUrl: string;
  bearerToken: string; // Admin/Editor JWT or ods_live_... API key
}

async function callApi<T>(cfg: EnterpriseClientConfig, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${cfg.serverUrl.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.bearerToken}`,
      ...init?.headers,
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** 1. Compare two documents and retrieve redline diff lines */
export function compareDocuments(cfg: EnterpriseClientConfig, sourceDocId: string, targetDocId: string) {
  return callApi(cfg, '/api/documents/compare', {
    method: 'POST',
    body: JSON.stringify({ sourceDocId, targetDocId }),
  });
}

/** 2. Run batch Enterprise Mail Merge on a Word template with {{name}}, {{company}} placeholders */
export function runBatchMailMerge(
  cfg: EnterpriseClientConfig,
  templateDocId: string,
  records: Array<Record<string, string>>,
  createDocs = true
) {
  return callApi(cfg, `/api/documents/${templateDocId}/mail-merge`, {
    method: 'POST',
    body: JSON.stringify({ records, createDocs }),
  });
}

/** 3. Merge multiple PDFs into one packet */
export function mergePdfDocuments(cfg: EnterpriseClientConfig, docIds: string[], title = 'Merged Packet') {
  return callApi(cfg, '/api/pdf/merge', {
    method: 'POST',
    body: JSON.stringify({ docIds, title }),
  });
}

/** 4. Extract specific 1-based pages from a PDF into a new document */
export function splitPdfPages(cfg: EnterpriseClientConfig, docId: string, pages: number[], title?: string) {
  return callApi(cfg, `/api/documents/${docId}/pdf/split`, {
    method: 'POST',
    body: JSON.stringify({ pages, title }),
  });
}

/** 5. Apply a tamper-evident SHA-256 Cryptographic Digital Seal to a PDF */
export function applyPdfDigitalSeal(
  cfg: EnterpriseClientConfig,
  docId: string,
  signerName: string,
  signerEmail: string,
  reason = 'Approved for execution'
) {
  return callApi(cfg, `/api/documents/${docId}/pdf/seal`, {
    method: 'POST',
    body: JSON.stringify({ signerName, signerEmail, reason }),
  });
}

/** 6. Update Enterprise White-Label Branding (brand name, chrome color, default VDR watermark) */
export function updateWhiteLabelBranding(
  cfg: EnterpriseClientConfig,
  branding: { brandName: string; primaryColor: string; defaultWatermark?: string }
) {
  return callApi(cfg, '/api/enterprise/branding', {
    method: 'PUT',
    body: JSON.stringify(branding),
  });
}

/** 7. Fetch Enterprise Security & Activity Audit Trail (Admin only) */
export function fetchSecurityAuditLogs(cfg: EnterpriseClientConfig, limit = 100) {
  return callApi(cfg, `/api/enterprise/audit-logs?limit=${limit}`);
}

/** 8. Submit a Public Guest Form anonymously (NO login token required, strictly isolated) */
export async function submitGuestFormAnonymously(
  serverUrl: string,
  formDocId: string,
  submittedBy: string,
  answers: Record<string, string | boolean>
) {
  const res = await fetch(`${serverUrl.replace(/\/$/, '')}/api/public/forms/${formDocId}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ submittedBy, answers }),
  });
  if (!res.ok) throw new Error(`Guest submit failed (${res.status}): ${await res.text()}`);
  return res.json();
}

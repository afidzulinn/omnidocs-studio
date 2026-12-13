/**
 * 02. Programmatic Document Builder (DOCX / XLSX / PPTX) — Copy-Paste Ready
 * Clean-room equivalent inspired by:
 *   - ONLYOFFICE/DocumentBuilder & ONLYOFFICE/document-builder-samples (Apache-2.0)
 *
 * Generates structured Word invoices, Spreadsheet reports, and Presentation decks
 * via JSON blueprints without manual UI clicks.
 */

export interface BuilderClientConfig {
  serverUrl: string;
  bearerToken: string; // JWT or ods_live_... API key with 'builder:run' scope
}

export async function runBuilderBlueprint(
  cfg: BuilderClientConfig,
  payload: {
    templateId?: string;
    targetType: 'word' | 'cell' | 'slide';
    title: string;
    roomId?: string;
    data: Record<string, unknown>;
    blueprint?: Record<string, unknown>;
  }
) {
  const res = await fetch(`${cfg.serverUrl.replace(/\/$/, '')}/api/builder/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.bearerToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Builder error (${res.status}): ${await res.text()}`);
  return res.json();
}

/** Example A: Generate an Invoice DOCX from order data */
export async function generateInvoiceDocx(cfg: BuilderClientConfig) {
  return runBuilderBlueprint(cfg, {
    templateId: 'tpl-invoice',
    targetType: 'word',
    title: 'Invoice INV-2026-104',
    data: {
      invoiceNo: 'INV-2026-104',
      company: 'Acme Cloud Solutions',
      client: 'Nusantara Tech Corp',
      date: '2026-12-13',
      items: [
        { desc: 'Enterprise Self-Hosted Suite License', qty: 1, rate: 2400 },
        { desc: 'SSO & S3 Migration Engineering', qty: 8, rate: 150 },
      ],
    },
  });
}

/** Example B: Generate a Quarterly Budget XLSX with live formulas */
export async function generateFinancialSheet(cfg: BuilderClientConfig) {
  return runBuilderBlueprint(cfg, {
    templateId: 'tpl-financial-sheet',
    targetType: 'cell',
    title: 'FY2026 Department Budget',
    data: {
      department: 'Platform Engineering',
      rows: [
        { item: 'Cloud Infrastructure', q1: 4200, q2: 4600, q3: 4900, q4: 5100 },
        { item: 'Observability & Security', q1: 1200, q2: 1200, q3: 1500, q4: 1500 },
        { item: 'AI Inference Credits', q1: 800, q2: 1100, q3: 1400, q4: 1800 },
      ],
    },
  });
}

/** Example C: Generate a Product Launch PPTX Deck */
export async function generatePitchDeck(cfg: BuilderClientConfig) {
  return runBuilderBlueprint(cfg, {
    templateId: 'tpl-pitch-deck',
    targetType: 'slide',
    title: 'Q1 Product Roadmap Deck',
    data: {
      deckTitle: 'OmniDocs Platform Q1 Roadmap',
      subtitle: 'Real-Time Collaboration, RBAC Security & AI Agents',
      milestones: [
        'SQLite + S3/MinIO Scalable Storage',
        'Yjs CRDT Multi-User Live Co-Authoring',
        'DocSpace Rooms, Fillable Forms & MCP Tools',
      ],
    },
  });
}

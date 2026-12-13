import { v4 as uuid } from 'uuid';
import { getDb } from './db.js';
import type { AuditLogEntry, WorkspaceBranding } from './types.js';

const DEFAULT_BRANDING: WorkspaceBranding = {
  brandName: 'OmniDocs Studio',
  tagline: 'Enterprise Self-Hosted Office Suite',
  primaryColor: '#1e2430',
  accentColor: '#2563eb',
  logoUrl: '',
  defaultWatermark: '',
  enterpriseFeaturesEnabled: true,
};

export function recordAuditEvent(entry: {
  actor: string;
  actorEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: string;
}): AuditLogEntry {
  const db = getDb();
  const id = `aud-${uuid().slice(0, 10)}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO audit_logs (id, actor, actor_email, action, target_type, target_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.actor || 'System',
    entry.actorEmail || '',
    entry.action,
    entry.targetType,
    entry.targetId,
    entry.details || '',
    createdAt
  );

  // Keep audit log bounded to last 2000 events
  db.prepare(
    `DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT 2000)`
  ).run();

  return {
    id,
    actor: entry.actor || 'System',
    actorEmail: entry.actorEmail || '',
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    details: entry.details || '',
    createdAt,
  };
}

export function listAuditLogs(limit = 100): AuditLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT ?')
    .all(Math.max(1, Math.min(limit, 500))) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    actor: String(r.actor),
    actorEmail: String(r.actor_email || ''),
    action: String(r.action),
    targetType: String(r.target_type),
    targetId: String(r.target_id),
    details: String(r.details || ''),
    createdAt: String(r.created_at),
  }));
}

export function getBrandingConfig(): WorkspaceBranding {
  const db = getDb();
  const row = db.prepare("SELECT value_json FROM workspace_settings WHERE key = 'branding'").get() as
    | { value_json?: string }
    | undefined;
  if (!row?.value_json) return { ...DEFAULT_BRANDING };
  try {
    return { ...DEFAULT_BRANDING, ...(JSON.parse(row.value_json) as Partial<WorkspaceBranding>) };
  } catch {
    return { ...DEFAULT_BRANDING };
  }
}

export function updateBrandingConfig(patch: Partial<WorkspaceBranding>): WorkspaceBranding {
  const db = getDb();
  const next: WorkspaceBranding = {
    ...getBrandingConfig(),
    ...patch,
  };
  db.prepare(
    `INSERT INTO workspace_settings (key, value_json, updated_at)
     VALUES ('branding', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify(next), new Date().toISOString());
  return next;
}

/**
 * Replaces {{placeholder}} tags in Word HTML for Enterprise Mail Merge.
 */
export function renderMailMergeHtml(templateHtml: string, record: Record<string, string>): string {
  let out = templateHtml;
  for (const [k, v] of Object.entries(record)) {
    const safeVal = String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const re = new RegExp(`\\{\\{\\s*${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'gi');
    out = out.replace(re, safeVal);
  }
  return out;
}

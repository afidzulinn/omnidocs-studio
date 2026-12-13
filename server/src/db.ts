import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '../../data');

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string | null = null;

function createSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'enterprise',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      global_role TEXT NOT NULL DEFAULT 'member',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      room_type TEXT NOT NULL DEFAULT 'collaboration',
      color TEXT NOT NULL DEFAULT '#2563eb',
      share_token TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_members (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'editor', 'filler', 'viewer')),
      UNIQUE(room_id, email)
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      extension TEXT NOT NULL,
      room_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      favorite INTEGER NOT NULL DEFAULT 0,
      comments_json TEXT NOT NULL DEFAULT '[]',
      content_json TEXT NOT NULL,
      yjs_state BLOB
    );

    CREATE TABLE IF NOT EXISTS document_versions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      author TEXT NOT NULL DEFAULT 'Workspace Author',
      content_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plugins (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      description TEXT NOT NULL,
      author TEXT NOT NULL,
      category TEXT NOT NULL,
      supported_types_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      built_in INTEGER NOT NULL DEFAULT 0,
      action_label TEXT NOT NULL,
      webhook_url TEXT
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      scopes_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      url TEXT NOT NULL,
      events_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_triggered_at TEXT,
      last_status INTEGER
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      actor TEXT NOT NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_documents_room ON documents(room_id);
    CREATE INDEX IF NOT EXISTS idx_documents_updated ON documents(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_versions_doc ON document_versions(document_id, saved_at DESC);
    CREATE INDEX IF NOT EXISTS idx_room_members_room ON room_members(room_id);
    CREATE INDEX IF NOT EXISTS idx_room_members_email ON room_members(email);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
  `);

  // Safe non-destructive migration for pre-existing SQLite databases missing tenant_id columns
  const tablesWithTenant = ['users', 'rooms', 'documents', 'api_keys', 'webhooks', 'audit_logs'];
  for (const tbl of tablesWithTenant) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'tenant_id')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default'`);
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_documents_tenant ON documents(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_rooms_tenant ON rooms(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs(tenant_id, created_at DESC);
  `);
  db.prepare(
    "INSERT OR IGNORE INTO tenants (id, name, plan, created_at) VALUES ('default', 'Default Workspace', 'enterprise', ?)"
  ).run(new Date().toISOString());
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const targetPath = process.env.OMNIDOCS_DB_PATH || path.join(DATA_DIR, 'omnidocs.sqlite');
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  dbInstance = new DatabaseSync(targetPath);
  currentDbPath = targetPath;
  createSchema(dbInstance);
  return dbInstance;
}

export function getDbInfo(): { driver: 'sqlite'; path: string } {
  getDb();
  return { driver: 'sqlite', path: currentDbPath || 'omnidocs.sqlite' };
}

export function isDefaultDbPath(): boolean {
  return currentDbPath === path.join(DATA_DIR, 'omnidocs.sqlite');
}

export function initDbForTests(customPath = ':memory:'): DatabaseSync {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }
  if (customPath !== ':memory:') {
    fs.mkdirSync(path.dirname(customPath), { recursive: true });
  }
  dbInstance = new DatabaseSync(customPath);
  currentDbPath = customPath;
  createSchema(dbInstance);
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
    currentDbPath = null;
  }
}

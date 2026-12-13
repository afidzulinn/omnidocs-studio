import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import { DATA_DIR, getDb } from './db.js';
import { ensureRoomsSeeded } from './docspace.js';
import type { AuthUser } from './types.js';

const SECRET_FILE = path.join(DATA_DIR, '.jwt-secret');
const JWT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

let cachedSecret: string | null = null;

function getJwtSecret(): string {
  if (process.env.OMNIDOCS_JWT_SECRET) return process.env.OMNIDOCS_JWT_SECRET;
  if (cachedSecret) return cachedSecret;
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const val = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (val.length >= 32) {
        cachedSecret = val;
        return val;
      }
    }
  } catch {
    // ignore
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // ignore in read-only or in-memory test env
  }
  cachedSecret = generated;
  return generated;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function b64urlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export interface JwtPayload {
  sub: string;
  tenantId: string;
  email: string;
  name: string;
  globalRole: 'admin' | 'member';
  iat: number;
  exp: number;
}

export interface EmbedJwtPayload {
  kind: 'embed';
  docId: string;
  mode: 'view' | 'edit';
  userName: string;
  iat: number;
  exp: number;
}

export function signEmbedJwt(
  opts: { docId: string; mode: 'view' | 'edit'; userName?: string },
  ttlSeconds = 3600
): string {
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payloadObj: EmbedJwtPayload = {
    kind: 'embed',
    docId: opts.docId,
    mode: opts.mode,
    userName: opts.userName || 'Embedded User',
    iat: now,
    exp: now + ttlSeconds,
  };
  const payload = b64urlEncode(JSON.stringify(payloadObj));
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyEmbedJwt(token: string): EmbedJwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(b64urlDecode(payload)) as Partial<EmbedJwtPayload>;
    if (decoded.kind !== 'embed' || !decoded.docId || (decoded.mode !== 'view' && decoded.mode !== 'edit')) {
      return null;
    }
    if (typeof decoded.exp !== 'number' || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded as EmbedJwtPayload;
  } catch {
    return null;
  }
}

export function signJwt(user: AuthUser, ttlSeconds = JWT_TTL_SECONDS): string {
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payloadObj: JwtPayload = {
    sub: user.id,
    tenantId: user.tenantId || 'default',
    email: user.email,
    name: user.name,
    globalRole: user.globalRole,
    iat: now,
    exp: now + ttlSeconds,
  };
  const payload = b64urlEncode(JSON.stringify(payloadObj));
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(b64urlDecode(payload)) as JwtPayload;
    if (!decoded.sub || !decoded.email || typeof decoded.exp !== 'number') return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function mapUser(row: Record<string, unknown>): AuthUser {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id || 'default'),
    name: String(row.name),
    email: String(row.email),
    globalRole: row.global_role === 'admin' ? 'admin' : 'member',
    createdAt: String(row.created_at),
  };
}

export function ensureAuthUsers(): void {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number }).cnt;
  if (count > 0) return;

  const now = new Date().toISOString();
  const defaults = [
    { id: 'u-owner', name: 'Workspace Owner', email: 'owner@omnidocs.local', password: 'admin123', role: 'admin' },
    { id: 'u-reviewer', name: 'Product Reviewer', email: 'reviewer@omnidocs.local', password: 'editor123', role: 'member' },
    { id: 'u-filler', name: 'External Submitter', email: 'guest@client.local', password: 'filler123', role: 'member' },
    { id: 'u-viewer', name: 'Read-Only Viewer', email: 'viewer@omnidocs.local', password: 'viewer123', role: 'member' },
  ];

  const stmt = db.prepare(
    'INSERT OR IGNORE INTO users (id, name, email, password_hash, global_role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const u of defaults) {
    stmt.run(u.id, u.name, u.email, hashPassword(u.password), u.role, now);
  }
}

export function registerUser(input: {
  name: string;
  email: string;
  password: string;
  tenantId?: string;
}): { user: AuthUser; token: string } {
  ensureAuthUsers();
  ensureRoomsSeeded();
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const tenantId = (input.tenantId || 'default').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';

  if (!name || name.length < 2) throw new Error('Name must be at least 2 characters.');
  if (!email || !email.includes('@')) throw new Error('Valid email address is required.');
  if (!input.password || input.password.length < 6) throw new Error('Password must be at least 6 characters.');

  const exists = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
  if (exists) throw new Error('An account with this email already exists.');

  const id = `u-${uuid().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR IGNORE INTO tenants (id, name, plan, created_at) VALUES (?, ?, ?, ?)'
  ).run(tenantId, tenantId === 'default' ? 'Default Workspace' : tenantId, 'enterprise', now);

  db.prepare(
    'INSERT INTO users (id, tenant_id, name, email, password_hash, global_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, tenantId, name, email, hashPassword(input.password), 'member', now);

  if (tenantId === 'default') {
    // Add newly registered default-tenant users as editor in default collaboration room
    db.prepare(
      'INSERT OR IGNORE INTO room_members (id, room_id, user_id, name, email, role) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uuid(), 'room-collab', id, name, email, 'editor');
  } else {
    // Ensure tenant has a default collaboration room and grant this user admin/editor access
    const tRoomId = `room-${tenantId}-main`;
    db.prepare(
      `INSERT OR IGNORE INTO rooms (id, tenant_id, name, description, room_type, color, share_token, created_at)
       VALUES (?, ?, ?, ?, 'collaboration', '#2563eb', ?, ?)`
    ).run(tRoomId, tenantId, `${tenantId} Workspace`, 'Tenant collaboration room', `share-${tenantId}-${uuid().slice(0, 6)}`, now);
    db.prepare(
      'INSERT OR IGNORE INTO room_members (id, room_id, user_id, name, email, role) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uuid(), tRoomId, id, name, email, 'admin');
  }

  const user: AuthUser = { id, tenantId, name, email, globalRole: 'member', createdAt: now };
  return { user, token: signJwt(user) };
}

export function loginUser(input: {
  email: string;
  password: string;
}): { user: AuthUser; token: string } | null {
  ensureAuthUsers();
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (!verifyPassword(input.password, String(row.password_hash))) return null;

  const user = mapUser(row);
  return { user, token: signJwt(user) };
}

export function getUserById(id: string): AuthUser | null {
  ensureAuthUsers();
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export function listUsers(): AuthUser[] {
  ensureAuthUsers();
  const db = getDb();
  const rows = db.prepare('SELECT id, name, email, global_role, created_at FROM users ORDER BY created_at ASC').all() as Array<Record<string, unknown>>;
  return rows.map(mapUser);
}

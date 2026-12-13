import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import { DATA_DIR, getDb, isDefaultDbPath } from './db.js';
import type { DocSpaceRoom, RoomMember, RoomType } from './types.js';

const LEGACY_ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');

const DEFAULT_ROOMS: DocSpaceRoom[] = [
  {
    id: 'room-collab',
    name: 'Product & Engineering',
    description: 'Shared collaboration space for specs, budgets, and roadmaps.',
    roomType: 'collaboration',
    color: '#2563eb',
    shareToken: 'share-collab-01',
    members: [
      { id: 'm-1', name: 'Workspace Owner', email: 'owner@omnidocs.local', role: 'admin' },
      { id: 'm-2', name: 'Product Reviewer', email: 'reviewer@omnidocs.local', role: 'editor' },
      { id: 'm-6', name: 'Read-Only Viewer', email: 'viewer@omnidocs.local', role: 'viewer' },
    ],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'room-forms',
    name: 'Forms & Intake Hub',
    description: 'Fillable forms for onboarding, approvals, and structured data collection.',
    roomType: 'form-filling',
    color: '#7c3aed',
    shareToken: 'share-forms-01',
    members: [
      { id: 'm-3', name: 'Workspace Owner', email: 'owner@omnidocs.local', role: 'admin' },
      { id: 'm-4', name: 'External Submitter', email: 'guest@client.local', role: 'filler' },
    ],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'room-public',
    name: 'Public Showcase',
    description: 'Read-only external sharing room for brochures, contracts, and decks.',
    roomType: 'public',
    color: '#059669',
    shareToken: 'share-public-01',
    members: [
      { id: 'm-5', name: 'Workspace Owner', email: 'owner@omnidocs.local', role: 'admin' },
      { id: 'm-7', name: 'Read-Only Viewer', email: 'viewer@omnidocs.local', role: 'viewer' },
    ],
    createdAt: new Date().toISOString(),
  },
];

function seedRoomsIfNeeded(): void {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  let source = DEFAULT_ROOMS;
  if (isDefaultDbPath() && fs.existsSync(LEGACY_ROOMS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(LEGACY_ROOMS_FILE, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        source = parsed as DocSpaceRoom[];
      }
    } catch {
      // fall back to defaults
    }
  }

  const insertRoom = db.prepare(
    'INSERT OR IGNORE INTO rooms (id, name, description, room_type, color, share_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertMember = db.prepare(
    'INSERT OR IGNORE INTO room_members (id, room_id, name, email, role) VALUES (?, ?, ?, ?, ?)'
  );

  for (const r of source) {
    insertRoom.run(r.id, r.name, r.description || '', r.roomType || 'collaboration', r.color || '#2563eb', r.shareToken || `share-${uuid().slice(0, 10)}`, r.createdAt || new Date().toISOString());
    for (const m of r.members || []) {
      insertMember.run(m.id || uuid(), r.id, m.name, m.email.toLowerCase(), m.role);
    }
  }
}

function hydrateRoom(row: Record<string, unknown>): DocSpaceRoom {
  const db = getDb();
  const members = db
    .prepare('SELECT id, name, email, role FROM room_members WHERE room_id = ? ORDER BY rowid ASC')
    .all(String(row.id)) as unknown as RoomMember[];

  return {
    id: String(row.id),
    tenantId: String(row.tenant_id || 'default'),
    name: String(row.name),
    description: String(row.description || ''),
    roomType: row.room_type as RoomType,
    color: String(row.color || '#2563eb'),
    shareToken: String(row.share_token),
    members,
    createdAt: String(row.created_at),
  };
}

export function ensureRoomsSeeded(): void {
  seedRoomsIfNeeded();
}

export async function listRooms(tenantId = 'default'): Promise<DocSpaceRoom[]> {
  seedRoomsIfNeeded();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM rooms WHERE tenant_id = ? ORDER BY created_at DESC')
    .all(tenantId) as Array<Record<string, unknown>>;
  return rows.map(hydrateRoom);
}

export async function getRoom(roomId: string): Promise<DocSpaceRoom | null> {
  seedRoomsIfNeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as Record<string, unknown> | undefined;
  return row ? hydrateRoom(row) : null;
}

export async function getRoomByShareToken(shareToken: string): Promise<DocSpaceRoom | null> {
  seedRoomsIfNeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM rooms WHERE share_token = ?').get(shareToken) as Record<string, unknown> | undefined;
  return row ? hydrateRoom(row) : null;
}

export async function getUserRoomRole(roomId: string | undefined, email: string): Promise<RoomMember['role'] | null> {
  if (!roomId) return null;
  seedRoomsIfNeeded();
  const db = getDb();
  const row = db
    .prepare('SELECT role FROM room_members WHERE room_id = ? AND LOWER(email) = LOWER(?)')
    .get(roomId, email) as { role?: RoomMember['role'] } | undefined;
  if (row?.role) return row.role;

  // Public rooms grant viewer access; form-filling rooms grant filler access to authenticated members
  const room = db.prepare('SELECT room_type FROM rooms WHERE id = ?').get(roomId) as { room_type?: RoomType } | undefined;
  if (room?.room_type === 'public') return 'viewer';
  if (room?.room_type === 'form-filling') return 'filler';
  return null;
}

export async function createRoom(
  input: {
    name: string;
    description?: string;
    roomType?: RoomType;
    color?: string;
  },
  owner?: { name: string; email: string },
  tenantId = 'default'
): Promise<DocSpaceRoom> {
  seedRoomsIfNeeded();
  const db = getDb();
  const id = `room-${uuid().slice(0, 8)}`;
  const now = new Date().toISOString();
  const shareToken = `share-${uuid().slice(0, 10)}`;
  const name = input.name.trim() || 'New Room';
  const description = input.description?.trim() || '';
  const roomType = input.roomType || 'collaboration';
  const color = input.color || '#2563eb';

  db.prepare(
    'INSERT INTO rooms (id, tenant_id, name, description, room_type, color, share_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, tenantId, name, description, roomType, color, shareToken, now);

  const memberName = owner?.name || 'Workspace Owner';
  const memberEmail = (owner?.email || 'owner@omnidocs.local').toLowerCase();
  db.prepare('INSERT INTO room_members (id, room_id, name, email, role) VALUES (?, ?, ?, ?, ?)').run(
    uuid(),
    id,
    memberName,
    memberEmail,
    'admin'
  );

  return (await getRoom(id))!;
}

export async function addRoomMember(
  roomId: string,
  member: Omit<RoomMember, 'id'>
): Promise<DocSpaceRoom | null> {
  seedRoomsIfNeeded();
  const db = getDb();
  const existing = db.prepare('SELECT id FROM rooms WHERE id = ?').get(roomId);
  if (!existing) return null;

  const email = member.email.trim().toLowerCase();
  const name = member.name.trim() || email;
  const role = member.role;

  db.prepare(
    `INSERT INTO room_members (id, room_id, name, email, role)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(room_id, email) DO UPDATE SET name = excluded.name, role = excluded.role`
  ).run(uuid(), roomId, name, email, role);

  return getRoom(roomId);
}

export async function removeRoomMember(roomId: string, memberId: string): Promise<DocSpaceRoom | null> {
  seedRoomsIfNeeded();
  const db = getDb();
  const existing = db.prepare('SELECT id FROM rooms WHERE id = ?').get(roomId);
  if (!existing) return null;
  db.prepare('DELETE FROM room_members WHERE room_id = ? AND id = ?').run(roomId, memberId);
  return getRoom(roomId);
}

export async function deleteRoom(roomId: string): Promise<boolean> {
  seedRoomsIfNeeded();
  const db = getDb();
  const res = db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
  return Number(res.changes) > 0;
}

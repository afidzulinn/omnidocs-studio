import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuid } from 'uuid';
import type { DocSpaceRoom, RoomMember, RoomType } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOMS_FILE = path.resolve(__dirname, '../../data/rooms.json');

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
    members: [{ id: 'm-5', name: 'Workspace Owner', email: 'owner@omnidocs.local', role: 'admin' }],
    createdAt: new Date().toISOString(),
  },
];

async function readRooms(): Promise<DocSpaceRoom[]> {
  await fs.mkdir(path.dirname(ROOMS_FILE), { recursive: true });
  try {
    const raw = await fs.readFile(ROOMS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // seed defaults
  }
  await fs.writeFile(ROOMS_FILE, JSON.stringify(DEFAULT_ROOMS, null, 2), 'utf8');
  return DEFAULT_ROOMS;
}

async function writeRooms(rooms: DocSpaceRoom[]): Promise<void> {
  await fs.mkdir(path.dirname(ROOMS_FILE), { recursive: true });
  await fs.writeFile(ROOMS_FILE, JSON.stringify(rooms, null, 2), 'utf8');
}

export async function listRooms(): Promise<DocSpaceRoom[]> {
  return readRooms();
}

export async function createRoom(input: {
  name: string;
  description?: string;
  roomType?: RoomType;
  color?: string;
}): Promise<DocSpaceRoom> {
  const rooms = await readRooms();
  const room: DocSpaceRoom = {
    id: `room-${uuid().slice(0, 8)}`,
    name: input.name.trim() || 'New Room',
    description: input.description?.trim() || '',
    roomType: input.roomType || 'collaboration',
    color: input.color || '#2563eb',
    shareToken: `share-${uuid().slice(0, 10)}`,
    members: [{ id: uuid(), name: 'Workspace Owner', email: 'owner@omnidocs.local', role: 'admin' }],
    createdAt: new Date().toISOString(),
  };
  rooms.unshift(room);
  await writeRooms(rooms);
  return room;
}

export async function addRoomMember(
  roomId: string,
  member: Omit<RoomMember, 'id'>
): Promise<DocSpaceRoom | null> {
  const rooms = await readRooms();
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return null;
  room.members.push({ id: uuid(), ...member });
  await writeRooms(rooms);
  return room;
}

export async function deleteRoom(roomId: string): Promise<boolean> {
  const rooms = await readRooms();
  const next = rooms.filter((r) => r.id !== roomId);
  if (next.length === rooms.length) return false;
  await writeRooms(next);
  return true;
}

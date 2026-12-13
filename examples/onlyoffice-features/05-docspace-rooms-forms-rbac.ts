/**
 * 05. DocSpace Rooms, 7-Tier RBAC Matrix, Fillable Forms & Webhooks — Copy-Paste Ready
 * Clean-room equivalent inspired by:
 *   - ONLYOFFICE/DocSpace & ONLYOFFICE/docspace-mcp (MIT, REA ev_abb7b348b0032995070dc4d2b8cf5356f09d7d90749b8f57747ca544b651b0fe)
 */
import crypto from 'node:crypto';

export type DocSpaceRoomType = 'collaboration' | 'public' | 'form-filling' | 'custom' | 'vdr';

/** Exact 7-tier role hierarchy observed in ONLYOFFICE DocSpace */
export type DocSpaceRole =
  | 'viewer'
  | 'commenter'
  | 'reviewer'
  | 'filler'
  | 'content-creator'
  | 'editor'
  | 'admin';

export type ActionPermission =
  | 'read'
  | 'comment'
  | 'review'
  | 'fill_form'
  | 'edit'
  | 'create_file'
  | 'manage_members'
  | 'delete_room';

export const DOCSPACE_ROLE_MATRIX: Record<DocSpaceRole, ReadonlySet<ActionPermission>> = {
  viewer: new Set(['read']),
  commenter: new Set(['read', 'comment']),
  reviewer: new Set(['read', 'comment', 'review']),
  filler: new Set(['read', 'fill_form']),
  'content-creator': new Set(['read', 'comment', 'review', 'fill_form', 'edit', 'create_file']),
  editor: new Set(['read', 'comment', 'review', 'fill_form', 'edit', 'create_file']),
  admin: new Set([
    'read',
    'comment',
    'review',
    'fill_form',
    'edit',
    'create_file',
    'manage_members',
    'delete_room',
  ]),
};

export function canPerformRoomAction(role: DocSpaceRole, action: ActionPermission): boolean {
  return DOCSPACE_ROLE_MATRIX[role].has(action);
}

/** Verify incoming OmniDocs/DocSpace webhook payload with HMAC-SHA256 */
export function verifyWebhookSignature(rawBody: string, signatureHex: string, secret: string): boolean {
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHex, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** End-to-end client example: Login -> Create Room -> Invite Member -> Submit Form */
export async function demoDocSpaceWorkflow(serverUrl: string) {
  const base = serverUrl.replace(/\/$/, '');

  // 1. Authenticate via JWT
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@omnidocs.local', password: 'admin123' }),
  }).then((r) => r.json());

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${login.token}`,
  };

  // 2. Create a Form-Filling Room
  const { room } = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Vendor Onboarding Intake',
      roomType: 'form-filling',
      color: '#7c3aed',
    }),
  }).then((r) => r.json());

  // 3. Invite an external member with 'filler' role
  await fetch(`${base}/api/rooms/${room.id}/members`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Vendor Contact',
      email: 'vendor@partner.local',
      role: 'filler',
    }),
  });

  // 4. Create a Fillable Form inside the room & submit a response
  const { document: formDoc } = await fetch(`${base}/api/documents`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Vendor NDA Form', type: 'form', roomId: room.id }),
  }).then((r) => r.json());

  await fetch(`${base}/api/documents/${formDoc.id}/submissions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      submittedBy: 'Vendor Contact',
      answers: { f_name: 'PT Partner Jaya', f_email: 'vendor@partner.local', f_agree: true },
    }),
  });

  return { roomId: room.id, formId: formDoc.id };
}

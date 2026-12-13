/**
 * 08. Generic CMS / DMS Connector + WOPI & JWT Callback Adapter — Copy-Paste Ready
 * Clean-room equivalent inspired by:
 *   - ONLYOFFICE/onlyoffice-nextcloud, ONLYOFFICE/onlyoffice-strapi (MIT),
 *     ONLYOFFICE/onlyoffice-owncloud-wopi (Apache-2.0), ONLYOFFICE/document-server-integration (Apache-2.0)
 *
 * Drop this Express router into any host app (CMS, ERP, LMS, DMS) to:
 *   1. Sign HS256 editor launch tokens
 *   2. Handle WOPI CheckFileInfo / GetFile / PutFile endpoints
 *   3. Receive save callbacks cleanly
 */
import crypto from 'node:crypto';
import type { Router, Request, Response } from 'express';

export interface HostFileRecord {
  id: string;
  name: string;
  ownerId: string;
  version: string;
  canWrite: boolean;
  readBytes: () => Promise<Buffer>;
  writeBytes: (buf: Buffer) => Promise<string>; // returns new version
}

export function signEditorJwt(payload: Record<string, unknown>, secret: string, ttlSec = 3600): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function attachWopiAndConnectorRoutes(
  router: Router,
  opts: {
    jwtSecret: string;
    loadFile: (fileId: string, accessToken: string) => Promise<HostFileRecord | null>;
  }
) {
  // WOPI CheckFileInfo
  router.get('/wopi/files/:fileId', async (req: Request, res: Response) => {
    const token = String(req.query.access_token || '');
    const file = await opts.loadFile(String(req.params.fileId), token);
    if (!file) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const bytes = await file.readBytes();
    res.json({
      BaseFileName: file.name,
      OwnerId: file.ownerId,
      Size: bytes.length,
      Version: file.version,
      UserCanWrite: file.canWrite,
      SupportsUpdate: file.canWrite,
      SupportsLocks: true,
    });
  });

  // WOPI GetFile
  router.get('/wopi/files/:fileId/contents', async (req: Request, res: Response) => {
    const token = String(req.query.access_token || '');
    const file = await opts.loadFile(String(req.params.fileId), token);
    if (!file) {
      res.status(404).end();
      return;
    }
    const bytes = await file.readBytes();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(bytes);
  });

  // WOPI PutFile
  router.post('/wopi/files/:fileId/contents', async (req: Request, res: Response) => {
    const token = String(req.query.access_token || '');
    const file = await opts.loadFile(String(req.params.fileId), token);
    if (!file || !file.canWrite) {
      res.status(403).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const newVersion = await file.writeBytes(Buffer.concat(chunks));
    res.setHeader('X-WOPI-ItemVersion', newVersion);
    res.status(200).json({ ok: true, version: newVersion });
  });

  // Editor Save Callback (status 2 = ReadyForSaving, status 6 = ForceSave)
  router.post('/connector/callback', async (req: Request, res: Response) => {
    const { status, url, key } = req.body as { status?: number; url?: string; key?: string };
    if ((status === 2 || status === 6) && url && key) {
      // Download updated binary from `url` and persist to host storage
      const downloaded = await fetch(url);
      if (!downloaded.ok) {
        res.status(502).json({ error: 1 });
        return;
      }
      const buf = Buffer.from(await downloaded.arrayBuffer());
      const file = await opts.loadFile(key, String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
      if (file?.canWrite) await file.writeBytes(buf);
    }
    res.json({ error: 0 });
  });
}

import type { NextFunction, Request, Response } from 'express';
import { getUserById, verifyEmbedJwt, verifyJwt, type EmbedJwtPayload } from './auth.js';
import { findApiKeyByToken } from './integration.js';
import { getUserRoomRole } from './docspace.js';
import type { AuthUser, IntegrationApiKey, RoomMember } from './types.js';

export interface RequestAuthContext {
  kind: 'user' | 'apikey' | 'embed';
  tenantId: string;
  user?: AuthUser;
  apiKey?: IntegrationApiKey;
  embed?: EmbedJwtPayload;
  scopes: string[];
  displayName: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: RequestAuthContext;
    }
  }
}

export type RoomPermission = 'read' | 'fill' | 'write' | 'admin';

const ROLE_PERMISSIONS: Record<RoomMember['role'], Set<RoomPermission>> = {
  admin: new Set(['read', 'fill', 'write', 'admin']),
  editor: new Set(['read', 'fill', 'write']),
  filler: new Set(['read', 'fill']),
  viewer: new Set(['read']),
};

/**
 * Extracts Bearer token from Authorization header or optional `?token=` query param (for file downloads/exports).
 */
export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export function resolveHeaderTenantId(req: Request): string {
  const hdr = req.headers['x-tenant-id'];
  const raw = typeof hdr === 'string' && hdr.trim()
    ? hdr.trim()
    : typeof req.query.tenantId === 'string' && req.query.tenantId.trim()
      ? req.query.tenantId.trim()
      : 'default';
  return raw.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';
}

export function authenticateToken(token: string, requestedTenantId = 'default'): RequestAuthContext | null {
  if (token.startsWith('ods_live_')) {
    const key = findApiKeyByToken(token);
    if (!key) return null;
    return {
      kind: 'apikey',
      tenantId: requestedTenantId || 'default',
      apiKey: key,
      scopes: key.scopes,
      displayName: `API Key: ${key.name}`,
    };
  }

  const embedPayload = verifyEmbedJwt(token);
  if (embedPayload) {
    return {
      kind: 'embed',
      tenantId: requestedTenantId || 'default',
      embed: embedPayload,
      scopes: embedPayload.mode === 'edit' ? ['documents:read', 'documents:write'] : ['documents:read'],
      displayName: embedPayload.userName,
    };
  }

  const payload = verifyJwt(token);
  if (!payload) return null;
  const user = getUserById(payload.sub);
  if (!user) return null;
  return {
    kind: 'user',
    // User JWT is strictly pinned to the user's own tenantId
    tenantId: user.tenantId || 'default',
    user,
    scopes: ['*'],
    displayName: user.name,
  };
}

/**
 * Enforces Authorization: Bearer <JWT | ods_live_key> on protected /api/* endpoints.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required. Sign in or send Authorization: Bearer <token|ods_live_key>.',
    });
    return;
  }

  const ctx = authenticateToken(token, resolveHeaderTenantId(req));
  if (!ctx) {
    res.status(401).json({
      error: token.startsWith('ods_live_')
        ? 'Invalid or revoked API key.'
        : 'Invalid or expired session token.',
    });
    return;
  }

  req.auth = ctx;
  next();
}

/**
 * Checks API key scopes (for API key callers). User JWT callers are authorized by Room RBAC.
 */
export function requireApiScope(scope: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (auth.kind === 'apikey') {
      const allowed = auth.scopes.includes(scope) || auth.scopes.includes('*');
      if (!allowed) {
        res.status(403).json({ error: `API key "${auth.apiKey?.name}" lacks required scope: ${scope}` });
        return;
      }
    }
    next();
  };
}

/**
 * Verifies whether the authenticated caller has the required Room RBAC permission.
 */
export async function checkRoomPermission(
  auth: RequestAuthContext | undefined,
  roomId: string | undefined,
  permission: RoomPermission,
  requiredApiScope: string
): Promise<{ ok: true; role: RoomMember['role'] | 'apikey' } | { ok: false; status: number; error: string }> {
  if (!auth) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  if (auth.kind === 'apikey') {
    if (auth.scopes.includes(requiredApiScope) || auth.scopes.includes('*')) {
      return { ok: true, role: 'apikey' };
    }
    return { ok: false, status: 403, error: `API key lacks required scope: ${requiredApiScope}` };
  }

  if (auth.kind === 'embed' && auth.embed) {
    if (permission === 'read') return { ok: true, role: auth.embed.mode === 'edit' ? 'editor' : 'viewer' };
    if ((permission === 'write' || permission === 'fill') && auth.embed.mode === 'edit') {
      return { ok: true, role: 'editor' };
    }
    return { ok: false, status: 403, error: `Signed embed token is restricted to mode="${auth.embed.mode}".` };
  }

  const user = auth.user!;
  if (user.globalRole === 'admin') {
    return { ok: true, role: 'admin' };
  }

  if (!roomId) {
    return permission === 'read'
      ? { ok: true, role: 'viewer' }
      : { ok: false, status: 403, error: 'Only workspace admins can modify unassigned documents.' };
  }

  const role = await getUserRoomRole(roomId, user.email);
  if (!role) {
    return { ok: false, status: 403, error: `Access denied: you are not a member of room "${roomId}".` };
  }

  if (!ROLE_PERMISSIONS[role].has(permission)) {
    return {
      ok: false,
      status: 403,
      error: `Forbidden: room role "${role}" cannot perform "${permission}" action.`,
    };
  }

  return { ok: true, role };
}

/**
 * In-memory sliding/fixed window rate limiter middleware for /api/*.
 */
export interface RateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(opts: RateLimiterOptions = {}) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const windowMs = opts.windowMs ?? Number(process.env.OMNIDOCS_RATE_LIMIT_WINDOW_MS || 60_000);
    const maxRequests = opts.maxRequests ?? Number(process.env.OMNIDOCS_RATE_LIMIT_MAX || 300);

    // Build client identifier from API key prefix, auth header hash, or IP
    const token = extractBearerToken(req);
    const clientKey = token
      ? `tok:${token.slice(0, 24)}`
      : `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;

    const now = Date.now();
    let bucket = buckets.get(clientKey);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(clientKey, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, maxRequests - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    // Periodic cleanup of expired buckets to bound memory
    if (buckets.size > 5000) {
      for (const [k, b] of buckets) {
        if (now >= b.resetAt) buckets.delete(k);
      }
    }

    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({
        error: 'Rate limit exceeded. Please slow down and try again shortly.',
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      });
      return;
    }

    next();
  };
}

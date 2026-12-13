import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_BLOB_DIR = path.resolve(__dirname, '../../data/blobs');

export interface BlobStoreInfo {
  driver: 'local' | 's3';
  location: string;
}

export interface BlobStore {
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  info(): BlobStoreInfo;
}

class LocalBlobStore implements BlobStore {
  constructor(private readonly rootDir: string) {}

  private resolveKey(key: string): string {
    const safe = key.replace(/[^a-zA-Z0-9._/-]/g, '_').replace(/\.\.+/g, '_');
    return path.join(this.rootDir, safe);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolveKey(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.resolveKey(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await fs.unlink(this.resolveKey(key)).catch(() => undefined);
  }

  info(): BlobStoreInfo {
    return { driver: 'local', location: this.rootDir };
  }
}

function sha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * Pure Node crypto AWS Signature v4 header builder (compatible with AWS S3, MinIO, Cloudflare R2).
 */
export function buildSigV4Headers(opts: {
  method: 'GET' | 'PUT' | 'DELETE';
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payload: Buffer | string;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = opts.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(opts.payload);

  const headers: Record<string, string> = {
    host: opts.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (opts.contentType) headers['content-type'] = opts.contentType;

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k].trim()}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalUri = opts.url.pathname
    .split('/')
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join('/');
  const canonicalQuery = opts.url.searchParams.toString();

  const canonicalRequest = [
    opts.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${opts.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${opts.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, opts.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

class S3BlobStore implements BlobStore {
  constructor(private readonly cfg: S3Config) {}

  private objectUrl(key: string): URL {
    const base = this.cfg.endpoint.replace(/\/$/, '');
    const cleanKey = key.replace(/^\/+/, '');
    return new URL(`${base}/${this.cfg.bucket}/${cleanKey}`);
  }

  async put(key: string, data: Buffer, contentType = 'application/octet-stream'): Promise<void> {
    const url = this.objectUrl(key);
    const headers = buildSigV4Headers({
      method: 'PUT',
      url,
      region: this.cfg.region,
      accessKeyId: this.cfg.accessKeyId,
      secretAccessKey: this.cfg.secretAccessKey,
      payload: data,
      contentType,
    });
    const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(data) });
    if (!res.ok) throw new Error(`S3 PUT failed (${res.status}): ${await res.text()}`);
  }

  async get(key: string): Promise<Buffer | null> {
    const url = this.objectUrl(key);
    const headers = buildSigV4Headers({
      method: 'GET',
      url,
      region: this.cfg.region,
      accessKeyId: this.cfg.accessKeyId,
      secretAccessKey: this.cfg.secretAccessKey,
      payload: '',
    });
    const res = await fetch(url, { method: 'GET', headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`S3 GET failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const url = this.objectUrl(key);
    const headers = buildSigV4Headers({
      method: 'DELETE',
      url,
      region: this.cfg.region,
      accessKeyId: this.cfg.accessKeyId,
      secretAccessKey: this.cfg.secretAccessKey,
      payload: '',
    });
    await fetch(url, { method: 'DELETE', headers }).catch(() => undefined);
  }

  info(): BlobStoreInfo {
    return { driver: 's3', location: `${this.cfg.endpoint}/${this.cfg.bucket}` };
  }
}

let activeStore: BlobStore | null = null;

export function getBlobStore(): BlobStore {
  if (activeStore) return activeStore;
  const endpoint = process.env.S3_ENDPOINT;
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY;
  const secretAccessKey = process.env.S3_SECRET_KEY;
  if (endpoint && bucket && accessKeyId && secretAccessKey) {
    activeStore = new S3BlobStore({
      endpoint,
      bucket,
      region: process.env.S3_REGION || 'us-east-1',
      accessKeyId,
      secretAccessKey,
    });
    return activeStore;
  }
  const blobDir = process.env.OMNIDOCS_BLOB_DIR || DEFAULT_BLOB_DIR;
  activeStore = new LocalBlobStore(blobDir);
  return activeStore;
}

export function resetBlobStoreForTests(customDir?: string): BlobStore {
  activeStore = new LocalBlobStore(customDir || DEFAULT_BLOB_DIR);
  return activeStore;
}

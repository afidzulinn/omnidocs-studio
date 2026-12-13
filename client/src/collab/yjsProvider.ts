import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import type { CollaboratorPresence } from '../types';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

const USER_COLORS = ['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777'];

export function pickUserColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return USER_COLORS[Math.abs(hash) % USER_COLORS.length];
}

export interface RemoteCursorState {
  clientId: number;
  user?: { name: string; color: string };
  sheetId?: string;
  cellRef?: string;
  slideIndex?: number;
  slideCursor?: { x: number; y: number };
  selectedElementId?: string | null;
}

export class OmniDocsYjsProvider {
  public readonly doc: Y.Doc;
  public readonly awareness: awarenessProtocol.Awareness;
  public readonly user: { name: string; color: string };
  public synced = false;

  private ws: WebSocket | null = null;
  private destroyed = false;
  private reconnectTimer: number | null = null;
  private syncListeners = new Set<() => void>();
  private presenceListeners = new Set<(users: CollaboratorPresence[]) => void>();
  private eventListeners = new Set<(event: { type: string; [k: string]: unknown }) => void>();
  private awarenessListeners = new Set<(states: RemoteCursorState[]) => void>();

  private readonly docId: string;
  private readonly token: string;

  constructor(opts: { docId: string; token: string; userName: string; userColor?: string }) {
    this.docId = opts.docId;
    this.token = opts.token;
    this.user = {
      name: opts.userName || 'Collaborator',
      color: opts.userColor || pickUserColor(opts.userName || opts.docId),
    };

    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalStateField('user', this.user);

    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
    this.awareness.on('change', this.emitAwarenessStates);

    this.connect();
  }

  private connect(): void {
    if (this.destroyed || !this.token) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({
      docId: this.docId,
      token: this.token,
      userName: this.user.name,
      color: this.user.color,
    });
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws?${qs.toString()}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      // Send our SyncStep1 and current awareness state
      const syncEnc = encoding.createEncoder();
      encoding.writeVarUint(syncEnc, MSG_SYNC);
      syncProtocol.writeSyncStep1(syncEnc, this.doc);
      ws.send(encoding.toUint8Array(syncEnc));

      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEnc,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])
      );
      ws.send(encoding.toUint8Array(awEnc));
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data) as { type: string; users?: CollaboratorPresence[]; [k: string]: unknown };
          if (msg.type === 'presence' && Array.isArray(msg.users)) {
            this.presenceListeners.forEach((cb) => cb(msg.users!));
          } else {
            this.eventListeners.forEach((cb) => cb(msg));
          }
        } catch {
          // ignore
        }
        return;
      }

      try {
        const data = new Uint8Array(ev.data as ArrayBuffer);
        const decoder = decoding.createDecoder(data);
        const msgType = decoding.readVarUint(decoder);

        if (msgType === MSG_SYNC) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          const syncType = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
          if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
            ws.send(encoding.toUint8Array(encoder));
          }
          if (syncType === syncProtocol.messageYjsSyncStep2 && !this.synced) {
            this.synced = true;
            this.syncListeners.forEach((cb) => cb());
          }
        } else if (msgType === MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
        }
      } catch {
        // ignore malformed binary message
      }
    };

    ws.onclose = (ev) => {
      if (this.destroyed) return;
      // Don't endlessly reconnect on explicit auth/permission close codes
      if (ev.code === 4401 || ev.code === 4403 || ev.code === 4404) return;
      this.reconnectTimer = window.setTimeout(() => this.connect(), 1500);
    };
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.ws.send(encoding.toUint8Array(encoder));
    }
  };

  private handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ): void => {
    if (origin === this) return;
    const changed = added.concat(updated, removed);
    if (this.ws && this.ws.readyState === WebSocket.OPEN && changed.length > 0) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed));
      this.ws.send(encoding.toUint8Array(encoder));
    }
  };

  private emitAwarenessStates = (): void => {
    const out: RemoteCursorState[] = [];
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.doc.clientID) return;
      out.push({ clientId, ...(state as Omit<RemoteCursorState, 'clientId'>) });
    });
    this.awarenessListeners.forEach((cb) => cb(out));
  };

  public setLocalField(key: string, value: unknown): void {
    this.awareness.setLocalStateField(key, value);
  }

  public onSync(cb: () => void): () => void {
    if (this.synced) cb();
    this.syncListeners.add(cb);
    return () => this.syncListeners.delete(cb);
  }

  public onPresence(cb: (users: CollaboratorPresence[]) => void): () => void {
    this.presenceListeners.add(cb);
    return () => this.presenceListeners.delete(cb);
  }

  public onRemoteEvent(cb: (ev: { type: string; [k: string]: unknown }) => void): () => void {
    this.eventListeners.add(cb);
    return () => this.eventListeners.delete(cb);
  }

  public onAwarenessChange(cb: (states: RemoteCursorState[]) => void): () => void {
    this.awarenessListeners.add(cb);
    this.emitAwarenessStates();
    return () => this.awarenessListeners.delete(cb);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    this.doc.off('update', this.handleDocUpdate);
    this.awareness.off('update', this.handleAwarenessUpdate);
    this.awareness.off('change', this.emitAwarenessStates);
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'local');
    this.ws?.close();
    this.awareness.destroy();
    this.doc.destroy();
  }
}

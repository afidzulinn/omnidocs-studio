import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { authenticateToken, checkRoomPermission } from './middleware.js';
import { getDocument, getYjsState, saveYjsState } from './storage.js';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

interface ConnMeta {
  ws: WebSocket;
  userName: string;
  userColor: string;
  canWrite: boolean;
  controlledAwarenessIds: Set<number>;
}

interface YjsDocRoom {
  docId: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, ConnMeta>;
  persistTimer: NodeJS.Timeout | null;
}

const rooms = new Map<string, YjsDocRoom>();

function sendBinary(ws: WebSocket, data: Uint8Array): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(data, { binary: true });
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getOrCreateRoom(docId: string): YjsDocRoom {
  const existing = rooms.get(docId);
  if (existing) return existing;

  const doc = new Y.Doc();
  const persisted = getYjsState(docId);
  if (persisted && persisted.byteLength > 0) {
    try {
      Y.applyUpdate(doc, persisted);
    } catch {
      // ignore corrupted historical yjs state
    }
  }

  const awareness = new awarenessProtocol.Awareness(doc);
  const room: YjsDocRoom = {
    docId,
    doc,
    awareness,
    conns: new Map(),
    persistTimer: null,
  };

  doc.on('update', (update: Uint8Array, origin: unknown) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    const message = encoding.toUint8Array(encoder);

    for (const [clientWs] of room.conns) {
      if (clientWs !== origin) {
        sendBinary(clientWs, message);
      }
    }

    if (room.persistTimer) clearTimeout(room.persistTimer);
    room.persistTimer = setTimeout(() => {
      try {
        saveYjsState(docId, Y.encodeStateAsUpdate(doc));
      } catch {
        // document might have been deleted
      }
    }, 400);
  });

  awareness.on(
    'update',
    (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      const changedClients = added.concat(updated, removed);
      if (origin instanceof WebSocket) {
        const meta = room.conns.get(origin);
        if (meta) {
          added.forEach((id) => meta.controlledAwarenessIds.add(id));
          removed.forEach((id) => meta.controlledAwarenessIds.delete(id));
        }
      }

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients));
      const buff = encoding.toUint8Array(encoder);

      for (const [clientWs] of room.conns) {
        sendBinary(clientWs, buff);
      }
    }
  );

  rooms.set(docId, room);
  return room;
}

function broadcastPresence(room: YjsDocRoom): void {
  const users = Array.from(room.conns.values()).map((c) => ({
    name: c.userName,
    color: c.userColor,
    canWrite: c.canWrite,
  }));
  const payload = {
    type: 'presence',
    docId: room.docId,
    activeCount: room.conns.size,
    users,
  };
  for (const [ws] of room.conns) {
    sendJson(ws, payload);
  }
}

export function broadcastDocEvent(docId: string, event: Record<string, unknown>, exclude?: WebSocket): void {
  const room = rooms.get(docId);
  if (!room) return;
  for (const [ws] of room.conns) {
    if (ws !== exclude) {
      sendJson(ws, { docId, ...event });
    }
  }
}

export function resetYjsRoom(docId: string): void {
  const room = rooms.get(docId);
  if (!room) return;
  if (room.persistTimer) clearTimeout(room.persistTimer);
  broadcastDocEvent(docId, { type: 'version-restored' });
  room.awareness.destroy();
  room.doc.destroy();
  rooms.delete(docId);
}

export function attachCollaborationServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const docId = url.searchParams.get('docId') || '';
    const token = url.searchParams.get('token') || '';
    const color = url.searchParams.get('color') || '#2563eb';

    let userName = url.searchParams.get('userName') || 'Guest';
    let canWrite = false;

    if (token) {
      const auth = authenticateToken(token);
      if (!auth) {
        ws.close(4401, 'Invalid authentication token');
        return;
      }
      userName = auth.displayName;
      if (docId) {
        const doc = await getDocument(docId);
        if (!doc) {
          ws.close(4404, 'Document not found');
          return;
        }
        const readPerm = await checkRoomPermission(auth, doc.roomId, 'read', 'documents:read');
        if (!readPerm.ok) {
          ws.close(4403, readPerm.error);
          return;
        }
        const writePerm = await checkRoomPermission(auth, doc.roomId, 'write', 'documents:write');
        canWrite = writePerm.ok;
      }
    } else {
      ws.close(4401, 'Authentication token required');
      return;
    }

    if (!docId) {
      ws.close(4400, 'docId query parameter required');
      return;
    }

    const room = getOrCreateRoom(docId);
    const meta: ConnMeta = {
      ws,
      userName,
      userColor: color,
      canWrite,
      controlledAwarenessIds: new Set(),
    };
    room.conns.set(ws, meta);

    // Send SyncStep1 immediately
    const syncEnc = encoding.createEncoder();
    encoding.writeVarUint(syncEnc, MSG_SYNC);
    syncProtocol.writeSyncStep1(syncEnc, room.doc);
    sendBinary(ws, encoding.toUint8Array(syncEnc));

    // Send existing awareness states (live cursors)
    const awarenessStates = room.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEnc,
        awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(awarenessStates.keys()))
      );
      sendBinary(ws, encoding.toUint8Array(awEnc));
    }

    broadcastPresence(room);

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'ping') {
            sendJson(ws, { type: 'pong' });
          }
        } catch {
          // ignore malformed JSON
        }
        return;
      }

      try {
        const buf = data instanceof Buffer ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data as ArrayBuffer);
        const decoder = decoding.createDecoder(buf);
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MSG_SYNC) {
          // Peek sync subtype to enforce read-only RBAC on writes (SyncStep2=1, Update=2)
          const peekDecoder = decoding.createDecoder(buf);
          decoding.readVarUint(peekDecoder); // MSG_SYNC
          const syncType = decoding.readVarUint(peekDecoder);
          if ((syncType === syncProtocol.messageYjsSyncStep2 || syncType === syncProtocol.messageYjsUpdate) && !meta.canWrite) {
            sendJson(ws, { type: 'error', message: 'Read-only access: edits cannot be synced.' });
            return;
          }

          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, room.doc, ws);
          if (encoding.length(encoder) > 1) {
            sendBinary(ws, encoding.toUint8Array(encoder));
          }
        } else if (messageType === MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(
            room.awareness,
            decoding.readVarUint8Array(decoder),
            ws
          );
        }
      } catch {
        // ignore malformed binary CRDT frame
      }
    });

    ws.on('close', () => {
      const removedIds = Array.from(meta.controlledAwarenessIds);
      room.conns.delete(ws);
      if (removedIds.length > 0) {
        awarenessProtocol.removeAwarenessStates(room.awareness, removedIds, null);
      }
      broadcastPresence(room);

      if (room.conns.size === 0) {
        if (room.persistTimer) {
          clearTimeout(room.persistTimer);
          room.persistTimer = null;
        }
        try {
          saveYjsState(docId, Y.encodeStateAsUpdate(room.doc));
        } catch {
          // ignore
        }
        room.awareness.destroy();
        room.doc.destroy();
        rooms.delete(docId);
      }
    });
  });

  return wss;
}

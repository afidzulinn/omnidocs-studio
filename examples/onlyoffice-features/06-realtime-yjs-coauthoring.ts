/**
 * 06. Real-Time CRDT Co-Authoring & Live Cursors (Yjs + WebSocket) — Copy-Paste Ready
 * Clean-room equivalent inspired by:
 *   - ONLYOFFICE/DocumentServer CoAuthoring & ONLYOFFICE/sdkjs
 *
 * Merges concurrent edits from multiple users without last-write-wins overwrites,
 * and broadcasts live cursor/selection awareness states.
 */
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export function connectRealtimeDocument(opts: {
  wsBaseUrl: string; // e.g. "ws://localhost:4000/ws"
  docId: string;
  token: string;
  userName: string;
  userColor: string;
  onRemoteCursors?: (cursors: Array<{ clientId: number; user?: { name: string; color: string }; cursor?: unknown }>) => void;
}) {
  const ydoc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awareness.setLocalStateField('user', { name: opts.userName, color: opts.userColor });

  const qs = new URLSearchParams({
    docId: opts.docId,
    token: opts.token,
    userName: opts.userName,
    color: opts.userColor,
  });
  const ws = new WebSocket(`${opts.wsBaseUrl}?${qs.toString()}`);
  ws.binaryType = 'arraybuffer';

  ws.onopen = () => {
    const syncEnc = encoding.createEncoder();
    encoding.writeVarUint(syncEnc, MSG_SYNC);
    syncProtocol.writeSyncStep1(syncEnc, ydoc);
    ws.send(encoding.toUint8Array(syncEnc));

    const awEnc = encoding.createEncoder();
    encoding.writeVarUint(awEnc, MSG_AWARENESS);
    encoding.writeVarUint8Array(
      awEnc,
      awarenessProtocol.encodeAwarenessUpdate(awareness, [ydoc.clientID])
    );
    ws.send(encoding.toUint8Array(awEnc));
  };

  ws.onmessage = (ev) => {
    if (typeof ev.data === 'string') return;
    const dec = decoding.createDecoder(new Uint8Array(ev.data as ArrayBuffer));
    const kind = decoding.readVarUint(dec);
    if (kind === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.readSyncMessage(dec, enc, ydoc, 'remote');
      if (encoding.length(enc) > 1 && ws.readyState === WebSocket.OPEN) {
        ws.send(encoding.toUint8Array(enc));
      }
    } else if (kind === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(dec), 'remote');
    }
  };

  ydoc.on('update', (update, origin) => {
    if (origin === 'remote' || ws.readyState !== WebSocket.OPEN) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeUpdate(enc, update);
    ws.send(encoding.toUint8Array(enc));
  });

  awareness.on('change', () => {
    if (!opts.onRemoteCursors) return;
    const list: Array<{ clientId: number; user?: { name: string; color: string }; cursor?: unknown }> = [];
    awareness.getStates().forEach((state, clientId) => {
      if (clientId !== ydoc.clientID) list.push({ clientId, ...(state as Record<string, unknown>) });
    });
    opts.onRemoteCursors(list);
  });

  return {
    ydoc,
    awareness,
    /** Example: update a spreadsheet cell via CRDT Y.Map */
    setSheetCell(sheetId: string, cellRef: string, raw: string) {
      ydoc.getMap<string>('cell-entries').set(`${sheetId}::${cellRef}`, JSON.stringify({ raw }));
    },
    /** Example: broadcast your cursor position to collaborators */
    setCursor(cursor: unknown) {
      awareness.setLocalStateField('cursor', cursor);
    },
    disconnect() {
      awareness.destroy();
      ydoc.destroy();
      ws.close();
    },
  };
}

import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { apiRequest, API_BASE_URL } from './http';

/** Set `VITE_REALTIME=poll` at build/env time to disable Socket.IO and use cursor-based HTTP sync. */
export const SOCKET_DISABLED = import.meta.env?.VITE_REALTIME === 'poll';

/**
 * One socket for the whole tab, shared by the diner's order-status screen and
 * the restaurant's pass — `live.ts` and `live-admin.ts` each subscribe their
 * own rooms on it rather than opening a connection per screen.
 *
 * Only ever called from those two files, both of which already check
 * `IS_LIVE_API` before touching this module — nothing here runs in mock mode.
 */

let socket: Socket | null = null;

/** The Socket.IO server listens on the same host as the API, on its own path — not behind the `/api/v1` prefix. */
function socketOrigin(): string {
  return API_BASE_URL.replace(/\/api\/v\d+\/?$/, '');
}

/** How often each cursor-sync call runs while polling mode is on (`VITE_REALTIME=poll`). */
const SYNC_POLL_MS = 10_000;

type Listener = (...args: unknown[]) => void;

interface SyncResponse {
  cursor: string;
  events: { id: string; event: string; payload: unknown }[];
  reset: boolean;
}

class PollBus {
  connected = true;
  recovered = false;
  private listeners = new Map<string, Set<Listener>>();

  on(event: string, fn: Listener): this {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return this;
  }

  off(event: string, fn: Listener): this {
    this.listeners.get(event)?.delete(fn);
    return this;
  }

  emitLocal(event: string, ...args: unknown[]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) fn(...args);
  }

  emit(): this {
    return this;
  }

  connect(): this {
    return this;
  }
}

let pollBus: PollBus | null = null;
function getPollBus(): PollBus {
  if (!pollBus) pollBus = new PollBus();
  return pollBus;
}

interface ActiveStream {
  refs: number;
  scopes: Set<string>;
  stop: () => void;
}
const activeStreams = new Map<string, ActiveStream>();

function startSyncStream(
  key: string,
  scope: string,
  path: string,
  headers: Record<string, string>,
  intervalMs: number,
  background: boolean,
  onResync: () => void,
): () => void {
  const existing = activeStreams.get(key);
  if (existing) {
    existing.refs += 1;
    existing.scopes.add(scope);
    return () => {
      existing.refs -= 1;
      if (existing.refs <= 0) {
        existing.stop();
        activeStreams.delete(key);
      }
    };
  }

  const bus = getPollBus();
  const scopes = new Set([scope]);
  let cursor: string | null = null;
  let inFlight = false;
  let stopped = false;

  const tick = async () => {
    if (stopped || inFlight) return;
    if (!background && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    inFlight = true;
    try {
      const sep = path.includes('?') ? '&' : '?';
      const url = cursor ? `${path}${sep}after=${encodeURIComponent(cursor)}` : path;
      const res = await apiRequest<SyncResponse>(url, { headers });
      if (stopped) return;
      if (!bus.connected) {
        bus.connected = true;
        bus.emitLocal('connect');
      }
      const first = cursor === null;
      cursor = res.cursor;
      if (first || res.reset) {
        onResync();
        for (const s of scopes) bus.emitLocal('subscribe:ok', { scope: s });
      }
      for (const item of res.events) {
        bus.emitLocal(item.event, item.payload);
      }
    } catch {
      if (!stopped && bus.connected) {
        bus.connected = false;
        bus.emitLocal('disconnect', 'transport error');
      }
    } finally {
      inFlight = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  const onVis = () => {
    if (document.visibilityState === 'visible') void tick();
  };
  if (!background && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

  const entry: ActiveStream = {
    refs: 1,
    scopes,
    stop: () => {
      stopped = true;
      clearInterval(timer);
      if (!background && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    },
  };
  activeStreams.set(key, entry);

  return () => {
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.stop();
      activeStreams.delete(key);
    }
  };
}

export function getSocket(): Socket {
  if (SOCKET_DISABLED) return getPollBus() as unknown as Socket;
  if (!socket) {
    socket = io(socketOrigin(), { transports: ['websocket', 'polling'] });
    // Socket.IO auto-reconnects on its own for a dropped connection, a timed-out
    // ping, or a transport error — but not when the *server* is the one that
    // disconnected the client (`io server disconnect`), which is deliberately
    // left manual so a server-side kick (e.g. revoking a session) sticks. That
    // is never what we want here, so force the reconnect ourselves.
    socket.on('disconnect', (reason) => {
      console.log('socket disconnect', reason);
      if (reason === 'io server disconnect') socket?.connect();
    });
  }
  return socket;
}

/** How long to wait before retrying a subscribe the server rejected (a session mid-resolve, a DB hiccup right after a reconnect storm). */
const SUBSCRIBE_RETRY_MS = 2000;

/**
 * Joins a room and keeps rejoining it across reconnects (a dropped wifi
 * connection must not silently stop delivering order updates). `onResync`
 * fires after every successful (re)subscribe, including the first, so the
 * caller can refetch once via HTTP and catch anything missed while offline.
 *
 * `event` doubles as this room's scope (`subscribe:order` -> `order`, matching
 * the `scope` every gateway ack carries) so this join's own ok/error is what
 * drives it, not another room's ack landing on the same shared socket.
 */
export function joinRoom(event: string, payload: unknown, onResync: () => void): () => void {
  const scope = event.replace(/^subscribe:/, '');
  if (SOCKET_DISABLED) {
    const p = (payload ?? {}) as Record<string, string | undefined>;
    if (event === 'subscribe:queue' && p.token) {
      return startSyncStream('staff:queue', scope, '/restaurant/sync', { authorization: `Bearer ${p.token}` }, SYNC_POLL_MS, false, onResync);
    }
    if (event === 'subscribe:station' && p.token && p.station) {
      return startSyncStream(
        `staff:station:${p.station}`,
        scope,
        `/restaurant/sync?station=${encodeURIComponent(p.station)}`,
        { authorization: `Bearer ${p.token}` },
        SYNC_POLL_MS,
        true,
        onResync,
      );
    }
    if ((event === 'subscribe:order' || event === 'subscribe:session') && p.sessionToken) {
      return startSyncStream(
        `diner:${p.sessionToken}`,
        scope,
        '/public/sync',
        { 'x-dining-session-token': p.sessionToken },
        SYNC_POLL_MS,
        false,
        onResync,
      );
    }
    return () => {};
  }

  const client = getSocket();
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** The server confirmed this room before the connection dropped — only then does a recovered reconnect still hold it. */
  let joined = false;

  const clearRetry = () => {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const join = () => {
    clearRetry();
    client.emit(event, payload);
  };

  // A recovered reconnect (the server's connection state recovery) kept the rooms joined before the drop and replayed
  // what they missed: no re-join, and so no resync read. A fresh connection, or a room asked for while offline, joins.
  const onConnect = () => {
    if (!(client.recovered && joined)) join();
  };
  client.on('connect', onConnect);
  if (client.connected) join();

  // ponytail: matched by scope only, not a per-instance id — two simultaneous
  // rooms of the same scope (e.g. two open orders) can redundantly resync
  // each other. Harmless (onResync is just an idempotent HTTP refetch); add
  // an id round-trip through the gateway acks if that starts to matter.
  const handleOk = (ack: { scope?: string }) => {
    if (ack?.scope !== scope) return;
    clearRetry();
    joined = true;
    onResync();
  };
  const handleError = (error: { scope?: string; message?: string }) => {
    if (error?.scope !== scope) return;
    console.warn(`[socket] ${event} failed`, error);
    joined = false; // refused, or put out of the room (a suspension): a recovered reconnect must ask again
    clearRetry();
    retryTimer = setTimeout(join, SUBSCRIBE_RETRY_MS);
  };
  client.on('subscribe:ok', handleOk);
  client.on('subscribe:error', handleError);

  return () => {
    clearRetry();
    client.off('connect', onConnect);
    client.off('subscribe:ok', handleOk);
    client.off('subscribe:error', handleError);
  };
}

/** How soon after a list read began a room's first ack counts as already covered by it. */
const FIRST_ACK_COVERED_MS = 5_000;

/**
 * Wraps a room's resync so its *first* ack is skipped when the caller's own load read started moments ago — nothing
 * can have been missed yet, so re-reading would only duplicate it. Every later (re)join resyncs as before.
 */
export function resyncAfterFirst(lastReadAt: () => number, resync: () => void): () => void {
  let first = true;
  return () => {
    const covered = first && Date.now() - lastReadAt() < FIRST_ACK_COVERED_MS;
    first = false;
    if (!covered) resync();
  };
}

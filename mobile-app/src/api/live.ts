import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { apiUrl } from './config';
import { refresh, token } from './client';

/**
 * Live updates from the API (Socket.IO). Events only say "something changed"; screens
 * re-fetch from the REST API, which stays the source of truth.
 *   request:update · message · case:new · challan:update · support:update · notification
 */
let socket: Socket | null = null;
let epoch = 0;
const epochListeners = new Set<() => void>();

function get() {
  if (socket) return socket;
  const s = io(apiUrl(), {
    path: '/socket.io',
    transports: ['websocket'],
    auth: cb => {
      token()
        .then(t => cb({ token: t || '' }))
        .catch(() => cb({ token: '' }));
    },
  });
  socket = s;
  let attempts = 0;
  s.on('connect', () => {
    attempts = 0;
  });
  s.on('connect_error', async e => {
    if (!/TOKEN_EXPIRED|SESSION_ENDED|UNAUTHORIZED|INVALID_TOKEN/.test(e.message)) return;
    if (++attempts > 3) {
      closeLive();
      return;
    }
    try {
      await refresh();
      if (socket === s) s.connect();
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) closeLive();
    }
  });
  return s;
}

export function closeLive() {
  socket?.close();
  socket = null;
}

/** Call after changing API URL in testing builds so mounted listeners reconnect to the new server. */
export function resetLive() {
  closeLive();
  epoch++;
  epochListeners.forEach(fn => fn());
}

/** Subscribe while mounted: useLive({ message: p => ... }). `reconnect` runs after a reconnect. */
export function useLive(handlers: Record<string, (p: any) => void>, enabled = true) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const [liveEpoch, setLiveEpoch] = useState(epoch);
  useEffect(() => {
    const bump = () => setLiveEpoch(epoch);
    epochListeners.add(bump);
    return () => {
      epochListeners.delete(bump);
    };
  }, []);
  const names = Object.keys(handlers).sort().join(',');
  useEffect(() => {
    if (!enabled) return;
    const s = get();
    const fns = names
      .split(',')
      .filter(n => n && n !== 'reconnect')
      .map(n => [n, (p: any) => ref.current[n]?.(p)] as const);
    fns.forEach(([n, f]) => s.on(n, f));
    const onRe = () => ref.current.reconnect?.(undefined);
    s.io.on('reconnect', onRe);
    return () => {
      fns.forEach(([n, f]) => s.off(n, f));
      s.io.off('reconnect', onRe);
    };
  }, [names, enabled, liveEpoch]);
}

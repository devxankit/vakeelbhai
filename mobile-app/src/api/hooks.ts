import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { api, errText } from './client';
import { useRefreshTarget } from './refresh';

/**
 * Load one API path with loading and error state. Reloads when the screen comes back into
 * focus (so data is fresh after going back), and on reload(). `null` path: nothing loaded.
 */
export function useApi<T = any>(path: string | null, opts?: { keepPrevious?: boolean }) {
  const [state, setState] = useState<{ data: T | null; path: string | null }>({ data: null, path });
  const [meta, setMeta] = useState<any>(null);
  const [failed, setFailed] = useState<{ path: string | null; text: string; code: string }>({ path: null, text: '', code: '' });
  const keepPrevious = !!opts?.keepPrevious;
  const data = keepPrevious || state.path === path ? state.data : null;
  // An error from the previous path is not this path's error.
  const error = failed.path === path ? failed.text : '';
  const errorCode = failed.path === path ? failed.code : '';
  const [loading, setLoading] = useState(!!path);
  const live = useRef(true);
  const seq = useRef(0);

  const setData = useCallback(
    (next: T | null | ((prev: T | null) => T | null)) => {
      setState(prev => ({
        path,
        data: typeof next === 'function' ? (next as (p: T | null) => T | null)(prev.data) : next,
      }));
    },
    [path],
  );

  const load = useCallback(async () => {
    if (!path) {
      setState({ data: null, path });
      setMeta(null);
      setFailed({ path, text: '', code: '' });
      setLoading(false);
      return;
    }
    const n = ++seq.current;
    setLoading(true);
    try {
      const j = await api(path);
      if (!live.current || n !== seq.current) return;
      setState({ data: j.data, path });
      setMeta(j.meta ?? null);
      setFailed({ path, text: '', code: '' });
    } catch (e: any) {
      if (live.current && n === seq.current) setFailed({ path, text: errText(e), code: String(e?.code ?? '') });
    } finally {
      if (live.current && n === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    live.current = true;
    if (!keepPrevious) setState(prev => (prev.path === path ? prev : { data: null, path }));
    load();
    return () => {
      live.current = false;
    };
  }, [load, keepPrevious, path]);

  // Pull-to-refresh on this screen reloads it too.
  useRefreshTarget(load);

  // Fresh data when the user comes back to this screen (skips the first focus and avoids double-firing on path change while focused).
  const focused = useRef(false);
  const loadedForPath = useRef<string | null>(null);
  useEffect(() => {
    loadedForPath.current = focused.current ? path : null;
  }, [path]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      if (loadedForPath.current === path) {
        loadedForPath.current = '__focused__';
      } else {
        load();
      }
      return () => {
        focused.current = false;
      };
    }, [load, path]),
  );

  return { data, meta, error, errorCode, loading, reload: load, setData };
}

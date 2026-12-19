import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { api, errText } from './client';
import { useRefreshTarget } from './refresh';

/**
 * Load one API path with loading and error state. Reloads when the screen comes back into
 * focus (so data is fresh after going back), and on reload(). `null` path: nothing loaded.
 */
export function useApi<T = any>(path: string | null, opts?: { keepPrevious?: boolean }) {
  const [data, setData] = useState<T | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [failed, setFailed] = useState<{ path: string | null; text: string; code: string }>({ path: null, text: '', code: '' });
  // An error from the previous path is not this path's error.
  const error = failed.path === path ? failed.text : '';
  const errorCode = failed.path === path ? failed.code : '';
  const [loading, setLoading] = useState(!!path);
  const live = useRef(true);
  const seq = useRef(0);
  const keepPrevious = !!opts?.keepPrevious;

  const load = useCallback(async () => {
    if (!path) {
      setData(null);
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
      setData(j.data);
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
    if (!keepPrevious) setData(null);
    load();
    return () => {
      live.current = false;
    };
  }, [load, keepPrevious]);

  // Pull-to-refresh on this screen reloads it too.
  useRefreshTarget(load);

  // Fresh data when the user comes back to this screen (skips the first focus and avoids double-firing on path change).
  const loadedForPath = useRef<string | null>(null);
  useEffect(() => {
    loadedForPath.current = path;
  }, [path]);
  useFocusEffect(
    useCallback(() => {
      if (loadedForPath.current === path) {
        loadedForPath.current = '__focused__';
        return;
      }
      load();
    }, [load, path]),
  );

  return { data, meta, error, errorCode, loading, reload: load, setData };
}

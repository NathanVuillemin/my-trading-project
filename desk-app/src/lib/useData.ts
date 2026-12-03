import { useCallback, useEffect, useState } from 'react';
import { loadLive } from './store';

export type UseData<T> = { data: Record<string, T | null>; loading: boolean; error: string | null; reload(): void };

/**
 * Loads data files by name. One failed file does not block the others: its entry stays null and `error`
 * holds the first message. Names in `optional` may be missing (404) and then also give null, with no error.
 */
export function useData<T = unknown>(names: string[], optional: string[] = []): UseData<T> {
  const key = names.join('|');
  const optKey = optional.join('|');
  const [run, setRun] = useState(0);
  const [state, setState] = useState<Omit<UseData<T>, 'reload'>>({ data: {}, loading: names.length > 0, error: null });

  useEffect(() => {
    let live = true;
    const list = key ? key.split('|') : [];
    const opt = optKey ? optKey.split('|') : [];
    if (!list.length) return;
    setState((s) => ({ ...s, loading: true }));
    Promise.allSettled(list.map((n) => loadLive<T>(n, opt.includes(n)))).then((rs) => {
      if (!live) return;
      const data: Record<string, T | null> = {};
      let error: string | null = null;
      rs.forEach((r, i) => {
        data[list[i]] = r.status === 'fulfilled' ? r.value : null;
        if (r.status === 'rejected' && !error) error = r.reason instanceof Error ? r.reason.message : String(r.reason);
      });
      setState({ data, loading: false, error });
    });
    return () => {
      live = false;
    };
  }, [key, optKey, run]);

  // reload() refetches failed files only: successful loads stay cached in store.ts (saves refresh it via update()).
  const reload = useCallback(() => setRun((n) => n + 1), []);
  return { ...state, loading: names.length > 0 && state.loading, reload };
}

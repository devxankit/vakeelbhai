import React, { useCallback, useContext, useEffect, useState } from 'react';
import { RefreshControl, RefreshControlProps } from 'react-native';
import { NavigationRouteContext } from '@react-navigation/native';
import { colors } from '../theme';

/**
 * Pull-to-refresh for whole screens. Every useApi() call registers its reload under the screen
 * it runs in; <PullRefresh /> on that screen's scroll view runs them all, plus the app-wide
 * refresh (profile, verification status, unread count) that the store sets.
 */

type Fn = () => unknown;
const byScreen = new Map<string, Set<Fn>>();
let always: Fn | null = null;

/** The store sets this: reload the signed-in profile and the unread count. */
export const setAlwaysRefresh = (fn: Fn | null) => {
  always = fn;
};

/** Register a loader for the current screen's pull-to-refresh. */
export function useRefreshTarget(fn: Fn) {
  const key = useContext(NavigationRouteContext)?.key;
  useEffect(() => {
    if (!key) return;
    let set = byScreen.get(key);
    if (!set) byScreen.set(key, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
      if (!set!.size) byScreen.delete(key);
    };
  }, [key, fn]);
}

/** Pass as refreshControl={<PullRefresh />} to a vertical ScrollView or FlatList. */
export function PullRefresh({ onRefresh: customRefresh, ...props }: Partial<RefreshControlProps> & { onRefresh?: () => void | Promise<void> }) {
  const key = useContext(NavigationRouteContext)?.key;
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    const fns = [...(customRefresh ? [customRefresh] : key ? byScreen.get(key) ?? [] : []), ...(always ? [always] : [])];
    try {
      await Promise.allSettled(fns.map(f => Promise.resolve().then(f)));
    } finally {
      setRefreshing(false);
    }
  }, [key, customRefresh]);
  return <RefreshControl {...props} refreshing={refreshing} onRefresh={onRefresh} colors={[colors.ink]} tintColor={colors.ink} progressBackgroundColor={colors.white} />;
}

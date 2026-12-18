import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell } from 'lucide-react-native';
import T from './T';
import { colors } from '../theme';
import { useApp } from '../store/AppStore';
import { navigateToNoticeLink } from '../navigation/navRef';

/**
 * Android does not show a push notification while the app is open, so new notifications slide
 * down from the top as a banner instead. Tap it to open what it is about.
 */

export type Notice = { title: string; body: string; link?: { kind?: string; type?: string; id?: string | null } | null };

let show: ((n: Notice) => void) | null = null;
const recent = new Map<string, number>();

/** Show a banner. The same notice from the live connection and from FCM is shown once. */
export function showNotice(n: Notice) {
  if (!n?.title) return;
  const key = n.title + '|' + n.body;
  const now = Date.now();
  for (const [k, at] of recent) if (now - at > 15000) recent.delete(k);
  if (recent.has(key)) return;
  recent.set(key, now);
  show?.(n);
}

export function NoticeBanner() {
  const { user } = useApp();
  const insets = useSafeAreaInsets();
  const [notice, setNotice] = useState<Notice | null>(null);
  const y = useRef(new Animated.Value(-200)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(y, { toValue: -200, duration: 200, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setNotice(null);
    });
  };

  useEffect(() => {
    show = n => {
      setNotice(n);
      y.setValue(-200);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(hide, 5000);
    };
    return () => {
      show = null;
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!notice || !user) return null;
  return (
    <Animated.View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 6, paddingHorizontal: 10, transform: [{ translateY: y }], zIndex: 1000, elevation: 20 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={notice.title + '. ' + notice.body}
        onPress={() => {
          hide();
          navigateToNoticeLink(notice.link, user.role);
        }}
        style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: colors.ink, borderRadius: 14, padding: 14, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}>
        <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
          <Bell size={18} color={colors.ink} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T w="bold" size={14.5} color={colors.white} raw numberOfLines={1}>
            {notice.title}
          </T>
          <T size={13} color={colors.onInkMuted} raw numberOfLines={2} lh={18}>
            {notice.body}
          </T>
        </View>
      </Pressable>
    </Animated.View>
  );
}

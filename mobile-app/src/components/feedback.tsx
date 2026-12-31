import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleAlert, CircleCheck, Info, LucideIcon } from 'lucide-react-native';
import T from './T';
import { colors } from '../theme';
import { tr } from '../i18n';

/**
 * How the app tells the user something. Never Alert.alert:
 *   toast.error(title, body) · toast.success(title, body) · toast.info(title, body)
 *   await confirm({ title, body, ok, destructive })  → true / false   (in-app sheet, for yes/no actions)
 *   await choose({ title, body, options })           → option key / null (e.g. Camera or Gallery)
 * <FeedbackHost /> is rendered once, in App.tsx. Pass translated text (tr(...)).
 */

type Tone = 'error' | 'success' | 'info';
type ToastMsg = { id: number; tone: Tone; title: string; body?: string };
type ConfirmReq = { title: string; body?: string; ok?: string; cancel?: string; destructive?: boolean };
type ChooseReq = { title: string; body?: string; options: { key: string; label: string; icon?: LucideIcon }[]; cancel?: string };
type Sheet = (ConfirmReq & { kind: 'confirm'; resolve: (v: boolean) => void }) | (ChooseReq & { kind: 'choose'; resolve: (v: string | null) => void });

let pushToast: ((m: Omit<ToastMsg, 'id'>) => void) | null = null;
let openSheet: ((s: Sheet) => void) | null = null;

const make = (tone: Tone) => (title: string, body?: string) => pushToast?.({ tone, title, body });
export const toast = { error: make('error'), success: make('success'), info: make('info') };

/** Ask before a real action (log out, delete, close...). Resolves false if dismissed. */
export const confirm = (req: ConfirmReq) =>
  new Promise<boolean>(resolve => (openSheet ? openSheet({ ...req, kind: 'confirm', resolve }) : resolve(false)));

/** Let the user pick one of a few options. Resolves null if dismissed. */
export const choose = (req: ChooseReq) =>
  new Promise<string | null>(resolve => (openSheet ? openSheet({ ...req, kind: 'choose', resolve }) : resolve(null)));

const TONE: Record<Tone, { icon: LucideIcon; color: string }> = {
  error: { icon: CircleAlert, color: '#F2A39B' },
  success: { icon: CircleCheck, color: '#7FD1A6' },
  info: { icon: Info, color: colors.gold },
};

function ToastView({ msg, onDone }: { msg: ToastMsg; onDone: () => void }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const t = setTimeout(() => Animated.timing(a, { toValue: 0, duration: 180, useNativeDriver: true }).start(onDone), msg.body && msg.body.length > 60 ? 5000 : 3500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { icon: Icon, color } = TONE[msg.tone];
  return (
    <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}>
      <Pressable
        onPress={onDone}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: colors.ink, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 12 }}>
        <Icon size={19} color={color} style={{ marginTop: 1 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <T w="bold" size={14} color={colors.white} raw>
            {msg.title}
          </T>
          {msg.body ? (
            <T size={13} color={colors.onInkSoft} raw lh={18}>
              {msg.body}
            </T>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

function SheetButton({ label, onPress, tone }: { label: string; onPress: () => void; tone: 'gold' | 'red' | 'line' }) {
  const bg = tone === 'gold' ? colors.gold : tone === 'red' ? colors.red : colors.white;
  const fg = tone === 'gold' ? colors.ink : tone === 'red' ? colors.white : colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, borderWidth: tone === 'line' ? 1 : 0, borderColor: colors.lineStrong, opacity: pressed ? 0.85 : 1 })}>
      <T w="bold" size={15} color={fg} raw>
        {label}
      </T>
    </Pressable>
  );
}

export function FeedbackHost() {
  const insets = useSafeAreaInsets();
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const sheetRef = useRef<Sheet | null>(null);
  sheetRef.current = sheet;
  const seq = useRef(0);

  useEffect(() => {
    pushToast = m =>
      setToasts(list => {
        // The same message twice in a row (e.g. a double tap): show it once.
        if (list.some(x => x.title === m.title && x.body === m.body)) return list;
        return [...list.slice(-2), { ...m, id: ++seq.current }];
      });
    openSheet = s =>
      setSheet(prev => {
        // A second sheet replaces the first; the first counts as dismissed.
        if (prev) prev.kind === 'confirm' ? prev.resolve(false) : prev.resolve(null);
        return s;
      });
    return () => {
      pushToast = null;
      openSheet = null;
      const cur = sheetRef.current;
      if (cur) cur.kind === 'confirm' ? cur.resolve(false) : cur.resolve(null);
    };
  }, []);

  const close = (value: boolean | string | null) => {
    if (!sheet) return;
    if (sheet.kind === 'confirm') sheet.resolve(value === true);
    else sheet.resolve(typeof value === 'string' ? value : null);
    setSheet(null);
  };

  return (
    <>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 84, gap: 8, zIndex: 999, elevation: 999 }}>
        {toasts.map(m => (
          <ToastView key={m.id} msg={m} onDone={() => setToasts(l => l.filter(x => x.id !== m.id))} />
        ))}
      </View>
      <Modal visible={!!sheet} transparent animationType="fade" statusBarTranslucent onRequestClose={() => close(null)}>
        <Pressable onPress={() => close(null)} style={{ flex: 1, backgroundColor: 'rgba(14,14,14,0.55)', justifyContent: 'flex-end' }}>
          {sheet ? (
            <Pressable onPress={() => {}} style={{ backgroundColor: colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10, paddingBottom: insets.bottom + 16, gap: 10 }}>
              <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.lineStrong, marginBottom: 6 }} />
              <T w="serif" size={20} raw>
                {sheet.title}
              </T>
              {sheet.body ? (
                <T size={14} color={colors.muted} lh={21} raw>
                  {sheet.body}
                </T>
              ) : null}
              <View style={{ gap: 10, marginTop: 8 }}>
                {sheet.kind === 'confirm' ? (
                  <>
                    <SheetButton label={sheet.ok ?? tr('OK')} tone={sheet.destructive ? 'red' : 'gold'} onPress={() => close(true)} />
                    <SheetButton label={sheet.cancel ?? tr('Cancel')} tone="line" onPress={() => close(false)} />
                  </>
                ) : (
                  <>
                    {sheet.options.map((o, i) => (
                      <Pressable
                        key={o.key}
                        onPress={() => close(o.key)}
                        accessibilityRole="button"
                        style={({ pressed }) => ({ height: 52, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, backgroundColor: i === 0 ? colors.gold : colors.white, borderWidth: i === 0 ? 0 : 1, borderColor: colors.lineStrong, opacity: pressed ? 0.85 : 1 })}>
                        {o.icon ? <o.icon size={19} color={colors.ink} /> : null}
                        <T w="bold" size={15} raw>
                          {o.label}
                        </T>
                      </Pressable>
                    ))}
                    <SheetButton label={sheet.cancel ?? tr('Cancel')} tone="line" onPress={() => close(null)} />
                  </>
                )}
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
    </>
  );
}

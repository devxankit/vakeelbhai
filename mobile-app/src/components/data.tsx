import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ImageStyle, Modal, Pressable, StyleProp, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CloudOff, FlaskConical, ImageOff, Tag, User, X } from 'lucide-react-native';
import T from './T';
import { Button, Note, Tap } from './ui';
import { colors } from '../theme';
import { api, ApiError, errText, fileSource, refresh } from '../api/client';
import { inr } from '../utils/money';
import { tr } from '../i18n';

function loadRazorpay(): { open(opts: any): Promise<any> } | null {
  try {
    const mod = require('react-native-razorpay');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

/* ---------- loading and errors ---------- */

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ paddingVertical: 48, alignItems: 'center', gap: 10 }}>
      <ActivityIndicator color={colors.ink} />
      {label ? (
        <T size={13} color={colors.muted}>
          {label}
        </T>
      ) : null}
    </View>
  );
}

export function LoadError({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <View style={{ paddingVertical: 36, paddingHorizontal: 24, alignItems: 'center', gap: 10 }}>
      <CloudOff size={34} color={colors.muted} />
      <T w="bold" size={16} center>
        Could not load this
      </T>
      <T size={13} color={colors.muted} center raw>
        {error}
      </T>
      {onRetry ? <Button title="Try again" small variant="line" onPress={onRetry} /> : null}
    </View>
  );
}

/* ---------- private images ---------- */

/**
 * A private image from the API (advocate photo, documents, chat photos). The request
 * carries the login token, so these files are never public links.
 */
export function SecureImage({ path, style, version, fallback = 'photo', resizeMode, previewable }: { path: string | null; style: StyleProp<ImageStyle>; version?: number | string; fallback?: 'photo' | 'image'; resizeMode?: 'cover' | 'contain'; previewable?: boolean }) {
  const insets = useSafeAreaInsets();
  const [src, setSrc] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState(false);
  const retried = useRef(false);
  const liveRef = useRef(true);
  useEffect(() => {
    liveRef.current = true;
    retried.current = false;
    setFailed(false);
    setSrc(null);
    if (!path) return;
    fileSource(path)
      .then(s => liveRef.current && setSrc({ ...s, uri: s.uri + (version ? (s.uri.includes('?') ? '&' : '?') + 'v=' + version : '') }))
      .catch(() => liveRef.current && setFailed(true));
    return () => {
      liveRef.current = false;
    };
  }, [path, version]);
  const retry = () => {
    if (!path || retried.current) {
      setFailed(true);
      return;
    }
    retried.current = true;
    refresh()
      .then(() => fileSource(path))
      .then(s => liveRef.current && setSrc({ ...s, uri: s.uri + (version ? (s.uri.includes('?') ? '&' : '?') + 'v=' + version : '') }))
      .catch(() => liveRef.current && setFailed(true));
  };
  const flat = (style ?? {}) as any;
  if (!path || failed) {
    const size = typeof flat.width === 'number' ? flat.width * 0.45 : 20;
    return <View style={[style as any, { backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }]}>{fallback === 'photo' ? <User size={size} color={colors.muted} /> : <ImageOff size={size} color={colors.muted} />}</View>;
  }
  if (!src) return <View style={[style as any, { backgroundColor: colors.surface2 }]} />;
  if (!previewable) return <Image source={src} style={style} resizeMode={resizeMode} onError={retry} />;
  return (
    <>
      <Pressable onPress={() => setPreview(true)} accessibilityRole="button" accessibilityLabel={tr('View image')}>
        <Image source={src} style={style} resizeMode={resizeMode} onError={retry} />
      </Pressable>
      <Modal visible={preview} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setPreview(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
          <Pressable
            onPress={() => setPreview(false)}
            accessibilityLabel={tr('Close')}
            hitSlop={12}
            style={{ position: 'absolute', top: Math.max(insets.top, 20) + 12, right: 20, zIndex: 2, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
            <X size={22} color="#FFFFFF" />
          </Pressable>
          <Image source={src} resizeMode="contain" style={{ width: '100%', height: '82%' }} />
        </View>
      </Modal>
    </>
  );
}

/* ---------- payments ---------- */

export type Checkout = { payment: { id: string }; gateway: { provider: string; keyId: string | null; orderId: string; amount: number; currency: string } | null };

/**
 * Runs the gateway step of a checkout started on the server, then asks the SERVER to
 * verify it. Nothing is marked paid by the app: the server checks the gateway's signature
 * and the payment itself.
 *   sandbox  (development only) a clearly labelled test window, no money moves
 *   razorpay Razorpay Checkout: added with react-native-razorpay once the keys exist
 *
 * const { pay, sheet } = usePay(); … await pay(checkout); … render {sheet}
 */
export function usePay() {
  const [open, setOpen] = useState<Checkout | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ resolve: (v: any) => void; reject: (e: any) => void } | null>(null);

  useEffect(
    () => () => {
      pending.current?.reject(Object.assign(new Error('Payment cancelled'), { code: 'CANCELLED' }));
      pending.current = null;
    },
    [],
  );

  const pay = useCallback(async (co: Checkout) => {
    if (!co.gateway) return co.payment; // fully paid from the wallet
    if (co.gateway.provider === 'sandbox') {
      if (pending.current) {
        pending.current.reject(Object.assign(new Error('Payment superseded'), { code: 'CANCELLED' }));
        pending.current = null;
      }
      return new Promise((resolve, reject) => {
        pending.current = { resolve, reject };
        setOpen(co);
      });
    }
    if (co.gateway.provider === 'razorpay' && co.gateway.keyId) {
      const rzp = loadRazorpay();
      if (rzp?.open) {
        let r: any;
        try {
          r = await rzp.open({
            key: co.gateway.keyId,
            order_id: co.gateway.orderId,
            amount: co.gateway.amount,
            currency: co.gateway.currency,
            name: 'Vakeel Bhai',
            description: 'Vakeel Bhai payment',
            theme: { color: '#0E0E0E' },
          });
        } catch (e: any) {
          await api('/payments/' + co.payment.id + '/cancel', { method: 'POST' }).catch(() => {});
          const desc = String(e?.description || e?.message || '');
          if (e?.code === 0 || e?.code === 2 || /cancel/i.test(desc)) {
            throw Object.assign(new Error('Payment cancelled'), { code: 'CANCELLED' });
          }
          throw new ApiError(502, { error: { code: 'PAYMENT_FAILED', message: desc || tr('Payment could not be completed.') } });
        }
        if (!r?.razorpay_order_id || !r?.razorpay_payment_id || !r?.razorpay_signature) {
          throw new ApiError(502, { error: { code: 'PAYMENT_FAILED', message: tr('Payment could not be completed.') } });
        }
        return (
          await api('/payments/' + co.payment.id + '/verify', {
            method: 'POST',
            body: { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature },
          })
        ).data;
      }
    }
    await api('/payments/' + co.payment.id + '/cancel', { method: 'POST' }).catch(() => {});
    throw new ApiError(503, { error: { code: 'GATEWAY_NOT_IN_APP', message: tr('Online payment opens here once Razorpay is connected to the app.') } });
  }, []);

  const finish = (outcome: 'paid' | 'cancel', value?: any) => {
    if (outcome === 'cancel' && busy) return;
    const p = pending.current;
    const co = open;
    pending.current = null;
    setOpen(null);
    if (outcome === 'cancel') {
      if (co?.payment?.id) api('/payments/' + co.payment.id + '/cancel', { method: 'POST' }).catch(() => {});
      p?.reject(Object.assign(new Error('Payment cancelled'), { code: 'CANCELLED' }));
    } else p?.resolve(value);
  };

  const sandboxPay = async () => {
    if (!open || busy) return;
    const co = open;
    setBusy(true);
    try {
      const g = (await api('/payments/' + co.payment.id + '/sandbox-pay', { method: 'POST' })).data;
      const paid = (await api('/payments/' + co.payment.id + '/verify', { method: 'POST', body: g })).data;
      setBusy(false);
      finish('paid', paid);
    } catch (e) {
      const p = pending.current;
      pending.current = null;
      setOpen(null);
      setBusy(false);
      p?.reject(new Error(errText(e)));
    }
  };

  const sheet = (
    <Modal visible={!!open} transparent animationType="slide" onRequestClose={() => finish('cancel')} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, gap: 14 }}>
          <T w="bold" size={17}>
            Test payment (development)
          </T>
          <Note tone="orange" icon={FlaskConical}>
            Sandbox gateway for development: no money moves. In production this is the Razorpay window (UPI, cards, netbanking).
          </Note>
          <T size={13} color={colors.text2}>
            The server still verifies this payment exactly as it would a real one.
          </T>
          <Button title={open?.gateway ? tr('Pay') + ' ' + inr(open.gateway.amount / 100) : 'Pay'} loading={busy} onPress={sandboxPay} />
          <Button title="Cancel" variant="line" disabled={busy} onPress={() => finish('cancel')} />
        </View>
      </View>
    </Modal>
  );

  return { pay, sheet };
}

export type CouponPreviewOffer = { title: string; code: string | null; kind?: string; auto?: boolean } | null;

export function CouponBox({
  typed,
  setTyped,
  code,
  onApply,
  onRemove,
  error,
  offer,
  onSeeOffers,
  loading,
}: {
  typed: string;
  setTyped: (v: string) => void;
  code: string;
  onApply: (c: string) => void;
  onRemove: () => void;
  error?: string;
  offer?: CouponPreviewOffer;
  onSeeOffers?: () => void;
  loading?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.goldTint, alignItems: 'center', justifyContent: 'center' }}>
          <Tag size={18} color={colors.goldText} />
        </View>
        <TextInput
          value={code || typed}
          editable={!code && !loading}
          onChangeText={t => setTyped(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          placeholder={tr('Coupon code')}
          placeholderTextColor={colors.faint}
          autoCapitalize="characters"
          maxLength={20}
          style={{
            flex: 1,
            height: 40,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            backgroundColor: colors.white,
            paddingHorizontal: 12,
            fontSize: 13.5,
            fontWeight: '700',
            color: colors.text,
          }}
        />
        {code ? (
          <Button title="Remove" small variant="line" onPress={onRemove} />
        ) : (
          <Button title="Apply" small variant="line" loading={loading} disabled={typed.trim().length < 3} onPress={() => onApply(typed.trim().toUpperCase())} />
        )}
      </View>
      {error ? (
        <T size={12} color={colors.red} raw>
          {error}
        </T>
      ) : null}
      {offer ? (
        <T size={12} w="semibold" color={colors.green} raw>
          {(offer.code ? offer.code + ' · ' : tr('Applied automatically') + ' · ') + offer.title}
        </T>
      ) : onSeeOffers ? (
        <Tap onPress={onSeeOffers} hitSlop={6}>
          <T size={12} w="semibold" color={colors.goldText}>
            See offers ›
          </T>
        </Tap>
      ) : null}
    </View>
  );
}

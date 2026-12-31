import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, clearTokens, loadTokens, onSignedOut, refresh, verifyOtp } from '../api/client';
import { loadApiUrl } from '../api/config';
import { closeLive, resetLive, useLive } from '../api/live';
import { setAlwaysRefresh } from '../api/refresh';
import { showNotice } from '../components/NoticeBanner';
import { clearLocalMobileFcmToken, getSavedMobileFcmToken, registerMobileFcmToken, subscribeMobilePush, unregisterMobileFcmToken } from '../services/pushNotificationService';
import { navigateToNoticeLink, navigationRef } from '../navigation/navRef';
import { CategoryKey, DocKey } from '../data/catalog';
import { LangCode, setLang as setI18nLang } from '../i18n';

/**
 * App state. Everything about requests, cases, wallets, challans and support lives on the
 * server and is loaded by each screen through the API (src/api). This store only keeps:
 *   - device preferences: language, intro seen, chosen role (saved on the phone)
 *   - the session: logged-in user, and their profile (`me`) from the API
 *   - /api/meta: categories, plans and admin settings
 *   - the unread notification count (live)
 */

export type Role = 'client' | 'advocate';

/* ---------- API shapes used by the screens ---------- */

export type PublicUser = { id: string; phone: string; role: Role; status: string; name: string; email: string; waEnabled?: boolean };

export type ClientMe = { kind: 'client'; user: PublicUser; city: string; state: string; complete: boolean };

export type DocView = { key: DocKey; title: string; status: 'missing' | 'uploaded' | 'approved' | 'reupload' | 'rejected'; note: string | null; uploadedAt: string | null; version: number };

export type CourtLevel = 'supreme' | 'high' | 'district' | 'tehsil';
export type CourtEntry = { level: CourtLevel; state?: string; bench?: string; district?: string; tehsil?: string };
export type CourtLocationState = { state: string; highCourts: string[]; districts: { name: string; tehsils: string[] }[] };

export type PlanFeatures = { listedInExplore: boolean; receiveClientCases: boolean };

export type UpcomingMembership = {
  planName: string;
  durationValue?: number;
  durationUnit?: 'days' | 'months';
  durationLabel?: string;
  startAt: string;
  endAt: string;
  features?: PlanFeatures;
  benefits?: string[];
};

export type AdvocateMe = {
  kind: 'advocate';
  user: PublicUser;
  address: string;
  state: string;
  district: string;
  practice: CategoryKey[];
  experienceYears: number | null;
  courts: string;
  courtList?: CourtEntry[];
  enrolmentNumber: string;
  copNumber?: string;
  hasPhoto: boolean;
  hasCommittedCases?: boolean;
  verification: { status: 'draft' | 'pending' | 'reupload' | 'approved' | 'rejected'; submittedAt: string | null; reviewedAt: string | null; reason: string | null };
  documents: DocView[];
  missing: string[];
  membership: {
    active: boolean;
    revoked?: boolean;
    revokedAt?: string | null;
    revokeReason?: string | null;
    planName: string;
    memberId: string;
    startAt: string;
    endAt: string;
    totalEndAt?: string;
    durationValue?: number;
    durationUnit?: 'days' | 'months';
    durationLabel?: string;
    features?: PlanFeatures;
    planFeatures?: PlanFeatures;
    benefits?: string[];
    upcoming?: UpcomingMembership[];
  } | null;
};

export type Me = ClientMe | AdvocateMe;

export type DocAppliesTo = 'gst' | 'itr' | 'both';
export type DocRequirement = { id: string; key: string; name: string; description: string; appliesTo: DocAppliesTo; required: boolean; order: number };
export type DocChecklistItem = { key: string; name: string; description: string; required: boolean; order: number };
export type ItrConfig = { assessmentYears: string[]; filingTypes: string[]; incomeSources: string[]; incomeRanges: string[]; capitalGainsTypes?: string[] };

export type MetaCategory = { key: string; name: string; short: string; covers: string; gstOnService?: boolean; commission?: number | null };
export type Plan = {
  id: string;
  name: string;
  note: string;
  months: number | null;
  durationValue?: number;
  durationUnit?: 'days' | 'months';
  durationLabel?: string;
  price: number | null;
  best: boolean;
  benefits: string[];
  features?: PlanFeatures;
};
export type Meta = {
  categories: MetaCategory[];
  plans: Plan[];
  rates: { commission: number; gst: number };
  autoConfirmDays: number;
  quoteValidityDays: number;
  minWithdrawal?: number | null;
  /** Lists the admin edits in Settings. */
  districts?: string[];
  states?: string[];
  courtLocations?: CourtLocationState[];
  declineReasons?: string[];
  withdrawalAmounts?: number[];
  supportWhatsApp: string;
  referralOn: boolean;
  challan: { fee: number | null; platformFee?: number; payWithinHours: number; lookup: boolean; vehicleTypes: string[] };
  gstPricing?: { platformFee: number; fees: Record<string, number | null> };
  itrPricing?: { platformFee: number; fees: Record<string, number | null> };
  supportTopics: string[];
  gstReturnTypes: string[];
  caseStages?: string[];
  documentMaxCount?: number;
  documentRequirements?: { gst: DocRequirement[]; itr: DocRequirement[] };
  itrConfig?: ItrConfig;
  referral: { rewardType: 'flat' | 'percent'; reward: number | null } | null;
};

/** Request status in the client's words (server toClientStatus). */
export type ReqStatus = 'submitted' | 'assigned' | 'quoted' | 'paid' | 'done' | 'completed' | 'disputed' | 'refunded' | 'cancelled';
/** Case status in the advocate's words (server toCaseStatus). */
export type CaseStatus = 'new' | 'accepted' | 'quoted' | 'paid' | 'done' | 'completed' | 'declined' | 'disputed' | 'refunded';

export type Msg = { id: string; from: 'client' | 'advocate' | 'system'; kind: 'text' | 'image' | 'quote'; text: string | null; hasFile: boolean; quote: { fee: number; scope: string; validTill: string } | null; at: string };

type Prefs = { v: 2; lang: LangCode; langChosen: boolean; introSeen: boolean; role: Role | null; pushEnabled?: boolean; waEnabled?: boolean };
const PREFS_KEY = 'vakeelbhai.prefs.v2';
const initialPrefs: Prefs = { v: 2, lang: 'en', langChosen: false, introSeen: false, role: null, pushEnabled: true, waEnabled: true };

type Ctx = {
  prefs: Prefs;
  ready: boolean;
  user: PublicUser | null;
  me: Me | null;
  meta: Meta | null;
  unread: number;
  chooseLang: (l: LangCode) => void;
  seeIntro: () => void;
  chooseRole: (r: Role) => void;
  setPushEnabled: (on: boolean) => Promise<void>;
  setWaEnabled: (on: boolean) => void;
  /** After the OTP is verified: loads the profile. */
  login: (phone: string, otp: string) => Promise<{ isNew: boolean }>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  reloadMe: () => Promise<Me | null>;
  reloadMeta: () => Promise<void>;
  setUnread: (n: number) => void;
  flushPendingNotice: () => void;
};

const AppCtx = createContext<Ctx | null>(null);

async function fetchMe(role: Role): Promise<Me> {
  if (role === 'client') return { kind: 'client', ...(await api('/client/profile')).data };
  return { kind: 'advocate', ...(await api('/advocate/profile')).data };
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(initialPrefs);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [unread, setUnread] = useState(0);

  const savePrefs = useCallback((fn: (p: Prefs) => Prefs) => {
    setPrefs(p => {
      const next = fn(p);
      AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const reloadMeta = useCallback(async () => {
    try {
      setMeta((await api('/meta', { auth: false })).data);
    } catch {
      /* the screens show their own error when they need meta */
    }
  }, []);

  const pendingNoticeRef = useRef<{ data: Record<string, string | undefined>; role?: string | null; me?: Me | null } | null>(null);

  const flushPendingNotice = useCallback(() => {
    const p = pendingNoticeRef.current;
    if (!p) return;
    pendingNoticeRef.current = null;
    setTimeout(() => navigateToNoticeLink(p.data, p.role, p.me), 50);
  }, []);

  const signOutLocal = useCallback(() => {
    closeLive();
    pendingNoticeRef.current = null;
    setUser(null);
    setMe(null);
    setUnread(0);
    const cur = navigationRef.getCurrentRoute()?.name ?? '';
    const authScreens = new Set(['Splash', 'Language', 'Intro', 'Role', 'Login', 'Otp']);
    if (navigationRef.isReady() && !authScreens.has(cur)) {
      navigationRef.reset({ index: 0, routes: [{ name: 'Role' }] });
    }
  }, []);

  // Stable across profile reloads (which replace `user`), so effects that depend on it do not
  // re-run on every reload: push registration, listeners, the 30 s status check.
  const roleRef = useRef<Role | null>(null);
  roleRef.current = user?.role ?? null;
  const reloadMe = useCallback(async () => {
    const role = roleRef.current;
    if (!role) return null;
    const m = await fetchMe(role);
    if (roleRef.current !== role) return null; // signed out or switched meanwhile
    setMe(m);
    setUser(m.user);
    return m;
  }, []);

  const loadUnread = useCallback(async () => {
    try {
      setUnread((await api('/notifications')).meta?.unread ?? 0);
    } catch {
      /* not important */
    }
  }, []);

  // Start-up: preferences, meta, and the saved session (if any).
  useEffect(() => {
    onSignedOut(signOutLocal);
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(PREFS_KEY);
        if (raw) {
          const p = JSON.parse(raw) as Prefs;
          if (p.v === 2) {
            setI18nLang(p.lang);
            setPrefs(p);
          }
        }
      } catch {}
      await loadApiUrl();
      await reloadMeta();
      if (await loadTokens()) {
        try {
          const d = await refresh();
          setUser(d.user);
          setMe(await fetchMe(d.user.role));
          loadUnread();
        } catch {
          // Offline or signed out: start at login. (A network error keeps the saved session for next time.)
        }
      }
      setReady(true);
    })();
  }, [reloadMeta, signOutLocal, loadUnread]);

  // A new notification usually means the profile changed too (verified, membership...): reload it,
  // so screens like "Verification in progress" move on without reopening the app.
  const reloadMeQuiet = useCallback(() => {
    reloadMe().catch(() => {});
  }, [reloadMe]);
  useLive(
    {
      notification: (n: { title: string; body: string; link: { kind: string; id: string | null } | null }) => {
        setUnread(c => c + 1);
        reloadMeQuiet();
        showNotice(n);
      },
      // The live connection was down for a while: catch up.
      reconnect: () => {
        reloadMeQuiet();
        loadUnread();
      },
    },
    !!user,
  );

  // Back in the app after a while (or after tapping a notification): fresh status, meta and count.
  const signedIn = !!user;
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active') return;
      reloadMeta();
      if (signedIn) {
        reloadMeQuiet();
        loadUnread();
      }
    });
    return () => sub.remove();
  }, [signedIn, reloadMeta, reloadMeQuiet, loadUnread]);

  // Pull-to-refresh on any screen also reloads metadata, profile and unread count.
  useEffect(() => {
    setAlwaysRefresh(signedIn ? () => Promise.all([reloadMeta(), reloadMe().catch(() => null), loadUnread()]) : null);
    return () => setAlwaysRefresh(null);
  }, [signedIn, reloadMeta, reloadMe, loadUnread]);

  const userId = user?.id;
  const userRole = user?.role;
  const pushEnabled = prefs.pushEnabled !== false;
  useEffect(() => {
    if (!userId) return;
    if (pushEnabled) registerMobileFcmToken().catch(() => {});
    return subscribeMobilePush({
      syncOnRefresh: pushEnabled,
      onForegroundMessage: msg => {
        loadUnread();
        reloadMeQuiet();
        // Android shows nothing while the app is open: show the in-app banner.
        if (msg.title) showNotice({ title: msg.title, body: msg.body ?? '', link: msg.data.type ? { kind: msg.data.type, id: msg.data.id ?? null } : null });
      },
      onNotificationOpen: data => {
        reloadMe()
          .catch(() => null)
          .then(m => {
            if (navigationRef.isReady() && navigationRef.getCurrentRoute()?.name === 'Splash') {
              pendingNoticeRef.current = { data, role: userRole, me: m };
            } else {
              setTimeout(() => navigateToNoticeLink(data, userRole, m), 150);
            }
          });
      },
    });
  }, [userId, userRole, pushEnabled, loadUnread, reloadMeQuiet, reloadMe]);

  const value = useMemo<Ctx>(
    () => ({
      prefs,
      ready,
      user,
      me,
      meta,
      unread,
      chooseLang: l => {
        setI18nLang(l);
        savePrefs(p => ({ ...p, lang: l, langChosen: true }));
      },
      seeIntro: () => savePrefs(p => ({ ...p, introSeen: true })),
      chooseRole: r => savePrefs(p => ({ ...p, role: r })),
      setPushEnabled: async on => {
        savePrefs(p => ({ ...p, pushEnabled: on }));
        if (!userId) return;
        if (on) await registerMobileFcmToken().catch(() => {});
        else await unregisterMobileFcmToken().catch(() => {});
      },
      setWaEnabled: on => {
        savePrefs(p => ({ ...p, waEnabled: on }));
        setUser(u => (u ? { ...u, waEnabled: on } : u));
        if (!userId) return;
        api('/auth/preferences', { method: 'PATCH', body: { waEnabled: on } }).catch(() => {});
      },
      login: async (phone, otp) => {
        const role = prefs.role ?? 'client';
        const d = await verifyOtp(phone, role, otp);
        const m = await fetchMe(role);
        resetLive();
        setUser(m.user);
        setMe(m);
        loadUnread();
        return { isNew: d.isNew };
      },
      logout: async () => {
        const fcmToken = (await unregisterMobileFcmToken().catch(() => null)) || (await getSavedMobileFcmToken());
        await api('/auth/logout', { method: 'POST', body: fcmToken ? { fcmToken, platform: 'mobile' } : {} }).catch(() => {});
        await clearTokens();
        signOutLocal();
        savePrefs(p => ({ ...p, role: null }));
      },
      deleteAccount: async () => {
        await api('/auth/account', { method: 'DELETE' });
        await clearLocalMobileFcmToken().catch(() => {});
        await clearTokens();
        signOutLocal();
        savePrefs(p => ({ ...p, role: null }));
      },
      reloadMe,
      reloadMeta,
      setUnread,
      flushPendingNotice,
    }),
    [prefs, ready, user, userId, me, meta, unread, savePrefs, signOutLocal, reloadMe, reloadMeta, loadUnread, flushPendingNotice],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside AppStoreProvider');
  return c;
}

/** The logged-in client's or advocate's profile (screens only render once it is loaded). */
export function useClientMe() {
  const { me } = useApp();
  return me?.kind === 'client' ? me : null;
}
export function useAdvocateMe() {
  const { me } = useApp();
  return me?.kind === 'advocate' ? me : null;
}

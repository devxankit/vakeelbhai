import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { toast, confirm } from '../components/feedback';
import {
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Briefcase,
  Camera,
  Car,
  Check,
  ChevronRight,
  CircleHelp,
  Clock,
  CreditCard,
  FileCheck,
  FileCheck2,
  Globe,
  IdCard,
  Image as ImageIcon,
  Landmark,
  LogOut,
  MessageCircle,
  Pencil,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Tag,
  TriangleAlert,
  User,
  X,
} from 'lucide-react-native';
import T from '../components/T';
import { AppBar, BillRow, Body, BottomBar, Button, Card, Chip, Select, Divider, EmptyState, Field, IconBtn, InkHeader, ListRow, Note, Pill, Radio, SectionHeader, Tap, Timeline, useBarStyle } from '../components/ui';
import { CASE_STATUS, Emblem, MembershipCard } from '../components/brand';
import { CategoryArt, GlowArt } from '../components/art';
import { CouponBox, CouponPreviewOffer, LoadError, Loading, SecureImage, usePay } from '../components/data';
import { CaseFileCard, CaseFilePayload, EditCaseMetaModal } from '../components/CaseFileCard';
import { colors, categoryTone } from '../theme';
import { CATEGORIES, categoryOf, districtsForState, DOC_STEPS, resolveDistrictForState, STATES, withValue } from '../data/catalog';
import { AdvocateMe, CaseStatus, CourtEntry, CourtLevel, CourtLocationState, useAdvocateMe, useApp } from '../store/AppStore';
import { advocateRoute } from '../navigation/routes';
import { api, errText, photoForm } from '../api/client';
import { useApi } from '../api/hooks';
import { useLive } from '../api/live';
import { advocatePayout, inr, membershipTotal } from '../utils/money';
import { APP_VERSION } from '../utils/version';
import { ago, dateShort, greeting, phonePretty } from '../utils/format';
import { choosePhoto, openWhatsApp, takePhoto } from '../utils/media';
import { resetTo } from './auth';
import { LANGS, tr, useLang } from '../i18n';

type P = { navigation: any; route: any };

/** A case as the API sends it to its advocate (server caseView). */
type Case = {
  id: string;
  category: string;
  title: string;
  issue: string;
  clientName: string;
  district: string;
  lang: string;
  docs: { id: string }[];
  assignedAt: string | null;
  status: CaseStatus;
  quote: { fee: number; scope: string; validTill: string; at: string } | null;
  declineReason: string | null;
  payout: { commission: number; gstOnCommission: number; net: number; commissionPercent: number; gstPercent: number } | null;
  paidAt: string | null;
  doneAt: string | null;
  autoConfirmAt: string | null;
  completedAt: string | null;
  rating: number | null;
  dispute: { reason: string; status: string } | null;
};

const ts = (d?: string | null) => (d ? new Date(d).getTime() : 0);
const docPath = (key: string) => '/advocate/documents/' + key + '/file';
const TOTAL_STEPS = 9;

function StepHeader({ step, title, sub, onBack }: { step: number; title: string; sub?: string; onBack?: () => void }) {
  const { meta } = useApp();
  return (
    <InkHeader style={{ paddingLeft: 8, paddingBottom: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        {onBack ? <IconBtn icon={ArrowLeft} label="Back" color={colors.white} onPress={onBack} /> : <View style={{ width: 12 }} />}
        <T size={13} w="semibold" color={colors.onInkMuted} style={{ flex: 1 }} raw>
          {tr('Verification') + ' · ' + tr('Step {a} of {b}', { a: step, b: TOTAL_STEPS })}
        </T>
        <Tap onPress={() => openWhatsApp('Advocate verification', meta?.supportWhatsApp)} hitSlop={8} style={{ paddingHorizontal: 8 }}>
          <T w="semibold" size={13} color={colors.gold}>
            Help
          </T>
        </Tap>
      </View>
      <View style={{ flexDirection: 'row', gap: 4, paddingLeft: 12, marginTop: 6 }}>
        {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < step - 1 ? colors.white : i === step - 1 ? colors.gold : '#3A3833' }} />
        ))}
      </View>
      <View style={{ paddingLeft: 12, marginTop: 10 }}>
        <T w="serif" size={20} color={colors.white}>
          {title}
        </T>
        {sub ? (
          <T size={12.5} color={colors.onInkMuted} lh={18} style={{ marginTop: 4 }}>
            {sub}
          </T>
        ) : null}
      </View>
    </InkHeader>
  );
}

/** Move on to wherever the advocate's registration now stands. */
function goNext(navigation: any, me: AdvocateMe | null) {
  if (me) resetTo(navigation, advocateRoute(me));
}

/* ---------- 1. personal details ---------- */

export function AdvDetails({ navigation }: P) {
  const { reloadMe, meta, logout } = useApp();
  const a = useAdvocateMe();
  const [name, setName] = useState(a?.user.name ?? '');
  const [email, setEmail] = useState(a?.user.email ?? '');
  const [address, setAddress] = useState(a?.address ?? '');
  const initState = a?.state || 'Madhya Pradesh';
  const [state, setState] = useState(initState);
  const [district, setDistrict] = useState(() => resolveDistrictForState(initState, a?.district || 'Indore', meta?.districts));
  const districtOptions = districtsForState(state, meta?.districts, district);
  const onStateChange = (nextState: string) => {
    setState(nextState);
    setDistrict(prev => resolveDistrictForState(nextState, prev, meta?.districts));
  };
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoV, setPhotoV] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const locked = a?.verification.status !== 'draft';
  const hasPhoto = !!a?.hasPhoto || !!photo;
  const strippedName = name.trim().replace(/^adv\.?\s*/i, '');
  const errs = {
    photo: !hasPhoto ? tr('Upload or take a profile photo to continue') : '',
    name: strippedName.length < 2 ? tr('Enter your full name (at least 2 characters)') : '',
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? tr('Enter a valid email address') : '',
    address: address.trim().length < 5 ? tr('Enter your chamber or office address (at least 5 characters)') : '',
    state: !state ? tr('Select your state') : '',
    district: !district ? tr('Select your district') : '',
  };
  const firstErr = errs.photo || errs.name || errs.email || errs.address || errs.state || errs.district;

  const upload = async (u: string | null) => {
    if (!u || photoBusy) return;
    setPhoto(u);
    setPhotoBusy(true);
    try {
      await api('/advocate/photo', { method: 'PUT', form: photoForm(u) });
      setPhotoV(v => v + 1);
      await reloadMe();
    } catch (e) {
      setPhoto(null);
      toast.error(tr('Photo not saved'), errText(e));
    } finally {
      setPhotoBusy(false);
    }
  };

  const save = async () => {
    setTried(true);
    if (firstErr) {
      toast.error(tr('Complete required details'), firstErr);
      return;
    }
    setBusy(true);
    try {
      await api('/advocate/profile', { method: 'PATCH', body: { name: strippedName, email: email.trim(), address: address.trim(), state, district } });
      const me = (await reloadMe()) as AdvocateMe | null;
      if (me && me.verification.status === 'draft') navigation.navigate('AdvPractice');
      else goNext(navigation, me);
    } catch (e) {
      toast.error(tr('Could not save'), errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StepHeader step={1} title="Your details" sub="As written on your Bar Council enrolment" />
      <Body>
        {locked ? <Note tone="neutral">Your details are with our verification team and cannot be changed now.</Note> : null}
        <View style={{ alignItems: 'center', gap: 10 }}>
          <Tap
            disabled={locked || photoBusy}
            onPress={async () => upload(await takePhoto(true))}
            accessibilityLabel={tr('Take profile photo')}
            style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: colors.white, borderWidth: 2, borderColor: hasPhoto ? colors.gold : tried && errs.photo ? colors.red : colors.lineStrong, borderStyle: hasPhoto ? 'solid' : 'dashed', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {photo ? <Image source={{ uri: photo }} style={{ width: 100, height: 100 }} /> : a?.hasPhoto ? <SecureImage path="/advocate/photo" version={photoV} style={{ width: 100, height: 100 }} /> : <Camera size={30} color={colors.muted} />}
          </Tap>
          {!locked ? (
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Tap disabled={photoBusy} onPress={async () => upload(await takePhoto(true))} hitSlop={8}>
                <T w="semibold" size={13} color={colors.goldText}>
                  {photoBusy ? 'Uploading…' : hasPhoto ? 'Retake selfie' : 'Take a selfie'}
                </T>
              </Tap>
              <Tap disabled={photoBusy} onPress={async () => upload(await choosePhoto())} hitSlop={8}>
                <T w="semibold" size={13} color={colors.goldText}>
                  Choose photo
                </T>
              </Tap>
            </View>
          ) : null}
          <T size={12} color={colors.muted}>
            Clients see this photo after you accept their request
          </T>
          {tried && errs.photo ? (
            <T size={12} color={colors.red} raw>
              {errs.photo}
            </T>
          ) : null}
        </View>
        <Field label="Full name" value={name} onChangeText={setName} maxLength={80} placeholder="e.g. Rohan Malhotra" error={tried ? errs.name : undefined} />
        <Field label="Email" value={email} onChangeText={setEmail} maxLength={120} keyboardType="email-address" placeholder="name@example.com" error={tried ? errs.email : undefined} />
        <Field label="Address" value={address} onChangeText={setAddress} maxLength={300} placeholder="Chamber or office address" error={tried ? errs.address : undefined} />
        <Select label="State" value={state} options={withValue(meta?.states ?? STATES, state)} onChange={onStateChange} placeholder="Choose your state" error={tried ? errs.state : undefined} />
        <Select label="District" value={district} options={districtOptions} onChange={setDistrict} placeholder="Choose your district" error={tried ? errs.district : undefined} />
        <T size={12} color={colors.muted} raw>
          {tr('Mobile') + ': +91 ' + phonePretty(a?.user.phone ?? '')}
        </T>
        {tried && firstErr ? (
          <Note tone="red" icon={TriangleAlert}>
            {tr('Please complete all details to continue') + ': ' + firstErr}
          </Note>
        ) : null}
        {!locked ? (
          <Tap
            onPress={() =>
              confirm({ title: tr('Log out?'), body: tr('You can log in again with a different number or role.'), ok: tr('Log out'), destructive: true }).then(yes => {
                if (yes) logout();
              })
            }
            hitSlop={8}
            style={{ alignSelf: 'flex-start' }}>
            <T size={12.5} w="semibold" color={colors.goldText}>
              Log out or switch account
            </T>
          </Tap>
        ) : null}
      </Body>
      <BottomBar>
        <Button title="Next" disabled={locked || photoBusy} loading={busy} onPress={save} />
        {!hasPhoto ? (
          <T size={12} color={colors.muted} center>
            Add a profile photo to continue
          </T>
        ) : null}
      </BottomBar>
    </View>
  );
}

/* ---------- 2. practice ---------- */

const COURT_LEVELS: { key: CourtLevel; label: string }[] = [
  { key: 'supreme', label: 'Supreme Court' },
  { key: 'high', label: 'High Court' },
  { key: 'district', label: 'District Court' },
  { key: 'tehsil', label: 'Tehsil Court' },
];

function fallbackCourtLocations(meta: ReturnType<typeof useApp>['meta']): CourtLocationState[] {
  const base = meta?.courtLocations?.length ? meta.courtLocations : [];
  const seen = new Set(base.map(x => x.state));
  const allStates = meta?.states?.length ? meta.states : STATES;
  const out = [...base];
  for (const s of allStates) {
    if (seen.has(s)) continue;
    seen.add(s);
    out.push({
      state: s,
      highCourts: [`${s} High Court`],
      districts: districtsForState(s, meta?.districts).map(d => ({ name: d, tehsils: [] })),
    });
  }
  return out;
}

const courtKey = (c: CourtEntry) => (c.level === 'supreme' ? 'supreme' : `${c.level}|${c.state || ''}|${c.bench || ''}|${c.district || ''}|${c.tehsil || ''}`);

function courtChipLabel(c: CourtEntry) {
  if (c.level === 'high') {
    const hasState = c.state && c.bench?.toLowerCase().includes(c.state.toLowerCase());
    return hasState ? c.bench || '' : `${c.bench || ''} (${c.state || ''})`;
  }
  if (c.level === 'district') return `${c.district || ''}, ${c.state || ''}`;
  if (c.level === 'tehsil') return `${c.tehsil || ''} (${c.district || ''}, ${c.state || ''})`;
  return 'Supreme Court';
}

export function AdvPractice({ navigation }: P) {
  const { meta, reloadMe } = useApp();
  const a = useAdvocateMe();
  const locked = a?.verification.status !== 'draft';
  const locations = useMemo(() => fallbackCourtLocations(meta), [meta]);
  const initCourts = useMemo(() => a?.courtList ?? [], [a?.courtList]);
  const primary = useMemo(() => initCourts.find(c => c.level !== 'supreme') || initCourts[0], [initCourts]);

  const [practice, setPractice] = useState<string[]>(a?.practice ?? []);
  const [years, setYears] = useState(a?.experienceYears != null ? String(a.experienceYears) : '');
  const [level, setLevel] = useState<CourtLevel | ''>(() => primary?.level || (a?.district ? 'district' : ''));
  const initState = useMemo(() => {
    if (primary?.state && locations.some(l => l.state === primary.state)) return primary.state;
    if (a?.state && locations.some(l => l.state === a.state)) return a.state;
    return locations[0]?.state ?? 'Madhya Pradesh';
  }, [primary?.state, locations, a?.state]);

  const [courtState, setCourtState] = useState<string>(initState);
  const stateObj = useMemo(() => locations.find(l => l.state === courtState) ?? locations[0], [locations, courtState]);
  const highCourts = stateObj?.highCourts ?? [];
  const stateDistricts = stateObj?.districts ?? [];

  const [bench, setBench] = useState<string>(() => (primary?.level === 'high' ? primary.bench : '') || highCourts[0] || '');
  const [courtDistrict, setCourtDistrict] = useState<string>(() => {
    const existing = primary?.district;
    if (existing && stateDistricts.some(d => d.name === existing)) return existing;
    if (a?.district && stateDistricts.some(d => d.name === a.district)) return a.district;
    return stateDistricts[0]?.name ?? a?.district ?? '';
  });
  const [tehsil, setTehsil] = useState<string>(() => (primary?.level === 'tehsil' ? primary.tehsil : '') || '');
  const [enrol, setEnrol] = useState(a?.enrolmentNumber ?? '');
  const [cop, setCop] = useState(a?.copNumber ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const distObj = stateDistricts.find(d => d.name === courtDistrict) ?? stateDistricts[0];
  const tehsilOptions = distObj?.tehsils ?? [];

  const pickLevel = (lvl: CourtLevel) => {
    if (locked) return;
    if (lvl === 'high' && !bench && highCourts[0]) setBench(highCourts[0]);
    let nextDist = courtDistrict;
    if ((lvl === 'district' || lvl === 'tehsil') && !nextDist && stateDistricts[0]?.name) {
      nextDist = stateDistricts[0].name;
      setCourtDistrict(nextDist);
    }
    if (lvl === 'tehsil' && !tehsil) {
      const dObj = stateDistricts.find(d => d.name === nextDist) ?? stateDistricts[0];
      if (dObj?.tehsils?.[0]) setTehsil(dObj.tehsils[0]);
    }
    setLevel(lvl);
  };

  const onCourtStateChange = (nextState: string) => {
    const sObj = locations.find(l => l.state === nextState);
    const nextDist = sObj?.districts?.some(d => d.name === courtDistrict) ? courtDistrict : sObj?.districts?.[0]?.name ?? '';
    const dObj = sObj?.districts?.find(d => d.name === nextDist) ?? sObj?.districts?.[0];
    setCourtState(nextState);
    setBench(sObj?.highCourts?.[0] ?? '');
    setCourtDistrict(nextDist);
    setTehsil(dObj?.tehsils?.[0] ?? '');
  };

  const onCourtDistrictChange = (nextDist: string) => {
    const dObj = stateDistricts.find(d => d.name === nextDist);
    setCourtDistrict(nextDist);
    setTehsil(dObj?.tehsils?.[0] ?? '');
  };

  const courtEntries = useMemo(() => {
    const out: CourtEntry[] = [];
    if (level === 'supreme') out.push({ level: 'supreme' });
    else if (level === 'high' && courtState && bench) out.push({ level: 'high', state: courtState, bench });
    else if (level === 'district' && courtState && courtDistrict) out.push({ level: 'district', state: courtState, district: courtDistrict });
    else if (level === 'tehsil' && courtState && courtDistrict && tehsil.trim()) {
      out.push({ level: 'tehsil', state: courtState, district: courtDistrict, tehsil: tehsil.trim() });
    }
    return out;
  }, [level, courtState, bench, courtDistrict, tehsil]);

  const courtError = useMemo(() => {
    if (!level) return tr('Select the court where you practise');
    if (level === 'high' && !bench) return tr('Select a High Court bench');
    if (level === 'district' && !courtDistrict) return tr('Select a district');
    if (level === 'tehsil' && !tehsil.trim()) return tr('Select or enter a tehsil');
    if (courtEntries.length === 0) return tr('Complete your court selection');
    return '';
  }, [level, bench, courtDistrict, tehsil, courtEntries]);

  const errs = {
    practice: practice.length === 0 ? tr('Pick at least 1 practice area') : practice.length > 7 ? tr('You can pick up to 7 practice areas') : '',
    years: !years.trim()
      ? tr('Enter your years of practice')
      : !/^\d{1,2}$/.test(years.trim()) || Number(years) > 70
        ? tr('Years of practice must be between 0 and 70')
        : '',
    courts: courtError,
    enrol: !enrol.trim()
      ? tr('Enter your Bar enrolment number')
      : enrol.trim().length < 5
        ? tr('Bar enrolment number must be at least 5 characters')
        : '',
    cop: !cop.trim()
      ? tr('Enter your COP (Certificate of Practice) number')
      : cop.trim().length < 3
        ? tr('COP number must be at least 3 characters')
        : '',
  };
  const missingList = [errs.practice, errs.years, errs.courts, errs.enrol, errs.cop].filter(Boolean);

  const save = async () => {
    setTried(true);
    if (missingList.length) {
      toast.error(tr('Fill all required details'), missingList[0]);
      return;
    }
    setBusy(true);
    try {
      await api('/advocate/profile', { method: 'PATCH', body: { practice, experienceYears: Number(years), courts: courtEntries, enrolmentNumber: enrol.trim(), copNumber: cop.trim() } });
      const me = (await reloadMe()) as AdvocateMe | null;
      if (me && me.verification.status === 'draft') {
        const next = advocateRoute(me);
        navigation.navigate(next.name, next.params);
      } else {
        goNext(navigation, me);
      }
    } catch (e) {
      toast.error(tr('Could not save'), errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {a?.verification.status === 'approved' ? (
        <AppBar title="Practice details" onBack={() => navigation.goBack()} />
      ) : (
        <StepHeader step={2} title="Your practice" sub="We send you requests from these areas only" onBack={navigation.canGoBack() ? () => navigation.goBack() : () => navigation.replace('AdvDetails')} />
      )}
      <Body>
        {locked ? <Note tone="neutral">Your practice details are with our verification team. To change them, contact support.</Note> : null}
        <T w="semibold" size={13} color={colors.text2}>
          Practice areas (pick 1 to 7)
        </T>
        <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, tried && errs.practice ? { padding: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.red } : null]}>
          {(meta?.categories?.length ? meta.categories : CATEGORIES).map(c => {
            const on = practice.includes(c.key);
            return (
              <Tap
                key={c.key}
                disabled={locked}
                onPress={() => {
                  if (on) setPractice(practice.filter(x => x !== c.key));
                  else if (practice.length >= 7) toast.info(tr('Maximum reached'), tr('You can pick up to 7 practice areas.'));
                  else setPractice([...practice, c.key]);
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={{ width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12, backgroundColor: on ? colors.goldTint : colors.white, borderWidth: on ? 2 : 1, borderColor: on ? colors.ink : colors.line }}>
                <CategoryArt k={c.key} size={40} radius={9} />
                <T w="semibold" size={13} style={{ flex: 1 }} raw>
                  {c.short || c.name}
                </T>
                {on ? <Check size={16} color={colors.ink} /> : null}
              </Tap>
            );
          })}
        </View>
        {tried && errs.practice ? (
          <T size={12} color={colors.red} raw>
            {errs.practice}
          </T>
        ) : null}
        <Field label="Years of practice" editable={!locked} value={years} onChangeText={t => setYears(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="e.g. 8" error={tried ? errs.years : undefined} />
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T w="semibold" size={13} color={colors.text2}>
              Court where you practise
            </T>
            <T size={11} color={colors.muted}>
              Pick one
            </T>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {COURT_LEVELS.map(c => {
              const on = level === c.key;
              return (
                <Tap
                  key={c.key}
                  disabled={locked}
                  onPress={() => pickLevel(c.key)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={{ height: 36, paddingHorizontal: 12, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: on ? colors.goldTint : colors.white, borderWidth: on ? 2 : 1, borderColor: on ? colors.ink : tried && errs.courts ? colors.red : colors.line }}>
                  {on ? <Check size={14} color={colors.ink} /> : null}
                  <T w="semibold" size={13} color={on ? colors.ink : colors.text2}>
                    {c.label}
                  </T>
                </Tap>
              );
            })}
          </View>

          {level === 'high' || level === 'district' || level === 'tehsil' ? (
            <View style={{ gap: 10, paddingTop: 2 }}>
              <Select
                label="State"
                disabled={locked}
                value={courtState}
                options={withValue(locations.map(l => l.state), courtState)}
                onChange={onCourtStateChange}
              />
              {level === 'high' ? (
                <Select
                  label="High Court"
                  disabled={locked}
                  value={bench}
                  options={withValue(highCourts, bench)}
                  onChange={setBench}
                  placeholder="Select bench"
                />
              ) : null}
              {level === 'district' || level === 'tehsil' ? (
                <Select
                  label="District"
                  disabled={locked}
                  value={courtDistrict}
                  options={withValue(stateDistricts.map(d => d.name), courtDistrict)}
                  onChange={onCourtDistrictChange}
                />
              ) : null}
              {level === 'tehsil' ? (
                tehsilOptions.length > 0 ? (
                  <Select
                    label="Tehsil"
                    disabled={locked}
                    value={tehsil}
                    options={withValue(tehsilOptions, tehsil)}
                    onChange={setTehsil}
                    placeholder="Select tehsil"
                  />
                ) : (
                  <Field label="Tehsil" editable={!locked} value={tehsil} onChangeText={setTehsil} placeholder="Tehsil name" />
                )
              ) : null}
            </View>
          ) : null}

          {tried && errs.courts ? (
            <T size={12} color={colors.red} raw>
              {errs.courts}
            </T>
          ) : null}
        </View>
        <Field label="Bar enrolment number" editable={!locked} value={enrol} onChangeText={t => setEnrol(t.toUpperCase())} maxLength={40} placeholder="e.g. MP/1287/2014" error={tried ? errs.enrol : undefined} />
        <Field label="COP (Certificate of Practice) number" editable={!locked} value={cop} onChangeText={t => setCop(t.toUpperCase())} maxLength={40} placeholder="e.g. COP/1234/2020" error={tried ? errs.cop : undefined} />
        {tried && missingList.length ? (
          <Note tone="red" icon={TriangleAlert}>
            {tr('Fill all required details to continue') + ': ' + missingList[0]}
          </Note>
        ) : null}
      </Body>
      {!locked ? (
        <BottomBar>
          <Button title="Next: documents" loading={busy} onPress={save} />
        </BottomBar>
      ) : null}
    </View>
  );
}

/* ---------- 3–7. one document per screen ---------- */

export function AdvDoc({ navigation, route }: P) {
  const { reloadMe } = useApp();
  const a = useAdvocateMe();
  useLang();
  const rawIndex = Number(route.params?.i ?? 0);
  const i: number = Number.isFinite(rawIndex) ? Math.max(0, Math.min(rawIndex, DOC_STEPS.length - 1)) : 0;
  const retake: boolean = !!route.params?.retake;
  const d = DOC_STEPS[i];
  const server = a?.documents.find(x => x.key === d.key);
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setUri(null);
  }, [i, retake]);
  const has = !!uri || (!retake && !!server && server.status !== 'missing');

  const next = async () => {
    setBusy(true);
    try {
      if (uri) await api('/advocate/documents/' + d.key, { method: 'PUT', form: photoForm(uri) });
      const me = (await reloadMe()) as AdvocateMe | null;
      if (retake || me?.verification.status !== 'draft') goNext(navigation, me);
      else if (i < DOC_STEPS.length - 1) navigation.push('AdvDoc', { i: i + 1 });
      else navigation.navigate('AdvReview');
    } catch (e) {
      toast.error(tr('Document not saved'), errText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDocBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else if (retake) navigation.replace('AdvStatus');
    else if (i > 0) navigation.replace('AdvDoc', { i: i - 1 });
    else navigation.replace('AdvPractice');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StepHeader step={3 + Math.min(i, DOC_STEPS.length - 1)} title={d.title} sub={d.hint} onBack={handleDocBack} />
      <Body>
        <View style={{ height: 280, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {uri ? (
            <>
              <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
              <Tap
                onPress={() => setUri(null)}
                accessibilityLabel={tr('Remove this photo')}
                hitSlop={8}
                style={{ position: 'absolute', top: 10, right: 10, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' }}>
                <X size={19} color={colors.white} />
              </Tap>
            </>
          ) : has ? (
            <SecureImage path={docPath(d.key)} version={server?.version} fallback="image" resizeMode="contain" style={{ width: '100%', height: '100%' }} />
          ) : (
            <>
              <View style={{ position: 'absolute', left: 34, right: 34, top: 44, bottom: 44, borderRadius: 6, backgroundColor: '#F4EEDD', opacity: 0.92, alignItems: 'center', paddingTop: 22, gap: 8 }}>
                <IdCard size={30} color={colors.goldText} />
                <View style={{ width: '70%', height: 8, borderRadius: 4, backgroundColor: '#D8CDB0' }} />
                <View style={{ width: '50%', height: 6, borderRadius: 3, backgroundColor: '#E2D9C1' }} />
                <View style={{ width: '84%', height: 6, borderRadius: 3, backgroundColor: '#E2D9C1', marginTop: 10 }} />
                <View style={{ width: '60%', height: 6, borderRadius: 3, backgroundColor: '#E2D9C1' }} />
              </View>
              {[
                { left: 20, top: 30, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 8 },
                { right: 20, top: 30, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 8 },
                { left: 20, bottom: 30, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 8 },
                { right: 20, bottom: 30, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 8 },
              ].map((c, k) => (
                <View key={k} style={[{ position: 'absolute', width: 28, height: 28, borderColor: colors.gold }, c]} />
              ))}
              <T w="semibold" size={12} color={colors.gold} style={{ position: 'absolute', bottom: 8 }}>
                Fit the whole document inside the frame
              </T>
            </>
          )}
        </View>
        {server?.status === 'reupload' && server.note ? (
          <Note tone="orange" icon={TriangleAlert}>
            {tr('Our team asked for a retake') + ': "' + server.note + '"'}
          </Note>
        ) : null}
        {['All four corners visible', 'Name and number readable', 'No glare or shadow on the text'].map(t => (
          <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Check size={18} color={colors.green} />
            <T w="medium" size={13} color={colors.text2}>
              {t}
            </T>
          </View>
        ))}
      </Body>
      <BottomBar>
        {has ? (
          <>
            <Button title={retake ? 'Send this photo' : i < DOC_STEPS.length - 1 ? 'Use this photo' : 'Review and submit'} loading={busy} onPress={next} />
            {/* Change the photo: camera or gallery. Locked once the team is verifying. */}
            {uri || a?.verification.status === 'draft' ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title="Retake" variant="line" icon={RotateCcw} disabled={busy} style={{ flex: 1 }} onPress={async () => { const u = await takePhoto(); if (u) setUri(u); }} />
                <Button title="Gallery" variant="line" icon={ImageIcon} disabled={busy} style={{ flex: 1 }} onPress={async () => { const u = await choosePhoto(); if (u) setUri(u); }} />
              </View>
            ) : null}
          </>
        ) : (
          <>
            <Button title="Take photo" icon={Camera} disabled={busy} onPress={async () => { const u = await takePhoto(); if (u) setUri(u); }} />
            <Button title="Choose from gallery" variant="line" icon={ImageIcon} disabled={busy} onPress={async () => { const u = await choosePhoto(); if (u) setUri(u); }} />
          </>
        )}
      </BottomBar>
    </View>
  );
}

/* ---------- 8. review ---------- */

export function AdvReview({ navigation }: P) {
  const { meta, reloadMe } = useApp();
  const a = useAdvocateMe();
  const [busy, setBusy] = useState(false);
  if (!a) return null;
  const missing = DOC_STEPS.filter(d => a.documents.find(x => x.key === d.key)?.status === 'missing');
  const submit = async () => {
    setBusy(true);
    try {
      await api('/advocate/verification/submit', { method: 'POST' });
      await reloadMe();
      resetTo(navigation, { name: 'AdvStatus' });
    } catch (e) {
      setBusy(false);
      toast.error(tr('Could not submit'), errText(e));
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StepHeader step={9} title="Review and submit" sub="Check everything once. Our team verifies it within 12 to 24 hours." onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('AdvDoc', { i: DOC_STEPS.length - 1 }))} />
      <Body>
        <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <SecureImage path={a.hasPhoto ? '/advocate/photo' : null} style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: colors.gold }} />
          <View style={{ flex: 1 }}>
            <T w="bold" size={15} raw>
              {'Adv. ' + a.user.name}
            </T>
            <T size={12} color={colors.muted} raw>
              {a.practice.map(p => categoryOf(p, meta).short).join(', ') + ' · ' + (a.experienceYears ?? '') + ' ' + tr('yrs')}
            </T>
            <T size={12} color={colors.muted} raw>
              {a.enrolmentNumber + (a.copNumber ? ' · COP ' + a.copNumber : '') + ' · ' + a.district}
            </T>
          </View>
          <IconBtn icon={Pencil} label="Edit details" onPress={() => navigation.navigate('AdvDetails')} />
        </Card>
        <Card style={{ padding: 4 }}>
          {DOC_STEPS.map((d, i) => {
            const doc = a.documents.find(x => x.key === d.key);
            const added = doc && doc.status !== 'missing';
            return (
              <View key={d.key}>
                {i ? <Divider /> : null}
                <Tap onPress={() => navigation.navigate('AdvDoc', { i })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 }}>
                  {added ? (
                    <SecureImage path={docPath(d.key)} version={doc?.version} fallback="image" style={{ width: 48, height: 48, borderRadius: 8 }} />
                  ) : (
                    <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                      <Camera size={20} color={colors.muted} />
                    </View>
                  )}
                  <T w="semibold" size={13.5} style={{ flex: 1 }}>
                    {d.title}
                  </T>
                  {added ? <Pill label="Added" tone="green" dot={false} /> : <Pill label="Missing" tone="orange" dot={false} />}
                </Tap>
              </View>
            );
          })}
        </Card>
        <Note icon={ShieldCheck}>Only the Vakeelbhai verification team can see your documents. Aadhaar is never shown to clients.</Note>
      </Body>
      <BottomBar>
        <Button title="Submit for verification" disabled={missing.length > 0 || a.missing.length > 0} loading={busy} onPress={submit} />
        {missing.length ? (
          <T size={12} color={colors.muted} center raw>
            {tr('{n} documents still missing', { n: missing.length })}
          </T>
        ) : a.missing.length ? (
          <T size={12} color={colors.muted} center raw>
            {tr('Complete your profile details first')}
          </T>
        ) : null}
      </BottomBar>
    </View>
  );
}

/* ---------- verification status ---------- */

export function AdvStatus({ navigation }: P) {
  const { meta, reloadMe, logout } = useApp();
  const a = useAdvocateMe();
  useLang();
  useLive({ notification: () => reloadMe().catch(() => {}) });
  useEffect(() => {
    reloadMe().catch(() => {});
    // Once, on open; notifications refresh it after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // While the team is reviewing, also check every 30 s: the decision shows even if the live
  // connection dropped (the screen can also be pulled down to refresh).
  const waiting = a?.verification.status === 'pending';
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => reloadMe().catch(() => {}), 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);
  useEffect(() => {
    if (a?.verification.status === 'approved' && (a?.membership || a?.hasCommittedCases)) goNext(navigation, a);
  }, [a, navigation]);
  if (!a) return null;
  const v = a.verification.status;
  const re = v === 'reupload';
  const ok = v === 'approved';
  const rejected = v === 'rejected';
  const retake = DOC_STEPS.map((d, i) => ({ d, i, doc: a.documents.find(x => x.key === d.key) })).filter(x => x.doc?.status === 'reupload');
  const docTone = (st?: string) => (st === 'approved' ? 'green' : st === 'reupload' || st === 'rejected' ? 'orange' : 'neutral');
  const docLabel = (st?: string) => (st === 'approved' ? 'Approved' : st === 'reupload' ? 'Retake' : st === 'rejected' ? 'Rejected' : 'In review');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <InkHeader style={{ paddingBottom: 16, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <View style={{ width: 44, height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: ok ? colors.green : colors.gold, alignItems: 'center', justifyContent: 'center' }}>
            {ok ? <ShieldCheck size={22} color={colors.green} /> : <Clock size={22} color={colors.gold} />}
          </View>
          <Tap
            onPress={() =>
              confirm({ title: tr('Log out?'), body: tr('You can log in again with a different number or role.'), ok: tr('Log out'), destructive: true }).then(yes => {
                if (yes) logout();
              })
            }
            hitSlop={8}>
            <T size={13} w="semibold" color={colors.onInkMuted}>
              Log out
            </T>
          </Tap>
        </View>
        <T w="serif" size={21} color={colors.white}>
          {ok ? 'You are verified' : re ? 'Almost there' : rejected ? 'Verification not approved' : 'Verification in progress'}
        </T>
        <T size={14} color={colors.onInkMuted} lh={21}>
          {ok
            ? 'Your documents are approved. Choose a membership to start receiving client requests.'
            : re
              ? 'Our team needs a document again. Retake it and we will finish the check.'
              : rejected
                ? a.verification.reason ?? 'Please contact support.'
                : 'Our team is checking your Bar Council documents. This usually takes 12 to 24 hours.'}
        </T>
      </InkHeader>
      <Body gap={14}>
        {re && retake.length ? (
          <View style={{ backgroundColor: '#FDF3EA', borderWidth: 1, borderColor: '#F3D9C2', borderRadius: 14, padding: 14, gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TriangleAlert size={20} color={colors.orange} />
              <View style={{ flex: 1 }}>
                <T w="bold" size={14} color={colors.orangeText} raw>
                  {tr('{n} document needs a retake', { n: retake.length })}
                </T>
                {retake.map(x => (
                  <T key={x.d.key} size={13} color={colors.orangeText} lh={19} raw>
                    {tr(x.d.title) + ': "' + (x.doc?.note ?? '') + '"'}
                  </T>
                ))}
              </View>
            </View>
            {retake.map(x => (
              <Button key={x.d.key} title={tr('Retake') + ' ' + tr(x.d.title)} variant="ink" small onPress={() => navigation.navigate('AdvDoc', { i: x.i, retake: true })} />
            ))}
          </View>
        ) : null}

        <Card>
          <Timeline
            steps={[
              { title: 'Profile submitted', sub: a.verification.submittedAt ? dateShort(ts(a.verification.submittedAt)) : undefined, state: 'done' },
              { title: 'Documents uploaded', sub: tr('{n} documents', { n: DOC_STEPS.length }), state: 'done' },
              { title: 'Admin review', sub: ok ? tr('Approved') : re ? tr('Waiting for your retake') : rejected ? tr('Not approved') : tr('Usually within 24 hours'), state: ok ? 'done' : 'now' },
              { title: 'Choose a membership', sub: tr('You start receiving client requests after this'), state: ok ? 'now' : 'todo' },
            ]}
          />
        </Card>

        <Card style={{ paddingVertical: 4 }}>
          <T w="bold" size={14} style={{ paddingVertical: 10 }}>
            Your documents
          </T>
          {DOC_STEPS.map(d => {
            const doc = a.documents.find(x => x.key === d.key);
            return (
              <View key={d.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.lineSoft }}>
                <SecureImage path={doc && doc.status !== 'missing' ? docPath(d.key) : null} version={doc?.version} fallback="image" style={{ width: 40, height: 40, borderRadius: 8 }} />
                <T w="semibold" size={13} style={{ flex: 1 }}>
                  {d.title}
                </T>
                <Pill label={docLabel(doc?.status)} tone={docTone(doc?.status) as any} dot={false} />
              </View>
            );
          })}
        </Card>
      </Body>
      <BottomBar>
        {ok ? (
          <Button title="Choose a membership" onPress={() => navigation.navigate('Plans')} />
        ) : (
          <Button title="Questions? Contact support" variant="line" icon={MessageCircle} onPress={() => navigation.navigate('NewTicket', { topic: 'account' })} />
        )}
      </BottomBar>
    </View>
  );
}

/* ---------- membership ---------- */

const PLAN_FEATURES = [
  { key: 'listedInExplore', label: 'Listed in Explore directory' },
  { key: 'receiveClientCases', label: 'Receive & handle client cases' },
] as const;

export function Plans({ navigation, route }: P) {
  const { meta, reloadMe } = useApp();
  const a = useAdvocateMe();
  useLang();
  const renewing = !!route.params?.renew;
  const plans = useMemo(() => meta?.plans ?? [], [meta?.plans]);
  const [plan, setPlan] = useState(plans.find(p => p.best)?.id ?? plans[0]?.id ?? '');
  useEffect(() => {
    if ((!plan || !plans.some(p => p.id === plan)) && plans.length) {
      setPlan(plans.find(p => p.best)?.id ?? plans[0].id);
    }
  }, [plan, plans]);
  const [paying, setPaying] = useState(false);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [preview, setPreview] = useState<{
    bill: { price: number; discount: number; base: number; gst: number; total: number; gstPercent: number };
    offer: CouponPreviewOffer;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const { pay, sheet } = usePay();
  const sel = plans.find(p => p.id === plan);
  const gstRate = meta?.rates.gst ?? 0.18;
  useEffect(() => {
    setCodeError('');
  }, [sel?.id]);
  useEffect(() => {
    if (!a || !sel?.id || sel.price == null) {
      setPreview(null);
      return;
    }
    let live = true;
    setPreviewBusy(true);
    api('/advocate/membership/checkout?planId=' + sel.id + (code ? '&code=' + encodeURIComponent(code) : ''))
      .then((j: any) => live && setPreview(j.data))
      .catch((e: any) => {
        if (!live) return;
        if (code) {
          setCodeError(errText(e));
          setCode('');
        }
      })
      .finally(() => live && setPreviewBusy(false));
    return () => {
      live = false;
    };
  }, [a, sel?.id, sel?.price, code]);
  const fallbackBill = sel?.price != null ? membershipTotal(sel.price, meta?.rates) : null;
  const activeBill = preview?.bill ?? (fallbackBill ? { ...fallbackBill, gstPercent: Math.round(gstRate * 10000) / 100 } : null);
  const activeOffer = preview?.offer ?? null;
  if (!a) return null;
  const buy = async () => {
    if (!sel) return;
    setPaying(true);
    try {
      const co = (await api('/advocate/membership/checkout', { method: 'POST', body: { planId: sel.id, ...(code ? { code } : {}) } })).data;
      await pay(co);
      const me = (await reloadMe()) as AdvocateMe | null;
      if (renewing) navigation.goBack();
      else goNext(navigation, me);
    } catch (e: any) {
      if (e?.code !== 'CANCELLED') toast.error(tr('Payment not completed'), errText(e));
    } finally {
      setPaying(false);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title={renewing ? 'Renew membership' : 'Membership'} onBack={navigation.canGoBack() ? () => navigation.goBack() : !renewing ? () => navigation.replace('AdvStatus') : undefined} />
      <Body>
        {!renewing ? (
          a.membership?.revoked ? (
            <Note tone="orange">
              {'Your previous membership was revoked' + (a.membership.revokeReason ? ': ' + a.membership.revokeReason : '.') + ' Choose a plan to reactivate.'}
            </Note>
          ) : a.membership ? (
            <Note tone="neutral">
              {tr('Your previous membership expired on {d}. Renew to restore plan features.', { d: dateShort(ts(a.membership.endAt)) })}
            </Note>
          ) : (
            <Note icon={ShieldCheck}>Documents approved. One step left.</Note>
          )
        ) : a.membership ? (
          <Note tone="neutral">
            {a.membership.revoked
              ? 'Your previous membership was revoked. Purchasing a plan starts a new period today.'
              : a.membership.active
                ? tr('Your new period starts when the current one ends ({d}).', { d: dateShort(ts(a.membership.totalEndAt ?? a.membership.endAt)) })
                : tr('Your previous membership expired on {d}. Your new period starts today.', { d: dateShort(ts(a.membership.endAt)) })}
          </Note>
        ) : null}
        <MembershipCard adv={a} planName={sel?.name} preview={!a.membership} meta={meta} />
        <T w="bold" size={17} style={{ marginTop: 4 }}>
          Choose a plan
        </T>
        {plans.length === 0 ? <EmptyState title="No plans yet" sub="Our team is setting up the membership plans. Please check again soon." /> : null}
        {plans.map(p => {
          const on = p.id === plan;
          return (
            <Tap
              key={p.id}
              onPress={() => setPlan(p.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={{ borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: on ? colors.goldWash : colors.white, borderWidth: on ? 2 : 1, borderColor: on ? colors.ink : colors.line }}>
              <Radio on={on} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <T w="bold" size={15} raw>
                    {p.name}
                  </T>
                  {p.best ? (
                    <View style={{ backgroundColor: colors.goldTint, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                      <T w="bold" size={10.5} color={colors.goldText}>
                        Best value
                      </T>
                    </View>
                  ) : null}
                </View>
                <T size={12} color={colors.muted} raw>
                  {[p.durationLabel ?? (p.months ? tr('{n} months', { n: p.months }) : ''), p.note].filter(Boolean).join(' · ')}
                </T>
              </View>
              <T w="extrabold" size={15} raw>
                {p.price != null ? inr(p.price) : tr('Price soon')}
              </T>
            </Tap>
          );
        })}
        {activeBill ? (
          <Card style={{ gap: 8 }}>
            <BillRow label={sel!.name + ' plan'} value={inr(activeBill.price)} raw />
            {activeBill.discount > 0 ? <BillRow label={tr('Offer') + (activeOffer?.code ? ' ' + activeOffer.code : '')} value={'−' + inr(activeBill.discount)} color={colors.green} raw /> : null}
            <BillRow label={tr('GST') + ' ' + activeBill.gstPercent + '%'} value={inr(activeBill.gst)} raw />
            <Divider />
            <BillRow label="To pay" value={inr(activeBill.total)} strong />
            <View style={{ paddingTop: 4 }}>
              <CouponBox
                typed={typed}
                setTyped={t => {
                  setTyped(t);
                  setCodeError('');
                }}
                code={code}
                loading={previewBusy}
                onApply={c => {
                  setCodeError('');
                  setCode(c);
                }}
                onRemove={() => {
                  setCode('');
                  setTyped('');
                  setCodeError('');
                }}
                error={codeError}
                offer={activeOffer}
                onSeeOffers={renewing ? () => navigation.navigate('Offers') : undefined}
              />
            </View>
          </Card>
        ) : null}
        {sel ? (
          <Card style={{ gap: 10 }}>
            <T w="bold" size={14}>
              Features & benefits
            </T>
            {PLAN_FEATURES.map(f => {
              const on = sel.features ? !!sel.features[f.key] : true;
              return (
                <View key={f.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {on ? <Check size={18} color={colors.green} /> : <X size={18} color={colors.muted} />}
                  <T size={13} w="medium" color={on ? colors.text2 : colors.muted} lh={19} style={{ flex: 1, textDecorationLine: on ? 'none' : 'line-through' }}>
                    {f.label}
                  </T>
                  {!on ? (
                    <T size={11} w="semibold" color={colors.muted}>
                      Not included
                    </T>
                  ) : null}
                </View>
              );
            })}
            {(sel.benefits ?? []).map(t => (
              <View key={t} style={{ flexDirection: 'row', gap: 10 }}>
                <Check size={18} color={colors.green} />
                <T size={13} w="medium" color={colors.text2} lh={19} style={{ flex: 1 }} raw>
                  {t}
                </T>
              </View>
            ))}
          </Card>
        ) : null}
      </Body>
      <BottomBar row>
        <View>
          <T w="extrabold" size={18} raw>
            {activeBill ? inr(activeBill.total) : '—'}
          </T>
          <T size={11.5} w="medium" color={colors.muted} raw>
            {(activeBill ? tr('Incl. {p}% GST', { p: activeBill.gstPercent }) : '+ ' + Math.round(gstRate * 100) + '% GST') + (sel ? ' · ' + sel.name + (sel.durationLabel ? ' (' + sel.durationLabel + ')' : '') : '')}
          </T>
        </View>
        <Button title={paying ? 'Processing…' : activeBill?.total === 0 ? 'Activate free with coupon' : renewing ? 'Renew' : 'Pay and activate'} loading={paying} disabled={!sel || sel.price == null} style={{ flex: 1 }} onPress={buy} />
      </BottomBar>
      {sheet}
    </View>
  );
}

export function MembershipCardScreen({ navigation }: P) {
  const { meta } = useApp();
  const a = useAdvocateMe();
  if (!a) return null;
  const m = a.membership;
  const mf = m?.active ? m.features : m?.planFeatures;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Membership card" onBack={() => navigation.goBack()} />
      <Body>
        <MembershipCard adv={a} meta={meta} />
        <Card style={{ gap: 10 }}>
          <BillRow label="Plan" value={m ? m.planName + (m.durationLabel ? ' (' + m.durationLabel + ')' : '') : '—'} raw />
          <BillRow label="Member ID" value={m?.memberId ?? '—'} raw />
          <BillRow label="Started" value={m ? dateShort(ts(m.startAt)) : '—'} raw />
          <BillRow label="Valid till" value={m ? dateShort(ts(m.endAt)) : '—'} raw />
          <BillRow label="Status" value={m?.active ? tr('Active') : m?.revoked ? tr('Revoked') : tr('Expired')} color={m?.active ? colors.green : colors.red} raw />
        </Card>
        {m ? (
          <Card style={{ gap: 10 }}>
            <T w="bold" size={14}>
              Plan permissions & benefits
            </T>
            {PLAN_FEATURES.map(f => {
              const on = !!(m.active && (mf ? mf[f.key] : true));
              return (
                <View key={f.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {on ? <Check size={18} color={colors.green} /> : <X size={18} color={colors.muted} />}
                  <T size={13} w="medium" color={on ? colors.text2 : colors.muted} style={{ flex: 1, textDecorationLine: on ? 'none' : 'line-through' }}>
                    {f.label}
                  </T>
                  {!on ? (
                    <T size={11} w="semibold" color={colors.muted}>
                      {m.active ? tr('Not included') : m.revoked ? tr('Revoked') : tr('Expired')}
                    </T>
                  ) : null}
                </View>
              );
            })}
            {(m.benefits ?? []).map(t => (
              <View key={t} style={{ flexDirection: 'row', gap: 10 }}>
                <Check size={18} color={colors.green} />
                <T size={13} w="medium" color={colors.text2} style={{ flex: 1 }} raw>
                  {t}
                </T>
              </View>
            ))}
          </Card>
        ) : null}
        {m?.upcoming?.length ? (
          <Card style={{ gap: 10 }}>
            <T w="bold" size={14}>
              Upcoming stacked memberships
            </T>
            {m.upcoming.map((u, idx) => (
              <View key={idx} style={{ borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: colors.lineSoft, paddingTop: idx === 0 ? 0 : 10, gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <T w="bold" size={13.5} raw>
                    {u.planName + (u.durationLabel ? ' (' + u.durationLabel + ')' : '')}
                  </T>
                  <Pill label="Queued" tone="gold" dot={false} />
                </View>
                <T size={12.5} color={colors.muted} raw>
                  {'Starts ' + dateShort(ts(u.startAt)) + ' · Valid till ' + dateShort(ts(u.endAt))}
                </T>
                <T size={12} color={colors.text2} raw>
                  {'Explore: ' + (u.features?.listedInExplore ? 'Included' : 'Not included') + ' · Client cases: ' + (u.features?.receiveClientCases ? 'Included' : 'Not included')}
                </T>
              </View>
            ))}
          </Card>
        ) : null}
      </Body>
      <BottomBar>
        <Button title="Renew or change plan" variant="line" onPress={() => navigation.navigate('Plans', { renew: true })} />
      </BottomBar>
    </View>
  );
}

/* ---------- dashboard ---------- */

function ClientIcon({ size = 38 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <User size={size * 0.47} color="#4A4740" />
    </View>
  );
}

function CaseRow({ c, onPress }: { c: Case; onPress: () => void }) {
  const { meta } = useApp();
  const st = CASE_STATUS[c.status] ?? { label: c.status, tone: 'neutral' as const };
  return (
    <Tap onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.lineSoft }}>
      <ClientIcon />
      <View style={{ flex: 1 }}>
        <T w="semibold" size={14} raw numberOfLines={1}>
          {c.clientName + ' · ' + categoryOf(c.category, meta).short}
        </T>
        <T size={12} w="medium" color={colors.muted} raw numberOfLines={1}>
          {c.title + ' · ' + c.id}
        </T>
      </View>
      <Pill label={st.label} tone={st.tone} dot={false} />
    </Tap>
  );
}

type WalletView = { balance: number; hold: number; lifetime: number; month: { earned: number; cases: number }; account: { holder: string; accountLast4: string; ifsc: string; upi: string } | null; tx: { id: string; type: string; title: string; sub: string; amount: number; hold: number; at: string; status: string | null; lines: { k: string; v: number }[] }[] };

export function AdvDashboard({ navigation }: P) {
  const { meta, unread } = useApp();
  const a = useAdvocateMe();
  useLang();
  const hasCasePerm = !!(a?.membership?.active && a?.membership?.features?.receiveClientCases !== false);
  const canSeeCases = hasCasePerm || !!a?.hasCommittedCases;
  const cases = useApi<Case[]>(canSeeCases ? '/advocate/cases?tab=all' : null);
  const wallet = useApi<WalletView>('/advocate/wallet');
  useLive({
    'case:new': cases.reload,
    'request:update': () => { cases.reload(); wallet.reload(); },
    notification: (n: any) => n?.link?.kind === 'wallet' && wallet.reload(),
    reconnect: () => { cases.reload(); wallet.reload(); },
  });
  const [accepting, setAccepting] = useState('');
  if (!a) return null;
  const all = cases.data ?? [];
  const fresh = all.filter(c => c.status === 'new');
  const active = all.filter(c => ['accepted', 'quoted', 'paid', 'done', 'disputed'].includes(c.status));
  const rated = all.filter(c => c.rating);
  const localRating = rated.length ? rated.reduce((x, c) => x + (c.rating ?? 0), 0) / rated.length : 0;
  const avgRating: number | null = cases.meta?.rating ?? (localRating || null);
  const activeCount = cases.meta?.counts?.active ?? active.length;
  const m = a.membership;
  const accept = async (id: string) => {
    setAccepting(id);
    try {
      await api('/advocate/cases/' + id + '/accept', { method: 'POST' });
      navigation.navigate('CaseDetail', { id });
      cases.reload();
    } catch (e) {
      toast.error(tr('Could not accept'), errText(e));
    } finally {
      setAccepting('');
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <InkHeader style={{ gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <SecureImage path={a.hasPhoto ? '/advocate/photo' : null} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: colors.gold }} />
          <View style={{ flex: 1 }}>
            <T size={12} w="medium" color={colors.onInkMuted}>
              {greeting()}
            </T>
            <T w="bold" size={17} color={colors.white} raw numberOfLines={1}>
              {'Adv. ' + a.user.name}
            </T>
          </View>
          <IconBtn icon={Bell} label="Notifications" color={colors.white} bordered="dark" badge={unread > 0} onPress={() => navigation.navigate('Notifications')} />
        </View>
        <Tap onPress={() => navigation.navigate('MembershipCard')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.inkLine, borderRadius: 12, padding: 10 }}>
          <Emblem size={26} />
          <View style={{ flex: 1 }}>
            <T w="bold" size={13} color={colors.gold} raw>
              {m ? (m.planName ? m.planName + ' ' + tr('member') : tr('Member')) + ' · ' + m.memberId : tr('Membership')}
            </T>
            <T size={12} w="medium" color={colors.onInkMuted} raw>
              {m?.active ? tr('Active till') + ' ' + dateShort(ts(m.endAt)) + ' · ' + tr('View card') : m ? tr('Expired') + ' · ' + tr('Renew now') : tr('View membership')}
            </T>
          </View>
          <ChevronRight size={18} color={colors.onInkMuted} />
        </Tap>
      </InkHeader>
      {cases.error ? (
        <LoadError error={cases.error} onRetry={cases.reload} />
      ) : (
        <Body gap={18}>
          {!m?.active ? (
            <Note tone="orange">
              {(m?.revoked ? 'Your membership was revoked.' : 'Your membership has expired.') + ' You can still complete existing active cases below. Renew to accept new requests.'}
            </Note>
          ) : m.features && (!m.features.listedInExplore || !m.features.receiveClientCases) ? (
            <Note tone="gold">
              {`Plan permissions: Explore directory (${m.features.listedInExplore ? 'Included' : 'Not included'}) · Client cases (${m.features.receiveClientCases ? 'Included' : 'Not included'})`}
            </Note>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat label="Wallet balance" value={wallet.data ? inr(wallet.data.balance) : '…'} onPress={() => navigation.navigate('AdvWallet')} />
            <Stat label="Earned this month" value={wallet.data ? inr(wallet.data.month.earned) : '…'} />
            <Stat label="Active cases" value={cases.data ? String(activeCount) : '…'} onPress={() => navigation.navigate('Cases')} />
            <Stat label="Rating" value={avgRating ? avgRating.toFixed(1) : '—'} />
          </View>

          <View style={{ gap: 10 }}>
            <SectionHeader title={tr('New requests') + ' · ' + (cases.meta?.counts?.new ?? fresh.length)} action="All cases" onAction={() => navigation.navigate('Cases')} />
            {!hasCasePerm ? (
              <Card style={{ gap: 10 }}>
                <T w="bold" size={14} raw>
                  {!m?.active ? 'Renew your membership to accept new requests' : `Client cases are not included in your ${m?.planName ?? 'current'} plan`}
                </T>
                <T size={13} color={colors.muted}>
                  {!m?.active ? 'Your existing active cases remain accessible below.' : 'Upgrade to a membership plan that includes client cases to receive assignments and send fee quotes.'}
                </T>
                <Button title={!m?.active ? 'Renew plan' : 'Upgrade plan'} small variant="line" onPress={() => navigation.navigate('Plans', { renew: true })} />
              </Card>
            ) : !cases.data ? (
              <Loading />
            ) : fresh.length === 0 ? (
              <Card>
                <T size={13} color={colors.muted}>
                  No new requests right now. Our team assigns requests that match your practice areas and district.
                </T>
              </Card>
            ) : (
              fresh.map(c => {
                const tone = categoryTone[c.category] ?? categoryTone.other;
                return (
                  <Card key={c.id} style={{ borderColor: colors.ink, borderWidth: 1.5, gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <View style={{ backgroundColor: tone.bg, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                        <T w="semibold" size={11.5} color={tone.fg} raw>
                          {categoryOf(c.category, meta).short}
                        </T>
                      </View>
                      <T size={12} w="medium" color={colors.muted} raw>
                        {c.id + ' · ' + tr('assigned by admin') + ' ' + ago(ts(c.assignedAt))}
                      </T>
                    </View>
                    <T w="bold" size={15} raw>
                      {c.title}
                    </T>
                    <T size={13} color={colors.text2} lh={19} raw numberOfLines={3}>
                      {'"' + c.issue + '" · ' + c.district + ' · ' + c.lang}
                    </T>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button title="Accept" small style={{ flex: 1 }} loading={accepting === c.id} disabled={!!accepting} onPress={() => accept(c.id)} />
                      <Button title="View" small variant="line" onPress={() => navigation.navigate('CaseDetail', { id: c.id })} />
                    </View>
                  </Card>
                );
              })
            )}
          </View>

          <Card style={{ paddingVertical: 4 }}>
            <View style={{ paddingTop: 12, paddingBottom: 8 }}>
              <SectionHeader title="Active cases" action={active.length ? 'See all' : undefined} onAction={() => navigation.navigate('Cases')} />
            </View>
            {active.length === 0 ? (
              <T size={13} color={colors.muted} style={{ paddingBottom: 12 }}>
                Cases you accept appear here.
              </T>
            ) : (
              active.slice(0, 4).map(c => <CaseRow key={c.id} c={c} onPress={() => navigation.navigate('CaseDetail', { id: c.id })} />)
            )}
          </Card>

          {wallet.data ? (
            <Card style={{ gap: 9 }}>
              <T w="bold" size={15}>
                This month's earnings
              </T>
              <BillRow label={tr('Credited from {n} completed cases', { n: wallet.data.month.cases })} value={inr(wallet.data.month.earned)} strong raw />
              <BillRow label="On hold (waiting for clients to confirm)" value={inr(wallet.data.hold)} />
              <T size={12} color={colors.muted}>
                Each credit shows the commission and GST breakup in your wallet.
              </T>
            </Card>
          ) : null}

          <Tap
            onPress={() => navigation.navigate('Challan')}
            style={{ backgroundColor: colors.ink, borderRadius: 16, padding: 16, overflow: 'hidden', gap: 6 }}>
            <View style={{ position: 'absolute', right: 8, top: 8 }}>
              <GlowArt keys={['challan']} width={104} height={104} />
            </View>
            <T w="bold" size={16} color={colors.white} style={{ maxWidth: '68%' }}>
              Check and pay e-Challan
            </T>
            <T size={12} color={colors.onInkSoft} lh={17} style={{ maxWidth: '68%' }}>
              Add your vehicle. We pay the department for you.
            </T>
            <T w="bold" size={12.5} color={colors.gold} style={{ marginTop: 4 }}>
              Pay now ›
            </T>
          </Tap>

          <Card onPress={() => navigation.navigate('ItrFiling')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <FileCheck2 size={24} color={colors.goldText} />
            <View style={{ flex: 1 }}>
              <T w="bold" size={15}>
                ITR filing
              </T>
              <T size={12} color={colors.muted}>
                File your Income Tax Return with our CA team and track it here.
              </T>
            </View>
            <T w="bold" size={12.5} color={colors.goldText}>
              File ITR ›
            </T>
          </Card>
        </Body>
      )}
    </View>
  );
}

function Stat({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  return (
    <Card onPress={onPress} style={{ width: '48%', flexGrow: 1, gap: 4, paddingVertical: 12 }}>
      <T size={12} w="medium" color={colors.muted}>
        {label}
      </T>
      <T w="extrabold" size={20} raw>
        {value}
      </T>
    </Card>
  );
}

/* ---------- cases ---------- */

export function AdvCases({ navigation }: P) {
  useLang();
  const a = useAdvocateMe();
  const hasCasePerm = !!(a?.membership?.active && a?.membership?.features?.receiveClientCases !== false);
  const canSeeCases = hasCasePerm || !!a?.hasCommittedCases;
  const [tab, setTab] = useState<'new' | 'active' | 'completed'>('active');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Case[]>([]);
  const fetchCases = canSeeCases && !(tab === 'new' && !hasCasePerm);
  const list = useApi<Case[]>(fetchCases ? '/advocate/cases?limit=25&tab=' + tab + '&page=' + page : null);
  useEffect(() => {
    if (!list.data) return;
    setItems(prev => (page === 1 ? list.data! : [...prev, ...list.data!.filter(x => !prev.some(p => p.id === x.id))]));
  }, [list.data, page]);
  const reloadAll = () => {
    if (!fetchCases) return;
    if (page === 1) list.reload();
    else setPage(1);
  };
  useLive({ 'case:new': reloadAll, 'request:update': reloadAll, reconnect: reloadAll });
  const switchTab = (k: 'new' | 'active' | 'completed') => {
    if (k === tab) return;
    setTab(k);
    setPage(1);
    setItems([]);
  };
  if (!canSeeCases) {
    const inactive = !a?.membership?.active;
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title="Cases" />
        <Body>
          <Card style={{ gap: 10 }}>
            <T w="bold" size={15} raw>
              {inactive
                ? a?.membership?.revoked
                  ? tr('Your membership was revoked')
                  : a?.membership
                    ? tr('Your membership has expired')
                    : tr('Active membership required')
                : `Client cases are not included in your ${a?.membership?.planName ?? 'current'} plan`}
            </T>
            <T size={13.5} color={colors.muted}>
              {inactive ? 'Renew your membership to receive client cases and submit fee quotes.' : 'Upgrade your membership plan to receive client cases and submit fee quotes.'}
            </T>
            <Button title={inactive ? 'Renew plan' : 'Upgrade plan'} onPress={() => navigation.navigate('Plans', { renew: true })} />
          </Card>
        </Body>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Cases" />
      <View style={{ flexDirection: 'row', backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        {(['new', 'active', 'completed'] as const).map(k => (
          <Tap key={k} onPress={() => switchTab(k)} style={{ flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: tab === k ? colors.gold : 'transparent' }}>
            <T w="semibold" size={14} color={tab === k ? colors.ink : colors.muted}>
              {k === 'new' ? 'New' : k === 'active' ? 'Active' : 'Completed'}
            </T>
          </Tap>
        ))}
      </View>
      {tab === 'new' && !hasCasePerm ? (
        <Body>
          <Card style={{ gap: 10 }}>
            <T w="bold" size={15} raw>
              {!a?.membership?.active ? 'Renew your membership to accept new requests' : 'New requests require Client Cases on your plan'}
            </T>
            <T size={13.5} color={colors.muted}>
              Your existing active and completed cases remain accessible in the other tabs.
            </T>
            <Button title={!a?.membership?.active ? 'Renew plan' : 'Upgrade plan'} onPress={() => navigation.navigate('Plans', { renew: true })} />
          </Card>
        </Body>
      ) : list.error && items.length === 0 ? (
        <LoadError error={list.error} onRetry={list.reload} />
      ) : !list.data && items.length === 0 ? (
        <Loading />
      ) : (
        <Body gap={10} onRefresh={reloadAll}>
          {items.length === 0 ? (
            <EmptyState icon={Briefcase} title="Nothing here yet" sub="Requests assigned by our team appear under New." />
          ) : (
            items.map(c => (
              <Card key={c.id} style={{ paddingVertical: 2 }}>
                <CaseRow c={c} onPress={() => navigation.navigate('CaseDetail', { id: c.id })} />
              </Card>
            ))
          )}
          {list.error && items.length > 0 ? <Note tone="orange">{list.error}</Note> : null}
          {list.meta && page < list.meta.pages ? (
            <Button title="Load more" small variant="line" loading={list.loading} onPress={() => setPage(p => p + 1)} />
          ) : null}
        </Body>
      )}
    </View>
  );
}

const DECLINE = ['Not my practice area', 'Too many active cases', 'Conflict of interest', 'Not available this week'];

export function CaseDetail({ navigation, route }: P) {
  const { meta } = useApp();
  const a = useAdvocateMe();
  useLang();
  const id = route.params?.id;
  const { data: c, error, errorCode, reload } = useApi<Case>('/advocate/cases/' + id);
  const caseFile = useApi<CaseFilePayload>(c && c.status !== 'new' && c.status !== 'declined' ? '/advocate/cases/' + id + '/case-file' : null);
  useLive({
    'request:update': p => {
      if (p.number === id) {
        reload();
        caseFile.reload();
      }
    },
    reconnect: () => {
      reload();
      caseFile.reload();
    },
  });
  const [declining, setDeclining] = useState(false);
  const [metaModal, setMetaModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const act = async (path: string, body?: any) => {
    setBusy(true);
    try {
      await api('/advocate/cases/' + id + path, { method: 'POST', body: body ?? {} });
      setDeclining(false);
      reload();
      if (path === '/accept') setMetaModal(true);
    } catch (e) {
      toast.error(tr('Could not update'), errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (errorCode === 'FEATURE_NOT_INCLUDED' || errorCode === 'NO_MEMBERSHIP') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title={id} onBack={() => navigation.goBack()} />
        <Body>
          <Card style={{ gap: 10 }}>
            <T w="bold" size={15} raw>
              {!a?.membership?.active ? 'Active membership required for new cases' : `Client cases are not included in your ${a?.membership?.planName ?? 'current'} plan`}
            </T>
            <T size={13.5} color={colors.muted} raw>
              {error}
            </T>
            <Button title={!a?.membership?.active ? 'Renew membership' : 'Upgrade plan'} onPress={() => navigation.navigate('Plans', { renew: true })} />
          </Card>
        </Body>
      </View>
    );
  }
  if (error)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title={id} onBack={() => navigation.goBack()} />
        <LoadError error={error} onRetry={reload} />
      </View>
    );
  if (!c)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title={id} onBack={() => navigation.goBack()} />
        <Loading />
      </View>
    );
  const st = CASE_STATUS[c.status] ?? { label: c.status, tone: 'neutral' as const };
  const cat = categoryOf(c.category, meta);
  const rates = {
    commission: meta?.categories.find(x => x.key === c.category)?.commission ?? meta?.rates.commission ?? 0.2,
    gst: meta?.rates.gst ?? 0.18,
  };
  const est = c.quote ? advocatePayout(c.quote.fee, rates) : null;
  const doneTo = ({ new: 0, accepted: 1, quoted: 2, paid: 3, done: 4, disputed: 3, completed: 5 } as Record<string, number>)[c.status] ?? 0;
  const step = (i: number) => (i <= doneTo ? 'done' : i === doneTo + 1 ? 'now' : 'todo') as 'done' | 'now' | 'todo';
  const chat = () => navigation.navigate('Chat', { id: c.id, side: 'advocate' });
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title={cat.name} sub={c.id} onBack={() => navigation.goBack()} right={<Pill label={st.label} tone={st.tone} />} />
      <Body>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <ClientIcon size={44} />
          <View style={{ flex: 1 }}>
            <T w="bold" size={15} raw>
              {c.clientName}
            </T>
            <T size={12} w="medium" color={colors.muted} raw>
              {c.district + ' · ' + tr('prefers') + ' ' + c.lang}
            </T>
          </View>
        </Card>
        <Card style={{ gap: 8 }}>
          <T w="bold" size={15} raw>
            {c.title}
          </T>
          <T size={13.5} color={colors.text2} lh={20} raw>
            {c.issue}
          </T>
          <T size={12} color={colors.muted} raw>
            {tr('Assigned') + ' ' + ago(ts(c.assignedAt))}
          </T>
          {c.docs.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
              {c.docs.map(d => (
                <SecureImage key={d.id} path={'/advocate/cases/' + c.id + '/attachments/' + d.id} fallback="image" previewable style={{ width: 64, height: 64, borderRadius: 10 }} />
              ))}
            </ScrollView>
          ) : null}
        </Card>

        {c.status !== 'declined' && c.status !== 'refunded' ? (
          <Card>
            <Timeline
              steps={[
                { title: 'Assigned to you', state: step(0) },
                { title: 'Accepted', state: step(1) },
                { title: 'Quote sent', sub: c.quote ? inr(c.quote.fee) : undefined, state: step(2) },
                { title: 'Client paid', sub: c.status === 'quoted' ? tr('Waiting for the client') : undefined, state: step(3) },
                { title: c.status === 'disputed' ? 'Disputed' : 'Work done', sub: c.status === 'done' ? tr('Waiting for the client to confirm') : c.status === 'disputed' ? tr('Our team is reviewing') : undefined, state: step(4) },
                { title: 'Paid to wallet', state: step(5) },
              ]}
            />
          </Card>
        ) : c.status === 'declined' ? (
          <Note tone="neutral">{tr('You declined this request') + (c.declineReason ? ': ' + c.declineReason : '') + '. ' + tr('It went back to the admin queue.')}</Note>
        ) : (
          <Note tone="neutral">Our team refunded the client for this case.</Note>
        )}

        {c.status !== 'new' && c.status !== 'declined' ? (
          <CaseFileCard
            caseFile={caseFile.data}
            loading={caseFile.loading}
            error={caseFile.error}
            onRetry={caseFile.reload}
            fileBasePath={'/advocate/cases/' + c.id + '/case-file'}
            postPath={'/advocate/cases/' + c.id + '/case-file'}
            metaPath={'/advocate/cases/' + c.id + '/case-meta'}
            canAdd={['accepted', 'quoted', 'paid', 'done', 'disputed'].includes(c.status)}
            stageOptions={meta?.caseStages}
            onUpdated={() => {
              caseFile.reload();
              reload();
            }}
          />
        ) : null}
        <EditCaseMetaModal
          visible={metaModal}
          caseId={c.id}
          meta={caseFile.data?.caseMeta}
          metaPath={'/advocate/cases/' + c.id + '/case-meta'}
          title="Enter case details"
          onClose={() => setMetaModal(false)}
          onSaved={() => {
            setMetaModal(false);
            caseFile.reload();
            reload();
          }}
        />

        {c.payout || est ? (
          <Card style={{ gap: 9 }}>
            <T w="bold" size={14}>
              Your payout
            </T>
            {c.payout ? (
              <>
                <BillRow label="Fee quoted" value={inr(c.payout.net + c.payout.commission + c.payout.gstOnCommission)} />
                <BillRow label={tr('Platform commission') + ' (' + c.payout.commissionPercent + '%)'} value={'−' + inr(c.payout.commission)} raw />
                <BillRow label={tr('GST on commission') + ' (' + c.payout.gstPercent + '%)'} value={'−' + inr(c.payout.gstOnCommission)} raw />
                <Divider />
                <BillRow label={c.status === 'completed' ? 'Credited to wallet' : 'You will receive'} value={inr(c.payout.net)} strong />
              </>
            ) : est ? (
              <>
                <BillRow label="Fee quoted" value={inr(est.base)} />
                <BillRow label={tr('Platform commission') + ' (' + Math.round(rates.commission * 10000) / 100 + '%)'} value={'−' + inr(est.commission)} raw />
                <BillRow label={tr('GST on commission') + ' (' + Math.round(rates.gst * 10000) / 100 + '%)'} value={'−' + inr(est.gstOnCommission)} raw />
                <Divider />
                <BillRow label="You will receive (estimate)" value={inr(est.net)} strong />
              </>
            ) : null}
          </Card>
        ) : null}

        {declining ? (
          <Card style={{ gap: 10 }}>
            <T w="bold" size={14}>
              Why are you declining?
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(meta?.declineReasons?.length ? meta.declineReasons : DECLINE).map(r => (
                <Chip
                  key={r}
                  label={r}
                  disabled={busy}
                  onPress={() => act('/decline', { reason: r })}
                />
              ))}
            </View>
          </Card>
        ) : null}
        {['accepted', 'quoted', 'paid'].includes(c.status) ? (
          <Tap onPress={() => navigation.navigate('CaseTransfers', { role: 'advocate', source: c.id })} hitSlop={8}>
            <T w="semibold" size={12.5} color={colors.muted} center>
              Unable to continue? Request case transfer
            </T>
          </Tap>
        ) : null}
      </Body>
      <BottomBar>
        {c.status === 'new' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Accept request" style={{ flex: 1 }} loading={busy} onPress={() => act('/accept')} />
            <Button title="Decline" variant="line" disabled={busy} onPress={() => setDeclining(!declining)} />
          </View>
        ) : c.status === 'accepted' || c.status === 'quoted' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title={c.status === 'quoted' ? 'Send new quote' : 'Send quote'} style={{ flex: 1 }} onPress={() => navigation.navigate('SendQuote', { id: c.id })} />
            <Button title="Chat" variant="line" icon={MessageCircle} onPress={chat} />
          </View>
        ) : c.status === 'paid' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              title="Mark work as done"
              style={{ flex: 1 }}
              loading={busy}
              onPress={() =>
                confirm({ title: tr('Mark as done?'), body: tr('The client will be asked to confirm. Payment is released after they confirm.'), ok: tr('Mark as done') }).then(yes => {
                  if (yes) act('/done');
                })
              }
            />
            <Button title="Chat" variant="line" icon={MessageCircle} onPress={chat} />
          </View>
        ) : c.status !== 'declined' ? (
          <Button title="Open chat" variant="ink" icon={MessageCircle} onPress={chat} />
        ) : (
          <Button title="Back to cases" variant="line" onPress={() => navigation.goBack()} />
        )}
      </BottomBar>
    </View>
  );
}

export function SendQuote({ navigation, route }: P) {
  const { meta } = useApp();
  const a = useAdvocateMe();
  const id = route.params?.id;
  const { data: c, error, errorCode, reload } = useApi<Case>('/advocate/cases/' + id);
  const [fee, setFee] = useState('');
  const [scope, setScope] = useState('');
  const initQuote = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (c?.quote && !initQuote.current) {
      initQuote.current = true;
      setFee(String(c.quote.fee));
      setScope(c.quote.scope);
    }
  }, [c?.quote]);
  if (errorCode === 'FEATURE_NOT_INCLUDED' || errorCode === 'NO_MEMBERSHIP')
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title="Send a fee quote" sub={id} onBack={() => navigation.goBack()} />
        <Body>
          <Card style={{ gap: 10 }}>
            <T w="bold" size={15} raw>
              {!a?.membership?.active ? 'Active membership required for new cases' : `Client cases are not included in your ${a?.membership?.planName ?? 'current'} plan`}
            </T>
            <T size={13.5} color={colors.muted} raw>
              {error}
            </T>
            <Button title={!a?.membership?.active ? 'Renew membership' : 'Upgrade plan'} onPress={() => navigation.navigate('Plans', { renew: true })} />
          </Card>
        </Body>
      </View>
    );
  if (error)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title="Send a fee quote" sub={id} onBack={() => navigation.goBack()} />
        <LoadError error={error} onRetry={reload} />
      </View>
    );
  if (!c)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title="Send a fee quote" sub={id} onBack={() => navigation.goBack()} />
        <Loading />
      </View>
    );
  if (!['accepted', 'quoted'].includes(c.status))
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <AppBar title="Send a fee quote" sub={id} onBack={() => navigation.goBack()} />
        <Body>
          <Note tone="neutral">A quote can only be sent after accepting and before the client pays.</Note>
          <Button title="Back" variant="line" onPress={() => navigation.goBack()} />
        </Body>
      </View>
    );
  const n = Number(fee) || 0;
  const rates = {
    commission: (c && meta?.categories.find(x => x.key === c.category)?.commission) ?? meta?.rates.commission ?? 0.2,
    gst: meta?.rates.gst ?? 0.18,
  };
  const pay = advocatePayout(n, rates);
  const send = async () => {
    setBusy(true);
    try {
      await api('/advocate/cases/' + id + '/quote', { method: 'POST', body: { fee: n, scope: scope.trim() } });
      navigation.replace('Chat', { id, side: 'advocate' });
    } catch (e) {
      setBusy(false);
      toast.error(tr('Quote not sent'), errText(e));
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Send a fee quote" sub={id + (c ? ' · ' + c.clientName : '')} onBack={() => navigation.goBack()} />
      <Body>
        <Field label="Your fee (₹)" value={fee} onChangeText={t => setFee(t.replace(/\D/g, '').slice(0, 7))} keyboardType="number-pad" prefix="₹" big placeholder="e.g. 5000" />
        <Field label="What this fee covers" value={scope} onChangeText={setScope} multiline maxLength={600} placeholder="e.g. Drafting and filing the petition, 2 court appearances" />
        <Card style={{ gap: 9 }}>
          <T w="bold" size={14}>
            What you will receive
          </T>
          <BillRow label="Client pays (before GST)" value={inr(pay.base)} />
          <BillRow label={tr('Platform commission') + ' (' + Math.round(rates.commission * 10000) / 100 + '%)'} value={'−' + inr(pay.commission)} raw />
          <BillRow label={tr('GST on commission') + ' (' + Math.round(rates.gst * 10000) / 100 + '%)'} value={'−' + inr(pay.gstOnCommission)} raw />
          <Divider />
          <BillRow label="You receive" value={inr(pay.net)} strong />
        </Card>
        <Note tone="neutral">The quote is valid for {String(meta?.quoteValidityDays ?? 7)} days. Exact commission and GST are fixed when the client pays.</Note>
      </Body>
      <BottomBar>
        <Button title="Send quote in chat" disabled={n < 100 || scope.trim().length < 10} loading={busy} onPress={send} />
      </BottomBar>
    </View>
  );
}

/* ---------- wallet ---------- */

export function AdvWallet({ navigation }: P) {
  useLang();
  const [f, setF] = useState<'all' | 'earn' | 'hold' | 'withdraw' | 'adjustment'>('all');
  const [page, setPage] = useState(1);
  const [txItems, setTxItems] = useState<WalletView['tx']>([]);
  const qType = f === 'earn' || f === 'hold' || f === 'withdraw' || f === 'adjustment' ? f : 'all';
  const w = useApi<WalletView>('/advocate/wallet?limit=25&page=' + page + '&type=' + qType, { keepPrevious: true });
  useEffect(() => {
    if (!w.data?.tx) return;
    setTxItems(prev => (page === 1 ? w.data!.tx : [...prev, ...w.data!.tx.filter(x => !prev.some(p => p.id === x.id))]));
  }, [w.data, page]);
  const reloadAll = () => {
    if (page === 1) w.reload();
    else setPage(1);
  };
  const [open, setOpen] = useState<string | null>(null);
  const switchFilter = (k: 'all' | 'earn' | 'hold' | 'withdraw' | 'adjustment') => {
    if (k === f) return;
    setF(k);
    setPage(1);
    setTxItems([]);
    setOpen(null);
  };
  // Withdrawal paid / returned and admin adjustments arrive as a wallet notification.
  useLive({ 'request:update': reloadAll, notification: n => n?.link?.kind === 'wallet' && reloadAll(), reconnect: reloadAll });
  const acct = w.data?.account;
  const dest = acct ? acct.upi || '••' + acct.accountLast4 : '';
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Wallet" right={<Tap onPress={() => navigation.navigate('Bank')} hitSlop={10} style={{ paddingHorizontal: 8, minHeight: 44, justifyContent: 'center' }}><T w="semibold" size={13} color={colors.goldText}>Bank & UPI</T></Tap>} />
      {w.error && !w.data ? (
        <LoadError error={w.error} onRetry={w.reload} />
      ) : !w.data ? (
        <Loading />
      ) : (
        <Body onRefresh={reloadAll}>
          <View style={{ backgroundColor: colors.ink, borderRadius: 18, padding: 18, gap: 14 }}>
            <View>
              <T size={12} w="medium" color={colors.onInkMuted}>
                Available to withdraw
              </T>
              <T w="extrabold" size={32} color={colors.white} raw>
                {inr(w.data.balance)}
              </T>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1, backgroundColor: colors.ink2, borderRadius: 10, padding: 10 }}>
                <T size={11} w="medium" color={colors.onInkMuted}>
                  On hold
                </T>
                <T w="bold" size={14} color={colors.white} raw>
                  {inr(w.data.hold)}
                </T>
                <T size={10.5} w="medium" color="#8A857A">
                  until client confirms
                </T>
              </View>
              <View style={{ flex: 1, backgroundColor: colors.ink2, borderRadius: 10, padding: 10 }}>
                <T size={11} w="medium" color={colors.onInkMuted}>
                  Lifetime earned
                </T>
                <T w="bold" size={14} color={colors.white} raw>
                  {inr(w.data.lifetime)}
                </T>
                <T size={10.5} w="medium" color="#8A857A">
                  after commission
                </T>
              </View>
            </View>
            <Button title={acct ? tr('Withdraw to') + ' ' + dest : 'Add bank to withdraw'} disabled={!!acct && w.data.balance <= 0} onPress={() => navigation.navigate(acct ? 'Withdraw' : 'Bank')} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(
              [
                ['all', 'All'],
                ['earn', 'Earnings'],
                ['hold', 'On hold'],
                ['withdraw', 'Withdrawals'],
                ['adjustment', 'Adjustments'],
              ] as const
            ).map(([k, l]) => (
              <Chip key={k} label={l} active={f === k} onPress={() => switchFilter(k)} />
            ))}
          </View>
          {(() => {
            const rows = txItems.filter(t => {
              if (f === 'all') return true;
              if (f === 'earn') return t.type === 'earn';
              // A hold row stays in the ledger after it ends; only the ones still held count here.
              if (f === 'hold') return t.type === 'hold' && (!t.status || t.status === 'On hold');
              if (f === 'adjustment') return t.type === 'adjustment';
              if (f === 'withdraw') return t.type === 'withdraw' || t.type === 'withdraw_reversal';
              return false;
            });
            const hasMore = !!(w.meta && page < w.meta.pages);
            if (!rows.length && !hasMore && !w.error) return <EmptyState title="Nothing here yet" />;
            return (
              <>
                {!rows.length && !w.error ? (
                  <EmptyState title="Nothing on this page yet" sub="Tap Load more to check older entries." />
                ) : null}
                {rows.map(t => {
                  const inc = t.amount > 0;
                  const lines = t.lines ?? [];
                  return (
                    <Card key={t.id} onPress={lines.length ? () => setOpen(open === t.id ? null : t.id) : undefined} style={{ gap: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: inc ? colors.greenSoft : colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                          {inc ? <ArrowDownLeft size={19} color={colors.green} /> : t.type === 'hold' || t.type === 'hold_release' ? <Clock size={19} color={colors.text2} /> : t.type === 'fee' ? <CreditCard size={19} color={colors.text2} /> : <ArrowUpRight size={19} color={colors.text2} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <T w="bold" size={14} raw>
                            {t.title}
                          </T>
                          <T size={12} color={colors.muted} raw>
                            {(t.sub ? t.sub + ' · ' : '') + dateShort(ts(t.at))}
                          </T>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <T w="extrabold" size={15} color={inc ? colors.green : colors.text} raw>
                            {t.amount ? (inc ? '+' : '') + inr(t.amount) : (t.hold > 0 ? '+' : '') + inr(t.hold)}
                          </T>
                          {t.status ? (
                            <T size={11} w="semibold" color={colors.muted} raw>
                              {t.status}
                            </T>
                          ) : null}
                        </View>
                      </View>
                      {lines.length && open === t.id ? (
                        <View style={{ backgroundColor: colors.bg, borderRadius: 10, padding: 12, gap: 6 }}>
                          {lines.map(l => (
                            <BillRow key={l.k} label={l.k} value={(l.v < 0 ? '−' : '') + inr(Math.abs(l.v))} raw />
                          ))}
                        </View>
                      ) : null}
                    </Card>
                  );
                })}
                {w.error ? <Note tone="orange">{w.error}</Note> : null}
                {hasMore ? (
                  <Button title="Load more" small variant="line" loading={w.loading} onPress={() => setPage(p => p + 1)} />
                ) : null}
              </>
            );
          })()}
        </Body>
      )}
    </View>
  );
}

export function Withdraw({ navigation }: P) {
  const { meta } = useApp();
  const w = useApi<WalletView>('/advocate/wallet');
  const [amt, setAmt] = useState('');
  const init = useRef(false);
  const [busy, setBusy] = useState(false);
  const bal = w.data?.balance ?? 0;
  const minW = meta?.minWithdrawal ?? 1;
  useEffect(() => {
    if (w.data && !init.current) {
      init.current = true;
      setAmt(String(w.data.balance));
    }
  }, [w.data]);
  const n = Number(amt) || 0;
  const ok = n >= minW && n <= bal;
  const acct = w.data?.account;
  const go = async () => {
    setBusy(true);
    try {
      await api('/advocate/withdrawals', { method: 'POST', body: { amount: n } });
      toast.success(tr('Withdrawal requested'), tr('{x} will reach your account after our team approves it.', { x: inr(n) }));
      navigation.goBack();
    } catch (e) {
      setBusy(false);
      toast.error(tr('Could not withdraw'), errText(e));
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Withdraw" onBack={() => navigation.goBack()} />
      {!w.data ? (
        w.error ? <LoadError error={w.error} onRetry={w.reload} /> : <Loading />
      ) : (
        <Body>
          <Field
            label="Amount (₹)"
            value={amt}
            onChangeText={t => {
              if (t === '' || /^\d{0,7}(\.\d{0,2})?$/.test(t)) setAmt(t);
            }}
            keyboardType="decimal-pad"
            prefix="₹"
            big
            hint={tr('Available') + ': ' + inr(bal) + (meta?.minWithdrawal ? ' · ' + tr('min') + ' ' + inr(meta.minWithdrawal) : '')}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(meta?.withdrawalAmounts ?? []).filter(v => v <= bal && v >= minW).map(v => (
              <Chip key={v} label={inr(v)} raw onPress={() => setAmt(String(v))} />
            ))}
            <Chip label="All" onPress={() => setAmt(String(bal))} />
          </View>
          {acct ? (
            <Card style={{ padding: 0 }}>
              <ListRow icon={Landmark} title={acct.upi ? acct.upi : tr('Bank account') + ' ••' + acct.accountLast4} sub={acct.holder} onPress={() => navigation.navigate('Bank')} />
            </Card>
          ) : (
            <Card style={{ padding: 0 }}>
              <ListRow icon={Landmark} title="Add bank account or UPI" sub="Required before requesting a withdrawal" onPress={() => navigation.navigate('Bank')} />
            </Card>
          )}
          <Note tone="neutral">Our team approves withdrawals and transfers the money, usually within 2 working days.</Note>
        </Body>
      )}
      <BottomBar>
        <Button title={tr('Withdraw') + ' ' + inr(n)} disabled={!ok || !acct} loading={busy} onPress={go} />
      </BottomBar>
    </View>
  );
}

export function Bank({ navigation }: P) {
  const a = useAdvocateMe();
  const cur = useApi<{ holder: string; accountLast4: string; ifsc: string; upi: string } | null>('/advocate/payout-account');
  const [holder, setHolder] = useState('');
  const [account, setAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [upi, setUpi] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const b = cur.data;
    setHolder(b?.holder || a?.user.name || '');
    setIfsc(b?.ifsc ?? '');
    setUpi(b?.upi ?? '');
  }, [cur.data, a?.user.name]);
  const saved = !!cur.data?.accountLast4;
  // The account number is never sent back to the app: left empty, the saved one is kept.
  const bankOk = (account ? account.length >= 9 : saved) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
  const bankEmpty = !account && !ifsc;
  const upiOk = /^[a-z0-9.\-_]{2,256}@[a-z]{2,64}$/.test(upi);
  const ok = !cur.loading && holder.trim().length >= 2 && (bankOk || upiOk) && (bankOk || bankEmpty) && (upiOk || !upi);
  const save = async () => {
    setBusy(true);
    try {
      await api('/advocate/payout-account', { method: 'PUT', body: { holder: holder.trim(), account, ifsc, upi } });
      navigation.goBack();
    } catch (e) {
      setBusy(false);
      toast.error(tr('Could not save'), errText(e));
    }
  };
  const holderErr = holder.trim().length > 0 && holder.trim().length < 2 ? tr('Enter full account holder name') : undefined;
  const acctErr = account && account.length < 9 ? tr('Enter 9 to 18 digit account number') : undefined;
  const ifscErr = ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) ? tr('Enter valid 11-character IFSC (e.g. HDFC0001234)') : undefined;
  const upiErr = upi && !upiOk ? tr('Enter valid UPI ID (e.g. name@bank)') : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Bank and UPI" onBack={() => navigation.goBack()} />
      {cur.error && !cur.data ? (
        <LoadError error={cur.error} onRetry={cur.reload} />
      ) : cur.loading && !cur.data ? (
        <Loading />
      ) : (
        <>
          <Body>
            {cur.data?.accountLast4 ? <Note tone="neutral">{tr('Saved account ending {n}. Leave the account number empty to keep it.', { n: cur.data.accountLast4 })}</Note> : null}
            <Field label="Account holder name" value={holder} onChangeText={setHolder} maxLength={80} error={holderErr} />
            <Field label="Account number" value={account} onChangeText={t => setAccount(t.replace(/\D/g, '').slice(0, 18))} keyboardType="number-pad" error={acctErr} />
            <Field label="IFSC" value={ifsc} onChangeText={t => setIfsc(t.toUpperCase().slice(0, 11))} placeholder="e.g. HDFC0001234" error={ifscErr} />
            {account || ifsc ? (
              <Tap onPress={() => { setAccount(''); setIfsc(''); }} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
                <T size={12.5} w="semibold" color={colors.goldText}>
                  Clear bank fields (use UPI only)
                </T>
              </Tap>
            ) : null}
            <T w="bold" size={13} color={colors.muted} center>
              or
            </T>
            <Field label="UPI ID" value={upi} onChangeText={t => setUpi(t.trim().toLowerCase())} placeholder="name@bank" autoCapitalize="none" error={upiErr} />
            <Note icon={ShieldCheck}>The account must be in your name. It is stored encrypted; only the last 4 digits are ever shown.</Note>
          </Body>
          <BottomBar>
            <Button title="Save" disabled={!ok} loading={busy} onPress={save} />
          </BottomBar>
        </>
      )}
    </View>
  );
}

/* ---------- profile ---------- */

export function AdvProfile({ navigation }: P) {
  const { meta, prefs, logout } = useApp();
  const a = useAdvocateMe();
  const acct = useApi<{ accountLast4: string; upi: string } | null>('/advocate/payout-account');
  useLang();
  if (!a) return null;
  const approved = a.documents.length > 0 && a.documents.every(d => d.status === 'approved');
  const needsAttention = a.documents.some(d => d.status === 'reupload' || d.status === 'rejected');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Profile" />
      <Body>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <SecureImage path={a.hasPhoto ? '/advocate/photo' : null} style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: colors.gold }} />
          <View style={{ flex: 1 }}>
            <T w="bold" size={17} raw>
              {'Adv. ' + a.user.name}
            </T>
            <T size={12.5} color={colors.muted} raw>
              {'+91 ' + phonePretty(a.user.phone)}
            </T>
            <T size={12.5} color={colors.muted} raw>
              {a.enrolmentNumber + ' · ' + a.district}
            </T>
          </View>
        </Card>
        <Card style={{ padding: 0 }}>
          <ListRow icon={IdCard} title="Membership card" onPress={() => navigation.navigate('MembershipCard')} />
          <Divider />
          <ListRow icon={RefreshCw} title="Case transfer" sub="Refer client case or hand off active case" onPress={() => navigation.navigate('CaseTransfers', { role: 'advocate' })} />
          <Divider />
          <ListRow icon={Car} title="e-Challan" sub="Vehicles and receipts" onPress={() => navigation.navigate('Challan')} />
          <Divider />
          <ListRow icon={FileCheck2} title="ITR filing" sub="File your Income Tax Return" onPress={() => navigation.navigate('ItrFiling')} />
          <Divider />
          <ListRow icon={FileCheck} title="My documents" sub={approved ? tr('All approved') : needsAttention ? tr('Needs attention') : tr('In review')} onPress={() => navigation.navigate('AdvDocuments')} />
          <Divider />
          <ListRow icon={Briefcase} title="Practice details" sub={a.practice.map(p => categoryOf(p, meta).short).join(', ')} onPress={() => navigation.navigate('AdvPractice')} />
          <Divider />
          <ListRow icon={Landmark} title="Bank and UPI" sub={acct.data ? acct.data.upi || '••' + acct.data.accountLast4 : tr('Not added')} onPress={() => navigation.navigate('Bank')} />
          <Divider />
          <ListRow icon={CreditCard} title="My invoices" sub="Membership GST invoices" onPress={() => navigation.navigate('Invoices')} />
          <Divider />
          <ListRow icon={Tag} title="Offers & coupons" sub="Discounts for membership, e-Challan & ITR" onPress={() => navigation.navigate('Offers')} />
        </Card>
        <Card style={{ padding: 0 }}>
          <ListRow icon={Globe} title="Language" sub={LANGS.find(l => l.code === prefs.lang)?.native} onPress={() => navigation.navigate('Language', { change: true })} />
          <Divider />
          <ListRow icon={CircleHelp} title="Help desk" sub="Talk to the Vakeelbhai team" onPress={() => navigation.navigate('Help')} />
          <Divider />
          <ListRow icon={SettingsIcon} title="Settings" onPress={() => navigation.navigate('Settings')} />
          <Divider />
          <ListRow
            icon={LogOut}
            title="Log out"
            danger
            onPress={() =>
              confirm({ title: tr('Log out?'), body: tr('You can log in again with your mobile number.'), ok: tr('Log out'), destructive: true }).then(async yes => {
                if (!yes) return;
                await logout();
              })
            }
          />
        </Card>
        <T size={12} color={colors.faint} center raw>
          {'Vakeelbhai ' + APP_VERSION}
        </T>
      </Body>
    </View>
  );
}

const ADV_DOC_PILL: Record<string, { label: string; tone: 'green' | 'orange' | 'red' | 'neutral' }> = {
  approved: { label: 'Approved', tone: 'green' },
  reupload: { label: 'Retake', tone: 'orange' },
  rejected: { label: 'Rejected', tone: 'red' },
  uploaded: { label: 'In review', tone: 'neutral' },
  missing: { label: 'Missing', tone: 'neutral' },
};

export function AdvDocuments({ navigation }: P) {
  const a = useAdvocateMe();
  if (!a) return null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="My documents" onBack={() => navigation.goBack()} />
      <Body gap={10}>
        {DOC_STEPS.map(d => {
          const doc = a.documents.find(x => x.key === d.key);
          const pill = ADV_DOC_PILL[doc?.status ?? 'missing'] ?? ADV_DOC_PILL.uploaded;
          return (
            <Card key={d.key} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <SecureImage path={doc && doc.status !== 'missing' ? docPath(d.key) : null} version={doc?.version} fallback="image" previewable style={{ width: 64, height: 64, borderRadius: 10 }} />
              <View style={{ flex: 1, gap: 6 }}>
                <T w="semibold" size={14}>
                  {d.title}
                </T>
                <Pill label={pill.label} tone={pill.tone} dot={false} />
              </View>
            </Card>
          );
        })}
        <Note icon={ShieldCheck}>To change an approved document, contact support. A change sends your profile for review again.</Note>
      </Body>
    </View>
  );
}

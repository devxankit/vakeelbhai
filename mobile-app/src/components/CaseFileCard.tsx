import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Calendar, Camera, Image as ImageIcon, Pencil, Plus, Scale, Upload, X } from 'lucide-react-native';
import T from './T';
import { Button, Card, Chip, Divider, Field, IconBtn, Note, Pill, Tap } from './ui';
import { SecureImage } from './data';
import { choose, toast } from './feedback';
import { colors } from '../theme';
import { api, errText, photoForm } from '../api/client';
import { choosePhoto, takePhoto } from '../utils/media';
import { dateShort, time } from '../utils/format';
import { tr } from '../i18n';

export type CaseMeta = {
  partyName?: string;
  courtName: string;
  caseNumber: string;
  prevHearingAt?: string | null;
  nextHearingAt: string | null;
  caseStatus?: string;
  lastUpdateAt: string | null;
  updateCount: number;
};

export type CaseFileEntry = {
  id: string;
  authorRole: 'advocate' | 'admin';
  authorName: string;
  stage: string;
  eventDate: string;
  summary: string;
  nextHearingAt: string | null;
  courtName: string;
  caseNumber: string;
  hasFile: boolean;
  createdAt: string;
};

export type CaseMilestone = {
  key: string;
  title: string;
  at: string;
  note: string | null;
};

export type CaseFilePayload = {
  id: string;
  status: string;
  caseMeta: CaseMeta;
  entries: CaseFileEntry[];
  milestones: CaseMilestone[];
};

const DEFAULT_STAGES = [
  'Hearing attended',
  'Filing / Drafting',
  'Arguments',
  'Evidence / Documents',
  'Order / Judgment',
  'Other update',
];

const STAGE_TONE: Record<string, any> = {
  'Hearing attended': 'blue',
  'Filing / Drafting': 'gold',
  Arguments: 'blue',
  'Evidence / Documents': 'neutral',
  'Order / Judgment': 'green',
  'Admin note': 'orange',
  'Other update': 'neutral',
};

const CASE_DIARY_STATUSES = [
  'Notice',
  'Appearance',
  'Filing / Drafting',
  'Evidence',
  'Arguments',
  'Order / Judgment',
  'Disposed',
];

const ts = (d?: string | null) => (d ? new Date(d).getTime() : 0);
const fmtDate = (d?: string | null) => (d ? dateShort(ts(d)) : '—');
const fmtDateTime = (d?: string | null) => (d ? dateShort(ts(d)) + ', ' + time(ts(d)) : '—');
const todayYmd = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const toYmd = (d?: string | null) => {
  if (!d) return '';
  const x = new Date(new Date(d).getTime() + 19800000);
  return Number.isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10);
};

export function CaseFileCard({
  caseFile,
  loading,
  error,
  onRetry,
  fileBasePath,
  postPath,
  metaPath,
  canAdd = false,
  stageOptions,
  onUpdated,
}: {
  caseFile: CaseFilePayload | null;
  loading: boolean;
  error?: string;
  onRetry?: () => void;
  fileBasePath: string;
  postPath?: string;
  metaPath?: string;
  canAdd?: boolean;
  stageOptions?: string[];
  onUpdated?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<'updates' | 'full'>('updates');
  const [open, setOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);

  const stages = (stageOptions?.length ? stageOptions : DEFAULT_STAGES).filter(s => s !== 'Admin note');
  const [stage, setStage] = useState(stages[0]);
  const [eventDate, setEventDate] = useState(todayYmd);
  const [nextHearingAt, setNextHearingAt] = useState('');
  const [summary, setSummary] = useState('');
  const [courtName, setCourtName] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [photoUri, setPhotoUri] = useState('');
  const [busy, setBusy] = useState(false);

  const openModal = () => {
    setStage(stages[0]);
    setEventDate(todayYmd());
    setNextHearingAt('');
    setSummary('');
    setCourtName(caseFile?.caseMeta?.courtName ?? '');
    setCaseNumber(caseFile?.caseMeta?.caseNumber ?? '');
    setPhotoUri('');
    setOpen(true);
  };

  const pickPhoto = () => {
    choose({
      title: tr('Attach order / document'),
      body: tr('Photograph a paper or pick an image'),
      options: [
        { key: 'camera', label: tr('Camera'), icon: Camera },
        { key: 'gallery', label: tr('Gallery'), icon: ImageIcon },
      ],
    }).then(async pick => {
      if (!pick) return;
      const uri = pick === 'camera' ? await takePhoto() : await choosePhoto();
      if (uri) setPhotoUri(uri);
    });
  };

  const submit = async () => {
    if (!postPath || busy || summary.trim().length < 3) return;
    if (eventDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate.trim())) {
      return toast.error(tr('Invalid date'), tr('Use YYYY-MM-DD format for hearing date'));
    }
    if (nextHearingAt.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(nextHearingAt.trim())) {
      return toast.error(tr('Invalid date'), tr('Use YYYY-MM-DD format for next hearing date'));
    }
    setBusy(true);
    try {
      if (photoUri) {
        const form = photoForm(photoUri);
        form.append('stage', stage);
        if (eventDate.trim()) form.append('eventDate', eventDate.trim());
        form.append('summary', summary.trim());
        if (nextHearingAt.trim()) form.append('nextHearingAt', nextHearingAt.trim());
        if (courtName.trim()) form.append('courtName', courtName.trim());
        if (caseNumber.trim()) form.append('caseNumber', caseNumber.trim());
        await api(postPath, { method: 'POST', form });
      } else {
        await api(postPath, {
          method: 'POST',
          body: {
            stage,
            eventDate: eventDate.trim() || undefined,
            summary: summary.trim(),
            nextHearingAt: nextHearingAt.trim() || undefined,
            ...(courtName.trim() ? { courtName: courtName.trim() } : {}),
            ...(caseNumber.trim() ? { caseNumber: caseNumber.trim() } : {}),
          },
        });
      }
      setOpen(false);
      toast.success(tr('Saved'), tr('Case file updated'));
      onUpdated?.();
    } catch (e) {
      toast.error(tr('Could not save'), errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !caseFile) {
    return (
      <Card style={{ gap: 6 }}>
        <T w="bold" size={14}>
          Case file & hearing history
        </T>
        <T size={12.5} color={colors.muted}>
          Loading case history…
        </T>
      </Card>
    );
  }

  if (error && !caseFile) {
    return (
      <Card style={{ gap: 8 }}>
        <T w="bold" size={14}>
          Could not load case file
        </T>
        <T size={12.5} color={colors.muted} raw>
          {error}
        </T>
        {onRetry ? <Button title="Try again" small variant="line" onPress={onRetry} /> : null}
      </Card>
    );
  }

  const cm = caseFile?.caseMeta;
  const entries = caseFile?.entries ?? [];
  const milestones = caseFile?.milestones ?? [];
  const isClosed = ['completed', 'refunded', 'cancelled'].includes(caseFile?.status ?? '');
  const allowAdd = !isClosed && canAdd && !!postPath;
  const allowEditMeta = !isClosed && !!metaPath;
  const merged = [
    ...milestones.map((m, idx) => ({ id: 'm-' + idx + '-' + m.key, kind: 'milestone' as const, sortAt: ts(m.at), m })),
    ...entries.map(e => ({ id: 'e-' + e.id, kind: 'entry' as const, sortAt: ts(e.eventDate || e.createdAt), e })),
  ].sort((a, b) => b.sortAt - a.sortAt);

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <Scale size={16} color={colors.goldText} />
          <T w="bold" size={14.5}>
            Case file & hearing history
          </T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {allowEditMeta ? <Button title="Edit" icon={Pencil} small variant="line" onPress={() => setMetaOpen(true)} /> : null}
          {allowAdd ? <Button title="Add update" icon={Plus} small onPress={openModal} /> : null}
        </View>
      </View>

      {cm && (cm.partyName || cm.courtName || cm.caseNumber || cm.prevHearingAt || cm.nextHearingAt || cm.caseStatus) ? (
        <View style={{ backgroundColor: colors.bg, borderRadius: 10, padding: 10, gap: 6, borderWidth: 1, borderColor: colors.lineSoft }}>
          {cm.partyName ? (
            <T size={12.5} w="semibold" raw>
              {tr('Party') + ': ' + cm.partyName}
            </T>
          ) : null}
          {cm.caseNumber ? (
            <T size={12.5} w="semibold" raw>
              {tr('Case no.') + ': ' + cm.caseNumber}
            </T>
          ) : null}
          {cm.courtName ? (
            <T size={12.5} color={colors.text2} raw>
              {tr('Court') + ': ' + cm.courtName}
            </T>
          ) : null}
          {cm.prevHearingAt ? (
            <T size={12.5} color={colors.text2} raw>
              {tr('Previous date') + ': ' + fmtDate(cm.prevHearingAt)}
            </T>
          ) : null}
          {cm.nextHearingAt ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Calendar size={14} color={colors.goldText} />
              <T size={13} w="bold" color={colors.goldText} raw>
                {tr('Next date') + ': ' + fmtDate(cm.nextHearingAt)}
              </T>
            </View>
          ) : null}
          {cm.caseStatus ? (
            <T size={12.5} w="semibold" color={colors.text2} raw>
              {tr('Status') + ': ' + cm.caseStatus}
            </T>
          ) : null}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label={tr('Updates ({n})', { n: entries.length })} active={tab === 'updates'} onPress={() => setTab('updates')} />
        <Chip label={tr('Full history ({n})', { n: merged.length })} active={tab === 'full'} onPress={() => setTab('full')} />
      </View>

      {tab === 'updates' ? (
        entries.length === 0 ? (
          <T size={13} color={colors.muted} lh={19}>
            {allowAdd
              ? 'No hearing or progress updates yet. Tap "Add update" after every hearing or court filing.'
              : isClosed
                ? 'This case is closed. No hearing or progress updates were logged.'
                : 'No hearing or progress updates yet. Updates posted by your advocate appear here.'}
          </T>
        ) : (
          <View style={{ gap: 10 }}>
            {entries.map(e => (
              <CaseEntryTile key={e.id} e={e} fileBasePath={fileBasePath} />
            ))}
          </View>
        )
      ) : (
        <View style={{ gap: 8 }}>
          {merged.map(item =>
            item.kind === 'milestone' ? (
              <View key={item.id} style={{ borderWidth: 1, borderColor: colors.lineSoft, borderRadius: 10, padding: 10, gap: 3 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <T w="semibold" size={13} style={{ flex: 1 }} raw>
                    {item.m.title}
                  </T>
                  <T size={11} color={colors.muted} raw>
                    {fmtDateTime(item.m.at)}
                  </T>
                </View>
                {item.m.note ? (
                  <T size={12} color={colors.text2} raw>
                    {item.m.note}
                  </T>
                ) : null}
              </View>
            ) : (
              <CaseEntryTile key={item.id} e={item.e} fileBasePath={fileBasePath} />
            ),
          )}
        </View>
      )}

      <Modal
        visible={open}
        animationType="slide"
        onRequestClose={() => {
          if (!busy) setOpen(false);
        }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <IconBtn icon={X} label="Close" onPress={() => !busy && setOpen(false)} />
            <T w="bold" size={16} style={{ flex: 1, marginLeft: 4 }}>
              Add hearing / progress update
            </T>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
            <T size={13} w="semibold" color={colors.text2}>
              Stage / update type
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {stages.map(s => (
                <Chip key={s} label={s} active={stage === s} onPress={() => setStage(s)} />
              ))}
            </View>
            <Field label="Hearing / update date (YYYY-MM-DD)" value={eventDate} onChangeText={setEventDate} placeholder="YYYY-MM-DD" maxLength={10} />
            <Field label="Next hearing date (optional, YYYY-MM-DD)" value={nextHearingAt} onChangeText={setNextHearingAt} placeholder="YYYY-MM-DD" maxLength={10} />
            <Field
              label="What happened?"
              value={summary}
              onChangeText={setSummary}
              multiline
              maxLength={2000}
              placeholder="Summarize what happened in court or this milestone"
            />
            <Field label="Court / forum (optional)" value={courtName} onChangeText={setCourtName} maxLength={120} placeholder="e.g. District Court Indore" />
            <Field label="Case / CNR number (optional)" value={caseNumber} onChangeText={setCaseNumber} maxLength={60} placeholder="e.g. CR/142/2026" />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.lineStrong, borderRadius: 12, padding: 12 }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <T size={13} w="semibold">
                  Order / filing photo (optional)
                </T>
                <T size={11.5} color={colors.muted} raw>
                  {photoUri ? tr('Photo attached') : tr('JPG, PNG or WebP')}
                </T>
              </View>
              <Button title={photoUri ? 'Change' : 'Attach'} icon={Upload} small variant="line" onPress={pickPhoto} />
            </View>
            {photoUri ? (
              <Tap onPress={() => setPhotoUri('')}>
                <T size={12} color={colors.red}>
                  Remove attached photo
                </T>
              </Tap>
            ) : null}
            <Note tone="neutral">Both your client and Vakeel Bhai admin team see this update immediately.</Note>
            <Button title="Save update to case file" loading={busy} disabled={summary.trim().length < 3} onPress={submit} />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
      {metaPath ? (
        <EditCaseMetaModal
          visible={metaOpen}
          caseId={caseFile?.id}
          meta={cm}
          metaPath={metaPath}
          onClose={() => setMetaOpen(false)}
          onSaved={() => {
            setMetaOpen(false);
            onUpdated?.();
          }}
        />
      ) : null}
    </Card>
  );
}

export function EditCaseMetaModal({
  visible,
  caseId,
  meta,
  metaPath,
  title = 'Case details',
  onClose,
  onSaved,
}: {
  visible: boolean;
  caseId?: string;
  meta?: CaseMeta | null;
  metaPath: string;
  title?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [partyName, setPartyName] = useState(meta?.partyName ?? '');
  const [caseNumber, setCaseNumber] = useState(meta?.caseNumber ?? '');
  const [courtName, setCourtName] = useState(meta?.courtName ?? '');
  const [prevHearingAt, setPrevHearingAt] = useState(() => toYmd(meta?.prevHearingAt));
  const [nextHearingAt, setNextHearingAt] = useState(() => toYmd(meta?.nextHearingAt));
  const [caseStatus, setCaseStatus] = useState(meta?.caseStatus ?? '');
  const [busy, setBusy] = useState(false);

  const wasOpen = React.useRef(false);
  React.useEffect(() => {
    if (visible && !wasOpen.current) {
      setPartyName(meta?.partyName ?? '');
      setCaseNumber(meta?.caseNumber ?? '');
      setCourtName(meta?.courtName ?? '');
      setPrevHearingAt(toYmd(meta?.prevHearingAt));
      setNextHearingAt(toYmd(meta?.nextHearingAt));
      setCaseStatus(meta?.caseStatus ?? '');
    }
    wasOpen.current = visible;
  }, [visible, meta]);

  const save = async () => {
    if (busy) return;
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    if (prevHearingAt.trim() && !dateRe.test(prevHearingAt.trim())) {
      toast.error(tr('Invalid date'), tr('Enter previous date as YYYY-MM-DD.'));
      return;
    }
    if (nextHearingAt.trim() && !dateRe.test(nextHearingAt.trim())) {
      toast.error(tr('Invalid date'), tr('Enter next date as YYYY-MM-DD.'));
      return;
    }
    setBusy(true);
    try {
      await api(metaPath, {
        method: 'PATCH',
        body: {
          partyName: partyName.trim(),
          caseNumber: caseNumber.trim(),
          courtName: courtName.trim(),
          prevHearingAt: prevHearingAt.trim() || null,
          nextHearingAt: nextHearingAt.trim() || null,
          caseStatus: caseStatus.trim(),
        },
      });
      toast.success(tr('Case details saved'));
      onSaved();
    } catch (e) {
      toast.error(tr('Could not save'), errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose();
      }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
          <IconBtn icon={X} label="Close" onPress={() => !busy && onClose()} />
          <T w="bold" size={16} style={{ flex: 1, marginLeft: 4 }}>
            {title}
          </T>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
          {caseId ? (
            <View style={{ backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: colors.lineSoft, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <T size={12.5} w="semibold" color={colors.muted}>
                Unique Case ID
              </T>
              <T size={14} w="extrabold" raw>
                {caseId}
              </T>
            </View>
          ) : null}
          <Field label="Party name" value={partyName} onChangeText={setPartyName} placeholder="e.g. Rakesh Kumar vs. State" maxLength={140} />
          <Field label="Case / CNR number" value={caseNumber} onChangeText={setCaseNumber} placeholder="e.g. MCRC/1024/2026" maxLength={60} />
          <Field label="Court / forum (optional)" value={courtName} onChangeText={setCourtName} placeholder="e.g. Indore District Court" maxLength={120} />
          <Field label="Previous date (YYYY-MM-DD)" value={prevHearingAt} onChangeText={setPrevHearingAt} placeholder="YYYY-MM-DD" maxLength={10} />
          <Field label="Next date (YYYY-MM-DD)" value={nextHearingAt} onChangeText={setNextHearingAt} placeholder="YYYY-MM-DD" maxLength={10} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -6 }}>
            {[
              { label: 'Today', days: 0 },
              { label: '+7 days', days: 7 },
              { label: '+14 days', days: 14 },
              { label: '+1 month', days: 30 },
            ].map(opt => {
              const target = new Date(Date.now() + 19800000 + opt.days * 86400000).toISOString().slice(0, 10);
              return <Chip key={opt.label} label={opt.label} active={nextHearingAt === target} onPress={() => setNextHearingAt(target)} />;
            })}
          </View>
          <T size={13} w="semibold" color={colors.text2}>
            Court status
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {CASE_DIARY_STATUSES.map(s => (
              <Chip key={s} label={s} active={caseStatus === s} onPress={() => setCaseStatus(caseStatus === s ? '' : s)} />
            ))}
          </View>
          <Field label="Or custom status" value={caseStatus} onChangeText={setCaseStatus} placeholder="e.g. Bail hearing" maxLength={60} />
          <Button title="Save case details" loading={busy} onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function CaseEntryTile({ e, fileBasePath }: { e: CaseFileEntry; fileBasePath: string }) {
  return (
    <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 11, gap: 6, backgroundColor: colors.white }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <Pill label={e.stage} tone={STAGE_TONE[e.stage] ?? 'neutral'} dot={false} />
        <T size={11.5} color={colors.muted} raw>
          {fmtDate(e.eventDate)}
        </T>
      </View>
      <T size={12} w="semibold" color={colors.muted} raw>
        {e.authorName}
      </T>
      <T size={13.5} color={colors.text2} lh={19} raw>
        {e.summary}
      </T>
      {e.nextHearingAt ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Calendar size={13} color={colors.goldText} />
          <T size={12} w="semibold" color={colors.goldText} raw>
            {tr('Next hearing') + ': ' + fmtDate(e.nextHearingAt)}
          </T>
        </View>
      ) : null}
      {e.hasFile ? (
        <SecureImage path={fileBasePath + '/' + e.id + '/file'} fallback="image" previewable style={{ width: 84, height: 84, borderRadius: 8 }} />
      ) : null}
      <Divider />
      <T size={11} color={colors.muted} raw>
        {tr('Logged') + ' ' + fmtDateTime(e.createdAt)}
      </T>
    </View>
  );
}

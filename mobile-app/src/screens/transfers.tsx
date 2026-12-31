import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ArrowLeftRight, Camera, Image as ImageIcon, Upload, XCircle } from 'lucide-react-native';
import T from '../components/T';
import { AppBar, Body, BottomBar, Button, Card, Chip, Field, Note, Pill, Select, Tap } from '../components/ui';
import { LoadError, Loading, SecureImage } from '../components/data';
import { choose, confirm, toast } from '../components/feedback';
import { colors } from '../theme';
import { allDistricts, categoryOf, STATES } from '../data/catalog';
import { useApp } from '../store/AppStore';

const REQ_LANGS = ['Hindi', 'English', 'Marathi', 'Gujarati', 'Bengali', 'Punjabi', 'Tamil', 'Telugu', 'Kannada'] as const;
import { api, errText, photoForm } from '../api/client';
import { useApi } from '../api/hooks';
import { useLive } from '../api/live';
import { choosePhoto, takePhoto } from '../utils/media';
import { dateShort, phonePretty, time } from '../utils/format';
import { tr, useLang } from '../i18n';

type P = { navigation: any; route: any };

type TransferItem = {
  id: string;
  kind: 'external' | 'existing';
  initiatedByRole: 'advocate' | 'client';
  initiatedByName: string;
  sourceRequestNumber: string | null;
  convertedRequestNumber: string | null;
  fromAdvocateName: string | null;
  assignedAdvocateName: string | null;
  clientName: string;
  clientPhone?: string;
  clientEmail?: string;
  category: string;
  district: string;
  language: string;
  courtName: string;
  caseNumber: string;
  currentStage: string;
  summary: string;
  transferReason: string;
  docs: { id: string; at: string }[];
  status: 'pending_review' | 'approved' | 'rejected' | 'cancelled';
  adminNote: string;
  rejectionReason: string;
  createdAt: string;
};

const TRANSFER_PILL: Record<string, { label: string; tone: any }> = {
  pending_review: { label: 'Pending review', tone: 'orange' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Not approved', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

const MAX_FILES = 5;
const ts = (d?: string | null) => (d ? new Date(d).getTime() : 0);
const when = (d?: string | null) => (d ? dateShort(ts(d)) + ', ' + time(ts(d)) : '');

export function CaseTransfers({ navigation, route }: P) {
  const { meta, user, me } = useApp();
  useLang();
  const role: 'client' | 'advocate' = route.params?.role || (user?.role === 'advocate' ? 'advocate' : 'client');
  const isAdv = role === 'advocate';
  const preSource: string = route.params?.source || '';
  const apiBase = isAdv ? '/advocate/transfers' : '/client/transfers';

  const list = useApi<TransferItem[]>(apiBase);
  const cases = useApi<any[]>(isAdv ? '/advocate/cases?tab=active' : '/client/requests?tab=active');
  useLive({ 'transfer:update': list.reload, reconnect: list.reload });

  const eligibleCases = useMemo(() => {
    const allowed = isAdv ? ['accepted', 'quoted', 'paid'] : ['assigned', 'quoted', 'paid'];
    return (cases.data ?? []).filter(c => allowed.includes(c.status));
  }, [cases.data, isAdv]);

  const categories = useMemo(
    () => (meta?.categories?.length ? meta.categories : [{ key: 'criminal', name: 'Criminal' }, { key: 'civil', name: 'Civil & property' }]),
    [meta?.categories],
  );
  const districts = useMemo(() => (meta?.districts?.length ? meta.districts : allDistricts(STATES)), [meta?.districts]);

  const [kind, setKind] = useState<'external' | 'existing'>(preSource ? 'existing' : 'external');
  const [sourceNumber, setSourceNumber] = useState(preSource);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [category, setCategory] = useState(categories[0]?.key || 'criminal');
  const [district, setDistrict] = useState(() => (me?.kind === 'advocate' ? me.district : me?.city) || districts[0] || 'Indore');
  const [language, setLanguage] = useState('Hindi');
  const [courtName, setCourtName] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [currentStage, setCurrentStage] = useState('');
  const [summary, setSummary] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [uris, setUris] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (preSource) {
      setKind('existing');
      setSourceNumber(preSource);
    }
  }, [preSource]);

  const pickPhoto = () => {
    if (uris.length >= MAX_FILES) return;
    choose({
      title: tr('Attach case document'),
      body: tr('Photograph a paper or pick an image'),
      options: [
        { key: 'camera', label: tr('Camera'), icon: Camera },
        { key: 'gallery', label: tr('Gallery'), icon: ImageIcon },
      ],
    }).then(async pick => {
      if (!pick) return;
      const uri = pick === 'camera' ? await takePhoto() : await choosePhoto();
      if (uri) setUris(prev => (prev.length >= MAX_FILES ? prev : [...prev, uri]));
    });
  };

  const valid =
    transferReason.trim().length >= 5 &&
    (kind === 'existing'
      ? /^VB-\d{4,9}$/.test(sourceNumber)
      : (!isAdv ||
          (clientName.trim().length >= 2 &&
            /^[6-9]\d{9}$/.test(clientPhone) &&
            (!clientEmail.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim())))) &&
        summary.trim().length >= 15 &&
        !!category &&
        !!district);

  const submit = async () => {
    if (busy || !valid) return;
    setBusy(true);
    try {
      const body =
        kind === 'existing'
          ? {
              kind: 'existing',
              sourceRequestNumber: sourceNumber,
              currentStage: currentStage.trim(),
              transferReason: transferReason.trim(),
            }
          : {
              kind: 'external',
              ...(isAdv
                ? {
                    clientName: clientName.trim(),
                    clientPhone,
                    clientEmail: clientEmail.trim(),
                  }
                : {}),
              category,
              district,
              language,
              courtName: courtName.trim(),
              caseNumber: caseNumber.trim(),
              currentStage: currentStage.trim(),
              summary: summary.trim(),
              transferReason: transferReason.trim(),
            };

      const created: TransferItem = (await api(apiBase, { method: 'POST', body })).data;
      let failed = 0;
      for (const uri of uris) {
        try {
          await api(apiBase + '/' + created.id + '/attachments', { method: 'POST', form: photoForm(uri) });
        } catch {
          failed++;
        }
      }
      if (failed > 0) {
        toast.error(tr('Upload incomplete'), tr('{n} photo(s) failed to upload', { n: failed }));
      } else {
        toast.success(tr('Sent'), tr('Case transfer sent to admin for review'));
      }
      setUris([]);
      setClientName('');
      setClientPhone('');
      setClientEmail('');
      setCourtName('');
      setCaseNumber('');
      setCurrentStage('');
      setSummary('');
      setTransferReason('');
      if (kind === 'existing') setSourceNumber('');
      list.reload();
    } catch (e) {
      toast.error(tr('Could not send'), errText(e));
    } finally {
      setBusy(false);
    }
  };

  const cancelItem = (id: string) => {
    confirm({
      title: tr('Cancel transfer?'),
      body: tr('Withdraw this case transfer request from admin review?'),
      ok: tr('Cancel request'),
      destructive: true,
    }).then(async yes => {
      if (!yes) return;
      try {
        await api(apiBase + '/' + id + '/cancel', { method: 'POST' });
        toast.success(tr('Cancelled'), tr('Transfer request cancelled'));
        list.reload();
      } catch (e) {
        toast.error(tr('Could not cancel'), errText(e));
      }
    });
  };

  const items = list.data ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="Case transfer" onBack={() => navigation.goBack()} />
      <Body>
        <View style={{ backgroundColor: colors.goldTint, borderRadius: 14, padding: 16, gap: 6 }}>
          <T w="serif" size={20} color={colors.ink}>
            Case transfer
          </T>
          <T size={13} color="#4A3A12" lh={19}>
            {isAdv
              ? 'Send an external client case or hand off an active case to our admin team for verification and assignment.'
              : 'Transfer an ongoing outside court case to a verified Vakeel Bhai advocate, or request a change on an active case.'}
          </T>
        </View>

        {list.loading && items.length === 0 ? (
          <Loading />
        ) : list.error && items.length === 0 ? (
          <LoadError error={list.error} onRetry={list.reload} />
        ) : items.length ? (
          <View style={{ gap: 10 }}>
            <T w="bold" size={16}>
              Your case transfers
            </T>
            {items.map(t => {
              const st = TRANSFER_PILL[t.status] ?? { label: t.status, tone: 'neutral' as const };
              const cat = categoryOf(t.category, meta);
              return (
                <Card key={t.id} style={{ gap: 7 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <ArrowLeftRight size={15} color={colors.goldText} />
                      <T w="bold" size={14} raw>
                        {t.id + ' · ' + (t.kind === 'external' ? tr('External case') : t.sourceRequestNumber)}
                      </T>
                    </View>
                    <Pill label={st.label} tone={st.tone} />
                  </View>
                  <T size={12.5} color={colors.muted} raw>
                    {[cat.short, t.district, t.caseNumber, t.courtName].filter(Boolean).join(' · ')}
                  </T>
                  {isAdv && t.clientPhone ? (
                    <T size={12} color={colors.muted} raw>
                      {tr('Client') + ': ' + t.clientName + ' (+91 ' + phonePretty(t.clientPhone) + ')'}
                    </T>
                  ) : !isAdv && t.initiatedByRole === 'advocate' ? (
                    <T size={12} color={colors.muted} raw>
                      {tr('Transferred for you by Adv.') + ' ' + t.initiatedByName}
                    </T>
                  ) : null}
                  <T size={13} color={colors.text2} raw>
                    {t.transferReason}
                  </T>
                  {t.rejectionReason ? <Note tone="orange">{tr('Rejected') + ': ' + t.rejectionReason}</Note> : null}
                  {t.adminNote ? <Note tone="neutral">{t.adminNote}</Note> : null}
                  {t.docs?.length ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {t.docs.map(d => (
                        <SecureImage key={d.id} path={apiBase + '/' + t.id + '/attachments/' + d.id} fallback="image" previewable style={{ width: 56, height: 56, borderRadius: 8 }} />
                      ))}
                    </ScrollView>
                  ) : null}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 2 }}>
                    <T size={11.5} color={colors.muted} raw>
                      {when(t.createdAt)}
                    </T>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {t.status === 'approved' && t.convertedRequestNumber && (!isAdv || t.kind === 'existing') ? (
                        <Button
                          title={'Open ' + t.convertedRequestNumber}
                          small
                          variant="line"
                          onPress={() => navigation.navigate(isAdv ? 'CaseDetail' : 'RequestDetail', { id: t.convertedRequestNumber })}
                        />
                      ) : null}
                      {t.status === 'pending_review' ? (
                        <Button title="Cancel" icon={XCircle} small variant="danger" onPress={() => cancelItem(t.id)} />
                      ) : null}
                    </View>
                  </View>
                </Card>
              );
            })}
          </View>
        ) : null}

        <T w="bold" size={16}>
          {isAdv ? 'Submit a case for transfer' : 'Request a case transfer'}
        </T>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label={isAdv ? 'New / external client case' : 'Ongoing outside court case'} active={kind === 'external'} onPress={() => setKind('external')} />
          <Chip label={isAdv ? 'Active Vakeel Bhai case' : 'Switch advocate on active case'} active={kind === 'existing'} onPress={() => setKind('existing')} />
        </View>

        {kind === 'existing' ? (
          eligibleCases.length === 0 ? (
            <Note tone="neutral">No active accepted, quoted or paid cases eligible for transfer right now.</Note>
          ) : (
            <>
              <Select
                label="Select active case"
                value={(() => {
                  const sel = eligibleCases.find(c => c.id === sourceNumber);
                  return sel ? sel.id + ' · ' + categoryOf(sel.category, meta).short + ' (' + sel.status + ')' : '';
                })()}
                onChange={lbl => {
                  const hit = eligibleCases.find(c => c.id + ' · ' + categoryOf(c.category, meta).short + ' (' + c.status + ')' === lbl);
                  if (hit) setSourceNumber(hit.id);
                }}
                options={eligibleCases.map(c => c.id + ' · ' + categoryOf(c.category, meta).short + ' (' + c.status + ')')}
              />
              <Field label="Current stage (optional)" value={currentStage} onChangeText={setCurrentStage} maxLength={80} placeholder="e.g. Arguments / Evidence" />
            </>
          )
        ) : (
          <>
            {isAdv ? (
              <>
                <Field label="Client full name" value={clientName} onChangeText={setClientName} maxLength={80} placeholder="Client name" />
                <Field label="Client mobile number" value={clientPhone} onChangeText={t => setClientPhone(t.replace(/\D/g, ''))} keyboardType="phone-pad" maxLength={10} placeholder="10-digit mobile" />
                <Field label="Client email (optional)" value={clientEmail} onChangeText={setClientEmail} keyboardType="email-address" autoCapitalize="none" maxLength={120} />
              </>
            ) : null}
            <Select
              label="Legal category"
              value={categories.find(c => c.key === category)?.name ?? categories[0]?.name ?? ''}
              onChange={name => {
                const hit = categories.find(c => c.name === name);
                if (hit) setCategory(hit.key);
              }}
              options={categories.map(c => c.name)}
            />
            <Select label="Court district" value={district} onChange={setDistrict} options={districts} />
            <Select label="Preferred language" value={language} onChange={setLanguage} options={[...REQ_LANGS]} />
            <Field label="Court / forum (optional)" value={courtName} onChangeText={setCourtName} maxLength={120} placeholder="e.g. Indore District Court" />
            <Field label="Case / CNR number (optional)" value={caseNumber} onChangeText={setCaseNumber} maxLength={60} placeholder="e.g. CR/142/2026" />
            <Field label="Current stage (optional)" value={currentStage} onChangeText={setCurrentStage} maxLength={80} placeholder="e.g. Notice / Evidence" />
            <Field
              label="Case summary & background"
              value={summary}
              onChangeText={setSummary}
              multiline
              maxLength={1500}
              placeholder="Describe the matter, parties, and work done (min 15 characters)"
            />
          </>
        )}

        <Field
          label="Reason for transfer"
          value={transferReason}
          onChangeText={setTransferReason}
          multiline
          maxLength={500}
          placeholder={isAdv ? 'e.g. Outstation jurisdiction / conflict / workload' : 'e.g. Want another advocate for this matter'}
        />

        <Card style={{ gap: 8, borderStyle: 'dashed' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <T size={13} w="semibold">
                Case papers / orders (optional)
              </T>
              <T size={11.5} color={colors.muted} raw>
                {uris.length + ' / ' + MAX_FILES + ' attached'}
              </T>
            </View>
            <Button title="Add" icon={Upload} small variant="line" disabled={uris.length >= MAX_FILES} onPress={pickPhoto} />
          </View>
          {uris.length ? (
            <View style={{ gap: 4 }}>
              {uris.map((_, i) => (
                <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <T size={12} color={colors.text2} raw>
                    {'Document #' + (i + 1)}
                  </T>
                  <Tap onPress={() => setUris(prev => prev.filter((__, idx) => idx !== i))}>
                    <T size={12} color={colors.red}>
                      Remove
                    </T>
                  </Tap>
                </View>
              ))}
            </View>
          ) : null}
        </Card>

        <Note tone="neutral">
          {isAdv
            ? 'Admin verifies these details before onboarding the client and assigning a verified advocate. Handover only.'
            : 'Our admin team reviews your transfer request and assigns an appropriate verified advocate.'}
        </Note>
      </Body>
      <BottomBar>
        <Button title="Send to admin for review" disabled={!valid} loading={busy} onPress={submit} />
      </BottomBar>
    </View>
  );
}

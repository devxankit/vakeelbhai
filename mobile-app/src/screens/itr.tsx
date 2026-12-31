import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { toast, choose, confirm } from '../components/feedback';
import { Camera, Check, CircleCheck, Image as ImageIcon, MessageCircle, Pencil, RefreshCw, Trash2, TriangleAlert, Upload } from 'lucide-react-native';
import T from '../components/T';
import { AppBar, BillRow, Body, BottomBar, Button, Card, Chip, Divider, Field, Note, Pill, Tap, Timeline } from '../components/ui';
import { CouponBox, CouponPreviewOffer, LoadError, Loading, SecureImage, usePay } from '../components/data';
import { colors } from '../theme';
import { DocChecklistItem, DocRequirement, useApp } from '../store/AppStore';
import { CAPITAL_GAINS_LABEL, CapitalGainsType, ITR_CAPITAL_GAINS_OPTIONS, ItrEligibilityResult, evaluateItrEligibility } from '../lib/itrEligibility';
import { api, errText, photoForm } from '../api/client';
import { choosePhoto, takePhoto } from '../utils/media';
import { useApi } from '../api/hooks';
import { useLive } from '../api/live';
import { inr } from '../utils/money';
import { dateShort, time } from '../utils/format';
import { tr, useLang } from '../i18n';

type P = { navigation: any; route: any };
const ts = (d?: string | null) => (d ? new Date(d).getTime() : 0);
const when = (d?: string | null) => (d ? dateShort(ts(d)) + ', ' + time(ts(d)) : '');

export type StagedDoc = { uri: string; label: string };
export type UploadedDoc = { id: string; name: string; requirementKey?: string | null; at: string };

/** Split slash-separated document names (e.g. "Rent Agreement / NOC") into situation choices. */
export function docVariants(item: { name: string }): string[] {
  if (!item?.name?.includes('/')) return [];
  const parts = item.name.split('/').map(s => s.trim()).filter(Boolean);
  return parts.length >= 2 ? parts : [];
}

/** Fetches live active document requirements for 'gst' or 'itr' without hardcoded fallbacks. */
export function useDynamicChecklist(service: 'gst' | 'itr', initial: DocRequirement[] = [], apiBase = '/client') {
  const [items, setItems] = useState<DocRequirement[]>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(apiBase + '/document-requirements?service=' + service)
      .then(r => {
        if (!alive) return;
        if (Array.isArray(r.data)) setItems(r.data);
        setError('');
      })
      .catch(e => {
        if (alive) setError(errText(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [apiBase, service, tick]);
  return { items, loading, error, reload: () => setTick(t => t + 1) };
}

function pickImageSource(onPicked: (uri: string) => void) {
  choose({
    title: tr('Add a document'),
    body: tr('Photograph a paper or pick an image'),
    options: [
      { key: 'camera', label: tr('Camera'), icon: Camera },
      { key: 'gallery', label: tr('Gallery'), icon: ImageIcon },
    ],
  }).then(async pick => {
    if (!pick) return;
    const uri = pick === 'camera' ? await takePhoto() : await choosePhoto();
    if (uri) onPicked(uri);
  });
}

/** Shared dynamic document checklist stager for New GST Registration and New ITR forms. */
export function DocChecklistForm({
  items,
  loading,
  error,
  onRetry,
  staged,
  onStage,
  extraUris,
  onExtraAdd,
  onExtraRemove,
  maxDocs = 15,
}: {
  items: DocRequirement[];
  loading: boolean;
  error?: string;
  onRetry?: () => void;
  staged: Record<string, StagedDoc | undefined>;
  onStage: (key: string, val: StagedDoc | undefined) => void;
  extraUris: string[];
  onExtraAdd: (uri: string) => void;
  onExtraRemove: (idx: number) => void;
  maxDocs?: number;
}) {
  const stagedChecklistCount = items.filter(d => staged[d.key]?.uri).length;
  const totalCount = stagedChecklistCount + extraUris.length;
  const limitWarn = () => toast.error(tr('Limit reached'), tr('You can attach at most {n} documents per application', { n: maxDocs }));

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T w="bold" size={15}>
          Document checklist
        </T>
        <T size={12} color={colors.muted} raw>
          {loading ? tr('Loading…') : totalCount + ' / ' + maxDocs}
        </T>
      </View>

      {error ? (
        <Card style={{ gap: 8, borderColor: colors.orange, borderWidth: 1 }}>
          <T size={12.5} color={colors.text2} raw>
            {error}
          </T>
          {onRetry ? <Button title="Retry" small variant="line" onPress={onRetry} /> : null}
        </Card>
      ) : null}

      {items.length ? (
        items.map(item => {
          const variants = docVariants(item);
          const entry = staged[item.key];
          const chosen = entry?.label || variants[0] || item.name;
          return (
            <Card key={item.key} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <T w="semibold" size={14} raw>
                      {item.name}
                    </T>
                    <Pill label={item.required ? 'Required' : 'Optional'} tone={item.required ? 'orange' : 'neutral'} dot={false} />
                  </View>
                  {item.description ? (
                    <T size={12} color={colors.muted} lh={17} raw>
                      {item.description}
                    </T>
                  ) : null}
                </View>
                {entry?.uri ? <CircleCheck size={18} color={colors.green} /> : null}
              </View>

              {variants.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <T size={12} color={colors.muted}>
                    Submitting:
                  </T>
                  {variants.map(v => (
                    <Chip key={v} label={v} active={chosen === v} onPress={() => onStage(item.key, { uri: entry?.uri ?? '', label: v })} />
                  ))}
                </View>
              ) : null}

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                {entry?.uri ? (
                  <Tap
                    onPress={() => onStage(item.key, undefined)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.line }}>
                    <Trash2 size={14} color={colors.red} />
                    <T size={12} color={colors.red}>
                      Remove
                    </T>
                  </Tap>
                ) : null}
                <Button
                  title={entry?.uri ? 'Replace photo' : 'Attach photo'}
                  icon={Upload}
                  small
                  variant="line"
                  onPress={() => {
                    if (!entry?.uri && totalCount >= maxDocs) return limitWarn();
                    pickImageSource(uri => onStage(item.key, { uri, label: chosen }));
                  }}
                />
              </View>
            </Card>
          );
        })
      ) : !loading && !error ? (
        <T size={12.5} color={colors.muted}>
          No mandatory checklist items configured right now. You can still attach supporting photos below.
        </T>
      ) : null}

      <Card style={{ gap: 8, borderStyle: 'dashed' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <T w="semibold" size={13.5}>
              Additional documents (optional)
            </T>
            <T size={12} color={colors.muted} raw>
              {tr('Extra photos (max {n} total files)', { n: maxDocs })}
            </T>
          </View>
          <Button
            title="Add"
            icon={Upload}
            small
            variant="line"
            disabled={totalCount >= maxDocs}
            onPress={() => {
              if (totalCount >= maxDocs) return limitWarn();
              pickImageSource(onExtraAdd);
            }}
          />
        </View>
        {extraUris.length ? (
          <View style={{ gap: 4 }}>
            {extraUris.map((_, i) => (
              <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <T size={12} color={colors.text2} raw>
                  {'Extra photo #' + (i + 1)}
                </T>
                <Tap onPress={() => onExtraRemove(i)}>
                  <T size={12} color={colors.red}>
                    Remove
                  </T>
                </Tap>
              </View>
            ))}
          </View>
        ) : null}
      </Card>
    </View>
  );
}

function DocTile({
  doc,
  path,
  open,
  uploading,
  onReplace,
  onDelete,
}: {
  doc: UploadedDoc;
  path: string;
  open: boolean;
  uploading: boolean;
  onReplace: () => void;
  onDelete?: () => void;
}) {
  return (
    <View style={{ gap: 4, alignItems: 'center' }}>
      <SecureImage path={path} fallback="image" previewable style={{ width: 76, height: 76, borderRadius: 10 }} />
      {open ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Tap
            disabled={uploading}
            onPress={onReplace}
            accessibilityLabel={'Replace ' + (doc.name || 'document')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderWidth: 1, borderColor: colors.line, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3 }}>
            <RefreshCw size={11} color={colors.text2} />
            <T size={10.5} color={colors.text2}>
              Replace
            </T>
          </Tap>
          {onDelete ? (
            <Tap
              disabled={uploading}
              onPress={onDelete}
              accessibilityLabel={'Delete ' + (doc.name || 'document')}
              style={{ alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3 }}>
              <Trash2 size={11} color={colors.red} />
            </Tap>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Shared detail document card displaying frozen checklist snapshot, replace, delete, and legacy/extra uploads. */
export function DocChecklistDetail({
  docChecklist,
  docs,
  open,
  uploading,
  docBasePath,
  emptyText,
  onUpload,
  onDelete,
  maxDocs = 15,
}: {
  docChecklist?: DocChecklistItem[];
  docs: UploadedDoc[];
  open: boolean;
  uploading: boolean;
  docBasePath: string;
  emptyText: string;
  onUpload: (uri: string, name: string, requirementKey?: string, replaceDocId?: string) => void;
  onDelete?: (docId: string) => void;
  maxDocs?: number;
}) {
  const checklist = docChecklist ?? [];
  const keys = new Set(checklist.map(c => c.key));
  const extraDocs = docs.filter(d => !d.requirementKey || !keys.has(d.requirementKey));
  const [variantsMap, setVariantsMap] = useState<Record<string, string>>({});
  const atLimit = docs.length >= maxDocs;

  const confirmDelete = (docId: string, label: string) => {
    if (!onDelete || uploading) return;
    confirm({
      title: tr('Delete document?'),
      body: tr('Remove {name} from this application?', { name: label || tr('this document') }),
      ok: tr('Delete'),
      destructive: true,
    }).then(yes => {
      if (yes) onDelete(docId);
    });
  };

  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T w="bold" size={14} raw>
          {tr('Documents') + ' (' + docs.length + ' / ' + maxDocs + ')'}
        </T>
        {open ? (
          <Button
            title="Add photo"
            icon={Upload}
            small
            variant="line"
            disabled={atLimit}
            loading={uploading}
            onPress={() => pickImageSource(uri => onUpload(uri, 'Document'))}
          />
        ) : null}
      </View>

      {checklist.length
        ? checklist.map(item => {
            const files = docs.filter(d => d.requirementKey === item.key);
            const variants = docVariants(item);
            const chosen = variantsMap[item.key] || variants[0] || item.name;
            return (
              <View key={item.key} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 10, gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T w="semibold" size={13.5} raw>
                      {item.name}
                    </T>
                    {item.description ? (
                      <T size={11.5} color={colors.muted} raw>
                        {item.description}
                      </T>
                    ) : null}
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                      <Pill label={item.required ? 'Required' : 'Optional'} tone={item.required ? 'orange' : 'neutral'} dot={false} />
                      <Pill label={files.length ? files.length + ' uploaded' : 'Missing'} tone={files.length ? 'green' : 'neutral'} dot={false} />
                    </View>
                  </View>
                  {open ? (
                    <Button
                      title={files.length ? 'Add' : 'Upload'}
                      icon={Upload}
                      small
                      variant="line"
                      disabled={atLimit}
                      loading={uploading}
                      onPress={() => pickImageSource(uri => onUpload(uri, chosen, item.key))}
                    />
                  ) : null}
                </View>

                {open && variants.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {variants.map(v => (
                      <Chip key={v} label={v} active={chosen === v} onPress={() => setVariantsMap(prev => ({ ...prev, [item.key]: v }))} />
                    ))}
                  </View>
                ) : null}

                {files.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                    {files.map(d => (
                      <DocTile
                        key={d.id}
                        doc={d}
                        path={docBasePath + '/' + d.id}
                        open={open}
                        uploading={uploading}
                        onReplace={() => pickImageSource(uri => onUpload(uri, chosen, item.key, d.id))}
                        onDelete={onDelete ? () => confirmDelete(d.id, d.name || item.name) : undefined}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })
        : null}

      {extraDocs.length ? (
        <View style={{ gap: 6 }}>
          {checklist.length ? (
            <T size={12.5} w="semibold" color={colors.muted}>
              Other documents
            </T>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {extraDocs.map(d => (
              <DocTile
                key={d.id}
                doc={d}
                path={docBasePath + '/' + d.id}
                open={open}
                uploading={uploading}
                onReplace={() => pickImageSource(uri => onUpload(uri, d.name || 'Document', '', d.id))}
                onDelete={onDelete ? () => confirmDelete(d.id, d.name || 'Document') : undefined}
              />
            ))}
          </View>
        </View>
      ) : !checklist.length ? (
        <T size={13} color={colors.muted}>
          {emptyText}
        </T>
      ) : null}
    </Card>
  );
}

/* ---------- ITR filing ---------- */

type Itr = {
  id: string;
  assessmentYear: string;
  filingType: string;
  applicantName: string;
  pan: string;
  contactPhone: string;
  contactEmail: string;
  incomeSources: string[];
  capitalGainsType?: CapitalGainsType;
  eligibility?: ItrEligibilityResult;
  annualIncomeRange: string;
  taxRegime: 'new' | 'old' | 'unsure';
  note: string;
  docChecklist?: DocChecklistItem[];
  missingRequiredDocs?: { key: string; name: string }[];
  docOverride?: { reason: string; at: string } | null;
  docs: UploadedDoc[];
  status: 'draft' | 'requested' | 'in_review' | 'documents_needed' | 'fee_pending' | 'paid' | 'processing' | 'filed' | 'closed';
  feeWaived?: boolean;
  refunded?: boolean;
  fee: { fee: number; platformFee?: number; discount?: number; gst: number; total: number; gstPercent: number } | null;
  offer?: { title: string; code: string | null; kind: string } | null;
  paid: boolean;
  paidAt: string | null;
  filedRef: string | null;
  ticket: string | null;
  events?: { status: string; at: string; note: string | null }[];
  createdAt: string;
};

const ITR_PILL: Record<string, { label: string; tone: any }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  requested: { label: 'Requested', tone: 'orange' },
  in_review: { label: 'In review', tone: 'blue' },
  documents_needed: { label: 'Documents needed', tone: 'orange' },
  fee_pending: { label: 'Fee pending', tone: 'gold' },
  paid: { label: 'Paid', tone: 'green' },
  processing: { label: 'Processing', tone: 'blue' },
  filed: { label: 'Filed', tone: 'green' },
  closed: { label: 'Closed', tone: 'neutral' },
  doc_replaced: { label: 'Document replaced', tone: 'blue' },
  doc_removed: { label: 'Document removed', tone: 'orange' },
  override: { label: 'Admin override', tone: 'orange' },
};

const REGIME_OPTIONS: { key: 'unsure' | 'new' | 'old'; label: string }[] = [
  { key: 'unsure', label: 'Let CA suggest' },
  { key: 'new', label: 'New regime' },
  { key: 'old', label: 'Old regime' },
];

function ItrShell({ navigation, children }: { navigation: any; children: React.ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="ITR filing" onBack={() => navigation.goBack()} />
      {children}
    </View>
  );
}

function IncomeSourcesSection({
  incomeSourcesList,
  selected,
  onToggle,
  eligibility,
  assessmentYear,
  capitalGainsType,
  onCapitalGainsChange,
  onSelectFilingType,
}: {
  incomeSourcesList: string[];
  selected: string[];
  onToggle: (s: string) => void;
  eligibility: ItrEligibilityResult;
  assessmentYear: string;
  capitalGainsType: CapitalGainsType;
  onCapitalGainsChange: (v: CapitalGainsType) => void;
  onSelectFilingType?: (ft: string) => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <T size={13} w="semibold" color={colors.text2}>
        Sources of income
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {incomeSourcesList.map(s => {
          const active = selected.includes(s);
          return (
            <Tap
              key={s}
              onPress={() => onToggle(s)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={{
                height: 34,
                paddingHorizontal: 12,
                borderRadius: 999,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: active ? colors.ink : colors.white,
                borderWidth: active ? 0 : 1,
                borderColor: colors.lineStrong,
              }}>
              {active ? <Check size={14} color={colors.white} strokeWidth={2.5} /> : null}
              <T w="semibold" size={13} color={active ? colors.white : colors.text}>
                {s}
              </T>
            </Tap>
          );
        })}
      </View>
      <T size={12} color={colors.muted}>
        Select all sources from which you earned income during the financial year.
      </T>

      {selected.length === 0 ? (
        <Note tone="red" icon={TriangleAlert}>
          Select at least one income source before submitting.
        </Note>
      ) : null}

      {eligibility.needsCapitalGainsDetail ? (
        <View style={{ backgroundColor: colors.surface2, borderRadius: 12, padding: 12, gap: 8, borderWidth: 1, borderColor: colors.line }}>
          <T size={12.5} w="semibold" color={colors.text2} raw>
            {tr('Capital Gains details') + ' (AY ' + assessmentYear + ')'}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ITR_CAPITAL_GAINS_OPTIONS.map(opt => (
              <Chip key={opt.value} label={opt.label} active={capitalGainsType === opt.value} onPress={() => onCapitalGainsChange(opt.value)} />
            ))}
          </View>
        </View>
      ) : null}

      {!eligibility.eligible && eligibility.code === 'INCOMPATIBLE_INCOME_SOURCES' ? (
        <View style={{ backgroundColor: colors.redSoft, borderRadius: 12, padding: 12, gap: 8, borderWidth: 1, borderColor: colors.red }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <TriangleAlert size={16} color={colors.red} style={{ marginTop: 2 }} />
            <T size={12.5} w="semibold" color={colors.red} style={{ flex: 1 }} raw>
              {eligibility.error ?? ''}
            </T>
          </View>
          {eligibility.recommendedFilingTypes.length && onSelectFilingType ? (
            <View style={{ gap: 6 }}>
              <T size={12} w="semibold" color={colors.text2}>
                Switch filing category:
              </T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {eligibility.recommendedFilingTypes.map(ft => (
                  <Chip key={ft} label={ft} onPress={() => onSelectFilingType(ft)} />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {eligibility.eligible && eligibility.requiresAdditionalChecks && eligibility.additionalChecks.length ? (
        <Note tone="gold" icon={TriangleAlert}>
          <T size={12.5} w="bold" color={colors.goldText}>
            Additional eligibility checks required
          </T>
          {eligibility.additionalChecks.map((line, i) => (
            <T key={i} size={12} color={colors.goldText} raw style={{ marginTop: 4 }}>
              {'• ' + line}
            </T>
          ))}
        </Note>
      ) : null}
    </View>
  );
}

export function ItrFiling({ navigation }: P) {
  const { meta, me, user } = useApp();
  const apiBase = user?.role === 'advocate' ? '/advocate' : '/client';
  useLang();
  const [page, setPage] = useState(1);
  const fetchLimit = Math.min(100, page * 20);
  const list = useApi<Itr[]>(apiBase + '/itr-filings?limit=' + fetchLimit + '&page=1', { keepPrevious: true });
  const itrItems = list.data ?? [];
  useLive({ 'itr:update': list.reload, reconnect: list.reload });

  const cfg = meta?.itrConfig;
  const maxDocs = meta?.documentMaxCount ?? 15;
  const years = useMemo(() => (cfg?.assessmentYears?.length ? cfg.assessmentYears : ['2026-27', '2025-26', '2024-25']), [cfg?.assessmentYears]);
  const filingTypes = useMemo(() => (cfg?.filingTypes?.length ? cfg.filingTypes : ['Salaried / Pension (ITR-1)', 'Capital Gains / Multiple Properties (ITR-2)', 'Business / Profession (ITR-3)', 'Presumptive Business / Freelancer (ITR-4)', 'Other / Not sure']), [cfg?.filingTypes]);
  const incomeSourcesList = useMemo(() => (cfg?.incomeSources?.length ? cfg.incomeSources : ['Salary', 'Business / Profession', 'House Property', 'Capital Gains', 'Freelance / Consultancy', 'Other Income']), [cfg?.incomeSources]);
  const incomeRanges = useMemo(() => (cfg?.incomeRanges?.length ? cfg.incomeRanges : ['Below ₹2.5 Lakh', '₹2.5 Lakh – ₹5 Lakh', '₹5 Lakh – ₹10 Lakh', '₹10 Lakh – ₹25 Lakh', 'Above ₹25 Lakh']), [cfg?.incomeRanges]);

  const { items: docItems, loading: docsLoading, error: docsError, reload: reloadDocs } = useDynamicChecklist('itr', meta?.documentRequirements?.itr ?? [], apiBase);

  const [ay, setAy] = useState(() => years[0]);
  const [filingType, setFilingType] = useState(() => filingTypes[0]);
  const [applicantName, setApplicantName] = useState(() => me?.user?.name ?? '');
  const [pan, setPan] = useState('');
  const [phone, setPhone] = useState(() => me?.user?.phone ?? '');
  const [email, setEmail] = useState(() => me?.user?.email ?? (me as any)?.email ?? '');
  const [sources, setSources] = useState<string[]>(() => [incomeSourcesList[0]]);
  const [cgType, setCgType] = useState<CapitalGainsType>('unsure');
  const [incomeRange, setIncomeRange] = useState(() => incomeRanges[1] ?? incomeRanges[0]);
  const [regime, setRegime] = useState<'new' | 'old' | 'unsure'>('unsure');
  const [note, setNote] = useState('');
  const [staged, setStaged] = useState<Record<string, StagedDoc | undefined>>({});
  const [extraUris, setExtraUris] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const draftIdRef = useRef('');
  const createdStatusRef = useRef('');
  const uploadedRef = useRef<Set<string>>(new Set());
  const sourcesTouchedRef = useRef(false);

  // Sync defaults if meta.itrConfig arrives/updates after mount
  useEffect(() => {
    if (years.length && !years.includes(ay)) setAy(years[0]);
  }, [years, ay]);
  useEffect(() => {
    if (filingTypes.length && !filingTypes.includes(filingType)) setFilingType(filingTypes[0]);
  }, [filingTypes, filingType]);
  useEffect(() => {
    if (incomeRanges.length && !incomeRanges.includes(incomeRange)) setIncomeRange(incomeRanges[1] ?? incomeRanges[0]);
  }, [incomeRanges, incomeRange]);
  useEffect(() => {
    if (!incomeSourcesList.length) return;
    setSources(prev => {
      const valid = prev.filter(x => incomeSourcesList.includes(x));
      if (valid.length || sourcesTouchedRef.current) return valid;
      return [incomeSourcesList[0]];
    });
  }, [incomeSourcesList]);

  const toggleSource = (s: string) => {
    sourcesTouchedRef.current = true;
    setSources(prev => {
      const next = prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s];
      if (!next.includes('Capital Gains')) setCgType('unsure');
      return next;
    });
  };

  const eligibility = useMemo(
    () =>
      evaluateItrEligibility({
        assessmentYear: ay,
        filingType,
        incomeSources: sources,
        annualIncomeRange: incomeRange,
        capitalGainsType: cgType,
      }),
    [ay, filingType, sources, incomeRange, cgType],
  );

  const requiredDocs = docItems.filter(d => d.required);
  const missingReq = requiredDocs.filter(d => !staged[d.key]?.uri);
  const stagedChecklistUploads = docItems.filter(d => staged[d.key]?.uri);
  const overLimit = stagedChecklistUploads.length + extraUris.length > maxDocs;

  const ok =
    applicantName.trim().length >= 2 &&
    /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) &&
    /^[6-9]\d{9}$/.test(phone) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    sources.length >= 1 &&
    eligibility.eligible &&
    !docsLoading &&
    !docsError &&
    !overLimit &&
    missingReq.length === 0;

  const submit = async () => {
    if (busy || !ok) return;
    setBusy(true);
    try {
      let created: Itr | null = null;
      const body = {
        assessmentYear: ay,
        filingType,
        applicantName: applicantName.trim(),
        pan,
        contactPhone: phone,
        contactEmail: email.trim(),
        incomeSources: sources,
        capitalGainsType: sources.includes('Capital Gains') ? cgType : 'unsure',
        annualIncomeRange: incomeRange,
        taxRegime: regime,
        note: note.trim(),
      };
      if (!draftIdRef.current) {
        created = (await api(apiBase + '/itr-filings', { method: 'POST', body })).data;
        draftIdRef.current = created!.id;
        createdStatusRef.current = created?.status ?? 'draft';
      } else if (createdStatusRef.current === 'draft') {
        created = (await api(apiBase + '/itr-filings/' + draftIdRef.current, { method: 'PATCH', body })).data;
        createdStatusRef.current = created?.status ?? 'draft';
      }
      const appId = draftIdRef.current;

      const uploads = [
        ...stagedChecklistUploads.map(d => ({
          token: 'k:' + d.key + ':' + staged[d.key]!.uri,
          uri: staged[d.key]!.uri,
          name: staged[d.key]!.label || d.name,
          requirementKey: d.key,
          replace: true,
        })),
        ...extraUris.map((uri, i) => ({
          token: 'x:' + i + ':' + uri,
          uri,
          name: 'Supporting document',
          requirementKey: '',
          replace: false,
        })),
      ];
      let uploadFailed = 0;
      for (const u of uploads) {
        if (uploadedRef.current.has(u.token)) continue;
        try {
          const form = photoForm(u.uri);
          form.append('name', u.name);
          if (u.requirementKey) form.append('requirementKey', u.requirementKey);
          if (u.replace) form.append('replace', 'true');
          await api(apiBase + '/itr-filings/' + appId + '/documents', { method: 'POST', form });
          uploadedRef.current.add(u.token);
        } catch {
          uploadFailed++;
        }
      }
      if (uploadFailed > 0) {
        toast.error(tr('Upload incomplete'), tr('{n} photo(s) failed to upload. Please retry.', { n: uploadFailed }));
        list.reload();
        return;
      }
      if (created?.status === 'draft' || requiredDocs.length > 0) {
        try {
          await api(apiBase + '/itr-filings/' + appId + '/submit', { method: 'POST' });
        } catch (subErr: any) {
          if (subErr?.code !== 'ALREADY_SUBMITTED') throw subErr;
        }
      }
      draftIdRef.current = '';
      createdStatusRef.current = '';
      uploadedRef.current.clear();
      setPan('');
      setNote('');
      setCgType('unsure');
      setStaged({});
      setExtraUris([]);
      navigation.navigate('ItrDetail', { id: appId });
    } catch (e) {
      toast.error(tr('Could not send'), errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="ITR filing" onBack={() => navigation.goBack()} />
      <Body>
        <View style={{ backgroundColor: colors.goldTint, borderRadius: 14, padding: 16, gap: 6 }}>
          <T w="serif" size={20} color={colors.ink}>
            ITR filing, handled
          </T>
          <T size={13} color="#4A3A12" lh={19}>
            Share your income details and documents. Our team reviews everything, quotes the fee before filing, and updates you step by step.
          </T>
        </View>

        {list.loading && itrItems.length === 0 ? (
          <Loading />
        ) : list.error && itrItems.length === 0 ? (
          <LoadError error={list.error} onRetry={list.reload} />
        ) : itrItems.length ? (
          <View style={{ gap: 10 }}>
            <T w="bold" size={16}>
              Your ITR applications
            </T>
            {list.error ? <Note tone="orange">{list.error}</Note> : null}
            {itrItems.map(g => (
              <Card key={g.id} onPress={() => navigation.navigate('ItrDetail', { id: g.id })} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <T w="bold" size={14} raw>
                    {g.id + ' · AY ' + g.assessmentYear}
                  </T>
                  <Pill label={(ITR_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).label} tone={(ITR_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).tone} />
                </View>
                <T size={12.5} color={colors.muted} raw>
                  {[g.pan, g.filingType, dateShort(ts(g.createdAt))].filter(Boolean).join(' · ')}
                </T>
                {g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' ? <Pill label={tr('Pay') + ' ' + inr(g.fee.total)} tone="gold" dot={false} /> : null}
                {g.feeWaived && g.status !== 'closed' ? <Pill label="Fee waived" tone="green" dot={false} /> : null}
              </Card>
            ))}
            {list.meta && itrItems.length < list.meta.total && fetchLimit < 100 ? (
              <Button title="Load more" small variant="line" loading={list.loading} onPress={() => setPage(p => p + 1)} />
            ) : null}
          </View>
        ) : null}

        <T w="bold" size={16}>
          New ITR application
        </T>

        <T size={13} w="semibold" color={colors.text2}>
          Assessment year
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {years.map(y => (
            <Chip key={y} label={'AY ' + y} active={ay === y} onPress={() => setAy(y)} />
          ))}
        </View>

        <T size={13} w="semibold" color={colors.text2}>
          Filing category
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {filingTypes.map(ft => (
            <Chip key={ft} label={ft} active={filingType === ft} onPress={() => setFilingType(ft)} />
          ))}
        </View>

        <Field label="Applicant full name" value={applicantName} onChangeText={setApplicantName} maxLength={120} placeholder="As per PAN card" />
        <Field label="PAN number" value={pan} onChangeText={t => setPan(t.toUpperCase().replace(/[^0-9A-Z]/g, ''))} placeholder="10-character PAN (e.g. ABCDE1234F)" maxLength={10} autoCapitalize="characters" />
        <Field label="Contact mobile number" value={phone} onChangeText={t => setPhone(t.replace(/\D/g, ''))} placeholder="10-digit mobile" keyboardType="phone-pad" maxLength={10} />
        <Field label="Contact email ID" value={email} onChangeText={setEmail} placeholder="Email for acknowledgement" keyboardType="email-address" autoCapitalize="none" maxLength={120} />

        <IncomeSourcesSection
          incomeSourcesList={incomeSourcesList}
          selected={sources}
          onToggle={toggleSource}
          eligibility={eligibility}
          assessmentYear={ay}
          capitalGainsType={cgType}
          onCapitalGainsChange={setCgType}
          onSelectFilingType={setFilingType}
        />

        <T size={13} w="semibold" color={colors.text2}>
          Approximate annual income
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {incomeRanges.map(r => (
            <Chip key={r} label={r} active={incomeRange === r} onPress={() => setIncomeRange(r)} />
          ))}
        </View>

        <T size={13} w="semibold" color={colors.text2}>
          Preferred tax regime
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {REGIME_OPTIONS.map(o => (
            <Chip key={o.key} label={o.label} active={regime === o.key} onPress={() => setRegime(o.key)} />
          ))}
        </View>

        <Field label="Deductions or additional notes (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />

        {(() => {
          const base = meta?.itrPricing?.fees?.[filingType];
          const pf = meta?.itrPricing?.platformFee ?? 0;
          const gstRateVal = meta?.rates?.gst ?? 0.18;
          const gstPct = Math.round(gstRateVal * 10000) / 100;
          if (base == null && pf <= 0) return null;
          const estGst = base != null ? Math.round((base + pf) * gstRateVal * 100) / 100 : null;
          const estTotal = base != null ? Math.round((base + pf + (estGst ?? 0)) * 100) / 100 : null;
          return (
            <Card style={{ gap: 6, backgroundColor: colors.surface2 }}>
              <T w="bold" size={12.5} color={colors.text2} raw>
                {tr('Pricing for') + ' ' + filingType}
              </T>
              <BillRow label="ITR service charge" value={base != null ? inr(base) : tr('Quoted after review')} raw />
              {pf > 0 ? <BillRow label="Platform charges" value={inr(pf)} /> : null}
              {estTotal != null ? (
                <>
                  <BillRow label={tr('GST') + ' ' + gstPct + '%'} value={inr(estGst ?? 0)} raw />
                  <Divider />
                  <BillRow label="Estimated total" value={estTotal === 0 ? tr('Waived (₹0)') : inr(estTotal)} strong raw />
                </>
              ) : null}
            </Card>
          );
        })()}

        <DocChecklistForm
          items={docItems}
          loading={docsLoading}
          error={docsError}
          onRetry={reloadDocs}
          staged={staged}
          onStage={(k, v) => setStaged(prev => ({ ...prev, [k]: v }))}
          extraUris={extraUris}
          onExtraAdd={uri => setExtraUris(prev => [...prev, uri])}
          onExtraRemove={idx => setExtraUris(prev => prev.filter((_, i) => i !== idx))}
          maxDocs={maxDocs}
        />
      </Body>
      <BottomBar>
        {overLimit ? (
          <T size={12} color={colors.red} center raw style={{ marginBottom: 6 }}>
            {tr('Maximum {n} documents allowed. Remove extra files to submit.', { n: maxDocs })}
          </T>
        ) : !eligibility.eligible ? (
          <T size={12} color={colors.red} center raw style={{ marginBottom: 6 }}>
            {eligibility.error ?? ''}
          </T>
        ) : missingReq.length > 0 && !docsLoading ? (
          <T size={12} color={colors.muted} center raw style={{ marginBottom: 6 }}>
            {'Attach required: ' + missingReq.map(d => d.name).join(', ')}
          </T>
        ) : null}
        <Button title={draftIdRef.current ? 'Retry upload & submit' : 'Submit ITR application'} disabled={!ok} loading={busy} onPress={submit} />
      </BottomBar>
    </View>
  );
}

export function ItrDetail({ navigation, route }: P) {
  const { meta, user } = useApp();
  const apiBase = user?.role === 'advocate' ? '/advocate' : '/client';
  useLang();
  const id: string = route.params?.id;
  const { data: g, error, reload } = useApi<Itr>(apiBase + '/itr-filings/' + id);
  const { pay, sheet } = usePay();
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editingDraft, setEditingDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftEdit, setDraftEdit] = useState<{
    assessmentYear: string;
    filingType: string;
    incomeSources: string[];
    capitalGainsType: CapitalGainsType;
    annualIncomeRange: string;
    taxRegime: 'new' | 'old' | 'unsure';
    note: string;
  } | null>(null);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [preview, setPreview] = useState<{
    bill: { fee: number; platformFee: number; discount: number; gst: number; total: number; gstPercent: number };
    offer: CouponPreviewOffer;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  useLive({ 'itr:update': p => p.number === id && reload(), reconnect: reload });

  const canPreviewFee = !!(g && g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' && g.status !== 'draft' && ((g.missingRequiredDocs?.length ?? 0) === 0 || !!g.docOverride));
  const feeTotalKey = g?.fee?.total ?? null;
  useEffect(() => {
    if (!canPreviewFee) {
      setPreview(null);
      return;
    }
    let live = true;
    setPreviewBusy(true);
    api(apiBase + '/itr-filings/' + id + '/checkout' + (code ? '?code=' + encodeURIComponent(code) : ''))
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
  }, [apiBase, id, canPreviewFee, feeTotalKey, code]);

  const cfg = meta?.itrConfig;
  const years = useMemo(() => (cfg?.assessmentYears?.length ? cfg.assessmentYears : ['2026-27', '2025-26', '2024-25']), [cfg?.assessmentYears]);
  const filingTypes = useMemo(() => (cfg?.filingTypes?.length ? cfg.filingTypes : ['Salaried / Pension (ITR-1)', 'Capital Gains / Multiple Properties (ITR-2)', 'Business / Profession (ITR-3)', 'Presumptive Business / Freelancer (ITR-4)', 'Other / Not sure']), [cfg?.filingTypes]);
  const incomeSourcesList = useMemo(() => (cfg?.incomeSources?.length ? cfg.incomeSources : ['Salary', 'Business / Profession', 'House Property', 'Capital Gains', 'Freelance / Consultancy', 'Other Income']), [cfg?.incomeSources]);
  const incomeRanges = useMemo(() => (cfg?.incomeRanges?.length ? cfg.incomeRanges : ['Below ₹2.5 Lakh', '₹2.5 Lakh – ₹5 Lakh', '₹5 Lakh – ₹10 Lakh', '₹10 Lakh – ₹25 Lakh', 'Above ₹25 Lakh']), [cfg?.incomeRanges]);

  if (error) return <ItrShell navigation={navigation}><LoadError error={error} onRetry={reload} /></ItrShell>;
  if (!g) return <ItrShell navigation={navigation}><Loading /></ItrShell>;

  const maxDocs = meta?.documentMaxCount ?? 15;

  const uploadDoc = async (uri: string, name: string, requirementKey = '', replaceDocId = '') => {
    setUploading(true);
    try {
      const form = photoForm(uri);
      form.append('name', name);
      if (requirementKey) form.append('requirementKey', requirementKey);
      if (replaceDocId) form.append('replaceDocId', replaceDocId);
      await api(apiBase + '/itr-filings/' + id + '/documents', { method: 'POST', form });
      toast.success(tr('Saved'), replaceDocId ? tr('Document replaced') : tr('Document uploaded'));
      reload();
    } catch (e) {
      toast.error(tr('Not uploaded'), errText(e));
    } finally {
      setUploading(false);
    }
  };

  const deleteDoc = async (docId: string) => {
    setUploading(true);
    try {
      await api(apiBase + '/itr-filings/' + id + '/documents/' + docId, { method: 'DELETE' });
      toast.success(tr('Removed'), tr('Document deleted'));
      reload();
    } catch (e) {
      toast.error(tr('Could not delete'), errText(e));
    } finally {
      setUploading(false);
    }
  };

  const submitDraft = async () => {
    setSubmitting(true);
    try {
      await api(apiBase + '/itr-filings/' + id + '/submit', { method: 'POST' });
      toast.success(tr('Submitted'), tr('Your application was sent for review.'));
      reload();
    } catch (e) {
      toast.error(tr('Could not submit'), errText(e));
    } finally {
      setSubmitting(false);
    }
  };

  const payFee = async () => {
    setPaying(true);
    try {
      const co = (await api(apiBase + '/itr-filings/' + id + '/checkout', { method: 'POST', body: code ? { code } : {} })).data;
      await pay(co);
      toast.success(tr('Paid'), tr('Our team will proceed with filing.'));
      reload();
    } catch (e: any) {
      if (e?.code !== 'CANCELLED') toast.error(tr('Payment not completed'), errText(e));
    } finally {
      setPaying(false);
    }
  };

  const isDraft = g.status === 'draft';
  const closed = g.status === 'closed';
  const filed = g.status === 'filed' || !!g.filedRef;
  const reviewed = !!(g.fee || g.paid || filed || ['in_review', 'documents_needed', 'fee_pending', 'paid', 'processing'].includes(g.status));
  const open = !filed && !closed;
  const adminNotes = (g.events ?? []).filter(e => e.note && !['requested', 'draft'].includes(e.status));
  const missingCount = g.missingRequiredDocs?.length ?? 0;
  const docsBlocked = missingCount > 0 && !g.docOverride;
  const canDeleteDocs = !g.paid && !['paid', 'processing', 'filed', 'closed'].includes(g.status);
  const detailEligibility =
    g.eligibility ??
    evaluateItrEligibility({
      assessmentYear: g.assessmentYear,
      filingType: g.filingType,
      incomeSources: g.incomeSources ?? [],
      annualIncomeRange: g.annualIncomeRange,
      capitalGainsType: g.capitalGainsType,
    });

  const openDraftEditor = () => {
    setDraftEdit({
      assessmentYear: g.assessmentYear,
      filingType: g.filingType,
      incomeSources: [...(g.incomeSources ?? [])],
      capitalGainsType: g.capitalGainsType ?? 'unsure',
      annualIncomeRange: g.annualIncomeRange,
      taxRegime: g.taxRegime ?? 'unsure',
      note: g.note ?? '',
    });
    setEditingDraft(true);
  };

  const draftEditEligibility = draftEdit ? evaluateItrEligibility(draftEdit) : null;

  const saveDraftEdit = async () => {
    if (!draftEdit || !draftEditEligibility?.eligible) return;
    setSavingDraft(true);
    try {
      await api(apiBase + '/itr-filings/' + id, {
        method: 'PATCH',
        body: {
          ...draftEdit,
          capitalGainsType: draftEdit.incomeSources.includes('Capital Gains') ? draftEdit.capitalGainsType : 'unsure',
        },
      });
      toast.success(tr('Saved'), tr('Draft details updated.'));
      setEditingDraft(false);
      reload();
    } catch (e) {
      toast.error(tr('Could not update'), errText(e));
    } finally {
      setSavingDraft(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar
        title={g.id + ' · AY ' + g.assessmentYear}
        sub={g.pan + ' · ' + g.filingType}
        onBack={() => navigation.goBack()}
        right={<Pill label={(ITR_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).label} tone={(ITR_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).tone} />}
      />
      <Body>
        {isDraft ? (
          <Card style={{ gap: 10, borderColor: colors.orange, borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <T w="bold" size={14} style={{ flex: 1 }}>
                Draft application — not submitted yet
              </T>
              {!editingDraft ? <Button title="Edit details" small variant="line" icon={Pencil} onPress={openDraftEditor} /> : null}
            </View>
            {!detailEligibility.eligible ? <Note tone="red" icon={TriangleAlert}>{detailEligibility.error ?? ''}</Note> : null}
            {editingDraft && draftEdit && draftEditEligibility ? (
              <View style={{ gap: 10 }}>
                <T size={13} w="semibold" color={colors.text2}>
                  Assessment year
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {years.map(y => (
                    <Chip key={y} label={'AY ' + y} active={draftEdit.assessmentYear === y} onPress={() => setDraftEdit(prev => (prev ? { ...prev, assessmentYear: y } : prev))} />
                  ))}
                </View>
                <T size={13} w="semibold" color={colors.text2}>
                  Filing category
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {filingTypes.map(ft => (
                    <Chip key={ft} label={ft} active={draftEdit.filingType === ft} onPress={() => setDraftEdit(prev => (prev ? { ...prev, filingType: ft } : prev))} />
                  ))}
                </View>
                <IncomeSourcesSection
                  incomeSourcesList={incomeSourcesList}
                  selected={draftEdit.incomeSources}
                  onToggle={s =>
                    setDraftEdit(prev => {
                      if (!prev) return prev;
                      const next = prev.incomeSources.includes(s) ? prev.incomeSources.filter(x => x !== s) : [...prev.incomeSources, s];
                      return { ...prev, incomeSources: next, capitalGainsType: next.includes('Capital Gains') ? prev.capitalGainsType : 'unsure' };
                    })
                  }
                  eligibility={draftEditEligibility}
                  assessmentYear={draftEdit.assessmentYear}
                  capitalGainsType={draftEdit.capitalGainsType}
                  onCapitalGainsChange={capitalGainsType => setDraftEdit(prev => (prev ? { ...prev, capitalGainsType } : prev))}
                  onSelectFilingType={filingType => setDraftEdit(prev => (prev ? { ...prev, filingType } : prev))}
                />
                <T size={13} w="semibold" color={colors.text2}>
                  Approximate annual income
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {incomeRanges.map(r => (
                    <Chip key={r} label={r} active={draftEdit.annualIncomeRange === r} onPress={() => setDraftEdit(prev => (prev ? { ...prev, annualIncomeRange: r } : prev))} />
                  ))}
                </View>
                <T size={13} w="semibold" color={colors.text2}>
                  Preferred tax regime
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {REGIME_OPTIONS.map(o => (
                    <Chip key={o.key} label={o.label} active={draftEdit.taxRegime === o.key} onPress={() => setDraftEdit(prev => (prev ? { ...prev, taxRegime: o.key } : prev))} />
                  ))}
                </View>
                <Field label="Notes (optional)" value={draftEdit.note} onChangeText={note => setDraftEdit(prev => (prev ? { ...prev, note } : prev))} multiline maxLength={1000} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title="Save changes" small style={{ flex: 1 }} loading={savingDraft} disabled={!draftEditEligibility.eligible} onPress={saveDraftEdit} />
                  <Button title="Cancel" small variant="line" disabled={savingDraft} onPress={() => setEditingDraft(false)} />
                </View>
              </View>
            ) : (
              <>
                <T size={12.5} color={colors.text2} raw>
                  {missingCount > 0
                    ? 'Upload remaining required documents (' + g.missingRequiredDocs!.map(m => m.name).join(', ') + ') below to submit.'
                    : 'All required documents are uploaded. Submit now so our team can review your ITR.'}
                </T>
                <Button title="Submit application" loading={submitting} disabled={missingCount > 0 || !detailEligibility.eligible} onPress={submitDraft} />
              </>
            )}
          </Card>
        ) : null}

        {g.status === 'documents_needed' ? <Note tone="orange">Our team needs more documents. Add or replace them below, or check the chat.</Note> : null}

        {g.fee && g.fee.total > 0 && !g.paid && !closed && !isDraft ? (
          (() => {
            const activeBill = preview?.bill ?? g.fee;
            const activeOffer = preview?.offer ?? null;
            return (
              <Card style={{ gap: 8, borderColor: colors.ink, borderWidth: 1.5 }}>
                <T w="bold" size={15}>
                  Service fee
                </T>
                <BillRow label="ITR filing fee" value={inr(activeBill.fee)} />
                {(activeBill.platformFee ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(activeBill.platformFee ?? 0)} /> : null}
                {(preview?.bill?.discount ?? 0) > 0 ? <BillRow label={tr('Offer') + (activeOffer?.code ? ' ' + activeOffer.code : '')} value={'−' + inr(preview!.bill.discount)} color={colors.green} raw /> : null}
                <BillRow label={tr('GST') + ' ' + activeBill.gstPercent + '%'} value={inr(activeBill.gst)} raw />
                <Divider />
                <BillRow label="To pay" value={inr(activeBill.total)} strong />
                {!docsBlocked ? (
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
                      onSeeOffers={() => navigation.navigate('Offers')}
                    />
                  </View>
                ) : null}
                <Button title={activeBill.total === 0 ? 'Complete free with coupon' : tr('Pay') + ' ' + inr(activeBill.total)} loading={paying} disabled={docsBlocked} onPress={payFee} />
                {docsBlocked ? <T size={12} color={colors.red}>Upload required documents before paying.</T> : null}
                {g.docOverride && missingCount > 0 ? <T size={12} color={colors.muted} raw>{'Document requirement overridden by team (' + g.docOverride.reason + ').'}</T> : null}
              </Card>
            );
          })()
        ) : g.feeWaived && !closed ? (
          <Note tone="green">Fee waived — no payment required. Our team will proceed with your filing.</Note>
        ) : !g.fee && !closed && !isDraft ? (
          <Note tone="neutral">Awaiting admin fee quotation. We will notify you once the fee is set.</Note>
        ) : null}

        {g.filedRef ? <Note>{tr('Filed. Acknowledgement number:') + ' ' + g.filedRef}</Note> : null}

        <Card>
          <Timeline
            steps={[
              { title: isDraft ? tr('Draft') : tr('Requested'), sub: dateShort(ts(g.createdAt)), state: isDraft ? 'now' : 'done' },
              {
                title: tr('Review & Documents'),
                sub: g.status === 'documents_needed' ? 'More documents needed' : tr('{n} added', { n: g.docs.length }),
                state: isDraft ? 'todo' : g.status === 'documents_needed' ? 'now' : reviewed || g.paid || filed ? 'done' : 'now',
              },
              {
                title: tr('Fee & Payment'),
                sub: g.feeWaived ? 'Fee waived (₹0)' : g.fee ? inr(g.fee.total) + ' · ' + tr(g.paid ? 'paid' : g.refunded ? 'refunded' : 'to pay') + ((g.fee.discount ?? 0) > 0 ? ' (' + inr(g.fee.discount!) + ' off' + (g.offer?.code ? ' · ' + g.offer.code : '') + ')' : '') : 'Awaiting quotation',
                state: g.paid || g.feeWaived ? 'done' : g.fee && !closed && !isDraft ? 'now' : 'todo',
              },
              {
                title: closed && !g.filedRef ? tr('Closed') : tr('Filed'),
                sub: g.filedRef ? 'Ack ' + g.filedRef : closed ? tr(g.refunded ? 'Fee refunded' : 'Closed without filing') : undefined,
                state: filed || closed ? 'done' : g.paid || g.feeWaived ? 'now' : 'todo',
              },
            ]}
          />
        </Card>

        <Card style={{ gap: 6 }}>
          <T w="bold" size={14}>
            Application details
          </T>
          <BillRow label="Applicant" value={g.applicantName} />
          <BillRow label="PAN" value={g.pan} />
          <BillRow label="Income sources" value={(g.incomeSources ?? []).join(', ')} />
          {(g.incomeSources ?? []).includes('Capital Gains') && g.capitalGainsType ? (
            <BillRow label="Capital gains type" value={CAPITAL_GAINS_LABEL[g.capitalGainsType] ?? g.capitalGainsType} />
          ) : null}
          <BillRow label="Income range" value={g.annualIncomeRange} />
          <BillRow label="Mobile" value={'+91 ' + g.contactPhone} />
          <BillRow label="Email" value={g.contactEmail} />
        </Card>

        {adminNotes.length ? (
          <Card style={{ gap: 8 }}>
            <T w="bold" size={14}>
              Updates & comments
            </T>
            {adminNotes.map((e, i) => (
              <T key={i} size={12.5} color={colors.text2} raw>
                {(ITR_PILL[e.status]?.label ?? e.status) + ' · ' + when(e.at) + ' — ' + e.note}
              </T>
            ))}
          </Card>
        ) : null}

        <DocChecklistDetail
          docChecklist={g.docChecklist}
          docs={g.docs}
          open={open}
          uploading={uploading}
          docBasePath={apiBase + '/itr-filings/' + id + '/documents'}
          emptyText="Add your PAN card, Form 16, bank passbook or supporting income documents."
          onUpload={uploadDoc}
          onDelete={canDeleteDocs ? deleteDoc : undefined}
          maxDocs={maxDocs}
        />

        {g.ticket ? (
          <Card onPress={() => navigation.navigate('Ticket', { id: g.ticket })} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <MessageCircle size={20} color={colors.goldText} />
            <T w="semibold" size={14} style={{ flex: 1 }}>
              Chat with our ITR team
            </T>
            <T size={12} color={colors.muted} raw>
              {g.ticket}
            </T>
          </Card>
        ) : null}
      </Body>
      {sheet}
    </View>
  );
}

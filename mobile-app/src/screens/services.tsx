import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, TextInput, View } from 'react-native';
import { toast, confirm, choose } from '../components/feedback';
import { Camera, Car, CircleCheck, Clock, MessageCircle, Plus, Receipt, Search, Trash2, Upload, Image as ImageIcon } from 'lucide-react-native';
import T from '../components/T';
import { AppBar, BillRow, Body, BottomBar, Button, Card, CheckBox, Chip, Divider, EmptyState, Field, Note, Pill, Tap, Timeline } from '../components/ui';
import { CouponBox, CouponPreviewOffer, LoadError, Loading, SecureImage, usePay } from '../components/data';
import { colors, font } from '../theme';
import { plateOk } from '../data/catalog';
import { DocChecklistItem, useApp } from '../store/AppStore';
import { api, errText, photoForm } from '../api/client';
import { choosePhoto, takePhoto } from '../utils/media';
import { useApi } from '../api/hooks';
import { useLive } from '../api/live';
import { inr } from '../utils/money';
import { dateShort, time } from '../utils/format';
import { tr, useLang } from '../i18n';
import { DocChecklistDetail, DocChecklistForm, ItrDetail, ItrFiling, StagedDoc, UploadedDoc, useDynamicChecklist } from './itr';

export { ItrDetail, ItrFiling };

type P = { navigation: any; route: any };

/* ---------- e-Challan ---------- */

type Vehicle = { id: string; plate: string; number: string; type: string };
type ChallanRow = { id: string; offence: string; amount: number; date: string; place: string; court: boolean; state: 'due' | 'processing' | 'paid'; order: string | null };
type Order = {
  id: string;
  vehicle: { plate: string; number: string; type: string };
  items: { id: string; offence: string; amount: number; date: string; place: string; court: boolean }[];
  amounts: { challans: number; fee: number; platformFee?: number; discount?: number; gst: number; total: number; gstPercent: number };
  offer?: { title: string; code: string | null; kind: string } | null;
  status: 'processing' | 'completed' | 'refunded' | 'awaiting_payment' | 'cancelled';
  payWithinHours: number;
  paidAt: string | null;
  dueBy: string | null;
  completedAt: string | null;
  departmentRef: string | null;
  note: string | null;
};

const ts = (d?: string | null) => (d ? new Date(d).getTime() : 0);
const when = (d?: string | null) => (d ? dateShort(ts(d)) + ', ' + time(ts(d)) : '');
const r2 = (n: number) => Math.round(n * 100) / 100;

const ORDER_PILL: Record<string, { label: string; tone: any }> = {
  processing: { label: 'Paying to the department', tone: 'orange' },
  completed: { label: 'Paid to the department', tone: 'green' },
  refunded: { label: 'Refunded', tone: 'red' },
};

/** Enter vehicle number plate to fetch challans. */
function AddVehicle({ onAdded, onCancel }: { onAdded: (v: Vehicle) => void; onCancel?: () => void }) {
  const { user } = useApp();
  const apiBase = user?.role === 'advocate' ? '/advocate' : '/client';
  const [plate, setPlate] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      onAdded((await api(apiBase + '/vehicles', { method: 'POST', body: { plate } })).data);
    } catch (e) {
      toast.error(tr('Could not add the vehicle'), errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card style={{ gap: 14 }}>
      <T w="bold" size={15}>
        Number plate
      </T>
      <TextInput
        value={plate}
        onChangeText={t => setPlate(t.toUpperCase())}
        placeholder="MP 09 AB 1234"
        placeholderTextColor={colors.faint}
        autoCapitalize="characters"
        maxLength={15}
        accessibilityLabel={tr('Number plate')}
        style={{ height: 56, borderRadius: 12, borderWidth: 2, borderColor: colors.gold, backgroundColor: colors.white, paddingHorizontal: 16, fontFamily: font.extrabold, fontSize: 20, letterSpacing: 2, color: colors.text }}
      />
      {plate && !plateOk(plate) ? (
        <T size={12} color={colors.orange}>
          Enter the number as written on the plate, e.g. MP 09 AB 1234
        </T>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Find challans" icon={Search} loading={busy} disabled={!plateOk(plate)} onPress={add} style={{ flex: 1 }} />
        {onCancel ? <Button title="Cancel" variant="line" onPress={onCancel} /> : null}
      </View>
    </Card>
  );
}

export function Challan({ navigation }: P) {
  const { meta, user } = useApp();
  const apiBase = user?.role === 'advocate' ? '/advocate' : '/client';
  useLang();
  const vehicles = useApi<Vehicle[]>(apiBase + '/vehicles');
  const [vid, setVid] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<'pending' | 'orders'>('pending');
  const list = vehicles.data ?? [];
  const v = list.find(x => x.id === vid) ?? list[0];
  const [orderPage, setOrderPage] = useState(1);
  const [orderItems, setOrderItems] = useState<Order[]>([]);
  const challans = useApi<{ challans: ChallanRow[] }>(v && tab === 'pending' && !adding ? apiBase + '/vehicles/' + v.id + '/challans' : null);
  const orders = useApi<Order[]>(tab === 'orders' ? apiBase + '/challans/orders?limit=25&page=' + orderPage : null);
  useEffect(() => {
    if (!orders.data) return;
    setOrderItems(prev => (orderPage === 1 ? orders.data! : [...prev, ...orders.data!.filter(x => !prev.some(p => p.id === x.id))]));
  }, [orders.data, orderPage]);
  const [sel, setSel] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [preview, setPreview] = useState<{
    bill: { challans: number; fee: number; platformFee: number; discount: number; gst: number; total: number };
    offer: CouponPreviewOffer;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const { pay, sheet } = usePay();
  useLive({
    'challan:update': () => {
      challans.reload();
      if (orderPage === 1) orders.reload();
      else setOrderPage(1);
    },
    reconnect: () => {
      vehicles.reload();
      challans.reload();
    },
  });
  useEffect(() => {
    setSel([]);
    setPreview(null);
  }, [v?.id]);
  useEffect(() => {
    if (!adding || !list.length) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setAdding(false);
      return true;
    });
    return () => sub.remove();
  }, [adding, list.length]);

  const cfg = meta?.challan;
  const hours = cfg?.payWithinHours ?? 24;
  const gstRate = meta?.rates.gst ?? 0.18;
  const due = (challans.data?.challans ?? []).filter(c => c.state === 'due');
  const chosen = due.filter(c => sel.includes(c.id));
  const chosenKey = chosen.map(c => c.id).join(',');
  useEffect(() => {
    setCodeError('');
  }, [v?.id, chosenKey]);
  useEffect(() => {
    if (!v?.id || !chosenKey || cfg?.fee == null) {
      setPreview(null);
      return;
    }
    let live = true;
    setPreviewBusy(true);
    api(
      apiBase + '/challans/checkout?vehicleId=' + v.id + '&challans=' + encodeURIComponent(chosenKey) + (code ? '&code=' + encodeURIComponent(code) : ''),
    )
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
  }, [apiBase, v?.id, chosenKey, cfg?.fee, code]);

  // Preview only: the server prices the checkout itself (same formula).
  const sum = r2(chosen.reduce((a, c) => a + c.amount, 0));
  const charge = r2((cfg?.fee ?? 0) * chosen.length);
  const platformFee = r2(cfg?.platformFee ?? 0);
  const fallbackGst = r2((charge + platformFee) * gstRate);
  const fallbackTotal = r2(sum + charge + platformFee + fallbackGst);
  const bill = preview?.bill ?? { challans: sum, fee: charge, platformFee, discount: 0, gst: fallbackGst, total: fallbackTotal };

  const checkout = async () => {
    if (!v) return;
    setPaying(true);
    try {
      const co = (await api(apiBase + '/challans/checkout', { method: 'POST', body: { vehicleId: v.id, challans: chosen.map(c => c.id), ...(code ? { code } : {}) } })).data;
      await pay(co);
      setSel([]);
      navigation.navigate('ChallanReceipt', { id: co.order.id });
    } catch (e: any) {
      if (e?.code !== 'CANCELLED') toast.error(tr('Payment not completed'), errText(e));
      challans.reload();
    } finally {
      setPaying(false);
    }
  };

  const remove = () =>
    v &&
    confirm({ title: tr('Remove {n}?', { n: v.number }), body: tr('Your past payments and receipts stay in My payments.'), ok: tr('Remove'), destructive: true }).then(async yes => {
      if (!yes) return;
      try {
        await api(apiBase + '/vehicles/' + v.id, { method: 'DELETE' });
        setVid(null);
        vehicles.reload();
        toast.success(tr('Vehicle removed'));
      } catch (e) {
        toast.error(tr('Could not remove'), errText(e));
      }
    });

  if (vehicles.error) return <Screen navigation={navigation}><LoadError error={vehicles.error} onRetry={vehicles.reload} /></Screen>;
  if (!vehicles.data) return <Screen navigation={navigation}><Loading /></Screen>;

  if (!list.length || adding)
    return (
      <Screen onBack={() => (adding && list.length ? setAdding(false) : navigation.goBack())}>
        <Body>
          {!cfg?.lookup ? <Note tone="orange">e-Challan lookup is not connected yet. It starts once the e-Challan provider is set up.</Note> : null}
          <T size={13.5} color={colors.text2} lh={20} raw>
            {tr('Add your vehicle to see its traffic challans. You pay Vakeelbhai and we pay the department for you within {h} hours.', { h: hours })}
          </T>
          <AddVehicle
            onAdded={x => {
              setAdding(false);
              setVid(x.id);
              setTab('pending');
              vehicles.reload();
            }}
            onCancel={list.length ? () => setAdding(false) : undefined}
          />
        </Body>
      </Screen>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="e-Challan" onBack={() => navigation.goBack()} right={<Tap accessibilityLabel={tr('Add vehicle')} onPress={() => setAdding(true)} hitSlop={8} style={{ paddingHorizontal: 8 }}><Plus size={22} color={colors.text} /></Tap>} />
      <View style={{ backgroundColor: colors.white, paddingHorizontal: 16, paddingTop: 12 }}>
        <View style={{ backgroundColor: colors.ink, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.ink2, alignItems: 'center', justifyContent: 'center' }}>
            <Car size={24} color={colors.gold} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ alignSelf: 'flex-start', backgroundColor: colors.white, borderRadius: 6, borderWidth: 2, borderColor: colors.gold, paddingHorizontal: 8, paddingVertical: 2 }}>
              <T w="extrabold" size={15} raw style={{ letterSpacing: 1 }}>
                {v.number}
              </T>
            </View>
            <T size={12} w="medium" color={colors.onInkMuted} style={{ marginTop: 6 }} raw>
              {tr('Vehicle') + ' · ' + (list.indexOf(v) + 1) + '/' + list.length}
            </T>
          </View>
          {list.length > 1 ? (
            <Tap accessibilityLabel={tr('Switch vehicle')} onPress={() => setVid(list[(list.indexOf(v) + 1) % list.length].id)} style={{ height: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.inkBorder, justifyContent: 'center' }}>
              <T w="semibold" size={12} color={colors.white}>
                Change
              </T>
            </Tap>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
          {(['pending', 'orders'] as const).map(k => (
            <Tap key={k} onPress={() => setTab(k)} style={{ flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: tab === k ? colors.gold : 'transparent' }}>
              <T w="semibold" size={14} color={tab === k ? colors.ink : colors.muted}>
                {k === 'pending' ? 'Challans' : 'My payments'}
              </T>
            </Tap>
          ))}
        </View>
      </View>

      <Body
        gap={10}
        onRefresh={() => {
          vehicles.reload();
          if (tab === 'pending') challans.reload();
          else if (orderPage === 1) orders.reload();
          else setOrderPage(1);
        }}>
        {tab === 'pending' ? (
          challans.error ? (
            <LoadError error={challans.error} onRetry={challans.reload} />
          ) : !challans.data ? (
            <Loading label={tr('Checking challans…')} />
          ) : challans.data.challans.length === 0 ? (
            <EmptyState icon={CircleCheck} title="No challans" sub="This vehicle has no pending challans." />
          ) : (
            challans.data.challans.map(c => {
              const on = sel.includes(c.id);
              const open = c.state === 'due';
              return (
                <Tap
                  key={c.id}
                  disabled={!open && !c.order}
                  onPress={() => (open ? setSel(on ? sel.filter(x => x !== c.id) : [...sel, c.id]) : c.order ? navigation.navigate('ChallanReceipt', { id: c.order }) : undefined)}
                  accessibilityRole={open ? 'checkbox' : 'button'}
                  accessibilityState={{ checked: on }}
                  style={{ backgroundColor: colors.white, borderRadius: 14, padding: 14, flexDirection: 'row', gap: 12, borderWidth: on ? 1.5 : 1, borderColor: on ? colors.ink : colors.line }}>
                  {open ? <CheckBox on={on} /> : <CircleCheck size={22} color={c.state === 'paid' ? colors.green : colors.orange} />}
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <T w="bold" size={14} style={{ flex: 1 }} raw>
                        {c.offence}
                      </T>
                      <T w="bold" size={14} raw>
                        {inr(c.amount)}
                      </T>
                    </View>
                    <T size={12} w="medium" color={colors.muted} raw>
                      {c.place}
                    </T>
                    <T size={12} w="medium" color={colors.muted} raw>
                      {c.id + ' · ' + c.date}
                    </T>
                    {c.state === 'processing' ? (
                      <Pill label="Paid · we are paying the department" tone="orange" dot={false} />
                    ) : c.state === 'paid' ? (
                      <Pill label="Paid via Vakeelbhai" tone="green" dot={false} />
                    ) : c.court ? (
                      <Pill label="Sent to court" tone="red" dot={false} />
                    ) : null}
                    {c.order ? (
                      <T size={12} w="semibold" color={colors.goldText}>
                        View receipt ›
                      </T>
                    ) : null}
                  </View>
                </Tap>
              );
            })
          )
        ) : orders.error && orderItems.length === 0 ? (
          <LoadError error={orders.error} onRetry={orders.reload} />
        ) : !orders.data && orderItems.length === 0 ? (
          <Loading />
        ) : orderItems.length === 0 ? (
          <EmptyState icon={Receipt} title="No challan payments yet" />
        ) : (
          <>
            {orderItems.map(o => (
              <Card key={o.id} onPress={() => navigation.navigate('ChallanReceipt', { id: o.id })} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T w="bold" size={14} raw>
                    {o.vehicle.number + ' · ' + o.items.length + ' ' + tr(o.items.length === 1 ? 'challan' : 'challans')}
                  </T>
                  <T w="bold" size={14} raw>
                    {inr(o.amounts.total)}
                  </T>
                </View>
                <T size={12} color={colors.muted} raw>
                  {o.id + ' · ' + tr('paid') + ' ' + when(o.paidAt)}
                </T>
                {ORDER_PILL[o.status] ? <Pill label={ORDER_PILL[o.status].label} tone={ORDER_PILL[o.status].tone} /> : null}
              </Card>
            ))}
            {orders.error && orderItems.length > 0 ? <Note tone="orange">{orders.error}</Note> : null}
            {orders.meta && orderPage < orders.meta.pages ? (
              <Button title="Load more" small variant="line" loading={orders.loading} onPress={() => setOrderPage(p => p + 1)} />
            ) : null}
          </>
        )}
        {tab === 'pending' ? (
          <Tap onPress={remove} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 8 }}>
            <Trash2 size={15} color={colors.muted} />
            <T size={12.5} w="semibold" color={colors.muted} raw>
              {tr('Remove') + ' ' + v.number}
            </T>
          </Tap>
        ) : null}
      </Body>

      {tab === 'pending' && due.length ? (
        <BottomBar>
          {chosen.length ? (
            <View style={{ gap: 4 }}>
              <BillRow label={tr('Challans') + ' (' + chosen.length + ')'} value={inr(bill.challans)} raw />
              <BillRow label="Legal charges" value={cfg?.fee == null ? '—' : inr(bill.fee)} />
              {bill.platformFee > 0 ? <BillRow label="Platform charges" value={inr(bill.platformFee)} /> : null}
              {bill.discount > 0 ? <BillRow label={tr('Offer') + (preview?.offer?.code ? ' ' + preview.offer.code : '')} value={'−' + inr(bill.discount)} color={colors.green} raw /> : null}
              <BillRow label={tr('GST on charge') + ' (' + r2(gstRate * 100) + '%)'} value={cfg?.fee == null ? '—' : inr(bill.gst)} raw />
              {cfg?.fee != null ? (
                <View style={{ paddingTop: 6 }}>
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
                    offer={preview?.offer}
                    onSeeOffers={() => navigation.navigate('Offers')}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View>
              <T w="extrabold" size={19} raw>
                {cfg?.fee == null ? '—' : inr(bill.total)}
              </T>
              <T size={11.5} w="medium" color={colors.muted} raw>
                {tr('{a} of {b} selected', { a: chosen.length, b: due.length })}
              </T>
            </View>
            <Button title={paying ? 'Processing…' : 'Pay challans'} loading={paying} disabled={!chosen.length || cfg?.fee == null} onPress={checkout} style={{ flex: 1 }} />
          </View>
          {cfg?.fee == null ? (
            <Note tone="orange">e-Challan payments open soon.</Note>
          ) : (
            <Note tone="gold" icon={Clock}>
              {tr('You pay Vakeelbhai now. We pay your challan to the traffic department within {h} hours and send you the receipt.', { h: hours })}
            </Note>
          )}
        </BottomBar>
      ) : null}
      {sheet}
    </View>
  );
}

function Screen({ navigation, onBack, children }: { navigation?: any; onBack?: () => void; children: React.ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="e-Challan" onBack={onBack ?? (() => navigation?.goBack())} />
      {children}
    </View>
  );
}

/** After paying, and as the receipt (params.id = EC-… order). */
export function ChallanReceipt({ navigation, route }: P) {
  const { user } = useApp();
  const apiBase = user?.role === 'advocate' ? '/advocate' : '/client';
  useLang();
  const id = route.params?.id;
  const { data: o, error, reload } = useApi<Order>(apiBase + '/challans/orders/' + id);
  useLive({ 'challan:update': p => p.number === id && reload(), reconnect: reload });
  if (error) return <Screen navigation={navigation}><LoadError error={error} onRetry={reload} /></Screen>;
  if (!o) return <Screen navigation={navigation}><Loading /></Screen>;
  const paid = !['awaiting_payment', 'cancelled'].includes(o.status);
  const steps = paid
    ? [
        { title: 'Payment received', sub: when(o.paidAt), state: 'done' as const },
        {
          title: o.status === 'refunded' ? 'Could not be paid to the department' : 'Paying the traffic department',
          sub: o.status === 'processing' ? tr('Within {h} hours · by {t}', { h: o.payWithinHours, t: when(o.dueBy) }) : o.status === 'completed' ? tr('Paid') + ' ' + when(o.completedAt) : o.note ?? '',
          state: (o.status === 'processing' ? 'now' : 'done') as 'now' | 'done',
        },
        o.status === 'refunded'
          ? { title: 'Refunded in full', sub: tr('Back to your original payment method. It can take 5 to 7 working days to show.'), state: 'done' as const }
          : { title: 'Challan cleared', sub: o.departmentRef ? tr('Department receipt no.') + ' ' + o.departmentRef : tr('You get the department receipt here'), state: (o.status === 'completed' ? 'done' : 'todo') as 'done' | 'todo' },
      ]
    : [{ title: o.status === 'cancelled' ? 'Payment cancelled' : 'Awaiting payment', sub: o.note || (o.status === 'cancelled' ? tr('This order was not completed.') : tr('Complete payment to process your challan.')), state: 'now' as const }];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="e-Challan receipt" sub={o.id} onBack={() => navigation.goBack()} />
      <Body>
        <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 22 }}>
          {!paid ? (
            <Clock size={48} color={o.status === 'cancelled' ? colors.muted : colors.orange} />
          ) : (
            <CircleCheck size={48} color={o.status === 'refunded' ? colors.orange : colors.green} />
          )}
          <T w="bold" size={18}>
            {o.status === 'completed'
              ? 'Challan paid'
              : o.status === 'refunded'
                ? 'Refunded'
                : o.status === 'cancelled'
                  ? 'Payment cancelled'
                  : o.status === 'awaiting_payment'
                    ? 'Awaiting payment'
                    : 'Payment successful'}
          </T>
          <T w="extrabold" size={28} raw>
            {inr(o.amounts.total)}
          </T>
          <T size={12.5} color={colors.muted} raw>
            {o.vehicle.number}
          </T>
        </Card>
        {o.status === 'processing' ? (
          <Note tone="gold" icon={Clock}>
            {tr('Your e-Challan will be paid to the traffic department within {h} hours. We will notify you with the receipt.', { h: o.payWithinHours })}
          </Note>
        ) : null}
        <Card>
          <Timeline steps={steps.map(s => ({ ...s, title: tr(s.title) }))} />
        </Card>
        <Card style={{ gap: 10 }}>
          {o.items.map(c => (
            <View key={c.id} style={{ gap: 2 }}>
              <BillRow label={c.offence} value={inr(c.amount)} raw />
              <T size={12} color={colors.muted} raw>
                {c.id + ' · ' + c.date}
              </T>
            </View>
          ))}
          <Divider />
          <BillRow label="Legal charges" value={inr(o.amounts.fee)} />
          {(o.amounts.platformFee ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(o.amounts.platformFee ?? 0)} /> : null}
          {(o.amounts.discount ?? 0) > 0 ? <BillRow label={tr('Offer') + (o.offer?.code ? ' ' + o.offer.code : '')} value={'−' + inr(o.amounts.discount ?? 0)} color={colors.green} raw /> : null}
          <BillRow label={tr('GST on charge') + ' (' + o.amounts.gstPercent + '%)'} value={inr(o.amounts.gst)} raw />
          <BillRow label="Total paid" value={inr(o.amounts.total)} strong />
        </Card>
        <Tap onPress={() => navigation.navigate('NewTicket', { topic: 'echallan', ref: o.id })} hitSlop={8}>
          <T w="semibold" size={12.5} color={colors.goldText} center>
            Need help with this payment? Contact support
          </T>
        </Tap>
      </Body>
      <BottomBar>
        <Button
          title="Done"
          onPress={() => {
            if (navigation.getState?.()?.routes?.some((r: any) => r.name === 'Challan')) navigation.popTo('Challan');
            else if (navigation.canGoBack()) navigation.goBack();
            else navigation.navigate(user?.role === 'advocate' ? 'AdvTabs' : 'ClientTabs');
          }}
        />
      </BottomBar>
    </View>
  );
}

/* ---------- GST filing ---------- */

type Gst = {
  id: string;
  returnType: string;
  gstin: string;
  businessName: string;
  period: string;
  contactPhone?: string;
  contactEmail?: string;
  note: string;
  docChecklist?: DocChecklistItem[];
  missingRequiredDocs?: { key: string; name: string }[];
  docOverride?: { reason: string; at: string } | null;
  docs: UploadedDoc[];
  status: 'draft' | 'requested' | 'in_review' | 'documents_needed' | 'filed' | 'closed';
  feeWaived?: boolean;
  refunded?: boolean;
  fee: { fee: number; platformFee?: number; discount?: number; gst: number; total: number; gstPercent: number } | null;
  offer?: { title: string; code: string | null; kind: string } | null;
  paid: boolean;
  paidAt: string | null;
  filedRef: string | null;
  ticket: string | null;
  createdAt: string;
};
const GST_PILL: Record<string, { label: string; tone: any }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  requested: { label: 'Requested', tone: 'neutral' },
  in_review: { label: 'In review', tone: 'blue' },
  documents_needed: { label: 'Documents needed', tone: 'orange' },
  filed: { label: 'Filed', tone: 'green' },
  closed: { label: 'Closed', tone: 'neutral' },
  doc_replaced: { label: 'Document replaced', tone: 'blue' },
  doc_removed: { label: 'Document removed', tone: 'orange' },
  override: { label: 'Admin override', tone: 'orange' },
};

function GstShell({ navigation, children }: { navigation: any; children: React.ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="GST filing" onBack={() => navigation.goBack()} />
      {children}
    </View>
  );
}

export function GstFiling({ navigation }: P) {
  const { meta, me } = useApp();
  useLang();
  const [page, setPage] = useState(1);
  const fetchLimit = Math.min(100, page * 20);
  const list = useApi<Gst[]>('/client/gst-filings?limit=' + fetchLimit + '&page=1', { keepPrevious: true });
  const gstItems = list.data ?? [];
  useLive({ 'gst:update': list.reload, reconnect: list.reload });
  const maxDocs = meta?.documentMaxCount ?? 15;
  const types: string[] = useMemo(
    () => (meta?.gstReturnTypes?.length ? meta.gstReturnTypes : ['GSTR-1', 'GSTR-3B', 'GSTR-9 (annual)', 'New GST registration']),
    [meta?.gstReturnTypes],
  );
  const [type, setType] = useState(() => (types.includes('GSTR-3B') ? 'GSTR-3B' : types[0]));
  useEffect(() => {
    if (types.length && !types.includes(type)) setType(types[0]);
  }, [types, type]);
  const [gstin, setGstin] = useState('');
  const [business, setBusiness] = useState('');
  const [period, setPeriod] = useState('');
  const [contactPhone, setContactPhone] = useState(() => me?.user?.phone ?? '');
  const [contactEmail, setContactEmail] = useState(() => me?.user?.email ?? '');
  const [note, setNote] = useState('');
  const [staged, setStaged] = useState<Record<string, StagedDoc | undefined>>({});
  const [extraUris, setExtraUris] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const draftIdRef = useRef('');
  const uploadedRef = useRef<Set<string>>(new Set());
  const isReg = type === 'New GST registration';
  const { items: gstDocs, loading: docsLoading, error: docsError, reload: reloadDocs } = useDynamicChecklist('gst', meta?.documentRequirements?.gst ?? []);
  const requiredDocs = isReg ? gstDocs.filter(d => d.required) : [];
  const missingReq = isReg ? requiredDocs.filter(d => !staged[d.key]?.uri) : [];
  const stagedChecklistUploads = isReg ? gstDocs.filter(d => staged[d.key]?.uri) : [];
  const overLimit = isReg && stagedChecklistUploads.length + extraUris.length > maxDocs;
  const contactOk = !isReg || (/^[6-9]\d{9}$/.test(contactPhone) && (!contactEmail.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())));
  const ok = isReg
    ? business.trim().length >= 2 && contactOk && !docsLoading && !docsError && !overLimit && missingReq.length === 0
    : /^[0-9]{2}[A-Z0-9]{13}$/.test(gstin) && period.trim().length >= 3;
  const submit = async () => {
    if (busy || !ok) return;
    setBusy(true);
    try {
      let g: Gst | null = null;
      if (!draftIdRef.current) {
        g = (
          await api('/client/gst-filings', {
            method: 'POST',
            body: {
              returnType: type,
              gstin: isReg ? '' : gstin,
              businessName: isReg ? business.trim() : '',
              period: isReg ? '' : period.trim(),
              contactPhone: isReg ? contactPhone : '',
              contactEmail: isReg ? contactEmail.trim() : '',
              note: note.trim(),
            },
          })
        ).data;
        draftIdRef.current = g!.id;
      }
      const reqId = draftIdRef.current;
      if (isReg) {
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
            await api('/client/gst-filings/' + reqId + '/documents', { method: 'POST', form });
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
        if (g?.status === 'draft' || requiredDocs.length > 0) {
          try {
            await api('/client/gst-filings/' + reqId + '/submit', { method: 'POST' });
          } catch (subErr: any) {
            if (subErr?.code !== 'ALREADY_SUBMITTED') throw subErr;
          }
        }
      }
      draftIdRef.current = '';
      uploadedRef.current.clear();
      setGstin('');
      setPeriod('');
      setNote('');
      setBusiness('');
      setStaged({});
      setExtraUris([]);
      navigation.navigate('GstDetail', { id: reqId });
    } catch (e) {
      toast.error(tr('Could not send'), errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title="GST filing" onBack={() => navigation.goBack()} />
      <Body>
        <View style={{ backgroundColor: colors.goldTint, borderRadius: 14, padding: 16, gap: 6 }}>
          <T w="serif" size={20} color={colors.ink}>
            GST filing, handled
          </T>
          <T size={13} color="#4A3A12" lh={19}>
            Share your GSTIN and documents. Our team files your returns and you track every step here. The service fee is shown before we start.
          </T>
        </View>
        {list.loading && gstItems.length === 0 ? (
          <Loading />
        ) : list.error && gstItems.length === 0 ? (
          <LoadError error={list.error} onRetry={list.reload} />
        ) : gstItems.length ? (
          <View style={{ gap: 10 }}>
            <T w="bold" size={16}>
              Your requests
            </T>
            {list.error ? <Note tone="orange">{list.error}</Note> : null}
            {gstItems.map(g => (
              <Card key={g.id} onPress={() => navigation.navigate('GstDetail', { id: g.id })} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <T w="bold" size={14} raw>
                    {g.id + ' · ' + g.returnType}
                  </T>
                  <Pill label={(GST_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).label} tone={(GST_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).tone} />
                </View>
                <T size={12.5} color={colors.muted} raw>
                  {[g.gstin || g.businessName, g.period, dateShort(ts(g.createdAt))].filter(Boolean).join(' · ')}
                </T>
                {g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' ? <Pill label={tr('Pay') + ' ' + inr(g.fee.total)} tone="gold" dot={false} /> : null}
                {g.feeWaived && g.status !== 'closed' ? <Pill label="Fee waived" tone="green" dot={false} /> : null}
              </Card>
            ))}
            {list.meta && gstItems.length < list.meta.total && fetchLimit < 100 ? (
              <Button title="Load more" small variant="line" loading={list.loading} onPress={() => setPage(p => p + 1)} />
            ) : null}
          </View>
        ) : null}
        <T w="bold" size={16}>
          New request
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {types.map(r => (
            <Chip
              key={r}
              label={r}
              active={type === r}
              onPress={() => {
                draftIdRef.current = '';
                uploadedRef.current.clear();
                setType(r);
              }}
            />
          ))}
        </View>
        {isReg ? (
          <>
            <Field label="Business name" value={business} onChangeText={setBusiness} maxLength={120} />
            <Field label="Contact mobile number" value={contactPhone} onChangeText={t => setContactPhone(t.replace(/\D/g, ''))} placeholder="10-digit mobile" keyboardType="phone-pad" maxLength={10} />
            <Field label="Contact email ID (optional)" value={contactEmail} onChangeText={setContactEmail} placeholder="Email address" keyboardType="email-address" autoCapitalize="none" maxLength={120} />
          </>
        ) : (
          <>
            <Field label="GSTIN" value={gstin} onChangeText={t => setGstin(t.toUpperCase().replace(/[^0-9A-Z]/g, ''))} placeholder="15-character GSTIN" maxLength={15} autoCapitalize="characters" />
            <Field label="Return period" value={period} onChangeText={setPeriod} placeholder="e.g. October 2026" maxLength={40} />
          </>
        )}
        <Field label="Anything we should know? (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />
        {(() => {
          const base = meta?.gstPricing?.fees?.[type];
          const pf = meta?.gstPricing?.platformFee ?? 0;
          const gstRateVal = meta?.rates?.gst ?? 0.18;
          const gstPct = Math.round(gstRateVal * 10000) / 100;
          if (base == null && pf <= 0) return null;
          const estGst = base != null ? Math.round((base + pf) * gstRateVal * 100) / 100 : null;
          const estTotal = base != null ? Math.round((base + pf + (estGst ?? 0)) * 100) / 100 : null;
          return (
            <Card style={{ gap: 6, backgroundColor: colors.surface2 }}>
              <T w="bold" size={12.5} color={colors.text2} raw>
                {tr('Pricing for') + ' ' + type}
              </T>
              <BillRow label="Service charge" value={base != null ? inr(base) : tr('Quoted after review')} raw />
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
        {isReg ? (
          <DocChecklistForm
            items={gstDocs}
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
        ) : (
          <T size={12} color={colors.muted}>
            You add your sales and purchase documents on the next screen.
          </T>
        )}
      </Body>
      <BottomBar>
        {overLimit ? (
          <T size={12} color={colors.red} center raw style={{ marginBottom: 6 }}>
            {tr('Maximum {n} documents allowed. Remove extra files to submit.', { n: maxDocs })}
          </T>
        ) : isReg && missingReq.length > 0 && !docsLoading ? (
          <T size={12} color={colors.muted} center raw style={{ marginBottom: 6 }}>
            {'Attach required: ' + missingReq.map(d => d.name).join(', ')}
          </T>
        ) : null}
        <Button title={draftIdRef.current ? 'Retry upload & submit' : 'Request GST filing'} disabled={!ok} loading={busy} onPress={submit} />
      </BottomBar>
    </View>
  );
}

export function GstDetail({ navigation, route }: P) {
  const { meta } = useApp();
  useLang();
  const id: string = route.params?.id;
  const { data: g, error, reload } = useApi<Gst>('/client/gst-filings/' + id);
  const { pay, sheet } = usePay();
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [preview, setPreview] = useState<{
    bill: { fee: number; platformFee: number; discount: number; gst: number; total: number; gstPercent: number };
    offer: CouponPreviewOffer;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  useLive({ 'gst:update': p => p.number === id && reload(), reconnect: reload });
  const canPreviewFee = !!(g && g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' && g.status !== 'draft' && ((g.missingRequiredDocs?.length ?? 0) === 0 || !!g.docOverride));
  const feeTotalKey = g?.fee?.total ?? null;
  useEffect(() => {
    if (!canPreviewFee) {
      setPreview(null);
      return;
    }
    let live = true;
    setPreviewBusy(true);
    api('/client/gst-filings/' + id + '/checkout' + (code ? '?code=' + encodeURIComponent(code) : ''))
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
  }, [id, canPreviewFee, feeTotalKey, code]);
  if (error) return <GstShell navigation={navigation}><LoadError error={error} onRetry={reload} /></GstShell>;
  if (!g) return <GstShell navigation={navigation}><Loading /></GstShell>;
  const maxDocs = meta?.documentMaxCount ?? 15;
  const uploadDoc = async (uri: string, name: string, requirementKey = '', replaceDocId = '') => {
    setUploading(true);
    try {
      const form = photoForm(uri);
      form.append('name', name);
      if (requirementKey) form.append('requirementKey', requirementKey);
      if (replaceDocId) form.append('replaceDocId', replaceDocId);
      await api('/client/gst-filings/' + id + '/documents', { method: 'POST', form });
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
      await api('/client/gst-filings/' + id + '/documents/' + docId, { method: 'DELETE' });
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
      await api('/client/gst-filings/' + id + '/submit', { method: 'POST' });
      toast.success(tr('Submitted'), tr('Your request was sent for review.'));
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
      const co = (await api('/client/gst-filings/' + id + '/checkout', { method: 'POST', body: code ? { code } : {} })).data;
      await pay(co);
      toast.success(tr('Paid'), tr('Our team starts the filing.'));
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
  const reviewed = !!(g.fee || g.paid || filed || ['in_review', 'documents_needed'].includes(g.status));
  const open = !filed && !closed;
  const missingCount = g.missingRequiredDocs?.length ?? 0;
  const docsBlocked = missingCount > 0 && !g.docOverride;
  const canDeleteDocs = !g.paid && !['filed', 'closed'].includes(g.status);
  const activeBill = preview?.bill ?? g.fee;
  const activeOffer = preview?.offer ?? null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <AppBar title={g.id + ' · ' + g.returnType} sub={(g.gstin || g.businessName) + (g.period ? ' · ' + g.period : '')} onBack={() => navigation.goBack()} right={<Pill label={(GST_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).label} tone={(GST_PILL[g.status] ?? { label: g.status, tone: 'neutral' as const }).tone} />} />
      <Body>
        {isDraft ? (
          <Card style={{ gap: 8, borderColor: colors.orange, borderWidth: 1 }}>
            <T w="bold" size={14}>
              Draft request — not submitted yet
            </T>
            <T size={12.5} color={colors.text2} raw>
              {missingCount > 0
                ? 'Upload remaining required documents (' + g.missingRequiredDocs!.map(m => m.name).join(', ') + ') below to submit.'
                : 'All required documents are uploaded. Submit now so our team can review your request.'}
            </T>
            <Button title="Submit request" loading={submitting} disabled={missingCount > 0} onPress={submitDraft} />
          </Card>
        ) : null}
        {g.status === 'documents_needed' ? <Note tone="orange">Our team needs more documents. Add or replace them below, or check the chat.</Note> : null}
        {g.fee && g.fee.total > 0 && !g.paid && !closed && !isDraft ? (
          <Card style={{ gap: 8, borderColor: colors.ink, borderWidth: 1.5 }}>
            <T w="bold" size={15}>
              Service fee
            </T>
            <BillRow label="GST filing fee" value={inr(activeBill!.fee)} />
            {(activeBill!.platformFee ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(activeBill!.platformFee ?? 0)} /> : null}
            {(preview?.bill?.discount ?? 0) > 0 ? <BillRow label={tr('Offer') + (activeOffer?.code ? ' ' + activeOffer.code : '')} value={'−' + inr(preview!.bill.discount)} color={colors.green} raw /> : null}
            <BillRow label={tr('GST') + ' ' + activeBill!.gstPercent + '%'} value={inr(activeBill!.gst)} raw />
            <Divider />
            <BillRow label="To pay" value={inr(activeBill!.total)} strong />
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
            <Button title={activeBill!.total === 0 ? 'Complete free with coupon' : tr('Pay') + ' ' + inr(activeBill!.total)} loading={paying} disabled={docsBlocked} onPress={payFee} />
            {docsBlocked ? <T size={12} color={colors.red}>Upload required documents before paying.</T> : null}
            {g.docOverride && missingCount > 0 ? <T size={12} color={colors.muted} raw>{'Document requirement overridden by team (' + g.docOverride.reason + ').'}</T> : null}
          </Card>
        ) : g.feeWaived && !closed ? (
          <Note tone="green">Fee waived — no payment required. Our team will proceed with your filing.</Note>
        ) : !g.fee && !closed && !isDraft ? (
          <Note tone="neutral">Awaiting admin fee quotation. We will notify you once the fee is set.</Note>
        ) : null}
        {g.filedRef ? <Note>{tr('Filed. Acknowledgement number (ARN):') + ' ' + g.filedRef}</Note> : null}
        <Card>
          <Timeline
            steps={[
              { title: isDraft ? tr('Draft') : tr('Requested'), sub: dateShort(ts(g.createdAt)), state: isDraft ? 'now' : 'done' },
              { title: tr('Team review and fee'), sub: g.feeWaived ? 'Fee waived (₹0)' : g.fee ? inr(g.fee.total) + ' · ' + tr(g.paid ? 'paid' : g.refunded ? 'refunded' : 'to pay') + ((g.fee.discount ?? 0) > 0 ? ' (' + inr(g.fee.discount!) + ' off' + (g.offer?.code ? ' · ' + g.offer.code : '') + ')' : '') : tr('Awaiting quotation'), state: isDraft ? 'todo' : g.fee || g.status === 'in_review' || filed ? 'done' : closed ? 'todo' : 'now' },
              { title: tr('Documents'), sub: tr('{n} added', { n: g.docs.length }), state: isDraft ? 'todo' : g.status === 'documents_needed' ? 'now' : filed || g.paid || reviewed ? 'done' : 'todo' },
              { title: closed && !g.filedRef ? tr('Closed') : tr('Filed'), sub: g.filedRef ? 'ARN ' + g.filedRef : closed ? tr(g.refunded ? 'Fee refunded' : 'Closed without filing') : undefined, state: filed || closed ? 'done' : g.paid || g.feeWaived ? 'now' : 'todo' },
            ]}
          />
        </Card>
        <DocChecklistDetail
          docChecklist={g.docChecklist}
          docs={g.docs}
          open={open}
          uploading={uploading}
          docBasePath={'/client/gst-filings/' + id + '/documents'}
          emptyText="Add your sales and purchase invoices, bank statements or registration papers."
          onUpload={uploadDoc}
          onDelete={canDeleteDocs ? deleteDoc : undefined}
          maxDocs={maxDocs}
        />
        {g.ticket ? (
          <Card onPress={() => navigation.navigate('Ticket', { id: g.ticket })} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <MessageCircle size={20} color={colors.goldText} />
            <T w="semibold" size={14} style={{ flex: 1 }}>
              Chat with our GST team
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

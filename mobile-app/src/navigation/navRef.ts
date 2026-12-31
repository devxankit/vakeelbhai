import { createNavigationContainerRef } from '@react-navigation/native';
import type { Me } from '../store/AppStore';
import { advocateRoute } from './routes';

export const navigationRef = createNavigationContainerRef<any>();

/** Navigate to the target screen for an in-app or push notification link. */
export function navigateToNoticeLink(
  link: { kind?: string; type?: string; id?: string | null } | null | undefined,
  role?: string | null,
  me?: Me | null,
) {
  if (!link || !navigationRef.isReady()) return;
  const kind = link.kind || link.type;
  const id = link.id ? String(link.id) : null;
  if (kind === 'request' && id) navigationRef.navigate('RequestDetail', { id });
  else if (kind === 'case' && id) navigationRef.navigate('CaseDetail', { id });
  else if (kind === 'ticket' && id) navigationRef.navigate('Ticket', { id });
  else if (kind === 'challan' && id) navigationRef.navigate('ChallanReceipt', { id });
  else if (kind === 'gst' && id) navigationRef.navigate('GstDetail', { id });
  else if (kind === 'itr' && id) navigationRef.navigate('ItrDetail', { id });
  else if (kind === 'transfer') navigationRef.navigate('CaseTransfers', { role: role === 'advocate' ? 'advocate' : 'client' });
  else if (kind === 'wallet') navigationRef.navigate(role === 'advocate' ? 'AdvTabs' : 'ClientTabs', { screen: role === 'advocate' ? 'AdvWallet' : 'Wallet' });
  else if (kind === 'membership') navigationRef.navigate('MembershipCard');
  else if (kind === 'verification') {
    const target = me?.kind === 'advocate' ? advocateRoute(me) : { name: 'Splash' };
    navigationRef.reset({ index: 0, routes: [target] });
  }
}

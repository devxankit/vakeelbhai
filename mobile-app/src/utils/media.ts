import { Linking } from 'react-native';
import { toast } from '../components/feedback';
import { launchCamera, launchImageLibrary, ImagePickerResponse } from 'react-native-image-picker';
import { tr } from '../i18n';

const OPTS = { mediaType: 'photo' as const, quality: 0.7 as const, maxWidth: 1600, maxHeight: 1600, saveToPhotos: false };

function pick(res: ImagePickerResponse, errorTitle: string): string | null {
  if (res.didCancel) return null;
  if (res.errorCode) {
    toast.error(errorTitle, res.errorMessage ?? res.errorCode);
    return null;
  }
  return res.assets?.[0]?.uri ?? null;
}

/** Opens the camera; returns a local file uri, or null if cancelled. */
export async function takePhoto(front = false) {
  return pick(await launchCamera({ ...OPTS, cameraType: front ? 'front' : 'back' }), tr('Could not open the camera'));
}

export async function choosePhoto() {
  return pick(await launchImageLibrary({ ...OPTS, selectionLimit: 1 }), tr('Could not open photos'));
}

/** WhatsApp support with a prefilled topic. The number is set by the admin (meta.supportWhatsApp). */
export function openWhatsApp(topic: string, number?: string) {
  const text = encodeURIComponent('Hi Vakeelbhai, I need help with: ' + topic);
  if (!number) {
    toast.info(tr('WhatsApp support'), tr('Our WhatsApp number is not set up yet. Please use the help desk in the app.'));
    return;
  }
  Linking.openURL('https://wa.me/' + number + '?text=' + text).catch(() => toast.error(tr('WhatsApp support'), tr('WhatsApp could not be opened on this phone.')));
}

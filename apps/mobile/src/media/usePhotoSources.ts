import { Alert, Linking } from 'react-native';
import type { MenuItem } from '../ui/ActionMenu';
import { useToast } from '../ui/Toast';
import { capturePhoto, type PhotoSource, type PickedPhoto } from './capture';

function askForSettings() {
  Alert.alert('Povolte přístup k fotoaparátu v Nastavení', 'Bez něj můžete fotku aspoň vybrat z galerie.', [
    { text: 'Zrušit', style: 'cancel' },
    { text: 'Otevřít Nastavení', onPress: () => void Linking.openSettings() },
  ]);
}

/** Menu items «Vyfotit» and «Vybrat z galerie»; `onPhoto` gets what was taken or chosen. */
export function usePhotoSources(): (onPhoto: (photo: PickedPhoto) => void) => readonly MenuItem[] {
  const toast = useToast();
  return (onPhoto) => {
    const take = async (source: PhotoSource) => {
      try {
        const result = await capturePhoto(source);
        if (result.kind === 'denied') askForSettings();
        if (result.kind === 'picked') onPhoto(result.photo);
      } catch {
        toast(source === 'camera' ? 'Fotoaparát se nepodařilo otevřít.' : 'Galerii se nepodařilo otevřít.');
      }
    };
    return [
      { label: 'Vyfotit', onPress: () => void take('camera') },
      { label: 'Vybrat z galerie', onPress: () => void take('library') },
    ];
  };
}

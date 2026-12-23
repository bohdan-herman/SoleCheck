import type { ListingDetail } from '@solecheck/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { useToast } from '../../ui/Toast';
import type { WizardStep } from './draft';
import { useSelling } from './useSelling';

/** Opens a step of the wizard over the current screen. */
export function useOpenWizard() {
  const router = useRouter();
  return (step: WizardStep, listingId: string) => {
    router.push({ pathname: `/sell/${step}`, params: { listingId } });
  };
}

type Texts = Partial<Record<ApiError['code'], string>>;

/**
 * What the owner can do with a listing outside the wizard, the same from C5,
 * P5 and U4. `openWizard` leads to a step of it once the listing is a draft.
 */
export function useListingActions(openWizard: (step: WizardStep, listingId: string) => void) {
  const toast = useToast();
  const { move, remove } = useSelling();
  const [busy, setBusy] = useState(false);

  /** A refusal is said in a toast; `onDone` leads away while the screen still counts as busy. */
  async function run(action: () => Promise<unknown>, onDone?: () => void, texts: Texts = {}): Promise<void> {
    setBusy(true);
    try {
      await action();
      onDone?.();
    } catch (error) {
      toast((error instanceof ApiError ? texts[error.code] : undefined) ?? errorNotice(error).text);
    } finally {
      setBusy(false);
    }
  }

  const reopen = (id: string, step: WizardStep): Promise<void> =>
    run(
      () => move(id, 'reopen'),
      () => {
        openWizard(step, id);
      },
    );

  return {
    busy,
    reopen,
    /** checking → draft, only while the check waits in the queue. */
    confirmUnsubmit: (id: string) => {
      Alert.alert('Zrušit odeslání?', 'Inzerát se vrátí mezi koncepty a fotky půjdou znovu upravit.', [
        { text: 'Nechat odeslané', style: 'cancel' },
        {
          text: 'Zrušit odeslání',
          style: 'destructive',
          onPress: () => {
            void run(
              () => move(id, 'unsubmit'),
              () => {
                openWizard('photos', id);
              },
              { invalid_state: 'Kontrola už začala, odeslání nelze zrušit.' },
            );
          },
        },
      ]);
    },
    confirmEditPhotos: (id: string) => {
      Alert.alert('Upravit fotky?', 'Inzerát zmizí z katalogu, dokud ho AI znovu nezkontroluje.', [
        { text: 'Zrušit', style: 'cancel' },
        { text: 'Upravit fotky', onPress: () => void reopen(id, 'photos') },
      ]);
    },
    confirmWithdraw: (id: string) => {
      Alert.alert(
        'Stáhnout inzerát z prodeje?',
        'Kupující ho přestanou vidět. Později ho můžete upravit a vrátit do prodeje.',
        [
          { text: 'Zrušit', style: 'cancel' },
          {
            text: 'Stáhnout z prodeje',
            style: 'destructive',
            onPress: () =>
              void run(() => move(id, 'withdraw'), undefined, {
                reserved: 'Inzerát se právě kupuje, teď ho stáhnout nelze.',
              }),
          },
        ],
      );
    },
    confirmRemoval: ({ id, status }: Pick<ListingDetail, 'id' | 'status'>, onRemoved?: () => void) => {
      const title = status === 'draft' ? 'Smazat koncept?' : 'Smazat inzerát?';
      Alert.alert(title, 'Tuto akci nelze vrátit.', [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Smazat',
          style: 'destructive',
          onPress: () => {
            void run(() => remove(id), onRemoved, {
              invalid_state: 'Inzerát s objednávkou nebo zprávami nelze smazat.',
            });
          },
        },
      ]);
    },
  };
}

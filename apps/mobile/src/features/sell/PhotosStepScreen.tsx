import type { AiCheck, ListingDetail, PhotoAngle } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { PHOTO_ANGLES } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { Alert, Linking, View } from 'react-native';
import { errorNotice } from '../../api/error-notice';
import { ANGLE_LABELS } from '../../labels/catalog';
import { capturePhoto, type PhotoSource } from '../../media/capture';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useActionMenu } from '../../ui/ActionMenu';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { DraftLoader } from './DraftLoader';
import { PhotoSlot } from './PhotoSlot';
import { usePhotoUploads } from './usePhotoUploads';
import { useSelling } from './useSelling';
import { WizardScreen } from './WizardScreen';

const COLUMNS = 2;
const ROWS = PHOTO_ANGLES.flatMap((_, index) =>
  index % COLUMNS === 0 ? [PHOTO_ANGLES.slice(index, index + COLUMNS)] : [],
);

const TIPS = [
  'Štítek je uvnitř boty na jazyku. Musí být čitelné SKU a velikost.',
  'Bez krabice? Vyfoťte boty na neutrálním pozadí s viditelným štítkem.',
] as const;

/** Photos the last check was not happy with, in words for the seller. */
export function photoRemarks(check: AiCheck | null | undefined): Partial<Record<PhotoAngle, string>> {
  const remarks: Partial<Record<PhotoAngle, string>> = {};
  for (const { angle, status, noteCs } of check?.angleChecks ?? []) {
    if (status === 'ok') continue;
    // The note is empty when the model's words are not fit to show (architecture.md § 9.4).
    remarks[angle] = noteCs === '' ? 'fotka není dost čitelná, zkuste ostřejší' : noteCs;
  }
  return remarks;
}

function askForSettings() {
  Alert.alert('Povolte přístup k fotoaparátu v Nastavení', 'Bez něj můžete fotku aspoň vybrat z galerie.', [
    { text: 'Zrušit', style: 'cancel' },
    { text: 'Otevřít Nastavení', onPress: () => void Linking.openSettings() },
  ]);
}

/** P3 Fotky (design.md § 6.3). */
export function PhotosStepScreen({ listingId }: { listingId: string }) {
  return (
    <DraftLoader listingId={listingId} step={3}>
      {(listing) => <PhotoGrid key={listing.id} listing={listing} />}
    </DraftLoader>
  );
}

function PhotoGrid({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const { menu, openMenu } = useActionMenu();
  const { removePhoto } = useSelling();
  const { uploads, replaced, lowResolution, add, send, forget } = usePhotoUploads(listing.id);
  const remarks = photoRemarks(listing.latestAiCheck);
  const params = { listingId: listing.id };

  const photoOf = (angle: PhotoAngle) => listing.photos.find((photo) => photo.angle === angle);
  const remarkOf = (angle: PhotoAngle) =>
    photoOf(angle) && !replaced.includes(angle) ? (remarks[angle] ?? null) : null;
  const done = listing.photos.length;
  const sending = Object.values(uploads).some((upload) => upload.phase === 'sending');

  async function take(angle: PhotoAngle, source: PhotoSource) {
    try {
      const result = await capturePhoto(source);
      if (result.kind === 'denied') askForSettings();
      if (result.kind === 'picked') await add(angle, result.photo);
    } catch {
      toast(source === 'camera' ? 'Fotoaparát se nepodařilo otevřít.' : 'Galerii se nepodařilo otevřít.');
    }
  }

  const chooseSource = (angle: PhotoAngle) => {
    openMenu({
      title: `Fotka: ${ANGLE_LABELS[angle]}`,
      items: [
        { label: 'Vyfotit', onPress: () => void take(angle, 'camera') },
        { label: 'Vybrat z galerie', onPress: () => void take(angle, 'library') },
      ],
    });
  };

  async function remove(angle: PhotoAngle) {
    try {
      await removePhoto(listing.id, angle);
      forget(angle);
    } catch (error) {
      toast(errorNotice(error).text);
    }
  }

  const press = (angle: PhotoAngle) => {
    const upload = uploads[angle];
    if (upload?.phase === 'failed' && upload.prepared) {
      void send(angle, upload.prepared);
      return;
    }
    const position = listing.photos.findIndex((photo) => photo.angle === angle);
    if (position < 0) {
      chooseSource(angle);
      return;
    }
    openMenu({
      title: `Fotka: ${ANGLE_LABELS[angle]}`,
      items: [
        {
          label: 'Zobrazit',
          onPress: () => {
            router.push({ pathname: '/listing/[id]/photos', params: { id: listing.id, photo: position } });
          },
        },
        {
          label: 'Nahradit',
          onPress: () => {
            chooseSource(angle);
          },
        },
        { label: 'Odebrat', danger: true, onPress: () => void remove(angle) },
      ],
    });
  };

  const notes = PHOTO_ANGLES.flatMap((angle) => {
    const upload = uploads[angle];
    const remark = remarkOf(angle);
    return [
      ...(upload?.phase === 'failed' ? [{ angle, danger: true, text: upload.message }] : []),
      ...(remark === null ? [] : [{ angle, danger: false, text: remark }]),
      ...(lowResolution.includes(angle)
        ? [{ angle, danger: false, text: 'fotka má nízké rozlišení, detaily nemusí být vidět' }]
        : []),
    ];
  });

  return (
    <WizardScreen
      step={3}
      testID="sell-photos"
      onBack={() => {
        router.dismissTo({ pathname: '/sell/details', params });
      }}
      footer={
        <BottomBar
          primary={
            <Button
              testID="photos-continue"
              label="Pokračovat"
              disabled={!online || sending || done < PHOTO_ANGLES.length}
              onPress={() => {
                router.push({ pathname: '/sell/summary', params });
              }}
            />
          }
        >
          <Text variant="footnote" tone="secondary" align="center" testID="photo-count">
            {online ? `${done} ze ${PHOTO_ANGLES.length}` : OFFLINE_HINT}
          </Text>
        </BottomBar>
      }
    >
      <View style={{ gap: spacing[1] }}>
        <Text variant="title2" accessibilityRole="header">
          Nafoťte 6 povinných fotek
        </Text>
        <Text variant="footnote" tone="secondary">
          Dobré světlo, celá bota v záběru, bez filtrů.
        </Text>
      </View>
      <View style={{ gap: layout.gridGap }}>
        {ROWS.map((row) => (
          <View key={row[0]} style={{ flexDirection: 'row', gap: layout.gridGap }}>
            {row.map((angle) => (
              <PhotoSlot
                key={angle}
                angle={angle}
                uri={photoOf(angle)?.thumbUrl ?? null}
                upload={uploads[angle]}
                remark={remarkOf(angle)}
                disabled={!online}
                onPress={() => {
                  press(angle);
                }}
              />
            ))}
          </View>
        ))}
      </View>
      {notes.length > 0 ? (
        <View testID="photo-notes" style={{ gap: spacing[1] }}>
          {notes.map(({ angle, danger, text }) => (
            <Text key={`${angle}-${text}`} variant="footnote" tone={danger ? 'danger' : 'primary'}>
              {`${ANGLE_LABELS[angle]}: ${text}`}
            </Text>
          ))}
        </View>
      ) : null}
      <View style={{ gap: spacing[2] }}>
        {TIPS.map((tip) => (
          <Text key={tip} variant="footnote" tone="secondary">
            {tip}
          </Text>
        ))}
      </View>
      {menu}
    </WizardScreen>
  );
}

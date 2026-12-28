import type { PhotoAngle } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useMediaSource } from '../../auth/useMediaSource';
import { ANGLE_LABELS } from '../../labels/catalog';
import { CameraIcon, CheckIcon, CircleAlertIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { AngleGlyph } from './AngleGlyph';
import type { SlotUpload } from './usePhotoUploads';

const GLYPH = 72;
const MARK = 24;

type Props = {
  angle: PhotoAngle;
  /** For a photo that is none of the six angles. */
  title?: string;
  /** The photo on the server. */
  uri: string | null;
  upload: SlotUpload | undefined;
  /** What the last check said about this photo. */
  remark: string | null;
  disabled: boolean;
  onPress: () => void;
};

function spokenState({ uri, upload, remark }: Pick<Props, 'uri' | 'upload' | 'remark'>): string {
  if (upload?.phase === 'sending') return 'nahrává se';
  if (upload?.phase === 'chosen') return 'vybráno';
  if (upload?.phase === 'failed') return `nenahráno, ${upload.message}`;
  if (uri === null) return 'prázdné';
  return remark === null ? 'nahráno' : `nahráno, upozornění: ${remark}`;
}

/** design.md § 8.7: one of the six required photos, or the one of a model, with the state of its upload. */
export function PhotoSlot({ angle, title, uri, upload, remark, disabled, onPress }: Props) {
  const colors = useColors();
  const name = title ?? ANGLE_LABELS[angle];
  const shown = upload?.uri ?? uri;
  const source = useMediaSource(shown ?? '', true);
  const sending = upload?.phase === 'sending';
  const failed = upload?.phase === 'failed';
  const mark = remark === null ? colors.success : colors.warning;
  return (
    <Pressable
      testID={`slot-${angle}`}
      accessibilityRole="button"
      accessibilityLabel={`${title ?? `Fotka ${name}`}, ${spokenState({ uri, upload, remark })}`}
      accessibilityHint={
        failed ? 'Zkusí to znovu' : shown === null ? 'Vyfotit nebo vybrat z galerie' : 'Možnosti fotky'
      }
      accessibilityState={{ disabled: disabled || sending, busy: sending }}
      disabled={disabled || sending}
      onPress={onPress}
      style={{
        flex: 1,
        aspectRatio: 1,
        borderRadius: radius.lg,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: shown === null ? 'transparent' : colors.bg.photo,
        ...(shown === null
          ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border.strong }
          : {}),
      }}
    >
      {shown === null ? (
        <View style={{ alignItems: 'center', gap: spacing[2], paddingBottom: spacing[6] }}>
          <AngleGlyph angle={angle} width={GLYPH} color={colors.text.tertiary} />
          <CameraIcon
            size={layout.iconSize.md}
            strokeWidth={layout.iconStroke}
            color={colors.text.secondary}
          />
        </View>
      ) : (
        <Image
          testID={`slot-${angle}-image`}
          source={source}
          cachePolicy="memory"
          contentFit="cover"
          accessible={false}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
      )}
      {sending || failed ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.bg.scrim,
          }}
        >
          {sending ? (
            <ActivityIndicator color={colors.accent.solid} />
          ) : (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing[1],
                paddingHorizontal: spacing[2],
                paddingVertical: spacing[1],
                borderRadius: radius.full,
                backgroundColor: colors.bg.raised,
              }}
            >
              <CircleAlertIcon
                size={layout.iconSize.sm}
                strokeWidth={layout.iconStroke}
                color={colors.danger.text}
              />
              <Text variant="caption" tone="danger">
                Zkusit znovu
              </Text>
            </View>
          )}
        </View>
      ) : null}
      <View
        style={{
          position: 'absolute',
          left: spacing[2],
          bottom: spacing[2],
          borderRadius: radius.full,
          backgroundColor: colors.bg.raised,
          paddingHorizontal: spacing[2],
          paddingVertical: spacing[0.5],
        }}
      >
        <Text variant="caption">{name}</Text>
      </View>
      {uri !== null && !upload ? (
        <View
          testID={remark === null ? `slot-${angle}-done` : `slot-${angle}-remark`}
          style={{
            position: 'absolute',
            top: spacing[2],
            right: spacing[2],
            width: MARK,
            height: MARK,
            borderRadius: radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: mark.solid,
          }}
        >
          {remark === null ? (
            <CheckIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={mark.onSolid} />
          ) : (
            <Text variant="badge" color={mark.onSolid}>
              !
            </Text>
          )}
        </View>
      ) : null}
    </Pressable>
  );
}

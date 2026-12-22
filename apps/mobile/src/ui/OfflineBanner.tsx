import { layout, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { useOnline } from '../net/online';
import { WifiOffIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

/** design.md § 5: under the header while there is no network; what is on screen comes from memory. */
export function OfflineBanner() {
  const colors = useColors();
  if (useOnline()) return null;
  return (
    <View
      testID="offline-banner"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
        paddingHorizontal: layout.gutter,
        paddingVertical: spacing[2],
        backgroundColor: colors.warning.subtle,
      }}
    >
      <WifiOffIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors.warning.text} />
      <View style={{ flex: 1 }}>
        <Text variant="footnote" color={colors.warning.text}>
          Jste offline. Zobrazujeme uložená data.
        </Text>
      </View>
    </View>
  );
}

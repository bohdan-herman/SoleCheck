import { radius } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

/** «Jana Nováková» → «JN»; one word → its first letter. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/** The initials fit the circle. */
function textVariant(size: number) {
  if (size < 32) return 'badge';
  return size < 56 ? 'bodyStrong' : 'title2';
}

/** design.md P6: no photo = initials on a neutral background. */
export function Avatar({ name, size = 56 }: { name: string; size?: number }) {
  const colors = useColors();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: radius.full,
        backgroundColor: colors.bg.control,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text variant={textVariant(size)}>{initials(name)}</Text>
    </View>
  );
}

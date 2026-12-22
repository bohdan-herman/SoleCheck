import { layout, radius, spacing } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import { CheckIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

const BOX = 24;

type Props = {
  label: string;
  /** Second line, e.g. a SKU. */
  detail?: string;
  /** At the end of the row, e.g. a number of listings. */
  meta?: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
};

function spoken({ label, detail, meta }: Props): string {
  return [label, detail, meta].filter((part) => part !== undefined).join(', ');
}

const ROW = {
  minHeight: layout.buttonHeight.lg,
  flexDirection: 'row',
  alignItems: 'center',
  gap: spacing[3],
} as const;

/** One of several rows: the chosen one has a check (C3, years in C2). */
export function RadioRow(props: Props) {
  const colors = useColors();
  const { label, selected, onPress, testID } = props;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={spoken(props)}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{ ...ROW, justifyContent: 'space-between' }}
    >
      <Text variant={selected ? 'bodyStrong' : 'body'}>{label}</Text>
      {selected ? (
        <CheckIcon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={colors.text.primary} />
      ) : null}
    </Pressable>
  );
}

/** Any number of rows (brands and models in C2). */
export function CheckboxRow(props: Props) {
  const colors = useColors();
  const { label, detail, meta, selected, onPress, testID } = props;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={spoken(props)}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={ROW}
    >
      <View
        style={{
          width: BOX,
          height: BOX,
          borderRadius: radius.xs,
          borderWidth: 1.5,
          borderColor: selected ? colors.selected.bg : colors.border.strong,
          backgroundColor: selected ? colors.selected.bg : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected ? (
          <CheckIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors.selected.fg} />
        ) : null}
      </View>
      <View style={{ flex: 1, paddingVertical: spacing[2] }}>
        <Text>{label}</Text>
        {detail ? (
          <Text variant="footnote" tone="secondary">
            {detail}
          </Text>
        ) : null}
      </View>
      {meta ? (
        <Text variant="subhead" tone="secondary">
          {meta}
        </Text>
      ) : null}
    </Pressable>
  );
}

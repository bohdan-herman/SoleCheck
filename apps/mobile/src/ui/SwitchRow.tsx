import { layout, spacing } from '@solecheck/design/tokens';
import { Switch, View } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

type Props = {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  testID?: string;
};

/** design.md § 10: the switch of the system in our colours, with its label before it. */
export function SwitchRow({ label, value, onChange, disabled = false, testID }: Props) {
  const colors = useColors();
  return (
    <View
      style={{
        minHeight: layout.buttonHeight.lg,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
      }}
    >
      <View style={{ flex: 1 }}>
        <Text>{label}</Text>
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.text.primary }}
      />
    </View>
  );
}

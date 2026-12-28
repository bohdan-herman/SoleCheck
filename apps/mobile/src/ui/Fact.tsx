import { View } from 'react-native';
import { Text } from './Text';

/** A value under its name, met by a screen reader as one thing. */
export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View accessible>
      <Text variant="footnote" tone="secondary">
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

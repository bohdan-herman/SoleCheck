import { spacing } from '@solecheck/design/tokens';
import { setStringAsync } from 'expo-clipboard';
import { View } from 'react-native';
import { errorNotice } from '../api/error-notice';
import { IconButton } from './IconButton';
import { CopyIcon } from './icons';
import { Text } from './Text';
import { useToast } from './Toast';

type Props = {
  label: string;
  value: string;
  /** What is copied when it is not what is shown, e.g. without the spaces. */
  copied?: string;
};

/** Something to be written on a parcel, or into a form of a carrier or a bank. */
export function Copyable({ label, value, copied = value }: Props) {
  const toast = useToast();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
      <View accessible style={{ flex: 1 }}>
        <Text variant="footnote" tone="secondary">
          {label}
        </Text>
        <Text>{value}</Text>
      </View>
      <IconButton
        testID={`copy-${label}`}
        icon={CopyIcon}
        label={`Kopírovat, ${label}`}
        onPress={() => {
          setStringAsync(copied).catch((error: unknown) => {
            toast(errorNotice(error).text);
          });
        }}
      />
    </View>
  );
}

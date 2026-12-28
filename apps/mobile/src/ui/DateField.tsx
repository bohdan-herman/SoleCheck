import DateTimePicker from '@react-native-community/datetimepicker';
import { spacing } from '@solecheck/design/tokens';
import { formatDate, parseDay, toDay } from '@solecheck/domain';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { ListRow } from './ListRow';
import { TextButton } from './TextButton';
import { useUiTheme } from './theme';

type Props = {
  label: string;
  /** «2021-03-10», or nothing. */
  value: string | null;
  onChange: (day: string | null) => void;
  testID: string;
};

/** A day that may be left out (design.md § 10): the calendar of the system, in place on iOS, a dialog on Android. */
export function DateField({ label, value, onChange, testID }: Props) {
  const { scheme } = useUiTheme();
  const [isOpen, setIsOpen] = useState(false);
  const isDialog = Platform.OS === 'android';
  return (
    <View style={{ gap: spacing[2] }}>
      <ListRow
        testID={testID}
        label={label}
        {...(value === null ? {} : { value: formatDate(parseDay(value)) })}
        onPress={() => {
          setIsOpen(!isOpen);
        }}
      />
      {isOpen ? (
        <DateTimePicker
          testID={`${testID}-picker`}
          mode="date"
          value={value === null ? new Date() : parseDay(value)}
          onValueChange={(_event, date) => {
            if (isDialog) setIsOpen(false);
            onChange(toDay(date));
          }}
          onDismiss={() => {
            if (isDialog) setIsOpen(false);
          }}
          {...(isDialog ? {} : { display: 'inline' as const, locale: 'cs-CZ', themeVariant: scheme })}
        />
      ) : null}
      {value === null ? null : (
        <TextButton
          testID={`${testID}-clear`}
          label="Odebrat"
          spokenLabel={`Odebrat, ${label}`}
          onPress={() => {
            onChange(null);
          }}
        />
      )}
    </View>
  );
}

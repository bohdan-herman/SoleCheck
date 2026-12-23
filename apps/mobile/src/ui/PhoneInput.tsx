import { Input } from './Input';

const CZECH_PREFIX = '+420';

/** «+420777123456» → «777 123 456» in the field; other countries keep their prefix. */
export function phoneForField(phone: string | null): string {
  if (!phone) return '';
  const czech = /^\+420(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return czech ? `${czech[1] ?? ''} ${czech[2] ?? ''} ${czech[3] ?? ''}` : phone;
}

type Props = {
  value: string;
  onChangeText: (value: string) => void;
  error?: string | undefined;
  editable?: boolean;
  testID?: string;
};

/** «Telefon» of U9 and K2: Czech numbers without the prefix, others with it; `normalizePhone` reads both. */
export function PhoneInput(props: Props) {
  const typed = props.value.trim();
  const hasPrefix = typed.startsWith('+') || typed.startsWith('00');
  return (
    <Input
      {...props}
      label="Telefon"
      helper="Např. 777 123 456. Zahraniční číslo zadejte i s předvolbou."
      prefix={hasPrefix ? undefined : CZECH_PREFIX}
      keyboardType="phone-pad"
      autoComplete="tel"
      textContentType="telephoneNumber"
    />
  );
}

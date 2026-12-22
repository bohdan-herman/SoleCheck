/**
 * Phone numbers are stored in E.164 (architecture.md § 5.1). Czech users type
 * their nine-digit number with spaces («777 123 456»); the app adds +420
 * (plan.md M1.6). Shared by the app (U9, K2) and the Worker.
 */
export const E164_PATTERN = /^\+[1-9][0-9]{7,14}$/;

const CZECH_PREFIX = '+420';
const SEPARATORS = /[\s\-().]/g;

/** E.164 for what a user typed, or null when it cannot be a phone number. */
export function normalizePhone(input: string): string | null {
  const compact = input.replace(SEPARATORS, '');
  let candidate: string;
  if (/^[0-9]{9}$/.test(compact)) candidate = `${CZECH_PREFIX}${compact}`;
  else if (compact.startsWith('00')) candidate = `+${compact.slice(2)}`;
  else candidate = compact;
  return E164_PATTERN.test(candidate) ? candidate : null;
}

/** «+420777123456» → «+420 777 123 456» for display; other countries stay as stored. */
export function formatPhone(e164: string): string {
  const czech = /^\+420([0-9]{3})([0-9]{3})([0-9]{3})$/.exec(e164);
  return czech ? `${CZECH_PREFIX} ${czech[1] ?? ''} ${czech[2] ?? ''} ${czech[3] ?? ''}` : e164;
}

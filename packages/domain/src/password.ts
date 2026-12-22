/**
 * Password rules shared by the app forms and the Worker (architecture.md § 10.2).
 * The list of common passwords lives in `./password-blocklist.ts`, a separate
 * entry point, so the mobile bundle does not carry 10 000 strings it never uses.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordLengthProblem = 'too_short' | 'too_long';

/** Length is counted in UTF-16 code units, the same way zod's `.min()` / `.max()` count. */
export function passwordLengthProblem(password: string): PasswordLengthProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'too_short';
  if (password.length > PASSWORD_MAX_LENGTH) return 'too_long';
  return null;
}

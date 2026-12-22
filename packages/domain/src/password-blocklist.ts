import { passwordLengthProblem, type PasswordLengthProblem } from './password.ts';
import { COMMON_PASSWORDS_DATA } from './password-blocklist.data.ts';

let commonPasswords: ReadonlySet<string> | null = null;

/** Built on first use: most requests never check a new password. */
function blocklist(): ReadonlySet<string> {
  commonPasswords ??= new Set(COMMON_PASSWORDS_DATA.split('\n'));
  return commonPasswords;
}

/** Case-insensitive: «Qwertyuiop» is as weak as «qwertyuiop». */
export function isCommonPassword(password: string): boolean {
  return blocklist().has(password.toLowerCase());
}

export type NewPasswordProblem = PasswordLengthProblem | 'common';

/** The full policy for a password a user chooses (registration, reset, change). */
export function newPasswordProblem(password: string): NewPasswordProblem | null {
  return passwordLengthProblem(password) ?? (isCommonPassword(password) ? 'common' : null);
}

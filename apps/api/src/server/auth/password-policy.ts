import { newPasswordProblem } from '@solecheck/domain/password-blocklist';
import { ApiError } from '../security/errors.ts';

/** 422 `weak_password` for a common password; the contract schema has already checked the length. */
export function assertStrongPassword(password: string): void {
  if (newPasswordProblem(password) !== null) throw new ApiError(422, 'weak_password');
}

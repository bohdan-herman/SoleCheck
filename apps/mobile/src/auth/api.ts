import {
  AuthSession,
  Me,
  type ChangePasswordInput,
  type DeleteMeInput,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type UpdateMeInput,
} from '@solecheck/contracts';
import { requestJson, requestNoContent } from '../api/client';

/** The `/auth/*` and `/me` operations of docs/api.yaml, parsed with the shared contracts. */
export function registerAccount(input: RegisterInput): Promise<AuthSession> {
  return requestJson('/auth/register', AuthSession, { method: 'POST', body: input });
}

export function signInWithPassword(input: LoginInput): Promise<AuthSession> {
  return requestJson('/auth/login', AuthSession, { method: 'POST', body: input });
}

export function signOutSession(token: string, pushToken: string | null): Promise<void> {
  const body = pushToken === null ? {} : { pushToken };
  return requestNoContent('/auth/logout', { method: 'POST', token, body });
}

export function fetchMe(token: string): Promise<Me> {
  return requestJson('/me', Me, { token });
}

export function requestVerificationCode(token: string): Promise<void> {
  return requestNoContent('/auth/email/verify/request', { method: 'POST', token });
}

export function confirmVerificationCode(token: string, code: string): Promise<Me> {
  return requestJson('/auth/email/verify/confirm', Me, { method: 'POST', token, body: { code } });
}

export function requestPasswordReset(input: ForgotPasswordInput): Promise<void> {
  return requestNoContent('/auth/password/forgot', { method: 'POST', body: input });
}

export function resetPasswordWithCode(input: ResetPasswordInput): Promise<void> {
  return requestNoContent('/auth/password/reset', { method: 'POST', body: input });
}

export function updateProfile(token: string, input: UpdateMeInput): Promise<Me> {
  return requestJson('/me', Me, { method: 'PATCH', token, body: input });
}

export function deleteOwnAccount(token: string, input: DeleteMeInput): Promise<void> {
  return requestNoContent('/me', { method: 'DELETE', token, body: input });
}

export function changeOwnPassword(token: string, input: ChangePasswordInput): Promise<void> {
  return requestNoContent('/auth/password/change', { method: 'POST', token, body: input });
}

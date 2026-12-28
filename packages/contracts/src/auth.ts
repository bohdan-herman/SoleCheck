import {
  CODE_CHALLENGE_PATTERN,
  CODE_VERIFIER_PATTERN,
  E164_PATTERN,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@solecheck/domain';
import { z } from 'zod';
import { UserRole, Uuid } from './common.ts';

/**
 * Requests and responses of the auth and `/me` operations of docs/api.yaml.
 * Request schemas are strict where api.yaml says `additionalProperties: false`:
 * an unknown field (e.g. `role`) is a 400, never silently ignored.
 */

export const Email = z.email().max(255);

/** A password a user chooses (registration, reset, change); the common-password check runs on the server. */
export const NewPassword = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** A password a user types to prove who they are; no length floor, so old passwords keep working. */
const CurrentPassword = z.string().min(1).max(PASSWORD_MAX_LENGTH);

export const PersonName = z.string().trim().min(2).max(100);

export const Phone = z.string().regex(E164_PATTERN);

export const OneTimeCode = z.string().regex(/^[0-9]{6}$/);

export const RegisterInput = z.strictObject({
  email: Email,
  password: NewPassword,
  name: PersonName,
  acceptTerms: z.literal(true),
});
export type RegisterInput = z.infer<typeof RegisterInput>;

export const LoginInput = z.strictObject({ email: Email, password: CurrentPassword });
export type LoginInput = z.infer<typeof LoginInput>;

export const LogoutInput = z.object({ pushToken: z.string().max(255).optional() });
export type LogoutInput = z.infer<typeof LogoutInput>;

export const VerifyEmailInput = z.strictObject({ code: OneTimeCode });
export type VerifyEmailInput = z.infer<typeof VerifyEmailInput>;

export const ForgotPasswordInput = z.strictObject({ email: Email });
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordInput>;

export const ResetPasswordInput = z.strictObject({
  email: Email,
  code: OneTimeCode,
  newPassword: NewPassword,
});
export type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

export const ChangePasswordInput = z.strictObject({
  currentPassword: CurrentPassword,
  newPassword: NewPassword,
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;

/** `GET /auth/google/start` query (architecture.md § 10.3). */
export const GoogleStartQuery = z.object({
  redirect_uri: z.string().min(1).max(300),
  code_challenge: z.string().regex(CODE_CHALLENGE_PATTERN),
  code_challenge_method: z.literal('S256'),
  /** Only confirms that this user is still there (§ 10.5): no other account is signed in, linked or created. */
  reauth_user_id: Uuid.optional(),
});
export type GoogleStartQuery = z.infer<typeof GoogleStartQuery>;

export const ExchangeInput = z.strictObject({
  code: z.string().min(43).max(64),
  codeVerifier: z.string().regex(CODE_VERIFIER_PATTERN),
});
export type ExchangeInput = z.infer<typeof ExchangeInput>;

export const AuthProvider = z.enum(['credential', 'google']);
export type AuthProvider = z.infer<typeof AuthProvider>;

/** api.yaml `Me`: the signed-in user's own profile. */
export const Me = z.object({
  id: Uuid,
  email: z.email(),
  emailVerified: z.boolean(),
  name: z.string(),
  phone: z.string().nullable(),
  role: UserRole,
  hasPassword: z.boolean(),
  providers: z.array(AuthProvider),
  createdAt: z.iso.datetime({ offset: true }),
});
export type Me = z.infer<typeof Me>;

/** api.yaml `AuthSession`: the bearer token goes to SecureStore and nowhere else. */
export const AuthSession = z.object({
  token: z.string().min(1),
  expiresAt: z.iso.datetime({ offset: true }),
  user: Me,
});
export type AuthSession = z.infer<typeof AuthSession>;

/** `PATCH /me`: name and phone only; anything else (role, email) is rejected (mass assignment). */
export const UpdateMeInput = z
  .strictObject({ name: PersonName.optional(), phone: Phone.nullable().optional() })
  .refine((input) => Object.keys(input).length > 0, { error: 'Nothing to update' });
export type UpdateMeInput = z.infer<typeof UpdateMeInput>;

/** `DELETE /me`: the password of an account that has one; with Google alone a fresh sign-in counts instead. */
export const DeleteMeInput = z.strictObject({ password: CurrentPassword.optional() });
export type DeleteMeInput = z.infer<typeof DeleteMeInput>;

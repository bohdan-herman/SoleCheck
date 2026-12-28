import type { Me, ResetPasswordInput } from '@solecheck/contracts';
import { withRequestContext, withSystemContext } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import type { RequestServices } from '../services.ts';
import { actorOf, type AuthContext } from './context.ts';
import { libraryErrorCode } from './library-errors.ts';
import { loginFailuresOf } from './login-attempts.ts';
import { takeMailQuota } from './mail-quota.ts';
import { getMe } from './me.ts';
import { assertStrongPassword } from './password-policy.ts';
import { quotaSpent, returnQuota } from './quota.ts';

/**
 * E-mail codes (architecture.md § 10.2): verification of the address and
 * password reset, 6 digits, 15 minutes, 5 attempts, stored as a keyed hash
 * (configured in better-auth.ts). Every mail first takes one from the
 * address's quotas (mail-quota.ts).
 */
const OTP_ERRORS: Readonly<Record<string, 'invalid_code' | 'code_expired' | 'too_many_attempts'>> = {
  INVALID_OTP: 'invalid_code',
  OTP_EXPIRED: 'code_expired',
  TOO_MANY_ATTEMPTS: 'too_many_attempts',
  // A reset for an address without an account: the same answer as a wrong code.
  USER_NOT_FOUND: 'invalid_code',
};

/** 422 with the api.yaml code for a failed code check, or null for any other error. */
function otpError(error: unknown): ApiError | null {
  const code = libraryErrorCode(error);
  const mapped = code === null ? undefined : OTP_ERRORS[code];
  return mapped ? new ApiError(422, mapped) : null;
}

type CodePurpose = 'email-verification' | 'forget-password';

/** Null when the code is on its way, or the seconds to wait when the address has had enough of them. */
async function sendCode(
  services: RequestServices,
  email: string,
  purpose: CodePurpose,
): Promise<number | null> {
  const wait = await takeMailQuota(services.prisma, email);
  if (wait !== null) return wait;
  if (purpose === 'forget-password') {
    await services.auth.api.requestPasswordResetEmailOTP({ body: { email } });
  } else {
    await services.auth.api.sendVerificationOTP({ body: { email, type: purpose } });
  }
  return null;
}

/** After registration: a spent quota is not an error there, the user can ask again from A3. */
export async function sendFirstVerificationCode(services: RequestServices, email: string): Promise<void> {
  await sendCode(services, email.toLowerCase(), 'email-verification');
}

/** `POST /auth/email/verify/request` → 202; nothing is sent once the address is verified. */
export async function requestEmailVerification(services: RequestServices, ctx: AuthContext): Promise<void> {
  if (ctx.emailVerified) return;
  const wait = await sendCode(services, ctx.email, 'email-verification');
  if (wait !== null) throw quotaSpent(wait);
}

/** `POST /auth/email/verify/confirm` → the updated profile. */
export async function confirmEmailVerification(
  services: RequestServices,
  ctx: AuthContext,
  code: string,
): Promise<Me> {
  if (!ctx.emailVerified) {
    try {
      await services.auth.api.verifyEmailOTP({ body: { email: ctx.email, otp: code } });
    } catch (error) {
      throw otpError(error) ?? error;
    }
  }
  return withRequestContext(services.prisma, actorOf(ctx), (tx) => getMe(tx, ctx.userId));
}

/** `POST /auth/password/forgot` → 202 whether the address has an account or not. */
export async function forgotPassword(services: RequestServices, email: string): Promise<void> {
  const wait = await sendCode(services, email.toLowerCase(), 'forget-password');
  if (wait !== null) throw quotaSpent(wait);
}

/** `POST /auth/password/reset` → every session of the user is revoked (Better Auth option), its sockets close and its push tokens go. */
export async function resetPassword(services: RequestServices, input: ResetPasswordInput): Promise<void> {
  assertStrongPassword(input.newPassword);
  const email = input.email.toLowerCase();
  try {
    await services.auth.api.resetPasswordEmailOTP({
      body: { email, otp: input.code, password: input.newPassword },
    });
  } catch (error) {
    throw otpError(error) ?? error;
  }
  // Whoever was locked out by somebody else's guessing gets in with the new password.
  await returnQuota(services.prisma, await loginFailuresOf(email));
  const user = await withSystemContext(services.prisma, async (tx) => {
    const found = await tx.user.findFirst({ where: { email }, select: { id: true } });
    if (found) await tx.pushToken.deleteMany({ where: { userId: found.id } });
    return found;
  });
  if (user) await services.delivery.hub.disconnectAll(user.id);
}

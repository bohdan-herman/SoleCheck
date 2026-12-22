import { ERROR_MESSAGES_CS, type ApiErrorCode } from '@solecheck/contracts';
import type { z } from 'zod';
import { ApiError, GENERIC_ERROR_CS, NetworkError } from '../../api/client';

/**
 * Czech texts of the auth screens (design.md § 6.1, § 6.9). The app shows its
 * own text per `code`; the server's `message` only for codes it does not know.
 */
export const AUTH_TEXTS = {
  invalidCredentials: 'Nesprávný e-mail nebo heslo.',
  googleAccount: 'Tento účet používá přihlášení přes Google.',
  emailTaken: 'Účet s tímto e-mailem už existuje.',
  weakPassword: 'Toto heslo je příliš běžné. Zvolte jiné.',
  invalidCode: 'Kód není správný.',
  codeExpired: 'Platnost kódu vypršela. Pošlete si nový.',
  tooManyAttempts: 'Příliš mnoho pokusů. Pošlete si nový kód.',
  verifyLater: 'Ověřte prosím e-mail, než začnete nakupovat nebo prodávat.',
  passwordChanged: 'Heslo změněno. Přihlaste se.',
  resetSent: 'Pokud účet existuje, kód je na cestě.',
  sessionExpired: 'Přihlášení vypršelo. Přihlaste se znovu.',
  googleFailed: 'Přihlášení přes Google se nezdařilo. Zkuste to znovu.',
  googleUnverified:
    'Účet s tímto e-mailem už existuje, ale e-mail není ověřený. Přihlaste se e-mailem a heslem, nebo si nastavte nové heslo.',
  phoneInvalid: 'Zadejte platné telefonní číslo, např. 777 123 456.',
} as const;

function minutes(seconds: number | null): number {
  return Math.max(1, Math.ceil((seconds ?? 60) / 60));
}

/** «Příliš mnoho pokusů. Zkuste to za {N} min.» (A1). */
export function tooManyAttemptsText(error: ApiError): string {
  return `Příliš mnoho pokusů. Zkuste to za ${minutes(error.retryAfterSeconds)} min.`;
}

/** «Další kód můžete poslat za {N} min.» (A3, resending). */
export function resendLimitText(error: ApiError): string {
  return `Další kód můžete poslat za ${minutes(error.retryAfterSeconds)} min.`;
}

const CODE_TEXTS: Partial<Record<ApiErrorCode, string>> = {
  invalid_code: AUTH_TEXTS.invalidCode,
  code_expired: AUTH_TEXTS.codeExpired,
  too_many_attempts: AUTH_TEXTS.tooManyAttempts,
};

/** Text for a failed code check, or null if the error is not about the code. */
export function codeErrorText(error: unknown): string | null {
  return error instanceof ApiError ? (CODE_TEXTS[error.code] ?? null) : null;
}

/** Seconds are readable up to here; a longer wait is given in minutes. */
const MAX_WAIT_IN_SECONDS = 90;

function rateLimitText(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null) return ERROR_MESSAGES_CS.rate_limited;
  return retryAfterSeconds > MAX_WAIT_IN_SECONDS
    ? `Moc rychle. Zkuste to za ${minutes(retryAfterSeconds)} min.`
    : `Moc rychle. Zkuste to za ${retryAfterSeconds} s.`;
}

/** What a `Banner` shows about a failure; the footnote carries the request id for support. */
export type Notice = { text: string; footnote?: string };

/** Any other failure: design.md § 6.9. */
export function errorNotice(error: unknown): Notice {
  if (error instanceof NetworkError) return { text: error.message };
  if (!(error instanceof ApiError)) return { text: GENERIC_ERROR_CS };
  if (error.code === 'rate_limited') return { text: rateLimitText(error.retryAfterSeconds) };
  if (error.code === 'internal_error' || error.status >= 500) {
    return {
      text: GENERIC_ERROR_CS,
      ...(error.requestId ? { footnote: `Kód chyby: ${error.requestId}` } : {}),
    };
  }
  return { text: ERROR_MESSAGES_CS[error.code] };
}

/** Field texts of the forms, by field name (zod issue path or the server's `details.issues`). */
const FIELD_TEXTS: Record<string, { tooShort?: string; tooLong?: string; invalid: string }> = {
  email: { invalid: 'Zadejte platný e-mail.' },
  name: { tooLong: 'Jméno a příjmení mohou mít nejvýš 100 znaků.', invalid: 'Zadejte jméno a příjmení.' },
  password: {
    tooShort: 'Heslo musí mít alespoň 10 znaků.',
    tooLong: 'Heslo může mít nejvýš 128 znaků.',
    invalid: 'Zadejte heslo.',
  },
  newPassword: {
    tooShort: 'Heslo musí mít alespoň 10 znaků.',
    tooLong: 'Heslo může mít nejvýš 128 znaků.',
    invalid: 'Zadejte nové heslo.',
  },
  currentPassword: { invalid: 'Zadejte současné heslo.' },
  code: { invalid: 'Zadejte 6místný kód.' },
  phone: { invalid: AUTH_TEXTS.phoneInvalid },
};

export type FieldErrors = Record<string, string>;

function fieldText(field: string, kind: 'too_small' | 'too_big' | 'other'): string {
  const texts = FIELD_TEXTS[field];
  if (!texts) return 'Zkontrolujte tento údaj.';
  if (kind === 'too_small' && texts.tooShort) return texts.tooShort;
  if (kind === 'too_big' && texts.tooLong) return texts.tooLong;
  return texts.invalid;
}

/** Validates a form with the shared contract schema; one Czech text per field. */
export function validateForm<S extends z.ZodType>(
  schema: S,
  values: unknown,
  /** Screen-specific texts that replace the defaults for these fields. */
  overrides: FieldErrors = {},
): { ok: true; data: z.output<S> } | { ok: false; errors: FieldErrors } {
  const result = schema.safeParse(values);
  if (result.success) return { ok: true, data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    const kind = issue.code === 'too_small' || issue.code === 'too_big' ? issue.code : 'other';
    errors[field] ??= overrides[field] ?? fieldText(field, kind);
  }
  return { ok: false, errors };
}

/** `validation_failed` from the server: the same texts under the fields of `details.issues`. */
export function serverFieldErrors(error: unknown): FieldErrors | null {
  if (!(error instanceof ApiError) || error.code !== 'validation_failed') return null;
  const errors: FieldErrors = {};
  for (const issue of error.details?.issues ?? []) {
    const field = issue.path.split('.')[0] ?? '';
    errors[field] ??= fieldText(field, 'other');
  }
  return errors;
}

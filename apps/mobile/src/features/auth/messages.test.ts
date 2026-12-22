import { describe, expect, it } from '@jest/globals';
import { RegisterInput, UpdateMeInput } from '@solecheck/contracts';
import { ApiError } from '../../api/client';
import {
  codeErrorText,
  genericErrorText,
  resendLimitText,
  serverFieldErrors,
  tooManyAttemptsText,
  validateForm,
} from './messages';

describe('validateForm with the shared contract', () => {
  it('gives one Czech text per field', () => {
    const result = validateForm(RegisterInput, {
      name: 'J',
      email: 'jana',
      password: 'kratke',
      acceptTerms: true,
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        name: 'Zadejte jméno a příjmení (2–100 znaků).',
        email: 'Zadejte platný e-mail.',
        password: 'Heslo musí mít alespoň 10 znaků.',
      },
    });
  });

  it('passes valid input through', () => {
    expect(validateForm(UpdateMeInput, { phone: '+420777123456' })).toEqual({
      ok: true,
      data: { phone: '+420777123456' },
    });
  });
});

describe('error texts (design.md § 6.1, § 6.9)', () => {
  it('turns Retry-After into minutes', () => {
    const limited = new ApiError(429, 'rate_limited', 'x', null, undefined, 120);
    expect(tooManyAttemptsText(limited)).toBe('Příliš mnoho pokusů. Zkuste to za 2 min.');
    expect(resendLimitText(new ApiError(429, 'rate_limited', 'x', null, undefined, 900))).toBe(
      'Další kód můžete poslat za 15 min.',
    );
  });

  it('names the code problems', () => {
    expect(codeErrorText(new ApiError(422, 'code_expired', 'x'))).toBe(
      'Platnost kódu vypršela. Pošlete si nový.',
    );
    expect(codeErrorText(new ApiError(422, 'weak_password', 'x'))).toBeNull();
  });

  it('adds the request id to server errors for support', () => {
    expect(genericErrorText(new ApiError(500, 'internal_error', 'x', 'req-9'))).toBe(
      'Něco se pokazilo. Zkuste to znovu. (req-9)',
    );
  });

  it('maps validation details of the server to fields', () => {
    const error = new ApiError(400, 'validation_failed', 'x', null, {
      issues: [{ path: 'phone', message: 'Invalid' }],
    });
    expect(serverFieldErrors(error)).toEqual({ phone: 'Zadejte telefon, např. 777 123 456.' });
  });
});

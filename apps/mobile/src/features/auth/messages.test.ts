import { describe, expect, it } from '@jest/globals';
import { RegisterInput, UpdateMeInput } from '@solecheck/contracts';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import {
  codeErrorText,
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
        name: 'Zadejte jméno a příjmení.',
        email: 'Zadejte platný e-mail.',
        password: 'Heslo musí mít alespoň 10 znaků.',
      },
    });
  });

  it('tells an empty name from one that is too long', () => {
    const nameError = (name: string) => {
      const result = validateForm(UpdateMeInput, { name });
      return result.ok ? null : result.errors.name;
    };
    expect(nameError('')).toBe('Zadejte jméno a příjmení.');
    expect(nameError('a'.repeat(101))).toBe('Jméno a příjmení mohou mít nejvýš 100 znaků.');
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
    expect(errorNotice(new ApiError(500, 'internal_error', 'x', 'req-9'))).toEqual({
      text: 'Něco se pokazilo. Zkuste to znovu.',
      footnote: 'Kód chyby: req-9',
    });
    expect(errorNotice(new Error('boom'))).toEqual({ text: 'Něco se pokazilo. Zkuste to znovu.' });
  });

  it.each([
    [42, 'Moc rychle. Zkuste to za 42 s.'],
    [90, 'Moc rychle. Zkuste to za 90 s.'],
    [91, 'Moc rychle. Zkuste to za 2 min.'],
    [900, 'Moc rychle. Zkuste to za 15 min.'],
    [null, 'Moc rychle. Zkuste to za chvíli.'],
  ])('says how long a rate limit lasts (%s s)', (seconds, text) => {
    expect(errorNotice(new ApiError(429, 'rate_limited', 'x', null, undefined, seconds))).toEqual({ text });
  });

  it('maps validation details of the server to fields', () => {
    const error = new ApiError(400, 'validation_failed', 'x', null, {
      issues: [{ path: 'phone', message: 'Invalid' }],
    });
    expect(serverFieldErrors(error)).toEqual({ phone: 'Zadejte platné telefonní číslo, např. 777 123 456.' });
  });
});

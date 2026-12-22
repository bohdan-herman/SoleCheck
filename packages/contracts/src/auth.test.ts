import { describe, expect, it } from 'vitest';
import { ChangePasswordInput, ExchangeInput, LoginInput, RegisterInput, UpdateMeInput } from './auth.ts';

const VALID = { email: 'jana@example.test', password: 'Kolo-Na-Zahrade-42', name: 'Jana', acceptTerms: true };

describe('RegisterInput', () => {
  it('accepts a complete registration', () => {
    expect(RegisterInput.parse(VALID)).toEqual(VALID);
  });

  it('requires acceptTerms: true', () => {
    expect(RegisterInput.safeParse({ ...VALID, acceptTerms: false }).success).toBe(false);
    const withoutTerms = { email: VALID.email, password: VALID.password, name: VALID.name };
    expect(RegisterInput.safeParse(withoutTerms).success).toBe(false);
  });

  it('rejects short passwords and unknown fields', () => {
    expect(RegisterInput.safeParse({ ...VALID, password: 'short' }).success).toBe(false);
    expect(RegisterInput.safeParse({ ...VALID, role: 'admin' }).success).toBe(false);
  });
});

describe('LoginInput / ChangePasswordInput', () => {
  it('accept an existing password of any length up to 128', () => {
    expect(LoginInput.safeParse({ email: VALID.email, password: 'x' }).success).toBe(true);
    expect(LoginInput.safeParse({ email: VALID.email, password: 'x'.repeat(129) }).success).toBe(false);
    expect(
      ChangePasswordInput.safeParse({ currentPassword: 'x', newPassword: 'Kolo-Na-Zahrade-42' }).success,
    ).toBe(true);
  });
});

describe('UpdateMeInput (mass assignment)', () => {
  it('accepts name, phone or clearing the phone', () => {
    expect(UpdateMeInput.safeParse({ name: 'Jana Nováková' }).success).toBe(true);
    expect(UpdateMeInput.safeParse({ phone: '+420777123456' }).success).toBe(true);
    expect(UpdateMeInput.safeParse({ phone: null }).success).toBe(true);
  });

  it('rejects role, email, an empty body and a phone outside E.164', () => {
    expect(UpdateMeInput.safeParse({ name: 'Jana', role: 'admin' }).success).toBe(false);
    expect(UpdateMeInput.safeParse({ email: 'x@example.test' }).success).toBe(false);
    expect(UpdateMeInput.safeParse({}).success).toBe(false);
    expect(UpdateMeInput.safeParse({ phone: '777 123 456' }).success).toBe(false);
  });
});

describe('ExchangeInput', () => {
  it('requires an RFC 7636 verifier', () => {
    const code = 'a'.repeat(43);
    expect(
      ExchangeInput.safeParse({ code, codeVerifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' }).success,
    ).toBe(true);
    expect(ExchangeInput.safeParse({ code, codeVerifier: 'short' }).success).toBe(false);
    expect(ExchangeInput.safeParse({ code, codeVerifier: `${'a'.repeat(42)}!` }).success).toBe(false);
  });
});

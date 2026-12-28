import { describe, expect, it } from 'vitest';
import { errorCodeOf } from './error-code.ts';

const withCode = (code: unknown, cause?: unknown) =>
  Object.assign(new Error('jana@example.test', { cause }), { code });

describe('errorCodeOf (architecture.md § 13.5)', () => {
  it('follows the causes from the outside in', () => {
    const library = Object.assign(new Error('x', { cause: withCode('P2028') }), {
      body: { code: 'FAILED_TO_GET_SESSION', message: 'jana@example.test' },
    });
    expect(errorCodeOf(library)).toBe('FAILED_TO_GET_SESSION<P2028');
  });

  it('finds the SQLSTATE under a driver error, and says each code once', () => {
    const driver = Object.assign(new Error('x'), {
      cause: { originalCode: '40P01', originalMessage: 'secret' },
    });
    expect(errorCodeOf(withCode('P2010', withCode('P2010', driver)))).toBe('P2010<40P01');
  });

  it('finds the SQLSTATE where Prisma keeps the error of its driver', () => {
    const prisma = Object.assign(withCode('P2039'), {
      meta: { modelName: 'User', driverAdapterError: { cause: { originalCode: 'SC401' } } },
    });
    expect(errorCodeOf(prisma)).toBe('P2039<SC401');
  });

  it('never repeats a message, a sentence or a number', () => {
    expect(errorCodeOf(withCode('Key (email)=(jana@example.test) already exists'))).toBeUndefined();
    expect(errorCodeOf(withCode(42))).toBeUndefined();
    expect(errorCodeOf('jana@example.test')).toBeUndefined();
    expect(errorCodeOf(null)).toBeUndefined();
  });

  it('ends also when an error is its own cause', () => {
    const error = withCode('P2002');
    error.cause = error;
    expect(errorCodeOf(error)).toBe('P2002');
  });
});

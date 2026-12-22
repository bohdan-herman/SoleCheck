import { afterEach, describe, expect, it, vi } from 'vitest';
import { passwordResetCodeMail, verificationCodeMail } from './mail-templates.ts';
import { createMailer, LogRedactedMailer, ResendMailer, type MailMessage } from './mailer.ts';

const ADDRESS = 'jana.novakova@example.test';
const CODE = '481516';
const MESSAGE: MailMessage = { ...verificationCodeMail(CODE), to: ADDRESS };

function captureLogs() {
  const lines: string[] = [];
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
  }
  return lines;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mail templates (Czech, code only)', () => {
  it('carries the code and its validity, no links', () => {
    for (const mail of [verificationCodeMail(CODE), passwordResetCodeMail(CODE)]) {
      expect(mail.text).toContain(CODE);
      expect(mail.text).toContain('15 minut');
      expect(mail.text).not.toMatch(/https?:\/\//);
      expect(mail.subject).not.toContain(CODE);
    }
  });
});

describe('LogRedactedMailer (EMAIL_MODE=log-redacted)', () => {
  it('logs only that a mail was sent: no address, code or subject', async () => {
    const lines = captureLogs();
    expect(await new LogRedactedMailer().send(MESSAGE)).toBe('sent');
    expect(lines).toHaveLength(1);
    const line = lines.join('\n');
    expect(line).toContain('mail_sent');
    expect(line).toContain('email_verification');
    expect(line).not.toContain(ADDRESS);
    expect(line).not.toContain(CODE);
    expect(line).not.toContain(MESSAGE.subject);
  });
});

describe('ResendMailer', () => {
  it('posts the mail to Resend with the API key', async () => {
    captureLogs();
    const fetchFn = vi.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(Response.json({ id: 'email-id' })),
    );
    const mailer = new ResendMailer('re_test_key', 'SoleCheck <onboarding@resend.dev>', fetchFn);
    expect(await mailer.send(MESSAGE)).toBe('sent');
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://api.resend.com/emails');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer re_test_key');
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : 'null')).toEqual({
      from: 'SoleCheck <onboarding@resend.dev>',
      to: [ADDRESS],
      subject: MESSAGE.subject,
      text: MESSAGE.text,
    });
  });

  it('does not throw when Resend refuses an address (403 without a domain, D2-1) and logs no PII', async () => {
    const lines = captureLogs();
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        Response.json(
          {
            statusCode: 403,
            message: `You can only send testing emails to your own address. Not ${ADDRESS}`,
          },
          { status: 403 },
        ),
      ),
    );
    const mailer = new ResendMailer('re_test_key', 'SoleCheck <onboarding@resend.dev>', fetchFn);
    expect(await mailer.send(MESSAGE)).toBe('failed');
    const line = lines.join('\n');
    expect(line).toContain('mail_failed');
    expect(line).toContain('http_403');
    expect(line).not.toContain(ADDRESS);
    expect(line).not.toContain(CODE);
    expect(line).not.toContain('re_test_key');
  });

  it('treats a network error as a failed mail', async () => {
    captureLogs();
    const mailer = new ResendMailer('k', 'f', () => Promise.reject(new TypeError('network')));
    expect(await mailer.send(MESSAGE)).toBe('failed');
  });
});

describe('createMailer', () => {
  it('picks the mailer by EMAIL_MODE', () => {
    expect(createMailer({ EMAIL_MODE: 'log-redacted', EMAIL_FROM: 'f', RESEND_API_KEY: '' })).toBeInstanceOf(
      LogRedactedMailer,
    );
    expect(createMailer({ EMAIL_MODE: 'resend', EMAIL_FROM: 'f', RESEND_API_KEY: 'k' })).toBeInstanceOf(
      ResendMailer,
    );
  });
});

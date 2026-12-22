import { z } from 'zod';
import { log } from '../security/log.ts';
import type { MailTemplate, RenderedMail } from './mail-templates.ts';

/**
 * Outgoing mail (architecture.md § 10.2, ADR-05). Sending never throws: a mail
 * that cannot be delivered (Resend refuses any address but the account owner's
 * until a domain is verified, D2-1) must not break registration or a reset.
 * The log carries the template and the outcome only — never the address, the
 * subject or the code.
 */
export type MailMessage = RenderedMail & { to: string };

export type MailOutcome = 'sent' | 'failed';

export interface Mailer {
  send(message: MailMessage): Promise<MailOutcome>;
}

/** Local development: nothing leaves the machine, the log records that a mail would have gone out. */
export class LogRedactedMailer implements Mailer {
  send(message: MailMessage): Promise<MailOutcome> {
    log('info', { event: 'mail_sent', reason: message.template });
    return Promise.resolve('sent');
  }
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 10_000;
const ResendAccepted = z.object({ id: z.string() });

type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

/** Resend over its REST API (no SDK: one call, and no Node-only dependencies in the Worker). */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {}

  async send(message: MailMessage): Promise<MailOutcome> {
    try {
      const response = await this.fetchFn(RESEND_ENDPOINT, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
        }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
      if (!response.ok) return this.failed(message.template, `http_${response.status}`);
      if (!ResendAccepted.safeParse(await response.json().catch(() => null)).success) {
        return this.failed(message.template, 'invalid_response');
      }
      log('info', { event: 'mail_sent', reason: message.template });
      return 'sent';
    } catch (error) {
      return this.failed(message.template, error instanceof Error ? error.name : 'unknown');
    }
  }

  /** Only the template and a coarse error code: Resend's body can echo the address. */
  private failed(template: MailTemplate, errorCode: string): MailOutcome {
    log('warn', { event: 'mail_failed', reason: template, errorCode });
    return 'failed';
  }
}

export function createMailer(config: {
  EMAIL_MODE: 'resend' | 'log-redacted';
  EMAIL_FROM: string;
  RESEND_API_KEY: string;
}): Mailer {
  return config.EMAIL_MODE === 'resend'
    ? new ResendMailer(config.RESEND_API_KEY, config.EMAIL_FROM)
    : new LogRedactedMailer();
}

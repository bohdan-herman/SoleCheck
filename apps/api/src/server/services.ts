import { readAuthConfig, type AuthConfig } from './auth/config.ts';
import { createAuth, type Auth, type GoogleIdentity } from './auth/better-auth.ts';
import type { RuntimeConfig } from '../config.ts';
import { announceOrder, announcePayment } from './checkout/announce.ts';
import type { RefundDeps } from './checkout/refund.ts';
import type { PaymentDeps } from './checkout/settle.ts';
import { createPrismaClient, type AppPrismaClient } from './db/client.ts';
import type { Delivery } from './notify/delivery.ts';
import { createMailer, type Mailer } from './notify/mailer.ts';
import { createHub } from './realtime/hub.ts';
import { createStripeGateway, type StripeGateway } from './stripe/client.ts';
import { announcePayout } from './wallet/announce.ts';
import { createIbanVault, type IbanVault } from './wallet/crypto.ts';
import type { PayoutDeps } from './wallet/payouts.ts';

/**
 * What one request may need, built on first use: `/health` never opens a
 * database connection, and the auth configuration is validated only by routes
 * that use it. `dispose` closes the request's connection (Workers cannot reuse
 * sockets between requests, ADR-04).
 */
export class RequestServices {
  #prisma: AppPrismaClient | undefined;
  #authConfig: AuthConfig | undefined;
  #mailer: Mailer | undefined;
  #auth: Auth | undefined;
  #stripe: StripeGateway | undefined;
  #ibanVault: IbanVault | undefined;
  readonly #deferred: Promise<unknown>[] = [];
  /** Set while Better Auth handles the Google callback of this request. */
  googleIdentity: GoogleIdentity | undefined;

  constructor(private readonly env: Env) {}

  get prisma(): AppPrismaClient {
    this.#prisma ??= createPrismaClient(this.env.HYPERDRIVE.connectionString);
    return this.#prisma;
  }

  get authConfig(): AuthConfig {
    this.#authConfig ??= readAuthConfig(this.env);
    return this.#authConfig;
  }

  get mailer(): Mailer {
    this.#mailer ??= createMailer(this.authConfig);
    return this.#mailer;
  }

  get auth(): Auth {
    this.#auth ??= createAuth(this.prisma, this.authConfig, this.mailer, (identity) => {
      this.googleIdentity = identity;
    });
    return this.#auth;
  }

  /** Throws 502 `payment_provider_error` without a usable key: only payments need one. */
  get stripe(): StripeGateway {
    this.#stripe ??= createStripeGateway(this.env);
    return this.#stripe;
  }

  /** Everything a payment can go through; people hear about it after the response. */
  get payments(): PaymentDeps {
    const { prisma, stripe, delivery } = this;
    return {
      prisma,
      stripe,
      onChange: (change) => {
        this.defer(announcePayment({ delivery, mailer: () => this.mailer }, change));
      },
    };
  }

  /** Everything a paid order can go through; people hear about it after the response. */
  orders(config: RuntimeConfig): RefundDeps {
    const { prisma, delivery } = this;
    return {
      prisma,
      config,
      // Only a refund needs it: orders are shipped and delivered also without a key of Stripe.
      stripe: () => this.stripe,
      onChange: (change) => {
        this.defer(announceOrder({ delivery, mailer: () => this.mailer }, change));
      },
    };
  }

  /** Throws without a usable key: only what works with whole account numbers needs one. */
  get ibanVault(): IbanVault {
    this.#ibanVault ??= createIbanVault(this.env);
    return this.#ibanVault;
  }

  /** Everything a payout can go through; its owner hears about it after the response. */
  payouts({ PAYOUT_MIN_CZK }: RuntimeConfig): PayoutDeps {
    const { prisma, delivery } = this;
    return {
      prisma,
      payoutMinCzk: PAYOUT_MIN_CZK,
      vault: () => this.ibanVault,
      onChange: (change) => {
        this.defer(announcePayout({ delivery, mailer: () => this.mailer }, change));
      },
    };
  }

  /** For telling people about what has just been committed. */
  get delivery(): Delivery {
    const { USER_HUB, NOTIFY_QUEUE } = this.env;
    return { prisma: this.prisma, hub: createHub(USER_HUB), queue: NOTIFY_QUEUE };
  }

  /** Work the response does not wait for, but which still needs this request's connection. */
  defer(work: Promise<unknown>): void {
    this.#deferred.push(work);
  }

  async dispose(): Promise<void> {
    // Deferred work may defer more: what was canceled after the response is announced after that.
    while (this.#deferred.length > 0) await Promise.allSettled(this.#deferred.splice(0));
    await this.#prisma?.$disconnect();
  }
}

import { readAuthConfig, type AuthConfig } from './auth/config.ts';
import { createAuth, type Auth, type GoogleIdentity } from './auth/better-auth.ts';
import { createPrismaClient, type AppPrismaClient } from './db/client.ts';
import { createMailer, type Mailer } from './notify/mailer.ts';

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

  async dispose(): Promise<void> {
    await this.#prisma?.$disconnect();
  }
}

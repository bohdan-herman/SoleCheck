# SoleCheck

Czech sneaker resale marketplace with AI photo checks (MVP). Mobile app (Expo, iOS in Expo Go,
Android via EAS) and one Cloudflare Worker (Hono) on Neon Postgres.

Documents: `docs/decisions.md` (customer decisions, highest priority), `docs/architecture.md`,
`docs/api.yaml` (REST contract), `docs/plan.md` (tasks and acceptance criteria), `docs/design.md`
and `design/tokens.ts` (designer's zone).

## Layout

```
apps/api            Cloudflare Worker (@solecheck/api)
apps/mobile         Expo app (@solecheck/mobile)
packages/contracts  zod schemas of every request, response and event (@solecheck/contracts)
packages/domain     pure TypeScript domain logic (@solecheck/domain)
design              design tokens from the designer (@solecheck/design, export ./tokens)
prisma              schema, migrations, seeds
scripts             repository checks
load                k6 load test of the preview (load/README.md)
```

## Commands

Node 24 (`.nvmrc`) and pnpm 12 (`packageManager` in `package.json`); Docker for Postgres.

```
pnpm install                 # dependencies (install scripts only from pnpm-workspace.yaml allowBuilds)

pnpm lint                    # ESLint (typescript-eslint strict, type-aware)
pnpm lint:api                # redocly lint docs/api.yaml (the REST contract); REDOCLY_TELEMETRY=off disables telemetry
pnpm typecheck               # tsc in every package
pnpm format:check            # Prettier (pnpm format writes)
pnpm test                    # unit tests (Vitest) + every package's own tests

cp .env.example .env         # owner URL for Prisma Migrate (local values are in the file comments)
pnpm db:up                   # Postgres 18 in Docker on 127.0.0.1:56532 (creates solecheck_app LOGIN locally)
pnpm db:deploy               # apply migrations (pnpm db:migrate = prisma migrate dev for new ones)
pnpm db:check                # schema.prisma and migrations agree
pnpm db:seed                 # catalogue (~50 models) + dev users and 20 listings; `-- --catalog` = catalogue only
pnpm test:integration        # API in workerd against Docker Postgres as solecheck_app
pnpm dev:verify-email <email> # mark a test user's e-mail verified (local or DEV_DATABASE_HOSTS only, never production)
pnpm admin:grant <email>     # first administrator (owner DATABASE_URL only; writes audit_log)

cp apps/api/.dev.vars.example apps/api/.dev.vars   # local overrides and random local secrets
pnpm dev:api                 # wrangler dev --local on http://0.0.0.0:8787 (no remote bindings)
pnpm --filter @solecheck/api build   # Worker bundle (wrangler deploy --dry-run, nothing uploaded)

cp apps/mobile/.env.example apps/mobile/.env   # EXPO_PUBLIC_API_BASE_URL (LAN IP of this Mac or the preview URL)
pnpm dev:mobile              # expo start --go (iOS: Expo Go only; Android: Expo Go or the EAS build)
pnpm check:expo-go           # every native dependency of the app is part of Expo Go
pnpm --filter @solecheck/mobile run doctor   # expo-doctor + expo install --check
```

Secrets never go into the repository: `wrangler secret put`, `.dev.vars` and `.env` (both
gitignored; the `*.example` files list the names).

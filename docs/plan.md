# SoleCheck: план реализации MVP

Для программиста. Архитектура — `docs/architecture.md`, контракт — `docs/api.yaml`, дизайн —
`docs/design.md` и `design/tokens.ts` (зона дизайнера). Решения заказчика — `docs/decisions.md`
(включая «Решения второго раунда», далее D2-n). Коды экранов (A0, C1, P5, K2, U7, AD9…) — из
`docs/design.md` § 6; соответствие экран → эндпоинт → задача — приложение A в конце.

## Как читать

- Блоки M0…M8 идут по порядку; внутри блока задачи можно брать параллельно, если зависимости
  выполнены. Каждая задача — 0,5–1 день.
- Формат задачи: **ID · название** (оценка), *Зависит от*, *Файлы*, *Критерии приёмки*
  (проверяемые), *Тесты*.
- **Definition of done для любой задачи:** `pnpm lint && pnpm typecheck && pnpm format:check &&
  pnpm test` зелёные; новые эндпоинты есть в `docs/api.yaml` и проходят contract-тест; zod-схемы в
  `packages/contracts`; UI-тексты на чешском; нет секретов и PII в логах; все состояния экрана
  (загрузка, пусто, ошибка, офлайн) сделаны по `docs/design.md`.
- Открытых вопросов к заказчику нет: все решения сведены в architecture.md § 0 «Закрытые
  решения». Ссылки `D2-n` в задачах указывают на пункт decisions.md, на котором основан критерий.
- Если `docs/design.md` расходится с decisions.md или architecture.md, реализуется вариант
  decisions.md / architecture.md, а расхождение сообщается дизайнеру (список — в отчёте этапа 1).
- Внешние действия (создание ресурсов Cloudflare/Neon/Stripe/Google/Resend, `wrangler secret`,
  деплой, EAS-сборка, push в git) выполняет **автор** или агент только с его явного согласия.
  Такие шаги помечены 👤.
- Приоритет: всё P1, кроме явно помеченных P2 (можно выкинуть без вреда для MVP).

---

## M0. Скелет монорепозитория и инфраструктура

[x] **M0.1 · Монорепозиторий pnpm** (1 д)
- *Зависит от:* —
- *Файлы:* `package.json`, `pnpm-workspace.yaml` (`apps/*`, `packages/*`, `design`), `.nvmrc`
  (Node 24), `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`),
  `eslint.config.mjs` (typescript-eslint strict, запрет `any`, запрет `$queryRawUnsafe`),
  `.prettierrc.json`, `vitest.config.ts`, `.gitignore`, `.gitleaks.toml`, `README.md` (команды).
  Версии и настройки — как в «Здравке» (`pnpm@12.26.0`, TypeScript 6.0.3, ESLint 10, Vitest 5,
  `minimumReleaseAge`, `allowBuilds`).
- *Критерии:* `pnpm install` на чистой машине проходит; `pnpm lint`, `pnpm typecheck`,
  `pnpm format:check`, `pnpm test` зелёные на пустых пакетах; `packageManager` закреплён.
- *Тесты:* один smoke-тест Vitest в `packages/domain`.

[x] **M0.2 · Пакеты `contracts`, `domain`, `design`** (0,5 д)
- *Зависит от:* M0.1
- *Файлы:* `packages/contracts/{package.json,src/index.ts,src/common.ts}` (Error, cursor, enum'ы из
  `api.yaml`), `packages/domain/{package.json,src/index.ts,src/money.ts}`,
  `design/{package.json,tokens.ts}` — **заглушка** `tokens.ts` с экспортами, перечисленными в
  `docs/design.md` (если файла дизайнера ещё нет: `colors.accent = '#c6ff3d'`, `colors.ink`, …).
  Экспорт `@solecheck/design/tokens`.
- *Критерии:* пакеты собираются, импортируются из `apps/*`; `design/tokens.ts` дизайнер может
  заменить без правок `package.json`; в `domain` и `contracts` lint запрещает импорт `react-native`,
  `hono`, `@prisma/*`.
- *Тесты:* unit для `money.ts` (Kč ↔ минимальные единицы Stripe ×100, форматирование «5 890 Kč»).

[x] **M0.3 · Скелет Worker'а (Hono)** (1 д)
- *Зависит от:* M0.2
- *Файлы:* `apps/api/{package.json,wrangler.jsonc,tsconfig.json,vitest.config.ts}`,
  `src/index.ts` (fetch/queue/scheduled, экспорт `UserHub`-заглушки), `src/routes/health.ts`,
  `src/routes/config.ts`, `src/server/security/{headers.ts,log.ts,errors.ts,request-id.ts}`,
  `.dev.vars.example`.
- *Критерии:* `pnpm dev:api` поднимает `GET /api/v1/health` → `{status:'ok'}`; любая ошибка
  отдаётся в формате `Error` с `requestId`; неизвестный маршрут → 404 `not_found`; JSON > 64 KiB →
  413; логгер пишет только поля из whitelist; `wrangler.jsonc` содержит окружения `preview`
  (`solecheck-preview`) и prod (`solecheck`), биндинги-заглушки по architecture.md § 14.1,
  `secrets.required`.
- *Тесты:* workerd (`@cloudflare/vitest-plugin`): health, 404, формат ошибки, тест редактирования
  логгера (email/токен в объекте не попадают в вывод).

[x] **M0.4 · Postgres, Prisma 7, миграции, роль приложения** (1 д)
- *Зависит от:* M0.3
- *Файлы:* `docker-compose.yml` (Postgres 18, порт 127.0.0.1:56532, init-скрипт создаёт
  `solecheck_app LOGIN NOBYPASSRLS`), `prisma/schema.prisma`, `prisma.config.ts`,
  `prisma/migrations/0001_init/…` (расширения `pg_trgm`, enum'ы, **все таблицы
  architecture.md § 5**, индексы, CHECK), `apps/api/src/server/db/{client.ts,request-context.ts}`
  (`withRequestContext(ctx, fn)` и `withSystemContext(fn)` по образцу «Здравки»), `.env.example`.
- *Критерии:* `pnpm db:up && pnpm db:deploy` на пустой БД проходит; `pnpm db:check` (schema ↔
  migrations) зелёный; нет таблиц `auctions`, `bids`, `watchlist`; `listings.sale_type` имеет CHECK
  `= 'fixed'`; runtime-роль не владеет таблицами и имеет только DML.
- *Тесты:* integration (workerd + Docker): транзакция ставит `app.user_id`, после COMMIT/ROLLBACK
  его нет; INSERT `listings` с `sale_type='auction'` падает.

[x] **M0.5 · Триггеры и RLS-база** (1 д)
- *Зависит от:* M0.4
- *Файлы:* `prisma/migrations/0002_guards_rls/migration.sql`: функции `app.current_user_id()`,
  `app.is_admin()`, `app.is_system()`; ENABLE + FORCE RLS и политики на таблицах из
  architecture.md § 10.4; триггеры: `listings_status_guard` (переходы § 6.1),
  `ledger_balanced` (отложенный, сумма = 0), запрет UPDATE/DELETE для `ledger_*`, `audit_log`,
  запрет изменения `messages.body/image_url/sender_id`.
- *Критерии:* как `solecheck_app` без `app.user_id` нельзя прочитать ни одной строки `orders`,
  `messages`, `conversations`; системный контекст может; недопустимый переход статуса листинга
  отклоняется БД.
- *Тесты:* integration: по одному тесту на каждую политику (чужой пользователь видит 0 строк),
  тест триггеров.

[x] **M0.6 · Seed: ≈50 моделей и dev-пользователи** (0,5 д)
- *Зависит от:* M0.4
- *Файлы:* `prisma/seed/products.seed.ts` (≈50 популярных моделей: Nike, Jordan, Adidas, New
  Balance, Asics, Puma, Converse, Vans, Salomon…, реальные SKU и годы выхода, `image_url = null` — нейтральный силуэт, D2-15),
  `prisma/seed/dev.seed.ts` (только local/preview: 3 вымышленных пользователя `*@example.test`,
  1 админ, 20 активных объявлений с фото-заглушками и готовыми `ai_checks`), `pnpm db:seed`.
- *Критерии:* seed идемпотентен (upsert по `sku`); повторный запуск не дублирует; dev-seed
  отказывается работать при `APP_ENV=production`; данные вымышленные.
- *Тесты:* unit: все SKU уникальны, категории и цвета из enum; integration: двойной запуск.

[x] **M0.7 · Скелет Expo-приложения** (1 д)
- *Зависит от:* M0.2
- *Файлы:* `apps/mobile/{package.json,app.config.ts,eas.json,babel.config.js,metro.config.js,jest.config.js}`,
  `app/_layout.tsx`, `app/(tabs)/{_layout,index,sell,messages,cart,account}.tsx` (карта маршрутов —
  design.md § 3.1), `src/ui/` (Text, Button, Screen на токенах `@solecheck/design/tokens`),
  `src/api/client.ts` (fetch + zod-парсинг + `Error`), `scripts/check-expo-go.ts` (корень). Expo
  SDK 58, scheme `solecheck`, owner `hermanbohdan50`, bundle/package `io.github.bohdanherman.solecheck`.
- *Критерии:* приложение открывается в Expo Go на iOS и Android, 5 табов **Katalog · Prodat ·
  Zprávy · Košík · Účet** (D2-12, иконки и бейджи по design.md § 3.2), таба «Domů» нет; таб Katalog
  временно показывает ответ `/health`; тема светлая/тёмная из токенов; `pnpm check:expo-go`
  проходит; `expo-doctor` без ошибок.
- *Тесты:* jest-expo: рендер табов; unit клиента API (ошибка → типизированный `ApiError`).

[x] **M0.8 · CI** (0,5 д)
- *Зависит от:* M0.3, M0.4, M0.7
- *Файлы:* `.github/workflows/ci.yml` (jobs: checks, database, build — как в «Здравке»),
  `scripts/check-bundle-secrets.ts`, `.github/workflows/codeql.yml`.
- *Критерии:* PR запускает format, lint, typecheck, unit, workerd, миграции на чистом Postgres,
  `db:check`, integration, `wrangler deploy --dry-run`, gitleaks, check-expo-go; actions закреплены
  по SHA.
- *Тесты:* сам CI зелёный на ветке.

[x] **M0.9 · Contract-тест OpenAPI** (0,5 д)
- *Зависит от:* M0.3
- *Файлы:* `apps/api/test/contract.test.ts`, `pnpm lint:api` (redocly lint `docs/api.yaml`).
- *Критерии:* тест падает, если маршрут Hono отсутствует в `api.yaml` или наоборот (кроме
  помеченных `x-not-implemented-yet` до их блока); ответы тестовых запросов проходят схему.
- *Тесты:* сам тест; redocly lint в CI.

**M0.10 · Спайки** (1 д, отчёт в `docs/spikes/m0.md`)
- *Зависит от:* M0.3, M0.7
- S1 👤 Hyperdrive → Neon `dev`: интерактивная транзакция с `set_config`, время round trip,
  CPU холодного старта Prisma на `solecheck-preview`.
- S2 Workers AI: `@cf/meta/llama-4-scout-17b-16e-instruct` — 6 изображений в одном запросе,
  `guided_json`/`response_format`, время, токены/нейроны на проверку, качество на 3 подлинных и
  3 заведомо неподлинных парах (вымышленные фото из открытых источников с лицензией). Решение по
  коллажу и запасной модели → ADR-08. **Итог (2026-12-21):** Scout отклонена, основная модель —
  `@cf/mistralai/mistral-small-3.1-24b-instruct` (architecture.md § 9.1, ADR-08); качество на
  реальных фото ещё не проверено.
- S3 Stripe PaymentSheet в Expo Go (iOS и Android) с test-картой 4242… и 3DS-картой 4000 0027 6000 3184.
- S4 Google OAuth через серверный мост + `WebBrowser.openAuthSessionAsync` в Expo Go (redirect
  `exp://…/--/auth`).
- S5 Durable Object с WS Hibernation в `wrangler dev` и из Expo Go.
- *Критерии:* по каждому спайку — «работает / не работает / обходной путь» с цифрами; спайковый код
  удалён или превращён в тест.

---

## M1. Авторизация и аккаунт

[x] **M1.1 · Better Auth: email + пароль** (1 д)
- *Зависит от:* M0.5
- *Файлы:* `apps/api/src/server/auth/{better-auth.ts,context.ts,policies.ts}`,
  `src/routes/auth.ts` (`/auth/register`, `/auth/login`, `/auth/logout`), миграция для
  `auth_*` при необходимости, `packages/contracts/src/auth.ts`, `packages/domain/src/password.ts`
  (длина, список частых паролей).
- *Критерии:* регистрация требует `acceptTerms: true`, сохраняет `terms_accepted_at` и
  `terms_version` и возвращает `AuthSession`; повторный email → 409 `email_taken`;
  неверный пароль и неизвестный email → одинаковый 401 `invalid_credentials`; вход паролем в
  аккаунт только с Google → 401 `google_account`; пароль хэширован scrypt
  (в БД нет открытого текста); сессия 30 дней, скользящая; `logout` отзывает сессию (следующий
  запрос 401); `RL_AUTH` 10/мин на IP → 429; CPU входа на preview ≤ 200 мс p95 (замер в
  `docs/perf/m1.md`).
- *Тесты:* workerd: успешные и ошибочные пути, rate limit, отзыв сессии; unit: политика пароля.

[x] **M1.2 · Подтверждение email и сброс пароля (коды), Mailer** (1 д)
- *Зависит от:* M1.1
- *Файлы:* `server/notify/mailer.ts` (интерфейс; `ResendMailer`, `LogRedactedMailer` для local),
  шаблоны писем на чешском, `routes/auth.ts` (`/auth/email/verify/*`, `/auth/password/*`).
- *Критерии:* код 6 цифр, TTL 15 мин, 5 попыток, в БД хранится хэш; `forgot` для неизвестного email
  отвечает так же, как для известного (202); после `reset` все сессии отозваны; ≤ 3 письма за 15 мин
  на email; без подтверждения `POST /listings` → 403 `email_not_verified`; `POST /auth/password/change`
  (U9) отзывает остальные сессии; в local `EMAIL_MODE=log-redacted` — код не пишется в лог открытым
  текстом (только факт отправки).
- **Почта без домена (D2-1):** в preview/dev Resend шлёт только на адрес владельца аккаунта Resend
  (`onboarding@resend.dev`); отказ Resend для чужого адреса логируется без адреса и не ломает
  регистрацию. Скрипт `pnpm dev:verify-email <email>` (отказывается работать при
  `APP_ENV=production` и с prod-`DATABASE_URL`) подтверждает email тестовых пользователей.
- *Тесты:* workerd: весь цикл с мок-Mailer, истечение, перебор, отзыв сессий, отказ Resend 403;
  integration: `dev:verify-email` отказывает в production.
- 👤 Аккаунт Resend и `RESEND_API_KEY`.

[x] **M1.3 · Google OAuth (серверный мост + PKCE)** (1 д)
- *Зависит от:* M1.1, S4
- *Файлы:* `server/auth/google-bridge.ts`, `routes/auth.ts` (`/auth/google/start`,
  `/auth/google/complete`, `/auth/exchange`).
- *Критерии:* `redirect_uri` вне `ALLOWED_APP_REDIRECTS` → 400; код одноразовый (второй обмен →
  400 `invalid_code`), живёт 60 с, без верного `code_verifier` не обменивается; существующий
  пользователь с тем же email связывается только при `email_verified` от Google; Google-токены не
  хранятся после входа.
- *Тесты:* workerd с мок-Google (подмена token endpoint): успех, неверный verifier, повтор кода,
  чужой redirect, связывание аккаунтов.
- 👤 OAuth-клиент Google (Web), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

[x] **M1.4 · Мобильное: экраны входа и регистрации (A0–A6)** (1 д)
- *Зависит от:* M1.1, M1.2, M0.7
- *Файлы:* `app/auth/{index,register,verify,forgot,reset}.tsx`, `app/login-required.tsx` (A0),
  `app/verify-required.tsx` (A6),
  `src/auth/{token-store.ts,session.tsx,pending-intent.ts}`, `src/features/account/`.
- *Критерии:* токен только в SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`); 401 от любого
  запроса → выход и A1 с тостом «Přihlášení vypršelo» (refresh-токена нет); формы валидируются
  той же zod-схемой (пароль ≥ 10 символов); A2 — текст согласия со ссылками на заглушки условий
  (D2-3); A3 — `CodeInput` с `oneTimeCode`, повторная отправка через 60 с, 429 показывается
  текстом; A1 — `google_account` → «Tento účet používá přihlášení přes Google»; каталог доступен без
  входа (D2-11); «Napsat prodejci», «Nový inzerát» и «Pokračovat k doručení» открывают A0 и после
  входа выполняются (pending intent); «Přidat do košíku» работает и для гостя (корзина на
  устройстве); при `emailVerified = false` эти действия (или ответ `403 email_not_verified`)
  открывают гейт A6 с вводом кода. Гейта A7 (телефон) нет: телефон продавцу не нужен, а телефон
  получателя вводится в K2 (architecture.md § 0).
- *Тесты:* jest-expo: формы, ошибки сервера отображаются по `code`, хранилище токена (мок SecureStore).

[x] **M1.5 · Мобильное: вход через Google** (0,5 д)
- *Зависит от:* M1.3, M1.4
- *Файлы:* `src/auth/google.ts` (verifier/challenge через `expo-crypto`, `expo-web-browser`,
  `Linking.createURL('/--/auth')` в Expo Go и `solecheck://auth` в сборке).
- *Критерии:* вход работает в Expo Go на iPhone и в Android-сборке; отмена в браузере возвращает
  на экран входа без ошибки.
- *Тесты:* unit: PKCE (вектор из RFC 7636); ручная проверка на обоих устройствах.

[x] **M1.6 · Профиль (`/me`), U9 Osobní údaje и U9a Změna hesla** (0,5 д)
- *Зависит от:* M1.1, M1.2
- *Файлы:* `routes/me.ts`, `server/auth/me.ts`, `app/account/{profile,password}.tsx`.
- *Критерии:* `GET/PATCH /me` по контракту; телефон в E.164 (UI принимает «777 123 456» и
  добавляет +420); email только для чтения; U9a «Změna hesla» (`changePassword`, текущий + новый
  пароль) только при `hasPassword`; роль нельзя
  изменить через `PATCH /me` (лишнее поле → 400).
- *Тесты:* workerd + jest-expo.

[x] **M1.7 · Скрипт назначения первого админа** (0,5 д)
- *Зависит от:* M1.1
- *Файлы:* `scripts/admin-grant.ts`, `pnpm admin:grant <email>`.
- *Критерии:* работает только с `DATABASE_URL` владельца; пишет `audit_log`; без аргумента —
  понятная ошибка.
- *Тесты:* integration.

---

## M2. Каталог, фильтр, деталь

[x] **M2.1 · Размерные таблицы и цвета в `domain`** (1 д)
- *Зависит от:* M0.2
- *Файлы:* `packages/domain/src/sizes/{nike.ts,adidas.ts,new-balance.ts,asics.ts,puma.ts,…,index.ts}`,
  `colors.ts`.
- *Критерии:* `toEu(brand, system, size, gender)` и `fromEu(...)` для всех брендов seed'а;
  неизвестный бренд → общая таблица по умолчанию; округление к ближайшему шагу 0,5.
- *Тесты:* unit: таблицы для каждого бренда, property-based «EU → US → EU» возвращает исходное в
  пределах шага.

[x] **M2.2 · `GET /products`, `/products/{id}`, `/catalog/facets`** (0,5 д)
- *Зависит от:* M0.6
- *Файлы:* `server/catalog/products.ts`, `server/catalog/facets.ts`, `routes/catalog.ts`.
- *Критерии:* поиск `q` по триграммам (≥ 2 символа) находит «dunk panda» и SKU «DD1391»;
  `sort=popular` упорядочивает по числу активных объявлений (P1 до ввода запроса); архивные видны
  только админу; фасеты (бренды, цвета, цены, размеры EU из выдачи, годы выпуска) кэшируются в KV на 60 с.
- *Тесты:* integration: поиск, пагинация, архив; workerd: кэш KV.

[x] **M2.3 · `GET /listings`: фильтры, сортировки, cursor** (1 д)
- *Зависит от:* M2.1, M2.2
- *Файлы:* `server/catalog/search-listings.ts`, `server/catalog/cursor.ts`.
- *Критерии:* все фильтры из `api.yaml` работают и комбинируются (включая `productId[]` для
  фильтра «Model» и годы выпуска); US/UK размер пересчитывается по бренду; сортировки
  `newest/price_asc/price_desc/ai_desc` с keyset-курсором без дублей и пропусков при вставке новых
  строк; `total` только на первой странице; только `active` (+`sold` при `includeSold`; приложение
  его не использует — design Q24); зарезервированные помечены `isReserved`; запросы используют
  индексы (EXPLAIN в тесте на 10 000 строк без Seq Scan по `listings`); p95 ≤ 300 мс на preview.
- *Тесты:* integration: матрица фильтров, пагинация с конкурентной вставкой, EXPLAIN-проверка.

[x] **M2.4 · `GET /listings/{id}` и выдача медиа** (1 д)
- *Зависит от:* M2.3
- *Файлы:* `server/catalog/listing-detail.ts`, `server/media/{keys.ts,serve.ts,visibility.ts}`,
  `routes/media.ts`.
- *Критерии:* публичное объявление видно всем, черновик — только владельцу и админу (иначе 404);
  `otherSizes` — активные объявления той же модели; `/media/*` отдаёт публичные фото с
  `immutable`-кэшем и ETag, приватные — только владельцу/админу; ключ вне шаблона → 404.
- *Тесты:* integration + workerd: видимость, IDOR (чужой черновик → 404), кэш-заголовки, 304.

[x] **M2.5 · Мобильное: C1 Katalog (таб) и поиск** (1 д)
- *Зависит от:* M2.3, M0.7
- *Файлы:* `src/features/catalog/{CatalogScreen,ListingCard,FilterChips}.tsx`, `app/(tabs)/index.tsx`,
  `app/sort.tsx` (C3).
- *Критерии:* C1 — первый таб (таба «Domů» нет, D2-12); сетка 2 колонки (FlashList), бесконечная
  прокрутка, pull-to-refresh, поиск с debounce 300 мс, чипы активных фильтров со сбросом, «N párů»
  с чешскими плюралами, бейдж AI «9/10», «Rezervováno»; C3 — 4 сортировки; без сердечек и аукционов;
  60 fps на Android release (проверка в M8).
- *Тесты:* jest-expo: состояния (загрузка, пусто без фильтров «Zatím tu nic není», пусто с
  фильтрами «Nic jsme nenašli», ошибка, офлайн с кэшем), пагинация.

[x] **M2.6 · Мобильное: C2 Filtr и C4 Uložené filtry** (1 д)
- *Зависит от:* M2.5, M2.1
- *Файлы:* `app/filter.tsx`, `app/saved-filters.tsx`, `src/features/catalog/FilterSheet.tsx`,
  `src/state/saved-filters.ts`.
- *Критерии:* секции в порядке design.md C2 (značka, model, velikost, cena, stav, AI známka, barva,
  kategorie, pohlaví, rok vydání); «typ prodeje» скрыт (decisions.md); фильтр хранит
  выбранные размеры и `sizeSystem`, US/UK доступны при любом числе брендов, пересчитывает сервер
  (`size[]` + `sizeSystem`, design D23); «Zobrazit N párů» — живой `total`;
  «Uložit» — до 10 фильтров на устройстве, 11-й → Alert (D2-11); C4 — применить, удалить.
- *Тесты:* jest-expo: сериализация фильтра в query, восстановление сохранённого, лимит 10.

[x] **M2.7 · Мобильное: C5 Detail и C6 Galerie** (1 д)
- *Зависит от:* M2.4
- *Файлы:* `src/features/listing-detail/{ListingDetailScreen,Gallery,AiCard,OtherOffers}.tsx`,
  `app/listing/[id].tsx`, `app/listing/[id]/photos.tsx`.
- *Критерии:* галерея 6 фото и полноэкранный просмотр с зумом; «Velikost EU 43 · US … · UK …»;
  цена + «doprava 100 Kč»; AI-карта: «Ověřeno AI» / «Ověřeno ručně», «AI odhad» с процентом
  (округление вниз), оценка, дефекты, лист «Jak funguje AI kontrola» с дисклеймером-заглушкой
  (D2-3); продавец: имя и «Na SoleCheck od {memberSinceYear}» (без рейтинга, D2-12); «Další nabídky
  tohoto modelu» из `otherSizes`; CTA «Napsat prodejci» и «Přidat do košíku»; варианты: своё
  объявление («Upravit», «Stáhnout z prodeje»), `sold` (плашка), недоступно (ErrorState).
- *Тесты:* jest-expo: варианты AI-карты и CTA.

---

## M3. Продажа и AI-проверка

**Перенесено из M2** (сделать в этом блоке):

- Когда объявление перестаёт быть публичным, удалять ключ KV `lv:{id}` (`server/media/visibility.ts`),
  иначе его фото доступны ещё до 5 минут.
- Кнопки `TODO(M3)` в `features/listing-detail/DetailActions.tsx`: «Upravit», «Stáhnout z prodeje»,
  «Upravit a vrátit do prodeje», «Smazat» и переход из строки «Stav: …».
- `aiCard = null` у объявления, одобренного вручную после `ai_failed`: проверить, что C5 показывает
  «Ověřeno ručně» (M3.4–M3.6).

[x] **M3.1 · Черновики: `POST/PATCH/DELETE /listings`, `/me/listings`** (1 д)
- *Зависит от:* M1.2, M2.4
- *Файлы:* `server/listings/{create.ts,update.ts,delete.ts,mine.ts}`, `packages/domain/src/state-machines.ts`.
- *Критерии:* черновик создаётся только с `productId` (размер, состояние, цена — `null` до P2);
  поля и ограничения по контракту (цена 100–500 000 Kč, описание ≤ 1000); правки по статусу
  (architecture.md § 5.4: у `active` — только цена и описание без новой проверки); `If-Match` → 409
  `version_conflict`; удаление только `draft/rejected/withdrawn` без заказов; телефон для продажи
  не нужен; чужое объявление → 404.
- *Тесты:* unit: автомат статусов (все пары переходов × акторы); integration: IDOR, конфликт версий.

[x] **M3.2 · Загрузка фото листинга** (1 д)
- *Зависит от:* M3.1
- *Файлы:* `server/media/{upload.ts,jpeg.ts}` (magic bytes, размеры из SOF, вырезание APP1/EXIF),
  `routes/listings-photos.ts`.
- *Критерии:* только в `draft`; все 6 углов обязательны, включая коробку (D2-10); > 2 MiB → 413; не JPEG → 415; EXIF отсутствует в сохранённом
  объекте; замена угла удаляет старые объекты R2; `RL_UPLOAD` 30/мин.
- *Тесты:* unit: парсер JPEG на фикстурах (с EXIF/GPS, без, PNG под видом JPEG); workerd: R2
  (Miniflare), лимиты.

[x] **M3.3 · Мобильное: P0 Prodat и мастер P1–P4** (1 д)
- *Зависит от:* M3.1, M3.2
- *Файлы:* `app/(tabs)/sell.tsx` (P0), `app/sell/{_layout,model,details,photos,summary}.tsx`,
  `src/features/sell/`, `src/media/{capture.ts,compress.ts,upload.ts}`.
- *Критерии:* P0 — старт и список черновиков «Rozpracované» (`/me/listings?status=draft`); P1 — поиск
  модели, до ввода — `sort=popular`, пусто — «Model v katalogu zatím není» без действия; черновик
  создаётся при выборе модели; P2 — размер EU с подсказкой US/UK, состояние, цена (100–500 000),
  описание (≤ 1000), «Kupující zaplatí … + doprava 100 Kč»; P3 — 6 обязательных слотов (с подсказкой
  для «Krabice»), сжатие до 1600 px и превью 480 px, предупреждение при короткой стороне оригинала
  < 1080 px, загрузка каждого фото сразу с повтором; P4 — сводка и «Odeslat ke kontrole»;
  черновик продолжается после перезапуска приложения.
- *Тесты:* jest-expo: шаги, валидация, повтор загрузки (мок fetch).

[x] **M3.4 · Submit и Queue `ai-checks`** (0,5 д)
- *Зависит от:* M3.2
- *Файлы:* `server/listings/submit.ts`, `routes/listings.ts` (`submit`, `unsubmit`, `withdraw`,
  `reopen`), `wrangler.jsonc` (queues, DLQ).
- *Критерии:* без 6 фото → 422 `photos_incomplete`; без размера, состояния или цены → 422
  `listing_incomplete`; повторный submit → 409; `withdraw` (active → withdrawn, D2-9) и `reopen`
  (active/withdrawn/rejected → draft) запрещены во время резерва (409 `reserved`); ставит `ai_checks`
  (`queued`) и сообщение в очередь в одной логической операции (сообщение отправляется после COMMIT;
  при сбое отправки Cron через 5 мин переотправляет `queued` старше 5 мин); `RL_AI_SUBMIT` и
  `AI_DAILY_CAP` → 429; `unsubmit` только из `queued`.
- *Тесты:* workerd: очередь (Miniflare), лимиты, переотправка застрявших.

[x] **M3.5 · AI-консьюмер** (1 д)
- *Зависит от:* M3.4, S2
- *Файлы:* `src/queues/ai-checks.ts`, `server/ai/{prompt.ts,schema.ts,run.ts,models.ts}`,
  `packages/domain/src/ai-rules.ts`, `packages/contracts/src/ai.ts`.
- *Критерии:* модель `AI_MODEL_ID` = `@cf/mistralai/mistral-small-3.1-24b-instruct`, 6 отдельных
  фото + `guided_json` (architecture.md § 9.1); `models.ts` даёт `model_version` `ms31-p1`, неизвестный
  `AI_MODEL_ID` → ошибка консьюмера, а не пустой код; промпт и схема как в § 9.3 (включая правила
  про `null` для SKU, чешский язык и нейтральный тон без «podvod»/«padělek»); `AI_MODE=mock` для
  local/тестов; таймаут вызова 45 с; невалидный JSON → одна попытка ремонта (при таймауте ремонта
  нет), затем retry 30/120/300 с; после 3 попыток и в DLQ → `needs_review/ai_failed`; повторная
  доставка не создаёт вторую проверку; нормализация § 9.4: `label_sku_read` `""`/пробелы → `null`
  («не прочитано», не `sku_mismatch`), продавцу и публике `labelCs` из словаря `DEFECT_LABELS_CS`
  по `code` (текст модели — только админу), `summaryCs` и `noteCs` с обвиняющими словами или
  не на чешском → `null` в API для не-админа + метрика `ai_text_filtered`; правила § 9.4 (порог из
  `AI_REVIEW_THRESHOLD_PCT`, SKU, unusable; `fake` тоже на ручную проверку — AI сам не отклоняет);
  `ok` → `active` (автопубликация, D2-10) + денормализация + KV-видимость; `model_version` ≤ 20
  символов; `duration_ms` записан; число вызовов модели в метрике `ai_calls`; в логах нет
  содержимого фото и ответа модели.
- *Тесты:* unit: `ai-rules` (таблица случаев на границах 89.99/90.00; SKU `""`, `"  "`, `null`,
  `"dd1391 100"` против `DD1391-100`; `isNeutralCzech` на текстах с «podvod», «Padělek», «FAKE»,
  английском «Sole separation on the heel» и нормальном чешском; словарь покрывает все `code`);
  контракт: фикстуры Mistral из S2 (`packages/contracts/src/fixtures/ai/`) проходят zod и
  нормализацию; workerd: консьюмер с мок-AI (успех, мусор, таймаут, DLQ, дубликат сообщения).

[x] **M3.6 · Мобильное: P5 Výsledek kontroly** (0,5 д)
- *Зависит от:* M3.5, M3.3
- *Файлы:* `app/sell/result/[listingId].tsx`, `src/features/ai-check/`.
- *Критерии:* обновление по WS `ai_check.updated`, запасной опрос `GET /listings/{id}/ai-checks`
  каждые 5 с; состояния: «Kontrolujeme vaše fotky» (`attempts > 1` → «Kontrola se zdržela,
  zkusíme to znovu automaticky»), «Inzerát je zveřejněn» + AI-карта, «Čeká na ruční kontrolu» **без
  чисел** (D2-10), «Inzerát neprošel kontrolou» + «Důvod: {reviewNote}» + «Upravit fotky a zkusit
  znovu» (`reopen` → P3) / «Smazat koncept»; ошибка `ai_daily_cap` показана текстом.
- *Тесты:* jest-expo: все статусы проверки, отсутствие чисел при `needs_review`.

[x] **M3.7 · Админ: AD1 Ruční kontrola и AD2 Detail kontroly** (1 д)
- *Зависит от:* M3.5
- *Файлы:* `server/admin/ai-reviews.ts`, `routes/admin.ts`, `app/admin/{_layout,index,reviews/index,reviews/[aiCheckId]}.tsx`,
  `server/admin/audit.ts`.
- *Критерии:* только `admin` (иначе 403); очередь старые первыми с временем ожидания (`adminListAiReviews`);
  AD2 — `adminGetAiReview` (обновление экрана, диплинк), 6 фото с
  зумом, все числа AI, `model_version`, SKU каталога, статистика продавца (`sellerStats`); approve
  (с правкой оценки и дефектов) → `active`; reject с обязательной причиной (быстрые чипы + текст) →
  `rejected`; `reviewed_by/at`; `audit_log`; повтор решения с тем же `Idempotency-Key` возвращает тот
  же ответ; решение по уже рассмотренной → 409 («Tuto kontrolu už vyřídil jiný administrátor»).
- *Тесты:* integration: роли, идемпотентность, переходы, гонка двух админов; jest-expo: экран решения.

[x] **M3.8 · U4 Moje inzeráty** (0,5 д)
- *Зависит от:* M3.1, M3.4
- *Файлы:* `app/account/listings.tsx`, `src/features/sell/MyListings.tsx`.
- *Критерии:* сегменты Aktivní · Na kontrole · Koncepty · Zamítnuté · **Stažené** (`withdrawn`,
  D2-9) · Prodané; действия по статусу: «Upravit» (цена/описание у active; «Upravit fotky» →
  `reopen` с предупреждением, что объявление скроется до новой проверки), «Stáhnout z prodeje»,
  «Vrátit do prodeje» из `withdrawn` (`reopen` → повторная отправка), «Smazat».
- *Тесты:* jest-expo.

---

## M4. Чат

**Перенесено из M2** (сделать в этом блоке):

- `app.is_reported_conversation` (0002) — `SECURITY DEFINER` над таблицей с `FORCE ROW LEVEL SECURITY`:
  работает, только если у роли-владельца есть BYPASSRLS. Проверить на роли без него и, если не работает,
  переписать новой миграцией по образцу `app.public_profile` (0004).
- Видимость фото чата в `server/media/visibility.ts` (сейчас всем 404) и кнопка «Napsat prodejci» на C5.

**Перенесено из M3** (сделать в этом блоке):

- WS-событие и push по `ai_check.updated` в местах `TODO(M4)` (`server/ai/check.ts`, `routes/admin.ts`,
  `features/ai-check/useCheckResult.ts`): тексты P5 уже обещают «dáme vám vědět». Опрос раз в 5 с
  остаётся запасным.

[x] **M4.1 · Конверсации и сообщения (REST)** (1 д)
- *Зависит от:* M2.4, M1.2
- *Файлы:* `server/chat/{conversations.ts,messages.ts,read.ts}`, `routes/chat.ts`.
- *Критерии:* get-or-create (одна на `listing × buyer`), свой листинг → 422; отправка идемпотентна
  по `clientMessageId` (200 при повторе); `last_message_at`; `after`-догрузка; `read` ставит
  `read_at` только у входящих; `unreadCount`; `RL_MSG` 30/мин; чужая конверсация → 404.
- *Тесты:* integration: IDOR (третий пользователь), RLS (как `solecheck_app`), идемпотентность,
  пагинация.

[x] **M4.2 · Фото в чате** (0,5 д)
- *Зависит от:* M4.1, M3.2
- *Файлы:* `routes/chat.ts` (`/images`), `server/media/visibility.ts`.
- *Критерии:* `imageKey` принадлежит этой конверсации (иначе 400); фото видят только участники и
  админ при жалобе; неиспользованные ключи удаляются Cron через 24 ч.
- *Тесты:* workerd + integration.

[x] **M4.3 · Durable Object `UserHub` и тикеты** (1 д)
- *Зависит от:* M4.1, S5
- *Файлы:* `src/durable/user-hub.ts`, `routes/realtime.ts`, `server/chat/fanout.ts`,
  `packages/contracts/src/realtime.ts`, `wrangler.jsonc` (durable_objects, migrations).
- *Критерии:* тикет HMAC, 60 с, nonce одноразовый; WS Hibernation, `ping/pong` автоответом;
  `deliver()` возвращает число сокетов; `message.created`, `message.read` приходят всем устройствам
  обоих участников; `logout` закрывает сокет устройства (код 4401); DO не хранит тексты сообщений.
- *Тесты:* workerd: подключение, повтор тикета → отказ, доставка на 2 устройства, закрытие при logout.

[x] **M4.4 · Push-уведомления (Queue `notifications`)** (1 д)
- *Зависит от:* M4.3
- *Файлы:* `src/queues/notifications.ts`, `server/notify/expo-push.ts`, `routes/me.ts`
  (`/me/push-tokens`), `src/push/register.ts` (мобильное, только Android-сборка; в Expo Go на iOS
  пропускается без ошибки).
- *Критерии:* push уходит, только если у получателя 0 сокетов; тексты и цели перехода — по
  design.md § 3.4, но **без содержимого сообщения** («Nová zpráva od Tom» / «Tom poslal(a) fotku»)
  и без срока отправки в «Prodáno: {model}»; квитанции проверяются Cron, `DeviceNotRegistered` → `disabled_at`;
  батчи ≤ 100.
- *Тесты:* workerd: мок Expo API, батчинг, отключение токена.
- 👤 Firebase-проект, FCM V1 ключ в EAS, `GOOGLE_SERVICES_JSON`, `EXPO_ACCESS_TOKEN`.

[x] **M4.5 · Мобильное: M1 Zprávy (таб) и M2 Chat** (1 д)
- *Зависит от:* M4.1, M4.3
- *Файлы:* `src/realtime/{socket.ts,events.ts}`, `src/features/chat/{ConversationList,ChatScreen,Bubble,Composer}.tsx`,
  `app/(tabs)/messages.tsx`, `app/chat/[conversationId].tsx`.
- *Критерии:* M1 — строки с меткой «Kupuji» / «Prodávám», непрочитанные выделены, бейдж таба =
  `unreadConversations`; M2 — карточка пары с «Koupit» (только покупателю), пузыри, разделители
  дат, статусы «Odesílá se» / ✓ «Odesláno» / ✓✓ «Přečteno» / «Neodesláno · Zkusit znovu»;
  скрытые сообщения — «Zpráva byla skryta moderátorem»; **без** «online» и «píše…» (D2-12);
  оптимистичная отправка с повтором (тот же `clientMessageId`); переподключение с backoff и
  догрузкой `after`, баннер «Připojování…»; фото с камеры/галереи; долгий тап → «Kopírovat» /
  «Nahlásit zprávu».
- *Тесты:* jest-expo: оптимистичная отправка, дедупликация по `clientMessageId`, переподключение (мок WS).

[x] **M4.6 · Жалобы: M3 Nahlásit zprávu, AD3/AD4** (1 д)
- *Зависит от:* M4.1, M3.7
- *Файлы:* `server/chat/reports.ts`, `server/admin/reports.ts`, `app/chat/report.tsx`,
  `app/admin/reports/{index,[reportId]}.tsx`.
- *Критерии:* жалобу подаёт только получатель (на своё → 422); повтор → 200; отправитель о жалобе
  не узнаёт; AD3 — `adminListReports`, AD4 — `adminGetReport`; админ видит сообщение + до 5 до и 5 после из той же конверсации и больше ничего;
  действия «Vyřešeno» (`resolve`) и «Skrýt zprávu» (`hide_message`: у обоих, WS `message.hidden`);
  блокировок нет (D2-13); `audit_log`.
- *Тесты:* integration: админ не может читать конверсации без жалоб (RLS и сервис), контекст ≤ 10.

---

## M5. Корзина, оформление, оплата, заказы

**Перенесено из M4** (сделать в этом блоке):

- [x] Добавить `isReserved` в `Conversation.listing` (`docs/api.yaml`, контракты, API): без него «Koupit» в
  чате не знает, что пара зарезервирована. Миграция `0010`.

[x] **M5.1 · K1 Košík (таб) и `POST /checkout/quote`** (0,5 д)
- *Зависит от:* M2.4
- *Файлы:* `src/state/cart.ts` (zustand + AsyncStorage), `server/checkout/cart.ts`,
  `app/(tabs)/cart.tsx`, `packages/domain/src/checkout.ts`.
- *Критерии:* корзина — таб (D2-12) с бейджем числа пар, переживает перезапуск; группы «Prodává
  {jméno}»; «Doprava N × 100 Kč» — 100 Kč с каждого заказа-продавца (D2-4); недоступные пары
  («Už není k dispozici») и изменённая цена («Cena změněna») показаны по ответу quote и не входят в
  итог; **гость** пользуется корзиной полностью (она на устройстве, `quoteCheckout` без токена,
  design N3); вход (A0) и подтверждённый email (A6) требуются на «Pokračovat k doručení».
- *Тесты:* unit: расчёт; integration: quote; jest-expo: корзина.

[x] **M5.2 · `POST /checkout`: резерв, заказы, PaymentIntent** (1 д)
- *Зависит от:* M5.1, S3
- *Файлы:* `server/checkout/{create,reserve,cancel,dto}.ts`, `server/stripe/client.ts` (fetch-клиент, `createSubtleCryptoProvider`),
  `server/security/idempotency.ts`, `routes/checkout.ts`, миграция `order_number_seq`.
- *Критерии:* один выбор доставки (`shipping`) копируется во все заказы (D2-4, D2-5); только пункты
  выдачи; сумма только серверная; `FOR UPDATE` + условный UPDATE резерва; занятые → 409
  `listing_unavailable` с `listingIds`; свой листинг → 409; `Idempotency-Key` обязателен (повтор —
  тот же ответ, другое тело → 422); у каждого заказа `number` из последовательности (`SC-10001`…);
  PI: `currency=czk`, `amount = total×100`, `allowed_payment_method_types=['card']`, idempotency key =
  `payment.id`; ошибка Stripe → резерв снят, 502; ключ `sk_live` → Worker не стартует.
- *Тесты:* integration: **20 параллельных checkout одной пары → ровно 1 успешный**; идемпотентность;
  уникальность номеров; workerd: мок Stripe (успех, 5xx).
- 👤 Stripe test-аккаунт, `STRIPE_SECRET_KEY`.

[x] **M5.3 · Вебхук Stripe** (1 д)
- *Зависит от:* M5.2
- *Файлы:* `routes/webhooks.ts`, `server/stripe/{webhook.ts,handlers.ts}`.
- *Критерии:* неверная подпись → 400; `stripe_events` дедуплицирует (повтор → 200 без эффекта);
  `succeeded` → payment/orders `paid`, листинги `sold` (`sold_order_id`), проводки `sale_paid`
  (вызов `wallet`, ядро — M6.1), push и письмо продавцам «Prodáno: {model}»; оплата после потери
  резерва → авто-refund и `cancelled/listing_unavailable`; `canceled` → заказы `cancelled`, резерв
  снят; ошибка обработки → 500 и откат.
- *Тесты:* workerd: подписанные фикстуры событий (Stripe test helpers), дубликаты, порядок
  `processing` → `succeeded`, гонка.
- 👤 Endpoint вебхука в Stripe Dashboard для preview, `STRIPE_WEBHOOK_SECRET`.

[x] **M5.4 · `GET /payments/{id}`, отмена оплаты, Cron истечения** (0,5 д)
- *Зависит от:* M5.3
- *Файлы:* `server/checkout/payments.ts`, `server/jobs/{index.ts,expire-reservations.ts}`,
  `wrangler.jsonc` (cron `*/5 * * * *`).
- *Критерии:* сверка со Stripe при статусе старше 10 с; `cancel` из `requires_payment` снимает
  резерв сразу; Cron отменяет просроченные PI и заказы (`payment_expired`); корректность резерва не
  зависит от Cron (тест с выключенным Cron).
- *Тесты:* workerd: `scheduled()` с фиктивным временем.

[x] **M5.5 · Мобильное: K2 Doručení, K3 Výdejní místo, K4 Souhrn a platba, K5 Výsledek** (1 д)
- *Зависит от:* M5.2, M5.4
- *Файлы:* `app/checkout/{_layout,delivery,pickup-point,payment,result}.tsx`,
  `src/features/checkout/{PickupPointWebView.tsx,widget-message.ts}`, `StripeProvider` в `app/_layout.tsx`.
- *Критерии:* K2 — один перевозчик (Zásilkovna / PPL / Balíkovna, 100 Kč) и один пункт на всё
  оформление, контакт (имя, телефон +420, email, «Uložit do profilu» → `PATCH /me`); K3 — официальный
  виджет в WebView, сообщение `postMessage` проверяется zod-схемой и по странице-источнику; при ошибке
  виджета PPL/Balíkovna — ручной ввод адреса пункта (D2-5); K4 — PaymentSheet только карта, локаль
  `cs`, `urlScheme` для 3DS в Expo Go и в сборке; 409 → Alert «Jeden z párů mezitím koupil někdo
  jiný» → K1; **закрытие PaymentSheet резерв не снимает** (design N1): остаёмся на K4 с таймером до
  `expiresAt` и кнопками «Zaplatit znovu» (тот же `clientSecret`) / «Zrušit platbu»; `cancelPayment`
  вызывается по кнопке, при уходе с K4 и при истечении таймера; K5 — опрос `GET /payments/{id}`
  до `succeeded` (≤ 30 с, затем «Platbu ještě ověřujeme»), номера всех заказов (`SC-…`), корзина
  очищается от купленных.
- *Тесты:* jest-expo: шаги, ошибки 409, разбор сообщения виджета, таймер резерва и три пути
  отмены (кнопка, уход, таймер), повторная оплата; ручная оплата тест-картами на
  iPhone (Expo Go) и Android.
- 👤 Ключ виджета Packeta (`EXPO_PUBLIC_PACKETA_API_KEY`); ключи виджетов PPL и Balíkovna, если нужны.

[x] **M5.6 · Исполнение заказа: ship, подтверждение, авто-доставка** (1 д)
- *Зависит от:* M5.3, M6.1
- *Файлы:* `server/checkout/orders.ts`, `routes/orders.ts`, `server/jobs/auto-deliver.ts`.
- *Критерии:* `ship` («Označit jako odeslané») только продавец этого заказа из `new/paid`, номер
  отслеживания необязателен (D2-6); `confirm-delivery` («Potvrdit převzetí») только покупатель из
  `shipped`; отмены у продавца и покупателя нет (D2-8, отмена — только админ в M5.8); `GET /orders/{id}`
  отвечает только покупателю и продавцу (админу — 404, у него `adminGetOrder`); `items[].conversationId`
  через LEFT JOIN `conversations (listing_id, buyer_id)`, в админском DTO — `null`;
  Cron переводит `shipped` старше `AUTO_DELIVERY_DAYS` (14) в `delivered` (`delivered_by = auto`);
  `delivered` сразу разблокирует деньги (M6.2); каждый переход шлёт WS `order.updated`, а push — `shipped`
  покупателю (для `delivered` текста в design.md § 3.4 нет);
  продавец не видит неоплаченные заказы.
- *Тесты:* unit: автомат заказа; integration: роли, IDOR, Cron.

[x] **M5.7 · Мобильное: U2/U3 Moje objednávky, U5/U6 Prodeje** (1 д)
- *Зависит от:* M5.6
- *Файлы:* `app/account/orders/{index,[id]}.tsx`, `app/account/sales/{index,[id]}.tsx`, `src/features/orders/`.
- *Критерии:* U2 — сегменты «Aktivní · Dokončené», `SC-…`, статус; U3 — таймлайн «Zaplaceno →
  Odesláno (+ Číslo zásilky) → Doručeno», «Zrušeno · peníze vráceny {refundedAt}», «Potvrdit
  převzetí» при `shipped` с Alert, дата автоподтверждения (`autoDeliveryAt`); U5 — сегменты
  «K odeslání · Odeslané · Dokončené»; U6 — куда отправить (перевозчик, пункт, имя, телефон с
  копированием), «Označit jako odeslané» с полем «Číslo zásilky (nepovinné)», «Napsat kupujícímu»
  (по `items[].conversationId`; кнопка скрыта, если `null`);
  кнопок отмены у продавца и покупателя нет (D2-8, design N5); срока отправки нет.
- *Тесты:* jest-expo.

[x] **M5.8 · Админ: AD10 Objednávky и AD11 Detail objednávky** (1 д)
- *Зависит от:* M5.6, M6.1
- *Файлы:* `server/admin/orders.ts`, `server/checkout/refund.ts`, `app/admin/orders/{index,[orderId]}.tsx`.
- *Критерии:* AD10 — `adminListOrders` с фильтрами статуса и оплаты; AD11 — `adminGetOrder` (обе
  стороны, `myRole = admin`); «Označit jako odeslané» / «Označit jako doručené» (`adminSetOrderStatus`);
  «Zrušit a vrátit peníze» (`adminCancelOrder`) — единственный способ отмены оплаченного заказа (D2-8);
  отмена с refund (idempotency `refund:{order_id}`) только пока деньги не разблокированы
  продавцу, т. е. до `delivered` (иначе 409 `funds_released`, D2-8); частичный refund, если в платеже
  несколько заказов; `relistListing` возвращает пару в `active`; принудительные `shipped`/`delivered`;
  push и письмо покупателю; `audit_log`.
- *Тесты:* integration + мок Stripe (refund ок / отказ → 502 и отметка снята / неизвестный исход → 502 и завершение повтором или Cron), отказ после `delivered`.

---

## M6. Кошельки и выплаты

[x] **M6.1 · Ledger-ядро** (1 д)
- *Зависит от:* M0.5
- *Файлы:* `server/wallet/{accounts.ts,post.ts}`, `packages/domain/src/ledger.ts`.
- *Критерии:* `post(kind, idempotencyKey, entries[])` в текущей транзакции: блокирует счета в
  порядке `id`, вставляет проводки, обновляет `balance_czk`; сумма ≠ 0 → ошибка (и в коде, и
  триггером); повтор ключа — no-op; счёт продавца не уходит в минус (CHECK).
- *Тесты:* property-based (`fast-check`): любая последовательность допустимых операций сохраняет
  инвариант «сумма всех счетов = 0» и неотрицательность счетов продавцов; integration: параллельные
  проводки на один счёт.

[x] **M6.2 · Проводки по заказам** (0,5 д)
- *Зависит от:* M6.1, M5.3, M5.6
- *Файлы:* `server/wallet/sales.ts`.
- *Критерии:* `sale_paid` при оплате; `sale_released` в той же транзакции, что и переход в
  `delivered` (`WALLET_HOLD_DAYS` = 0, D2-6; при значении > 0 разблокирует Cron — код оставить, но
  по умолчанию он не срабатывает); `sale_refunded` при отмене админом; `fee_czk` из `PLATFORM_FEE_BPS` (0);
  повтор вебхука и Cron не дублируют.
- *Тесты:* integration: полный цикл заказ → оплата → доставка → available; отмена; дубли.

[x] **M6.3 · API кошелька и реквизиты** (1 д)
- *Зависит от:* M6.1
- *Файлы:* `server/wallet/{read.ts,payout-details.ts,crypto.ts}`, `packages/domain/src/iban.ts`,
  `routes/wallet.ts`.
- *Критерии:* `GET /wallet`, `/wallet/transactions` по контракту (с `title` вида «Prodej · Nike Dunk
  Low»); `packages/domain/iban.ts` переводит чешский номер `[předčíslí-]číslo/kód banky` в IBAN
  (с проверкой контрольных сумм ČNB) — используется в приложении; IBAN проверяется mod-97,
  шифруется AES-256-GCM (`PAYOUT_DETAILS_KEY`), в API отдаются только последние 4 символа;
  в логах IBAN нет.
- *Тесты:* unit: IBAN (валидные CZ/SK/DE, неверная контрольная сумма), шифрование туда-обратно;
  тестовые векторы перевода CZ-номер → IBAN; integration: IDOR.

[x] **M6.4 · Заявки на вывод** (0,5 д)
- *Зависит от:* M6.3
- *Файлы:* `server/wallet/payouts.ts`.
- *Критерии:* сумма ≥ `PAYOUT_MIN_CZK` (**200 Kč**, D2-7) и ≤ available; реквизиты из тела
  (`bankAccount`, при `saveBankAccount` сохраняются) или сохранённые, иначе 422
  `payout_details_missing`; снимок реквизитов в заявке; одна открытая заявка; `Idempotency-Key`;
  проводка `payout_requested`.
- *Тесты:* integration: **10 параллельных заявок на весь баланс → одна успешная**, остальные 409/422;
  недостаточно средств.

[x] **M6.5 · Админ: AD9 Výplaty и AD9a Detail výplaty** (0,5 д)
- *Зависит от:* M6.4, M3.7
- *Файлы:* `server/admin/payouts.ts`, `app/admin/payouts/{index,[payoutId]}.tsx`.
- *Критерии:* AD9 — список заявок (`adminListPayouts`); AD9a — `adminGetPayout` (IBAN скрыт),
  «Zobrazit IBAN» (`GET …/bank-details`, каждый вызов → `audit_log`) с копированием; «Schválit»
  (`approve`, необязательно); «Označit jako vyplacené» (`mark_paid` прямо из `requested`,
  референс необязателен, проводка `payout_paid`); «Zamítnout» с обязательной причиной (возврат в
  available); `approve` необязателен; продавцу WS, push и письмо.
- *Тесты:* integration: переходы, повторы, аудит.

[x] **M6.6 · Мобильное: U7 Peněženka, U8 Výplata, U8a Bankovní účet** (1 д)
- *Зависит от:* M6.3, M6.4
- *Файлы:* `app/account/wallet/{index,payout,bank-account}.tsx`, `src/features/wallet/`.
- *Критерии:* U7 — «K výplatě» (`availableCzk`), «Čeká na doručení» (`pendingCzk`) с пояснением,
  «Ve výplatě» (`payoutReservedCzk`), когда есть открытая заявка; «Vybrat peníze» неактивна при
  `available < 200` с пояснением «Minimální výplata je 200 Kč» и при открытой заявке; история с
  `title` и статусом выплаты. U8 — сумма (по умолчанию весь доступный баланс, минимум 200), номер
  счёта в чешском формате или IBAN (перевод в IBAN на устройстве), владелец, «Zapamatovat účet»
  (`saveBankAccount`), Alert с суммой и последними 4 цифрами; `payout_details_missing` → U8a.
  U8a — `getPayoutDetails` / `setPayoutDetails` (IBAN или чешский номер → IBAN, владелец), в U7 строка
  «IBAN •••• 1234 · {accountHolder}».
- *Тесты:* jest-expo: валидация суммы и номера счёта.

[x] **M6.7 · Ночная сверка ledger** (0,5 д)
- *Зависит от:* M6.2
- *Файлы:* `server/jobs/reconcile-ledger.ts`.
- *Критерии:* сравнивает `balance_czk` с суммой проводок и сумму всех счетов с 0; расхождение —
  ошибка в логе (без PII) и счётчик в `GET /me/badges.adminQueues`.
- *Тесты:* integration с искусственно испорченным кэшем.

---

## M7. Аккаунт и админка (остальное)

[x] **M7.1 · Админ: AD5 Uživatelé и AD6 Uživatel a role** (0,5 д)
- *Зависит от:* M3.7
- *Файлы:* `server/admin/users.ts`, `app/admin/users/{index,[id]}.tsx`.
- *Критерии:* поиск по email/имени обязателен (без полного списка); AD6 — `adminGetUser` с числом
  объявлений и заказов; смена роли с Alert; свою роль изменить нельзя (409 `own_role`, контрол disabled);
  `audit_log`; смена роли действует на следующем запросе (роль читается из БД, не из токена).
- *Тесты:* integration.

[x] **M7.2 · Админ: AD7 Katalog modelů и AD8 Model** (1 д)
- *Зависит от:* M2.2
- *Файлы:* `server/admin/products.ts`, `app/admin/products/{index,[id]}.tsx`.
- *Критерии:* создать / изменить / архивировать (`isArchived`); **удаления нет** (design Q25);
  уникальный SKU → 409 `sku_taken` («Model s tímto SKU už existuje»); загрузка фото модели
  (необязательно, seed без фото, D2-15); сброс кэша фасетов.
- *Тесты:* integration; jest-expo: форма.

[x] **M7.3 · Удаление аккаунта (U10 «Smazat účet»)** (0,5 д)
- *Зависит от:* M5.6, M6.3
- *Файлы:* `server/auth/delete-account.ts`, `app/account/settings.tsx`.
- *Критерии (D2-14, architecture.md § 10.5):* повторное подтверждение — пароль или свежий (≤ 10 мин)
  Google-вход (`403 reauth_required` → Google-флоу); заказы не в конечном статусе → 409
  `open_orders`; ненулевой кошелёк или открытая заявка → 409 `wallet_not_empty`; иначе анонимизация
  (email → `deleted+{id}@invalid`, имя «Smazaný uživatel», телефон null), удаление сессий,
  push-токенов, реквизитов; активные объявления → `withdrawn`, черновики удаляются; заказы,
  проводки и сообщения сохраняются; WS закрываются.
- *Тесты:* integration: все отказы и успешная анонимизация.

[x] **M7.4 · U1 Účet, U10 Nastavení и бейджи** (0,5 д)
- *Зависит от:* M4.5, M5.7, M6.6
- *Файлы:* `routes/me.ts` (`/me/badges`), `app/(tabs)/account.tsx`, `app/account/settings.tsx`.
- *Критерии:* U1 — группы Nákupy / Prodej / Zprávy / Administrace / Účet с бейджами из `/me/badges`
  («1 na cestě», «2 k odeslání», число активных объявлений) и балансом кошелька; бейджи табов
  обновляются при открытии приложения и по WS `badges`; U10 — тема (systém / světlý / tmavý), система
  размеров по умолчанию (EU/US/UK, на устройстве), уведомления (Android — переключатель, iOS —
  пояснение), «Obchodní podmínky» и «Zásady ochrany osobních údajů» — заглушки (D2-3), «Odhlásit se»,
  «Smazat účet», версия приложения.
- *Тесты:* jest-expo.

[x] **M7.5 · Админ: AD0 Administrace и навигация** (0,5 д)
- *Зависит от:* M3.7, M4.6, M6.5, M7.1, M7.2
- *Файлы:* `app/admin/{_layout,index}.tsx`, `app/(tabs)/account.tsx`.
- *Критерии:* админка — **стек `admin/*` из таба Účet, не отдельный таб** (табов пять, D2-12); вход
  строкой «Administrace» в U1 только при `role=admin`; плитки-счётчики из
  `badges.adminQueues` (проверки, жалобы, выплаты, модели); не-админ по ссылке → U1 + тост; любой
  `/admin/*` без роли → 403 (сервер).
- *Тесты:* jest-expo + workerd (403 для customer на всех admin-маршрутах — генерируется из `api.yaml`).

---

## M8. Укрепление, нагрузка, релиз

**Перенесено из M3** (сделать в этом блоке):

- [x] Суточная чистка: объекты R2 без строки в БД старше 24 ч (architecture.md § 12), `idempotency_keys`
  старше 24 ч (§ 5.16), `stripe_events` старше 90 дней (§ 5.10), невостребованные сессии Google-моста. Cron Triggers всего 5 на аккаунт, поэтому
  через существующий триггер, а не новый.
- Безопасность: сервер не сверяет превью с полным фото, а в каталоге видно превью, тогда как AI и админ
  смотрят полное. Решить на этапе проверки безопасности.

[x] **M8.1 · Rate limiting и заголовки — полный аудит** (0,5 д)
- *Зависит от:* M7
- *Критерии:* каждый маршрут привязан к биндингу из architecture.md § 13.3 (тест перечисляет
  маршруты из `api.yaml`); `Retry-After`; нет CORS-заголовков; `no-store` на приватных ответах.
- *Тесты:* workerd.

[x] **M8.2 · IDOR- и RLS-матрица** (1 д)
- *Зависит от:* M7
- *Файлы:* `apps/api/test/integration/idor.integration.test.ts`, `server/db/rls-matrix.integration.test.ts`,
  миграции `0020_rls_gaps` и `0021_own_sign_in_methods`.
- *Критерии:* для каждого эндпоинта с path-параметром пользователь B получает 404/403 на ресурс
  пользователя A; тот же набор запросов напрямую к Postgres как `solecheck_app` с чужим
  `app.user_id` возвращает 0 строк.
- *Тесты:* сам набор.

**M8.3 · Ревью безопасности и логов** (0,5 д)
- *Зависит от:* M8.2
- *Критерии:* чек-лист: нет PII/секретов в логах (поиск по логам нагрузочного теста), `client_secret`
  не логируется, gitleaks чист, `check:bundle-secrets` чист, зависимости `pnpm audit --audit-level
  high` без находок; результаты в `docs/security/review-m8.md`.

**M8.4 · Нагрузочный тест k6** (1 д)
- *Зависит от:* M8.1 👤 (деплой preview)
- *Файлы:* `load/solecheck.js`, `load/README.md`, `docs/perf/m8-load.md`.
- *Готово заранее:* сценарий и README (18 тестов защиты адреса); k6 ещё не запускался. Нужны деплой preview, k6 и тестовые
  аккаунты с активными объявлениями (`load/README.md`).
- *Критерии:* сценарий architecture.md § 13.2 на `solecheck-preview`; отчёт по каждой цели (RPS,
  p95/p99, ошибки, 500 WS-соединений, CPU из Workers Logs); невыполненные цели — с планом.

**M8.5 · Производительность приложения** (0,5 д)
- *Зависит от:* M8.6
- *Критерии:* холодный старт, fps каталога, размер бандла на Android release по § 13.2; результаты в
  `docs/perf/m8-mobile.md`.

**M8.6 · Сборки и проверка на устройствах** (1 д) 👤
- *Зависит от:* M7
- *Критерии:* EAS `preview` APK собирается и устанавливается; ручной сценарий (регистрация → продажа
  → AI → покупка тест-картой → чат → доставка → вывод) проходит на Android APK и в Expo Go на iPhone;
  push на Android приходит; iOS работает без push; результаты в `docs/qa/m8-devices.md`.

**M8.7 · Релиз prod** (0,5 д) 👤
- *Зависит от:* M8.3, M8.4, M8.6
- *Критерии:* миграции применены к Neon `prod` из CI после merge; секреты prod заданы; **`EXPO_ACCESS_TOKEN`
  задан в prod** (деплой без него проходит, но push выключены); seed
  каталога (без dev-seed); **свой домен подключён к Resend и `EMAIL_FROM` переключён** (D2-1), письмо
  с кодом доходит на произвольный адрес; тексты условий, политики и дисклеймера AI получены от
  заказчика и заменили заглушки (D2-3); **webhook Stripe (`/api/v1/webhooks/stripe`) подписан ровно на
  события § 7.2: `payment_intent.succeeded`, `payment_intent.processing`, `payment_intent.payment_failed`,
  `payment_intent.canceled`, `charge.refunded`, `refund.failed`** (без последнего неудавшийся возврат никто не
  заметит); smoke-тест prod; APK `apk`-профиля в GitHub Release.

---

## Сводка

| Блок | Задач | Оценка, дней |
|---|---|---|
| M0 Скелет и инфраструктура | 10 | 8 |
| M1 Авторизация | 7 | 5,5 |
| M2 Каталог | 7 | 6,5 |
| M3 Продажа и AI | 8 | 6,5 |
| M4 Чат | 6 | 5,5 |
| M5 Оформление и заказы | 8 | 7 |
| M6 Кошельки | 7 | 5 |
| M7 Аккаунт и админка | 5 | 3 |
| M8 Укрепление и релиз | 7 | 5 |
| **Итого** | **65** | **≈ 52** |

Задача M4.7 (typing и presence) удалена: «online» и «píše…» не делаем (D2-12).
M6.1 (ядро кошелька) зависит только от M0.5; её нужно сделать до M5.3/M5.6, хотя она стоит в блоке M6.

Критический путь: M0.4 → M0.5 → M1.1 → M2.3 → M3.1 → M3.4 → M3.5 → M5.2 → M5.3 → M6.2 → M8.
Спайки S2 (AI) и S3 (Stripe в Expo Go) — самые рискованные; их результат может поменять M3.5 и M5.5.

---

## Приложение A. Трассировка: экран design.md → эндпоинт → задача

Каждый экран и действие из `docs/design.md` § 6 покрыты эндпоинтом `docs/api.yaml` (operationId) и
задачей плана. «Локально» — без сервера (AsyncStorage / SecureStore).

| Экран / действие (design.md) | Эндпоинты (operationId) | Задачи |
|---|---|---|
| A0 гейт, «Pokračovat přes Google» | `googleStart`, `googleComplete`, `exchangeCode` | M1.3, M1.4, M1.5 |
| A1 Přihlášení (вкл. `google_account`) | `login` | M1.1, M1.4 |
| A2 Registrace (согласие с условиями) | `register` | M1.1, M1.4 |
| A3 Ověření e-mailu, «Poslat kód znovu» | `confirmEmailVerification`, `requestEmailVerification` | M1.2, M1.4 |
| A6 Ověřte e-mail (гейт по `emailVerified = false` / `403 email_not_verified`) | `requestEmailVerification`, `confirmEmailVerification`, `getMe` | M1.2, M1.4 |
| A7 Doplňte telefon (гейт по `phone_required`) | **не нужен**: API не требует телефон для продажи (ТЗ: телефон «pro dopravce» — это телефон получателя, он вводится в K2); телефон можно указать в U9 (`updateMe`) | — |
| A4/A5 сброс пароля | `forgotPassword`, `resetPassword` | M1.2, M1.4 |
| C1 Katalog: поиск, чипы, «N párů», пагинация | `searchListings`, `getFacets` | M2.3, M2.5 |
| C2 Filtr (бренды, модели, размеры, цена, stav, AI, barva, kategorie, pohlaví, rok vydání, живой счётчик) | `getFacets`, `listProducts` (модели), `searchListings` (`total`) | M2.2, M2.3, M2.6 |
| C3 Řazení | `searchListings` (`sort`) | M2.5 |
| C4 Uložené filtry | локально | M2.6 |
| C5 Detail (AI-карта, «Další nabídky», продавец, своё/sold/недоступно) | `getListing`, `getMedia` | M2.4, M2.7 |
| C5 «Přidat do košíku» | локально (+ `quoteCheckout` в K1) | M5.1 |
| C5 «Napsat prodejci» | `openConversation` | M4.1, M4.5 |
| C5 своё: «Upravit», «Stáhnout z prodeje» | `updateListing`, `reopenListing`, `withdrawListing` | M3.1, M3.4, M3.8 |
| C6 Galerie | `getMedia` | M2.7 |
| P0 Prodat, черновики | `listMyListings?status=draft`, `deleteListing` | M3.1, M3.3 |
| P1 Model (популярные, поиск, пусто) | `listProducts` (`sort=popular`, `q`), `createListing` | M2.2, M3.1, M3.3 |
| P2 Detaily | `updateListing` | M3.1, M3.3 |
| P3 Fotky (6 слотов, заменить, удалить) | `uploadListingPhoto`, `deleteListingPhoto` | M3.2, M3.3 |
| P4 Souhrn, «Odeslat ke kontrole» | `submitListing` | M3.4, M3.3 |
| P5 Výsledek kontroly (все состояния) | `listListingAiChecks`, WS `ai_check.updated`, `reopenListing`, `deleteListing` | M3.5, M3.6, M4.3 |
| M1 Zprávy | `listConversations`, `getBadges`, WS `message.created` | M4.1, M4.5, M7.4 |
| M2 Chat: история, отправка, фото, ✓/✓✓, «Koupit» | `listMessages`, `sendMessage`, `uploadChatImage`, `markConversationRead`, `createRealtimeTicket`, `connectRealtime` | M4.1–M4.3, M4.5 |
| M3 Nahlásit zprávu | `reportMessage` | M4.6 |
| K1 Košík | `quoteCheckout` | M5.1 |
| K2 Doručení, «Uložit do profilu» | `getPublicConfig`, `updateMe` | M5.5, M1.6 |
| K3 Výdejní místo | виджет перевозчика (WebView), без нашего API | M5.5 |
| K4 Souhrn a platba (таймер резерва, «Zaplatit znovu», «Zrušit platbu») | `createCheckout`, `cancelPayment`, Stripe PaymentSheet | M5.2, M5.4, M5.5 |
| K5 Výsledek platby | `getPayment` | M5.4, M5.5 |
| U1 Účet (бейджи, баланс) | `getMe`, `getBadges`, `getWallet` | M1.6, M7.4 |
| U2/U3 Moje objednávky, «Potvrdit převzetí», «Napsat prodejci» | `listOrders?role=buyer`, `getOrder`, `confirmDelivery`, `openConversation` | M5.6, M5.7 |
| U4 Moje inzeráty (вкл. «Stažené») | `listMyListings`, `withdrawListing`, `reopenListing`, `deleteListing` | M3.8 |
| U5/U6 Prodeje: «Označit jako odeslané», «Napsat kupujícímu» | `listOrders?role=seller`, `getOrder` (`items[].conversationId`), `shipOrder`, `getConversation`* | M5.6, M5.7 |
| U7 Peněženka | `getWallet`, `listWalletTransactions`, `listMyPayouts` | M6.3, M6.6 |
| U8 Výplata | `getPayoutDetails`, `requestPayout` (`bankAccount`, `saveBankAccount`) | M6.3, M6.4, M6.6 |
| U8a Bankovní účet (IBAN) | `getPayoutDetails`, `setPayoutDetails` | M6.3, M6.6 |
| U9 Osobní údaje | `getMe`, `updateMe` | M1.6 |
| U9a Změna hesla | `changePassword` | M1.2, M1.6 |
| U10 Nastavení: тема, размеры, право, выход, удаление | локально; `logout`; `deleteMe` | M7.3, M7.4 |
| Push-регистрация (Android) | `registerPushToken` | M4.4 |
| AD0 Administrace (стек из таба Účet, не отдельный таб) | `getBadges` (`adminQueues`) | M7.5 |
| AD1/AD2 Ruční kontrola | `adminListAiReviews`, `adminGetAiReview`, `adminDecideAiReview` | M3.7 |
| AD3/AD4 Nahlášené zprávy | `adminListReports`, `adminGetReport`, `adminResolveReport` | M4.6 |
| AD5/AD6 Uživatelé a role | `adminListUsers`, `adminGetUser`, `adminSetUserRole` | M7.1 |
| AD7/AD8 Katalog modelů | `listProducts` (`includeArchived`), `adminListBrands`, `adminCreateProduct`, `adminUpdateProduct`, `adminUploadProductImage` | M7.2 |
| AD9 Výplaty | `adminListPayouts` | M6.5 |
| AD9a Detail výplaty («Zobrazit IBAN», «Schválit», «Zamítnout», «Označit jako vyplacené») | `adminGetPayout`, `adminRevealPayoutBankDetails`, `adminDecidePayout` | M6.5 |
| AD10 Objednávky | `adminListOrders` | M5.8 |
| AD11 Detail objednávky («Označit jako odeslané / doručené», «Zrušit a vrátit peníze») | `adminGetOrder`, `adminSetOrderStatus`, `adminCancelOrder` | M5.8 |

\* «Napsat kupujícímu» открывает конверсацию из `items[].conversationId` заказа; если её нет (`null`),
кнопка скрыта: создать конверсацию может только покупатель (ТЗ).


# SoleCheck: план реализации MVP

Для программиста. Архитектура — `docs/architecture.md`, контракт — `docs/api.yaml`, дизайн —
`docs/design.md` и `design/tokens.ts` (зона дизайнера). Решения заказчика — `docs/decisions.md`.

## Как читать

- Блоки M0…M8 идут по порядку; внутри блока задачи можно брать параллельно, если зависимости
  выполнены. Каждая задача — 0,5–1 день.
- Формат задачи: **ID · название** (оценка), *Зависит от*, *Файлы*, *Критерии приёмки*
  (проверяемые), *Тесты*.
- **Definition of done для любой задачи:** `pnpm lint && pnpm typecheck && pnpm format:check &&
  pnpm test` зелёные; новые эндпоинты есть в `docs/api.yaml` и проходят contract-тест; zod-схемы в
  `packages/contracts`; UI-тексты на чешском; нет секретов и PII в логах; все состояния экрана
  (загрузка, пусто, ошибка, офлайн) сделаны по `docs/design.md`.
- **Открытые вопросы** (architecture.md § 0) реализуются по варианту по умолчанию, пока заказчик
  не ответил иначе. Задачи, зависящие от вопроса, помечены `[Qn]`.
- Внешние действия (создание ресурсов Cloudflare/Neon/Stripe/Google/Resend, `wrangler secret`,
  деплой, EAS-сборка, push в git) выполняет **автор** или агент только с его явного согласия.
  Такие шаги помечены 👤.
- Приоритет: всё P1, кроме явно помеченных P2 (можно выкинуть без вреда для MVP).

---

## M0. Скелет монорепозитория и инфраструктура

**M0.1 · Монорепозиторий pnpm** (1 д)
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

**M0.2 · Пакеты `contracts`, `domain`, `design`** (0,5 д)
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

**M0.3 · Скелет Worker'а (Hono)** (1 д)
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

**M0.4 · Postgres, Prisma 7, миграции, роль приложения** (1 д)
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

**M0.5 · Триггеры и RLS-база** (1 д)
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

**M0.6 · Seed: ≈50 моделей и dev-пользователи** (0,5 д)
- *Зависит от:* M0.4
- *Файлы:* `prisma/seed/products.seed.ts` (≈50 популярных моделей: Nike, Jordan, Adidas, New
  Balance, Asics, Puma, Converse, Vans, Salomon…, реальные SKU и годы выхода, `image_url = null` [Q11]),
  `prisma/seed/dev.seed.ts` (только local/preview: 3 вымышленных пользователя `*@example.test`,
  1 админ, 20 активных объявлений с фото-заглушками и готовыми `ai_checks`), `pnpm db:seed`.
- *Критерии:* seed идемпотентен (upsert по `sku`); повторный запуск не дублирует; dev-seed
  отказывается работать при `APP_ENV=production`; данные вымышленные.
- *Тесты:* unit: все SKU уникальны, категории и цвета из enum; integration: двойной запуск.

**M0.7 · Скелет Expo-приложения** (1 д)
- *Зависит от:* M0.2
- *Файлы:* `apps/mobile/{package.json,app.config.ts,eas.json,babel.config.js,metro.config.js,jest.config.js}`,
  `app/_layout.tsx`, `app/(tabs)/{_layout,index,catalog,sell,messages,account}.tsx`,
  `src/ui/` (Text, Button, Screen на токенах `@solecheck/design/tokens`), `src/api/client.ts`
  (fetch + zod-парсинг + `Error`), `scripts/check-expo-go.ts` (корень). Expo SDK 58, scheme
  `solecheck`, owner `hermanbohdan50`, bundle/package `io.github.bohdanherman.solecheck`.
- *Критерии:* приложение открывается в Expo Go на iOS и Android, 5 вкладок (Domů, Katalog,
  Prodat, Zprávy, Účet) с чешскими подписями; экран «Domů» показывает ответ `/health`;
  `pnpm check:expo-go` проходит; `expo-doctor` без ошибок.
- *Тесты:* jest-expo: рендер вкладок; unit клиента API (ошибка → типизированный `ApiError`).

**M0.8 · CI** (0,5 д)
- *Зависит от:* M0.3, M0.4, M0.7
- *Файлы:* `.github/workflows/ci.yml` (jobs: checks, database, build — как в «Здравке»),
  `scripts/check-bundle-secrets.ts`, `.github/workflows/codeql.yml`.
- *Критерии:* PR запускает format, lint, typecheck, unit, workerd, миграции на чистом Postgres,
  `db:check`, integration, `wrangler deploy --dry-run`, gitleaks, check-expo-go; actions закреплены
  по SHA.
- *Тесты:* сам CI зелёный на ветке.

**M0.9 · Contract-тест OpenAPI** (0,5 д)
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
  коллажу и запасной модели → ADR-08.
- S3 Stripe PaymentSheet в Expo Go (iOS и Android) с test-картой 4242… и 3DS-картой 4000 0027 6000 3184.
- S4 Google OAuth через серверный мост + `WebBrowser.openAuthSessionAsync` в Expo Go (redirect
  `exp://…/--/auth`).
- S5 Durable Object с WS Hibernation в `wrangler dev` и из Expo Go.
- *Критерии:* по каждому спайку — «работает / не работает / обходной путь» с цифрами; спайковый код
  удалён или превращён в тест.

---

## M1. Авторизация и аккаунт

**M1.1 · Better Auth: email + пароль** (1 д)
- *Зависит от:* M0.5
- *Файлы:* `apps/api/src/server/auth/{better-auth.ts,context.ts,policies.ts}`,
  `src/routes/auth.ts` (`/auth/register`, `/auth/login`, `/auth/logout`), миграция для
  `auth_*` при необходимости, `packages/contracts/src/auth.ts`, `packages/domain/src/password.ts`
  (длина, список частых паролей).
- *Критерии:* регистрация возвращает `AuthSession`; повторный email → 409 `email_taken`;
  неверный пароль и неизвестный email → одинаковый 401 `invalid_credentials`; пароль хэширован scrypt
  (в БД нет открытого текста); сессия 30 дней, скользящая; `logout` отзывает сессию (следующий
  запрос 401); `RL_AUTH` 10/мин на IP → 429; CPU входа на preview ≤ 200 мс p95 (замер в
  `docs/perf/m1.md`).
- *Тесты:* workerd: успешные и ошибочные пути, rate limit, отзыв сессии; unit: политика пароля.

**M1.2 · Подтверждение email и сброс пароля (коды), Mailer** (1 д)
- *Зависит от:* M1.1
- *Файлы:* `server/notify/mailer.ts` (интерфейс; `ResendMailer`, `LogRedactedMailer` для local),
  шаблоны писем на чешском, `routes/auth.ts` (`/auth/email/verify/*`, `/auth/password/*`).
- *Критерии:* код 6 цифр, TTL 15 мин, 5 попыток, в БД хранится хэш; `forgot` для неизвестного email
  отвечает так же, как для известного (202); после `reset` все сессии отозваны; ≤ 3 письма за 15 мин
  на email; без подтверждения `POST /listings` → 403 `email_not_verified`; в local код не пишется в
  лог открытым текстом (только факт отправки), dev-код доступен через `dev.seed`-утилиту.
- *Тесты:* workerd: весь цикл с мок-Mailer, истечение, перебор, отзыв сессий.
- 👤 Аккаунт Resend и `RESEND_API_KEY` [Q9].

**M1.3 · Google OAuth (серверный мост + PKCE)** (1 д)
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

**M1.4 · Мобильное: экраны входа и регистрации** (1 д)
- *Зависит от:* M1.1, M1.2, M0.7
- *Файлы:* `app/auth/{login,register,verify,forgot,reset}.tsx`, `src/auth/{token-store.ts,session.tsx}`,
  `src/features/account/`.
- *Критерии:* токен только в SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`); 401 от любого
  запроса → выход и экран входа; формы валидируются той же zod-схемой; ввод кода с автозаполнением
  (`textContentType="oneTimeCode"`); каталог доступен без входа [Q14], действия «Prodat»,
  «Napsat», «Koupit» ведут на вход.
- *Тесты:* jest-expo: формы, ошибки сервера отображаются по `code`, хранилище токена (мок SecureStore).

**M1.5 · Мобильное: вход через Google** (0,5 д)
- *Зависит от:* M1.3, M1.4
- *Файлы:* `src/auth/google.ts` (verifier/challenge через `expo-crypto`, `expo-web-browser`,
  `Linking.createURL('/--/auth')` в Expo Go и `solecheck://auth` в сборке).
- *Критерии:* вход работает в Expo Go на iPhone и в Android-сборке; отмена в браузере возвращает
  на экран входа без ошибки.
- *Тесты:* unit: PKCE (вектор из RFC 7636); ручная проверка на обоих устройствах.

**M1.6 · Профиль (`/me`)** (0,5 д)
- *Зависит от:* M1.1
- *Файлы:* `routes/me.ts`, `server/auth/me.ts`, `app/(tabs)/account.tsx`, `app/account/profile.tsx`.
- *Критерии:* `GET/PATCH /me` по контракту; телефон в E.164 (UI принимает «777 123 456» и
  добавляет +420); роль нельзя изменить через `PATCH /me` (лишнее поле → 400).
- *Тесты:* workerd + jest-expo.

**M1.7 · Скрипт назначения первого админа** (0,5 д)
- *Зависит от:* M1.1
- *Файлы:* `scripts/admin-grant.ts`, `pnpm admin:grant <email>`.
- *Критерии:* работает только с `DATABASE_URL` владельца; пишет `audit_log`; без аргумента —
  понятная ошибка.
- *Тесты:* integration.

---

## M2. Каталог, фильтр, деталь

**M2.1 · Размерные таблицы и цвета в `domain`** (1 д)
- *Зависит от:* M0.2
- *Файлы:* `packages/domain/src/sizes/{nike.ts,adidas.ts,new-balance.ts,asics.ts,puma.ts,…,index.ts}`,
  `colors.ts`.
- *Критерии:* `toEu(brand, system, size, gender)` и `fromEu(...)` для всех брендов seed'а;
  неизвестный бренд → общая таблица по умолчанию; округление к ближайшему шагу 0,5.
- *Тесты:* unit: таблицы для каждого бренда, property-based «EU → US → EU» возвращает исходное в
  пределах шага.

**M2.2 · `GET /products`, `/products/{id}`, `/catalog/facets`** (0,5 д)
- *Зависит от:* M0.6
- *Файлы:* `server/catalog/products.ts`, `server/catalog/facets.ts`, `routes/catalog.ts`.
- *Критерии:* поиск `q` по триграммам (≥ 2 символа) находит «dunk panda» и SKU «DD1391»;
  архивные видны только админу; фасеты кэшируются в KV на 60 с.
- *Тесты:* integration: поиск, пагинация, архив; workerd: кэш KV.

**M2.3 · `GET /listings`: фильтры, сортировки, cursor** (1 д)
- *Зависит от:* M2.1, M2.2
- *Файлы:* `server/catalog/search-listings.ts`, `server/catalog/cursor.ts`.
- *Критерии:* все фильтры из `api.yaml` работают и комбинируются; US/UK размер пересчитывается по
  бренду; сортировки `newest/price_asc/price_desc/ai_desc` с keyset-курсором без дублей и пропусков
  при вставке новых строк; `total` только на первой странице; только `active` (+`sold` при
  `includeSold`); зарезервированные помечены `isReserved`; запросы используют индексы (EXPLAIN в
  тесте на 10 000 строк без Seq Scan по `listings`); p95 ≤ 300 мс на preview.
- *Тесты:* integration: матрица фильтров, пагинация с конкурентной вставкой, EXPLAIN-проверка.

**M2.4 · `GET /listings/{id}` и выдача медиа** (1 д)
- *Зависит от:* M2.3
- *Файлы:* `server/catalog/listing-detail.ts`, `server/media/{keys.ts,serve.ts,visibility.ts}`,
  `routes/media.ts`.
- *Критерии:* публичное объявление видно всем, черновик — только владельцу и админу (иначе 404);
  `otherSizes` — активные объявления той же модели; `/media/*` отдаёт публичные фото с
  `immutable`-кэшем и ETag, приватные — только владельцу/админу; ключ вне шаблона → 404.
- *Тесты:* integration + workerd: видимость, IDOR (чужой черновик → 404), кэш-заголовки, 304.

**M2.5 · Мобильное: каталог и поиск** (1 д)
- *Зависит от:* M2.3, M0.7
- *Файлы:* `src/features/catalog/{CatalogScreen,ListingCard,FilterChips,SortMenu}.tsx`,
  `app/(tabs)/catalog.tsx`, `app/(tabs)/index.tsx`.
- *Критерии:* сетка 2 колонки (FlashList), бесконечная прокрутка, pull-to-refresh, поиск с
  debounce 300 мс, чипы активных фильтров со сбросом, счётчик «N párů», AI-бейдж на карточке,
  «Rezervováno» / «Prodáno»; 60 fps на Android release (проверка в M8).
- *Тесты:* jest-expo: состояния (загрузка, пусто «Nic jsme nenašli», ошибка), пагинация.

**M2.6 · Мобильное: фильтр и сохранённые фильтры** (1 д)
- *Зависит от:* M2.5, M2.1
- *Файлы:* `src/features/catalog/FilterSheet.tsx`, `src/state/saved-filters.ts`.
- *Критерии:* все фильтры ТЗ, кроме «typ prodeje» (скрыт, decisions.md); размер в EU/US/UK с
  переключателем; цена — двойной слайдер; «Uložit» сохраняет до 10 фильтров локально [Q7];
  «Zobrazit N párů» показывает `total` при изменении фильтра.
- *Тесты:* jest-expo: сериализация фильтра в query, восстановление сохранённого.

**M2.7 · Мобильное: деталь объявления и AI-карта** (1 д)
- *Зависит от:* M2.4
- *Файлы:* `src/features/listing-detail/{ListingDetailScreen,Gallery,AiCard,SizeRow}.tsx`,
  `app/listing/[id].tsx`.
- *Критерии:* галерея 6 фото с индикатором, ряд размеров (переход к другому объявлению), цена,
  «Doprava 100 Kč», AI-карта (pct, оценка, дефекты, «Zkontrolováno týmem» при ручной проверке,
  пояснение «AI odhad»), продавец (имя), кнопки «Napsat prodejci» и «Do košíku» (неактивны для
  своего/зарезервированного/проданного).
- *Тесты:* jest-expo: варианты AI-карты, свои/чужие объявления.

---

## M3. Продажа и AI-проверка

**M3.1 · Черновики: `POST/PATCH/DELETE /listings`, `/me/listings`** (1 д)
- *Зависит от:* M1.2, M2.4
- *Файлы:* `server/listings/{create.ts,update.ts,delete.ts,mine.ts}`, `packages/domain/src/state-machines.ts`.
- *Критерии:* поля и ограничения по контракту; правки по статусу (§ 5.4); `If-Match` → 409
  `version_conflict`; удаление только `draft/rejected/withdrawn` без заказов; продавец без телефона →
  403 `phone_required`; чужое объявление → 404.
- *Тесты:* unit: автомат статусов (все пары переходов × акторы); integration: IDOR, конфликт версий.

**M3.2 · Загрузка фото листинга** (1 д)
- *Зависит от:* M3.1
- *Файлы:* `server/media/{upload.ts,jpeg.ts}` (magic bytes, размеры из SOF, вырезание APP1/EXIF),
  `routes/listings-photos.ts`.
- *Критерии:* только в `draft`; > 2 MiB → 413; не JPEG → 415; EXIF отсутствует в сохранённом
  объекте; замена угла удаляет старые объекты R2; `RL_UPLOAD` 30/мин.
- *Тесты:* unit: парсер JPEG на фикстурах (с EXIF/GPS, без, PNG под видом JPEG); workerd: R2
  (Miniflare), лимиты.

**M3.3 · Мобильное: мастер «Nový inzerát»** (1 д)
- *Зависит от:* M3.1, M3.2
- *Файлы:* `src/features/sell/{PickProduct,Details,Photos,Review}.tsx`, `src/media/{capture.ts,compress.ts,upload.ts}`,
  `app/(tabs)/sell.tsx`.
- *Критерии:* 4 шага; выбор модели поиском по каталогу; 6 слотов по углам с подсказкой,
  что снимать; сжатие до 1600 px и превью 480 px на устройстве; загрузка каждого фото сразу с
  прогрессом и повтором; черновик продолжается после перезапуска приложения.
- *Тесты:* jest-expo: шаги, валидация, повтор загрузки (мок fetch).

**M3.4 · Submit и Queue `ai-checks`** (0,5 д)
- *Зависит от:* M3.2
- *Файлы:* `server/listings/submit.ts`, `routes/listings.ts` (`submit`, `unsubmit`, `withdraw`,
  `reopen`), `wrangler.jsonc` (queues, DLQ).
- *Критерии:* без 6 фото → 422 `photos_incomplete`; повторный submit → 409; ставит `ai_checks`
  (`queued`) и сообщение в очередь в одной логической операции (сообщение отправляется после COMMIT;
  при сбое отправки Cron через 5 мин переотправляет `queued` старше 5 мин); `RL_AI_SUBMIT` и
  `AI_DAILY_CAP` → 429; `unsubmit` только из `queued`.
- *Тесты:* workerd: очередь (Miniflare), лимиты, переотправка застрявших.

**M3.5 · AI-консьюмер** (1 д)
- *Зависит от:* M3.4, S2
- *Файлы:* `src/queues/ai-checks.ts`, `server/ai/{prompt.ts,schema.ts,run.ts,models.ts}`,
  `packages/domain/src/ai-rules.ts`, `packages/contracts/src/ai.ts`.
- *Критерии:* промпт и схема как в architecture.md § 9.3; `AI_MODE=mock` для local/тестов;
  таймаут 60 с; невалидный JSON → одна попытка ремонта, затем retry 30/120/300 с; после 3 попыток и
  в DLQ → `needs_review/ai_failed`; повторная доставка не создаёт вторую проверку; правила § 9.4
  (порог из `AI_REVIEW_THRESHOLD_PCT`, SKU, unusable); `ok` → `active` + денормализация +
  KV-видимость; `model_version` ≤ 20 символов; `duration_ms` записан; в логах нет содержимого фото и
  ответа модели.
- *Тесты:* unit: `ai-rules` (таблица случаев на границах 89.99/90.00); workerd: консьюмер с мок-AI
  (успех, мусор, таймаут, DLQ, дубликат сообщения).

**M3.6 · Мобильное: экран результата AI** (0,5 д)
- *Зависит от:* M3.5, M3.3
- *Файлы:* `src/features/ai-check/{AiCheckScreen,AngleGrid,ResultRing}.tsx`.
- *Критерии:* ожидание с прогрессом (опрос `GET /listings/{id}/ai-checks` каждые 5 с, позже — WS);
  результат как в макете 4 (оценка, pct, отметки по углам, дефекты); «Čeká na kontrolu týmem»
  при `needs_review`; «Upravit fotky» → `unsubmit`/`reopen`.
- *Тесты:* jest-expo: все статусы проверки.

**M3.7 · Админ: очередь ручной проверки** (1 д)
- *Зависит от:* M3.5
- *Файлы:* `server/admin/ai-reviews.ts`, `routes/admin.ts`, `app/admin/{_layout,reviews,review/[id]}.tsx`,
  `server/admin/audit.ts`.
- *Критерии:* только `admin` (иначе 403); очередь старые первыми; approve (с правкой значений) →
  `active`, reject (с обязательной причиной) → `rejected`; `reviewed_by/at`; `audit_log`;
  повтор решения с тем же `Idempotency-Key` возвращает тот же ответ; решение по уже
  рассмотренной → 409.
- *Тесты:* integration: роли, идемпотентность, переходы; jest-expo: экран решения.

**M3.8 · «Moje inzeráty»** (0,5 д)
- *Зависит от:* M3.1
- *Файлы:* `app/account/listings.tsx`, `src/features/sell/MyListings.tsx`.
- *Критерии:* вкладки по статусам, действия по статусу (upravit, stáhnout, smazat, znovu odeslat).
- *Тесты:* jest-expo.

---

## M4. Чат

**M4.1 · Конверсации и сообщения (REST)** (1 д)
- *Зависит от:* M2.4, M1.2
- *Файлы:* `server/chat/{conversations.ts,messages.ts,read.ts}`, `routes/chat.ts`.
- *Критерии:* get-or-create (одна на `listing × buyer`), свой листинг → 422; отправка идемпотентна
  по `clientMessageId` (200 при повторе); `last_message_at`; `after`-догрузка; `read` ставит
  `read_at` только у входящих; `unreadCount`; `RL_MSG` 30/мин; чужая конверсация → 404.
- *Тесты:* integration: IDOR (третий пользователь), RLS (как `solecheck_app`), идемпотентность,
  пагинация.

**M4.2 · Фото в чате** (0,5 д)
- *Зависит от:* M4.1, M3.2
- *Файлы:* `routes/chat.ts` (`/images`), `server/media/visibility.ts`.
- *Критерии:* `imageKey` принадлежит этой конверсации (иначе 400); фото видят только участники и
  админ при жалобе; неиспользованные ключи удаляются Cron через 24 ч.
- *Тесты:* workerd + integration.

**M4.3 · Durable Object `UserHub` и тикеты** (1 д)
- *Зависит от:* M4.1, S5
- *Файлы:* `src/durable/user-hub.ts`, `routes/realtime.ts`, `server/chat/fanout.ts`,
  `packages/contracts/src/realtime.ts`, `wrangler.jsonc` (durable_objects, migrations).
- *Критерии:* тикет HMAC, 60 с, nonce одноразовый; WS Hibernation, `ping/pong` автоответом;
  `deliver()` возвращает число сокетов; `message.created`, `message.read` приходят всем устройствам
  обоих участников; `logout` закрывает сокет устройства (код 4401); DO не хранит тексты сообщений.
- *Тесты:* workerd: подключение, повтор тикета → отказ, доставка на 2 устройства, закрытие при logout.

**M4.4 · Push-уведомления (Queue `notifications`)** (1 д)
- *Зависит от:* M4.3
- *Файлы:* `src/queues/notifications.ts`, `server/notify/expo-push.ts`, `routes/me.ts`
  (`/me/push-tokens`), `src/push/register.ts` (мобильное, только Android-сборка; в Expo Go на iOS
  пропускается без ошибки).
- *Критерии:* push уходит, только если у получателя 0 сокетов; текст без содержимого сообщения
  («Nová zpráva od Tom»); квитанции проверяются Cron, `DeviceNotRegistered` → `disabled_at`;
  батчи ≤ 100.
- *Тесты:* workerd: мок Expo API, батчинг, отключение токена.
- 👤 Firebase-проект, FCM V1 ключ в EAS, `GOOGLE_SERVICES_JSON`, `EXPO_ACCESS_TOKEN`.

**M4.5 · Мобильное: список конверсаций и чат** (1 д)
- *Зависит от:* M4.1, M4.3
- *Файлы:* `src/realtime/{socket.ts,events.ts}`, `src/features/chat/{ConversationList,ChatScreen,Bubble,Composer}.tsx`,
  `app/(tabs)/messages.tsx`, `app/chat/[id].tsx`.
- *Критерии:* как макет 5: шапка с объявлением и «Koupit», пузыри, время, ✓✓ прочитано;
  оптимистичная отправка с повтором при ошибке (тот же `clientMessageId`); переподключение с
  backoff и догрузкой `after`; бейдж непрочитанных на вкладке; фото с камеры/галереи.
- *Тесты:* jest-expo: оптимистичная отправка, дедупликация по `clientMessageId`, переподключение (мок WS).

**M4.6 · Жалобы на сообщения + админ** (1 д)
- *Зависит от:* M4.1, M3.7
- *Файлы:* `server/chat/reports.ts`, `server/admin/reports.ts`, `app/admin/reports.tsx`.
- *Критерии:* жалобу подаёт только получатель (на своё → 422); повтор → 200; админ видит
  сообщение + ≤ 5 соседних из той же конверсации и больше ничего; `hide_message` скрывает у обоих
  (WS `message.hidden`), `blockListing` переводит объявление в `rejected`; `audit_log`.
- *Тесты:* integration: админ не может читать конверсации без жалоб (RLS и сервис).

**M4.7 · Typing и presence** (0,5 д, **P2** [Q8])
- *Зависит от:* M4.3
- *Критерии:* «píše…» показывается ≤ 1 с, гаснет через 5 с; DO отбрасывает typing в чужие
  конверсации.
- *Тесты:* workerd.

---

## M5. Корзина, оформление, оплата, заказы

**M5.1 · Корзина (локально) и `POST /checkout/quote`** (0,5 д)
- *Зависит от:* M2.4
- *Файлы:* `src/state/cart.ts` (zustand + AsyncStorage), `server/checkout/quote.ts`,
  `app/checkout/cart.tsx`.
- *Критерии:* корзина переживает перезапуск; группировка по продавцам; 100 Kč на заказ [Q1];
  недоступные пары показаны с причиной и исключены из суммы.
- *Тесты:* unit: расчёт (`domain/checkout.ts`); integration: quote; jest-expo: корзина.

**M5.2 · `POST /checkout`: резерв, заказы, PaymentIntent** (1 д)
- *Зависит от:* M5.1, S3
- *Файлы:* `server/checkout/create.ts`, `server/stripe/client.ts` (fetch-клиент, `createSubtleCryptoProvider`),
  `server/security/idempotency.ts`, `routes/checkout.ts`.
- *Критерии:* сумма только серверная; `FOR UPDATE` + условный UPDATE резерва; занятые → 409
  `listing_unavailable` с `listingIds`; свой листинг → 409; `Idempotency-Key` обязателен
  (повтор — тот же ответ, другое тело → 422); PI: `currency=czk`, `amount = total×100`,
  `payment_method_types=['card']`, idempotency key = `payment.id`; ошибка Stripe → резерв снят,
  502; ключ `sk_live` вне prod → Worker не стартует.
- *Тесты:* integration: **20 параллельных checkout одной пары → ровно 1 успешный**; идемпотентность;
  workerd: мок Stripe (успех, 5xx).
- 👤 Stripe test-аккаунт, `STRIPE_SECRET_KEY`.

**M5.3 · Вебхук Stripe** (1 д)
- *Зависит от:* M5.2
- *Файлы:* `routes/webhooks.ts`, `server/stripe/{webhook.ts,handlers.ts}`.
- *Критерии:* неверная подпись → 400; `stripe_events` дедуплицирует (повтор → 200 без эффекта);
  `succeeded` → payment/orders `paid`, листинги `sold` (`sold_order_id`), проводки `sale_paid`
  (пока заглушка-вызов `wallet`, полноценно в M6.1), push продавцам; оплата после потери резерва →
  авто-refund и `cancelled/listing_unavailable`; `canceled` → заказы `cancelled`, резерв снят;
  ошибка обработки → 500 и откат.
- *Тесты:* workerd: подписанные фикстуры событий (Stripe test helpers), дубликаты, порядок
  `processing` → `succeeded`, гонка.
- 👤 Endpoint вебхука в Stripe Dashboard для preview, `STRIPE_WEBHOOK_SECRET`.

**M5.4 · `GET /payments/{id}`, отмена, Cron истечения** (0,5 д)
- *Зависит от:* M5.3
- *Файлы:* `server/checkout/payments.ts`, `server/jobs/{index.ts,expire-reservations.ts}`,
  `wrangler.jsonc` (cron `*/5 * * * *`).
- *Критерии:* сверка со Stripe при статусе старше 10 с; `cancel` из `requires_payment` снимает
  резерв сразу; Cron отменяет просроченные PI и заказы (`payment_expired`); корректность резерва не
  зависит от Cron (тест с выключенным Cron).
- *Тесты:* workerd: `scheduled()` с фиктивным временем.

**M5.5 · Мобильное: доставка, контакт, оплата** (1 д)
- *Зависит от:* M5.2, M5.4
- *Файлы:* `app/checkout/{shipping,contact,pay,result}.tsx`, `src/features/checkout/{PickupPointPicker.tsx,packeta-widget.html}`,
  `StripeProvider` в `app/_layout.tsx`.
- *Критерии:* для каждого продавца способ доставки и пункт: виджет Packeta в WebView
  (`react-native-webview`), PPL/Balíkovna — виджет или ручной ввод [Q12]; телефон обязателен;
  PaymentSheet только карта, `urlScheme` для 3DS в Expo Go и в сборке; после оплаты опрос
  `GET /payments/{id}` до `succeeded` (≤ 30 с, затем «Ověřujeme platbu…»); закрытие PaymentSheet →
  `cancel`; корзина очищается от купленных.
- *Тесты:* jest-expo: шаги, ошибки 409 (показ недоступных пар); ручная оплата тест-картами на
  iPhone (Expo Go) и Android.
- 👤 Ключ виджета Packeta (`EXPO_PUBLIC_PACKETA_API_KEY`).

**M5.6 · Исполнение заказа: ship, confirm-delivery, авто-доставка** (1 д)
- *Зависит от:* M5.3
- *Файлы:* `server/checkout/orders.ts`, `routes/orders.ts`, `server/jobs/auto-deliver.ts`.
- *Критерии:* `ship` только продавец этого заказа из `new/paid` [Q13 tracking]; `confirm-delivery`
  только покупатель из `shipped` [Q2]; Cron переводит `shipped` старше `AUTO_DELIVERY_DAYS` в
  `delivered`; каждый переход шлёт WS `order.updated` и push; продавец не видит неоплаченные заказы.
- *Тесты:* unit: автомат заказа; integration: роли, IDOR, Cron.

**M5.7 · Мобильное: мои покупки и продажи** (1 д)
- *Зависит от:* M5.6
- *Файлы:* `app/account/{purchases,sales}.tsx`, `app/order/[id].tsx`, `src/features/orders/`.
- *Критерии:* список и деталь с таймлайном статусов; продавец видит получателя и пункт, кнопку
  «Odesláno» (+ номер отслеживания); покупатель — «Převzato» с подтверждением и дату авто-доставки;
  бейдж «k odeslání».
- *Тесты:* jest-expo.

**M5.8 · Админ: заказы, принудительный статус, отмена с возвратом** (0,5 д)
- *Зависит от:* M5.6, M6.1
- *Файлы:* `server/admin/orders.ts`, `app/admin/orders.tsx`.
- *Критерии:* отмена с refund (idempotency `refund:{order_id}`) только пока деньги не в
  `available` (иначе 409 `funds_released`) [Q5]; частичный refund, если в платеже несколько
  заказов; `relistListing` возвращает пару в `active`; `audit_log`.
- *Тесты:* integration + мок Stripe.

---

## M6. Кошельки и выплаты

**M6.1 · Ledger-ядро** (1 д)
- *Зависит от:* M0.5
- *Файлы:* `server/wallet/{ledger.ts,accounts.ts,post.ts}`, `packages/domain/src/ledger.ts`.
- *Критерии:* `post(kind, idempotencyKey, entries[])` в текущей транзакции: блокирует счета в
  порядке `id`, вставляет проводки, обновляет `balance_czk`; сумма ≠ 0 → ошибка (и в коде, и
  триггером); повтор ключа — no-op; счёт продавца не уходит в минус (CHECK).
- *Тесты:* property-based (`fast-check`): любая последовательность допустимых операций сохраняет
  инвариант «сумма всех счетов = 0» и неотрицательность счетов продавцов; integration: параллельные
  проводки на один счёт.

**M6.2 · Проводки по заказам** (0,5 д)
- *Зависит от:* M6.1, M5.3, M5.6
- *Файлы:* `server/wallet/sales.ts`, `server/jobs/release-holds.ts`.
- *Критерии:* `sale_paid` при оплате, `sale_released` при `delivered` (или Cron после
  `WALLET_HOLD_DAYS`) [Q3], `sale_refunded` при отмене; `fee_czk` из `PLATFORM_FEE_BPS` (0);
  повтор вебхука и Cron не дублируют.
- *Тесты:* integration: полный цикл заказ → оплата → доставка → available; отмена; дубли.

**M6.3 · API кошелька и реквизиты** (1 д)
- *Зависит от:* M6.1
- *Файлы:* `server/wallet/{read.ts,payout-details.ts,crypto.ts}`, `packages/domain/src/iban.ts`,
  `routes/wallet.ts`.
- *Критерии:* `GET /wallet`, `/wallet/transactions` по контракту; IBAN проверяется mod-97,
  шифруется AES-256-GCM (`PAYOUT_DETAILS_KEY`), в API отдаются только последние 4 символа;
  в логах IBAN нет.
- *Тесты:* unit: IBAN (валидные CZ/SK/DE, неверная контрольная сумма), шифрование туда-обратно;
  integration: IDOR.

**M6.4 · Заявки на вывод** (0,5 д)
- *Зависит от:* M6.3
- *Файлы:* `server/wallet/payouts.ts`.
- *Критерии:* сумма ≥ `PAYOUT_MIN_CZK` и ≤ available; одна открытая заявка; `Idempotency-Key`;
  проводка `payout_requested`.
- *Тесты:* integration: **10 параллельных заявок на весь баланс → одна успешная**, остальные 409/422;
  недостаточно средств.

**M6.5 · Админ: обработка выплат** (0,5 д)
- *Зависит от:* M6.4, M3.7
- *Файлы:* `server/admin/payouts.ts`, `app/admin/payouts.tsx`.
- *Критерии:* approve / reject (возврат в available) / mark_paid (обязательный `bankReference`,
  проводка `payout_paid`); раскрытие IBAN пишет `audit_log`; продавцу push и email.
- *Тесты:* integration: переходы, повторы, аудит.

**M6.6 · Мобильное: Peněženka** (1 д)
- *Зависит от:* M6.3, M6.4
- *Файлы:* `app/account/wallet.tsx`, `src/features/wallet/`.
- *Критерии:* три баланса с пояснениями («Čeká na doručení», «K výběru», «Ve výplatě»), история,
  форма IBAN, «Vybrat peníze» с выбором суммы, статус заявок.
- *Тесты:* jest-expo.

**M6.7 · Ночная сверка ledger** (0,5 д)
- *Зависит от:* M6.2
- *Файлы:* `server/jobs/reconcile-ledger.ts`.
- *Критерии:* сравнивает `balance_czk` с суммой проводок и сумму всех счетов с 0; расхождение —
  ошибка в логе (без PII) и счётчик в `GET /me/badges.adminQueues`.
- *Тесты:* integration с искусственно испорченным кэшем.

---

## M7. Аккаунт и админка (остальное)

**M7.1 · Админ: пользователи и роли** (0,5 д)
- *Зависит от:* M3.7
- *Файлы:* `server/admin/users.ts`, `app/admin/users.tsx`.
- *Критерии:* поиск по email/имени; смена роли; последний админ не может снять роль (409
  `last_admin`); `audit_log`; смена роли действует на следующем запросе (роль читается из БД, не из
  токена).
- *Тесты:* integration.

**M7.2 · Админ: каталог моделей** (1 д)
- *Зависит от:* M2.2
- *Файлы:* `server/admin/products.ts`, `app/admin/products/{index,[id]}.tsx`.
- *Критерии:* создать/изменить/архивировать; удалить только без объявлений; уникальный SKU → 409;
  загрузка фото модели [Q11]; сброс кэша фасетов.
- *Тесты:* integration; jest-expo: форма.

**M7.3 · Удаление аккаунта** (0,5 д) [Q10]
- *Зависит от:* M5.6, M6.3
- *Файлы:* `server/auth/delete-account.ts`, `app/account/delete.tsx`.
- *Критерии:* при открытых заказах или ненулевом кошельке → 409; иначе анонимизация (email →
  `deleted+{id}@invalid`, имя «Smazaný uživatel», телефон null), удаление сессий, push-токенов,
  реквизитов; активные объявления → `withdrawn`; заказы и проводки сохраняются.
- *Тесты:* integration.

**M7.4 · Бейджи и вкладка «Domů»** (0,5 д)
- *Зависит от:* M4.5, M5.7
- *Файлы:* `routes/me.ts` (`/me/badges`), `app/(tabs)/index.tsx`.
- *Критерии:* бейджи на вкладках обновляются при открытии приложения и по WS `badges`; «Domů» —
  новые объявления и быстрый вход в фильтр (по `docs/design.md`).
- *Тесты:* jest-expo.

**M7.5 · Админ-вкладка и навигация** (0,5 д)
- *Зависит от:* M3.7, M4.6, M6.5, M7.1, M7.2
- *Файлы:* `app/admin/_layout.tsx`, `app/(tabs)/account.tsx`.
- *Критерии:* вход в админку из «Účet» только при `role=admin`; счётчики очередей; любой
  `/admin/*` без роли → 403 (сервер), UI не показывает пункт.
- *Тесты:* jest-expo + workerd (403 для customer на всех admin-маршрутах — генерируется из `api.yaml`).

---

## M8. Укрепление, нагрузка, релиз

**M8.1 · Rate limiting и заголовки — полный аудит** (0,5 д)
- *Зависит от:* M7
- *Критерии:* каждый маршрут привязан к биндингу из architecture.md § 13.3 (тест перечисляет
  маршруты из `api.yaml`); `Retry-After`; нет CORS-заголовков; `no-store` на приватных ответах.
- *Тесты:* workerd.

**M8.2 · IDOR- и RLS-матрица** (1 д)
- *Зависит от:* M7
- *Файлы:* `apps/api/test/integration/idor.test.ts`.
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
- *Критерии:* миграции применены к Neon `prod` из CI после merge; секреты prod заданы; seed
  каталога (без dev-seed); smoke-тест prod; APK `apk`-профиля в GitHub Release.

---

## Сводка

| Блок | Задач | Оценка, дней |
|---|---|---|
| M0 Скелет и инфраструктура | 10 | 8 |
| M1 Авторизация | 7 | 5,5 |
| M2 Каталог | 7 | 6,5 |
| M3 Продажа и AI | 8 | 6,5 |
| M4 Чат | 7 | 6 (из них 0,5 P2) |
| M5 Оформление и заказы | 8 | 6,5 |
| M6 Кошельки | 7 | 5 |
| M7 Аккаунт и админка | 5 | 3 |
| M8 Укрепление и релиз | 7 | 5 |
| **Итого** | **66** | **≈ 52** |

Критический путь: M0.4 → M0.5 → M1.1 → M2.3 → M3.1 → M3.4 → M3.5 → M5.2 → M5.3 → M6.2 → M8.
Спайки S2 (AI) и S3 (Stripe в Expo Go) — самые рискованные; их результат может поменять M3.5 и M5.5.

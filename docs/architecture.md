# SoleCheck: архитектура MVP

Статус: **утверждено заказчиком** (2026-12-18, `docs/decisions.md` → «Решения второго раунда»).
Автор: агент-архитектор. Сверено с `docs/design.md` (§ 0 и приложение [ARCH]).

Источники: `SoleCheck - projektovy navrh.pdf` (ТЗ), `docs/decisions.md` (приоритет над ТЗ),
`mockups/` (лишь пример внешнего вида), референс «Здравка»
(`/Users/bohdanherman/Documents/IT/projects for portfolio/portfolio-3`): оттуда перенесены
проверенные связки и версии (Expo SDK 58 + EAS, Worker на Hono, Prisma 7 через Hyperdrive,
Neon, R2, Better Auth, rate-limit-биндинги, CI).

Связанные документы: `docs/api.yaml` (контракт REST, OpenAPI 3.1), `docs/plan.md`
(план реализации), `docs/design.md` и `design/tokens.ts` (зона дизайнера).

---

## 0. Закрытые решения

Все вопросы первой версии этого документа (Q1–Q16) и вопросы дизайна (design.md § 0, Q1–Q27)
закрыты: заказчик принял варианты по умолчанию. Источник — `docs/decisions.md`, раздел
«Решения второго раунда» (далее D2-n — пункт n этого раздела). При противоречии приоритет:
decisions.md → этот документ → design.md.

| Тема | Решение | Источник | Где в документе |
|---|---|---|---|
| Деление корзины и доставка | Один заказ на продавца; доставка 100 Kč **с каждого заказа**, целиком продавцу. Один выбор перевозчика и пункта выдачи на всё оформление (design Q11) | D2-4 | § 5.7, § 7.2 |
| Способ доставки | Только пункты выдачи: виджет Zásilkovna; PPL и Balíkovna — официальные виджеты в WebView, при невозможности — ручной ввод адреса пункта | D2-5 | § 7.2 |
| Статусы доставки | Продавец ставит `shipped` (номер отслеживания необязателен); `delivered` ставит покупатель («Potvrdit převzetí») или **Cron автоматически через 14 дней** после `shipped`; админ тоже может | D2-6 | § 6.2 |
| Холд | Нет: деньги в `available` сразу при `delivered` (`WALLET_HOLD_DAYS` = 0) | D2-6 | § 8 |
| Модель кошелька | Утверждена: двойная запись, `pending → available → payout_reserved`, комиссия 0 через `PLATFORM_FEE_BPS`. Регуляторный риск принят, перед боевым запуском — юрист или Stripe Connect | D2-2 | § 8, R1 |
| Вывод средств | На IBAN (приложение принимает и чешский формат `123456789/0800` и переводит его в IBAN), **минимум 200 Kč**, перевод вручную делает админ | D2-7 | § 8.4 |
| Возвраты | Споров и рекламаций нет. Отменить оплаченный заказ с полным возвратом может **только админ** (экраны AD10/AD11), пока деньги не разблокированы продавцу. У продавца и покупателя кнопки отмены нет (design N5); продавец, который не может отправить пару, пишет в поддержку/админу | D2-8 | § 6.2 |
| Снятие с продажи | Статус `withdrawn`; из него — в `draft` | D2-9 | § 5.4, § 6.1 |
| Публикация | Автоматически после успешной AI-проверки. В спорном случае продавец видит только «Čeká na ruční kontrolu» **без чисел**. Причину отказа продавцу показываем. Фото коробки обязательно | D2-10 | § 9.4, § 9.5 |
| Тексты AI | «Ověřeno AI» / «AI odhad» с процентом и дисклеймером; юридические тексты (дисклеймер, условия, политика) даст заказчик, до тех пор заглушки | D2-3 | § 9.1, § 10.2 |
| Сохранённые фильтры | На устройстве, до 10 | D2-11 | § 4.2 |
| Каталог без входа | Да | D2-11 | § 10 |
| Убрано из макетов | Избранное, рейтинг продавца, «online», «píše…», таб «Domů». Галочки прочтения остаются. Табы: **Katalog · Prodat · Zprávy · Košík · Účet** | D2-12 | § 4.2, § 11 |
| Жалобы | Админ: «Vyřešeno» или «Skrýt zprávu». Блокировок пользователей нет | D2-13 | § 11.2 |
| Удаление аккаунта | Анонимизация; запрещено при открытых заказах или ненулевом кошельке | D2-14 | § 10.5 |
| Почта | Своего домена нет: в разработке Resend отправляет письма **только на адрес владельца аккаунта Resend**; домен — перед релизом | D2-1 | § 10.2, R4 |
| Seed | Без фото моделей, нейтральный силуэт | D2-15 | § 5.3 |
| Нагрузка | Цели § 13 утверждены | D2-16 | § 13 |

Решения по пометкам **[ARCH]** из design.md (принимаются архитектурой):

| design.md | Решение |
|---|---|
| Q14 номер отслеживания | `orders.tracking_number`, необязательный |
| Q19 причина отказа | `ai_checks.review_note`, обязательна при отклонении, видна продавцу |
| Q18 скрытие сообщения | `messages.hidden_at`; контекст для админа — до 5 сообщений до и 5 после |
| Q22 снятие с продажи | статус `withdrawn` (а не `draft`, как в дизайне), см. D2-9 |
| Q23 правка активного | цена и описание — без проверки; фото — через «Upravit fotky»: `active → draft` (`reopen`), затем повторная отправка |
| Q25 удаление модели | нет удаления, только `is_archived` |
| Q26 структура дефектов | объект `{code, labelCs, angle, severity}` — UI может связать дефекты с фото |
| Q27 размеры | фильтр передаёт EU; API дополнительно умеет `size` + `sizeSystem` |
| Сессия | без refresh-токена: скользящая 30-дневная сессия; 401 → вход |
| Номер заказа | `SC-{number}`, `orders.number` из последовательности с 10001 |
| Канал обновлений | WebSocket (`ai_check.updated`, `order.updated`, `badges`) + опрос как запасной |
| Google в Expo Go | серверный мост + PKCE (§ 10.3), redirect `exp://…/--/auth` |
| Коды email | 6 цифр, 15 мин, 5 попыток |
| Вход паролем в Google-аккаунт | отдельный код ошибки `google_account` |
| Срок отправки продавцом | **не вводится** в MVP (нет в требованиях) |
| Сжатие фото | 1600 px по длинной стороне, JPEG 0.8 |
| Телефон для продажи (design A7, `phone_required`) | **Не требуется.** В ТЗ телефон нужен «pro dopravce», а перевозчику нужен телефон получателя — он обязателен при оформлении заказа (K2). Требование телефона от продавца не следует ни из ТЗ, ни из decisions.md, поэтому API не возвращает `phone_required` |
| Гостевая корзина (design N3) | Корзина на устройстве доступна гостю, `POST /checkout/quote` без токена; вход (и подтверждённый email) — на «Pokračovat k doručení» |
| Закрытие PaymentSheet (design N1) | Остаёмся на K4 с таймером резерва; отмена по кнопке, при уходе с экрана или по таймеру (§ 7.2) |
| Отмена заказа (design N5) | Только админ (D2-8) |
| Админ и заказы (design AD10/AD11) | Отдельные `GET /admin/orders`, `GET /admin/orders/{orderId}`; `GET /orders/{id}` — только для покупателя и продавца заказа |
| Удаление аккаунта (design N4) | С повторной аутентификацией (пароль или свежий Google-вход, § 10.5), а не только двойным Alert |

Вопросов к заказчику не осталось.

---

## 1. Решения коротко

| Тема | Решение | ADR |
|---|---|---|
| Монорепозиторий | pnpm workspaces: `apps/mobile`, `apps/api`, `packages/contracts`, `packages/domain`, `design` | ADR-01 |
| Мобильное приложение | Expo SDK 58 (как «Здравка», привязано к версии Expo Go в App Store), Expo Router, TS strict. iOS только в Expo Go, Android через EAS | ADR-02 |
| API | Один Cloudflare Worker (`solecheck` / `solecheck-preview`) на Hono: REST `/api/v1`, вебхуки, WebSocket-вход, Queue-консьюмер, Cron, класс Durable Object `UserHub` | ADR-03 |
| БД | Neon Postgres 18 (Frankfurt), ветки `prod` и `dev`. **Hyperdrive** + Prisma 7 (`adapter-pg`), миграции Prisma Migrate в репозитории | ADR-04 |
| Авторизация | Better Auth в Worker: email + пароль (scrypt), подтверждение email и сброс пароля по 6-значному коду, Google OAuth через серверный редирект + одноразовый код с PKCE. Сессия — непрозрачный bearer-токен в SecureStore | ADR-05 |
| Доступ к данным | Политики в приложении (основная защита, IDOR-тесты) + RLS в Postgres как вторая линия на таблицах с частными данными | ADR-06 |
| Чат | REST для отправки (идемпотентно), Durable Object **на пользователя** (`UserHub`) держит WebSocket'ы устройств с Hibernation API и раздаёт события. Postgres — источник истины | ADR-07 |
| AI-проверка | Workers AI, `@cf/mistralai/mistral-small-3.1-24b-instruct` (vision), строгая JSON-схема (`guided_json` + zod), асинхронно через Queue `ai-checks` | ADR-08 |
| Оплата | Stripe PaymentIntent + PaymentSheet (`@stripe/stripe-react-native` работает в Expo Go, только карта), вебхук с проверкой подписи и журналом событий, резервирование пары на 20 мин | ADR-09 |
| Кошелёк | Двойная запись (`ledger_accounts`, `ledger_transactions`, `ledger_entries`), счета `pending` / `available` / `payout_reserved` на продавца, ручные выплаты админом | ADR-10 |
| Фото | Загрузка через Worker в R2 (без presigned URL и S3-ключей), сжатие и удаление EXIF на устройстве, проверка magic bytes на сервере | ADR-11 |
| Push | Expo Push → FCM только на Android. iOS (Expo Go): без remote push, вместо него WebSocket и счётчики при открытии приложения | ADR-12 |
| Почта | Resend через интерфейс `Mailer`; до подключения домена письма доходят только на адрес владельца аккаунта Resend (D2-1) | ADR-05 |

---

## 2. Обзор системы

```mermaid
flowchart LR
  subgraph Device["Телефон"]
    APP["Expo-приложение<br/>(iOS: Expo Go · Android: APK из EAS)"]
    SS[("SecureStore<br/>токен сессии")]
    AS[("AsyncStorage<br/>корзина, фильтры")]
    APP --- SS
    APP --- AS
  end

  subgraph CF["Cloudflare (аккаунт «Здравки», Workers Paid)"]
    W["Worker solecheck<br/>Hono: /api/v1, /api/auth, /ws, вебхуки"]
    DO["Durable Object UserHub<br/>(1 на пользователя, WS Hibernation)"]
    QAI[["Queue ai-checks<br/>(+ DLQ)"]]
    QN[["Queue notifications"]]
    CRON(("Cron */5 мин"))
    R2[("R2 solecheck-media<br/>EU jurisdiction, private")]
    KV[("KV CACHE<br/>фасеты, видимость фото")]
    AI["Workers AI<br/>mistral-small-3.1 (vision)"]
    HD["Hyperdrive<br/>(пул соединений)"]
  end

  NEON[("Neon Postgres 18<br/>ветки prod / dev")]
  STRIPE["Stripe (test mode)"]
  GOOGLE["Google OAuth"]
  MAIL["Resend (email)"]
  EXPO["Expo Push → FCM"]
  PACKETA["Виджеты пунктов выдачи<br/>(Packeta, PPL, Balíkovna)"]

  APP -- "HTTPS JSON, Bearer" --> W
  APP -- "WSS (тикет)" --> W
  W -- "upgrade / RPC" --> DO
  APP -- "PaymentSheet" --> STRIPE
  APP -- "WebView" --> PACKETA
  APP -- "системный браузер" --> GOOGLE
  W --> HD --> NEON
  W --> R2
  W --> KV
  W -- "send" --> QAI
  W -- "send" --> QN
  QAI -- "consumer (тот же Worker)" --> W
  QN -- "consumer" --> W
  CRON --> W
  W --> AI
  W -- "PaymentIntent, Refund" --> STRIPE
  STRIPE -- "webhook" --> W
  W -- "token exchange" --> GOOGLE
  W --> MAIL
  W --> EXPO
```

Один скрипт Worker содержит все обработчики: `fetch` (Hono), `queue` (два консьюмера по имени
очереди), `scheduled` (Cron) и экспортирует класс `UserHub`. Это упрощает деплой и общий код
(как в «Здравке»: один Worker).

### 2.1 Топология запроса

```mermaid
sequenceDiagram
  participant A as App
  participant W as Worker (Hono)
  participant P as Postgres (через Hyperdrive)
  A->>W: GET /api/v1/listings?brand=Nike (Bearer опционально)
  W->>W: requestId, rate limit, zod parse
  W->>W: сессия → AuthContext (или anonymous)
  W->>P: BEGIN; set_config('app.user_id', …, true); SELECT …; COMMIT
  W-->>A: 200 JSON (DTO из packages/contracts)
```

---

## 3. Структура репозитория

```
.
├── apps/
│   ├── mobile/                        Expo-приложение (@solecheck/mobile)
│   │   ├── app/                       только маршруты Expo Router (тонкие); карта — design.md § 3.1
│   │   │   ├── (tabs)/                index (Katalog), sell, messages, cart (Košík), account
│   │   │   ├── listing/[id].tsx       деталь (+ listing/[id]/photos.tsx — галерея)
│   │   │   ├── filter.tsx, sort.tsx, saved-filters.tsx
│   │   │   ├── chat/[conversationId].tsx, chat/report.tsx
│   │   │   ├── sell/…                 model, details, photos, summary, result/[listingId]
│   │   │   ├── checkout/…             delivery, pickup-point, payment, result
│   │   │   ├── auth/…, login-required.tsx
│   │   │   ├── account/…              orders, listings, sales, wallet, profile, settings
│   │   │   └── admin/…                AD0–AD11: стек из таба Účet, не отдельный таб (только role admin)
│   │   ├── src/
│   │   │   ├── features/              catalog, listing-detail, sell, ai-check, chat, cart,
│   │   │   │                          checkout, orders, wallet, account, admin
│   │   │   ├── api/                   типизированный клиент поверх packages/contracts, React Query
│   │   │   ├── auth/                  SecureStore-хранилище токена, Google-флоу (WebBrowser + PKCE)
│   │   │   ├── realtime/              WS-клиент (тикет, переподключение, backoff)
│   │   │   ├── push/                  регистрация Expo push-токена (только Android-сборка)
│   │   │   ├── media/                 съёмка/выбор, сжатие, удаление EXIF, загрузка
│   │   │   ├── state/                 корзина и сохранённые фильтры (AsyncStorage)
│   │   │   └── ui/                    примитивы, построенные только на токенах из @solecheck/design
│   │   ├── app.config.ts
│   │   └── eas.json
│   └── api/                           Cloudflare Worker (@solecheck/api)
│       ├── src/
│       │   ├── index.ts               export default { fetch, queue, scheduled }, export { UserHub }
│       │   ├── routes/                тонкие обработчики: parse → auth → rate limit → service → DTO
│       │   ├── server/                единственный слой, который трогает Prisma
│       │   │   ├── db/                Prisma per request, withRequestContext / withSystemContext
│       │   │   ├── auth/              Better Auth, AuthContext, policies.ts, google-bridge
│       │   │   ├── catalog/           products, listings search, facets
│       │   │   ├── listings/          черновики, фото, submit, переходы статусов
│       │   │   ├── ai/                промпт, схема, вызов Workers AI, постобработка
│       │   │   ├── chat/              conversations, messages, reports, fan-out в UserHub
│       │   │   ├── checkout/          quote, резервирование, payments, orders
│       │   │   ├── stripe/            клиент (fetch), вебхук, сверка
│       │   │   ├── wallet/            ledger, выплаты, инварианты
│       │   │   ├── admin/             очередь проверок, жалобы, роли, каталог, выплаты
│       │   │   ├── media/             R2 put/get, magic bytes, ключи
│       │   │   ├── notify/            Expo Push, Mailer (Resend)
│       │   │   ├── jobs/              cron-задачи
│       │   │   └── security/          rate limits, заголовки, хэши для логов, шифрование IBAN
│       │   ├── durable/user-hub.ts    класс Durable Object
│       │   ├── queues/                ai-checks.ts, notifications.ts
│       │   └── generated/prisma/      (gitignored)
│       └── wrangler.jsonc
├── packages/
│   ├── contracts/                     zod-схемы всех запросов, ответов, WS-событий (@solecheck/contracts)
│   └── domain/                        чистый TS (@solecheck/domain): размеры EU/US/UK по брендам,
│                                      деньги, автоматы статусов, правила AI-порога, правила кошелька
├── design/                            ЗОНА ДИЗАЙНЕРА (@solecheck/design)
│   ├── tokens.ts                      ← сюда кладётся файл дизайнера `design/tokens.ts` как есть
│   └── package.json                   создаёт программист в M0 (экспорт "./tokens")
├── prisma/
│   ├── schema.prisma
│   ├── migrations/                    Prisma Migrate + ручной SQL (RLS, триггеры, функции)
│   └── seed/                          products.seed.ts (≈50 моделей), dev-users.seed.ts
├── prisma.config.ts                   конфиг Prisma 7 CLI
├── load/                              k6-сценарии (§ 13)
├── scripts/                           check-expo-go.ts, check-bundle-secrets.ts, admin-grant.ts
├── docker-compose.yml                 Postgres 18 для локальной разработки и CI
├── docs/                              architecture.md, api.yaml, plan.md, decisions.md, design.md
└── .github/workflows/ci.yml
```

Правила:

- `packages/domain` и `packages/contracts` не импортируют ничего платформенного: одни и те же
  функции работают в приложении, Worker'е и тестах.
- Prisma используется только в `apps/api/src/server/**`. Обработчики маршрутов к ней не обращаются.
- Каждая серверная функция принимает `AuthContext` и транзакционный клиент и возвращает DTO из
  `packages/contracts`, а не строки Prisma.
- Приложение парсит каждый ответ сервера zod-схемой из `packages/contracts`.
- **Дизайн-токены:** `design/tokens.ts` принадлежит дизайнеру. Приложение импортирует его как
  `@solecheck/design/tokens`; цвета, отступы, радиусы и шрифты в `src/ui` берутся только оттуда.
  Пока файла нет, M0 кладёт заглушку с теми же именами экспортов, которые описаны в
  `docs/design.md` (акцент `#c6ff3d`, чёрный), и дизайнер её заменяет.
- `docs/api.yaml` — контракт для людей и для contract-теста (§ 15). Источник истины для типов в
  коде — zod в `packages/contracts`, тест сверяет маршруты и схемы с `api.yaml`.

---

## 4. Модули

### 4.1 Бэкенд (`apps/api`)

| Модуль | Отвечает за | Не делает |
|---|---|---|
| `auth` | регистрация, вход, коды email, Google-мост, сессии, `AuthContext`, `policies.ts` (матрица действий по ролям и владению) | не знает о заказах и листингах, кроме политик |
| `catalog` | чтение `products`, поиск и фильтры `listings` (только публичные), фасеты, кэш KV | не меняет статусы |
| `listings` | черновики, фото, отправка на проверку, снятие с продажи, переходы `draft/checking/withdrawn` | не ставит `active/rejected/sold` сам: это делают `ai`, `admin`, `checkout` |
| `ai` | Queue-консьюмер, промпт, вызов модели, валидация ответа, запись `ai_checks`, решение «авто-публикация или ручная проверка» | — |
| `chat` | конверсации, сообщения, прочтение, жалобы, загрузка фото в чат, fan-out в `UserHub`, тикеты WS | не держит сокеты (это DO) |
| `checkout` | котировка корзины, резервирование, `payments`, `orders`, `order_items`, переходы заказа | не зачисляет деньги напрямую — вызывает `wallet` |
| `stripe` | клиент Stripe на fetch, проверка подписи вебхука, журнал `stripe_events`, сверка статуса PaymentIntent | — |
| `wallet` | проводки, балансы, выплаты, инварианты, шифрование IBAN | — |
| `admin` | очередь ручной проверки, жалобы, роли, каталог моделей, выплаты, принудительные действия с заказами; всё пишет в `audit_log` | — |
| `media` | ключи R2, потоковая загрузка с проверками, выдача с проверкой видимости | — |
| `notify` | Expo Push (через Queue `notifications`), Mailer | — |
| `jobs` | Cron: истёкшие резервы, авто-подтверждение доставки через 14 дней, квитанции push, сверка кошелька, чистка | — |
| `durable/UserHub` | WS-сокеты пользователя, рассылка событий, nonce тикетов | не ходит в БД; typing/presence не делаем (D2-12) |

### 4.2 Мобильное приложение (`apps/mobile`)

| Фича | Экраны (чешский UI) | Примечание |
|---|---|---|
Табы (D2-12): **Katalog · Prodat · Zprávy · Košík · Účet**; таба «Domů» нет. Коды экранов — из
`docs/design.md` § 3 и § 6; трассировка экран → эндпоинт → задача — `docs/plan.md`, приложение A.

| Фича | Экраны (коды design.md) | Примечание |
|---|---|---|
| `auth` | A0 гейт, A1 Přihlášení, A2 Registrace, A3 Ověření e-mailu, A4/A5 сброс пароля | Google через системный браузер (§ 10.3) |
| `catalog` | C1 Katalog (таб), C2 Filtr, C3 Řazení, C4 Uložené filtry | FlashList, cursor; фильтры на устройстве (до 10) |
| `listing-detail` | C5 Detail, C6 Galerie | «Další nabídky tohoto modelu», AI-карта, «Napsat prodejci», «Přidat do košíku» |
| `sell` | P0 Prodat (таб, черновики), P1 Model, P2 Detaily, P3 Fotky, P4 Souhrn | черновик создаётся после P1 |
| `ai-check` | P5 Výsledek kontroly | WS `ai_check.updated` + опрос каждые 5 с |
| `chat` | M1 Zprávy (таб), M2 Chat, M3 Nahlásit zprávu | WS + REST, оптимистичная отправка, ✓/✓✓ |
| `cart` / `checkout` | K1 Košík (таб), K2 Doručení, K3 Výdejní místo (WebView), K4 Souhrn a platba, K5 Výsledek | корзина в AsyncStorage, проверка на сервере |
| `orders` | U2/U3 мои заказы, U5/U6 продажи | «Označit jako odeslané» (продавец), «Potvrdit převzetí» (покупатель); отмены у пользователей нет |
| `wallet` | U7 Peněženka, U8 Výplata | IBAN или чешский номер счёта → IBAN на клиенте |
| `account` | U1 Účet (таб), U4 Moje inzeráty, U9 Osobní údaje, U10 Nastavení (тема, система размеров, удаление аккаунта) | — |
| `admin` | AD0–AD11 (включая AD9a Detail výplaty, AD10/AD11 Objednávky) | **не отдельный таб**: стек `admin/*`, вход строкой «Administrace» в табе Účet (U1) только при `role = admin`; табов остаётся пять; сервер проверяет роль на каждом запросе |

Состояние: React Query для серверных данных, `zustand` + AsyncStorage для корзины и фильтров,
токен сессии только в SecureStore. Модули Expo, используемые приложением, обязаны входить в Expo Go
(проверка `pnpm check:expo-go`, как в «Здравке»): `expo-router`, `expo-secure-store`,
`expo-clipboard`, `expo-image`, `expo-image-picker`, `expo-camera`, `expo-image-manipulator`, `expo-web-browser`,
`expo-linking`, `expo-notifications`, `expo-haptics`, `@stripe/stripe-react-native`,
`react-native-webview`, `@react-native-async-storage/async-storage`, `@shopify/flash-list`,
`react-native-reanimated`, `react-native-gesture-handler`, `react-native-svg`,
`@react-native-community/datetimepicker` (дата выпуска в AD8).

---

## 5. Модель данных

Общие правила: PostgreSQL 18, `snake_case`, первичные ключи `uuid` (UUIDv7 генерирует сервер),
время `timestamptz`, деньги — `integer` в Kč (как в ТЗ), enum — нативные типы Postgres.
Все таблицы в схеме `public`. Внешние ключи с `ON DELETE RESTRICT`, если не указано иное.
9 таблиц ТЗ сохраняют имена и колонки ТЗ; добавленные колонки помечены «+».
Таблицы `auctions`, `bids`, `watchlist` **не создаются**.

Обозначения доступа: **Ч** — кто читает, **З** — кто пишет. «Система» — код Worker'а
(Queue, вебхук, Cron) без пользователя (`app.actor = 'system'`).

### 5.1 `users` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| email | varchar(255) | NOT NULL, уникальный индекс по `lower(email)` (частичный, `WHERE deleted_at IS NULL`) |
| name | varchar(100) | NOT NULL, 2–100 символов |
| phone | varchar(20) | NULL, формат E.164 (проверка в zod). Для продажи не требуется; телефон получателя вводится при оформлении заказа (может сохраниться в профиль) |
| role | enum `user_role(customer, admin)` | NOT NULL DEFAULT `customer` |
| created_at | timestamptz | NOT NULL DEFAULT now() |
| + email_verified | boolean | NOT NULL DEFAULT false (Better Auth) |
| + image_url | text | NULL (аватар из Google, не показывается другим в MVP) |
| + updated_at | timestamptz | NOT NULL |
| + deleted_at | timestamptz | NULL (удаление аккаунта, § 10.5) |
| + terms_accepted_at | timestamptz | NOT NULL — согласие с условиями при регистрации (design Q21) |
| + terms_version | varchar(20) | NOT NULL — версия текстов (пока `draft-1`, тексты даст заказчик, D2-3) |

`password_hash` из ТЗ: хэш пароля хранится в `auth_accounts.password` (так устроен Better Auth:
у пользователя может быть пароль, Google или оба). Пароль в открытом виде нигде не хранится и не
логируется. Это осознанное отклонение от формы ТЗ при сохранении его смысла.

Ч: пользователь — свою запись; админ — все. Другим пользователям доступен только **публичный
профиль** (`id`, `name`, год регистрации для «Na SoleCheck od 2026») через DTO, не через таблицу. З: пользователь — `name`, `phone`; админ —
`role`; система — всё остальное (`email`, `email_verified`, `deleted_at`, …). Триггер `app.users_system_fields_guard`
(0022) перечисляет, что можно пользователю и админу; новая колонка по умолчанию принадлежит системе.

Индексы поиска админа (0017): `users_newest_idx (created_at DESC, id DESC)` и частичный `users_admins_idx`
(то же, `WHERE role = 'admin'`). Поиск по части e-mail или имени (`LIKE`) идёт от новых к старым и
останавливается на полной странице: под RLS триграммный индекс `LIKE` не используется (оператор не
LEAKPROOF). Поиск без совпадений читает всю таблицу: 23 мс на 5 000 пользователей, около 0,4 с на 100 000.

### 5.2 Таблицы Better Auth (+)

| Таблица | Ключевые колонки | Индексы |
|---|---|---|
| `auth_sessions` | id, user_id → users ON DELETE CASCADE, token (unique), expires_at, ip_hash, user_agent, created_at, updated_at | unique(token), (user_id) |
| `auth_accounts` | id, user_id → users CASCADE, provider_id (`credential` / `google`), account_id, password (scrypt-хэш, только для `credential`), access_token, refresh_token, id_token, scope, created_at, updated_at | unique(provider_id, account_id), (user_id) |
| `auth_verifications` | id, identifier, value (хэш кода), expires_at, created_at | (identifier) |

Ч/З: только система (код `server/auth` и ночная чистка). Better Auth ищет сессию до того, как известен
пользователь, поэтому его адаптер всегда работает как система (`systemScopedClient`), а RLS (0020) пускает только её:
запрос от имени пользователя не видит ни сессий, ни кодов, ни хэша пароля, даже своих. `providers` и `hasPassword` для
`Me` и карточки пользователя в админке отдаёт функция `app.sign_in_methods` (0022, заменила политику 0021): только самому
человеку, админу и системе, и только эти два значения. Google-токены нам не нужны
после входа: в конфиге Better Auth их хранение отключается или они затираются (M1).

### 5.3 `products` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| brand | varchar(50) | NOT NULL |
| model | varchar(100) | NOT NULL |
| colorway | varchar(100) | NOT NULL |
| primary_color | varchar(30) | NOT NULL, значение из фиксированного списка цветов (`packages/domain/colors.ts`) |
| category | enum `product_category(lifestyle, running, basketball, skate)` | NOT NULL |
| gender | enum `product_gender(men, women, unisex, kids)` | NOT NULL |
| sku | varchar(30) | NOT NULL, UNIQUE; ещё один уникальный индекс `products_sku_comparable_key` (0018) не различает регистр, пробелы и дефисы, как правило SKU в § 9.4 |
| release_date | date | NULL |
| image_url | text | NULL (ключ R2 `products/{id}/{uuid}.jpg`; в seed пусто — нейтральный силуэт, D2-15) |
| + is_archived | boolean | NOT NULL DEFAULT false (вместо удаления, если есть объявления) |
| + search_text | text | GENERATED ALWAYS AS (lower(brand ‖ ' ' ‖ model ‖ ' ' ‖ colorway ‖ ' ' ‖ sku)) STORED |
| + created_at, updated_at | timestamptz | NOT NULL |

Индексы: `(brand)`, `(category)`, `(gender)`, `(primary_color)`, GIN `search_text gin_trgm_ops`
(расширение `pg_trgm`). Ч: все, включая анонимов. З: только админ. Бренд, отличающийся от уже существующего только
регистром или пробелами, сервер сохраняет в существующем написании (блокировка `pg_advisory_xact_lock` по бренду).

### 5.4 `listings` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| product_id | uuid | FK → products, NOT NULL |
| seller_id | uuid | FK → users, NOT NULL |
| size_eu | numeric(3,1) | NULL только в `draft`; CHECK 16.0–52.0 и кратно 0.5 |
| condition | enum `listing_condition(new, used)` | NULL только в `draft` |
| price_czk | integer | NULL только в `draft`; CHECK 100–500 000 |
| sale_type | enum `sale_type(fixed, auction)` | NOT NULL DEFAULT `fixed`, **CHECK (sale_type = 'fixed')** в MVP |
| status | enum `listing_status(draft, checking, active, sold, rejected, withdrawn)` | NOT NULL DEFAULT `draft` (`withdrawn` — D2-9) |
| description | text | NULL, ≤ 1000 символов (как в design.md P2) |
| created_at | timestamptz | NOT NULL |
| + updated_at | timestamptz | NOT NULL |
| + published_at | timestamptz | NULL, момент перехода в `active` (сортировка «Nejnovější») |
| + current_ai_check_id | uuid | FK → ai_checks, NULL (последняя действующая проверка) |
| + ai_condition_score | smallint | NULL, денормализация для фильтра «min AI známka» и сортировки |
| + ai_authenticity_pct | numeric(5,2) | NULL, денормализация для AI-карты в списке |
| + reserved_payment_id | uuid | FK → payments, NULL (резерв на время оплаты) |
| + reserved_until | timestamptz | NULL |
| + sold_order_id | uuid | FK → orders, NULL, индекс. Не UNIQUE: в одном заказе бывает несколько пар продавца (D2-4); пара продаётся один раз, потому что поле одно и ставится только при `active → sold` |
| + version | integer | NOT NULL DEFAULT 1 (оптимистическая блокировка правок) |

Индексы:
- `(status, published_at DESC, id)` — лента по новизне;
- `(status, price_czk, id)` — сортировка по цене;
- `(status, ai_condition_score DESC, id)` — сортировка по AI;
- `(product_id, status)` — размеры той же модели на детали;
- `(seller_id, status, created_at DESC)` — «Moje inzeráty»;
- `(status, size_eu)` — фильтр по размеру.

Черновик создаётся сразу после выбора модели (design P1), поэтому размер, состояние и цена в `draft` могут быть пустыми.
Ограничения целостности: CHECK `status = 'draft' OR (size_eu IS NOT NULL AND condition IS NOT NULL AND price_czk IS NOT NULL)`;
CHECK `status <> 'active' OR current_ai_check_id IS NOT NULL`;
CHECK `status <> 'sold' OR sold_order_id IS NOT NULL`; CHECK `(reserved_payment_id IS NULL) = (reserved_until IS NULL)`.

Ч: все — `active` и `sold`; продавец — свои в любом статусе; админ — все.
З: продавец — поля `product_id, size_eu, condition, price_czk, description` своих объявлений в
`draft` (`rejected` и `withdrawn` — только после `reopen`, до него API отвечает 409 `invalid_state`;
политика RLS шире и служит второй линией), а у `active` — только `price_czk` и `description` (без новой
проверки, design Q23); переходы `draft → checking`, `active → withdrawn`, `active/withdrawn/rejected → draft`
(«Upravit fotky» у активного объявления скрывает его до новой проверки). Остальные колонки пишет система; второй линией
это держит триггер `app.listings_system_fields_guard` (0022): модель, размер и состояние меняются только в `draft`;
`ai_*`, `current_ai_check_id` и `published_at` продавец может лишь очистить при возврате в `draft`, а админ — записать при
одобрении, ровно с числами проверки, которую он сам только что решил; резерв можно снять, но не поставить. Статусы
`active/rejected` ставят система (AI) и админ, `sold` — система (оплата). Триггер
`listings_status_guard` в БД запрещает недопустимые переходы (§ 6.1) для любого актора.

### 5.5 `listing_photos` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| listing_id | uuid | FK → listings ON DELETE CASCADE |
| url | text | NOT NULL, ключ R2 `listings/{listing_id}/{id}.jpg` (не публичный URL; URL строит API) |
| angle | enum `photo_angle(side, toe, heel, sole, label, box)` | NOT NULL |
| position | smallint | NOT NULL, 0–5 |
| + thumb_url | text | NOT NULL, ключ превью 480 px |
| + width, height | integer | NOT NULL |
| + byte_size | integer | NOT NULL, ≤ 2 MiB |
| + sha256 | char(64) | NOT NULL |
| + created_at | timestamptz | NOT NULL |

Индексы: UNIQUE `(listing_id, angle)` — ровно одно фото на угол; UNIQUE `(listing_id, position)`.
Ч: все, если объявление публичное; продавец; админ. З: продавец, пока объявление в
`draft` (ТЗ: «jen než začne kontrola»); `rejected`/`withdrawn` — после `reopen`, иначе 409
`invalid_state` (политика RLS шире и служит второй линией); админ.
Отправка на проверку требует все 6 углов (проверка в сервисе и в триггере перехода).

### 5.6 `ai_checks` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| listing_id | uuid | FK → listings ON DELETE CASCADE |
| authenticity_pct | numeric(5,2) | NULL до результата, CHECK 0–100 |
| condition_score | smallint | NULL до результата, CHECK 1–10 |
| defects | jsonb | NOT NULL DEFAULT '[]', массив `{code, label_cs, angle, severity}` (§ 9.3) |
| verdict | enum `ai_verdict(ok, suspicious, fake)` | NULL до результата |
| model_version | varchar(20) | NOT NULL, напр. `ms31-p1` (модель + версия промпта) |
| reviewed_by | uuid | FK → users, NULL |
| created_at | timestamptz | NOT NULL |
| + status | enum `ai_check_status(queued, running, completed, needs_review, reviewed, failed)` | NOT NULL |
| + model_id | varchar(100) | NOT NULL, полный ID модели Workers AI |
| + details | jsonb | NULL: `angle_checks`, `label_sku_read`, `summary_cs` |
| + raw_output | jsonb | NULL, сырой ответ модели (только админ) |
| + review_reason | varchar(40) | NULL: `low_authenticity`, `suspicious`, `fake`, `sku_mismatch`, `unusable_photo`, `ai_failed` |
| + reviewed_at | timestamptz | NULL |
| + review_note | text | NULL, ≤ 1000 |
| + attempts | smallint | NOT NULL DEFAULT 0 |
| + duration_ms | integer | NULL |
| + completed_at | timestamptz | NULL |

Индексы: `(listing_id, created_at DESC)`; частичный `(created_at) WHERE status = 'needs_review'`
— очередь админа. UNIQUE частичный `(listing_id) WHERE status IN ('queued','running')` — не более
одной активной проверки на объявление.
Ч: все — проверку из `listings.current_ai_check_id` публичного объявления, **без** `raw_output`
и `review_note`; продавец — все проверки своих объявлений без `raw_output`, причём пока проверка
в `queued`/`running`/`needs_review`, сервис отдаёт ему **только статус**, без чисел, вердикта и
причины (D2-10, design Q5); после решения — числа и `review_note` (причину отказа); админ — всё.
З: система (AI-консьюмер) и админ (ручная проверка). Строки не удаляются: «platí poslední».

### 5.7 `orders` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| buyer_id | uuid | FK → users |
| total_czk | integer | NOT NULL, = items_czk + shipping_czk (CHECK) |
| shipping_method | enum `shipping_method(zasilkovna, ppl, balikovna)` | NOT NULL |
| shipping_address | text | NOT NULL, человекочитаемый адрес пункта выдачи |
| payment_status | enum `payment_status(pending, paid, refunded)` | NOT NULL DEFAULT `pending` |
| status | enum `order_status(new, shipped, delivered, cancelled)` | NOT NULL DEFAULT `new` |
| created_at | timestamptz | NOT NULL |
| + number | bigint | NOT NULL UNIQUE, из последовательности `order_number_seq` (старт 10001); в UI `SC-10234` |
| + seller_id | uuid | FK → users, NOT NULL (один заказ = один продавец, D2-4) |
| + payment_id | uuid | FK → payments, NOT NULL |
| + items_czk | integer | NOT NULL |
| + shipping_czk | integer | NOT NULL (100 из конфига на момент заказа) |
| + fee_czk | integer | NOT NULL DEFAULT 0 (комиссия площадки, сейчас 0) |
| + shipping_point_id | varchar(64) | NULL, ID пункта выдачи из виджета |
| + recipient_name | varchar(100) | NOT NULL |
| + recipient_phone | varchar(20) | NOT NULL |
| + recipient_email | varchar(255) | NOT NULL |
| + tracking_number | varchar(64) | NULL, необязательный (D2-6) |
| + shipped_at, delivered_at, cancelled_at, paid_at, refunded_at | timestamptz | NULL |
| + delivered_by | enum `delivery_confirmation(buyer, auto, admin)` | NULL — кто подтвердил доставку |
| + cancel_reason | varchar(40) | NULL: `payment_expired`, `payment_failed`, `buyer_cancelled` (покупатель отменил оплату), `admin`, `listing_unavailable` |
| + cancel_note | varchar(300) | NULL, текст причины от админа; виден сторонам только у отменённого заказа |
| + refund_started_at | timestamptz | NULL; «возврат начат»: пока стоит, статус заказа меняет только сам возврат (§ 7.2). CHECK: только у `new`/`shipped` + `paid` |
| + refund_attempts | smallint | NOT NULL DEFAULT 0, номер попытки → ключ идемпотентности Stripe |
| + refund_requested_by, refund_relist | uuid FK → users, boolean | NULL; чьё решение и вернуть ли пару в продажу |
| + refund_claim, refund_claimed_at | uuid, timestamptz | NULL; кто сейчас ведёт возврат и с какого времени (§ 7.2). CHECK: только при `refund_started_at` |
| + funds_released_at | timestamptz | NULL; когда деньги стали `available`. CHECK: только у `delivered`; обратно не меняется (триггер) |
| + updated_at | timestamptz | NOT NULL |

Индексы: `(buyer_id, created_at DESC, id DESC)`, `(seller_id, created_at DESC, id DESC)`, `(created_at DESC, id DESC)`,
`(payment_id)`; частичные для списка админа (`paid` + `new`/`shipped`; `refunded`: под RLS сравнение enum не бывает
условием индекса) и для Cron: `(shipped_at) WHERE status = 'shipped'` — авто-доставка, `(refund_claimed_at) WHERE
refund_started_at IS NOT NULL` — незаконченные возвраты, `(delivered_at) WHERE status = 'delivered' AND
funds_released_at IS NULL` — удержанные деньги.
Ч: покупатель — свои; продавец — заказы своих объявлений, **только после `paid`** (неоплаченные
корзины ему не видны); админ — все. З: создаёт покупатель (через checkout), `payment_status`
меняет система по вебхуку Stripe, `status`: продавец `new → shipped`, покупатель
`shipped → delivered`, система (Cron: авто-подтверждение через 14 дней,
отмена при истечении оплаты), админ — любой допустимый переход, отмена с возвратом пока деньги
не разблокированы (D2-6, D2-8). Получатель (имя, телефон, адрес) виден продавцу: это нужно для отправки.
DTO заказа для покупателя и продавца содержит у каждой позиции `conversationId` — конверсацию
`(listing_id, buyer_id)` этого заказа, если она есть (один индексированный LEFT JOIN по уникальному
ключу; участники заказа и конверсации совпадают, поэтому новых прав не появляется). Админу поле не
отдаётся. «Napsat kupujícímu» без конверсации скрыта: создавать конверсацию может только покупатель (ТЗ).

### 5.8 `order_items` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| order_id | uuid | FK → orders ON DELETE CASCADE |
| listing_id | uuid | FK → listings |
| price_czk | integer | NOT NULL (цена на момент покупки) |
| + brand, model, colorway | varchar(50/100/100) | NOT NULL: название модели на момент заказа (0018). Правка модели админом не меняет заказы, движения кошелька, уведомления и письма о них |

Индексы: UNIQUE `(order_id, listing_id)`, `(listing_id)`. Связь «пара продаётся один раз» (ТЗ
listings 1:1 order_items) обеспечивает единственное поле `listings.sold_order_id` и резервирование: у одного
листинга может быть несколько `order_items` в **отменённых** заказах (истекшая оплата), но только
один оплаченный. Ч: как `orders`. З: только система при создании заказа.

### 5.9 `payments` (+)

Один платёж Stripe покрывает все заказы одного оформления (несколько продавцов).

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| buyer_id | uuid | FK → users |
| amount_czk | integer | NOT NULL, = сумма `orders.total_czk` |
| currency | char(3) | NOT NULL DEFAULT 'CZK' |
| stripe_payment_intent_id | varchar(255) | UNIQUE, NULL до создания PI |
| status | enum `payment_intent_status(requires_payment, processing, succeeded, canceled, refunded, partially_refunded)` | NOT NULL |
| expires_at | timestamptz | NOT NULL (= резерв) |
| idempotency_key | varchar(100) | NOT NULL, UNIQUE `(buyer_id, idempotency_key)` |
| created_at, updated_at | timestamptz | NOT NULL |

Ч: покупатель — свои, админ. З: только система.

### 5.10 `stripe_events` (+)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | varchar(255) | PK = `event.id` Stripe (идемпотентность вебхуков) |
| type | varchar(100) | NOT NULL |
| payment_intent_id | varchar(255) | NULL |
| received_at | timestamptz | NOT NULL |
| processed_at | timestamptz | NULL |
| error | text | NULL (без PII) |

Ч/З: только система; админ читает в отладке. Хранится 90 дней (Cron).

### 5.11 `conversations` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| listing_id | uuid | FK → listings |
| buyer_id | uuid | FK → users |
| seller_id | uuid | FK → users, CHECK buyer_id <> seller_id |
| last_message_at | timestamptz | NULL |
| created_at | timestamptz | NOT NULL |
| + buyer_last_read_at, seller_last_read_at | timestamptz | NULL (счётчик непрочитанных без скана сообщений) |

Индексы: UNIQUE `(listing_id, buyer_id)` (ТЗ: одна конверсация на пару и объявление),
`(buyer_id, last_message_at DESC)`, `(seller_id, last_message_at DESC)`.
Ч: только покупатель и продавец; админ — **только** конверсации с жалобой, и только через
жалобу. З: создаёт покупатель (не продавец своего объявления, только по `active`/`sold`
объявлению); `last_message_at` — система. Участники, объявление и время создания не меняются, а отметку о
прочтении каждый ставит только себе (триггер `conversations_guard`, 0020). У: продавец, только без сообщений и только вместе с
объявлением (миграция 0009); с сообщениями объявление не удаляется (409).

### 5.12 `messages` (ТЗ)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK (UUIDv7: порядок по времени) |
| conversation_id | uuid | FK → conversations ON DELETE CASCADE |
| sender_id | uuid | FK → users |
| body | text | NULL, ≤ 2000 символов; CHECK body IS NOT NULL OR image_url IS NOT NULL |
| image_url | text | NULL, ключ R2 `chat/{conversation_id}/{uuid}.jpg` |
| read_at | timestamptz | NULL |
| reported | boolean | NOT NULL DEFAULT false |
| created_at | timestamptz | NOT NULL |
| + client_message_id | uuid | NOT NULL, UNIQUE `(sender_id, client_message_id)` — идемпотентная отправка |
| + hidden_at | timestamptz | NULL — админ скрыл по жалобе (текст заменяется «Zpráva byla skryta») |

Индексы: `(conversation_id, id DESC)` — keyset-пагинация.
Ч: участники; админ — только `reported = true` (через жалобу). З: участник отправляет; править и
удалять сообщения нельзя (триггер запрещает UPDATE `body`, `image_url`, `sender_id`); `read_at` и
`reported` ставит **получатель** (не отправитель); `hidden_at` — админ.

### 5.13 `message_reports` (+)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| message_id | uuid | FK → messages |
| reporter_id | uuid | FK → users |
| reason | enum `report_reason(spam, abuse, scam, other)` | NOT NULL |
| note | varchar(500) | NULL |
| status | enum `report_status(open, resolved, message_hidden)` | NOT NULL DEFAULT open («Vyřešeno» → `resolved`, «Skrýt zprávu» → `message_hidden`, D2-13) |
| resolved_by | uuid | FK → users, NULL |
| resolved_at | timestamptz | NULL |
| created_at | timestamptz | NOT NULL |

Индексы: UNIQUE `(message_id, reporter_id)`, частичные `(created_at) WHERE status = 'open'` и
`(created_at, id) WHERE status <> 'open'`.
Ч: автор жалобы — свои; админ — все. З: получатель сообщения создаёт; админ закрывает.

### 5.14 `push_tokens` (+)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| user_id | uuid | FK → users ON DELETE CASCADE |
| token | varchar(255) | UNIQUE (`ExponentPushToken[…]`) |
| platform | enum `device_platform(android, ios)` | NOT NULL |
| created_at, last_seen_at | timestamptz | NOT NULL |
| disabled_at | timestamptz | NULL (по квитанции `DeviceNotRegistered`) |

Ч/З: только владелец (регистрация/удаление при выходе), система (рассылка, отключение).

### 5.15 Кошелёк (+): `ledger_accounts`, `ledger_transactions`, `ledger_entries`, `payout_details`, `payout_requests`

Модель и правила — § 8.

**`ledger_accounts`**

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| owner_id | uuid | FK → users, NULL для счетов площадки |
| kind | enum `ledger_account_kind(seller_pending, seller_available, seller_payout_reserved, platform_fees, external_stripe, external_bank)` | NOT NULL |
| balance_czk | bigint | NOT NULL DEFAULT 0 (кэш суммы проводок, обновляется в той же транзакции) |
| version | integer | NOT NULL DEFAULT 0 |
| created_at | timestamptz | NOT NULL |

Индексы: UNIQUE `(owner_id, kind)` (с `NULLS NOT DISTINCT` для счетов площадки).
CHECK: для `seller_*` → `balance_czk >= 0` (защита от ухода в минус на уровне БД).

**`ledger_transactions`**

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| kind | enum `ledger_tx_kind(sale_paid, sale_released, sale_refunded, payout_requested, payout_rejected, payout_paid, adjustment)` | NOT NULL |
| idempotency_key | varchar(120) | NOT NULL UNIQUE, напр. `sale_paid:{order_id}` |
| order_id | uuid | FK → orders, NULL |
| payout_request_id | uuid | FK → payout_requests, NULL |
| created_by | uuid | FK → users, NULL (система) |
| memo | varchar(200) | NULL |
| created_at | timestamptz | NOT NULL |

**`ledger_entries`**

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| transaction_id | uuid | FK → ledger_transactions |
| account_id | uuid | FK → ledger_accounts |
| amount_czk | bigint | NOT NULL, ≠ 0, со знаком |
| created_at | timestamptz | NOT NULL |

Индексы: `(account_id, created_at DESC, id)` — история; `(transaction_id)`.
Отложенный constraint-триггер: сумма `amount_czk` по транзакции = 0. Триггеры запрещают UPDATE и
DELETE в `ledger_entries` и `ledger_transactions` (журнал только дописывается; исправления —
транзакция `adjustment`).

**`payout_details`** — реквизиты продавца

| Колонка | Тип | Ограничения |
|---|---|---|
| user_id | uuid | PK, FK → users |
| iban_encrypted | text | NOT NULL, AES-256-GCM (ключ `PAYOUT_DETAILS_KEY`), формат `v1:iv:ciphertext` |
| iban_last4 | char(4) | NOT NULL (для UI) |
| account_holder | varchar(100) | NOT NULL |
| updated_at | timestamptz | NOT NULL |

Шифрование (`server/wallet/crypto.ts`): IV случайный на каждую запись; `v1` — версия ключа (новый
ключ = `v2` со своим секретом, старые строки читаются, пока жив старый). Дополнительные данные GCM —
версия, место (`details` или `payout:{id}`) и `user_id`: шифртекст, переставленный в чужую строку, не
откроется. Без рабочего ключа операции с полным номером отвечают 500, остальной кошелёк работает.

**`payout_requests`**

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| user_id | uuid | FK → users |
| amount_czk | integer | NOT NULL, CHECK > 0; ≥ `PAYOUT_MIN_CZK` = 200 Kč (D2-7, проверка в сервисе) |
| status | enum `payout_status(requested, approved, paid, rejected)` | NOT NULL |
| iban_snapshot_encrypted | text | NOT NULL (реквизиты на момент заявки; шифртекст привязан к заявке) |
| iban_last4 | char(4) | NOT NULL (0015: для списков, без расшифровки) |
| account_holder | varchar(100) | NOT NULL (0015: владелец на момент заявки) |
| idempotency_key | varchar(100) | NOT NULL, UNIQUE `(user_id, idempotency_key)` |
| bank_reference | varchar(100) | NULL (необязательный референс перевода, админ вводит при `paid`) |
| reject_reason | varchar(300) | NULL |
| decided_by | uuid | FK → users, NULL |
| created_at, decided_at, paid_at | timestamptz | |

Индексы: `(user_id, created_at DESC, id DESC)`, частичные `(created_at, id) WHERE status IN
('requested','approved')` и `(created_at DESC, id DESC) WHERE status IN ('paid','rejected')`,
частичный UNIQUE `(user_id) WHERE status IN ('requested','approved')` — одна открытая заявка.
Триггер `payout_requests_guard` (0015): создаётся только `requested`, дальше только переходы § 6.3;
владелец, сумма, реквизиты и ключ не меняются. CHECK: `paid_at` только у `paid`, `reject_reason`
только у `rejected`, `decided_by`/`decided_at` у всех, кроме `requested`. UNIQUE в
`ledger_transactions`: у заявки одна проводка из `payout_paid` и `payout_rejected`.

Ч (все таблицы кошелька): продавец — свои счета, проводки по своим счетам, свои реквизиты
(только `iban_last4`, `account_holder`) и заявки; админ — всё, IBAN расшифровывается только в
экране обработки заявки и действие пишется в `audit_log`. З: только система через `wallet`-сервис;
продавец создаёт заявку и меняет реквизиты; админ меняет статус заявки — через сервис: сам он, как и
продавец, писать в `payout_requests` не может (RLS, 0015), потому что с каждой записью движутся деньги.

**`ledger_checks`** (0016): итог ночной сверки (§ 8.1), одна строка на ночь.

| Колонка | Тип | Ограничения |
|---|---|---|
| night | date | PK: повторный запуск той же ночью ничего не делает |
| mismatches | integer | NOT NULL, CHECK ≥ 0 |
| checked_at | timestamptz | NOT NULL |

Ч: админ. З: система, только INSERT.

### 5.16 `idempotency_keys` (+)

Для POST-запросов с заголовком `Idempotency-Key` (checkout, payouts, ship, admin-решения).

| Колонка | Тип | Ограничения |
|---|---|---|
| user_id | uuid | PK часть |
| key | varchar(100) | PK часть |
| route | varchar(100) | NOT NULL |
| request_hash | char(64) | NOT NULL (тот же ключ с другим телом → 422 `idempotency_mismatch`) |
| response_status | smallint | NULL |
| response_body | jsonb | NULL |
| created_at | timestamptz | NOT NULL; Cron удаляет старше 24 ч |

Ключ только узнаёт повтор. После удаления ключа повтор не сделает работу дважды, потому что операцию защищает её
собственная строка: checkout и заявка на вывод находят свой `payments` / `payout_requests` по
`UNIQUE (пользователь, idempotency_key)` и возвращают его; остальные операции — шаги конечных автоматов (§ 6), и
второй такой же шаг получает `409`. Для денег есть ещё `UNIQUE` в `ledger_transactions` (§ 8.3). Тест
`idempotency-forgotten` берёт из `api.yaml` все операции с `Idempotency-Key`: новая без своего случая его роняет.

### 5.17 `audit_log` (+)

| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK |
| actor_id | uuid | FK → users, NULL для системы |
| action | varchar(60) | NOT NULL, напр. `ai_check.review`, `user.role_change`, `payout.mark_paid`, `iban.decrypt`, `order.cancel`, `order.status`, `product.create`, `product.update` (только имена полей) |
| target_type | varchar(30) | NOT NULL |
| target_id | uuid | NOT NULL |
| data | jsonb | NULL, без PII. Исключение: `order.status` хранит `note` админа — другого места у заметки нет |
| created_at | timestamptz | NOT NULL |

Ч: админ. З: система (append-only, триггер запрещает UPDATE/DELETE). От имени пользователя политики (0022) пропускают
только то, что код действительно так пишет: продавец — `ai_check.submit` о своём объявлении, без `data`; админ —
`ai_check.review`, `report.resolve`, `iban.decrypt`, `product.create`, `product.update`. Новое действие, записываемое не
системой, требует миграции.

### 5.18 ER-диаграмма (основные связи)

```mermaid
erDiagram
  users ||--o{ listings : "продаёт"
  products ||--o{ listings : "модель"
  listings ||--o{ listing_photos : ""
  listings ||--o{ ai_checks : "последняя действует"
  users ||--o{ payments : ""
  payments ||--|{ orders : "1 платёж → N заказов (по продавцам)"
  users ||--o{ orders : "покупатель / продавец"
  orders ||--|{ order_items : ""
  listings ||--o{ order_items : "оплачен максимум 1"
  listings ||--o{ conversations : ""
  conversations ||--o{ messages : ""
  messages ||--o{ message_reports : ""
  users ||--o{ push_tokens : ""
  users ||--o{ ledger_accounts : "3 счёта продавца"
  ledger_transactions ||--|{ ledger_entries : "сумма = 0"
  ledger_accounts ||--o{ ledger_entries : ""
  users ||--o{ payout_requests : ""
  users ||--o| payout_details : ""
```

---

## 6. Конечные автоматы

Все автоматы описаны в `packages/domain/state-machines.ts` (функции `canTransition(from, to, actor)`)
и продублированы триггерами БД (вторая линия). Любой переход делается условным UPDATE
(`WHERE id = $1 AND status = $from`) и проверкой числа затронутых строк.

### 6.1 `listings.status`

```mermaid
stateDiagram-v2
  [*] --> draft: продавец выбрал модель (P1)
  draft --> checking: продавец «Odeslat ke kontrole»<br/>(6 фото, размер, состояние, цена) → Queue ai-checks
  checking --> active: система: verdict=ok и pct ≥ порога<br/>или админ: «Schválit»
  checking --> rejected: админ: «Zamítnout» (+ důvod)
  checking --> draft: продавец отзывает с проверки,<br/>пока ai_checks.status = queued
  rejected --> draft: продавец «Upravit fotky a zkusit znovu»
  active --> sold: система: оплата succeeded
  active --> withdrawn: продавец «Stáhnout z prodeje» (не во время резерва)
  active --> draft: продавец «Upravit fotky» (не во время резерва;<br/>скрыто до новой проверки)
  withdrawn --> draft: продавец «Upravit»
  sold --> active: система: админ отменил заказ с возвратом
  draft --> withdrawn: система: продавец удалил аккаунт<br/>(черновик с перепиской или старым заказом)
  checking --> withdrawn: система: продавец удалил аккаунт
  sold --> [*]
```

Пояснения:
- В `checking` объявление остаётся и во время ручной проверки (`ai_checks.status = needs_review`).
  Продавец в это время видит только «Čeká na ruční kontrolu» (D2-10). Если AI упал после всех
  ретраев, проверка становится `needs_review` с причиной `ai_failed` и уходит админу. AI сам
  никогда не отклоняет: `fake` тоже идёт на ручную проверку, `rejected` ставит только админ.
- `active` с действующим резервом (`reserved_until > now()`) в каталоге показывается как
  «Rezervováno», купить его нельзя, снять с продажи или править фото тоже нельзя.
- Цена и описание у `active` меняются без проверки (design Q23). Фото, модель, размер и состояние
  меняются только в `draft`, после чего нужна новая проверка (`draft → checking`).
- `sold → active` — только при отмене заказа админом с возвратом (до разблокировки денег), если `relistListing = true` (по умолчанию да); `sold_order_id` очищается.
- Блокировки объявлений и пользователей по жалобам нет (D2-13).

| Переход | Актор | Побочные эффекты |
|---|---|---|
| draft → checking | продавец | вставка `ai_checks(status=queued)`, сообщение в Queue `ai-checks` |
| checking → active | система / админ | `current_ai_check_id`, `ai_*` денормализация, `published_at`, KV-видимость, WS + push продавцу «Inzerát {model} je zveřejněn» |
| checking (needs_review) | система | WS + push «Inzerát {model} čeká na ruční kontrolu» |
| checking → rejected | админ | WS + push «Inzerát {model} neprošel kontrolou», причина в `review_note` |
| active → sold | система (вебхук) | `sold_order_id`, сброс резерва, WS `conversation.updated` участникам конверсаций |
| active → withdrawn / draft | продавец | KV-видимость |
| sold → active | система (отмена заказа) | `sold_order_id = NULL`, KV-видимость |
| active / checking / draft → withdrawn | система (удаление аккаунта продавца, § 10.5) | незаконченные `ai_checks` → `failed`, KV-видимость, WS `conversation.updated` |

### 6.2 `orders.status` и `orders.payment_status`

```mermaid
stateDiagram-v2
  state "new / pending" as NP
  state "new / paid" as NPd
  state "shipped / paid" as SP
  state "delivered / paid" as DP
  state "cancelled / pending" as CP
  state "cancelled / refunded" as CR
  [*] --> NP: покупатель: POST /checkout
  NP --> NPd: система: payment_intent.succeeded
  NP --> CP: система: резерв истёк / PI canceled / покупатель отменил оплату
  NPd --> SP: продавец «Označit jako odeslané» (+ необяз. číslo zásilky)
  SP --> DP: покупатель «Potvrdit převzetí» / Cron через 14 дней / админ
  NPd --> CR: админ «Zrušit a vrátit»
  SP --> CR: админ «Zrušit a vrátit» (деньги ещё в pending)
  NPd --> CR: система: оплата пришла после потери резерва (авто-refund)
  DP --> [*]
```

Заказы меняет только система (RLS): сервис проверяет, чья это сторона, и блокирует строку заказа. Каждый переход
шлёт обеим сторонам WS `order.updated` и `badges`. Push — только там, где есть текст в design.md § 3.4: `shipped` и
отмена с возвратом покупателю, `paid` продавцу; `delivered` push не шлёт.

`delivered` — конечное состояние для денег: при этом переходе деньги сразу уходят в `available`
(`WALLET_HOLD_DAYS` = 0), и после него отменить заказ нельзя никому (`409 funds_released`, D2-8).

`payments.status` следует за Stripe: `requires_payment → processing → succeeded | canceled`,
затем `refunded` / `partially_refunded` (частичный — если отменён один заказ из нескольких
в одном платеже).

| Переход | Кто | Деньги (§ 8) |
|---|---|---|
| pending → paid | вебхук `payment_intent.succeeded` | `sale_paid` на каждый заказ |
| new → shipped | продавец заказа / админ | — |
| shipped → delivered | покупатель / Cron (`AUTO_DELIVERY_DAYS` = 14) / админ; `delivered_by` | `sale_released` в той же транзакции |
| new/shipped + paid → cancelled + refunded | админ (`cancel_reason = admin`) / система (`listing_unavailable`) | `sale_refunded` + Stripe Refund (§ 7.2; у `listing_unavailable` проводок нет) |
| new/pending → cancelled | система / покупатель (отмена оплаты) | ничего (денег не было) |

### 6.3 `payout_requests.status`

```mermaid
stateDiagram-v2
  [*] --> requested: продавец (available → payout_reserved)
  requested --> approved: админ (необязательный шаг)
  requested --> paid: админ «Označit jako odeslané» после перевода (payout_reserved → external_bank)
  approved --> paid: админ после перевода
  requested --> rejected: админ + причина (payout_reserved → available)
  approved --> rejected: админ + причина
  paid --> [*]
  rejected --> [*]
```

Автомат — `canTransitionPayout` в `packages/domain`, вторая линия — триггер `payout_requests_guard`
(0015). Решение берёт строку заявки `FOR UPDATE`, поэтому из одновременных решений проходит одно,
остальные получают `409 invalid_state`; `payout_paid` и `payout_rejected` одной заявки вместе
невозможны (UNIQUE). Админ сейчас может решать и по своей заявке; запрет — одна проверка в `decide`
(`server/admin/payouts.ts`).

Шаг `approved` оставлен для случая, когда перевод готовится заранее; экран AD9 может сразу
отмечать выплату как отправленную.

### 6.4 `ai_checks.status`

`queued → running → completed` (авто-публикация) или `→ needs_review → reviewed`;
при удалении аккаунта продавца незаконченная проверка, в том числе `needs_review`, → `failed` (§ 10.5);
`running → queued` при ретрае; после исчерпания ретраев `→ needs_review` с `review_reason = ai_failed`.
`failed` — только когда объявление удалили/отозвали во время проверки (результат отбрасывается).

---

## 7. Оплата (Stripe)

### 7.1 Совместимость с Expo Go

`@stripe/stripe-react-native` входит в Expo Go (документация Expo SDK «Stripe»: платформы Android,
iOS, Expo Go). Ограничения Expo Go: **нет Apple Pay и Google Pay** — нам они не нужны (decisions.md:
только карта). Для 3-D Secure-редиректов `initStripe({ urlScheme })` получает
`Linking.createURL('/--/')` в Expo Go и `solecheck://` в Android-сборке. Версию модуля ставит
`npx expo install` под SDK 58. Это проверяется спайком S3 в M0.

### 7.2 Поток оформления

```mermaid
sequenceDiagram
  participant A as App
  participant W as Worker
  participant P as Postgres
  participant S as Stripe
  A->>W: POST /checkout/quote {listingIds}
  W->>P: проверка доступности, группировка по продавцам
  W-->>A: заказы по продавцам, 100 Kč каждый, итог
  A->>W: POST /checkout {listingIds, shipping (один пункт на всё), recipient} + Idempotency-Key
  W->>P: BEGIN; SELECT … FOR UPDATE listings;<br/>UPDATE listings SET reserved_* WHERE status='active' AND (reserved_until IS NULL OR < now()) AND seller_id<>buyer;<br/>rowcount == n?; INSERT payments, orders, order_items; COMMIT
  W->>S: PaymentIntent.create(amount=Kč×100, currency=czk, allowed_payment_method_types=[card],<br/>metadata.payment_id) Idempotency-Key=payment.id
  W->>P: UPDATE payments SET stripe_payment_intent_id
  W-->>A: {paymentId, clientSecret, expiresAt}
  A->>S: PaymentSheet (карта, 3DS)
  S-->>W: webhook payment_intent.succeeded
  W->>P: INSERT stripe_events (дубликат → 200 без обработки);<br/>payments.succeeded; orders.paid; listings.sold; ledger sale_paid
  W->>W: Queue notifications: «Prodáno» продавцам
  A->>W: GET /payments/{id} (опрос до succeeded, ≤ 30 с)
  W-->>A: succeeded + orders
```

Правила:
- **Доставка (D2-4, D2-5, design Q11):** покупатель один раз выбирает перевозчика и пункт выдачи
  (K2/K3); выбор копируется во все заказы оформления. Каждый заказ = 100 Kč доставки, итог
  «Doprava 2 × 100 Kč». Виджет пункта в WebView передаёт `{pointId, pointLabel}` в приложение через
  `window.ReactNativeWebView.postMessage`; приложение проверяет форму сообщения zod-схемой и
  принимает его только со страницы-обёртки. Чужие адреса отклоняет `onShouldStartLoadWithRequest`;
  `originWhitelist` при этом `*`, потому что всё, чего в нём нет, библиотека сама открывает в системе
  (`Linking.openURL`). Ручной ввод: `pointId = null`.
  В WebView открыта наша страница-обёртка с собственным origin (`pickup.solecheck.invalid`), виджет в
  ней — во фрейме; она пересылает только сообщения этого фрейма. По документации перевозчиков (12/2026):
  Balíkovna — `b2c.cpost.cz/locations`, без ключа; Zásilkovna — `widget.packeta.com/v6`, нужен
  `EXPO_PUBLIC_PACKETA_API_KEY`, без него ручной ввод; PPL — всегда ручной ввод: виджет 1.x снят с
  поддержки 31. 8. 2026, а 2.0 работает только на домене, привязанном к ключу.
- **Данные оформления на устройстве:** имя, телефон, адрес и `clientSecret` — только в памяти и до
  закрытия стека `checkout/*`; в AsyncStorage лежит одна корзина.
- **Номер заказа** `SC-{orders.number}`; в K5 при нескольких заказах показываются все номера.
- **Резерв** на `RESERVATION_MINUTES` (20). **Закрытие PaymentSheet резерв не снимает** (design N1):
  приложение остаётся на K4, показывает таймер до `payments.expiresAt` и кнопки «Zaplatit znovu»
  (тот же `clientSecret`, тот же PaymentIntent) и «Zrušit platbu». `POST /payments/{id}/cancel`
  (отмена PI в Stripe, резерв снят, заказы `cancelled / buyer_cancelled`) вызывается: по кнопке
  «Zrušit platbu»; при уходе с K4 (назад, закрытие потока; приложение в фоне не считается уходом);
  по истечении таймера. Если приложение закрыто, резерв истекает сам (см. ниже).
- **Истечение резерва:** корректность не зависит от Cron: «зарезервировано» = `reserved_until > now()`.
  Cron каждые 5 минут отменяет в Stripe PI просроченных платежей и переводит их заказы в
  `cancelled / payment_expired`. Пока платёж `processing`, пары держатся (`reserved_until` продлевается
  на час при каждой сверке, `payments.expires_at` не меняется): решает банк, а не таймер.
- **Гонка «оплата после истечения»:** если другой покупатель перехватил просроченный резерв,
  Worker сразу после COMMIT отменяет старый PI (`waitUntil`). Если старый PI всё же успел пройти,
  вебхук видит, что `listings.reserved_payment_id` уже не его, и делает автоматический полный
  refund с ключом `refund:{payment_id}`: возвращается весь платёж, даже если потеряна одна пара; все
  его заказы `cancelled/refunded`, причина `listing_unavailable`, остальные пары свободны, push покупателю.
  `paid_at` остаётся NULL, проводок нет, продавец такой заказ не видит. Если пары всё ещё за этим
  платежом, поздняя оплата — обычная продажа.
- **Сумма считается только на сервере** из `listings.price_czk` + `SHIPPING_FEE_CZK`. Клиентская
  сумма не принимается.
- **Вебхук:** `POST /api/v1/webhooks/stripe`, проверка подписи
  `stripe.webhooks.constructEventAsync(raw, sig, STRIPE_WEBHOOK_SECRET, undefined, SubtleCryptoProvider)`.
  Обрабатываемые события: `payment_intent.succeeded`, `payment_intent.processing`,
  `payment_intent.payment_failed` (только лог, пользователь может повторить в PaymentSheet),
  `payment_intent.canceled`, `charge.refunded`, `refund.failed`. Идемпотентность: `INSERT INTO stripe_events … ON
  CONFLICT DO NOTHING`; если строка уже `processed_at IS NOT NULL` → 200. Обработка в одной
  транзакции с отметкой `processed_at`. Ошибка → 500, Stripe повторит. Тело — до 256 КБ (общий лимит
  JSON 64 КБ не действует). Сумма, валюта, id PI и `metadata.payment_id` должны совпадать с `payments`,
  иначе ошибка в лог и 200 без эффекта. Событие, сверка, отмена и Cron вызывают одну функцию
  `server/checkout/settle.ts`: она блокирует платёж, и статус не идёт назад.
- **Сверка:** `GET /payments/{id}` при статусе `requires_payment`/`processing` старше 10 с
  запрашивает PI в Stripe и применяет тот же обработчик (полезно локально без вебхуков и при
  задержке вебхука). `?verify=true` сверяет и раньше 10 с: K4 спрашивает так после ошибки PaymentSheet,
  потому что карта могла быть списана до обрыва связи. Статус уже не `requires_payment` → K5.
- **Только test mode:** при `APP_ENV != production` Worker отказывается стартовать с ключом
  `sk_live_…`; в production тоже `sk_test_…`, пока заказчик не решит иначе.
- Минимальная сумма Stripe для CZK — 15 Kč; наш минимум 100 Kč + 100 Kč доставки.
- **Предел одной оплаты:** Stripe принимает не больше 999 999,99 Kč, а пара стоит до 500 000 Kč, поэтому
  предел (`PAYMENT_MAX_CZK` = 999 999 Kč с доставкой, `packages/domain`) могут превысить уже две пары. `POST
  /checkout` отвечает `409 payment_too_large` до резерва, до отмены прежней попытки и до Stripe; K1
  показывает причину по сумме котировки и не пускает дальше.
- **Отмена оплаченного заказа** — только админ (AD11), до `delivered` (`server/checkout/refund.ts`). Stripe не может
  быть частью нашей транзакции, поэтому их две, а между ними на заказе стоит отметка:
  1. Транзакция 1 блокирует заказ и ставит `refund_started_at`, номер попытки, причину, админа и `refund_relist`. С
     этого момента ship, подтверждение, авто-доставка, принудительный статус и `sale_released` невозможны (`409
     refund_in_progress`): это проверяют и сервис, и триггер БД. Та же транзакция берёт **захват** (см. ниже).
  2. Stripe Refund на сумму этого заказа (частичный, если в платеже несколько заказов), `metadata.order_id` и
     `attempt`, ключ `refund:{order_id}`, со второй попытки — `refund:{order_id}:{n}`.
  3. Транзакция 2 (платёж → листинги по `id` → заказ → счета): `cancelled/refunded`, `sale_refunded`, платёж
     `partially_refunded`/`refunded`, пара `sold → active` без следа заказа (если `relistListing`), `audit_log`. После
     COMMIT — WS обеим сторонам, push и письмо покупателю.
- **Один исполнитель за раз:** `refund_claim` — случайный uuid запроса или Cron, который сейчас спрашивает Stripe,
  `refund_claimed_at` — начало захвата по часам БД. Пока захват свежий (120 с), вторая отмена получает `409
  refund_in_progress` и в Stripe не идёт. Самый долгий возврат — 2 запроса (список и создание) по 2 попытки по 8 с и
  паузе 0,5 с = 33 с, плюс две транзакции до 7 с = 47 с. Кто закончил с неизвестным исходом, отпускает захват сам:
  админ может повторить сразу, Cron — через 120 с после начала. Захват умершего Worker истекает. Снять отметку может
  только владелец захвата, поэтому поздний отказ прежнего исполнителя чужую попытку не трогает.
- **Возвращённые деньги важнее отметки:** если Stripe вернул деньги, заказ `new`/`shipped` + `paid` отменяется, у кого
  бы ни был захват; если отметки уже нет, транзакция 2 ставит её снова от имени админа этого запроса (`error`
  `refund_mark_restored`). Заказ уже `delivered` — `error` `refund_after_delivery` с `orderId` и `409 funds_released`:
  деньги у обеих сторон, решает человек.
- **Сбой при отмене:**

  | Что случилось | Итог |
  |---|---|
  | Определённый отказ Stripe (4xx, кроме 401, 403, 409 и 429; refund `failed`/`canceled`) | отметка, причина и захват снимаются, 502, заказ живёт дальше. Следующая попытка получает новый номер, иначе Stripe повторил бы сохранённый отказ |
  | Неизвестный исход: таймаут, обрыв, 409, 429, 5xx; 401 и 403 (наш ключ Stripe проверяет раньше ключа идемпотентности, о прежнем запросе это не говорит) | отметка остаётся, захват отпущен, 502. Продолжает повторный запрос админа (та же попытка) или Cron `*/5` |
  | Сбой транзакции 2 | то же и `error` `refund_not_recorded` в логе; следующий находит готовый возврат в Stripe |
  | Смерть Worker | отметка и захват остаются; через 120 с продолжает админ или Cron |
  | Повтор, когда Stripe уже мог забыть ключ | сначала список возвратов PI: возврат с `metadata.order_id` этого заказа считается сделанным, второй не создаётся |
  | `charge_already_refunded` | отказ, а не успех: деньги мог вернуть кто-то в Dashboard, и это не говорит о данном заказе |

- **Возвраты из Dashboard и неудавшиеся:** `charge.refunded` сверяет `amount_refunded` с суммой заказов, которые
  возвращены или возвращаются; больше — `warn` `refund_outside_app`, заказы и кошелёк не меняются. `refund.failed`
  (банк не принял возврат, который Stripe уже подтвердил) — `error` `refund_failed` в логе и в `stripe_events.error`,
  дальше решает человек.

---

## 8. Кошельки продавцов (утверждено, D2-2)

### 8.1 Принципы

- **Двойная запись.** Каждая денежная операция — `ledger_transaction` с ≥ 2 проводками, сумма
  которых равна 0. Баланс счёта — сумма его проводок; `ledger_accounts.balance_czk` — кэш,
  обновляемый в той же транзакции. Ночной Cron сверяет кэш с суммой проводок и логирует расхождения.
- **Сверка** (`server/jobs/reconcile-ledger.ts`): первый запуск Cron `*/5` после 2:00 UTC, у которого за эту ночь ещё
  нет строки в `ledger_checks`; пропал — сделает любой следующий. Один `SELECT` без блокировок (один снимок, поэтому
  идущая продажа не даёт ложного расхождения). `mismatches` = число счетов, где кэш не равен сумме проводок, плюс 1,
  если сумма всех балансов не 0. Расхождение — `error` `ledger_mismatch` с числом в логе и `adminQueues.ledgerMismatches`
  в `GET /me/badges`. Сама сверка ничего не исправляет.
- **Счета продавца:** `seller_pending` (оплачено, ещё не доставлено), `seller_available` (можно
  вывести), `seller_payout_reserved` (в заявке на вывод). Создаются лениво при первой продаже.
- **Счета площадки:** `external_stripe` (деньги, пришедшие от покупателей; отрицательный баланс =
  получено извне), `external_bank` (выплачено наружу), `platform_fees` (комиссия, сейчас всегда 0).
- **Инвариант:** сумма балансов всех счетов = 0. Деньги на счёте Stripe площадки
  = −`external_stripe` − `external_bank` = сумма балансов продавцов + `platform_fees`.

### 8.2 Проводки

| Событие | Транзакция | Проводки (знак = изменение баланса) |
|---|---|---|
| Оплата заказа (вебхук) | `sale_paid:{order_id}` | `external_stripe −total`; `seller_pending +(total − fee)`; `platform_fees +fee` (fee = 0 → проводка не создаётся) |
| Доставка (`delivered`, холда нет) | `sale_released:{order_id}` | `seller_pending −X`; `seller_available +X` |
| Отмена с возвратом до разблокировки | `sale_refunded:{order_id}` | `seller_pending −X`; `platform_fees −fee`; `external_stripe +total` |
| Заявка на вывод | `payout_requested:{payout_id}` | `seller_available −A`; `seller_payout_reserved +A` |
| Отказ в выплате | `payout_rejected:{payout_id}` | `seller_payout_reserved −A`; `seller_available +A` |
| Выплата отправлена | `payout_paid:{payout_id}` | `seller_payout_reserved −A`; `external_bank +A` |

Комиссию добавить позже просто: `PLATFORM_FEE_BPS` (базисные пункты, сейчас 0) → `orders.fee_czk`
на момент заказа → проводка на `platform_fees`. Схема и API уже это учитывают.

### 8.3 Защита от двойного списания

1. `ledger_transactions.idempotency_key UNIQUE` — повтор вебхука или Cron не создаст вторую проводку.
2. Операции с балансом продавца берут `SELECT … FOR UPDATE` на его строках `ledger_accounts`
   (в фиксированном порядке по `id`, чтобы не было дедлоков).
3. CHECK `balance_czk >= 0` на счетах `seller_*`: даже при ошибке в коде БД не даст уйти в минус.
4. Одна открытая заявка на вывод на пользователя (частичный UNIQUE) + `Idempotency-Key` на
   `POST /wallet/payouts`.
5. `sale_released` и `sale_refunded` одного заказа исключают друг друга: переход заказа делается под его блокировкой
   (`SELECT … FOR UPDATE`), а частичный UNIQUE `(order_id) WHERE kind IN ('sale_released','sale_refunded')` — вторая линия.
   Порядок блокировок общий для всех: ключ идемпотентности → платёж → листинги по `id` → заказ → счета.
6. При `WALLET_HOLD_DAYS` > 0 `delivered` оставляет деньги в `pending`, а `sale_released` проводит Cron, когда срок вышел.
7. Проводки неизменяемы (триггеры), исправления — `adjustment` админом с записью в `audit_log`.

### 8.4 Выплата (D2-7)

1. Реквизиты: IBAN и имя владельца. Экран U8 принимает и чешский номер счёта
   (`[předčíslí-]číslo/kód banky`): `packages/domain/iban.ts` проверяет его контрольные суммы и
   однозначно переводит в IBAN `CZkk …`; на сервер уходит только IBAN (проверка mod-97 повторяется,
   шифрование AES-GCM).
2. `POST /wallet/payouts {amountCzk, bankAccount?, saveBankAccount?}`: сумма ≥ `PAYOUT_MIN_CZK`
   (**200 Kč**, D2-7) и ≤ `available`. Если `bankAccount` не передан — берутся сохранённые реквизиты
   (`PUT /wallet/payout-details`); если передан и `saveBankAccount = true` — сохраняются
   («Zapamatovat účet»). В заявку всегда пишется снимок реквизитов. Порядок в одной транзакции: ключ
   идемпотентности → блокировка счетов продавца → нет открытой заявки → сумма → реквизиты → заявка →
   проводка. В `idempotency_keys` попадает не номер счёта и не его обычный хэш (номера можно перебрать),
   а HMAC с ключом, выведенным из `PAYOUT_DETAILS_KEY`; в ответе хранится только id заявки. Ключ старше
   суток удалён, но заявка с ним остаётся: `UNIQUE (user_id, idempotency_key)`, повтор вернёт её же.
3. Админ (AD9) видит очередь, расшифровывает IBAN (запись в `audit_log`), переводит деньги из
   своего банка, отмечает `paid` (референс перевода необязателен) или отклоняет с причиной.
   Продавец получает WS `payout.updated`, а о конце заявки ещё push (Android, если приложение закрыто) и
   письмо — без номера счёта и без причины отказа. Полный номер отдаёт только
   `GET /admin/payouts/{id}/bank-details`: запись в `audit_log` — в той же транзакции, ответ `no-store`.
   Приложение держит номер только на открытом экране: он стирается, как только `AppState` перестал быть `active`, и
   требует новой записи в журнале. Пока экран заявки открыт, `expo-screen-capture` размывает снимок для переключателя
   приложений на iOS, а на Android запрещает и снимок, и скриншоты.
4. Ничего не уходит наружу автоматически: Worker не имеет доступа к банку.

---

## 9. AI-проверка

### 9.1 Модель

| Параметр | Значение |
|---|---|
| Основная модель | `@cf/mistralai/mistral-small-3.1-24b-instruct` (vision, контекст 128k, `guided_json` и `response_format: json_schema` проверены в S2) |
| Запасная модель | **Нет автоматической.** При сбое модели проверка уходит в ручную (`needs_review / ai_failed`, § 9.2). Кандидат на замену при депрекации или деградации Mistral — `@cf/google/gemma-4-26b-a4b-it` (vision, 256k), только после повторного замера по методике S2 (см. ниже) |
| Запасной путь по стоимости | Коллаж 3×2 (1536×1024, плитки 512 px) седьмой загрузкой (`collage`): 95 нейронов вместо 232 у Mistral (S2), но этикетка читается хуже. Включается, если стоимость станет проблемой |
| Конфиг | `AI_MODEL_ID`, `AI_PROMPT_VERSION` (vars). `model_version` = короткий код ≤ 20 символов: код модели + версия промпта, сейчас **`ms31-p1`** (таблица соответствия `AI_MODEL_ID → код` в `server/ai/models.ts`; неизвестный `AI_MODEL_ID` — ошибка старта консьюмера, а не молчаливый код) |
| Температура | 0.1, `max_tokens` 1200 |
| Таймаут вызова | **45 s** (`AbortSignal`) |

Замеры спайка S2 (`docs/spikes/m0.md`, синтетические фото 1024×768, 6 фото + схема § 9.3 в
`guided_json`): Mistral — 8,0–9,3 с, ≈ 6,7k токенов входа и ≈ 380 выхода, **232 нейрона ≈ $0.0026
за проверку**; все 6 фото сопоставлены с подписями. Генерация ≈ 57 ток/с, поэтому даже ответ на
весь `max_tokens` 1200 занимает ≈ 21 с + ≈ 4 с на вход — отсюда таймаут 45 s (≈ 5× типичного
времени, с запасом на колебания платформы). Качество распознавания подделок в S2 **не оценивалось**
(синтетические фото); его перепроверяют на реальных фото заказчика (decisions.md, «Модель
AI-проверки»), и по итогу может быть пересмотрен порог § 9.4.

Почему нет автоматического переключения на вторую модель: порог 90 % и правила § 9.4 калибруются
под одну модель; другая модель даёт другие распределения процентов, и смешивание двух моделей в
одном потоке сделало бы `authenticity_pct` несравнимым. Сбой модели (таймаут, 5xx, невалидный
JSON после ремонта) — редкий случай, ручная проверка его покрывает без риска ложного «Ověřeno AI».
Замена модели — изменение конфига (`AI_MODEL_ID` + строка в `models.ts` → новый `model_version`),
выполняется вручную после замера: 6 фото в одном запросе с верным сопоставлением подписей,
`guided_json` по схеме § 9.3, p95 времени ≤ 20 с, стоимость в нейронах, прогон на тех же реальных
фото, что и для Mistral. Gemma 4 26B A4B выбрана кандидатом как vision-модель Workers AI с
большим контекстом и низкой ценой токенов; на 6 фото и `guided_json` она **не проверялась**.

Отклонена `@cf/meta/llama-4-scout-17b-16e-instruct` (исходный выбор ADR-08): в S2 генерация
≈ 4–5 ток/с, 6 фото + схема — 74 с в лучшем случае, 2 из 3 попыток упали по таймауту платформы
(~122 с); одно из 6 фото модель «теряла». Это не укладывается ни в таймаут вызова, ни в цель
p95 ≤ 60 с (§ 13.2) и давало бы ретраи с повторной оплатой. Коллаж её не спасает (93 с).

Ограничение, о котором нужно честно сказать в UI: общая vision-LLM не является экспертизой
подлинности. Тексты по D2-3: бейдж «Ověřeno AI» (после ручной проверки — «Ověřeno ručně»), процент
подаётся как «AI odhad», рядом дисклеймер (временный текст из design.md Q3, юридическую формулировку
даст заказчик). Слово «padělek» продавцу и покупателю не показывается. Спорные случаи всегда идут к
человеку (риск R2).

### 9.2 Конвейер

```mermaid
sequenceDiagram
  participant A as App (продавец)
  participant W as Worker API
  participant Q as Queue ai-checks
  participant C as Consumer
  participant R as R2
  participant M as Workers AI
  participant P as Postgres
  A->>W: POST /listings/{id}/submit
  W->>P: listing draft→checking; INSERT ai_checks(queued)
  W->>Q: {aiCheckId, listingId}
  W-->>A: 202 {aiCheckId, status: queued}
  Q->>C: batch (max_batch_size 1)
  C->>P: ai_checks queued→running, attempts+1 (условный UPDATE)
  C->>R: 6 фото (вариант 1024 px)
  C->>M: messages + images + guided_json, timeout 45 s
  M-->>C: JSON
  C->>C: zod-валидация → постобработка (§ 9.4)
  C->>P: ai_checks completed|needs_review; listing → active или остаётся checking
  C->>W: UserHub.notify(seller, ai_check.updated); Queue notifications (push)
```

Конфиг консьюмера: `max_batch_size: 1`, `max_retries: 3`, `retry_delay` 30 s (экспоненциально
через `message.retry({ delaySeconds })`: 30, 120, 300), `dead_letter_queue: ai-checks-dlq`.
Консьюмер DLQ ставит `needs_review / ai_failed`. Таймаут вызова модели — 45 s через `AbortSignal` (§ 9.1).
Ретраи с Mistral остаются прежними (3 повтора, 30/120/300 s): при 8–9 с на вызов они нужны для
сбоев платформы (`3046 Request timeout`, 5xx, перегрузка), а не для медленной генерации. Ремонт
JSON делается только при невалидном ответе, не при таймауте. Худший случай стоимости одной проверки
— 4 попытки × 2 вызова ≈ 1 900 нейронов (≈ $0.02); типичный — 1 вызов, 232 нейрона. Тарификация
вызовов, оборванных по таймауту, в S2 не выяснена; дневной счётчик `AI_DAILY_CAP` считает проверки,
а не вызовы, поэтому число вызовов модели пишется в метрику `ai_calls` для контроля.
Невалидный JSON: одна попытка «ремонта» (повторный запрос с ошибкой валидации), затем ретрай.
Идемпотентность: консьюмер берёт проверку только из статуса `queued` (повторная доставка
сообщения ничего не делает).

### 9.3 Промпт и схема ответа

Системный промпт (`server/ai/prompt.ts`, версия `p1`, английский, ответы для UI — на чешском):

```
You are a sneaker authentication and condition assistant for a Czech resale marketplace.
You receive exactly 6 photos of ONE pair, labelled by angle: side, toe, heel, sole, label, box.
Claimed product: {brand} {model} "{colorway}", SKU {sku}, release year {year}, claimed condition: {new|used}.
Tasks:
1. Estimate the probability (0-100) that the pair is authentic, based only on visible evidence
   (stitching, logo shape and placement, materials, label font and layout, SKU on the label vs claimed SKU, box label).
2. Rate the physical condition 1-10 (10 = deadstock, unworn).
3. List visible defects with the angle where they are seen.
4. For each angle say if the photo is usable (sharp, the right part of the shoe, enough light).
5. Read the SKU printed on the label if legible. If it is not legible, set label_sku_read to null
   (never an empty string, never a guess, never the claimed SKU copied).
Be conservative: if photos are unclear or evidence is insufficient, lower the authenticity probability
and use verdict "suspicious". Never invent details that are not visible.
Language: label_cs, note_cs and summary_cs MUST be written in Czech (čeština), never in English
or Slovak, even for short defect names.
Tone: this is an automated estimate ("AI odhad"), not an expert verdict. In the text fields describe
only what is visible, in neutral wording. Do NOT use accusing or judging words such as
"podvod", "padělek", "falešné", "fake", "replika", "napodobenina", "counterfeit", "scam".
The classification belongs only to the "verdict" field.
Respond ONLY with JSON matching the schema.
```

Каждое изображение предваряется текстовой частью `Photo: {angle}`.

Версия `p1` фиксируется при первой реализации в M3.5: текст выше — редакция после S2 (правила про
`null`, язык и тон добавлены по наблюдениям спайка). До M3.5 проверок в базе нет, поэтому новая
версия не нужна; любое изменение текста после M3.5 — `p2` и новый `model_version`.

Схема (`packages/contracts/ai.ts`, передаётся в `guided_json` и проверяется zod):

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["authenticity_pct", "condition_score", "verdict", "defects", "angle_checks", "label_sku_read", "summary_cs"],
  "properties": {
    "authenticity_pct": { "type": "number", "minimum": 0, "maximum": 100 },
    "condition_score": { "type": "integer", "minimum": 1, "maximum": 10 },
    "verdict": { "enum": ["ok", "suspicious", "fake"] },
    "defects": {
      "type": "array", "maxItems": 12,
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["code", "label_cs", "angle", "severity"],
        "properties": {
          "code": { "enum": ["sole_separation", "midsole_dirt", "toe_crease", "heel_wear", "outsole_wear",
                             "upper_stain", "upper_tear", "yellowing", "missing_laces", "box_damage", "other"] },
          "label_cs": { "type": "string", "maxLength": 80 },
          "angle": { "enum": ["side", "toe", "heel", "sole", "label", "box"] },
          "severity": { "enum": ["minor", "moderate", "major"] }
        }
      }
    },
    "angle_checks": {
      "type": "array", "minItems": 6, "maxItems": 6,
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["angle", "status", "note_cs"],
        "properties": {
          "angle": { "enum": ["side", "toe", "heel", "sole", "label", "box"] },
          "status": { "enum": ["ok", "warn", "unusable"] },
          "note_cs": { "type": "string", "maxLength": 120 }
        }
      }
    },
    "label_sku_read": { "type": ["string", "null"], "maxLength": 30 },
    "summary_cs": { "type": "string", "maxLength": 300 }
  }
}
```

В `ai_checks.defects` сохраняется массив дефектов (ТЗ «seznam vad»), остальное — в `details`,
сырой ответ — в `raw_output`. Схема не гарантирует язык и тон текстовых полей (S2: Mistral вернул
английский `label_cs`, модели пишут в `summary_cs` «podvod»), поэтому тексты модели проходят
нормализацию § 9.4 и не показываются пользователям как есть.

### 9.4 Постобработка и порог (`packages/domain/ai-rules.ts`)

**Нормализация ответа** (до правил, чистые функции с unit-тестами):
- `label_sku_read`: `trim`; пустая строка или только пробелы → `null` («не прочитано»; S2: Mistral
  отдаёт `""` вместо `null`). Нормализация для сравнения — без пробелов, дефисов и `/`, верхний
  регистр; если после неё строка пустая — тоже `null`.
- `defects[].label_cs`: пользователю (продавцу и публичной AI-карте) API отдаёт `labelCs` из
  фиксированного чешского словаря `DEFECT_LABELS_CS` по `code` (для `other` — «Jiná vada»), а не текст
  модели. Текст модели сохраняется в `defects` и виден только админу (AD2), который при ручной
  проверке может его поправить.
- `angle_checks[].note_cs` и `summary_cs` показываются продавцу и покупателю, только если проходят
  фильтр `publicAiText`, иначе API отдаёт `null` и UI скрывает блок (design.md: `summaryCs` «если есть»):
  - `isNeutralCzech`: нет слов из стоп-списка (основы `podvod`, `paděl`, `faleš`, `fake`, `replik`,
    `napodob`, `counterfeit`, `scam`, без учёта регистра и диакритики) и текст похож на чешский
    (эвристика: нет частых английских служебных слов `the`, `and`, `is`, `with`, `of`);
  - `hasContact`: нет ссылки или домена, `@` и последовательности, похожей на телефон (от 9 цифр через
    пробелы, точки, дефисы, в том числе полноширинных), иначе надпись с фото попала бы в каталог
    автоматически. SKU из одних цифр (`555088-101`) от телефона не отличить, такой текст скрывается.

  После решения человека (`reviewed`) не-админ получает `null` вместо обоих текстов: админ мог поправить
  числа и дефекты, а текст модели описывает прежний результат. Срабатывание фильтра пишется в метрику
  `ai_text_filtered` (без текста); на маршрутизацию не влияет.
- UI всегда подаёт результат как «AI odhad» с дисклеймером (§ 9.1); бейдж «Ověřeno AI» — только при
  `completed`. Слова «padělek» / «podvod» не появляются ни в UI-строках, ни в отданных API текстах.

`needs_review`, если выполнено хотя бы одно:
- `authenticity_pct < AI_REVIEW_THRESHOLD_PCT` (по умолчанию **90**, var в wrangler) → `low_authenticity`;
- `verdict = suspicious` → `suspicious`; `verdict = fake` → `fake`;
- `label_sku_read` после нормализации не `null` и не совпадает с нормализованным `products.sku` →
  `sku_mismatch` (вердикт в карте становится `suspicious`); `null` (в том числе бывший `""`) — «не
  прочитано», само по себе не причина ручной проверки;
- любой `angle_checks.status = unusable` → `unusable_photo`.

Иначе `completed` и объявление сразу `active` (автопубликация, D2-10).

Что видит продавец (D2-10, design Q5): пока проверка `queued`/`running` — «Kontrolujeme vaše
fotky» (если `attempts > 1` — «Kontrola se zdržela, zkusíme to znovu automaticky»); при
`needs_review` — только «Čeká na ruční kontrolu», **без** процента, оценки, дефектов и причины
(чтобы не помогать подгонять фото подделок). API в этих статусах отдаёт владельцу `null` в числовых
полях. После решения админа продавец видит итоговые значения и, при отказе, `review_note`.

### 9.5 Ручная проверка

Админ в приложении видит очередь `needs_review` (старые первыми), фото, ответ AI и причину.
Экран AD2 показывает также статистику продавца (число объявлений и отклонённых) и у каждого ракурса полное фото рядом с
его превью, целиком: оба файла присылает приложение продавца, AI смотрит только полное фото, а в каталоге видно превью
(SEC-003 в `docs/security/review-m8.md`). Это временная мера: объявления, которые AI одобрил сам, админ не видит.
Решения: «Schválit» (можно поправить оценку и дефекты, вердикт → `ok`), «Zamítnout» (причина
обязательна: быстрые варианты + свободный текст, видна продавцу, design Q19). Одновременное
решение двух админов: второй получает `409 invalid_state` («Tuto kontrolu už vyřídil jiný
administrátor»). Запись: `ai_checks.status = reviewed`, `reviewed_by`,
`reviewed_at`, `review_note`; объявление → `active` или `rejected`; `audit_log` (`data`: решение,
`listingId`, `sellerId`, причина проверки, список исправленных полей; без текста причины). Число
отклонённых считается по журналу, поэтому не уменьшается после удаления объявления. AI-карта
после ручной проверки показывает «Ověřeno ručně». Срок продавцу не обещаем (design Q6).

---

## 10. Авторизация

### 10.1 Идентичности и сессии

- **Better Auth** (версия как в «Здравке», 1.7.x) в Worker с Prisma-адаптером; модели
  переименованы в `users`, `auth_sessions`, `auth_accounts`, `auth_verifications`,
  `advanced.database.generateId = "uuid"`.
- Плагины: `bearer` (токен в заголовке `set-auth-token` при входе, далее
  `Authorization: Bearer …`), `emailOTP` (коды для подтверждения email и сброса пароля).
- **Сессия:** непрозрачный токен, 30 дней, скользящее продление (`updateAge` 1 день), кэш
  cookie выключен (отозванная сессия перестаёт работать на следующем запросе). Отдельного refresh
  токена нет: при 401 приложение отправляет пользователя на вход. На устройстве токен хранится в
  `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`), нигде больше.
- Мобильное приложение работает только через наш фасад `/api/v1/auth/*` (см. `api.yaml`),
  который вызывает `auth.api.*` Better Auth на сервере. Так контракт не зависит от внутренних путей
  библиотеки; `/api/auth/*` Better Auth нужен только для Google-callback.

### 10.2 Email и пароль

- Регистрация: email, пароль (10–128 символов, проверка по списку 10 000 частых паролей из
  `packages/domain`), имя, `acceptTerms: true` (сохраняются `terms_accepted_at` и `terms_version`;
  тексты условий и политики — заглушки до получения от заказчика, D2-3). Хэш **scrypt** (по умолчанию в Better Auth, нативный `node:crypto`
  через `nodejs_compat`; на Workers Paid CPU хватает — замер в M1).
- После регистрации отправляется 6-значный код (TTL 15 мин, 5 попыток, хранится хэш).
  Неподтверждённый пользователь может входить и смотреть каталог, но **не может** продавать,
  писать в чат и оформлять заказы (`403 email_not_verified`).
- Сброс пароля: `forgot` (ответ всегда 202, без раскрытия существования email) → код на почту →
  `reset` с кодом и новым паролем → все сессии пользователя отзываются.
- Ограничения частоты: `RL_AUTH` 10/мин на IP для входа и регистрации; письма с кодом — 3 за 15 мин и 10 за сутки на
  email (`mail-quota.ts`), поэтому угадать код можно не более 50 раз в сутки из миллиона. Повторная отправка кода в
  UI — не раньше чем через 60 с (design A3).
- Неверный пароль — 10 раз за 15 мин на email с любых IP (`login-attempts.ts`), дальше `429` и на верный. Попытка берётся
  до проверки, поэтому параллельные тоже считаются; верный пароль и сброс пароля возвращают все. Чужой перебор
  на это время закрывает вход и владельцу, потому окно короткое; открытые сессии он не трогает. Оба счётчика лежат в
  `auth_verifications` под хэшем адреса и считают любой адрес, так что ответ не раскрывает, есть ли аккаунт. После
  удаления аккаунта они остаются до конца своего окна (не дольше суток), иначе удаление обнуляло бы предел писем.
- Вход паролем в аккаунт, у которого есть только Google, отвечает `401 google_account`
  («Tento účet používá přihlášení přes Google», design A1). Это раскрывает существование email,
  но то же самое уже раскрывает регистрация (`email_taken`), поэтому риск принят.
- Смена пароля в профиле (U9): текущий пароль + новый (`/auth/password/change`), остальные сессии
  отзываются; email изменить нельзя.
- **Почта в разработке (D2-1):** своего домена нет, поэтому Resend отправляет только на адрес
  владельца аккаунта Resend (отправитель `onboarding@resend.dev`). Для остальных тестовых
  пользователей: в `local` — `EMAIL_MODE=log-redacted` (письмо не уходит, в логе только факт
  отправки) и код подтверждения ставится командой `pnpm dev:verify-email <email>`; в `preview` —
  тот же скрипт с `DATABASE_URL` ветки `dev` (только у автора). Отказ Resend (403 для чужого адреса)
  не ломает регистрацию: ошибка логируется без адреса. Перед релизом подключается домен
  (`EMAIL_FROM` меняется, код не меняется).

### 10.3 Google OAuth (работает в Expo Go)

`expo-auth-session` с Google-провайдером в Expo Go не работает без auth-прокси Expo, поэтому весь
OAuth выполняет сервер, а приложение лишь открывает системный браузер
(`WebBrowser.openAuthSessionAsync`, это ASWebAuthenticationSession / Custom Tabs; встроенный
WebView Google запрещает).

```mermaid
sequenceDiagram
  participant A as App
  participant B as Системный браузер
  participant W as Worker
  participant G as Google
  A->>A: code_verifier (32 байта), code_challenge = S256
  A->>B: openAuthSessionAsync(W/api/v1/auth/google/start?redirect_uri=…&code_challenge=…, redirect_uri)
  B->>W: GET /auth/google/start
  W->>W: redirect_uri в allowlist? сохранить {challenge, redirect_uri} в подписанном state
  W->>B: 302 → Better Auth signIn.social(google, callbackURL=/api/v1/auth/google/complete)
  B->>G: согласие
  G->>B: 302 → W/api/auth/callback/google
  B->>W: Better Auth: обмен кода, user + account (связка с email, если Google email verified)
  W->>B: 302 → /api/v1/auth/google/complete
  W->>W: одноразовый код (256 бит) → auth_verifications {session, challenge}, TTL 60 с
  W->>B: 302 → redirect_uri?code=…
  B-->>A: openAuthSessionAsync resolves с URL
  A->>W: POST /api/v1/auth/exchange {code, code_verifier}
  W->>W: DELETE … RETURNING (одноразово), проверка S256(verifier) == challenge
  W-->>A: {token, user}
```

- Сессия, созданная callback'ом Google, живёт 10 минут, пока приложение не заберёт её через `/auth/exchange`; только
  тогда срок становится обычным (30 дней). Невостребованная истекает сама, строку удаляет ночная чистка (§ 12).

- Сбой в callback'е: библиотека сама пишет в консоль ошибку целиком, мимо нашего логгера, поэтому стоит
  `onAPIError: { throw: true }`, а `handleGoogleCallback` пишет класс и код и возвращает человека в приложение с
  `oauth_failed`. Куда вернуть, известно и без БД: `/start` кладёт тот же подписанный state в cookie браузера
  `solecheck.google_return` (10 минут, `HttpOnly`, только для пути callback). Нет cookie — страница с ошибкой, `400`.

- Google OAuth client типа **Web application**; redirect URI —
  `https://solecheck[-preview].<subdomain>.workers.dev/api/auth/callback/google`.
- Allowlist `redirect_uri` (`ALLOWED_APP_REDIRECTS`): `solecheck://auth` (Android-сборка) и
  `exp://…/--/auth` (Expo Go). Схему `exp://` может перехватить другое приложение, поэтому код
  бесполезен без `code_verifier`, который не покидает приложение (PKCE).
- Привязка аккаунтов: если пользователь с этим email уже есть (пароль), Google-аккаунт
  привязывается только при `email_verified = true` от Google (`accountLinking.trustedProviders`).

### 10.4 Роли и авторизация по строкам

- Роли: `customer` (по умолчанию) и `admin`. Первого админа назначает скрипт
  `pnpm admin:grant <email>` с владельческим `DATABASE_URL` (только у автора). Далее роли меняет
  админ в приложении. Свою роль изменить нельзя (`409 own_role`, design AD6), поэтому последний
  админ не может остаться без замены. Роль читается из БД на каждом запросе, не из токена.
  Смена роли и удаление аккаунта (§ 10.5) идут по одному под общей advisory-блокировкой
  (`server/auth/admins.ts`). Смена роли блокирует обе строки (`FOR NO KEY UPDATE`, по порядку id) и под блокировкой ещё раз проверяет
  роль того, кто меняет: из двух админов, одновременно понижающих друг друга, один получает `403`. После
  смены устройства получают событие `badges`: `adminQueues = null` закрывает админку в открытом приложении.
- **Основная защита — сервисный слой.** `server/auth/policies.ts`: deny-by-default матрица
  `action × role × relation` (`owner`, `participant`, `buyer`, `seller`). Каждая функция сервиса
  получает `AuthContext` и **фильтрует по владельцу в самом запросе**
  (`WHERE id = $1 AND seller_id = $actor`), а не «прочитал, потом проверил». Чужой ресурс и
  несуществующий отвечают одинаково **404** (нет оракула существования).
- **IDOR-тесты:** `test/integration/idor.integration.test.ts` берёт из `api.yaml` все операции с параметром в пути:
  посторонний, гость и те, кто ресурс знает, но права не имеет, получают 404/403/401 и ничего не меняют, а
  владелец тем же запросом получает успех. Операция без случая роняет тест.
- **RLS — вторая линия** (паттерн «Здравки», проверен там на Hyperdrive): runtime-роль
  `solecheck_app` (`LOGIN NOBYPASSRLS`, только DML), каждая транзакция запроса начинается с
  `set_config('app.user_id', …, true)` и `set_config('app.role', …, true)`; системные задачи —
  `app.actor = 'system'`. ENABLE + FORCE RLS на: `listings`, `listing_photos`, `ai_checks`,
  `orders`, `order_items`, `payments`, `conversations`, `messages`, `message_reports`,
  `push_tokens`, `ledger_*`, `payout_*`, `idempotency_keys`, `audit_log`, а также (0020) `auth_*` и `stripe_events`
  — только для системы. `products` и `users`
  — политики проще (чтение всем / себе+админу). Обоснование: в маркетплейсе самые ценные утечки —
  чужие переписки, адреса и телефоны получателей, IBAN; одна забытая проверка в сервисе не должна
  их раскрыть. RLS защищает от ошибок кода, не от скомпрометированного Worker'а.
  Политика говорит, чья это строка, а триггеры 0022 — какие её колонки может менять владелец или админ (§ 5.1, § 5.4).
  `rls-matrix.integration.test.ts` берёт таблицы, политики и колонки `users` и `listings` из каталога БД: новая таблица без
  RLS или без своей строки в тесте его роняет.

### 10.5 Удаление аккаунта (D2-14)

- `DELETE /me` в U10 «Smazat účet». Повторное подтверждение: аккаунт с паролем передаёт `password`;
  аккаунт только с Google — сессия должна быть создана не более 10 минут назад (по `auth_sessions.created_at`),
  иначе `403 reauth_required`, и приложение заново проводит Google-вход с `reauth_user_id` в
  `/auth/google/start`. Такой вход только подтверждает этого пользователя: id хранится в OAuth-state на сервере, и
  `user.validateUserInfo` в Better Auth (`google-confirmation.ts`) пропускает лишь вход уже привязанным
  Google-аккаунтом этого пользователя. Проверка идёт до любой записи, поэтому при выборе другого аккаунта не
  появляется ни пользователь, ни привязка, ни сессия; приложение получает `?error=other_account`. Аккаунт с паролем и Google подтверждается паролем.
- Пароль вошедшего пользователя проверяется не больше 5 раз за 15 минут (`429`, `Retry-After`), вместе для
  удаления и для смены пароля: украденная сессия не должна его подбирать. Счётчик — строки
  `password-attempt:{userId}` в `auth_verifications`; верный пароль его обнуляет.
- Запрещено (`409`): есть заказы покупателя или продавца не в конечном статусе (`open_orders`),
  ненулевой любой счёт кошелька или открытая заявка на вывод (`wallet_not_empty`); единственный
  администратор (`last_admin`; до решения заказчика, снимается удалением одной функции).
  Неоплаченный заказ тоже не в конечном статусе: пока его платёж не отменён, деньги ещё могут прийти.
- Анонимизация в одной транзакции: `email = deleted+{id}@invalid`, `name = 'Smazaný uživatel'`,
  `phone = NULL`, `image_url = NULL`, `deleted_at = now()`; удаляются `auth_sessions`,
  `auth_accounts`, `push_tokens`, `payout_details`; активные и проверяемые объявления → `withdrawn`,
  черновики удаляются (фото из R2 — сразу после коммита, что не удалилось — суточный Cron); черновик, о котором
  есть переписка или старый заказ, остаётся как `withdrawn`. Удаляются и коды из писем. Заказы, проводки, сообщения в конверсациях остаются
  (собеседник видит «Smazaný uživatel»): это нужно для учёта и для второй стороны переписки.
- Все WS устройства закрываются (`UserHub.disconnectAll`). Запись в `audit_log` (`user.delete`) без PII. Сбой R2,
  KV или WS после коммита удаление не отменяет.
- Гонки. Удаление блокирует объявления продавца (по id), затем администраторов, затем строку пользователя
  (`FOR UPDATE`), затем счета. Порядок «объявления → пользователь» такой же, как у оформления заказа:
  внешний ключ заказа блокирует строку продавца, когда его объявление уже заблокировано. Триггер
  `app.live_user_guard` (миграция 0019) при вставке сессии, способа входа, push-токена, реквизитов, ключа
  идемпотентности, платежа, конверсации, сообщения, жалобы и объявления, а также при возврате объявления
  в `draft`/`checking`/`active` берёт на той же строке `FOR KEY SHARE` и отказывает кодом `SC401`, если аккаунт
  удалён. Поэтому удаление либо видит чужую запись, либо запись не появляется, а запрос получает `401`.
- Тот же e-mail или Google-аккаунт может зарегистрироваться снова: это новый пользователь без прежних данных.

---

## 11. Чат

### 11.1 Решение: Durable Object на пользователя

| Вариант | Плюсы | Минусы |
|---|---|---|
| DO на конверсацию | естественная комната, typing | приложению нужен сокет на каждую открытую конверсацию + отдельный канал для списка и бейджей |
| **DO на пользователя (`UserHub`)** | одно WS-соединение на устройство для всего: сообщения, бейджи, статус AI-проверки, заказы | отправка = 2 RPC (себе и собеседнику) |

Выбран `UserHub`: идентификатор `idFromName(userId)`, WebSocket Hibernation API
(`ctx.acceptWebSocket`, теги = `deviceId`), без постоянного хранилища кроме набора использованных
nonce тикетов. Postgres — единственный источник истины; DO только доставляет.

### 11.2 Поток

```mermaid
sequenceDiagram
  participant A as App покупателя
  participant W as Worker
  participant P as Postgres
  participant H1 as UserHub покупателя
  participant H2 as UserHub продавца
  participant N as Queue notifications
  A->>W: POST /conversations/{id}/messages {clientMessageId, body}
  W->>P: участник? INSERT messages ON CONFLICT (sender_id, client_message_id) DO NOTHING; last_message_at
  W-->>A: 201 Message
  W->>H2: RPC deliver(message.created)
  W->>H1: RPC deliver(message.created) (другие устройства отправителя)
  H2-->>W: delivered = число активных сокетов
  alt у продавца 0 сокетов
    W->>N: push «Nová zpráva od {name}» / «{name} poslal(a) fotku» (без текста сообщения)
  end
```

- **Аутентификация WS:** `POST /api/v1/realtime/ticket` (Bearer) → тикет = HMAC-подписанный
  `{userId, sessionId, sessionExpiresAt, deviceId, nonce, issuedAt, expiresAt = issuedAt + 60 s}`. Сессия проверяется
  ещё раз после чтения тела, прямо перед выдачей, а `issuedAt` берётся до этой проверки: если сброс пароля или выход
  случился, пока тело шло, тикета либо не будет, либо `UserHub` его отклонит. Подключение `GET /api/v1/realtime?ticket=…`
  (Upgrade). Worker проверяет подпись и срок и передаёт запрос в `UserHub(userId)`, который
  отклоняет повторный nonce (атомарно, DO однопоточен). Токен сессии в URL не попадает.
- **Сессия отозвана:** при выходе (`POST /auth/logout`) Worker вызывает
  `UserHub.disconnectSession(sessionId)`: закрываются сокеты этой сессии, а её ещё не использованные
  тикеты больше не принимаются. Смена и сброс пароля — `disconnectAll()`. Отметки об отзыве, как и
  использованные nonce, лежат в `ctx.storage`, пока не истекут все выданные до них тикеты; их убирает
  alarm.
- **Срок сокета:** до конца сессии из тикета, но не дольше 24 часов (`MAX_SOCKET_AGE_MS`; сессия продлевается при каждом
  использовании, поэтому на деле решает второе). Срок лежит в attachment; `UserHub` проверяет его перед каждой
  доставкой и закрывает сокет с кодом 4401, ничего в него не отправив, и не считает устройство доставленным. Ради этого DO
  не будится: молчащий сокет без событий может прожить дольше, но узнать через него нечего. Приложение сразу берёт новый
  тикет и догружает пропущенное; из аккаунта оно выходит, только если сессии действительно нет (`401` на запрос тикета).
- **Пропущенные события:** WS — только подсказка. После переподключения приложение делает
  `GET /conversations` и `GET /conversations/{id}/messages?after=<последний id>`.
- **Фото в чате:** `POST /conversations/{id}/images` (загрузка через Worker, § 12) → `imageKey`,
  затем отправка сообщения с `imageKey`. Чтение фото — только участникам и админу при жалобе.
- **Прочтение:** `POST /conversations/{id}/read {lastMessageId}` ставит `read_at` у входящих и
  `*_last_read_at` в конверсации; собеседник получает `message.read`.
- **Жалобы (D2-13):** `POST /messages/{id}/report` (только получатель) → `messages.reported = true`,
  `message_reports`; отправитель о жалобе не узнаёт. Админ в очереди (AD3/AD4) видит сообщение и
  до 5 сообщений до и 5 после **только из этой конверсации**, и решает: «Vyřešeno» (`resolve`) или
  «Skrýt zprávu» (`hide_message`: у обоих участников текст и фото заменяются на «Zpráva byla skryta
  moderátorem», `hidden_at`, WS `message.hidden`). Блокировок пользователей и объявлений нет.
- **Не делаем (D2-12):** «online», «píše…», избранное, рейтинг продавца. Галочки ✓/✓✓ — делаем
  (`read_at`).
- **Push при офлайне:** Android — Expo Push → FCM; iOS (Expo Go) — без remote push, бейдж
  непрочитанных из `GET /me/badges` при открытии приложения и по WS.
- **Анти-спам:** `RL_MSG` 30 сообщений/мин на пользователя, тело ≤ 2000 символов, фото ≤ 2 MiB.

### 11.3 Протокол WebSocket (`packages/contracts/realtime.ts`)

Все кадры — JSON `{ "type": string, "id"?: string, "data": object }`. Сервер → клиент:

| type | data | Когда |
|---|---|---|
| `hello` | `{ serverTime, heartbeatSec: 30 }` | сразу после подключения |
| `message.created` | `Message` (как в REST) + `conversationId` | новое сообщение в любой конверсации пользователя |
| `message.read` | `{ conversationId, readerId, lastMessageId, readAt }` | собеседник прочитал |
| `message.hidden` | `{ conversationId, messageId }` | админ скрыл по жалобе |
| `conversation.updated` | `{ conversationId, listingStatus }` | объявление продано / снято |
| `ai_check.updated` | `{ listingId, aiCheckId, status }` | изменился статус AI-проверки своего объявления |
| `order.updated` | `{ orderId, status, paymentStatus }` | изменился заказ (покупатель или продавец) |
| `payout.updated` | `{ payoutId, status }` | своя заявка на вывод создана или решена |
| `badges` | `Badges` (как `GET /me/badges`) | изменились счётчики |
| `pong` | `{}` | ответ на `ping` |
| `error` | `{ code, message }` | ошибка кадра клиента |

Клиент → сервер (отправка сообщений и прочтение — только по REST; typing/presence нет, D2-12):

| type | data | Правила |
|---|---|---|
| `ping` | `{}` | каждые 30 с; сервер использует `setWebSocketAutoResponse`, DO не будится |

Переподключение клиента: экспоненциальная задержка 1 → 30 с с джиттером; при возврате приложения
в foreground — сразу. Закрытие с кодом 4401 (`session_revoked`, `ticket_needed`) → новый тикет.

---

## 12. Фото

- **Загрузка через Worker** (как ADR-0007 «Здравки»): `PUT` с телом-изображением, R2-биндинг,
  без presigned URL и S3-ключей, без CORS.
- **На устройстве:** `expo-image-picker` / `expo-camera` → `expo-image-manipulator`: длинная
  сторона 1600 px, JPEG 0.8, и превью 480 px. Перекодирование удаляет EXIF (включая GPS).
  Оба варианта уходят в одном multipart-запросе (`full`, `thumb`).
- **На сервере:** `Content-Length` ≤ 2 MiB на часть (общий лимит запроса 5 MiB), тип только
  `image/jpeg` (фото моделей тоже: приложение само переводит их в JPEG), проверка magic bytes
  первого чанка, SHA-256 при потоковой записи, ширина/высота из заголовка JPEG: длинная сторона
  ≤ 1600 px, у превью ≤ 480 px (CHECK 4096 в БД — только страховка).
  Сервер **не доверяет** EXIF-очистке клиента: при наличии сегмента APP1 (EXIF) в JPEG он
  вырезается потоково до записи в R2 (простая операция над маркерами JPEG, без декодирования).
- **Для AI:** консьюмер отправляет модели тот же вариант 1600 px, отдельного уменьшенного нет. Цену и
  время проверки поэтому нужно перемерить в S2 на фото этого размера.
- **Ключи:** `listings/{listingId}/{photoId}.jpg` и `…_t.jpg`; `chat/{conversationId}/{uuid}.jpg`;
  `products/{productId}/{uuid}.jpg`. UUID, никаких имён.
- **Выдача:** `GET /api/v1/media/{key}`. Для `listings/*` — видимость объявления из KV
  (`lv:{listingId}` → `public|private`, TTL 300 с, сбрасывается при смене статуса); публичные
  отдаются с `Cache-Control: public, max-age=31536000, immutable` (ключи неизменяемы),
  приватные — владельцу/админу с `private, no-store`. Для `chat/*` — проверка участия (или
  админ с жалобой). `products/*` — публично. Кэш Cloudflare на `workers.dev` не работает, поэтому
  кэширование ложится на `expo-image` (диск) и неизменяемые ключи.
- **Чистка:** Cron раз в сутки удаляет объекты R2 без строки в БД старше 24 ч (брошенные загрузки, неотправленные
  фото чата) и фото удалённых черновиков (`server/jobs/orphaned-media.ts`). Удаление необратимо, поэтому:
  - удаляются только ключи вида, описанного выше; остальные объекты не трогаются, их число пишется в лог;
  - ключ ищется во всех колонках, где он может быть (`listing_photos.url`, `thumb_url`, `products.image_url`,
    `messages.image_url`), и ещё раз непосредственно перед удалением. **Новая колонка с ключом R2 должна попасть в
    `findOrphans`**;
  - ошибка БД или KV — не удаляется ничего; запрос без прав системы не называет брошенным ни один ключ;
  - за ночь не больше 1 000 объектов: если их больше, пишется ошибка `orphaned_media_limit`, остальное ждёт следующей
    ночи (например, бакет подключён к БД другого окружения);
  - за запуск до 5 страниц по 1 000 объектов и до 30 с; место остановки — в KV (`job:orphaned-media`).
- **Чистка строк** (`server/jobs/expired-rows.ts`), тоже раз в ночь и пачками по 1 000: `idempotency_keys` старше
  24 ч, `stripe_events` старше 90 дней, `auth_verifications` через сутки после истечения (чтобы старый код из письма
  ещё отличался от неверного), истёкшие `auth_sessions`. У каждой таблицы своя задача и отметка ночи в KV
  (`job:nightly:{таблица}`); отметка может потеряться, повторный и одновременный запуск безвредны.

---

## 13. Нефункциональные требования (утверждено, D2-16)

### 13.1 Предпосылки

MVP для чешского рынка, портфолио-проект. Ожидаемая нагрузка первого года: до **5 000**
зарегистрированных, до **1 000 DAU**, пик вечером ×3 от среднего, до **3 000** активных объявлений,
до **300** новых объявлений и AI-проверок в день, до **100** заказов в день.

### 13.2 Цели

| Показатель | Цель |
|---|---|
| Устойчивая нагрузка API | **50 RPS** 10 минут без деградации (≈ 10× пиковой ожидаемой) |
| Всплеск | 150 RPS 1 минуту, ошибки < 1 % |
| Ошибки 5xx | < 0,5 % при целевой нагрузке |
| `GET /listings` (каталог с фильтрами) | p95 ≤ 300 мс, p99 ≤ 600 мс (тёплая БД) |
| `GET /listings/{id}` | p95 ≤ 200 мс, p99 ≤ 400 мс |
| `POST /conversations/{id}/messages` | p95 ≤ 300 мс, p99 ≤ 600 мс |
| Доставка сообщения онлайн-собеседнику (запрос → кадр WS) | p95 ≤ 1 с |
| `POST /checkout` (включая Stripe) | p95 ≤ 1,2 с, p99 ≤ 2,5 с |
| Вебхук Stripe | p95 ≤ 500 мс |
| AI-проверка (submit → результат) | p95 ≤ 60 с, p99 ≤ 3 мин (с ретраями) |
| Загрузка фото (2 MiB) | p95 ≤ 1,5 с серверного времени |
| Одновременные WS-соединения | **2 000** (DO на пользователя масштабируется горизонтально; лимит — тест) |
| Холодная БД (Neon scale-to-zero) | первый запрос ≤ 1,5 с, считается отдельно |
| CPU Worker'а | p95 ≤ 50 мс на чтение, ≤ 150 мс на запись (хэш пароля отдельно ≤ 200 мс) |
| Приложение: холодный старт (Android release, Pixel 6a класс) | ≤ 3 с медиана |
| Прокрутка каталога (FlashList) | 60 fps, < 5 % пропущенных кадров |
| Размер JS-бандла | ≤ 6 MiB |

Нагрузочный тест (k6, на `solecheck-preview`, M8): 70 % чтения каталога/деталей, 15 % чат
(включая 500 WS-соединений), 10 % «мои» эндпоинты, 5 % checkout с тестовыми картами Stripe
(без подтверждения — только создание PI, отменяется), AI — 20 проверок за 10 минут
(ограничено стоимостью).

### 13.3 Ограничение частоты (Workers Rate Limiting bindings)

| Биндинг | Лимит | Ключ |
|---|---|---|
| `RL_AUTH` | 10 / 60 с | сеть IP (вход, регистрация, коды, exchange) |
| `RL_API` | 300 / 60 с | пользователь или сеть IP (все остальные) |
| `RL_UPLOAD` | 30 / 60 с | пользователь |
| `RL_MSG` | 30 / 60 с | пользователь |
| `RL_CHECKOUT` | 10 / 60 с | пользователь |
| `RL_AI_SUBMIT` | 20 / 3600 с | пользователь (стоимость AI); плюс дневной глобальный лимит `AI_DAILY_CAP` (500) через счётчик в БД |

Сеть IP — это адрес IPv4 или /64 у IPv6: клиент обычно получает её целиком и может менять адрес на каждый запрос. IPv4,
записанный как IPv6 (`::ffff:192.0.2.1`), считается как IPv4 (`networkOf`).

Отдельно в БД: письма с кодом и неверные пароли на адрес почты (§ 10.2) и 5 проверок пароля вошедшего пользователя за
15 минут (§ 10.5). `Retry-After` там — время до первой свободной попытки.

Лимит есть у каждого маршрута; таблица «операция → лимит» — в `route-guards.integration.test.ts`, который берёт
операции из `api.yaml` и падает на новой без лимита. По IP считаются гости каталога и медиа, `/config`, `/catalog/facets`,
два внутренних шага Google-входа (`callback`, `complete`); они идут в `RL_API`, чтобы один вход не
тратил `RL_AUTH` четыре раза. Без лимита только `/health` (не ходит в БД) и вебхук Stripe (до проверки подписи ничего
не делает, а отклонённое событие всё равно придёт снова). Лимит пользователя стоит после проверки сессии: запрос без
токена или с поддельной подписью получает `401` без обращения к БД. Открытие WebSocket считается так же, на пользователя
из тикета с проверенной подписью: за одним адресом мобильной сети сидит много людей.

Ответ — `429` с `Retry-After`. Биндинги приблизительные и локальные для PoP; для денежных
операций защита — в БД (идемпотентность), не в лимитах.

### 13.4 CORS, заголовки, тело запроса

- API предназначен только для нативного приложения: **CORS не включается** (нет
  `Access-Control-Allow-Origin`), браузерные кросс-доменные вызовы не работают.
  Исключение — нет (виджеты пунктов выдачи работают в WebView с доменов перевозчиков и наш API не
  вызывают; результат передаётся через `postMessage` в приложение).
- Заголовки: `Cache-Control: no-store` для всех `/api/v1` кроме публичных медиа и каталога
  (`private, max-age=0`), `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`. Любая ошибка (≥ 400) —
  `no-store`, в том числе у каталога и медиа.
- Неизвестный путь и неизвестный метод известного пути — одинаковый `404 not_found` (не 405), `OPTIONS` тоже.
- JSON ≤ 64 KiB, событие Stripe ≤ 256 KiB, фото — § 12.

### 13.5 Логирование и наблюдаемость

- Workers Logs (как «Здравка»), одна структурированная JSON-строка на запрос: `requestId`, route
  (шаблон, не URL с ID), status, duration, cpuTime, `userId` (UUID псевдонимен), роль.
- **Никогда:** email, телефоны, имена, адреса, IBAN, тексты сообщений, токены, коды, тикеты,
  `client_secret` Stripe, тела запросов, сырые IP (только солёный хэш `LOG_HASH_SALT`).
  Логгер принимает только whitelisted поля (`server/security/log.ts`), тест проверяет редактирование.
- У ошибок пишутся класс и коды по цепочке `cause` (`errorCode`, напр. `FAILED_TO_GET_SESSION<P2028`),
  без текста сообщения (`server/security/error-code.ts`).
- Вне `fetch` исключение пишет целиком сам Cloudflare, поэтому из обработчиков очередей и Cron ничего не выходит:
  `queue_failed` (вся пачка повторяется через 60 с, уже подтверждённые сообщения не трогаются) и `cron_failed`. У ошибки
  конфигурации код — имя настройки.
- Свою строку на вызов Cloudflare не пишет (`invocation_logs: false`); если её включат, строка запроса с `ticket`, `state` и
  `code` из URL вырезается (`redact_query_string: true`). Preview наследует обе настройки. `wrangler tail` ими не проверен.
- Метрики из логов: длительность и исход AI-проверок, доля `needs_review`, ошибки вебхуков,
  число WS-соединений (DO логирует connect/disconnect без PII), ошибки push-квитанций.
- Ночной Cron пишет итог сверки кошелька (§ 8.1): `ledger_reconciled` или `ledger_mismatch` с числом.

---

## 14. Окружения и конфигурация

| Окружение | API | БД | Мобильное приложение |
|---|---|---|---|
| **local** | `wrangler dev` на `0.0.0.0:8787`; Queues, DO, KV, R2 эмулируются Miniflare; Workers AI — удалённо (`remote: true` для биндинга AI, нужен вход в wrangler) или мок `AI_MODE=mock` | Docker Postgres 18 (`docker-compose.yml`) через `localConnectionString` Hyperdrive | Expo Go (iOS и Android) и Android dev-сборка, `EXPO_PUBLIC_API_BASE_URL` = LAN IP Mac |
| **preview / dev** | Worker `solecheck-preview` (`wrangler deploy --env preview`) | Neon project `solecheck`, ветка `dev`, Hyperdrive `solecheck-preview` | EAS профиль `preview` (APK), iOS — Expo Go с dev-сервером |
| **prod** | Worker `solecheck` | Neon ветка `prod`, Hyperdrive `solecheck` | EAS профили `apk` / `production`; iOS — Expo Go |

Stripe: test mode во всех окружениях; локально вебхуки через `stripe listen --forward-to
localhost:8787/api/v1/webhooks/stripe`. Миграции применяются к Neon только из CI после merge в
`main` (как в «Здравке»), никогда из рабочей сессии.

### 14.1 Переменные, биндинги, секреты

| Имя | Где задаётся | Секрет | Назначение |
|---|---|---|---|
| `HYPERDRIVE` | `wrangler.jsonc` (id на окружение) | id нет; строка подключения внутри Hyperdrive — **да** | Postgres как `solecheck_app` |
| `MEDIA` | `wrangler.jsonc` R2 (`solecheck-media`, `solecheck-media-preview`, EU) | нет | фото |
| `CACHE` | `wrangler.jsonc` KV | нет | фасеты, видимость фото |
| `AI` | `wrangler.jsonc` `ai` binding | нет | Workers AI |
| `AI_CHECKS_QUEUE`, `NOTIFY_QUEUE` | `wrangler.jsonc` queues producers/consumers (`ai-checks[-preview]`, `notifications[-preview]`, DLQ) | нет | фоновые задачи |
| `USER_HUB` | `wrangler.jsonc` durable_objects + migrations (`new_sqlite_classes`) | нет | чат |
| `RL_*` | `wrangler.jsonc` ratelimits (namespace_id из свободного диапазона аккаунта, напр. 4001–4020) | нет | лимиты |
| `APP_ENV` | vars | нет | `development` / `preview` / `production` |
| `PUBLIC_API_URL`, `BETTER_AUTH_URL` | vars | нет | базовые URL |
| `ALLOWED_APP_REDIRECTS` | vars | нет | allowlist deep link для Google-флоу |
| `AI_MODEL_ID`, `AI_PROMPT_VERSION`, `AI_REVIEW_THRESHOLD_PCT`, `AI_DAILY_CAP`, `AI_MODE` | vars | нет | AI (§ 9) |
| `SHIPPING_FEE_CZK` (100), `RESERVATION_MINUTES` (20), `PLATFORM_FEE_BPS` (0), `WALLET_HOLD_DAYS` (0), `AUTO_DELIVERY_DAYS` (14), `PAYOUT_MIN_CZK` (200) | vars | нет | бизнес-конфиг |
| `EMAIL_FROM`, `EMAIL_MODE` (`resend` / `log-redacted` для local) | vars | нет | почта |
| `BETTER_AUTH_SECRET` | `wrangler secret put` / `.dev.vars` | **да** | подпись Better Auth, OAuth state |
| `REALTIME_TICKET_SECRET` | `wrangler secret put` / `.dev.vars` | **да** | HMAC тикетов WS |
| `GOOGLE_CLIENT_ID` | vars | нет | Google OAuth |
| `GOOGLE_CLIENT_SECRET` | `wrangler secret put` | **да** | Google OAuth |
| `STRIPE_SECRET_KEY` | `wrangler secret put` (`sk_test_…`) | **да** | Stripe API |
| `STRIPE_WEBHOOK_SECRET` | `wrangler secret put` | **да** | подпись вебхука |
| `RESEND_API_KEY` | `wrangler secret put` | **да** | почта |
| `EXPO_ACCESS_TOKEN` | `wrangler secret put`; не в `secrets.required`: без него push выключены | **да** | Expo Push (enhanced security) |
| `PAYOUT_DETAILS_KEY` | `wrangler secret put` (32 байта base64) | **да** | шифрование IBAN |
| `LOG_HASH_SALT` | `wrangler secret put` | **да** | хэш IP в логах |
| `DATABASE_URL` | `.env` (local), GitHub secret на окружение | **да** | владелец, только Prisma Migrate / seed / admin-grant |
| `SHADOW_DATABASE_URL` | `.env` (local) | нет (Docker) | shadow DB Prisma |
| `CLOUDFLARE_API_TOKEN` | GitHub secret | **да** | деплой из CI |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub variable | нет | деплой |
| `EXPO_TOKEN` | GitHub secret (опц.) | **да** | EAS из CI |
| `EXPO_PUBLIC_API_BASE_URL` | `eas.json` env / `apps/mobile/.env` | нет | адрес API |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `eas.json` env / `apps/mobile/.env` (`pk_test_…`) | нет (публичный) | PaymentSheet |
| `EXPO_PUBLIC_PACKETA_API_KEY` | `eas.json` env | нет (ключ виджета публичный) | виджет Zásilkovny |
| `GOOGLE_SERVICES_JSON` | EAS environment variable (file) | как секрет | FCM для Android |
| FCM V1 service account | EAS credentials | **да** | Expo Push → FCM |
| Android keystore | EAS managed credentials | **да** | подпись APK |

`.dev.vars.example` и `.env.example` содержат только имена. В CI — gitleaks и проверка бандла на
секреты (`check:bundle-secrets`, как в «Здравке»). Секреты Stripe/Google/Resend выдаёт и вводит
**автор**, агенты их не видят.

### 14.2 Бюджет тарифов (в месяц)

| Ресурс | Включено | Ожидание | Риск |
|---|---|---|---|
| Workers запросы / CPU | 10 M / 30 M CPU-ms (Paid, общий с «Здравкой») | < 1 M | низкий |
| Durable Objects | Paid: включённые запросы и duration; Hibernation не тарифицирует простой | < 2 M запросов | низкий |
| Queues | 1 M операций (Paid) | < 50 k | низкий |
| Workers AI | 10 000 нейронов/день бесплатно, далее $0.011 / 1 000 нейронов | Mistral Small 3.1, 232 нейрона на проверку (S2): бесплатно ≈ 43 проверки/день; при ≈ 300 проверок/день ≈ 70k нейронов ≈ $0.66/день сверх квоты ≈ **$20/мес**; потолок `AI_DAILY_CAP` 500 → ≤ 116k нейронов ≈ $1.17/день ≈ **$35/мес** (без ретраев; худший случай ретраев — § 9.2) | **средний**: `AI_DAILY_CAP`, метрика `ai_calls`, коллаж (95 нейронов) как запасной путь |
| KV | 10 M чтений (Paid) | < 1 M | низкий |
| R2 | 10 GB, 1 M класс A, 10 M класс B | 3 000 объявлений × 6 × 2 вариант × ≈ 400 KB ≈ 15 GB к концу года | средний: превью и чистка |
| Neon | Free: 0,5–1 GB, CU-часы на проект | < 300 MB | средний: CU-часы в нагрузочном тесте |
| Cron Triggers | 5 на аккаунт, общий с «Здравкой» (у неё 1) | 2 (prod и preview) | низкий |
| Expo Push / FCM | бесплатно | — | — |
| Stripe | test mode бесплатно | — | — |
| EAS Build | 15 Android-сборок в месяц (Free) | 4–8 | средний |

---

## 15. Тестовая стратегия (кратко; детали в plan.md)

- **Unit (Vitest, Node):** `packages/domain` (размеры, автоматы, AI-правила, IBAN, деньги, ledger
  инварианты — property-based с `fast-check`), `packages/contracts`.
- **API в workerd** (`@cloudflare/vitest-plugin`): маршруты, политики, Queue-консьюмеры (мок AI),
  DO `UserHub` (WS), вебхук Stripe (подписанные фикстуры).
- **Интеграция с Postgres** (Docker, роль `solecheck_app`): RLS-изоляция, IDOR-матрица, гонки
  checkout (параллельные покупки одной пары → ровно одна успешная), двойные вебхуки, двойные
  заявки на вывод.
- **Contract-тест:** все маршруты Hono перечислены в `docs/api.yaml` и наоборот; ответы
  проходят валидацию по схемам OpenAPI (`@seriousme/openapi-schema-validator` или аналог).
- **Мобильное:** jest-expo + Testing Library для фич; ручной чек-лист в Expo Go на iPhone и на
  Android APK по каждому блоку.
- **Нагрузка:** k6 (§ 13.2) в M8.

---

## 16. Ключевые потоки (сводка)

1. **Продажа:** выбор модели (черновик создан) → размер, состояние, цена → 6 фото (загрузка каждого
   сразу) → «Odeslat ke kontrole» → P5 (WS `ai_check.updated` или опрос каждые 5 с) → результат:
   «Inzerát je zveřejněn», «Čeká na ruční kontrolu» или «Inzerát neprošel kontrolou» (+ důvod).
2. **Покупка:** каталог → деталь → «Přidat do košíku» (локально) → таб Košík (группы по продавцам,
   «Doprava N × 100 Kč») → один перевозчик и пункт выдачи → контакт → `POST /checkout` →
   PaymentSheet → опрос `GET /payments/{id}` → «Zaplaceno. Děkujeme!» с номерами заказов.
3. **Исполнение:** продавец получает push «Prodáno» → «Prodeje» → «Označit jako odeslané»
   (+ необязательный номер) → покупатель «Potvrdit převzetí» (или авто
   через 14 дней) → деньги в `available` → «Vybrat peníze» (≥ 200 Kč).
4. **Чат:** деталь → «Napsat prodejci» (`POST /conversations` get-or-create) → сообщения.

---

## 17. ADR (кратко)

**ADR-01. Монорепозиторий pnpm, а не отдельные репозитории.** Общие zod-контракты и доменная
логика между приложением и Worker'ом; один CI. Альтернативы: два репо (дублирование типов),
Nx/Turborepo (лишний инструмент для двух приложений). Взято из «Здравки».

**ADR-02. Expo SDK 58, Expo Router, только модули Expo Go.** iOS работает только в Expo Go (нет
Apple-аккаунта), поэтому нативный код и модули вне Expo Go запрещены; проверка
`check:expo-go` в CI. Версия SDK = версия Expo Go в App Store. Альтернатива — bare RN: невозможна
без Apple-аккаунта.

**ADR-03. Один Worker на Hono со всеми обработчиками.** Общий код, один деплой, одинаковые
биндинги для API, Queue, Cron и DO. Альтернатива — отдельные Worker'ы для консьюмеров и DO: больше
конфигурации без выгоды при нашем объёме; разделить можно позже без изменения кода сервисов.

**ADR-04. Hyperdrive + Prisma 7 (`adapter-pg`), а не `@neondatabase/serverless`.**
Hyperdrive даёт пул соединений рядом с Worker'ом, обычный TCP-драйвер `pg`, интерактивные
транзакции (нужны для `FOR UPDATE`, RLS через `set_config(…, true)`, атомарных проводок).
Проверено в «Здравке» на том же аккаунте (M0 spike: ≈ 25 мс на round trip до Neon Frankfurt).
Кэш запросов Hyperdrive **выключен** (read-after-write для резервов и чата). Prisma 7 — как у
автора в «Здравке»: типизированные запросы, Prisma Migrate, ручной SQL для RLS и триггеров в
миграциях. Альтернативы: `@neondatabase/serverless` по HTTP (нет интерактивных транзакций в HTTP
режиме, WebSocket-режим требует клиент на запрос), Drizzle (легче по CPU холодного старта, но у
автора нет опыта RLS-паттерна на нём). Цена: холодный старт Prisma ≈ 100 мс CPU (замер
«Здравки»), приемлемо на Workers Paid.

**ADR-05. Better Auth (email+пароль с кодами, Google через серверный мост с PKCE), Resend.**
Библиотека, а не самописная авторизация; работает в Worker'е («Здравка», M0). Коды вместо ссылок
в письмах: не нужны deep link'и и домен для ссылок, удобнее на телефоне. Google — серверный
редирект, потому что `expo-auth-session` для Google в Expo Go не работает. Альтернативы: Clerk /
Auth0 (внешний вендор, SDK вне Expo Go), Neon Auth (не поддерживает наш Expo-сценарий).

**ADR-06. Авторизация в сервисе + RLS второй линией.** См. § 10.4. Альтернатива «только сервис»
проще, но одна ошибка раскрывает переписку и адреса.

**ADR-07. Durable Object на пользователя, REST для отправки.** См. § 11.1. Отправка по REST даёт
идемпотентность, единый путь проверки прав, ретраи без особой логики на сокете.

**ADR-08. Workers AI `mistral-small-3.1-24b-instruct`, асинхронно через Queue** (пересмотрено
2026-12-21 по спайку S2, утверждено заказчиком в decisions.md «Модель AI-проверки»). Требование
decisions.md (Workers AI, Queue). Решение: 6 отдельных фото + `guided_json` в одном запросе,
`model_version` `ms31-p1`, таймаут 45 s. В S2 — 8–9 с и ≈ 232 нейрона (≈ $0.0026) на проверку, все
6 фото сопоставлены с подписями. Альтернативы: `llama-4-scout-17b-16e-instruct` (исходный выбор) —
**отклонена**: генерация 4–5 ток/с, 74 с в лучшем случае и 2 таймаута по ~122 с из 3 попыток,
теряет одно из 6 фото; коллаж 3×2 — дешевле (95 нейронов), но хуже читается этикетка и нужна
седьмая загрузка, остаётся запасным путём по стоимости; автоматическая вторая модель — нет, потому что
порог калибруется под одну модель, а сбой покрывает ручная проверка (`ai_failed`). Кандидат на
замену — `gemma-4-26b-a4b-it` после замера по методике S2. При смене модели или промпта меняется
`model_version`, старые проверки остаются как есть. Качество на реальных фото ещё не проверено.

**ADR-09. Stripe PaymentIntent + PaymentSheet, резерв 20 мин, вебхук как источник истины.**
Работает в Expo Go, только карта. Альтернатива Checkout Session во внешнем браузере — хуже UX и
возврат через deep link. Альтернатива GoPay — нет RN SDK и тестовой среды без договора.

**ADR-10. Внутренний кошелёк на двойной записи, ручные выплаты.** Требование decisions.md.
Альтернатива Stripe Connect (destination charges + payouts) юридически правильнее для маркетплейса,
но требует онбординга продавцов (KYC) и не соответствует решению «внутренние кошельки»;
модель ledger совместима с переходом на Connect позже (выплата станет `payout_paid` по вебхуку).

**ADR-11. Фото через Worker в приватный R2 (EU).** Нет S3-ключей, CORS и presigned URL; единая
проверка прав; R2 без исходящего трафика. Цена: каждый байт проходит через Worker (≈ 2 MiB, ок).

**ADR-12. Push: Expo Push → FCM только Android; iOS без remote push.** Ограничение decisions.md
(Expo Go, нет Apple-аккаунта). Компенсация на iOS: WS при открытом приложении и бейджи при
открытии.

---

## 18. Риски

| # | Риск | Вероятность / влияние | Меры |
|---|---|---|---|
| R1 | **Регуляторика:** площадка, которая принимает деньги покупателей и держит их на кошельках продавцов, в ЕС может требовать лицензии платёжного учреждения / e-money (PSD2). В test mode это неважно, при запуске с реальными деньгами — критично | средняя / высокая | Риск принят заказчиком (D2-2). Только test mode. Перед боевым запуском — юрист или переход выплат на Stripe Connect (ADR-10 совместим) |
| R2 | **Качество AI:** общая vision-LLM не умеет надёжно отличать качественные реплики; ложные «PRAVÉ» подрывают доверие | высокая / высокая | Консервативный промпт, порог 90 % + SKU-сверка + ручная проверка, формулировки «Ověřeno AI» / «AI odhad» + дисклеймер (D2-3), сбор статистики решений админа для калибровки порога |
| R3 | Модель Workers AI не принимает 6 изображений за раз, медленная или будет выведена из эксплуатации (у Workers AI есть даты депрекации моделей) | средняя / средняя | Спайк S2 выполнен: Scout отклонена, Mistral Small 3.1 укладывается в 8–9 с. Коллаж 3×2 как запасной путь, `AI_MODEL_ID` в конфиге, сбой → ручная проверка, кандидат на замену `gemma-4-26b-a4b-it` после замера (§ 9.1) |
| R4 | **Нет домена для писем:** без него подтверждение email работает только для адреса владельца Resend | высокая / высокая для запуска | Принято заказчиком (D2-1): в разработке — адрес владельца Resend, `EMAIL_MODE=log-redacted` и `dev:verify-email`; домен подключается перед релизом (задача M8.7) |
| R5 | Expo Go в App Store отстаёт по SDK или модуль (Stripe) в Expo Go другой версии | средняя / средняя | Держать SDK = версии Expo Go (как «Здравка»), `expo install --check` в CI, спайк S3 |
| R6 | Стоимость Workers AI и R2 при росте | низкая / средняя | `AI_DAILY_CAP`, `RL_AI_SUBMIT`, превью 480 px, чистка R2 |
| R7 | Гонки в checkout и двойная продажа | средняя / высокая | `FOR UPDATE` + условный UPDATE, переход `active → sold` один раз, авто-refund, интеграционные тесты на параллельность |
| R8 | Мошенничество продавцов (не отправил товар) | средняя / высокая | Деньги в `pending` до `delivered`; покупатель подтверждает получение, авто-подтверждение через 14 дней (D2-6); админ может отменить с возвратом до разблокировки (D2-8). Остаточный риск: покупатель не успел пожаловаться за 14 дней — споров в MVP нет |
| R9 | Без remote push на iOS продавцы на iPhone пропускают сообщения и продажи | высокая / средняя | Email-уведомление о продаже всем продавцам; бейджи; ограничение известно заказчику |
| R10 | Холодный старт Neon (scale-to-zero) ухудшает первую загрузку каталога | средняя / низкая | Метрика отдельно; при необходимости — Neon с отключённым suspend на prod (платно) |
| R11 | Packeta / PPL / Balíkovna виджеты в WebView: ключи, изменения API | средняя / низкая | D2-5: ручной ввод адреса пункта как запасной путь |
| R12 | Утечка PII в логах (адреса, телефоны, тексты) | средняя / высокая | Логгер с whitelist полей, тест редактирования, ревью безопасности M8 |

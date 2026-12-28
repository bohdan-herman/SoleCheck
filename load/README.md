# Нагрузочный тест (k6)

Сценарий `docs/architecture.md` § 13.2, задача M8.4. Файлы: `solecheck.js` — сценарий, `target.js` — куда его можно
направить (тест `target.test.ts` идёт в `pnpm test`).

**Ещё не запускался:** нужен деплой preview. Запускает оркестратор; отчёт — `docs/perf/m8-load.md`.

## Куда можно

Только `https://solecheck-preview.<subdomain>.workers.dev` или `http://localhost`. Любой другой адрес, в том числе prod,
отклоняется до первого запроса. Затем сценарий спрашивает сам Worker (`/health`, `/config`) и останавливается, если тот
отвечает `production` или Stripe не в тестовом режиме. Редиректы не выполняются.

Preview работает на ветке Neon `dev`: тест оставит там сообщения, отменённые заказы и черновики.

## Что подготовить

1. **k6** (`brew install k6`), не входит в зависимости репозитория.
2. **Аккаунты** — файл `load/users.json` (в `.gitignore`): `[{ "email": "…", "password": "…" }]`. Только созданные для
   этого теста, на `example.test`, с подтверждённым e-mail, роль `customer`.
   Не регистрировать их через API preview: он отправляет настоящие письма через Resend.
3. У каждого аккаунта — хотя бы одно **активное объявление**, лучше 5 и больше: checkout резервирует пару, и при малом
   числе пар тест измерит ответы `409`.
4. Только для `AI=1`: одно фото в двух вариантах, как их отправляет приложение (`full` ≤ 2 MiB и ≤ 1600 px, `thumb`
   ≤ 300 KiB и ≤ 480 px).

Готового скрипта для пунктов 2–3 нет: `pnpm db:seed` создаёт пользователей без пароля.

Сколько аккаунтов нужно, следует из лимитов § 13.3; если их меньше, тест не начнётся:

| `PROFILE` | Что | Аккаунтов |
|---|---|---|
| `smoke` (по умолчанию) | 2 RPS, 30 с, 10 WebSocket: работает ли сам сценарий | 2 |
| `steady` | 50 RPS, 10 мин, 500 WebSocket | 34 |
| `burst` | 150 RPS, 1 мин | 68 |
| `sockets` | только WebSocket и 5 сообщений в секунду, 5 мин; `SOCKETS=2000` | 134 |

## Запуск

```
k6 run -e BASE_URL=https://solecheck-preview.<subdomain>.workers.dev load/solecheck.js
k6 run -e BASE_URL=… -e PROFILE=steady load/solecheck.js
k6 run -e BASE_URL=… -e PROFILE=steady -e AI=1 -e PHOTO_FULL=photos/full.jpg -e PHOTO_THUMB=photos/thumb.jpg load/solecheck.js
k6 run -e BASE_URL=… -e PROFILE=burst load/solecheck.js
k6 run -e BASE_URL=… -e PROFILE=sockets -e SOCKETS=2000 load/solecheck.js
```

- Пути к файлам (`USERS_FILE`, `PHOTO_*`) считаются от папки `load/`.
- Начало медленное: `RL_AUTH` пускает 10 входов в минуту с одного IP, поэтому 34 аккаунта входят около 4 минут, 134 —
  около 15. WebSocket открываются по 200 в минуту (`RL_API` считает их по IP).
- Между запусками подождать минуту, чтобы лимиты обнулились.
- **`AI=1` стоит денег:** 20 проверок за 10 минут, около 230 нейронов каждая, и они входят в `AI_DAILY_CAP`.
- Не запускать с `--http-debug`: в выводе окажутся токены. Не публиковать результаты в k6 Cloud.

## Нагрузка

70 % каталог (поиск с фильтрами и деталь объявления), 15 % чат (40 % из них — отправка, остальное — чтение), 10 % «мои»
эндпоинты, 5 % checkout: создаётся PaymentIntent, ничего не оплачивается, платёж сразу отменяется (это ещё один запрос).
Каталог читают вошедшие пользователи: все гости с одного IP делят один лимит.

## Цели

Проверяются порогами k6, при невыполнении код выхода не 0:

| Цель § 13.2 | Порог |
|---|---|
| 5xx < 0,5 % (всплеск < 1 %) | `server_errors` (запрос без ответа — тоже ошибка) |
| каталог p95 ≤ 300, p99 ≤ 600 мс | `http_req_duration{name:listings_search}` |
| деталь p95 ≤ 200, p99 ≤ 400 мс | `http_req_duration{name:listing_detail}` |
| сообщение p95 ≤ 300, p99 ≤ 600 мс | `http_req_duration{name:message_send}` |
| checkout p95 ≤ 1,2 с, p99 ≤ 2,5 с | `http_req_duration{name:checkout_create}` |
| сообщение у собеседника p95 ≤ 1 с | `ws_delivery` |
| WebSocket открыты | `ws_opened` > 99 % |
| AI p95 ≤ 60 с, p99 ≤ 3 мин | `ai_check` (опрос раз в 3 с) |
| загрузка фото p95 ≤ 1,5 с | `http_req_duration{name:photo_upload}` |
| — | `rate_limited` < 0,1 %: иначе тест измеряет собственные лимиты |

Времена включают сеть от машины с k6 до Cloudflare; серверное время — в Workers Logs.

k6 не видит, их брать отдельно: CPU Worker'а (Workers Logs), вебхук Stripe p95 ≤ 500 мс (Workers Logs и Dashboard Stripe;
неоплаченные платежи дают только `payment_intent.canceled`), первый запрос к холодной БД (один `GET /listings` после
простоя Neon, до теста).

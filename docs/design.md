# SoleCheck — дизайн: потоки, экраны, дизайн-система

> Этап 2, режим DESIGN, ревизия 3 (после ответов заказчика и финальной сверки с architecture.md § 0 и api.yaml, ветка stage/1-architecture).
> Ревизия 4 (2026-12-22, после блока M1): согласие и ошибка `email_not_verified` при входе через Google, токены
> кнопки Google и цветов обуви, утверждённые тексты M1, уточнения C1–C6 и § 8.5–8.6 для M2.
> Документ на русском, все тексты интерфейса на чешском.
> Источники по приоритету: `docs/decisions.md` (включая «Решения второго раунда»), `docs/architecture.md`
> и `docs/api.yaml`, затем `SoleCheck - projektovy navrh.pdf` (ТЗ), `mockups/` (лишь пример).
> Потоки опираются на эндпоинты `api.yaml`: в тексте они даны как `METHOD /path` (база `/api/v1`),
> коды ошибок — как `` `code` `` из схемы `Error`.
>
> Токены в коде: [`design/tokens.ts`](../design/tokens.ts). Значения здесь и там совпадают;
> контраст проверяется тестом `node --test design/tokens.test.ts` (Node ≥ 23.6, без зависимостей),
> таблица в § 7.2 сгенерирована командой `node design/tokens.test.ts --table`.

## Содержание

0. [Закрытые решения](#0-закрытые-решения)
1. [Принципы и визуальное направление](#1-принципы-и-визуальное-направление)
2. [Что изменено относительно макетов](#2-что-изменено-относительно-макетов)
3. [Карта навигации (Expo Router)](#3-карта-навигации-expo-router)
4. [Пользовательские потоки](#4-пользовательские-потоки)
5. [Общие состояния и паттерны](#5-общие-состояния-и-паттерны)
6. [Экраны](#6-экраны)
7. [Дизайн-система](#7-дизайн-система)
8. [Компоненты](#8-компоненты)
9. [Доступность](#9-доступность)
10. [Платформы: iOS (Expo Go) и Android (EAS)](#10-платформы-ios-expo-go-и-android-eas)
11. [Форматы и словарь](#11-форматы-и-словарь)
12. [Расхождения с архитектурой](#12-расхождения-с-архитектурой)

---

## 0. Закрытые решения

Заказчик принял все варианты по умолчанию из первой ревизии (Q1–Q27), а там, где они расходились,
действуют «Решения второго раунда» (decisions.md, далее «R2-n») и architecture.md. Открытых вопросов к
заказчику в дизайне не осталось; вопросы к архитектору — в § 12.

| # | Тема | Решение | Источник |
|---|---|---|---|
| D1 | Избранное, «поделиться», рейтинг продавца, «odpovídá do 1 h», «online», «píše…», таб «Domů» | **Не делаем.** Галочки прочтения ✓✓ в чате остаются (`readAt`) | R2-12 |
| D2 | Вердикт AI | Бейдж **«Ověřeno AI»**, плитка процента **«AI odhad pravosti»**, дисклеймер. После ручной проверки — бейдж **«Ověřeno ručně»** (arch § 9.1), в подвале карты «Zkontrolováno týmem SoleCheck». Юридический текст дисклеймера, Obchodní podmínky и Zásady ochrany osobních údajů — **заглушки** до текстов заказчика | R2-3, arch § 9.1, 9.5 |
| D3 | Публикация после AI | Автоматически (`checking → active`) | R2-10 |
| D4 | Спорный случай | Продавец видит только «Čeká na ruční kontrolu», без чисел и причин; срок не обещаем | R2-10, Q5, Q6 |
| D5 | Отказ | Причину (`reviewNote`) показываем продавцу; повтор без лимита в UI (дневной лимит сервера `ai_daily_cap`) | R2-10, Q7 |
| D6 | Фото коробки | Обязательно, подсказка для пар без коробки | R2-10 |
| D7 | Модели нет в каталоге | Пустое состояние без действия | Q9 |
| D8 | Сохранённые фильтры | На устройстве, до 10, автоназвание, удаление | R2-11 |
| D9 | Доступ гостя | Каталог, фильтр, деталь, сохранение фильтров и **локальная корзина** без входа. Вход — при оформлении, чате, продаже | R2-11, arch § 4.2 |
| D10 | Доставка | Корзина делится на заказы по продавцам; **100 Kč за каждый заказ**, целиком продавцу; **только пункты выдачи**. Один выбор перевозчика и пункта применяется ко всем продавцам покупки (API принимает выбор на продавца, UI отправляет одинаковый) | R2-4 |
| D11 | Пункты выдачи | Zásilkovna — виджет Packeta; PPL и Balíkovna — их виджеты в WebView; если виджет недоступен — **ручной ввод адреса пункта** | R2-5 |
| D12 | Доставка и деньги | Продавец ставит «Odesláno» (номер отслеживания необязателен). «Doručeno» ставит **покупатель** («Potvrdit převzetí») или **система через 14 дней** после отправки (`autoDeliveryAt`). Деньги доступны сразу после доставки | R2-6 |
| D13 | Возвраты и споры | Споров и рекламаций нет. Отменить оплаченный заказ может **только админ** с полным возвратом, пока деньги не разблокированы продавцу (до `delivered`), иначе `funds_released`. Ни продавец, ни покупатель отменить не могут | R2-8, arch § 0 |
| D14 | Вывод средств | IBAN + имя владельца (поле принимает и чешский номер `123456789/0800`, приложение переводит его в IBAN), **минимум 200 Kč** (`payoutMinCzk`), «Minimální výplata je 200 Kč», одна открытая заявка; перевод вручную делает админ → экран **AD9 Výplaty обязателен**, полный номер счёта открывается отдельным нажатием с записью в audit log | R2-7 |
| D15 | Комиссия | 0 (`feeCzk` в заказе есть, в UI строка скрыта, пока 0) | R2-2 |
| D16 | Снятие с продажи | «Stáhnout z prodeje» → статус **`withdrawn`** «Staženo z prodeje» (сегмент «Stažené» в U4). Из него «Upravit a vrátit do prodeje» (`POST /listings/{id}/reopen` → черновик → новая проверка) или «Smazat» | R2-9 |
| D17 | Правка активного объявления | Цена и описание — `PATCH` без проверки. Фото — «Upravit fotky»: `POST /listings/{id}/reopen` (`active → draft`, объявление скрывается из каталога) → P3 → новая проверка | arch § 0 (Q23) |
| D18 | Жалобы на сообщения | Причина обязательна (`spam`/`abuse`/`scam`/`other`). Админ: «Vyřešeno» (`dismiss`) или «Skrýt zprávu» (`hide_message`), опционально «Stáhnout i inzerát» (`blockListing`). Блокировки пользователей нет | R2-13, arch § 11.2 |
| D19 | Удаление аккаунта | Анонимизация: имя, e-mail, телефон стираются, переписки и заказы остаются (с «Smazaný uživatel»). Запрещено при открытых заказах (`open_orders`) и ненулевом кошельке (`wallet_not_empty`). Подтверждение: паролем для парольного аккаунта, повторным входом через Google для Google-аккаунта (`reauth_required`) | R2-14, arch § 10.5 |
| D20 | Фото моделей каталога | Seed без фото: **нейтральный силуэт** кроссовка (одна линия, `text.tertiary` на `bg.photo`). Админ может загрузить фото | R2-15 |
| D21 | Проданные пары | Каталог показывает только `active` (зарезервированные — с бейджем «Rezervováno»); `sold` открывается по прямой ссылке | Q24, arch § 6.1 |
| D22 | Модель каталога у админа | Удаления нет, только архивация (`isArchived`) | arch § 0 (Q25) |
| D23 | Размеры US/UK в фильтре | Сервер пересчитывает US/UK → EU по таблицам бренда (`size` + `sizeSystem`), ограничения «один бренд» больше нет | arch `GET /listings` |
| D24 | Резерв при оплате | Пары резервируются на **20 минут** (`reservationMinutes`), таймер на экране оплаты | arch § 7.2 |
| D25 | Номер заказа | `displayNumber` «SC-10234» | arch § 0 |
| D26 | Срок отправки продавцом | Не вводится в MVP: ни текстов, ни таймеров срока | arch § 0 |
| D28 | Телефон | Для объявления не требуется (гейта нет). Телефон получателя обязателен при оформлении (K2) | arch § 0 |
| D27 | Push о сообщении | Без текста: «Nová zpráva od {jméno}» или «{jméno} poslal(a) fotku» | arch § 11.2 |

---

## 1. Принципы и визуальное направление

### 1.1 Направление: «лабораторный протокол для кроссовок»

SoleCheck продаёт не обувь, а **доверие к паре**. Визуальный язык построен вокруг этого:

- **Фото пары — герой.** Хром интерфейса чёрно-белый и нейтральный, чтобы реальные (и неидеальные)
  фото продавцов не спорили с UI. Пастельные подложки из макетов были иллюстрациями; с реальными
  фото они дают пёстрый каталог, поэтому заменены на нейтральный `bg.photo`.
- **Лайм `#c6ff3d` = «проверено» и «финальное действие».** Лайм несёт смысл, а не декор: бейдж
  «Ověřeno AI», шкалы AI-карты, индикатор активного таба и одна финальная кнопка потока
  («Odeslat ke kontrole», «Zaplatit 5 990 Kč», «Požádat o výplatu»). Не больше одной лаймовой
  кнопки на экране.
- **AI-карта — фирменный элемент.** Это тёмная «распечатка протокола» в обеих темах: крупные
  табличные цифры, шкалы, список вад, дата и версия модели. Узнаётся на детали, в результате
  проверки, в админке.
- **Типографика как у дропов.** Inter ExtraBold с отрицательным трекингом для заголовков и цен,
  табличные цифры для сумм и баллов. Остальной текст спокойный, Regular/Medium.
- **Плоско и тонально.** Поверхности разделяются тоном, тень только у того, что реально парит
  (бейдж на фото, лист, тост). В тёмной теме вместо теней поверхности светлеют.

### 1.2 Принципы

| # | Принцип | Как проверить на экране |
|---|---|---|
| P1 | **Доверие видно сразу.** AI-оценка есть на каждой карточке и в первом экране детали, без скролла на iPhone SE. | Бейдж на карточке; AI-карта начинается выше сгиба на 375×667 |
| P2 | **Смысл не только цветом.** Вердикт, стадия заказа, уровень состояния: иконка + слово + цвет. | Скриншот в градациях серого понятен |
| P3 | **Честные состояния.** У каждого экрана есть пусто, загрузка, ошибка, офлайн, нет доступа; асинхронная AI-проверка не прячется за спиннер. | Таблица состояний в § 6 для каждого экрана |
| P4 | **Чешский рынок по умолчанию.** `5 890 Kč`, `EU 42,5`, «12. 3. 2026», чешские плюралы, перевозчики CZ. | § 11 |
| P5 | **Одна рука.** Основные действия в нижней трети: липкая нижняя панель на детали, корзине, шагах продажи. | Кнопки CTA в зоне большого пальца |
| P6 | **Без AI-slop.** Никаких декоративных градиентов, эмодзи вместо иконок, «магических» искр у AI. Иконки одной библиотеки, аватар без фото = инициалы на нейтральном фоне. | Ревью: grep по эмодзи в строках UI |

### 1.3 Тон текстов

Чешский, обращение на **«vy»** (вежливая форма, маркетплейс с деньгами), коротко, без восклицательных
знаков в ошибках. Ошибка = что случилось + что сделать: «Platba neproběhla. Zkontrolujte údaje karty,
nebo zkuste jinou kartu.» Кнопки — глагол в инфинитиве: «Přidat do košíku», «Odeslat ke kontrole».

---

## 2. Что изменено относительно макетов

| Макет | Что было | Что стало и почему |
|---|---|---|
| Все | Таб «Domů» | Убран (D1). Табы: **Katalog · Prodat · Zprávy · Košík · Účet**. Корзина стала табом (в макете иконка «домик» в шапке с бейджем 2 читалась как «домой»). |
| 1 Katalog | Сердечки, бейдж «AUKCE · 2 h 14 min», цена «příhoz» | Убраны (D1, аукционы вне MVP). |
| 1 Katalog | Бейдж «AI 9.4» | `condition_score` — целое 1–10 (SMALLINT в ТЗ). Бейдж «9/10» с иконкой щита. |
| 2 Filtr | Чипы «Pevná cena / Aukce» | Убраны (decisions.md: фильтр типа продажи не показываем). Добавлены недостающие из ТЗ: **Model**, **Rok vydání**. Цвета получили текстовые подписи. |
| 2 Filtr | Размеры «42.5» | Чешская запятая: «42,5». |
| 3 Detail | Выбор размера 42 / 42.5 / 43… | Объявление = одна конкретная пара одного размера. Показываем «EU 43 · US 9,5 · UK 8,5»; другие размеры этой модели — отдельная секция «Další nabídky tohoto modelu» (другие объявления того же `product_id`). |
| 3 Detail | «doprava od 79 Kč» | «Doprava 100 Kč» (фиксированно, decisions.md #9). |
| 3 Detail | «✓ PRAVÉ», рейтинг продавца | «Ověřeno AI» + «AI odhad pravosti» с дисклеймером (D2); рейтинга нет (D1). |
| 4 AI kontrola | Отметки на каждом фото, строки «Šití a logo — odpovídá originálu» | AI возвращает `%`, балл, вады с ракурсом и серьёзностью, `angleChecks` по каждому фото. Отметки ✓/! на миниатюрах сохранены (из `angleChecks`), строки-«экспертизы» заменены списком вад. Кнопки «Zveřejnit» нет — публикация автоматическая (D3). |
| 4 AI kontrola | Кольцевая диаграмма 8.7 | Заменена той же AI-картой, что на детали (единый компонент). |
| 5 Chat | «online», «•••» набор, эмодзи в UI | Убраны (D1). Эмодзи в сообщениях пользователей допустимы, в интерфейсе нет. |
| Все | Только светлая тема | Добавлена тёмная (§ 7.1), «Podle systému» по умолчанию. |

---

## 3. Карта навигации (Expo Router)

### 3.1 Структура

Табы — нижняя панель на обеих платформах. Деталь объявления, чат и потоки (продажа, оформление
заказа, вход) открываются **в корневом стеке поверх табов** (таб-бар скрыт): у них своя липкая
нижняя панель с CTA, и они доступны из нескольких табов. Пути в коде на английском, UI на чешском.
Админка — стек внутри приложения, вход из таба Účet (шестого таба нет: на Android Material
рекомендует не больше 5).

```
app/
  _layout.tsx                      Stack (providers, тема, шрифты, офлайн-баннер, WS-клиент)
  (tabs)/_layout.tsx               Tabs: Katalog · Prodat · Zprávy · Košík · Účet
    index.tsx                      C1  Katalog
    sell.tsx                       P0  Prodat (старт + черновики)
    messages.tsx                   M1  Zprávy (список конверсаций)
    cart.tsx                       K1  Košík (локальная корзина, гостю тоже)
    account.tsx                    U1  Účet
  listing/[id].tsx                 C5  Detail inzerátu                 push
  listing/[id]/photos.tsx          C6  Galerie                         fullScreenModal
  ai-info.tsx                      Лист «Jak funguje AI kontrola» (§ 8.6)  formSheet (medium)
  filter.tsx                       C2  Filtr                           formSheet (large)
  sort.tsx                         C3  Řazení                          formSheet (medium)
  saved-filters.tsx                C4  Uložené filtry                  formSheet (medium)
  chat/[conversationId].tsx        M2  Chat                            push
  chat/report.tsx                  M3  Nahlásit zprávu                 formSheet
  sell/_layout.tsx                 Stack, presentation: fullScreenModal (iOS) / push (Android)
    model.tsx                      P1  Model
    details.tsx                    P2  Detaily
    photos.tsx                     P3  Fotky
    summary.tsx                    P4  Souhrn
  sell/result/[listingId].tsx      P5  Výsledek kontroly               push (из потока и из уведомления)
  checkout/_layout.tsx             Stack
    delivery.tsx                   K2  Doručení
    pickup-point.tsx               K3  Výdejní místo (WebView / ручной ввод) fullScreenModal
    payment.tsx                    K4  Souhrn a platba (таймер резерва)
    result.tsx                     K5  Výsledek platby                 gestureEnabled: false
  auth/_layout.tsx                 Stack, presentation: modal
    index.tsx                      A1  Přihlášení
    register.tsx                   A2  Registrace
    verify.tsx                     A3  Ověření e-mailu
    forgot.tsx                     A4  Zapomenuté heslo
    reset.tsx                      A5  Nové heslo
  login-required.tsx               A0  Přihlaste se (гейт)             formSheet (0,6 / large)
  verify-required.tsx              A6  Ověřte e-mail (гейт)            formSheet (medium)
  legal/[doc].tsx                  Právní dokument (terms / privacy)       modal, § 6.6
  account/
    orders/index.tsx               U2  Moje nákupy
    orders/[id].tsx                U3  Detail objednávky (покупатель и продавец)
    listings.tsx                   U4  Moje inzeráty
    sales/index.tsx                U5  Moje prodeje
    sales/[id].tsx                 U6  Detail prodeje (тот же компонент, что U3, `myRole = seller`)
    wallet/index.tsx               U7  Peněženka
    wallet/payout.tsx              U8  Výplata                         formSheet (large)
    wallet/bank-account.tsx        U8a Bankovní účet (IBAN)            formSheet (large)
    wallet/pending.tsx             «Čeká na převzetí» из U7            formSheet
    profile.tsx                    U9  Osobní údaje
    password.tsx                   U9a Změna hesla
    settings.tsx                   U10 Nastavení
  admin/                           только role = admin, иначе редирект на U1 + тост
    index.tsx                      AD0 Administrace
    reviews/index.tsx              AD1 Ruční kontrola
    reviews/[aiCheckId].tsx        AD2 Detail kontroly
    reports/index.tsx              AD3 Nahlášené zprávy
    reports/[reportId].tsx         AD4 Detail hlášení
    users/index.tsx                AD5 Uživatelé
    users/[id].tsx                 AD6 Uživatel a role
    products/index.tsx             AD7 Katalog modelů
    products/[id].tsx              AD8 Model (id = new для создания)
    payouts/index.tsx              AD9 Výplaty
    payouts/[payoutId].tsx         AD9a Detail výplaty
    orders/index.tsx               AD10 Objednávky
    orders/[orderId].tsx           AD11 Detail objednávky (админ)
```

U3 и U6 — один компонент детали заказа, режим по `myRole`; разные маршруты, чтобы «назад» вёл в свой список.

### 3.2 Табы и бейджи

Счётчики — из `GET /me/badges` (при старте, при возврате в foreground) и WS-события `badges`;
корзина — локальная.

| Таб | Иконка (Lucide) | Бейдж | Гость |
|---|---|---|---|
| Katalog | `search` | — | доступен |
| Prodat | `circle-plus` | `pendingAiChecks` (проверки в работе), нейтральный | встроенное приглашение войти |
| Zprávy | `message-circle` | `unreadConversations` (9+ → «9+») | встроенное приглашение войти |
| Košík | `shopping-bag` | число пар в локальной корзине | доступен |
| Účet | `user-round` | точка, если `salesToShip > 0` или (админ) сумма `adminQueues` > 0 | экран входа/регистрации |

Повторный тап по активному табу: скролл к началу, затем pop стека к корню.

### 3.3 Гейты

Два гейта-листа, после прохождения действие выполняется автоматически (pending intent):

| Гейт | Когда | Содержимое |
|---|---|---|
| **A0 Přihlaste se** | гость: «Napsat prodejci», «Pokračovat k doručení», «Nový inzerát»; ответ `401 unauthenticated` | «Přihlaste se, abyste mohli {nakupovat / psát prodejcům / prodávat}.» + «Pokračovat přes Google» + «Přihlásit se e-mailem» + «Vytvořit účet» |
| **A6 Ověřte e-mail** | `me.emailVerified = false` перед продажей, чатом, оформлением; ответ `403 email_not_verified` | «Nejdřív ověřte e-mail» + `CodeInput`, свой текст и «Poslat kód», потому что код мог устареть (§ 6.1, A6) |
| **A7** | упразднён: телефон для объявления не нужен (D28) | — |

Табы Prodat и Zprávy показывают гостю встроенное приглашение: тот же блок, что в A0, включая строку согласия
и ошибки Google.

### 3.4 Диплинки и уведомления

Схема `solecheck://` (Android-сборка) и `exp://…/--/` (Expo Go). Push только на Android (Expo Push → FCM);
на iOS в Expo Go те же события приходят по WebSocket, пока приложение открыто (§ 10.4).

| Событие (WS / push) | Текст уведомления | Открывает |
|---|---|---|
| `message.created` | «Nová zpráva od {jméno}» / «{jméno} poslal(a) fotku» (без текста сообщения) | `chat/[id]` |
| `ai_check.updated` → active | «Inzerát {model} je zveřejněn» | `sell/result/[listingId]` |
| `ai_check.updated` → needs_review | «Inzerát {model} čeká na ruční kontrolu» | `sell/result/[listingId]` |
| объявление → rejected | «Inzerát {model} neprošel kontrolou» | `sell/result/[listingId]` |
| `order.updated` продавцу: paid | «Prodáno: {model}» | `account/sales/[id]` |
| `order.updated` покупателю: shipped | «Vaše objednávka je na cestě» | `account/orders/[id]` |
| `order.updated`: cancelled + refunded | «Objednávka byla zrušena, peníze vrátíme na kartu» | `account/orders/[id]` |
| выплата `paid` / `rejected` | «Výplata {částka} byla odeslána» / «Výplata byla zamítnuta» | `account/wallet` |

---

## 4. Пользовательские потоки

### 4.1 Вход и регистрация

```mermaid
flowchart TD
  G[Гость: действие требует входа] --> A0[A0 лист «Přihlaste se»]
  U1g[Таб Účet гостем] --> A1
  A0 -->|Pokračovat přes Google| GO[Системный браузер: GET /auth/google/start + PKCE]
  GO -->|redirect с code| EX[POST /auth/exchange]
  EX -->|token| DONE[Возврат к действию / в Účet]
  GO -->|пользователь закрыл| A0
  GO -->|invalid_redirect_uri / oauth_failed| A0E[Banner «Přihlášení přes Google se nezdařilo»]
  GO -->|email_not_verified: есть парольный аккаунт с неподтверждённым e-mail| A0V[Banner: войти паролем или задать новое heslo]
  A0V -->|Přihlásit se e-mailem| A1
  A0V -->|Nastavit nové heslo| A4
  A0 -->|Přihlásit se e-mailem| A1[A1 Přihlášení]
  A1 -->|POST /auth/login| CHK{Ответ}
  CHK -->|ok, emailVerified| DONE
  CHK -->|ok, не подтверждён| DONEV[Вход выполнен, гейт A6 при продаже/чате/оплате]
  CHK -->|invalid_credentials| A1E[Banner под формой]
  CHK -->|google_account| A1G[«Tento účet používá přihlášení přes Google» + Google]
  CHK -->|rate_limited| A1R[«Příliš mnoho pokusů. Zkuste to za N min.»]
  A1 -->|Vytvořit účet| A2[A2 Registrace]
  A2 -->|POST /auth/register 201: сессия| A3[A3 Ověření e-mailu]
  A2 -->|email_taken| A2E[Ошибка под полем + Přihlásit se]
  A2 -->|weak_password| A2W[Ошибка под полем «Heslo je příliš běžné»]
  A3 -->|POST /auth/email/verify/confirm ok| DONE
  A3 -->|Později| DONEV
  A3 -->|invalid_code / code_expired / too_many_attempts| A3E[Ошибка + Poslat znovu]
  A1 -->|Zapomenuté heslo?| A4[A4 POST /auth/password/forgot, всегда 202]
  A4 --> A5[A5 код + nové heslo: POST /auth/password/reset]
  A5 -->|ok, все сессии отозваны| A1OK[A1 с тостом «Heslo změněno. Přihlaste se.»]
```

Регистрация сразу выдаёт сессию; неподтверждённый пользователь может смотреть каталог и собирать
корзину, а продажа, чат и оформление открывают гейт A6. Коды — 6 цифр, действуют 15 минут, 5 попыток.

### 4.2 Каталог, фильтр, сохранённый фильтр

```mermaid
flowchart TD
  C1[C1 Katalog: GET /listings] -->|поиск q ≥ 2 знака, debounce 300 ms| C1
  C1 -->|кнопка фильтра| C2[C2 Filtr: значения из GET /catalog/facets]
  C2 -->|меняю параметры| CNT[«Zobrazit N párů» = total из GET /listings limit=1] --> C2
  C2 -->|Zobrazit| C1F[C1 с чипами активных фильтров]
  C2 -->|Uložit| SV[AsyncStorage, тост «Filtr uložen»]
  C1F -->|× на чипе| C1F
  C1 -->|Řadit| C3[C3 Řazení: newest / price_asc / price_desc / ai_desc] --> C1
  C1 -->|иконка закладки| C4[C4 Uložené filtry]
  C4 -->|тап| C1F
  C1 -->|карточка| C5[C5 Detail]
  C1 -->|total = 0| E[EmptyState «Nic jsme nenašli» + Zrušit filtry]
```

### 4.3 Деталь объявления и AI-карта

```mermaid
flowchart TD
  C5[C5 Detail: GET /listings/id] -->|свайп фото / тап| C6[C6 Galerie, зум]
  C5 -->|ⓘ в AI-карте| INFO[Лист «Jak funguje AI kontrola» + дисклеймер]
  C5 -->|Přidat do košíku| ADD[Локальная корзина, тост «Přidáno do košíku»]
  C5 -->|Napsat prodejci| L2{Вошёл и подтвердил e-mail?}
  L2 -->|нет| GATE[A0 / A6] --> C5
  L2 -->|да| OPEN[POST /conversations, 200 или 201] --> M2[M2 Chat]
  C5 -->|isOwn| OWN[Панель владельца: Upravit cenu a popis · Upravit fotky · Stáhnout z prodeje]
  C5 -->|isReserved| RES[Бейдж «Rezervováno», CTA disabled]
  C5 -->|status sold| SOLD[Плашка «Prodáno», CTA скрыты]
  C5 -->|otherSizes| C5b[C5 другого объявления той же модели]
```

### 4.4 Создание объявления и AI-проверка

```mermaid
flowchart TD
  P0[P0 Prodat] -->|Nový inzerát| GATES{Вошёл, e-mail подтверждён?}
  GATES -->|нет| A067[A0 / A6] --> P0
  GATES -->|да| P1[P1 Model: GET /products?q=]
  P0 -->|черновик| P2
  P1 -->|нет модели| P1E[EmptyState D7]
  P1 -->|выбрал| P2[P2 Detaily]
  P2 -->|POST /listings → draft, далее PATCH с If-Match| P3[P3 Fotky]
  P3 -->|каждое фото сразу: PUT /listings/id/photos/angle| P3
  P3 -->|6 из 6| P4[P4 Souhrn]
  P4 -->|Odeslat ke kontrole: POST /listings/id/submit 202| P5W[P5 «Kontrolujeme vaše fotky»]
  P4 -->|photos_incomplete| P3
  P4 -->|ai_daily_cap| CAP[«Dnešní limit kontrol je vyčerpán. Zkuste to zítra.»]
  P5W -->|queued: Zrušit odeslání| UNS[POST /listings/id/unsubmit → draft] --> P3
  P5W -->|можно уйти| AWAY[WS ai_check.updated / push / опрос каждые 5 s]
  P5W --> R{ai_checks.status}
  R -->|completed → listing active| OK[P5 «Inzerát je zveřejněn» + AI-карта]
  R -->|needs_review, в т. ч. ai_failed| SP[P5 «Čeká na ruční kontrolu»]
  SP -->|админ approve| OK
  SP -->|админ reject + reviewNote| REJ[P5 «Inzerát neprošel kontrolou» + důvod]
  REJ -->|Upravit a zkusit znovu: POST /listings/id/reopen| P3
  REJ -->|Smazat: DELETE /listings/id| P0
  OK -->|Zobrazit inzerát| C5[C5 Detail]
```

AI сам никогда не отклоняет: любой сомнительный результат (`low_authenticity`, `suspicious`, `fake`,
`sku_mismatch`, `unusable_photo`, `ai_failed`) уходит админу. «Zamítnuto» ставит только человек.

### 4.5 Чат

```mermaid
flowchart TD
  C5[C5 Detail] -->|Napsat prodejci| M2[M2 Chat]
  M1[M1 Zprávy: GET /conversations] -->|конверсация| M2
  PUSH[Уведомление] --> M2
  M2 -->|открыт| READ[POST /conversations/id/read]
  M2 -->|текст + Odeslat| SEND[Оптимистично «Odesílá se», clientMessageId] --> ST{POST …/messages}
  ST -->|201 / 200 повтор| SENT[✓ Odesláno → ✓✓ Přečteno по message.read]
  ST -->|сеть / 5xx| FAIL[«Neodesláno · Zkusit znovu» с тем же clientMessageId]
  ST -->|rate_limited| SLOW[«Posíláte zprávy příliš rychle»]
  M2 -->|+| PH[Vyfotit / Vybrat z galerie] --> UP[POST …/images → imageKey] --> SEND
  M2 -->|долгий тап по чужому| ACT[Kopírovat · Nahlásit zprávu]
  ACT -->|Nahlásit| M3[M3 причина + poznámka: POST /messages/id/report] --> REP[Метка «Nahlášeno»]
  M2 -->|карточка пары| C5
  M2 -->|Koupit на карточке| K1[K1 Košík с этой парой]
  WS[WS переподключение] --> SYNC[GET …/messages?after=последний id]
```

### 4.6 Корзина → доставка → оплата

```mermaid
flowchart TD
  K1[K1 Košík: POST /checkout/quote] -->|unavailable: sold / reserved / not_active / own_listing / not_found| GONE[Строка недоступна + Odebrat]
  K1 -->|Pokračovat k doručení| GATE{Вошёл, e-mail подтверждён?}
  GATE -->|нет| A06[A0 / A6] --> K1
  GATE -->|да| K2[K2 Doručení]
  K2 -->|перевозчик, 100 Kč за каждého prodejce| K3[K3 Výdejní místo: виджет или ручной ввод]
  K3 -->|pointId + pointLabel| K2
  K2 -->|контакт: jméno, telefon, e-mail| K4[K4 Souhrn]
  K4 -->|Zaplatit: POST /checkout + Idempotency-Key + expectedTotalCzk| RES{Ответ}
  RES -->|201: резерв 20 min, clientSecret| PS[Stripe PaymentSheet]
  RES -->|409 listing_unavailable| K1X[Alert, возврат в K1, недоступные помечены]
  RES -->|502 payment_provider_error| ERR[Banner «Platební brána neodpovídá», резерв снят]
  PS -->|закрыл без оплаты| K4R[K4 в режиме резерва: таймер, Zaplatit znovu / Zrušit platbu]
  K4R -->|Zrušit platbu / уход с экрана| CAN[POST /payments/id/cancel] --> K1
  K4R -->|таймер 0:00| EXP[«Rezervace vypršela» → K1, повторный quote]
  PS -->|карта отклонена| PS
  PS -->|оплачено| POLL[K5: GET /payments/id до 30 s]
  POLL -->|succeeded| OK[K5 «Zaplaceno», корзина очищена от купленных]
  POLL -->|processing > 30 s| WAIT[K5 «Platbu ještě ověřujeme»]
  OK --> U3[U3 Detail objednávky]
```

### 4.7 Аккаунт: заказы, продажи, объявления, кошелёк

```mermaid
flowchart TD
  U1[U1 Účet] --> U2[U2 Moje nákupy: GET /orders?role=buyer] --> U3[U3 Detail]
  U3 -->|shipped| CONF[Potvrdit převzetí: POST /orders/id/confirm-delivery]
  U3 -->|автоматически| AUTO[Cron через 14 dní → delivered]
  U1 --> U5[U5 Moje prodeje: GET /orders?role=seller] --> U3S[U6 Detail prodeje]
  U3S -->|Označit jako odeslané| SH[Лист: číslo zásilky → POST /orders/id/ship]
  U1 --> U4[U4 Moje inzeráty: GET /me/listings?status=]
  U4 -->|active| C5[C5 владельца]
  C5 -->|Stáhnout z prodeje: POST /listings/id/withdraw| WD[withdrawn]
  WD -->|Upravit a vrátit do prodeje: POST /listings/id/reopen| P2[P2 черновик → новая проверка]
  C5 -->|Upravit fotky: POST /listings/id/reopen| P3[P3 черновик]
  U4 -->|checking / rejected| P5[P5]
  U4 -->|draft| P2
  U1 --> U7[U7 Peněženka: GET /wallet, /wallet/transactions, /wallet/payouts]
  U7 -->|Bankovní účet| U8a[U8a PUT /wallet/payout-details]
  U7 -->|Vybrat peníze| U8[U8 POST /wallet/payouts] --> U7
  U1 --> U9[U9 PATCH /me]
  U1 --> U10[U10 Nastavení] -->|Smazat účet: DELETE /me + heslo| DEL{Ответ}
  DEL -->|open_orders / wallet_not_empty| DELE[Alert с причиной]
  DEL -->|reauth_required / invalid_credentials| REA[Повторный вход Google / неверный пароль]
  DEL -->|204| OUT[Гость, C1, тост «Účet byl smazán»]
  U1 -->|role admin| AD0[AD0 Administrace]
```

### 4.8 Админ

```mermaid
flowchart TD
  AD0[AD0: счётчики из badges.adminQueues] --> AD1[AD1 GET /admin/ai-reviews]
  AD1 --> AD2[AD2: фото, AI, причина, данные]
  AD2 -->|Schválit, можно поправить %, stav, vady| OK[POST …/decision approve → active]
  AD2 -->|Zamítnout + note| REJ[POST …/decision reject → rejected]
  OK & REJ --> AD1N[Следующий в очереди]
  AD0 --> AD3[AD3 GET /admin/reports?status=open] --> AD4[AD4: сообщение + 5 до и 5 после]
  AD4 -->|Vyřešeno| DIS[resolve action=dismiss]
  AD4 -->|Skrýt zprávu ± Stáhnout inzerát| HID[resolve action=hide_message, blockListing]
  AD0 --> AD5[AD5 GET /admin/users?q=] --> AD6[AD6 PUT /admin/users/id/role]
  AD0 --> AD7[AD7 GET /products?includeArchived] --> AD8[AD8 POST / PATCH /admin/products, архивация, фото PUT …/image]
  AD0 --> AD9[AD9 GET /admin/payouts] --> AD9a[AD9a]
  AD9a -->|Zobrazit IBAN| IB[GET …/bank-details, запись в audit_log]
  AD9a -->|Schválit / Zamítnout / Označit jako vyplacené| DEC[POST …/decision]
  AD0 --> AD10[AD10 GET /admin/orders] --> AD11[AD11]
  AD11 -->|до delivered: Zrušit a vrátit peníze| CAN[POST …/cancel reason, relistListing]
  AD11 -->|Označit odesláno / doručeno| ST[POST …/status]
```

---

## 5. Общие состояния и паттерны

Каждый экран в § 6 перечисляет свои состояния. Ниже — общие правила, чтобы не повторять их 40 раз.

| Состояние | Паттерн | Тексты |
|---|---|---|
| **Первая загрузка** | `Skeleton` той же геометрии, что контент (сетка карточек, строки списка). Спиннер только внутри кнопки. Скелетон без шиммера при reduce motion. | a11y: «Načítání» |
| **Обновление** | Pull-to-refresh (нативный `RefreshControl`), контент остаётся. | — |
| **Подгрузка страницы** | 2 скелетон-карточки в конце списка. Ошибка → строка «Další položky se nepodařilo načíst» + «Zkusit znovu». | |
| **Пусто** | `EmptyState`: иконка 32, заголовок, одна строка пояснения, максимум одна кнопка. | Свои для экрана |
| **Ошибка загрузки** | `ErrorState` на месте контента: «Něco se pokazilo» + «Zkusit znovu». Если в кэше есть данные — показываем их + тост. | |
| **Офлайн** | Глобальный баннер под шапкой: `wifi-off` «Jste offline. Zobrazujeme uložená data.» Действия, требующие сети, disabled с подписью «Vyžaduje připojení». Возврат сети → баннер исчезает, данные обновляются. | |
| **Частичные данные** | Нет фото модели (`imageUrl = null`) → нейтральный силуэт (D20); фото объявления не загрузилось → `bg.photo` + `image-off`; черновик без проверки → бейдж «Koncept»; нет телефона в профиле → поле в K2 пустое и обязательное. | |
| **Нет доступа** | Гость → A0; e-mail не подтверждён → A6. Не-админ в `admin/*` → U1 + тост «Na tuto stránku nemáte přístup». Чужой или несуществующий ресурс (API отвечает одинаково `404`) → `ErrorState` «Tato položka už neexistuje» + «Zpět». | |
| **Сессия истекла** | `401 unauthenticated` (refresh-токена нет, сессия 30 дней скользящая) → токен удаляется, сразу A1 с тостом «Přihlášení vypršelo. Přihlaste se znovu.» Ввод в формах сохраняется; после входа действие повторяется. | |
| **Деструктивное действие** | Системный `Alert` с деструктивной кнопкой справа/внизу; заголовок-вопрос, одна строка последствий. | «Smazat koncept?» / «Tuto akci nelze vrátit.» / «Smazat» · «Zrušit» |
| **Успех короткого действия** | `Toast` снизу над таб-баром, 4 s, с действием при необходимости. Haptic success. | «Přidáno do košíku» · «Zobrazit» |
| **Отправка формы** | Кнопка → спиннер + disabled, поля read-only; ошибка поля — под полем красным текстом с иконкой (`details.issues`); общая ошибка — `Banner` над кнопкой. Тексты по `code` — § 6.9. | |
| **Realtime** | WS через `POST /realtime/ticket` → `wss://…/realtime?ticket=`; переподключение 1 → 30 s с джиттером, сразу при возврате в foreground; код закрытия 4401 → новый тикет. После переподключения — догрузка (`GET /conversations`, `…/messages?after=`, `GET /me/badges`). Баннер «Připojování…» только в M2 и только после 3 s без связи. | |

---

## 6. Экраны

Формат: назначение → структура сверху вниз → состояния → клавиатура и жесты. Тексты UI даны
кавычками «…» на чешском. Размеры — в pt/dp, токены из § 7. Отступ экрана `gutter` = 16.
Тексты ошибок: сервер присылает `message` на чешском; приложение показывает **свои** тексты по `code`
(таблица § 6.9), а `message` сервера — только для неизвестных кодов.

### 6.1 Вход (A0–A6)

#### A0 Přihlaste se (лист-гейт)
- **Структура:** граббер; `title2` «Přihlaste se»; `callout` по контексту («…abyste mohli nakupovat» /
  «…psát prodejcům» / «…prodávat»); **блок Google** (см. ниже); `Button secondary`
  «Přihlásit se e-mailem»; ссылка «Nemáte účet? Vytvořit účet».
- **Высота:** detents 0,6 и 1,0, содержимое в `ScrollView`. С 0,5 строка согласия не помещается на 375×667.
- **Блок Google** — один компонент для A0, A1, гостевого U1 и гостевых Prodat / Zprávy. Сверху вниз, gap 8:
  1. `Button google` «Pokračovat přes Google» (§ 8.1).
  2. `Banner danger`, только если вход не удался.
  3. Согласие, `footnote` `text.secondary`, по левому краю: «Pokud ještě nemáte účet, přihlášením přes Google ho
     vytvoříte a souhlasíte s Obchodními podmínkami a Zásadami ochrany osobních údajů.» Ссылки: «Obchodními
     podmínkami» → `legal/terms`, «Zásadami ochrany osobních údajů» → `legal/privacy`, те же заглушки, что в A2.

  Строка верна для всех: у кого аккаунт уже есть (в том числе парольный, к которому Google привяжется), тот нового
  не создаёт и ничего заново не принимает. Она видна всегда и стоит до следующей кнопки: сервер пишет
  `terms_accepted_at` при создании аккаунта, поэтому текст нужно показать до нажатия, а не после. Чекбокса нет, как в A2.
- **Ссылки внутри текста** (здесь и в A2): `text.link` **с подчёркиванием**. В светлой теме `text.link` почти не
  отличается по яркости от `text.secondary` (6,36:1 и 6,69:1 на белом), одного цвета мало. Роль `link`.
- **Google:** `WebBrowser.openAuthSessionAsync` на `GET /auth/google/start` (PKCE), затем
  `POST /auth/exchange`. На iOS система сначала спрашивает «„Expo Go“ chce k přihlášení použít
  „workers.dev“» — это системный диалог, мы его не стилизуем. Пока идёт обмен — кнопка со спиннером.
- **Состояния:** отмена в браузере → без ошибки; `error=oauth_failed`, неизвестный код, нет `code` →
  `Banner danger` «Přihlášení přes Google se nezdařilo. Zkuste to znovu.»; сбой сети на `POST /auth/exchange` →
  текст сети из § 6.9; офлайн → кнопки disabled + «Vyžaduje připojení».
- **`error=email_not_verified`** (на этот e-mail есть парольный аккаунт с неподтверждённым адресом) →
  `Banner danger` «Účet s tímto e-mailem už existuje, ale e-mail není ověřený. Přihlaste se e-mailem a heslem,
  nebo si nastavte nové heslo.» + `TextButton` «Nastavit nové heslo» → A4. Баннер одинаков в A0, A1, U1 и гостевых
  табах. Сам адрес не показываем: приложение его не получает. Два пути, оба работают на текущем сервере:
  - **Помнит пароль:** «Přihlásit se e-mailem» → A1 (в самом A1 форма прямо под баннером) → вход выполнен, e-mail ещё
    не подтверждён → A6 (сразу, если было отложенное действие, иначе баннер «Ověřit» в U1) → код.
  - **Не помнит или не создавал этот аккаунт:** A4 → код на почту → A5 → A1. Сброс заодно подтверждает e-mail и
    отзывает все сессии, поэтому A6 уже не понадобится, а посторонний, занявший чужой адрес, теряет доступ.

  После любого пути следующий вход через Google привяжется к этому аккаунту: мост присылает этот код, только когда
  сам Google адрес подтвердил.
- **Страница ошибки в браузере** (400, когда вернуться в приложение некуда): «Přihlášení přes Google se nezdařilo.» /
  «Vraťte se do aplikace SoleCheck a zkuste to znovu.»

#### A1 Přihlášení
- **Структура:** шапка «×»; `title1` «Přihlášení»; блок Google со строкой согласия (A0); разделитель «nebo»; `Input` «E-mail»
  (`email-address`, `autoComplete="email"`, `textContentType="username"`); `Input` «Heslo» (secure,
  «Zobrazit heslo», `textContentType="password"`); «Zapomenuté heslo?»; `Button primary` «Přihlásit se»
  (над клавиатурой); «Nemáte účet? Vytvořit účet».
- **Состояния (`POST /auth/login`):** `invalid_credentials` → `Banner danger` «Nesprávný e-mail nebo
  heslo.»; `google_account` → «Tento účet používá přihlášení přes Google.» + Google-кнопка в баннере
  (без строки согласия: аккаунт уже есть); `email_not_verified` от Google — баннер из A0;
  `rate_limited` → «Příliš mnoho pokusů. Zkuste to za {Retry-After} min.»; успех с
  `emailVerified = false` → вход выполнен, тост «Ověřte prosím e-mail, než začnete nakupovat nebo prodávat.».
- **Поля:** e-mail пуст или неверен → «Zadejte platný e-mail.»; пароль пуст → «Zadejte heslo.» Кнопка в поле пароля:
  a11y «Zobrazit heslo» / «Skrýt heslo» (все поля паролей).
- **Клавиатура:** `returnKeyType` next → done (= отправка); кнопка видна над клавиатурой.

#### A2 Registrace
- **Поля:** «Jméno a příjmení» (2–100), «E-mail», «Heslo» (`newPassword`, 10–128, подсказка
  «Alespoň 10 znaků»; живой индикатор длины с иконкой ✓). Под кнопкой `footnote`: «Registrací souhlasíte
  s Obchodními podmínkami a Zásadami ochrany osobních údajů.» (ссылки на заглушки, D2).
- **CTA:** «Vytvořit účet» → `POST /auth/register` (201 = сессия) → A3.
- **Ошибки:** `email_taken` → под полем «Účet s tímto e-mailem už existuje.» + «Přihlásit se»;
  `weak_password` → под полем «Toto heslo je příliš běžné. Zvolte jiné.»; `validation_failed` → по
  `details.issues` под соответствующими полями.
- **Тексты полей** (проверка до отправки, те же для A5, U9, U9a):
  | Поле | Пусто или неверно | Слишком длинно |
  |---|---|---|
  | E-mail | «Zadejte platný e-mail.» | то же |
  | Jméno a příjmení | «Zadejte jméno a příjmení.» | «Jméno a příjmení mohou mít nejvýš 100 znaků.» |
  | Heslo, Nové heslo | «Heslo musí mít alespoň 10 znaků.» | «Heslo může mít nejvýš 128 znaků.» |
  | Неизвестное поле из `details.issues` | «Zkontrolujte tento údaj.» | |
- a11y индикатора длины: «Heslo musí mít alespoň 10 znaků» → «Heslo má alespoň 10 znaků».

#### A3 Ověření e-mailu (и A6 в листе-гейте)
- **Структура:** `title1` «Zkontrolujte e-mail»; `callout` «Poslali jsme 6místný kód na **{email}**.
  Platí 15 minut.»; `CodeInput` 6 ячеек (`oneTimeCode`, `number-pad`, вставка, автоотправка);
  «Poslat kód znovu» (`POST /auth/email/verify/request`; неактивна 60 s «Poslat znovu za 0:42»);
  `TextButton` «Ověřím později» (только A3: вход уже выполнен).
- **Ошибки (`POST /auth/email/verify/confirm`):** `invalid_code` → ячейки `danger` + «Kód není správný.»
  + haptic warning; `code_expired` → «Platnost kódu vypršela. Pošlete si nový.»; `too_many_attempts` →
  «Příliš mnoho pokusů. Pošlete si nový kód.»; `rate_limited` на повторную отправку → «Další kód můžete
  poslat za {N} min.». Успех → haptic success, закрыть, выполнить отложенное действие.
- a11y поля кода: «Šestimístný kód».
- **A6 отличается от A3 одним:** лист открывается спустя любое время после регистрации, а сам код не отправляет.
  Обещать «Poslali jsme… Platí 15 minut» нельзя. `title2` «Nejdřív ověřte e-mail»; `callout` «Zadejte 6místný kód,
  který přišel na **{email}**. Nemáte ho, nebo už neplatí? Pošlete si nový.»; `CodeInput`; `TextButton` «Poslat kód»
  (без начального ожидания). После отправки текст и кнопка становятся как в A3. Сам лист код не шлёт: лимит
  3 письма за 15 минут легко израсходовать, открывая и закрывая его.
- **Письма** (простой текст, утверждено): тема «Ověřovací kód SoleCheck» и «Kód pro nastavení nového hesla»; тексты —
  `apps/api/src/server/notify/mail-templates.ts`.

#### A4 Zapomenuté heslo / A5 Nové heslo
- A4: «Zadejte e-mail k účtu. Pošleme vám kód pro nastavení nového hesla.» → «Poslat kód»
  (`POST /auth/password/forgot`, всегда 202) → «Pokud účet existuje, kód je na cestě.» → A5.
  `title1` «Zapomenuté heslo». `rate_limited` → «Další kód můžete poslat za {N} min.»
- A5: `title1` «Nové heslo»; `callout` «Zadejte kód, který přišel na **{email}**, a zvolte nové heslo.»; `CodeInput`;
  `TextButton` «Poslat kód znovu» (`POST /auth/password/forgot` на тот же адрес, ожидание 60 с, как в A3: ошибки
  кода просят «Pošlete si nový», значит, действие должно быть на этом экране); «Nové heslo» (10–128, подсказка
  «Alespoň 10 znaků») → «Nastavit heslo» (`POST /auth/password/reset`) → A1 с тостом
  «Heslo změněno. Přihlaste se.» (сервер отзывает все сессии). Ошибки кода — как в A3; код неполный → «Zadejte
  6místný kód.»; `weak_password` → под полем, как в A2. Экран открыт без адреса → A4.

### 6.2 Каталог (C1–C6)

#### C1 Katalog (таб)
- **Назначение:** найти пару; главный экран.
- **Структура:**
  1. Шапка (скроллится): словесный знак «Sole**Check**» (Check на лайме, `radius.xs`); справа `IconButton`
     `bookmark` «Uložené filtry».
  2. `SearchField` 44 «Hledat model, značku, SKU…» (`q`, 2–80 символов, без пробелов по краям; один символ запрос не
     меняет; `returnKeyType="search"`, без автокоррекции); справа `IconButton` фильтра 44×44
     (`sliders-horizontal`, `bg.inverse`) с лайм-бейджем числа активных фильтров. Число = число чипов из п. 3;
     поиск и сортировка не считаются. a11y «Filtr, 6 aktivních» (плюралы § 11.1), без фильтров «Filtr».
  3. Чипы активных фильтров (горизонтальный скролл, «×» на каждом; «Zrušit vše» при ≥ 2). По чипу на каждое
     значение, порядок секций C2: «Nike» · «Dunk Low Panda» · «EU 43» (или «US 9,5») · «1 500 – 6 000 Kč» / «od 1 500 Kč» /
     «do 6 000 Kč» · «Nové» · «AI stav 8+» · «Černá» · «Běh» · «Dámské» · «2020 – 2024» / «od 2020» / «do 2024».
     Снятая марка снимает и свои модели.
  4. Итог: «**128 párů**» (`total` первой страницы, плюралы § 11; на следующих страницах `total = null`, число не
     меняем); справа `TextButton` «Řadit: Nejnovější» + `chevron-down` 16.
  5. Сетка `ListingCard` в 2 колонки, gap 12, `FlashList`, бесконечная прокрутка по `nextCursor`.
- **При скролле:** поиск и фильтр прилипают к верху, логотип уходит.
- **Состояния:**
  | Состояние | Вид |
  |---|---|
  | Загрузка, смена поиска, фильтра или сортировки | 6 скелетон-карточек, итог — скелетон-строка, список к началу. Новый итог объявляется скринридеру («128 párů») |
  | Пусто без фильтров и поиска | `EmptyState` `package-open` «Zatím tu nic není» / «Buďte první, kdo nabídne pár.» / «Prodat boty» |
  | Пусто с фильтрами | `EmptyState` `search-x` «Nic jsme nenašli» / «Zkuste upravit filtr nebo hledaný výraz.» / «Zrušit filtry» (поиск остаётся) |
  | Пусто только с поиском | то же, но «Zkuste jiný výraz.» / «Zrušit hledání» |
  | Карточка с `isReserved` | бейдж «Rezervováno» на фото (`warning`, иконка `clock`) |
  | Ошибка / `rate_limited` | `ErrorState` + «Zkusit znovu» |
  | Офлайн | баннер + кэш последней выдачи; без кэша — `EmptyState` `wifi-off` «Katalog se načte, až budete online.» |
- **Жесты:** pull-to-refresh; тап по карточке → C5; прокрутка прячет клавиатуру. «Prodat boty» → таб Prodat.

#### C2 Filtr (лист, large detent)
- **Структура:** граббер; `IconButton` `x` «Zavřít»; «Filtr» `title2` + `TextButton` «Vymazat vše»; секции (заголовок `title3`,
  сводка `subhead` справа); липкая панель: `Button secondary` «Uložit» (`bookmark-plus`) + `Button
  primary` «Zobrazit 128 párů» (`total`, debounce 300 ms; во время пересчёта «Zobrazit…» со спиннером).
- **Секции** (значения — из `GET /catalog/facets`, кэш 60 s):
  1. **Značka** — 6 самых частых брендов чипами (`facets.brands` по `count`) + чип «+ 14» (сколько ещё) → все бренды.
     Это второй экран внутри того же листа, не маршрут: «‹» `title2` «Značka», `SearchField` «Hledat značku»,
     чекбоксы с числом объявлений; системный «назад» возвращает к секциям. Сводка «Vybráno 2». (`brand[]`, до 20)
  2. **Model** — без выбранной марки строка disabled с `footnote` «Nejdřív vyberte značku.» С маркой — такой же второй
     экран «Model»: `SearchField` «Hledat model nebo SKU» и чекбоксы «{model} {colorway}» + `footnote` SKU из
     `GET /products?brand[]=&q=`; до ввода — `sort=popular`. Мультивыбор до 20 (`productId[]`), выбранные — чипами с «×».
     Пусто — «Nic jsme nenašli».
  3. **Velikost** — `SegmentedControl` «EU · US · UK» (по умолчанию из настроек) + сетка `SizeChip` 6 в ряд,
     мультивыбор (до 20). EU-значения — `facets.sizesEu`. US/UK-значения — те же
     `sizesEu`, пересчитанные `fromEu` из `packages/domain` для выбранных марок (не выбраны — таблица по умолчанию),
     мужские и женские вместе, без повторов, по возрастанию. На сервер уходит выбранное как есть, он пересчитывает по
     бренду и полу каждой пары (`size[]` + `sizeSystem`, D23). Смена системы снимает выбранные размеры: у US 9
     нет одного EU-значения. Подсказка при US/UK без бренда: «US a UK
     velikosti se mezi značkami liší, výsledky přepočítáme podle značky.»
  4. **Cena** — `RangeSlider` в границах `facets.price`, округлённых до 100 Kč наружу, шаг 100 + поля «Od» / «Do»
     (`number-pad`, «Kč»). Ручка на краю = границы нет (параметр не шлём, чипа нет). «Od» больше «Do» → при уходе
     из поля меняем местами. `min = max` → слайдер скрыт, поля остаются.
  5. **Stav** — `SegmentedControl` «Vše · Nové · Nošené» (`condition`).
  6. **AI známka stavu** — `Slider` 1–10, «min. 8 / 10» или «Libovolná» (`minAiScore`; значение 1 = «Libovolná»,
     параметр не шлём); под ним `footnote` «8 = velmi dobrý stav» по уровням § 8.6.
  7. **Barva** — 13 `ColorSwatch` (`PrimaryColor`: bílá, černá, šedá, béžová, hnědá, červená, oranžová,
     žlutá, zelená, modrá, fialová, růžová, vícebarevná — кружок из 4 секторов, не градиент), мультивыбор, подпись
     `caption` под каждым; цвета, которых нет в `facets.colors`, приглушены. API принимает до 12 цветов: выбраны все
     13 — параметр не шлём, это то же самое.
  8. **Kategorie** — чипы, мультивыбор: «Lifestyle · Běh · Basketbal · Skate».
  9. **Pohlaví** — чипы, мультивыбор: «Pánské · Dámské · Unisex · Dětské».
  10. **Rok vydání** — два `Select` «Od» / «Do» (`releaseYearMin/Max`): «Libovolný» и годы из `facets.releaseYears`;
      `null` в границах → секция скрыта.
- **Состояния:** `total = 0` → кнопка disabled «Žádné páry neodpovídají» + подсказка «Zkuste zmírnit
  filtr»; ошибка счётчика → «Zobrazit výsledky» без числа; фасеты грузятся → скелетоны секций; фасеты не
  загрузились → `ErrorState` в листе + «Zkusit znovu»; офлайн → «Zobrazit výsledky» disabled + «Vyžaduje
  připojení», без кэша фасетов `EmptyState` `wifi-off` «Filtr se načte, až budete online.»
- **Черновик:** изменения живут в листе, C1 меняется только после «Zobrazit». Свайп вниз, «×» и системный «назад»
  закрывают без применения и без Alert «Zahodit změny?» (исключение из § 8.9: терять тут почти нечего).
- «Vymazat vše» очищает черновик без Alert, тост «Filtr vymazán · Zpět» возвращает его.
- «Uložit» сохраняет черновик, лист остаётся открытым, тост «Filtr uložen»; ничего не выбрано → disabled; такой же
  уже сохранён → тост «Tento filtr už máte uložený», копию не создаём. Поиск и сортировка в сохранённый фильтр не
  входят.

#### C3 Řazení (лист, medium)
Радио: «Nejnovější» (`newest`, по умолчанию) · «Nejlevnější» (`price_asc`) · «Nejdražší» (`price_desc`) ·
«Nejvyšší AI známka» (`ai_desc`). `title2` «Řazení», строки `ListRow` с `check` у выбранной, роль `radio`. Выбор
применяется сразу и закрывает лист; выбранное держится до закрытия приложения.

#### C4 Uložené filtry (лист, medium)
Строки: автоназвание («Nike, Jordan · EU 43 · do 6 000 Kč»), `footnote` «Uloženo 12. 3.». Тап — применить.
Удаление: `IconButton` `trash-2` в строке («Smazat filtr {název}»), на iOS ещё и свайп → Alert «Smazat uložený filtr?» /
«Tuto akci nelze vrátit.» / «Smazat» · «Zrušit». Применение заменяет текущий фильтр, сбрасывает поиск и закрывает лист.
Новые сверху. **Автоназвание:** первые три части из марок, моделей, размеров, цены, затем остальных секций,
через « · »; внутри части — через запятую, больше двух значений — «Nike, Jordan +2»; частей больше трёх — «… a další».
Пусто: `EmptyState` `bookmark` «Žádné uložené filtry» /
«Nastavte filtr a uložte si ho tlačítkem Uložit.» Лимит 10 (при «Uložit» в C2) → Alert «Máte 10 uložených filtrů» /
«Smažte některý starší.» / «Zobrazit uložené» (→ C4) · «Zrušit».

#### C5 Detail inzerátu
- **Структура** (`GET /listings/{id}`):
  1. Галерея 6 фото (`photos[]`, `position`), 4:3, `cover`, ≤ 55 % экрана; пагинатор «1 / 6» `caption` на пилюле
     `bg.raised` справа внизу; a11y «Fotka 1 ze 6, Bok» (названия ракурсов § 11.3).
     Поверх — круглые кнопки на `bg.raised` level1. Тап → C6.
  2. Мета `subhead` secondary: «{brand} · SKU {sku}», справа `Badge` «Nové» / «Nošené».
  3. `title1` «{model} „{colorway}“».
  4. `priceLarge` «5 890 Kč»; справа `footnote` «+ doprava 100 Kč» (`shippingFeeCzk` из `/config`).
     `/config` ещё не загружен → строки о доставке нет.
  5. Размер: `bodyStrong` «Velikost EU 43» + `footnote` «US 9,5 · UK 8,5» (выбранная система первой; пересчёт
     `fromEu` по бренду и `product.gender`).
  6. **AI-карта** (`AICard public` из `aiCard`, § 8.6).
  7. Описание (свёрнуто до 4 строк, «Zobrazit více»); пусто — секция скрыта.
  8. Продавец: `Avatar` (инициалы) + имя `bodyStrong` (`seller.name`) + `footnote` «Na SoleCheck od 2026»
     (`memberSinceYear`). Не нажимается, рейтинга и «online» нет (D1).
  9. Параметры модели: Kategorie, Pohlaví, Barva, Rok vydání (нет `releaseDate` → строки нет).
  10. «Další nabídky tohoto modelu» (`otherSizes[]`): горизонтальная лента карточек без фото (API его не даёт),
      ширина 120, `bg.raised`, контур `border.default`: «EU 42,5» `bodyStrong`, «5 490 Kč» `price`, «Nošené» `footnote`.
      Тап → C5 того объявления. Пусто → секции нет.
  11. Липкая панель: `Button secondary` «Napsat prodejci» + `Button primary` «Přidat do košíku».
- **Варианты:**
  | Ситуация | Нижняя панель / вид |
  |---|---|
  | Пара уже в корзине | primary → «V košíku · Zobrazit» (→ K1) |
  | `isReserved` | `Badge warning` «Rezervováno» у цены; primary disabled + `footnote` «Někdo tento pár právě kupuje. Pokud platbu nedokončí, za několik minut se uvolní.» |
  | `isOwn`, `active` | «Upravit» (secondary → меню: «Cena a popis» — лист с полями, `PATCH` с `If-Match`; «Fotky» — Alert «Upravit fotky? Inzerát zmizí z katalogu, dokud ho AI znovu nezkontroluje.» → `POST …/reopen` → P3) + «Stáhnout z prodeje» (Alert «Stáhnout inzerát z prodeje? Kupující ho přestanou vidět. Později ho můžete upravit a vrátit do prodeje.» → `POST …/withdraw`; `reserved` → тост «Inzerát se právě kupuje, teď ho stáhnout nelze.») |
  | `isOwn`, `withdrawn` | `Badge` «Staženo z prodeje»; «Upravit a vrátit do prodeje» (`POST …/reopen` → P4 со всеми данными → новая проверка) + «Smazat» |
  | `isOwn`, другие статусы | панель «Stav: {статус}» + кнопка к P5 / U4 |
  | `sold` | `Banner info` «Tento pár je prodaný.» вместо панели; AI-карта остаётся |
  | `aiCard.reviewedByHuman` | в AI-карте бейдж «Ověřeno ručně» и подвал «Zkontrolováno týmem SoleCheck» |
  | 404 | `ErrorState` `eye-off` «Inzerát není dostupný» / «Zpět do katalogu» |
- **Состояния:** загрузка — скелетон галереи, 4 строк и AI-карты; фото не загрузилось — `bg.photo` +
  `image-off`; офлайн — кэш, CTA disabled «Vyžaduje připojení»; `version_conflict` при правке → «Inzerát
  se mezitím změnil. Načetli jsme aktuální verzi.» и перезагрузка.
- **Жесты:** горизонтальный свайп галереи; edge-swipe назад работает в зоне 20 pt от края.

#### C6 Galerie (fullScreenModal)
Чёрный фон в обеих темах, `contain`, пинч до 4×, двойной тап 1× ↔ 2,5×, свайп вниз закрывает (при reduce
motion без параллакса), «Zavřít» видна всегда. Подпись «Bok · 1/6». Если у ракурса есть вады
(`defects[].angle`) — список под фото («Zvrásnění špičky · drobná», слова § 8.6). Открывается на фото, с которого
пришли. Пока грузится `url`, показан `thumbUrl`; не загрузилось → `image-off` + «Zkusit znovu». Со скринридером:
фокус на «Zavřít», листание — действием `adjustable` на фото.

### 6.3 Продажа (P0–P5)

Шапка шагов: «×» (выйти, черновик остаётся) или «‹», «Nový inzerát · krok 2 ze 4», `Stepper` из 4.
Черновик создаётся на сервере после P2 (`POST /listings`), правки — `PATCH` с `If-Match: version`.

#### P0 Prodat (таб)
- `title1` «Prodat boty»; `callout` «Nafoťte 6 fotek. AI odhadne pravost a stav a váš inzerát dostane AI
  kartu.»; три шага-иконки (`camera` «6 fotek» · `scan-search` «AI kontrola» · `badge-check` «Inzerát s AI
  kartou»); `Button accent` «Nový inzerát» (гейты A0 → A6).
- Секция «Rozpracované» (`GET /me/listings?status=draft`): миниатюра или силуэт, модель, «Chybí 2 fotky»,
  удаление свайпом/долгим тапом (Alert → `DELETE`).
- Секция «Na kontrole» (если `pendingAiChecks > 0`): строки со статусом → P5.

#### P1 Model
- `SearchField` автофокус «Hledat model nebo SKU» → `GET /products?q=` (от 2 символов). Строка: фото модели
  или **силуэт** (D20) 56, «Nike Dunk Low», `footnote` «Panda · DD1391-100». До ввода — первая страница
  каталога моделей. Архивные модели не показываются; `product_archived` при создании → «Tento model už
  nelze prodávat.»
- Пусто: `EmptyState` `search-x` «Model v katalogu zatím není» / «Katalog modelů průběžně doplňujeme.
  Zkuste hledat podle SKU z krabice.»

#### P2 Detaily
- Карточка модели + «Změnit».
- **Velikost (EU)** — сетка `SizeChip` 35–48 шагом 0,5 (одиночный выбор; «Jiná velikost» → поле 16–52),
  подсказка «US 9,5 · UK 8,5 pro Nike».
- **Stav** — «Nové · Nošené» (обязательно, без значения по умолчанию).
- **Cena** — `Input` `number-pad`, «Kč», пробелы при вводе; «Kupující zaplatí {cena} Kč + doprava 100 Kč.
  Celá částka připadne vám.» (D15). Диапазон 100–500 000: «Cena musí být mezi 100 a 500 000 Kč».
- **Popis** — `TextArea` необязательно, 0/1000, «Např. nošené dvakrát, bez vad, původní tkaničky.»
- «Pokračovat» → `POST /listings` (или `PATCH`); disabled, пока нет размера, состояния, цены (тап по
  disabled — скролл к первому пустому полю).

#### P3 Fotky
- `title2` «Nafoťte 6 povinných fotek»; `footnote` «Dobré světlo, celá bota v záběru, bez filtrů.»
- Сетка 2×3 `PhotoSlot`: «Bok», «Špička», «Pata», «Podrážka», «Štítek», «Krabice». Пустой — контурная
  схема ракурса, `camera`. Тап → «Vyfotit» / «Vybrat z galerie» / (заполнен) «Zobrazit» · «Nahradit» · «Odebrat».
- **Каждое фото загружается сразу:** на устройстве 1600 px + превью 480 px, JPEG, без EXIF →
  `PUT /listings/{id}/photos/{angle}`. Прогресс на слоте; ошибка → «Zkusit znovu»; `payload_too_large` →
  «Fotka je příliš velká»; `unsupported_media_type` → «Tento formát nepodporujeme, vyfoťte ji znovu».
- Подсказки: «Štítek» — «Štítek je uvnitř boty na jazyku. Musí být čitelné SKU a velikost.»; «Krabice» —
  «Bez krabice? Vyfoťte boty na neutrálním pozadí s viditelným štítkem.» (D6).
- Счётчик «4 ze 6»; «Pokračovat» активна при 6/6 загруженных.
- Если черновик вернулся из проверки с `angleChecks` (`warn`/`unusable`) — на слоте угловой бейдж
  `warning` `!` и `noteCs` под сеткой («Podrážka: fotka je rozmazaná»).
- **Разрешения:** при первом тапе; отказ → лист «Povolte přístup k fotoaparátu v Nastavení» + «Otevřít Nastavení».

#### P4 Souhrn
- Сводка: миниатюры (тап → P3), модель, размер, состояние, цена, описание; «Upravit» у каждого блока.
- `Banner info`: «Po odeslání fotky zkontroluje AI. Během kontroly je nelze měnit.»
- `Button accent` «Odeslat ke kontrole» → `POST /listings/{id}/submit` (202) → P5 (replace).
- **Ошибки:** `photos_incomplete` → «Chybí některé fotky» и переход в P3; `ai_daily_cap` → `Banner warning`
  «Dnešní limit AI kontrol je vyčerpán. Koncept zůstane uložený, zkuste to zítra.»; `email_not_verified` → A6.

#### P5 Výsledek kontroly (`sell/result/[listingId]`)
Данные: `GET /listings/{id}` (`latestAiCheck`) + WS `ai_check.updated`, иначе опрос каждые 5 s, пока экран
открыт. Шапка «Výsledek AI kontroly», «Hotovo» (→ U4).

| Статус (`latestAiCheck.status`) | Вид |
|---|---|
| **queued** | Иллюстрация-скан: 6 миниатюр, лаймовая линия (reduce motion — статично). `title2` «Kontrolujeme vaše fotky» / «Obvykle to trvá do minuty. Můžete aplikaci zavřít, dáme vám vědět.» Шаги: ✓ «Fotky nahrány» · ◌ «Čeká ve frontě» · ○ «Výsledek». `TextButton` «Zrušit odeslání» (Alert → `POST …/unsubmit` → P3). Android: предложение включить уведомления. |
| **running** | То же, шаг «AI analyzuje pravost a stav»; «Zrušit odeslání» скрыта. |
| **completed** (листинг `active`) | Haptic success. `VerdictBadge` «Ověřeno AI» + `title1` «Inzerát je zveřejněn»; `AICard seller` (с `angleChecks` на миниатюрах и `summaryCs`); `Button primary` «Zobrazit inzerát», `TextButton` «Prodat další pár». |
| **needs_review** (любая причина, включая `ai_failed`) | Иконка `user-round-search` в `warning.subtle`; `title2` «Čeká na ruční kontrolu» / «Inzerát zkontroluje člověk z týmu SoleCheck. Dáme vám vědět.» Без чисел и причин (D4). |
| **reviewed** + листинг `active` | как completed, бейдж «Ověřeno ručně». |
| **reviewed** + листинг `rejected` | Иконка `shield-x` в `danger.subtle`; `title2` «Inzerát neprošel kontrolou»; «Důvod: {reviewNote}»; советы «Co zkusit: ostřejší fotky, čitelný štítek, celá bota v záběru»; `Button primary` «Upravit a zkusit znovu» (`POST …/reopen` → P3), `TextButton` danger «Smazat inzerát» (Alert → `DELETE`). |
| **failed** | (объявление отозвано во время проверки) → редирект в U4. |
| ошибка загрузки | `ErrorState` + «Zkusit znovu». |

### 6.4 Сообщения (M1–M3)

#### M1 Zprávy (таб)
- `GET /conversations`. `ConversationRow` 72: миниатюра пары 48 с аватаром собеседника в углу; имя
  `bodyStrong` + время («14:07», «včera», «12. 3.»); `footnote` — `listing.title`; последнее сообщение
  («Vy: …», «Fotka» с иконкой `image`, «Zpráva byla skryta»). `unreadCount > 0`: `semibold` + лайм-точка с
  контуром + a11y «{N} nepřečtené». Метка роли `myRole`: «Kupuji» / «Prodávám».
- Статус объявления в строке, если не `active`: «Prodáno» / «Staženo».
- **Пусто:** `EmptyState` `message-circle` «Zatím žádné zprávy» / «Napište prodejci přímo z detailu
  inzerátu.» / «Procházet katalog». **Гость:** приглашение войти. **Офлайн:** кэш + баннер.

#### M2 Chat
- **Шапка:** «‹», аватар-инициалы + имя собеседника `title3`; справа `IconButton` `ellipsis` → «Zobrazit inzerát».
- **Карточка пары** (под шапкой, сворачивается при скролле): миниатюра, `listing.title`, «EU 43 · AI 9/10 ·
  **5 890 Kč**», `Button sm primary` «Koupit» (только покупателю, `active` и не зарезервировано; кладёт в
  корзину и открывает K1). `sold` → `Badge` «Prodáno»; `withdrawn` → «Staženo z prodeje»; по WS
  `conversation.updated` карточка обновляется без перезагрузки.
- **Лента:** разделители дат «Dnes», «Včera», «12. března»; `ChatBubble`; фото 240×240 max → полноэкранный
  просмотр; статусы своих: `clock` «Odesílá se» · `check` «Odesláno» · `check-check` «Přečteno» (`readAt`) ·
  `alert-circle` danger «Neodesláno · Zkusit znovu» (повтор с тем же `clientMessageId`). `reportedByMe` →
  `footnote` «Nahlášeno». `isHidden` → курсивом «Zpráva byla skryta moderátorem» (у обоих, WS `message.hidden`).
- **Композер:** «+» (`plus`: «Vyfotit» / «Vybrat z galerie» → `POST …/images` с прогрессом на превью-чипе),
  поле «Napište zprávu…» (до 5 строк, 0/2000), кнопка отправки 44 круг `accent.solid` + `arrow-up`
  `accent.onSolid`, disabled при пустом поле.
- **Состояния:** загрузка — 4 скелетон-пузыря; новая конверсация — подсказка «Zeptejte se na stav, další
  fotky nebo předání.»; WS отключён > 3 s — баннер `warning` «Připojování…» (отправка по REST работает);
  офлайн — композер disabled «Jste offline»; `rate_limited` — «Posíláte zprávy příliš rychle. Chvíli
  počkejte.»; `own_listing` при открытии — не показываем кнопку «Napsat prodejci» своим.
- **Клавиатура и жесты:** инвертированная лента; композер поднимается с клавиатурой; на iOS
  `keyboardDismissMode="interactive"`; долгий тап → «Kopírovat» (+ «Nahlásit zprávu» для чужих). Haptic light
  при отправке. Открытие и новые входящие при видимой ленте → `POST …/read`.

#### M3 Nahlásit zprávu (лист)
«Nahlásit zprávu» + цитата; радио «Proč?»: «Spam» (`spam`) · «Urážky nebo obtěžování» (`abuse`) · «Pokus o
podvod» (`scam`) · «Jiné» (`other`); `TextArea` «Poznámka (nepovinné)» 0/500; `footnote` «Zprávu uvidí
administrátor SoleCheck. Odesílatel se o nahlášení nedozví.»; `Button danger` «Nahlásit». Успех (201 или 200
повтор) → тост «Zpráva nahlášena».

### 6.5 Корзина и оформление (K1–K5)

#### K1 Košík (таб, гостю тоже)
- Корзина хранится локально (AsyncStorage, до 20 пар). При открытии — `POST /checkout/quote` (гостю тоже).
- `title1` «Košík»; группы `groups[]`: заголовок `subhead` «Prodává {seller.name}»; `CartItem`: фото 72,
  название, «EU 43 · Nošené · AI 9/10», цена, `IconButton` `trash-2` «Odebrat» (тост «Odebráno · Zpět»).
- Итог (липкая панель): «Zboží 8 340 Kč», «Doprava 2 × 100 Kč» + `footnote` «Každý prodejce posílá
  zvlášť.» (`shippingCzk`), «**Celkem 8 540 Kč**» (`totalCzk`); `Button primary` «Pokračovat k doručení»
  (гейты A0 → A6).
- **Недоступные** (`unavailable[]`): строка приглушена, вне итога, `Badge` по причине: `sold` «Prodáno» ·
  `reserved` «Rezervováno» (+ «Zkuste to za pár minut») · `not_active` / `not_found` «Už není v nabídce» ·
  `own_listing` «Váš inzerát». Кнопка активна, если осталось что купить.
- **Больше 999 999 Kč** (`totalCzk`, предел Stripe): в липкой панели `Banner warning` «Najednou lze zaplatit
  nejvýše 999 999 Kč. Rozdělte nákup.», кнопка disabled.
- **Состояния:** пусто → `EmptyState` `shopping-bag` «Košík je prázdný» / «Procházet katalog»; ошибка
  quote → цены из локального кэша + `Banner warning` «Ceny se nepodařilo ověřit»; офлайн → кнопка disabled.

#### K2 Doručení
- Шапка «Doručení», «krok 1 ze 2».
- **Způsob doručení:** три `RadioCard` с логотипами (`shippingMethods` из `/config`): «Zásilkovna —
  výdejní místo nebo Z-BOX», «PPL — Parcelshop nebo Parcelbox», «Balíkovna — pobočka nebo box»; справа
  «100 Kč za prodejce». Только пункты выдачи (D10).
- **Výdejní místo:** «Vybrat výdejní místo» (`map-pin`) → K3. Выбрано → название и адрес, «Změnit».
  При нескольких продавцах — `footnote` «Všichni prodejci pošlou zásilku na toto místo.»
- **Kontakt pro dopravce** (все поля обязательны): «Jméno a příjmení», «Telefon» (+420, E.164; подсказка
  и ошибка как в U9), «E-mail» — из `GET /me`; чекбокс
  «Uložit telefon do profilu» (→ `PATCH /me`).
- «Pokračovat k platbě»; причина disabled под кнопкой: «Vyberte výdejní místo».

#### K3 Výdejní místo (fullScreenModal)
- Шапка «×» + «Výdejní místo · {dopravce}». Виджет перевозчика в `react-native-webview`, выбор приходит
  через `postMessage` → `pointId` + `pointLabel`.
- Загрузка — скелетон; ошибка или таймаут 15 s, нет виджета (PPL, Zásilkovna без ключа) или «Zadat adresu
  ručně» под картой → **ручной ввод** (D11): `Banner info` «Zadejte adresu výdejního místa ručně.», а если
  карта была и не загрузилась — «Mapu se nepodařilo načíst. Zadejte adresu výdejního místa ručně.»; `TextArea`
  «Název a adresa výdejního místa» (5–300 символов, пример «Z-BOX Praha 6, Evropská 120») + «Použít toto
  místo» (`pointId = null`). Отказ геолокации — виджет работает через поиск «Zadejte město nebo PSČ».

#### K4 Souhrn a platba
- «krok 2 ze 2». Блоки: заказы по продавцам (миниатюры, «Prodejce {jméno}: 5 890 Kč + doprava 100 Kč»),
  доставка (перевозчик, пункт, контакт, «Změnit»), итог «Celkem 8 540 Kč».
- `footnote` `lock`: «Platba kartou přes Stripe. Údaje o kartě SoleCheck neukládá.»
- `Button accent` «Zaplatit 8 540 Kč» → `POST /checkout` (`Idempotency-Key`, `expectedTotalCzk`) → сразу
  Stripe PaymentSheet (`clientSecret`, `merchantDisplayName: SoleCheck`, тема по приложению,
  `appearance.colors.primary = action.primary`, локаль `cs`).
- **Резерв (D24):** после `201` над кнопкой `Banner info` с таймером до `payment.expiresAt`: «Páry máte
  rezervované ještě **19:42**». Таймер — `tabular-nums`, обновление раз в секунду, a11y объявляет только
  на 5:00 и 1:00. Если PaymentSheet закрыт без оплаты — остаёмся в K4: «Zaplatit 8 540 Kč» (повторно
  открывает тот же PaymentSheet) + `TextButton` «Zrušit platbu» (`POST /payments/{id}/cancel`). Уход с
  экрана назад → Alert «Zrušit platbu? Rezervace párů se uvolní.» → cancel. Таймер 0:00 → Alert «Rezervace
  vypršela. Zkontrolujte košík a zkuste to znovu.» → K1.
- **Ошибки `POST /checkout`:** `listing_unavailable` → Alert «Některé páry už nejsou k dispozici» → K1
  (недоступные помечены по `details.listingIds`; так же при расхождении `expectedTotalCzk` — «Cena se
  změnila»); `own_listing` → то же; `payment_provider_error` → `Banner danger` «Platební brána teď
  neodpovídá. Nic jsme vám nestrhli, zkuste to za chvíli.»; `payment_too_large` → `Banner danger` с текстом из K1; `rate_limited` → «Zkuste to za chvíli»;
  `email_not_verified` → A6. Отказ карты показывает сам PaymentSheet.
- **Ошибка PaymentSheet** → `GET /payments/{id}?verify=true`: оплата уже прошла или идёт → K5; иначе `Banner
  danger` «Platbu se nepodařilo dokončit. Zkuste to znovu.», резерв остаётся.

#### K5 Výsledek platby
- Опрос `GET /payments/{id}` до 30 s.
- **succeeded:** `circle-check` на `success.subtle`, `title1` «Zaplaceno. Děkujeme!»; номера всех заказов этой
  оплаты («SC-10234 · prodejce Tomáš», «SC-10235 · prodejce Eva»: одна оплата = заказ на каждого продавца); «Prodejce pár odešle na výdejní místo. Stav sledujte v Moje nákupy.»;
  `Button primary` «Zobrazit objednávku» (одна) / «Moje nákupy» (несколько); `TextButton` «Pokračovat v
  nákupu». Купленные пары удаляются из корзины. Haptic success.
- **processing / requires_payment:** спиннер «Ověřujeme platbu…».
- **> 30 s без результата:** «Platbu ještě ověřujeme. Jakmile ji banka potvrdí, objednávka se objeví v Moje
  nákupy.» + «Moje nákupy».
- **canceled:** «Platba byla zrušena. Nic jsme vám nestrhli.» + «Zpět do košíku».
- Свайп назад отключён.

### 6.6 Аккаунт (U1–U10)

#### U1 Účet (таб)
- **Гость:** `title1` «Účet» + блок Google (кнопка, баннер ошибки, строка согласия, A0) → «Přihlásit se e-mailem» →
  «Nemáte účet? Vytvořit účet».
- **Профиль не загрузился:** `Banner warning` «Profil se nepodařilo načíst.» + «Zkusit znovu».
- **Вошёл:** `Avatar` 56 + имя `title2` + e-mail `footnote`; если `emailVerified = false` — `Banner warning`
  «E-mail není ověřený» + «Ověřit» (A6). Группы `ListRow`:
  - **Nákupy:** «Moje nákupy» (бейдж «{ordersInTransit} na cestě»)
  - **Prodej:** «Moje inzeráty» (`activeListings`), «Moje prodeje» (бейдж warning «{salesToShip} k odeslání»), «Peněženka»
    (значение `availableCzk`, если > 0)
  - **Zprávy:** «Konverzace» → таб Zprávy (ТЗ: конверсации в аккаунте)
  - **Administrace** (admin): бейдж суммы `adminQueues`
  - **Účet:** «Osobní údaje», «Nastavení»

#### U2 Moje nákupy
`GET /orders?role=buyer`. `OrderRow`: миниатюры, «Objednávka SC-10234 · 12. 3. 2026» (`displayNumber`), «Prodejce
{jméno}», `StatusBadge` (§ 11.3), сумма. Сегмент «Aktivní · Dokončené» (`new`,`shipped` / `delivered`,
`cancelled`). Пусто: «Zatím jste nic nekoupili» / «Procházet katalog»; если пуст только сегмент — «Žádné aktivní
nákupy» / «Žádné dokončené nákupy». Дата — по § 11.1 (год только у прошлых лет).

#### U3 Detail objednávky / U6 Detail prodeje (один компонент, режим по `myRole`)
- `StatusTimeline`: «Zaplaceno {paidAt}» → «Odesláno {shippedAt}» (+ «Číslo zásilky {trackingNumber}» с
  копированием, если есть) → «Doručeno {deliveredAt}». Отмена: `x` «Zrušeno {cancelledAt}» + причина
  (§ 11.3) и `cancelNote`; «Peníze vráceny {refundedAt}». При `deliveredBy = auto` — «Doručeno (potvrzeno
  automaticky)» + «Peníze vrátíme na kartu» при `refunded`.
- Блоки: пары (`items[]`), доставка (перевозчик, `shippingAddress`), сумма (zboží, doprava, celkem).
- **Покупатель:** «Napsat prodejci»; при `shipped` — `Button primary` «Potvrdit převzetí» → Alert «Potvrdit
  převzetí? Potvrďte, až budete mít boty v ruce. Prodejci se tím uvolní peníze.» → `POST
  …/confirm-delivery`; под кнопкой `footnote` «Pokud převzetí nepotvrdíte, potvrdíme ho automaticky
  {autoDeliveryAt}.» Покупатель отменить заказ не может (D13): `footnote` «S problémem se obraťte na prodejce v chatu.»
- **Продавец:** блок «Kam poslat»: перевозчик, пункт, получатель (`recipient`: имя, телефон, e-mail) с
  копированием. При `new`/`paid` — `Button primary` «Označit jako odeslané» → лист «Číslo zásilky
  (nepovinné)» (буквы, цифры, пробел, дефис) → «Potvrdit odeslání» (`POST …/ship`). При `shipped` —
  «Peníze se uvolní po převzetí, nejpozději {autoDeliveryAt}.» При `delivered` — «Peníze jsou v peněžence.» и
  кнопка «Peněženka» → U7.
  «Napsat kupujícímu» — открывает существующую конверсацию по этой паре; если покупатель ещё не писал,
  кнопки нет (конверсацию создаёт только покупатель). Отменить заказ продавец не может (D13):
  `footnote` «Nemůžete pár odeslat? Napište kupujícímu, objednávku může zrušit jen podpora SoleCheck.»
- `invalid_state` на действиях (заказ изменился) → тост «Objednávka se mezitím změnila» + перезагрузка.

#### U4 Moje inzeráty
- Сегменты-чипы (`GET /me/listings?status=`): «Aktivní · Na kontrole · Koncepty · Zamítnuté · Stažené ·
  Prodané» с числами.
- Строка: фото, модель, «EU 43 · 5 890 Kč», `StatusBadge`; active — «AI 9/10»; checking — по `aiCheckStatus`.
- Тап: active/sold/withdrawn → C5 владельца; checking/rejected → P5; draft → P2/P3.
- Меню (свайп/долгий тап): active — «Upravit cenu a popis», «Upravit fotky» (reopen → P3), «Stáhnout z
  prodeje»; withdrawn — «Upravit a vrátit do prodeje» (reopen → P4); rejected — «Upravit a zkusit znovu»
  (reopen → P3); draft/rejected/withdrawn — «Smazat» (Alert «Smazat inzerát? Tuto akci nelze vrátit.»;
  `invalid_state` → «Inzerát s objednávkou nelze smazat»).
- Пусто по сегменту: «Žádné aktivní inzeráty» + «Nový inzerát».

#### U5 Moje prodeje
`GET /orders?role=seller` (только оплаченные). Сегменты «K odeslání · Odeslané · Dokončené». Строка: пары,
покупатель, сумма, у `new` срок «zaplaceno dnes / včera / před 2 dny». Тап → U6. Пусто: «Nic nečeká na odeslání» /
«Žádné odeslané páry» / «Žádné dokončené prodeje».

#### U7 Peněženka
- `GET /wallet`. Карточка баланса (`bg.inverse`, `priceLarge` `text.inverse`): «K výplatě **12 480 Kč**»
  (`availableCzk`); ниже строки `footnote`: «Čeká na převzetí 5 890 Kč» (`pendingCzk`) с `ⓘ` → лист «Peníze
  za prodej připíšeme, jakmile kupující potvrdí převzetí, nejpozději 14 dní po odeslání.»; «Ve výplatě
  2 000 Kč» (`payoutReservedCzk`, если > 0).
- «Bankovní účet»: `ListRow` «IBAN •••• 1234 · {accountHolder}» → U8a; нет реквизитов → «Přidat bankovní účet».
- `Button accent` «Vybrat peníze» — состояния: `availableCzk < payoutMinCzk` → disabled + «Minimální výplata
  je 200 Kč»; открытая заявка → disabled + «Výplata {částka} se zpracovává»; иначе → U8.
- **Výplaty** (`GET /wallet/payouts`): «2 000 Kč · •••• 1234», статус (§ 11.3), `rejectReason` при отказе,
  «Reference platby: {bankReference}» при выплате; дальше первой страницы — «Zobrazit více».
- **Pohyby** (`GET /wallet/transactions`): иконка направления + знак суммы; текст — `title` («Prodej · Nike
  Dunk Low»), под ним состояние по `kind` (§ 11.3) и дата, у «Žádost o výplatu» ещё статус выплаты.
  Строка с `orderId` ведёт в U6.
- Пусто: `EmptyState` `wallet` «Zatím žádné pohyby» / «Peníze za prodané páry uvidíte tady.»

#### U8 Výplata (лист, large)
«Částka» с «Kč», по умолчанию весь `availableCzk`, `TextButton` «Vše»; `footnote` «Na účet IBAN •••• 1234.
Peníze posíláme ručně, obvykle do několika pracovních dnů.» → `Button accent` «Požádat o výplatu
{částka}» → Alert «Odeslat žádost o výplatu {částka} na účet •••• 1234?» → `POST /wallet/payouts`
(`Idempotency-Key`) → тост «Žádost o výplatu odeslána» → U7. Ошибки: `below_minimum` «Minimální výplata je
200 Kč» · `insufficient_funds` «Částka je vyšší než zůstatek» · `payout_open` «Už máte jednu žádost v
řízení» · `payout_details_missing` → U8a.

Нет сохранённого счёта — вместо строки «Na účet …» поля U8a («Číslo účtu nebo IBAN», «Majitel účtu») и чекбокс
«Zapamatovat účet» (`saveBankAccount`, по умолчанию выключен).

#### U8a Bankovní účet (лист, large)
«Číslo účtu nebo IBAN» — принимает `123456789/0800`, `19-123456789/0800` или IBAN (`CZ65 0800 0000 1920
0014 5399`, автогруппировка по 4, `autoCapitalize="characters"`); чешский номер приложение переводит в IBAN
и показывает под полем «IBAN: CZ65 0800 …», проверка mod-97 на клиенте. «Majitel účtu» (по умолчанию имя).
`footnote` «Ukládáme ho šifrovaně, zobrazujeme jen poslední 4 číslice.» → «Uložit»
(`PUT /wallet/payout-details`) → тост «Změny uloženy» → U7. `invalid_iban` → «Neplatné číslo účtu. Zkontrolujte ho.»

#### U9 Osobní údaje / U9a Změna hesla
- U9 (`PATCH /me`): «Jméno a příjmení», «Telefon» (E.164), «E-mail» (read-only, `footnote` «E-mail nelze
  změnit»), «Přihlášení: Google / E-mail a heslo» (`providers`). «Uložit» в шапке при изменениях →
  тост «Změny uloženy», назад в U1. Строка «Změna hesla» → U9a.
- Телефон: префикс «+420» в поле, пока не введён свой (`+` или `00`); подсказка «Např. 777 123 456. Zahraniční číslo
  zadejte i s předvolbou.»; ошибка «Zadejte platné telefonní číslo, např. 777 123 456.»; пустое поле удаляет номер.
- U9a только при `hasPassword`: «Současné heslo», «Nové heslo» (подсказка «Alespoň 10 znaků») → «Změnit heslo»
  (`POST /auth/password/change`) → тост «Heslo změněno. Ostatní zařízení jsme odhlásili.» Ошибки: пустое текущее →
  «Zadejte současné heslo.»; `invalid_credentials` → под «Současné heslo» «Nesprávné heslo.»; `weak_password` → под
  «Nové heslo», как в A2; `no_password` → `Banner info` «Tento účet nemá heslo, přihlašujete se přes Google.»

#### U10 Nastavení
- **Vzhled:** «Podle systému» (по умолчанию) · «Světlý» · «Tmavý».
- **Velikosti:** «EU» (по умолчанию) · «US» · «UK». Действует там, где пара известна вместе с маркой и полом, без них
  пересчёт неверен: система по умолчанию в C2, первая из пересчитанных в C5 и в подсказке P2. Карточки, корзина, чат
  и заказы показывают EU.
- Тема и размеры хранятся на устройстве и действуют сразу. До чтения темы при старте приложение ничего не рисует
  (остаётся заставка), чтобы не мелькнула другая.
- **Oznámení:** Android — «Push oznámení» (системное разрешение, `POST /me/push-tokens`; выключение отзывает токен на
  устройстве; если система больше не спрашивает, открываются её настройки); iOS (Expo Go) —
  `footnote` «Na iPhonu se novinky zobrazí, když máte aplikaci otevřenou.»
- **Právní informace:** «Obchodní podmínky», «Zásady ochrany osobních údajů» (заглушки, D2). Экран `legal/[doc]`:
  «×», `title1` с названием, `body` secondary «Znění připravujeme. Zveřejníme ho před spuštěním služby.»;
  неизвестный `doc` → заголовок «Právní informace».
- «Odhlásit se» → Alert «Odhlásit se?» / «Pro nákup, prodej a zprávy se budete muset znovu přihlásit.» /
  «Odhlásit se» · «Zrušit» → `POST /auth/logout`, затем U1 гостя.
- «Smazat účet» (danger) → лист «Smazat účet»: «Smažeme vaše jméno, e-mail a telefon a odhlásíme vás.
  Inzeráty stáhneme z prodeje. Konverzace a objednávky zůstanou kvůli druhé straně a účetnictví, místo
  jména se zobrazí „Smazaný uživatel“. Tuto akci nelze vrátit.» Подтверждение: при `hasPassword` — поле
  «Heslo»; для Google-аккаунта — «Potvrdit přes Google» (повторный вход, затем удаление). → `Button danger`
  «Smazat účet» → `DELETE /me`. Ошибки: `open_orders` «Účet teď nelze smazat: máte nedokončené objednávky.
  Dokončete je a zkuste to znovu.» · `wallet_not_empty` «Účet teď nelze smazat: v peněžence máte peníze.
  Nejdřív si je vyberte.» · `last_admin` «Účet teď nelze smazat: jste jediný administrátor.» · `invalid_credentials`
  «Nesprávné heslo.» · `rate_limited` — текст A1 «Příliš mnoho pokusů. Zkuste to za {N} min.» · `reauth_required` →
  повторный вход через Google и повтор. Вход другим Google-аккаунтом: «Vyberte stejný Google účet, kterým jste
  přihlášeni.» После удаления — U1 гостя и тост «Účet je smazaný.»; с устройства стирается всё, кроме вида
  приложения (тема, размеры).
- Внизу `footnote` «SoleCheck {verze}».

### 6.7 Админ (AD0–AD11)

Стек `admin/*`, вход из U1. Строки 56, `footnote`-метаданные. Каждое решение — с подтверждением,
`Idempotency-Key`, тостом. `invalid_state` («vyřídil jiný administrátor») → тост + обновление списка.
Каждый экран повторно загружает данные по id из списка; диплинк прямо на деталь работает только через список
(отдельных GET по id в API нет, § 12).

#### AD0 Administrace
Плитки 2×3 (`badges.adminQueues`): «Ruční kontrola **4**», «Nahlášené zprávy **2**», «Výplaty **1**»,
«Objednávky», «Uživatelé», «Katalog modelů **52**» (`adminQueues.products`). Нулевая очередь — «Vše vyřízeno» с `check`.
При `adminQueues.ledgerMismatches` > 0 над плитками `Banner` warning «Nesrovnalosti v peněženkách: {n}» (итог ночной
сверки, входит в метку таба); при нуле его нет. Плитки ведут дальше и без счётчиков: пока они грузятся — скелетон на
месте числа, при ошибке — `Banner` с «Zkusit znovu».

#### AD1 Ruční kontrola
`GET /admin/ai-reviews` (старые первыми): фото «Bok», модель, «EU 43 · 5 890 Kč», `Badge` причины
(`reviewReason`, § 11.3), «AI: pravost 84 % · stav 7/10», «čeká 3 h». Пусто: `EmptyState` `circle-check`
«Žádné inzeráty ke kontrole».

#### AD2 Detail kontroly
- Сетка 6 фото с подписями и бейджами `angleChecks` → C6 (зум — главный инструмент).
- `AICard admin`: `authenticityPct` с двумя знаками, `conditionScore`, `verdict`, вады, `summaryCs`, причина
  перевода, **«SKU na štítku: {labelSkuRead}» против «SKU v katalogu: {product.sku}»** (расхождение
  подсвечено `danger` + иконкой), `modelVersion`, `durationMs`. «Surová odpověď AI» — свёрнутый моноширинный
  блок (`rawOutput`).
- Данные объявления: модель, размер, состояние, цена, описание, продавец (имя).
- «Úprava hodnocení» (свёрнут): `NumberStepper` pravost 0–100, stav 1–10, редактируемый список вад (код,
  текст, ракурс, závažnost).
- Панель: `Button danger` «Zamítnout» → лист «Důvod zamítnutí (uvidí ho prodejce)» — чипы-заготовки
  «Nečitelný štítek», «Neodpovídá modelu», «Podezření na padělek», «Nekvalitní fotky» + `TextArea`
  (обязательно, ≤ 1000) → «Zamítnout inzerát»; `Button primary` «Schválit» → Alert «Schválit a zveřejnit?».
  Затем следующий в очереди.

#### AD3 Nahlášené zprávy / AD4 Detail hlášení
- AD3: `GET /admin/reports?status=open` (переключатель «Otevřené · Vyřízené»): текст (2 строки) или «Fotka»,
  `Badge` причины, отправитель, «nahlášeno 12. 3. 14:20».
- AD4: сообщение крупно; `context` — до 5 сообщений до и 5 после серым; причина и заметка жалобщика; участники;
  «Zobrazit inzerát». Действия: «Vyřešeno» (primary, `dismiss`), «Skrýt zprávu» (danger, `hide_message`) с
  чекбоксом «Také stáhnout inzerát z prodeje» (`blockListing` → `rejected`). Alert перед скрытием.

#### AD5 Uživatelé / AD6 Uživatel a role
- AD5: поиск «Hledat e-mail nebo jméno» (`q` ≥ 2), фильтр «Jen administrátoři»; строки: имя, e-mail, `Badge`
  «Admin», «Smazaný» (`deletedAt`).
- AD6: профиль из `AdminUser` (имя, e-mail, телефон, «registrace 12. 3. 2026», «inzerátů {listingsCount} ·
  objednávek {ordersCount}»); `SegmentedControl` «Zákazník · Administrátor» → Alert «Udělit roli
  administrátora? {jméno} získá přístup k administraci.» → `PUT …/role`; свою роль менять нельзя: контрол
  disabled + «Vlastní roli nemůžete změnit» (`own_role`).

#### AD7 Katalog modelů / AD8 Model
- AD7: `GET /products?includeArchived=true`, поиск, фильтр по бренду, переключатель «Zobrazit archivované»;
  строка: фото или силуэт 48, «Nike Dunk Low · Panda», «DD1391-100 · 2021 · {activeListingsCount} inzerátů»,
  `Badge` «Archiv». Кнопка в шапке «Přidat model».
- AD8: «Značka» (`Select` из существующих + «Nová značka»), «Model», «Barevné provedení», «Hlavní barva»
  (13 цветов), «Kategorie», «Pohlaví», «SKU» (3–30, буквы, цифры, пробел, дефис; `sku_taken` «Model s tímto
  SKU už existuje»), «Datum vydání» (необязательно), «Fotka modelu» (`PhotoSlot` одиночный, `PUT …/image`;
  пусто — силуэт). «Uložit» в шапке. Внизу переключатель «Archivovat (nelze vybrat při prodeji)». Удаления нет (D22).

#### AD9 Výplaty / AD9a Detail výplaty
- AD9: `GET /admin/payouts` (сегменты «Ke schválení · Schválené · Vyplacené · Zamítnuté»): продавец, сумма,
  «•••• 1234», дата.
- AD9a: продавец, сумма, `walletAvailableCzk`, владелец счёта; IBAN скрыт: `Button secondary` «Zobrazit IBAN»
  → `GET …/bank-details` (`footnote` «Zobrazení se zaznamená.») → IBAN группами + «Kopírovat»; номер исчезает
  при уходе с экрана. Действия: `requested` и `approved` — «Označit jako vyplacené» → лист «Reference platby z
  banky (nepovinné)» / «Zamítnout» → лист «Důvod zamítnutí» (обязательна, ≤ 300, «Uvidí ho prodejce.»);
  `requested` ещё «Schválit» (необязательный шаг) → Alert. `invalid_state` → «Tuto výplatu už vyřídil jiný
  administrátor.» Пустой список: «Žádné výplaty».

#### AD10 Objednávky / AD11 Detail objednávky
- AD10: `GET /admin/orders` с фильтрами статуса и оплаты; строка: №, покупатель → продавец, сумма, статус.
  Оплата — «Zaplacené · Vrácené», у оплаченных чипы «Vše · K odeslání · Odesláno · Doručeno». Пусто: «Žádné objednávky».
- AD11: как U3 (все блоки, обе стороны). Действия: «Označit jako odeslané» / «Označit jako doručené» (лист с
  заметкой, `POST …/status`); `Button danger` «Zrušit a vrátit peníze» (виден до
  `delivered`) → лист «Důvod zrušení» (3–300,
  обязательно, «Uvidí ho kupující i prodejce.») + чекбокс «Vrátit pár do prodeje» (по умолчанию вкл., `relistListing`) → Alert «Zrušit a vrátit peníze?» / «Kupujícímu
  vrátíme {totalCzk}.» → `POST …/cancel`. Ошибки: `funds_released` «Peníze už byly uvolněny prodejci,
  objednávku nelze zrušit v aplikaci.» · `payment_provider_error` «Stripe teď neodpovídá, zkuste to znovu.»

### 6.8 Сводка статусов → экранов

| Сущность | Где видна | Действия по статусу |
|---|---|---|
| listing `draft` | U4, P0 | продолжить (P2/P3), удалить |
| listing `checking` | U4, P5 | «Zrušit odeslání» только при `queued` |
| listing `active` | C1, C5, U4 | купить; владелец: цена/описание, снять |
| listing `active` + резерв | C1, C5 «Rezervováno» | купить и снять нельзя |
| listing `rejected` | U4, P5 | «Upravit a zkusit znovu», удалить |
| listing `withdrawn` | U4, C5 владельца | «Upravit» (→ draft), удалить |
| listing `sold` | C5 по ссылке, U4, M2 | — |
| order `new`/`pending` | не показывается в списках (неоплаченная корзина) | — |
| order `new`/`paid` | U2, U5, AD10 | продавец: отправить; админ: отменить |
| order `shipped` | U2, U5, AD10 | покупатель: подтвердить; админ: доставить или отменить |
| order `delivered` | U2, U5 | — |
| order `cancelled` | U2, U5, AD10 (если был оплачен) | — |

### 6.9 Коды ошибок API → тексты

Общие коды; специфичные указаны на экранах выше.

| `code` | Текст | Поведение |
|---|---|---|
| `unauthenticated` | «Přihlášení vypršelo. Přihlaste se znovu.» | гость → A0; была сессия → токен удаляется, сразу A1 с тостом; ввод в формах сохраняется |
| `forbidden` | «Na tuto akci nemáte oprávnění.» | тост; в `admin/*` — редирект в U1 |
| `not_found` | «Tato položka už neexistuje.» | `ErrorState` на экране детали |
| `email_not_verified` (`403` от API) | — | A6 |
| `email_not_verified` (`?error=` от моста Google) | «Účet s tímto e-mailem už existuje, ale e-mail není ověřený. Přihlaste se e-mailem a heslem, nebo si nastavte nové heslo.» | `Banner danger` под Google-кнопкой + «Nastavit nové heslo» → A4 (§ 6.1, A0). Не A6: пользователь ещё не вошёл |
| `oauth_failed` и любой другой `?error=` от моста Google | «Přihlášení přes Google se nezdařilo. Zkuste to znovu.» | `Banner danger` под Google-кнопкой |
| `validation_failed` | по `details.issues` под полями | фокус на первое поле с ошибкой |
| `invalid_state` | «Stav se mezitím změnil.» | перезагрузить экран |
| `refund_in_progress` | «Vracení peněz právě probíhá. Zkuste to za chvíli.» | перечитать заказ; лист (AD11, U6) остаётся открытым с этим текстом, без листа — тост |
| `version_conflict` | «Inzerát se mezitím změnil. Načetli jsme aktuální verzi.» | перезагрузить, ввод сохранить |
| `reserved` | «Pár se právě kupuje. Zkuste to za pár minut.» | тост |
| `rate_limited` | «Moc rychle. Zkuste to za {N} s.»; больше 90 секунд — в минутах с округлением вверх: «…za 15 min.»; нет `Retry-After` — «Moc rychle. Zkuste to za chvíli.» | тост, кнопка disabled на время |
| `payload_too_large` / `unsupported_media_type` | «Fotku se nepodařilo nahrát. Vyfoťte ji znovu.» | на слоте |
| `idempotency_mismatch` | «Něco se pokazilo. Zkuste to znovu.» | новый ключ, повтор |
| `internal_error`, 5xx | «Něco se pokazilo. Zkuste to znovu.» + отдельной строкой `footnote` «Kód chyby: {requestId}» | `ErrorState` / `Banner` |
| нет ответа (сеть, таймаут) | «Nepodařilo se spojit se serverem. Zkontrolujte připojení.» | `ErrorState` / `Banner`, ввод сохраняется |

Тексты по умолчанию в `packages/contracts/src/error-messages.ts` не должны спорить с экранами: где на экране есть
свой текст, там тот же.

---

## 7. Дизайн-система

Источник значений — `design/tokens.ts`. Компоненты используют **только семантические роли**, не hex.

### 7.1 Цвет

**Бренд:** чёрный `#111111` и лайм `#C6FF3D`, текст на лайме `#1D2A00` (12,85:1). Белый на лайме
даёт 1,18:1, поэтому **запрещён**. Лайм на белом фоне тоже 1,18:1: в светлой теме лайм — только заливка
с тёмным содержимым, никогда текст, тонкая линия или единственный индикатор состояния. Акцентный текст
в светлой теме — `#3D6B00` (6,36:1).

**Светлая и тёмная темы спроектированы отдельно.** Тёмная — «чёрная витрина»: фон `#0A0A0A` (почти чёрный,
бренд), поднятые поверхности светлее, основная кнопка инвертируется в почти белую, лайм становится и текстом.
Тема по умолчанию — «Podle systému» (`useColorScheme`), переключатель в U10.

| Роль | Светлая | Тёмная | Где |
|---|---|---|---|
| `bg.canvas` | `#FFFFFF` | `#0A0A0A` | Фон экрана |
| `bg.subtle` | `#F5F5F3` | `#121212` | Поиск, секции, строки-плашки, навбар Android |
| `bg.raised` | `#FFFFFF` | `#1A1A1A` | Листы, карточки, поля, таб-бар (тёмная: `#121212`) |
| `bg.control` / `controlPressed` | `#F0F0EE` / `#E4E4E1` | `#242424` / `#2E2E2E` | Чипы, трек сегментов, чужие пузыри |
| `bg.inverse` | `#111111` | `#F2F2EF` | Тост, кнопка фильтра, карточка баланса |
| `bg.scrim` | `rgba(0,0,0,.45)` | `rgba(0,0,0,.6)` | Под листами |
| `bg.skeleton` / `skeletonHighlight` | `#EFEFEC` / `#F7F7F5` | `#1C1C1C` / `#262626` | Скелетоны |
| `bg.photo` | `#F2F2EF` | `#1A1A1A` | Подложка фото |
| `text.primary` | `#111111` | `#F2F2EF` | Основной текст |
| `text.secondary` | `#5C5C5C` | `#B3B3AE` | Мета, подписи |
| `text.tertiary` | `#666666` | `#94948F` | Время, плейсхолдеры (≥ 4,5:1) |
| `text.disabled` | `#A3A3A3` | `#5E5E5A` | Disabled (вне требований контраста, всегда с другим признаком) |
| `text.inverse` | `#FFFFFF` | `#0A0A0A` | На `bg.inverse` |
| `text.link` | `#3D6B00` | `#C6FF3D` | Ссылки |
| `text.toastAction` | `#C6FF3D` | `#3D6B00` | Действие в тосте (на `bg.inverse`) |
| `border.subtle` | `#ECECEC` | `#1F1F1F` | Разделители (декор) |
| `border.default` | `#DCDCDC` | `#2E2E2E` | Контуры карточек, чипов |
| `border.strong` | `#858585` | `#7A7A75` | Поля, чекбоксы, `SizeChip` (≥ 3:1) |
| `border.focus` | `#111111` | `#C6FF3D` | Кольцо фокуса 2 pt, отступ 2 pt |
| `accent.solid` / `solidPressed` | `#C6FF3D` / `#B2EB26` | то же | Акцентная кнопка, бейдж «Ověřeno AI», индикатор таба |
| `accent.onSolid` | `#1D2A00` | `#1D2A00` | Содержимое на лайме |
| `accent.subtle` | `#F1FFD6` | `#1E2A08` | Тонированный фон «проверено» |
| `accent.text` | `#3D6B00` | `#C6FF3D` | Акцентный текст |
| `action.primary` / `primaryPressed` | `#111111` / `#2E2E2E` | `#F2F2EF` / `#D6D6D1` | Основная кнопка |
| `action.onPrimary` | `#FFFFFF` | `#0A0A0A` | Подпись основной кнопки |
| `action.danger` / `onDanger` | `#D1343A` / `#FFFFFF` | `#FF7A7A` / `#0A0A0A` | Деструктивная кнопка |
| `google.bg` / `bgPressed` | `#FFFFFF` / `#EDEDED` | `#131314` / `#242425` | Только кнопка Google (§ 8.1) |
| `google.fg` / `border` | `#1F1F1F` / `#747775` | `#E3E3E3` / `#8E918F` | Подпись, спиннер / контур 1 внутри границы |
| `selected.bg` / `fg` | `#111111` / `#FFFFFF` | `#F2F2EF` / `#0A0A0A` | Выбранный чип, размер, сегмент-чип |
| `success.solid / onSolid / subtle / text` | `#12804A / #FFFFFF / #E6F6EC / #0F7A43` | `#4CD787 / #0A0A0A / #0F2A1B / #4CD787` | Doručeno, Zaplaceno, пополнение кошелька |
| `warning.*` | `#E8A317 / #111111 / #FFF4DB / #8A5A00` | `#F5B83D / #0A0A0A / #2E2208 / #F5B83D` | Na kontrole, k odeslání, низкое качество фото |
| `danger.*` | `#D1343A / #FFFFFF / #FDECEC / #C42B31` | `#FF7A7A / #0A0A0A / #3A1414 / #FF7A7A` | Zamítnuto, ошибки, Neodesláno |
| `info.*` | `#1F5FBF / #FFFFFF / #EAF1FC / #1F5FBF` | `#6EA8FF / #0A0A0A / #0F1E38 / #6EA8FF` | Odesláno, информационные плашки |
| `ai.cardBg` / `cardRaised` / `cardBorder` | `#111111` / `#222222` / `#111111` | `#161616` / `#222222` / `#2E2E2E` | AI-карта (всегда тёмная) |
| `ai.cardText` / `cardTextSecondary` | `#F2F2EF` / `#B3B3AE` | то же | Текст AI-карты |
| `ai.meterTrack` / `meterFill` | `#3A3A3A` / `#C6FF3D` | то же | Шкалы |
| `ai.scoreHigh / Mid / Low` | `#C6FF3D / #F5B83D / #FF7A7A` | то же | Точка уровня состояния (всегда со словом) |
| `chat.mineBg / mineFg / mineMeta` | `#111111 / #FFFFFF / #B3B3AE` | `#F2F2EF / #0A0A0A / #5C5C5C` | Мои сообщения |
| `chat.theirsBg / theirsFg` | `#F0F0EE / #111111` | `#242424 / #F2F2EF` | Чужие сообщения |
| `tabbar.bg / border` | `#FFFFFF / #ECECEC` | `#121212 / #1F1F1F` | Таб-бар |
| `tabbar.icon / iconActive / indicator` | `#5C5C5C / #1D2A00 / #C6FF3D` | `#B3B3AE / #1D2A00 / #C6FF3D` | Иконки, пилюля активного таба |
| `tabbar.badge / onBadge` | `#D1343A / #FFFFFF` | `#FF7A7A / #0A0A0A` | Бейдж непрочитанных |

**Цвета обуви** (`swatches`, одинаковы в обеих темах; только `ColorSwatch` в C2 и AD8). Галочка ≥ 3:1, проверяет тест:

| `PrimaryColor` | Подпись | Заливка | Галочка | | `PrimaryColor` | Подпись | Заливка | Галочка |
|---|---|---|---|---|---|---|---|---|
| `white` | bílá | `#FFFFFF` | `#111111` | | `yellow` | žlutá | `#F5C518` | `#111111` |
| `black` | černá | `#111111` | `#FFFFFF` | | `green` | zelená | `#2E8B47` | `#FFFFFF` |
| `grey` | šedá | `#9A9A9A` | `#111111` | | `blue` | modrá | `#2563C9` | `#FFFFFF` |
| `beige` | béžová | `#D9C7A7` | `#111111` | | `purple` | fialová | `#7B4BC4` | `#FFFFFF` |
| `brown` | hnědá | `#7A4B2A` | `#FFFFFF` | | `pink` | růžová | `#F08BB4` | `#111111` |
| `red` | červená | `#D1343A` | `#FFFFFF` | | `multi` | vícebarevná | 4 сектора `multiSwatch` | `text.primary` на диске `bg.raised` |
| `orange` | oranžová | `#F07F1B` | `#111111` | | | | | |

**Статус-бар:** `dark` в светлой теме, `light` в тёмной (`theme.statusBar`). На C6 всегда `light`.

**Повышенный контраст** (iOS Increase Contrast / Android high-contrast text): `text.secondary` и
`text.tertiary` → `text.primary`, `border.default` → `border.strong`. Реализуется в провайдере темы
(`AccessibilityInfo.isHighTextContrastEnabled` на Android; на iOS в Expo Go флага нет — пропускаем).

### 7.2 Контраст (проверен тестом)

WCAG 2.2 AA: текст ≥ 4,5:1, крупный текст и границы UI ≥ 3:1. `node --test design/tokens.test.ts` падает,
если любая пара ниже минимума. Результат: **55 пар × 2 темы, 0 ошибок.**

| Пара | Светлая | Контраст | Тёмная | Контраст | Мин. |
|---|---|---:|---|---:|---:|
| Основной текст на фоне | `#111111` / `#FFFFFF` | 18.88 | `#F2F2EF` / `#0A0A0A` | 17.65 | 4.5 |
| Основной текст на сгруппированном фоне | `#111111` / `#F5F5F3` | 17.30 | `#F2F2EF` / `#121212` | 16.70 | 4.5 |
| Текст чипа | `#111111` / `#F0F0EE` | 16.55 | `#F2F2EF` / `#242424` | 13.84 | 4.5 |
| Вторичный текст | `#5C5C5C` / `#FFFFFF` | 6.69 | `#B3B3AE` / `#0A0A0A` | 9.41 | 4.5 |
| Вторичный текст в секциях | `#5C5C5C` / `#F5F5F3` | 6.13 | `#B3B3AE` / `#121212` | 8.90 | 4.5 |
| Вторичный текст в листах и картах | `#5C5C5C` / `#FFFFFF` | 6.69 | `#B3B3AE` / `#1A1A1A` | 8.27 | 4.5 |
| Метки времени, подсказки | `#666666` / `#FFFFFF` | 5.74 | `#94948F` / `#0A0A0A` | 6.50 | 4.5 |
| Плейсхолдер в поиске | `#666666` / `#F5F5F3` | 5.26 | `#94948F` / `#121212` | 6.15 | 4.5 |
| Плейсхолдер в заполненном поле | `#666666` / `#F0F0EE` | 5.03 | `#94948F` / `#242424` | 5.09 | 4.5 |
| Тост | `#FFFFFF` / `#111111` | 18.88 | `#0A0A0A` / `#F2F2EF` | 17.65 | 4.5 |
| Действие в тосте | `#C6FF3D` / `#111111` | 15.98 | `#3D6B00` / `#F2F2EF` | 5.67 | 4.5 |
| Ссылка | `#3D6B00` / `#FFFFFF` | 6.36 | `#C6FF3D` / `#0A0A0A` | 16.76 | 4.5 |
| Граница поля ввода | `#858585` / `#FFFFFF` | 3.69 | `#7A7A75` / `#0A0A0A` | 4.59 | 3 |
| Граница поля в листе | `#858585` / `#FFFFFF` | 3.69 | `#7A7A75` / `#1A1A1A` | 4.03 | 3 |
| Кольцо фокуса | `#111111` / `#FFFFFF` | 18.88 | `#C6FF3D` / `#0A0A0A` | 16.76 | 3 |
| Кольцо фокуса в листе | `#111111` / `#FFFFFF` | 18.88 | `#C6FF3D` / `#1A1A1A` | 14.73 | 3 |
| Текст на лаймовой кнопке | `#1D2A00` / `#C6FF3D` | 12.85 | `#1D2A00` / `#C6FF3D` | 12.85 | 4.5 |
| Текст на лаймовой кнопке (нажата) | `#1D2A00` / `#B2EB26` | 10.70 | `#1D2A00` / `#B2EB26` | 10.70 | 4.5 |
| Акцентный текст | `#3D6B00` / `#FFFFFF` | 6.36 | `#C6FF3D` / `#0A0A0A` | 16.76 | 4.5 |
| Акцентный текст на тонированном фоне | `#3D6B00` / `#F1FFD6` | 6.06 | `#C6FF3D` / `#1E2A08` | 12.79 | 4.5 |
| Основная кнопка | `#FFFFFF` / `#111111` | 18.88 | `#0A0A0A` / `#F2F2EF` | 17.65 | 4.5 |
| Основная кнопка (нажата) | `#FFFFFF` / `#2E2E2E` | 13.58 | `#0A0A0A` / `#D6D6D1` | 13.57 | 4.5 |
| Основная кнопка против фона | `#111111` / `#FFFFFF` | 18.88 | `#F2F2EF` / `#0A0A0A` | 17.65 | 3 |
| Деструктивная кнопка | `#FFFFFF` / `#D1343A` | 4.93 | `#0A0A0A` / `#FF7A7A` | 7.84 | 4.5 |
| Кнопка Google | `#1F1F1F` / `#FFFFFF` | 16.48 | `#E3E3E3` / `#131314` | 14.47 | 4.5 |
| Кнопка Google (нажата) | `#1F1F1F` / `#EDEDED` | 14.08 | `#E3E3E3` / `#242425` | 12.08 | 4.5 |
| Контур кнопки Google на фоне | `#747775` / `#FFFFFF` | 4.53 | `#8E918F` / `#0A0A0A` | 6.22 | 3 |
| Контур кнопки Google в листе | `#747775` / `#FFFFFF` | 4.53 | `#8E918F` / `#1A1A1A` | 5.47 | 3 |
| Выбранный чип / размер | `#FFFFFF` / `#111111` | 18.88 | `#0A0A0A` / `#F2F2EF` | 17.65 | 4.5 |
| Бейдж «Doručeno» | `#FFFFFF` / `#12804A` | 4.99 | `#0A0A0A` / `#4CD787` | 10.73 | 4.5 |
| Текст успеха | `#0F7A43` / `#FFFFFF` | 5.41 | `#4CD787` / `#0A0A0A` | 10.73 | 4.5 |
| Текст в зелёной плашке | `#0F7A43` / `#E6F6EC` | 4.83 | `#4CD787` / `#0F2A1B` | 8.32 | 4.5 |
| Бейдж «Čeká na kontrolu» | `#111111` / `#E8A317` | 8.71 | `#0A0A0A` / `#F5B83D` | 11.13 | 4.5 |
| Текст предупреждения | `#8A5A00` / `#FFFFFF` | 5.93 | `#F5B83D` / `#0A0A0A` | 11.13 | 4.5 |
| Текст в жёлтой плашке | `#8A5A00` / `#FFF4DB` | 5.42 | `#F5B83D` / `#2E2208` | 8.76 | 4.5 |
| Бейдж «Zamítnuto» | `#FFFFFF` / `#D1343A` | 4.93 | `#0A0A0A` / `#FF7A7A` | 7.84 | 4.5 |
| Текст ошибки | `#C42B31` / `#FFFFFF` | 5.62 | `#FF7A7A` / `#0A0A0A` | 7.84 | 4.5 |
| Текст в красной плашке | `#C42B31` / `#FDECEC` | 4.92 | `#FF7A7A` / `#3A1414` | 6.45 | 4.5 |
| Бейдж «Odesláno» | `#FFFFFF` / `#1F5FBF` | 6.09 | `#0A0A0A` / `#6EA8FF` | 8.21 | 4.5 |
| Информационный текст | `#1F5FBF` / `#FFFFFF` | 6.09 | `#6EA8FF` / `#0A0A0A` | 8.21 | 4.5 |
| Текст в синей плашке | `#1F5FBF` / `#EAF1FC` | 5.36 | `#6EA8FF` / `#0F1E38` | 6.89 | 4.5 |
| AI-карта: текст | `#F2F2EF` / `#111111` | 16.84 | `#F2F2EF` / `#161616` | 16.13 | 4.5 |
| AI-карта: цифры в плитке | `#F2F2EF` / `#222222` | 14.18 | `#F2F2EF` / `#222222` | 14.18 | 4.5 |
| AI-карта: подписи | `#B3B3AE` / `#222222` | 7.56 | `#B3B3AE` / `#222222` | 7.56 | 4.5 |
| AI-карта: шкала | `#C6FF3D` / `#222222` | 13.46 | `#C6FF3D` / `#222222` | 13.46 | 3 |
| AI-карта: точка «высокий» | `#C6FF3D` / `#222222` | 13.46 | `#C6FF3D` / `#222222` | 13.46 | 3 |
| AI-карта: точка «средний» | `#F5B83D` / `#222222` | 8.94 | `#F5B83D` / `#222222` | 8.94 | 3 |
| AI-карта: точка «низкий» | `#FF7A7A` / `#222222` | 6.30 | `#FF7A7A` / `#222222` | 6.30 | 3 |
| Моё сообщение | `#FFFFFF` / `#111111` | 18.88 | `#0A0A0A` / `#F2F2EF` | 17.65 | 4.5 |
| Время в моём сообщении | `#B3B3AE` / `#111111` | 8.97 | `#5C5C5C` / `#F2F2EF` | 5.96 | 4.5 |
| Сообщение собеседника | `#111111` / `#F0F0EE` | 16.55 | `#F2F2EF` / `#242424` | 13.84 | 4.5 |
| Неактивная иконка таба | `#5C5C5C` / `#FFFFFF` | 6.69 | `#B3B3AE` / `#121212` | 8.90 | 3 |
| Подпись неактивного таба | `#5C5C5C` / `#FFFFFF` | 6.69 | `#B3B3AE` / `#121212` | 8.90 | 4.5 |
| Активная иконка таба | `#1D2A00` / `#C6FF3D` | 12.85 | `#1D2A00` / `#C6FF3D` | 12.85 | 3 |
| Бейдж непрочитанных | `#FFFFFF` / `#D1343A` | 4.93 | `#0A0A0A` / `#FF7A7A` | 7.84 | 4.5 |

### 7.3 Типографика

**Шрифт: Inter** (SIL OFL) — полная поддержка чешской диакритики (ě š č ř ž ý á í é ů ú ň ť ď, кавычки
„…“), табличные цифры (`tnum`), хорошая читаемость на мелких кеглях, одинаковый вид на iOS и Android.
Подключение: `@expo-google-fonts/inter` + `expo-font` (работает в Expo Go). Пять начертаний: 400, 500,
600, 700, 800. Пока шрифт грузится — splash не скрывается (`SplashScreen.preventAutoHideAsync`), fallback —
системный шрифт.

| Роль | Начертание | Размер / строка | Трекинг | `maxFontSizeMultiplier` | Где |
|---|---|---|---|---|---|
| `display` | 800 | 32 / 38 | −0,6 | 1,6 | Экраны-результаты (K5) |
| `title1` | 800 | 26 / 32 | −0,5 | 1,8 | Заголовки экранов, название пары |
| `title2` | 700 | 20 / 26 | −0,3 | — | Заголовки листов и состояний |
| `title3` | 700 | 17 / 22 | −0,2 | — | Секции, имя в чате |
| `body` | 400 | 16 / 22 | 0 | — | Основной текст, сообщения |
| `bodyStrong` | 600 | 16 / 22 | 0 | — | Акценты в тексте, названия в строках |
| `callout` | 400 | 15 / 20 | 0 | — | Пояснения |
| `subhead` | 500 | 14 / 20 | 0 | — | Мета, сводки фильтра |
| `footnote` | 400 | 13 / 18 | 0 | — | Подсказки, время |
| `caption` | 500 | 12 / 16 | 0,1 | 2,0 | Подписи на фото-слотах |
| `button` | 700 | 16 / 20 | 0 | 1,6 | Кнопки lg/md |
| `buttonSmall` | 600 | 14 / 18 | 0 | 1,6 | Кнопки sm, чипы |
| `tabLabel` | 600 | 11 / 14 | 0,1 | 1,3 | Подписи табов |
| `price` | 800, tnum | 18 / 22 | −0,2 | 1,8 | Цена в карточке |
| `priceLarge` | 800, tnum | 30 / 36 | −0,6 | 1,6 | Цена на детали, баланс |
| `scoreLarge` | 800, tnum | 36 / 40 | −0,8 | 1,4 | Цифры AI-карты |
| `badge` | 700, tnum | 12 / 16 | 0 | 1,5 | Бейджи |

`—` = масштабируется без ограничения. Цифры цен и баллов всегда `fontVariant: ['tabular-nums']`.
Минимальный кегль 11 (только подпись таба, которая дублируется a11y-лейблом).

### 7.4 Отступы, сетка, размеры

- Шкала 4 pt: `0 · 2 · 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64` (`spacing[0…16]`).
- Отступ экрана `gutter` 16; между секциями 24; внутри карточки 12; сетка каталога 2 колонки, gap 12.
- Максимальная ширина контента 640 (планшет/ландшафт: центрируем, каталог 3–4 колонки по ширине ≥ 600).
- Высоты: кнопка lg 52 / md 44 / sm 36 (sm только внутри строк, с `hitSlop` до 44/48); поле 52; поиск 44;
  чип 36 (+ `hitSlop` 4–6). Минимальная цель касания: **44 pt iOS / 48 dp Android** (`layout.minTarget`).
- Иконки: 16 / 20 / 24 / 32, штрих 2.

### 7.5 Радиусы

`none 0 · xs 6 · sm 10 · md 14 · lg 18 · xl 24 · full 999`.
`xs` — лайм-подложка логотипа, мелкие метки · `sm` — `SizeChip`, миниатюры · `md` — поля, поиск, строки-плашки ·
`lg` — кнопки, `ListingCard`, `PhotoSlot` · `xl` — AI-карта, верх листов · `full` — чипы, бейджи, аватар, круглые кнопки.

### 7.6 Elevation

Плоский интерфейс: разделение тоном, тень только у парящего. В тёмной теме тени почти не видны, поэтому
уровень выражается более светлой поверхностью (`bg.raised`, `bg.control`).

| Уровень | Светлая (iOS shadow / Android elevation) | Где |
|---|---|---|
| `level0` | нет | Всё в потоке |
| `level1` | 0 1 4 rgba(0,0,0,.08) / 1 | Бейджи и кнопки на фото, липкая нижняя панель |
| `level2` | 0 4 12 rgba(0,0,0,.12) / 4 | Тост, плавающие кнопки |
| `level3` | 0 8 24 rgba(0,0,0,.18) / 8 | Листы, диалоги |

### 7.7 Иконки

Одна библиотека: **Lucide** (`lucide-react-native` поверх `react-native-svg`, обе в Expo Go). Штрих 2,
размеры 16/20/24/32, цвет — текстовая роль контекста. Исключения: логотип Google на кнопке входа (требование
Google), логотипы перевозчиков в K2, бренд-знак SoleCheck. Эмодзи в UI не используются.

Ключевые иконки: `search`, `sliders-horizontal`, `bookmark`, `circle-plus`, `message-circle`, `shopping-bag`,
`user-round`, `shield-check` (Ověřeno AI), `shield-alert` (Sporné), `shield-x` (Zamítnuto), `user-round-search`
(ruční kontrola), `camera`, `image`, `image-off`, `scan-search`, `badge-check`, `package`, `truck`,
`circle-check`, `map-pin`, `wallet`, `arrow-down-left`, `arrow-up-right`, `check`, `check-check`, `clock`,
`alert-circle`, `trash-2`, `ellipsis`, `x`, `chevron-left`, `chevron-right`, `lock`, `wifi-off`, `eye-off`, `info`,
`chevron-down`, `bookmark-plus`, `package-open`, `search-x`, `user-round-check`, `triangle-alert`, `eye`, `pencil`, `undo-2`.
`alert-circle` в текущей версии Lucide называется `circle-alert`.

### 7.8 Моушн

| Токен | Значение | Применение |
|---|---|---|
| `duration.fast` | 120 ms | Нажатие, смена чипа, появление бейджа |
| `duration.base` | 200 ms | Переходы внутри экрана, тосты, раскрытие |
| `duration.slow` | 320 ms | Полноэкранные состояния (P5 → результат) |
| `duration.shimmer` | 1200 ms | Цикл шиммера скелетона |
| `easing.standard` | `cubic-bezier(0.2, 0, 0, 1)` | По умолчанию |
| `easing.decelerate` | `(0.05, 0.7, 0.1, 1)` | Появление |
| `easing.accelerate` | `(0.3, 0, 0.8, 0.15)` | Исчезновение |
| `spring.sheet` | damping 26, stiffness 260 | Листы (если JS-лист) |
| `spring.press` | damping 20, stiffness 400, mass 0,6 | Масштаб при нажатии 0,97 |

Навигационные переходы — системные (нативный стек). **Reduce motion** (`AccessibilityInfo.isReduceMotionEnabled`,
Reanimated `ReduceMotion.System`): без масштаба при нажатии, скелетон без шиммера, анимация скана в P5
заменена статичной картинкой, все переходы ≤ 120 ms кроссфейдом.

---

## 8. Компоненты

Для каждого: варианты, размеры, состояния. Общие состояния интерактивных элементов: default · pressed
(фон `*Pressed` или оверлей 8 %, масштаб 0,97) · focused (кольцо `border.focus` 2 pt + 2 pt отступ, видно
только при клавиатурной/switch-навигации) · disabled (opacity 0,4 + `accessibilityState.disabled`) · loading.

### 8.1 Button
| Вариант | Фон / текст | Применение |
|---|---|---|
| `primary` | `action.primary` / `action.onPrimary` | Основное действие экрана |
| `accent` | `accent.solid` / `accent.onSolid` | Финальное действие потока, ≤ 1 на экран |
| `secondary` | прозрачный, контур 1,5 `text.primary` / `text.primary` | Второе действие рядом с primary |
| `ghost` / `TextButton` | без фона / `text.primary` или `text.link` | Третичные действия, «Vymazat vše» |
| `danger` | `action.danger` / `action.onDanger` | Zamítnout, Nahlásit; в Alert — системный стиль |
| `google` | `google.bg` + контур 1 `google.border` / `google.fg`, лого «G» 20 | Только «Pokračovat přes Google» |

Размеры: lg 52 (`radius.lg`, `button`), md 44 (`radius.md`), sm 36 (`radius.full`, `buttonSmall`). Иконка слева 20.
Loading: спиннер вместо подписи, ширина не меняется, a11y-лейбл «{подпись}, načítání». Пара кнопок в нижней
панели: secondary слева 40 %, primary/accent справа 60 %.

**Кнопка Google.** Заливка, контур и цвет подписи — светлая и тёмная темы из
[правил Google](https://developers.google.com/identity/branding-guidelines), а не наши роли: `bg.raised` и
`border.default` не подходят. Нажатие `google.bgPressed`, загрузка — спиннер `google.fg`, disabled — общая opacity 0,4.
Размер lg, как у соседних кнопок: Google просит не меньшую заметность, чем у других способов входа. Лого — цветное «G», не
перекрашивается и не меняет пропорций. Отступление: подпись нашим `button` (Inter 700 16), а в правилах указан
Google Sans Medium 14/20, которого в приложении нет.

### 8.2 Chip
`filter` (выбор, контур `border.default`, выбран → `selected.*` + иконка `check` 16 слева), `active-filter`
(всегда `selected.*` + «×», тап по «×» снимает; a11y «Zrušit filtr {název}»), `accent` (лайм, только «AI stav 8+»
в активных фильтрах для узнаваемости). Высота 36, `radius.full`, отступы 14.

### 8.3 SizeChip
Прямоугольник 48×44 (`radius.sm`, контур `border.strong`), выбран → `selected.*`. Недоступный (нет предложений)
— зачёркнутый текст + `text.disabled` + a11y «nedostupné». Текст «42,5».

### 8.4 Input / TextArea / SearchField / CodeInput
- `Input`: подпись над полем `subhead`, поле 52, `radius.md`, фон `bg.raised`, контур 1 `border.strong`
  (фокус → 2 `border.focus`), суффикс/префикс («Kč», «+420»), helper `footnote`, ошибка: контур
  `danger.solid` + `alert-circle` + текст `danger.text` (a11y-анонс ошибки). Кнопка очистки при фокусе.
- `SearchField`: 44, `bg.subtle`, без контура, иконка `search`, «×» очистки.
- `CodeInput`: 6 ячеек 48×56, вставка целиком, `textContentType="oneTimeCode"`.

### 8.5 ListingCard
- Фото 1:1 (`thumbUrl`), `radius.lg`, `bg.photo`, `cover`. Поверх слева сверху `AIScoreBadge` (нет
  `aiConditionScore` → бейджа нет), при `isReserved` слева **снизу** `Badge warning` «Rezervováno»: на 375 pt два бейджа в
  одну строку не помещаются. Отступ бейджей от края фото 8.
- Под фото: название `bodyStrong` 2 строки максимум (модель + colorway), `footnote` secondary «EU 43 · nošené»,
  цена `price`. Высота названия всегда на 2 строки, чтобы цены в ряду стояли на одной линии.
- Размер на карточке **всегда EU**, даже если выбран US/UK: `ListingCard` в API не содержит пол, без него пересчёт неверен.
- Состояния: скелетон (та же геометрия), фото не загрузилось (`image-off`), нажатие (масштаб 0,97).
- a11y: одна фокусируемая единица, лейбл «Air Jordan 1 High Chicago, velikost EU 43, nošené, 5 890 korun,
  ověřeno AI, stav 9 z 10»; зарезервированная — плюс «rezervováno».
- `compact` (120 ширина): в чате с фото; в «Další nabídky tohoto modelu» без фото (C5, п. 10).

### 8.6 AI-компоненты

**AIScoreBadge** (на карточке): пилюля `bg.raised` + level1, высота 24, `radius.full`. Внутри иконка
`shield-check` 14 `text.primary`, текст «9/10» (`badge`, `text.primary`, из `aiConditionScore`) и точка 7 pt
цвета уровня с контуром 1 `border.strong`. Точка — дополнительный признак, смысл несут иконка и число (лайм
на белой пилюле не различим, поэтому не основной сигнал).

**AICard** (деталь, P5, AD2). Всегда `ai.cardBg`, `radius.xl`, отступ 16:
1. Шапка: `shield-check` + «AI kontrola SoleCheck» `title3` `ai.cardText`; справа `VerdictBadge`.
2. Две плитки `ai.cardRaised` (`radius.lg`): «**97** %» `scoreLarge` + «AI odhad pravosti» + `Meter`;
   «**9** / 10» + «stav · Výborný» + `Meter`. Шкала: трек `ai.meterTrack`, заливка `ai.meterFill`, высота 6,
   `radius.full`. Процент — `authenticityPct` с округлением вниз. a11y плиток: «AI odhad pravosti 97 procent»,
   «Stav 9 z 10, výborný»; шкалы скрыты от скринридера.
3. `summaryCs` (если есть) — `callout` `ai.cardText`, до 3 строк.
4. Вады (`defects[]`): «Zjištěné vady» `subhead`; строка: иконка `circle-alert` 16 + `labelCs` + `footnote`
   «{ракурс} · {závažnost}» (`minor` «drobná», `moderate` «střední», `major` «výrazná»; цвет иконки
   `scoreMid` / `scoreMid` / `scoreLow`, слово обязательно). Тап по строке → C6 на этом ракурсе.
   Пусто → `circle-check` + «Bez viditelných vad».
5. Подвал `footnote` `ai.cardTextSecondary`: «Kontrola {checkedAt} · {modelVersion}»; при `reviewedByHuman` —
   «Zkontrolováno týmem SoleCheck»; `IconButton` `info` «Jak funguje AI kontrola» → лист
   `ai-info`: `title2` «Jak funguje AI kontrola»; «Prodejce nahraje 6 fotek: bok, špičku, patu, podrážku, štítek
   a krabici. AI z nich odhadne pravost a stav páru a vypíše viditelné vady.»; «Když si AI není jistá, inzerát před
   zveřejněním zkontroluje náš tým.»; дисклеймер `footnote` (заглушка D2: «Hodnocení AI je odhad z fotek, ne záruka
   pravosti. [Text upřesní provozovatel.]»). `aiCard = null` (объявление не опубликовано) → карты нет.

Варианты: `public` (деталь, `AiCardPublic`), `seller` (P5: + миниатюры 6 фото с отметками `angleChecks` —
`check` в `success.solid` / `!` в `warning.solid` / `x` в `danger.solid` и `noteCs` под ними), `pending`
(плитки-скелетоны + «Probíhá kontrola…»), `admin` (+ `authenticityPct` с двумя знаками, `verdict`,
`reviewReason`, SKU-сверка, `durationMs`, `rawOutput`).

**VerdictBadge**: публично — `ok` → лайм + `shield-check` + «Ověřeno AI»; `reviewedByHuman` → лайм +
`user-round-check` + «Ověřeno ručně» (arch § 9.1). Продавцу — `needs_review` → `warning.solid` + `user-round-search`
+ «Čeká na kontrolu»; `rejected` → `danger.solid` + `shield-x` + «Zamítnuto». Админу — вердикт модели:
`ok` «AI: v pořádku», `suspicious` «AI: sporné» (warning), `fake` «AI: padělek?» (danger). Иконка + слово
всегда, цвет третий признак.

**Уровни состояния** (`conditionScore`): 9–10 «Výborný», 7–8 «Velmi dobrý», 5–6 «Dobrý», 3–4 «Opotřebený»,
1–2 «Silně opotřebený». Цвет точки: 7–10 `scoreHigh`, 5–6 `scoreMid`, 1–4 `scoreLow`.

### 8.7 PhotoSlot
Квадрат, `radius.lg`. Пусто: контур 1,5 пунктир `border.strong`, схема ракурса (SVG одной линией,
`text.tertiary`), подпись `caption` снизу на пилюле, `camera`. Заполнено: фото `cover`, подпись на пилюле
`bg.raised`, в углу `check` в круге `success.solid`. Загрузка: фото с оверлеем scrim + круговой прогресс.
Ошибка: `alert-circle` danger + «Zkusit znovu». Замечание AI (`angleChecks.status = warn/unusable` после
возврата в черновик): угловой бейдж `warning.solid` `!` + a11y «upozornění: {noteCs}». a11y: «Fotka Bok, prázdné, dvojitým klepnutím vyfotíte».

### 8.8 Stepper / NumberStepper / StatusTimeline
- `Stepper` (шаги потока): 4 сегмента высотой 4, gap 4, пройденные `text.primary`, будущие `border.default`;
  a11y «Krok 2 ze 4: Detaily».
- `NumberStepper`: «−» значение «+», 44 цели (админ: оценка состояния).
- `StatusTimeline`: вертикаль, точка 12 (пройдено — заливка `text.primary` + `check`; текущий — лайм с контуром
  `text.primary`; будущее — контур), подпись + дата.

### 8.9 Sheet
Нативные листы `react-native-screens` `presentation: 'formSheet'` с detents (`medium` ≈ 0,5, `large` 1,0),
граббер, верх `radius.xl`, фон `bg.raised`, scrim. Липкая нижняя панель внутри листа над safe area.
Закрытие свайпом вниз; если есть несохранённый ввод — `Alert` «Zahodit změny?».

### 8.10 Toast / Banner
- `Toast`: `bg.inverse`, `text.inverse`, `radius.md`, level2, над таб-баром/нижней панелью, 4 s (+60 ms/символ,
  макс 6 s), действие справа `text.toastAction` (`#C6FF3D` в светлой, 15,98:1; `#3D6B00` в тёмной, 5,67:1).
  Объявляется через `AccessibilityInfo.announceForAccessibility`. Один тост за раз.
  Тост виден **поверх модалок и листов**. На iOS они системные и закрывают обычный `View` в корне, поэтому слой тостов
  рендерится в `FullWindowOverlay` (`react-native-screens`). Касания вне тоста проходят насквозь, кнопка действия
  нажимается.
- `Banner` (в потоке страницы): `info/success/warning/danger` — фон `*.subtle`, иконка и текст `*.text`,
  `radius.md`, необязательная кнопка.

### 8.11 EmptyState / ErrorState / Skeleton
- `EmptyState`: центр, иконка 32 в круге 64 `bg.subtle`, `title2`, `callout` secondary (≤ 2 строки), кнопка md.
- `ErrorState`: то же с `alert-circle`/контекстной иконкой, «Zkusit znovu» primary. Код ошибки — `footnote`
  мелко (для поддержки), без технических сообщений.
- `Skeleton`: блоки `bg.skeleton` с `radius` формы-оригинала, шиммер `skeletonHighlight` 1200 ms; reduce motion —
  статично. Весь скелетон — один a11y-элемент «Načítání».

### 8.12 Tabbar
Кастомный `tabBar` для expo-router `Tabs` (JS), высота 56 + safe area, фон `tabbar.bg`, верхняя граница
`tabbar.border`. Активный таб: пилюля 56×32 `tabbar.indicator` (лайм) за иконкой `tabbar.iconActive`, подпись
`tabLabel` `text.primary`; неактивный: иконка `tabbar.icon`, подпись `text.secondary`. Бейдж — `tabbar.badge`,
мин. 18, `badge`. Подписи всегда видны. a11y: `role="tab"`, «Zprávy, 3 nepřečtené» (плюралы § 11.1), «Košík, 2 páry»,
«Prodat, probíhající kontroly: 2», точка у Účet — «Účet, vyžaduje pozornost»; `selected`.
Почему не native tabs: нужна лайм-пилюля и одинаковый вид на обеих платформах; системные табы iOS не дают
кастомного индикатора. Компромисс: нет Liquid Glass на iOS 26.

### 8.13 Прочие
`SegmentedControl` (трек `bg.control`, выбранный сегмент `bg.raised` + level1 в светлой / `bg.controlPressed`
в тёмной, высота 40 + hitSlop), `RangeSlider` и `Slider` (трек 4 `border.default`, активная часть
`text.primary`, ручки 28 белые с контуром `border.strong`, a11y `adjustable` с шагом: цена 500 Kč, AI 1),
`ColorSwatch` (44, заливка `swatches`, контур `border.strong`: иначе чёрный не виден в тёмной теме, а белый в светлой; выбран — кольцо 2 `border.focus` + `check` контрастного цвета),
`RadioCard` (контур `border.default`, выбран — 2 `text.primary` + радио), `ListRow` (мин. 52, иконка 20,
шеврон), `Avatar` (инициалы `bodyStrong` на `bg.control`, размеры 32/40/56), `Badge`/`StatusBadge` (§ 11.3),
`ChatBubble` (`radius.lg`, угол к отправителю `radius.xs`, max 78 % ширины), `CartItem`, `OrderRow`,
`TransactionRow`, `ConversationRow`, `IconButton` (визуально 36–44, цель ≥ 44/48, всегда a11y-лейбл).

---

## 9. Доступность

Цель: WCAG 2.2 AA для мобильных + HIG/Material.

| Тема | Правило |
|---|---|
| **Цели касания** | ≥ 44×44 pt (iOS) / 48×48 dp (Android): `layout.minTarget`. Визуально меньшие элементы (чип 36, «×» на чипе, бейдж-кнопки) получают `hitSlop`. Между целями ≥ 8. |
| **Dynamic Type / font scale** | Все тексты масштабируются (`allowFontScaling` по умолчанию). Ограничения `maxFontSizeMultiplier` только у ролей из § 7.3 (заголовки, цены, таб-бар). Проверка на 200 %: карточка каталога переходит в 1 колонку при `fontScale ≥ 1,6`; нижняя панель с двумя кнопками — в столбик; строки списков растут по высоте, текст не обрезается (кроме названия карточки: 2 строки + полное название в a11y-лейбле). |
| **Лейблы VoiceOver/TalkBack** | У каждой иконки-кнопки `accessibilityLabel` на чешском («Filtr, 6 aktivních», «Zpět», «Odebrat z košíku», «Odeslat zprávu», «Přidat fotku»). Карточки и строки — одна фокусируемая единица с полным лейблом. Цены читаются как «5 890 korun» (лейбл без «Kč»). Размер «EU 42,5» → «velikost EU 42 a půl». |
| **Роли и состояния** | `button`, `tab`, `header` (заголовки экранов и секций), `adjustable` (слайдеры), `checkbox`/`radio`, `image` с описанием ракурса; `accessibilityState` {selected, disabled, checked, busy}. Ошибки полей связаны с полем и объявляются. |
| **Порядок фокуса** | Сверху вниз, слева направо, как визуально; липкая нижняя панель — последней. При открытии листа фокус на его заголовок, при закрытии — на элемент-источник. После отправки сообщения фокус остаётся в поле ввода. Новые сообщения объявляются (`accessibilityLiveRegion="polite"` на Android, announce на iOS) только когда пользователь внизу ленты. |
| **Смысл не только цветом** | Вердикт AI: иконка + слово («Ověřeno AI», «Čeká na kontrolu», «Zamítnuto»). Уровень состояния: число + слово, цвет точки — дополнительно. Статусы заказа: иконка + текст. Деньги: знак «+/−» и иконка направления. Ошибка поля: иконка + текст + толщина контура. Непрочитанное: жирный текст + точка + a11y-слово. Недоступный размер: зачёркивание + a11y «nedostupné». |
| **Контраст** | § 7.2, проверяется тестом. |
| **Движение** | Reduce motion — § 7.8. Нет автопрокрутки и мигания. Анимация скана в P5 — не более 3 вспышек в секунду. |
| **Таймауты** | Нет действий с ограничением времени, кроме кода подтверждения (15 минут, срок указан текстом) и брони при оплате (20 минут, таймер текстом «ještě 19:42», объявляется на 5:00 и 1:00; продление не требуется — оплата укладывается в срок). |
| **Изображения** | Фото пары: «Fotka {ракурс} — {model}». Иллюстрации в пустых состояниях декоративны (`accessible={false}`). |
| **Клавиатура и внешние устройства** | Видимое кольцо фокуса `border.focus`; все действия доступны без жестов (свайп-удаление дублируется в меню долгого тапа и кнопкой). |

---

## 10. Платформы: iOS (Expo Go) и Android (EAS)

### 10.1 Ограничения Expo Go

iOS работает только в Expo Go (decisions.md): только модули, которые есть в Expo Go. Перед реализацией
программист сверяет список с текущей версией Expo SDK.

| Потребность дизайна | Модуль | Expo Go | Примечание |
|---|---|---|---|
| Стек, листы с detents, жест назад | `expo-router`, `react-native-screens` | ✓ | `formSheet` на Android рендерится как bottom sheet |
| Табы с лайм-индикатором | `expo-router` `Tabs` + кастомный `tabBar` | ✓ (JS) | § 8.12 |
| Списки | `@shopify/flash-list` | ✓ | Каталог, чат, списки |
| Анимации, reduce motion, жесты, зум | `react-native-reanimated`, `react-native-gesture-handler` | ✓ | Зум галереи, слайдеры, свайпы |
| Шрифт | `expo-font` + `@expo-google-fonts/inter` | ✓ | |
| Иконки | `lucide-react-native` + `react-native-svg` | ✓ | |
| Фото: камера, галерея, сжатие | `expo-image-picker`, `expo-camera`, `expo-image-manipulator`, `expo-image` | ✓ | 1600 px + превью 480 px, JPEG 0,8, без EXIF (arch § 12) |
| Виджеты пунктов выдачи | `react-native-webview` | ✓ | K3 |
| Оплата | `@stripe/stripe-react-native` (PaymentSheet) | ✓ | Без Apple Pay в Expo Go (нужен merchant ID и своя сборка) |
| Вход через Google | `expo-web-browser` (`openAuthSessionAsync`) + PKCE | ✓ | Серверный OAuth-мост, redirect `exp://…/--/auth` / `solecheck://auth` (arch § 10.3) |
| Клавиатура в чате | `react-native-keyboard-controller` | проверить | Fallback: `KeyboardAvoidingView` |
| Haptics | `expo-haptics` | ✓ | § 10.3 |
| Сеть (офлайн-баннер) | `expo-network` / `@react-native-community/netinfo` | ✓ | |
| Хранение токенов / настроек / сохранённых фильтров | `expo-secure-store` / `AsyncStorage` | ✓ | |
| Копирование (номер посылки, счёт) | `expo-clipboard` | ✓ | |
| Remote push | `expo-notifications` + FCM | ✗ в Expo Go iOS | **Только Android (EAS)**. iOS: бейджи в приложении (WebSocket) |

### 10.2 Различия iOS (HIG) и Android (Material 3)

| Элемент | iOS | Android |
|---|---|---|
| Назад | Edge-swipe + «‹» в шапке (без подписи предыдущего экрана, если она длиннее 12 символов) | Системный назад (жест/кнопка, predictive back), «←» в шапке |
| Шапка | Нативный стек, крупный заголовок на корнях табов (кроме C1 с логотипом), inline при скролле | Top app bar small, заголовок 22 слева |
| Листы | `formSheet` с граббером и detents | Modal bottom sheet с drag handle; «large» = почти полный экран |
| Длинные формы (U8, AD8) | Лист large, «Zrušit» слева, действие справа в шапке или липкой снизу | Полноэкранный диалог «×» + заголовок, кнопка снизу |
| Подтверждения | `Alert.alert`, деструктивная кнопка `style: 'destructive'` | Material dialog через `Alert.alert` |
| Меню действий (долгий тап) | `ActionSheetIOS` | Bottom sheet со списком |
| Свайп-действия в списках | Свайп влево (Smazat) | Долгий тап → меню (свайп не стандарт Material) |
| Переключатели | `Switch` (`trackColor.true = text.primary`) | Material `Switch`, те же цвета |
| Pull-to-refresh | Нативный `RefreshControl` | Нативный, цвет индикатора `text.primary` |
| Системные бары | Статус-бар по теме; safe area сверху/снизу | Edge-to-edge (SDK по умолчанию), прозрачный статус-бар, навбар `bg.subtle`/`tabbar.bg`, иконки по теме |
| Поле даты (AD8) | `@react-native-community/datetimepicker` inline/compact | Диалог Material |
| Деталь C5 | Шапка прозрачная поверх галереи, кнопки на `bg.raised` кругах | То же; системный назад |

### 10.3 Haptics

| Событие | Тип |
|---|---|
| Выбор чипа, размера, сегмента, цвета | `selectionAsync` |
| Добавлено в корзину, сообщение отправлено | `impactAsync(Light)` |
| Объявление опубликовано, оплата прошла, код верный | `notificationAsync(Success)` |
| Ошибка формы, неверный код, отказ платежа | `notificationAsync(Warning)` |
| Отклонено AI | `notificationAsync(Error)` |

Не вибрируем при скролле, загрузке, навигации. Android следует системной настройке вибрации.

### 10.4 Уведомления на iOS без push

В Expo Go на iOS удалённых пушей нет. Компенсация: бейджи табов и P5 обновляются через WebSocket/опрос,
пока приложение открыто; при возврате в приложение (`AppState active`) — `GET /me/badges` и переподключение WS. О продаже сервер
дополнительно шлёт письмо всем продавцам (arch R9), поэтому продавец на iPhone не пропустит заказ. В U10 честный
текст (§ 6.6). Запрос разрешения на Android 13+ — контекстно, после первого отправленного сообщения или
отправки объявления на проверку: лист «Chcete vědět, až AI dokončí kontrolu?» → «Povolit oznámení» / «Teď ne».

---

## 11. Форматы и словарь

### 11.1 Числа, цены, даты

| Что | Формат | Реализация |
|---|---|---|
| Цена | `5 890 Kč` (неразрывный пробел между тысячами и перед «Kč»), без десятичных | `Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 })` (Hermes поддерживает Intl) |
| Диапазон | `1 500 – 6 000 Kč` | |
| Изменение баланса | `+5 990 Kč` / `−2 000 Kč` (настоящий минус U+2212) | |
| Процент | `97 %` (пробел перед %, чешская норма), целое | `authenticity_pct` округляется вниз; админ видит `84,25 %` |
| Балл | `9/10` (карточка), `9 / 10` (AI-карта) | целое |
| Размер | `EU 42,5` · `US 9,5` · `UK 8,5` — десятичная **запятая** | пересчёт по таблицам бренда в коде (decisions.md #10) |
| Дата | `12. 3. 2026`; в этом году `12. 3.`; длинная `12. března 2026` | `Intl.DateTimeFormat('cs-CZ')` |
| Время | `14:07` (24 ч) | |
| Относительно | `dnes 14:07`, `včera`, `před 5 min` (только для «čeká» в админке) | |
| Телефон | `+420 777 123 456` | |
| Номер счёта | `123456789/0800`, IBAN группами по 4 | |
| Номер заказа | `SC-10234` (`displayNumber`) | |

**Плюралы** (`Intl.PluralRules('cs')`: one / few / many / other):

| Слово | 1 | 2–4 | 5+, 0 | дробь |
|---|---|---|---|---|
| pár | 1 pár | 2 páry | 5 párů | — |
| inzerát | 1 inzerát | 3 inzeráty | 5 inzerátů | — |
| zpráva | 1 zpráva | 2 zprávy | 7 zpráv | — |
| fotka | 1 fotka | 4 fotky | 6 fotek | — |
| prodejce | 1 prodejce | 2 prodejci | 5 prodejců | — |
| nepřečtená (konverzace) | 1 nepřečtená | 3 nepřečtené | 5 nepřečtených | — |
| aktivní (filtr) | 1 aktivní | 3 aktivní | 6 aktivních | — |

### 11.2 Словарь интерфейса (единые термины)

| Понятие | Чешский в UI | Не использовать |
|---|---|---|
| Объявление | inzerát | nabídka (только в «Další nabídky tohoto modelu»), produkt |
| Модель каталога | model | produkt |
| Пара | pár | kus, zboží |
| Новые / ношеные | nové / nošené | použité |
| AI-проверка | AI kontrola | AI test, scan |
| Подлинность | pravost | originalita |
| Состояние (балл) | stav | kvalita |
| Дефект | vada | chyba, poškození |
| Ручная проверка | ruční kontrola | manuální review |
| Пункт выдачи | výdejní místo | pobočka (кроме Balíkovna) |
| Кошелёк | peněženka | účet (конфликт с «Účet» = аккаунт) |
| Вывод средств | výplata, vybrat peníze | výběr (двусмысленно) |
| Продавец / покупатель | prodejce / kupující | |
| Жалоба на сообщение | nahlásit zprávu | stížnost |

### 11.3 Статусы и перечисления

| Перечисление | Тексты |
|---|---|
| `PhotoAngle` | `side` Bok · `toe` Špička · `heel` Pata · `sole` Podrážka · `label` Štítek · `box` Krabice (порядок `position` 0–5) |
| `ProductCategory` | `lifestyle` Lifestyle · `running` Běh · `basketball` Basketbal · `skate` Skate |
| `ProductGender` | `men` Pánské · `women` Dámské · `unisex` Unisex · `kids` Dětské |
| `ListingCondition` | `new` Nové · `used` Nošené (на карточке со строчной) |
| `PrimaryColor` | § 7.1, «Цвета обуви»; в чипах и на детали с заглавной |

| Сущность | Значение | Текст | Бейдж (иконка, цвет) |
|---|---|---|---|
| listing | `draft` | Koncept | `pencil`, neutral |
| listing | `checking` + ai `queued`/`running` | Kontroluje AI | `scan-search`, warning |
| listing | `checking` + ai `needs_review` | Čeká na ruční kontrolu | `user-round-search`, warning |
| listing | `active` | Aktivní | `circle-check`, success |
| listing | `active` + резерв | Rezervováno | `clock`, warning |
| listing | `withdrawn` | Staženo z prodeje | `eye-off`, neutral |
| listing | `sold` | Prodáno | `package`, neutral (`bg.inverse`) |
| listing | `rejected` | Zamítnuto | `shield-x`, danger |
| order | `new` + `paid` | Zaplaceno (kupující) / K odeslání (prodejce) | `circle-check` success / `package` warning |
| order | `shipped` | Odesláno | `truck`, info |
| order | `delivered` | Doručeno | `circle-check`, success |
| order | `cancelled` + `refunded` | Zrušeno, peníze vráceny | `undo-2`, neutral |
| order | `cancelled` + `pending` | Platba nedokončena (покупателю в истории не показываем) | `x`, neutral |
| cancelReason | `admin` / `listing_unavailable` / `payment_expired` / `payment_failed` / `buyer_cancelled` | Zrušeno administrátorem / Pár mezitím koupil někdo jiný / Rezervace vypršela / Platba se nezdařila / Platba zrušena | — |
| payout | `requested` / `approved` / `paid` / `rejected` | Čeká na schválení / Schváleno, odesíláme / Vyplaceno / Zamítnuto | `clock` warning / `clock` info / `circle-check` success / `x` danger |
| wallet tx | `sale_paid` / `sale_released` / `sale_refunded` | Prodej zaplacen (čeká na převzetí) / Peníze uvolněny / Objednávka zrušena | `arrow-down-left` + знак |
| wallet tx | `payout_requested` / `payout_rejected` / `payout_paid` / `adjustment` | Žádost o výplatu / Výplata zamítnuta, peníze vráceny / Vyplaceno na účet / Úprava zůstatku | `arrow-up-right` / `undo-2` / `arrow-up-right` / `pencil` |
| review reason (админ) | `low_authenticity` / `suspicious` / `fake` / `sku_mismatch` / `unusable_photo` / `ai_failed` | Nízký odhad pravosti / AI: sporné / AI: padělek? / SKU nesouhlasí / Nepoužitelná fotka / AI kontrola selhala | `badge` warning (fake — danger) |
| report reason | `spam` / `abuse` / `scam` / `other` | Spam / Urážky / Podvod / Jiné | neutral |
| report status | `open` / `dismissed` / `actioned` | Otevřené / Vyřešeno / Zpráva skryta | — |
| ai verdict | `ok` / `suspicious` / `fake` | Ověřeno AI / (только админу) AI: sporné / AI: padělek? | § 8.6 |

Продавцу и покупателю слово «padělek» не показываем: продавцу — «Inzerát neprošel kontrolou».
Словарь: «AI odhad pravosti» — подпись процента; «Ověřeno AI» — только бейдж опубликованного объявления.

---

## 12. Расхождения с архитектурой

Финальная сверка с `docs/architecture.md` (§ 0 «Закрытые решения») и `docs/api.yaml`, ветка
`stage/1-architecture`, коммит 6c118b1. Чужие файлы не правились.

### 12.1 Закрыто архитектором

| # | Было | Статус |
|---|---|---|
| X1 | Таб «Domů», нет таба корзины | Закрыто: табы Katalog · Prodat · Zprávy · Košík · Účet |
| X2 | Админка как отдельная вкладка | Закрыто: стек из таба Účet |
| X3 | `typing` / `presence` | Закрыто: не делаются |
| X4 | Тексты «Převzato» / «Odesláno» | Закрыто: «Potvrdit převzetí», «Označit jako odeslané», «Označit jako vyplacené» |
| X5 | Продавец получал числа AI при `needs_review` | Закрыто: поля пустые до решения админа |
| G1 | Нет GET по id в админке | Закрыто: `/admin/ai-reviews/{id}`, `/admin/reports/{id}`, `/admin/users/{id}`, `/admin/orders/{id}`, `/admin/payouts/{id}` |
| G2 | Нет номера заказа | Закрыто: `displayNumber` «SC-10234» |
| G3 | Проводки без названия | Закрыто: `WalletTransaction.title` |
| G4 | Нет сортировки моделей | Закрыто: `GET /products?sort=popular` |
| G5 | `model` одной строкой в `GET /listings` | Закрыто: `productId[]` до 20, в C2 мультивыбор |
| G6 | Мало счётчиков в `Badges` | Закрыто: `unreadConversations`, `ordersInTransit`, `activeListings`, `adminQueues.products` |
| N1 | Закрытие PaymentSheet | Принято: остаёмся на K4 с таймером, cancel по кнопке или при уходе |
| N2 | Один пункт выдачи на все заказы | Принято (arch § 7.2) |
| N4 | `DELETE /me` без повторной аутентификации | Закрыто: пароль или Google-вход не старше 10 минут, иначе `reauth_required` (U10) |

### 12.2 Ещё расходится или не хватает

| # | Экран | Что | Как в дизайне |
|---|---|---|---|
| G8 | C2 Velikost | plan.md M2.6 пишет «фильтр хранит EU, US/UK — только при одном бренде» (Q27); `GET /listings` и D23 принимают US/UK для любых брендов | Действует D23: одному US-размеру у мужских и женских пар соответствуют разные EU, поэтому EU в фильтре хранить нельзя |
| G7 | U6 «Napsat kupujícímu» | У `Order` нет `conversationId`, а `GET /conversations` не фильтруется по объявлению или собеседнику. Найти существующую конверсацию можно только перебором страниц | UI ищет в загруженном списке конверсаций по `listing.id` и покупателю; не нашёл — кнопки нет. Предложение: `Order.conversationId` (nullable) или фильтр `GET /conversations?listingId=` |

### 12.3 Решения дизайна, о которых должен знать архитектор

| # | Тема | Что решил дизайн |
|---|---|---|
| N3 | Гостевая корзина | Корзина локальная и доступна гостю (`POST /checkout/quote` без токена); вход требуется на «Pokračovat k doručení» |
| N5 | Отмена заказа | Только админ (D13). У продавца — подсказка написать покупателю |
| N6 | `ai_failed` | Для продавца выглядит как обычная ручная проверка («Čeká na ruční kontrolu») |

# SoleCheck — дизайн: потоки, экраны, дизайн-система

> Этап 2, режим DESIGN. Документ на русском, все тексты интерфейса на чешском.
> Источники: `SoleCheck - projektovy navrh.pdf` (ТЗ), `docs/decisions.md` (приоритетнее ТЗ),
> `mockups/` (лишь пример). Архитектура (`docs/architecture.md`, `docs/api.yaml`) готовится
> параллельно: места, где дизайн зависит от неё, помечены **[ARCH]** и сверяются, когда она появится.
>
> Токены в коде: [`design/tokens.ts`](../design/tokens.ts). Значения здесь и там совпадают;
> контраст проверяется тестом `node --test design/tokens.test.ts` (Node ≥ 23.6, без зависимостей),
> таблица в § 7.2 сгенерирована командой `node design/tokens.test.ts --table`.

## Содержание

0. [Открытые вопросы к заказчику](#0-открытые-вопросы-к-заказчику)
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

---

## 0. Открытые вопросы к заказчику

Каждый вопрос с вариантом по умолчанию: если ответа нет, программист реализует вариант по умолчанию.
Вопросы, которые решает архитектор, а не заказчик, отмечены **[ARCH]**.

| # | Вопрос | Вариант по умолчанию | Где влияет |
|---|---|---|---|
| Q1 | В макетах есть «сердечко» (избранное) и кнопка «поделиться». В ТЗ избранного нет (hlídač ceny вне MVP). | **Убираем оба.** Не выдумываем функцию. | Каталог, деталь |
| Q2 | В макетах у продавца рейтинг ★ 4.9, «odpovídá do 1 h», в чате «online» и индикатор набора текста. В ТЗ и данных этого нет. | **Убираем.** Показываем имя продавца и «Na SoleCheck od 2026». Статус прочтения (✓✓) оставляем: есть `read_at`. | Деталь, чат |
| Q3 | Бейдж «PRAVÉ» в макете звучит как гарантия подлинности. | Пишем **«Ověřeno AI»** + процент и короткий дисклеймер «Hodnocení AI je odhad z fotek, ne záruka pravosti». Юридическую формулировку утверждает заказчик. | AI-карта, бейджи |
| Q4 | Публикация после успешной AI-проверки: автоматически или кнопкой «Zveřejnit» (как в макете)? ТЗ: статус меняет только система. | **Автоматически** (`checking → active`). На экране результата «Inzerát je zveřejněn» + «Zobrazit inzerát». | Продажа |
| Q5 | Видит ли продавец числа AI, если случай спорный (ждёт админа)? | **Нет**: только «Čeká na ruční kontrolu». Числа видны после решения админа (чтобы не помогать подгонять фото подделок). | Результат проверки |
| Q6 | Срок ручной проверки, который обещаем продавцу. | **Не обещаем срок**: «Obvykle to netrvá dlouho. Dáme vám vědět.» | Результат проверки |
| Q7 | Сколько раз можно повторить проверку после «Zamítnuto»? | **Без лимита** в UI; лимит, если нужен, вводит бэкенд, UI показывает его ошибку. | Продажа |
| Q8 | Фото «Krabice» обязательно (ТЗ), но у ношеных пар коробки часто нет. | **Обязательно**, как в ТЗ. Подсказка в слоте: «Bez krabice? Vyfoťte boty na neutrálním pozadí s viditelným štítkem». Ответ заказчика может поменять на «Nemám krabici». | Фото |
| Q9 | Модели нет в каталоге: что делает продавец? | **Пустое состояние** «Model v katalogu zatím není» без действия. Механизм «попросить добавить» не выдумываем. | Выбор модели |
| Q10 | Сохранённый фильтр: один или несколько, на устройстве или в аккаунте? | **Несколько (до 10), на устройстве** (без новой таблицы), название генерируется из параметров, можно удалить. | Каталог |
| Q11 | Доставка по 100 Kč: за заказ или за каждого продавца, если в корзине пары от разных продавцов? **[ARCH]** | **100 Kč за каждого продавца** (каждый отправляет отдельно), один выбор пункта выдачи на всю покупку. UI: «Doprava 2 × 100 Kč». | Корзина, оплата |
| Q12 | Доставка только в пункт выдачи или и на домашний адрес (PPL)? decisions.md говорит о выборе пункта. | **Только пункт выдачи** у всех трёх перевозчиков. Адрес не собираем; собираем имя, телефон, e-mail для перевозчика. | Доставка |
| Q13 | Кто ставит «Doručeno»? Без API перевозчиков статус не узнать автоматически, а от него зависит холд в кошельке. **[ARCH]** | **Покупатель** кнопкой «Potvrdit převzetí»; если не подтвердил, автоподтверждение через N дней (N задаёт архитектор). Продавец ставит «Odesláno». | Заказы, кошелёк |
| Q14 | Номер отслеживания посылки. В схеме поля нет. **[ARCH]** | **Необязательное поле** «Číslo zásilky» при «Označit jako odeslané»; если архитектор не добавит поле, блок скрыт. | Продажи, заказ |
| Q15 | Отмена и возврат: кто может отменить оплаченный заказ? | **Продавец до отправки** («Zrušit objednávku», возврат через Stripe), **админ** всегда. Покупатель пишет продавцу в чат. Споры («пришла подделка») вне MVP. | Заказы |
| Q16 | Комиссия платформы с продажи? В ТЗ нет. **[ARCH]** | **Нет комиссии** в MVP. Кошелёк зачисляет цену пары + доставку 100 Kč (продавец сам платит перевозчику). | Кошелёк |
| Q17 | Вывод средств: минимальная сумма, куда, кто выплачивает? **[ARCH]** | Номер счёта CZ (`123456789/0800`) или IBAN, минимум не задан (> 0 Kč), выплату обрабатывает админ вручную → нужен экран «Výplaty» в админке (§ 6.8, AD9, условный). | Кошелёк, админ |
| Q18 | Модерация по жалобам: что может админ кроме просмотра? В схеме только флаг `reported`. | **«Vyřešeno»** (снять из очереди) и **«Skrýt zprávu»** (сообщение у обоих заменяется на «Zpráva byla skryta moderátorem»). Блокировку пользователей не делаем. **[ARCH]** поле скрытия. | Админ |
| Q19 | Причина отказа при ручной проверке: показывать продавцу? В схеме поля нет. **[ARCH]** | **Да**, обязательное поле «Důvod zamítnutí» у админа, показываем продавцу. | Админ, продажа |
| Q20 | Удаление аккаунта. Google Play требует его для приложений с регистрацией. | **«Smazat účet»** в Nastavení с подтверждением. Реализация **[ARCH]**. | Настройки |
| Q21 | Обязательное согласие с условиями (Obchodní podmínky, Zásady ochrany osobních údajů) при регистрации. Тексты нужны от заказчика. | Чекбокс-текст «Registrací souhlasíte s…» со ссылками; до получения текстов ссылки ведут на заглушку. | Регистрация |
| Q22 | Можно ли снять активное объявление с продажи? В enum `status` нет `withdrawn`. **[ARCH]** | Да: «Stáhnout z prodeje» переводит в `draft`. Концепт и отклонённое можно удалить. | Мои объявления |
| Q23 | Редактирование активного объявления. | Цену и описание можно менять без новой проверки. Замена фото запускает новую проверку, объявление скрыто до результата (предупреждение). | Мои объявления |
| Q24 | Проданные пары в каталоге. ТЗ разрешает читать `sold`. | **Каталог показывает только `active`.** `sold` открывается по прямой ссылке (из чата, заказа) с плашкой «Prodáno». | Каталог, деталь |
| Q25 | Удаление модели из каталога админом. | **Нет удаления**, только редактирование (на модель ссылаются объявления). | Админ |
| Q26 | Структура `defects` от AI: только строки или с фото-ракурсом и серьёзностью? **[ARCH]** | Строки. Если появится `angle`, UI связывает вады с фото (кольцо на миниатюре, как в макете). | AI-карта |
| Q27 | Пересчёт размеров US/UK для фильтра, когда выбрано несколько брендов (таблицы разные). **[ARCH]** | Фильтр всегда хранит **EU**. При выборе системы US/UK в фильтре показываем значения, пересчитанные по бренду, только если выбран ровно один бренд; иначе подсказка «US/UK velikosti se liší podle značky. Vyberte jednu značku, nebo filtrujte v EU.» | Фильтр |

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
| Все | Таб «Domů» | Убран: в ТЗ нет главной. Табы: **Katalog · Prodat · Zprávy · Košík · Účet**. Корзина стала табом (в макете иконка «домик» в шапке с бейджем 2 читалась как «домой»). |
| 1 Katalog | Сердечки, бейдж «AUKCE · 2 h 14 min», цена «příhoz» | Убраны (Q1, аукционы вне MVP). |
| 1 Katalog | Бейдж «AI 9.4» | `condition_score` — целое 1–10 (SMALLINT в ТЗ). Бейдж «9/10» с иконкой щита. |
| 2 Filtr | Чипы «Pevná cena / Aukce» | Убраны (decisions.md: фильтр типа продажи не показываем). Добавлены недостающие из ТЗ: **Model**, **Rok vydání**. Цвета получили текстовые подписи. |
| 2 Filtr | Размеры «42.5» | Чешская запятая: «42,5». |
| 3 Detail | Выбор размера 42 / 42.5 / 43… | Объявление = одна конкретная пара одного размера. Показываем «EU 43 · US 9,5 · UK 8,5»; другие размеры этой модели — отдельная секция «Další nabídky tohoto modelu» (другие объявления того же `product_id`). |
| 3 Detail | «doprava od 79 Kč» | «Doprava 100 Kč» (фиксированно, decisions.md #9). |
| 3 Detail | «✓ PRAVÉ», рейтинг продавца | Q3, Q2. |
| 4 AI kontrola | Отметки на каждом фото, строки «Šití a logo — odpovídá originálu» | В данных AI только `%`, балл, список вад, вердикт. Показываем их; связь с фото — Q26. Кнопка «Zveřejnit» — Q4. |
| 4 AI kontrola | Кольцевая диаграмма 8.7 | Заменена той же AI-картой, что на детали (единый компонент). |
| 5 Chat | «online», «•••» набор, эмодзи в UI | Q2. Эмодзи в сообщениях пользователей допустимы, в интерфейсе нет. |
| Все | Только светлая тема | Добавлена тёмная (§ 7.1), «Podle systému» по умолчанию. |

---

## 3. Карта навигации (Expo Router)

### 3.1 Структура

Табы — нижняя панель на обеих платформах. Деталь объявления, чат и потоки (продажа, оформление
заказа, вход) открываются **в корневом стеке поверх табов** (таб-бар скрыт): у них своя липкая
нижняя панель с CTA, и они доступны из нескольких табов. Пути в коде на английском, UI на чешском.

```
app/
  _layout.tsx                      Stack (providers, тема, шрифты, офлайн-баннер)
  (tabs)/_layout.tsx               Tabs: Katalog · Prodat · Zprávy · Košík · Účet
    index.tsx                      C1  Katalog
    sell.tsx                       P0  Prodat (старт + черновики)
    messages.tsx                   M1  Zprávy (список конверсаций)
    cart.tsx                       K1  Košík
    account.tsx                    U1  Účet
  listing/[id].tsx                 C5  Detail inzerátu                 push
  listing/[id]/photos.tsx          C6  Galerie                         fullScreenModal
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
  sell/result/[listingId].tsx      P5  Výsledek kontroly               push (из потока и из push-уведомления)
  checkout/_layout.tsx             Stack
    delivery.tsx                   K2  Doručení
    pickup-point.tsx               K3  Výdejní místo (WebView)         fullScreenModal
    payment.tsx                    K4  Souhrn a platba
    result.tsx                     K5  Výsledek platby                 gestureEnabled: false
  auth/_layout.tsx                 Stack, presentation: modal
    index.tsx                      A1  Přihlášení
    register.tsx                   A2  Registrace
    verify.tsx                     A3  Ověření e-mailu
    forgot.tsx                     A4  Zapomenuté heslo
    reset.tsx                      A5  Nové heslo
  login-required.tsx               A0  Přihlaste se (гейт)             formSheet (medium)
  account/
    orders/index.tsx               U2  Moje objednávky
    orders/[id].tsx                U3  Detail objednávky
    listings.tsx                   U4  Moje inzeráty
    sales/index.tsx                U5  Prodeje
    sales/[id].tsx                 U6  Detail prodeje
    wallet/index.tsx               U7  Peněženka
    wallet/payout.tsx              U8  Výplata                         formSheet (large)
    profile.tsx                    U9  Osobní údaje
    settings.tsx                   U10 Nastavení
  admin/                           только role = admin, иначе редирект на U1 + тост
    index.tsx                      AD0 Administrace
    reviews/index.tsx              AD1 Ruční kontrola
    reviews/[listingId].tsx        AD2 Detail kontroly
    reports/index.tsx              AD3 Nahlášené zprávy
    reports/[messageId].tsx        AD4 Detail hlášení
    users/index.tsx                AD5 Uživatelé
    users/[id].tsx                 AD6 Uživatel a role
    products/index.tsx             AD7 Katalog modelů
    products/[id].tsx              AD8 Model (id = new для создания)
    payouts/index.tsx              AD9 Výplaty (условно, Q17)
```

### 3.2 Табы

| Таб | Иконка (Lucide) | Бейдж | Гость |
|---|---|---|---|
| Katalog | `search` | — | доступен |
| Prodat | `circle-plus` | — | экран-приглашение войти |
| Zprávy | `message-circle` | число непрочитанных конверсаций (9+ → «9+») | экран-приглашение войти |
| Košík | `shopping-bag` | число пар в корзине | экран-приглашение войти |
| Účet | `user-round` | точка, если у админа есть очередь, или у продавца есть заказы «k odeslání» | экран входа/регистрации |

Повторный тап по активному табу: скролл к началу, затем pop стека к корню.

### 3.3 Гейт входа

Гость видит каталог, фильтр, деталь и может сохранять фильтры (они на устройстве, Q10).
Действия «Přidat do košíku», «Napsat prodejci», «Nový inzerát» открывают **A0** (лист); табы Prodat, Zprávy, Košík и Účet гостю показывают встроенное приглашение с теми же кнопками. Лист A0: «Přihlaste se, abyste mohli
nakupovat, prodávat a psát prodejcům.» + «Pokračovat přes Google» + «Přihlásit se e-mailem». После
входа действие выполняется автоматически (pending intent), лист закрывается.

### 3.4 Диплинки и уведомления

Схема `solecheck://` (в Expo Go — `exp://…/--/`). Цели уведомлений:

| Событие | Текст уведомления | Открывает |
|---|---|---|
| Новое сообщение | «{jméno}: {text}» / «{jméno} poslal(a) fotku» | `chat/[id]` |
| AI-проверка готова | «Inzerát {model} je zveřejněn» / «Inzerát {model} čeká na ruční kontrolu» / «Inzerát {model} neprošel kontrolou» | `sell/result/[listingId]` |
| Пару купили | «Prodáno: {model}. Odešlete ji do {N} dnů.» **[ARCH]** срок | `account/sales/[id]` |
| Заказ отправлен | «Objednávka {č.} je na cestě» | `account/orders/[id]` |
| Вывод обработан | «Výplata {částka} byla odeslána» | `account/wallet` |

Remote push только на Android (EAS-сборка). В Expo Go на iOS удалённых пушей нет: бейджи табов
обновляются по WebSocket/опросу, пока приложение открыто (§ 10).

---

## 4. Пользовательские потоки

### 4.1 Вход и регистрация

```mermaid
flowchart TD
  G[Гость: действие требует входа] --> A0[A0 лист «Přihlaste se»]
  U1g[Таб Účet гостем] --> A1
  A0 -->|Pokračovat přes Google| GO[Системный браузер Google OAuth]
  A0 -->|Přihlásit se e-mailem| A1[A1 Přihlášení]
  GO -->|успех| DONE[Возврат к действию / в Účet]
  GO -->|отмена| A0
  GO -->|ошибка| A0E[Тост «Přihlášení přes Google se nezdařilo»]
  A1 -->|e-mail + heslo| CHK{Ответ}
  CHK -->|ok| DONE
  CHK -->|неверные данные| A1E[Ошибка под формой]
  CHK -->|e-mail не подтверждён| A3[A3 Ověření e-mailu]
  A1 -->|Vytvořit účet| A2[A2 Registrace]
  A2 -->|ok| A3
  A2 -->|e-mail занят| A2E[«Účet s tímto e-mailem už existuje» + Přihlásit se]
  A3 -->|верный код| DONE
  A3 -->|неверный / истёк| A3E[Ошибка + Poslat znovu через 60 s]
  A1 -->|Zapomenuté heslo?| A4[A4 e-mail]
  A4 --> A5[A5 код + новое heslo]
  A5 -->|ok| A1OK[A1 с тостом «Heslo změněno. Přihlaste se.»]
```

Подтверждение e-mail и сброс пароля — **6-значным кодом**, не ссылкой: ссылки в Expo Go ведут на
`exp://`-адреса, которые ненадёжно открываются из почты. **[ARCH]** почтовый сервис.

### 4.2 Каталог, фильтр, сохранённый фильтр

```mermaid
flowchart TD
  C1[C1 Katalog] -->|поиск| S[Запрос: debounce 300 ms] --> C1
  C1 -->|кнопка фильтра| C2[C2 Filtr]
  C2 -->|меняю параметры| CNT[Кнопка «Zobrazit 128 párů» пересчитывается] --> C2
  C2 -->|Zobrazit| C1F[C1 с чипами активных фильтров]
  C2 -->|Uložit filtr| SV[Сохранено на устройстве, тост «Filtr uložen»]
  C1F -->|× на чипе| C1F
  C1 -->|Řadit| C3[C3 Řazení] --> C1
  C1 -->|иконка закладки| C4[C4 Uložené filtry]
  C4 -->|тап по фильтру| C1F
  C4 -->|свайп / Smazat| C4
  C1 -->|карточка| C5[C5 Detail]
  C1 -->|0 результатов| E[EmptyState «Nic jsme nenašli» + Zrušit filtry]
```

### 4.3 Деталь объявления и AI-карта

```mermaid
flowchart TD
  C5[C5 Detail] -->|свайп фото / тап| C6[C6 Galerie, зум]
  C5 -->|ⓘ в AI-карте| INFO[Лист «Jak funguje AI kontrola»]
  C5 -->|Přidat do košíku| L{Вошёл?}
  L -->|нет| A0[A0] --> C5
  L -->|да| ADD[Тост «Přidáno do košíku» + Zobrazit košík]
  C5 -->|Napsat prodejci| L2{Вошёл?}
  L2 -->|да| M2[M2 Chat: существующая или новая конверсация]
  C5 -->|моё объявление| OWN[Вместо CTA: Upravit · Stáhnout z prodeje]
  C5 -->|status sold| SOLD[Плашка «Prodáno», CTA скрыты]
  C5 -->|«Další nabídky tohoto modelu»| C5b[C5 другого объявления]
```

### 4.4 Создание объявления и AI-проверка

```mermaid
flowchart TD
  P0[P0 Prodat] -->|Nový inzerát| P1[P1 Model: поиск в каталоге]
  P0 -->|черновик| P2
  P1 -->|нет модели| P1E[EmptyState Q9]
  P1 -->|выбрал| P2[P2 Detaily: velikost, stav, cena, popis]
  P2 --> P3[P3 Fotky: 6 слотов]
  P3 -->|все 6| P4[P4 Souhrn]
  P4 -->|Odeslat ke kontrole| UP[Загрузка фото, прогресс]
  UP -->|ошибка сети| UPE[«Fotky se nepodařilo nahrát» + Zkusit znovu, черновик сохранён]
  UP -->|ok, status=checking| P5W[P5 «Kontrolujeme vaše fotky»]
  P5W -->|можно уйти| AWAY[Уведомление / бейдж, когда готово]
  P5W --> R{Результат AI}
  R -->|ok и pravost ≥ 90 %| OK[P5 «Inzerát je zveřejněn» + AI-карта]
  R -->|pravost < 90 % или suspicious| SP[P5 «Čeká na ruční kontrolu»]
  R -->|fake| REJ[P5 «Inzerát neprošel kontrolou»]
  SP -->|админ одобрил| OK
  SP -->|админ отклонил + причина| REJ
  REJ -->|Upravit fotky| P3
  REJ -->|Smazat koncept| P0
  OK -->|Zobrazit inzerát| C5[C5 Detail]
```

Черновик (`draft`) сохраняется после P1 и после каждого шага; выход из потока («×») спрашивает
только если есть несохранённые изменения в текущем шаге.

### 4.5 Чат

```mermaid
flowchart TD
  C5[C5 Detail] -->|Napsat prodejci| M2[M2 Chat]
  M1[M1 Zprávy] -->|конверсация| M2
  PUSH[Уведомление] --> M2
  M2 -->|текст + Odeslat| SEND[Оптимистично: «Odesílá se»] --> ST{Сервер}
  ST -->|ok| SENT[✓ Odesláno → ✓✓ Přečteno]
  ST -->|ошибка| FAIL[«Neodesláno · Zkusit znovu»]
  M2 -->|+| PH[Лист: Vyfotit · Vybrat z galerie] --> SEND
  M2 -->|долгий тап по чужому сообщению| ACT[Kopírovat · Nahlásit zprávu]
  ACT -->|Nahlásit| M3[M3 подтверждение] --> REP[Метка «Nahlášeno» у сообщения]
  M2 -->|карточка пары сверху| C5
  M2 -->|Koupit на карточке| K1[K1 Košík с этой парой]
```

### 4.6 Корзина → доставка → оплата

```mermaid
flowchart TD
  K1[K1 Košík] -->|пара продана| GONE[Строка «Prodáno» + Odebrat, итог без неё]
  K1 -->|Pokračovat k doručení| K2[K2 Doručení]
  K2 -->|выбор перевозчика| CAR[Zásilkovna / PPL / Balíkovna, 100 Kč]
  CAR -->|Vybrat výdejní místo| K3[K3 WebView виджет перевозчика]
  K3 -->|выбрал| K2
  K3 -->|виджет не загрузился| K3E[ErrorState + Zkusit znovu]
  K2 -->|контакт: jméno, telefon, e-mail| K4[K4 Souhrn a platba]
  K4 -->|Zaplatit 5 990 Kč| RES[Бронь пар **ARCH**] --> PS[Stripe PaymentSheet]
  RES -->|пару купил другой| K1X[Возврат в K1 с объяснением]
  PS -->|отмена| K4
  PS -->|ok| WH{Webhook подтвердил?}
  WH -->|да| K5OK[K5 «Děkujeme, zaplaceno»]
  WH -->|ещё нет| K5P[K5 «Ověřujeme platbu» опрос до 30 s]
  K5P -->|подтвердилось| K5OK
  K5P -->|таймаут| K5U[K5 «Platbu ještě ověřujeme» + Moje objednávky]
  PS -->|отказ карты| K5F[Ошибка в PaymentSheet, остаёмся в K4]
  K5OK --> U3[U3 Detail objednávky]
```

### 4.7 Аккаунт: заказы, продажи, объявления, кошелёк

```mermaid
flowchart TD
  U1[U1 Účet] --> U2[U2 Moje objednávky] --> U3[U3 Detail: таймлайн доставки]
  U3 -->|status shipped| CONF[Potvrdit převzetí Q13]
  U3 -->|Napsat prodejci| M2[M2]
  U1 --> U4[U4 Moje inzeráty] -->|сегменты статусов| U4
  U4 -->|active| C5[C5 владельца: Upravit, Stáhnout]
  U4 -->|checking/rejected| P5[P5 Výsledek kontroly]
  U4 -->|draft| P2[P2 продолжить]
  U1 --> U5[U5 Prodeje] --> U6[U6 Detail prodeje]
  U6 -->|Označit jako odeslané| SH[Číslo zásilky Q14 → status shipped]
  U6 -->|Zrušit objednávku Q15| CAN[Alert → возврат Stripe]
  U1 --> U7[U7 Peněženka] -->|Vybrat peníze| U8[U8 Výplata] --> U7
  U1 --> U9[U9 Osobní údaje]
  U1 --> U10[U10 Nastavení] -->|Odhlásit se| OUT[Alert → C1 гостем]
  U1 -->|role admin| AD0[AD0 Administrace]
```

### 4.8 Админ

```mermaid
flowchart TD
  AD0[AD0 Administrace: счётчики очередей] --> AD1[AD1 Ruční kontrola]
  AD1 --> AD2[AD2 Detail: 6 фото, AI-результат, данные]
  AD2 -->|Schválit, можно поправить stav и vady| OK[status active, reviewed_by = admin]
  AD2 -->|Zamítnout + důvod| REJ[status rejected]
  OK & REJ --> AD1N[Следующий в очереди]
  AD0 --> AD3[AD3 Nahlášené zprávy] --> AD4[AD4: сообщение + 5 соседних]
  AD4 -->|Vyřešeno| AD3
  AD4 -->|Skrýt zprávu Q18| AD3
  AD0 --> AD5[AD5 Uživatelé: поиск] --> AD6[AD6 Role customer/admin]
  AD6 -->|себя понизить нельзя| AD6
  AD0 --> AD7[AD7 Katalog modelů] --> AD8[AD8 Model: přidat / upravit]
  AD0 -.->|если Q17 = ручная выплата| AD9[AD9 Výplaty]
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
| **Частичные данные** | Нет фото модели → нейтральная подложка с иконкой `image-off`; нет AI-проверки у своего черновика → бейдж «Bez kontroly»; нет телефона в профиле → подсказка при оформлении. | |
| **Нет доступа** | Гость → A0. Не-админ по ссылке в `admin/*` → U1 + тост «Na tuto stránku nemáte přístup». Чужая конверсация / неопубликованное объявление → `ErrorState` «Inzerát není dostupný» + «Zpět do katalogu». | |
| **Сессия истекла** | 401 → тихое обновление токена **[ARCH]**; если не удалось — A1 с тостом «Přihlášení vypršelo. Přihlaste se znovu.» Ввод в формах сохраняется. | |
| **Деструктивное действие** | Системный `Alert` с деструктивной кнопкой справа/внизу; заголовок-вопрос, одна строка последствий. | «Smazat koncept?» / «Tuto akci nelze vrátit.» / «Smazat» · «Zrušit» |
| **Успех короткого действия** | `Toast` снизу над таб-баром, 4 s, с действием при необходимости. Haptic success. | «Přidáno do košíku» · «Zobrazit» |
| **Отправка формы** | Кнопка → спиннер + disabled, поля read-only; ошибка поля — под полем красным текстом с иконкой; общая ошибка — `Banner` над кнопкой. | |

---

## 6. Экраны

Формат: назначение → структура сверху вниз → состояния → клавиатура и жесты. Тексты UI даны
кавычками «…» на чешском. Размеры — в pt/dp, токены из § 7. Отступ экрана `gutter` = 16.

### 6.1 Вход (A0–A5)

#### A0 Přihlaste se (лист-гейт)
- **Структура:** граббер; заголовок `title2` «Přihlaste se»; строка `callout` по контексту
  («…abyste mohli nakupovat» / «…psát prodejcům» / «…prodávat»); `Button` Google (§ 8.1, вариант
  `google`) «Pokračovat přes Google»; `Button secondary` «Přihlásit se e-mailem»; ссылка «Nemáte účet? Vytvořit účet».
- **Состояния:** Google в процессе → кнопка со спиннером, остальное disabled; отмена → без ошибки;
  ошибка → `Banner danger` «Přihlášení přes Google se nezdařilo. Zkuste to znovu.»; офлайн → обе кнопки
  disabled + «Vyžaduje připojení».

#### A1 Přihlášení
- **Структура:** шапка «×» (модалка); `title1` «Přihlášení»; Google-кнопка; разделитель «nebo»;
  `Input` «E-mail» (`email-address`, `autoComplete="email"`, `textContentType="username"`);
  `Input` «Heslo» (secure, кнопка-глаз «Zobrazit heslo», `textContentType="password"`); ссылка
  «Zapomenuté heslo?»; `Button primary` «Přihlásit se» (липкая над клавиатурой); «Nemáte účet? Vytvořit účet».
- **Состояния:** валидация при blur: «Zadejte platný e-mail»; кнопка активна при непустых полях;
  отправка → спиннер; неверные данные → `Banner danger` «Nesprávný e-mail nebo heslo.» (не уточняем, что
  именно, безопасность); не подтверждён → переход в A3 с отправкой нового кода; слишком много попыток →
  «Příliš mnoho pokusů. Zkuste to za {N} min.»; офлайн → кнопка disabled.
- **Клавиатура:** `returnKeyType` next → done (= отправка); экран скроллится, кнопка видна над клавиатурой.

#### A2 Registrace
- **Поля:** «Jméno a příjmení» (`name`), «E-mail», «Heslo» (`newPassword`, подсказка «Alespoň 8 znaků»,
  индикатор выполнения требования с иконкой ✓, не только цвет). Под кнопкой `footnote`: «Registrací
  souhlasíte s Obchodními podmínkami a Zásadami ochrany osobních údajů.» (ссылки, Q21).
- **CTA:** «Vytvořit účet». Ошибки: e-mail занят → под полем «Účet s tímto e-mailem už existuje.» + ссылка
  «Přihlásit se»; слабый пароль → под полем.

#### A3 Ověření e-mailu
- **Структура:** `title1` «Zkontrolujte e-mail»; `callout` «Poslali jsme 6místný kód na **{email}**.»;
  `CodeInput` 6 ячеек (`oneTimeCode`, `number-pad`, вставка из буфера, автоотправка при 6 цифрах);
  «Poslat kód znovu» (неактивна 60 s: «Poslat znovu za 0:42»); «Změnit e-mail» → назад.
- **Состояния:** неверный код → ячейки с `border` danger + текст «Kód není správný.» + haptic warning;
  истёк → «Platnost kódu vypršela. Pošlete si nový.»; успех → haptic success, закрыть модалку.

#### A4 Zapomenuté heslo / A5 Nové heslo
- A4: «Zadejte e-mail k účtu. Pošleme vám kód pro nastavení nového hesla.» → «Poslat kód». Ответ всегда
  нейтральный (не раскрываем, есть ли аккаунт): «Pokud účet existuje, kód je na cestě.»
- A5: `CodeInput` + «Nové heslo» → «Nastavit heslo» → A1 с тостом «Heslo změněno. Přihlaste se.»
- Аккаунт только через Google, а пользователь пытается войти паролем → «Tento účet používá přihlášení
  přes Google.» + Google-кнопка. **[ARCH]** подтвердить, что API различает этот случай.

### 6.2 Каталог (C1–C6)

#### C1 Katalog (таб)
- **Назначение:** найти пару; главный экран приложения.
- **Структура:**
  1. Шапка (не системная, скроллится вместе): логотип-словесный знак «Sole**Check**» (Check на лайме,
     `radius.xs`) слева; справа `IconButton` `bookmark` «Uložené filtry».
  2. Строка поиска (`SearchField`, 44): плейсхолдер «Hledat model, značku, SKU…»; справа от неё
     `IconButton` фильтра 44×44 (`sliders-horizontal`, `bg.inverse`) с бейджем числа активных фильтров (лайм).
  3. Чипы активных фильтров (горизонтальный скролл, `Chip` с «×»): «Nike», «EU 43», «do 6 000 Kč»,
     «AI stav 8+», «Nové»… Последний чип «Zrušit vše», если чипов ≥ 2. Скрыт, если фильтров нет.
  4. Строка итога: «**128 párů**» слева (плюралы § 11); справа `TextButton` «Řadit: Nejnovější ▾».
  5. Сетка `ListingCard` 2 колонки, gap 12, `FlashList`, пагинация (бесконечный скролл).
- **При скролле:** поиск и фильтр прилипают к верху (sticky header), логотип уходит.
- **Состояния:**
  | Состояние | Вид |
  |---|---|
  | Загрузка | 6 скелетон-карточек |
  | Пусто без фильтров (нет объявлений вообще) | `EmptyState` `package-open` «Zatím tu nic není» / «Buďte první, kdo nabídne pár.» / «Prodat boty» |
  | Пусто с фильтрами | `EmptyState` `search-x` «Nic jsme nenašli» / «Zkuste upravit filtr nebo hledaný výraz.» / «Zrušit filtry» |
  | Ошибка | `ErrorState` + «Zkusit znovu» |
  | Офлайн | баннер + кэш последней выдачи; без кэша — `EmptyState` `wifi-off` «Katalog se načte, až budete online.» |
- **Жесты:** pull-to-refresh; тап по карточке → C5 (shared-element не используем: в Expo Go нестабилен).

#### C2 Filtr (лист, large detent)
- **Структура:** граббер; шапка: «Filtr» `title2` + `TextButton` «Vymazat vše»; скроллимый контент из секций
  (заголовок секции `title3` слева, сводка значения `subhead` secondary справа); липкая нижняя панель:
  `Button secondary` «Uložit» (иконка `bookmark-plus`) + `Button primary` «Zobrazit 128 párů» (живой счётчик,
  debounce 300 ms; во время пересчёта — спиннер вместо числа «Zobrazit…»).
- **Секции в порядке ТЗ:**
  1. **Značka** — чипы 6 самых частых + «+ 14» → под-лист со списком всех брендов (поиск, чекбоксы). Сводка «2 vybrané».
  2. **Model** — появляется, когда выбран хотя бы один бренд: поле-поиск по моделям выбранных брендов, выбранные модели чипами.
  3. **Velikost** — `SegmentedControl` «EU · US · UK» (по умолчанию из настроек, Q27) + сетка `SizeChip` 6 в ряд,
     мультивыбор. Значения EU 35–48 шагом 0,5 (только существующие в выдаче **[ARCH]**).
  4. **Cena** — `RangeSlider` + два поля «Od» / «Do» (`number-pad`, суффикс «Kč»). Сводка «1 500 – 6 000 Kč».
  5. **Stav** — `SegmentedControl` «Vše · Nové · Nošené».
  6. **AI známka stavu** — `Slider` 1–10, сводка «min. 8 / 10» или «Libovolná». Под ним `footnote` с
     текстовой меткой уровня («8 = velmi dobrý stav»).
  7. **Barva** — `ColorSwatch` 44×44 в ряд со скроллом, под выбранными — подпись; сводка «bílá, černá».
     Палитра: bílá, černá, šedá, béžová, hnědá, červená, růžová, oranžová, žlutá, zelená, modrá, fialová,
     vícebarevná (кружок разделён на 4 сектора, не градиент).
  8. **Kategorie** — чипы «Lifestyle · Běh · Basketbal · Skate».
  9. **Pohlaví** — чипы «Pánské · Dámské · Unisex · Dětské».
  10. **Rok vydání** — два `Select` «Od» / «Do» (годы из каталога).
- **Состояния:** счётчик 0 → кнопка «Žádné páry neodpovídají» (disabled) + подсказка над панелью «Zkuste
  zmírnit filtr»; ошибка счётчика → кнопка «Zobrazit výsledky» (без числа); офлайн → фильтр работает по кэшу,
  счётчик скрыт.
- **Жесты:** свайп вниз закрывает без применения (изменения не сохраняются; если изменено — без
  подтверждения, это дешево повторить). «Vymazat vše» сбрасывает сразу, без диалога, с тостом «Filtr
  vymazán · Zpět».

#### C3 Řazení (лист, medium)
Радио-список: «Nejnovější» (по умолчанию) · «Nejlevnější» · «Nejdražší» · «Nejvyšší AI známka». Выбор
применяется сразу и закрывает лист.

#### C4 Uložené filtry (лист, medium)
- Список строк: название (автоматически: «Nike, Jordan · EU 43 · do 6 000 Kč»), под ним `footnote` «Uloženo
  12. 3.». Тап → применить и закрыть. Свайп влево (iOS) / долгий тап (Android) → «Smazat».
- Пусто: `EmptyState` `bookmark` «Žádné uložené filtry» / «Nastavte filtr a uložte si ho tlačítkem Uložit.»
- Лимит 10: при попытке сохранить 11-й — Alert «Máte 10 uložených filtrů. Smažte některý starší.»

#### C5 Detail inzerátu
- **Назначение:** решить, покупать ли пару; доверие через AI-карту.
- **Структура:**
  1. Галерея 6 фото во всю ширину, высота 4:3 (не больше 55 % экрана), пагинатор-точки (активная — пилюля),
     счётчик «1/6» для VoiceOver. Поверх: круглая кнопка «Zpět» (только если нет системного хедера, см. § 10)
     на `bg.raised` level1. Тап → C6.
  2. Мета-строка `subhead` secondary: «Jordan · SKU DZ5485-612» слева, справа `Badge` «Nové» / «Nošené».
  3. Название `title1`: «Air Jordan 1 High “Chicago”» (модель + colorway).
  4. Цена `priceLarge` «5 890 Kč»; справа `footnote` «+ doprava 100 Kč».
  5. Размер: строка `bodyStrong` «Velikost EU 43» + `footnote` secondary «US 9,5 · UK 8,5» (выбранная в
     настройках система — первой).
  6. **AI-карта** (`AICard`, § 8.6).
  7. Описание продавца (`body`, свёрнуто до 4 строк, «Zobrazit více»). Пусто → секция скрыта.
  8. Продавец: `Avatar` (инициалы) + имя `bodyStrong` + `footnote` «Na SoleCheck od 2026».
  9. Параметры модели (список «ключ — значение»): Kategorie, Pohlaví, Barva, Rok vydání.
  10. «Další nabídky tohoto modelu» — горизонтальная лента мини-карточек (размер + цена + AI), если есть.
  11. Липкая нижняя панель (level1): `Button secondary` «Napsat prodejci» + `Button primary` «Přidat do košíku».
- **Варианты:**
  | Ситуация | Нижняя панель / вид |
  |---|---|
  | Пара уже в корзине | primary → «V košíku · Zobrazit» (ведёт в K1) |
  | Моё объявление (`active`) | «Upravit» (secondary) + «Stáhnout z prodeje» (Alert, Q22) |
  | `sold` | Плашка `Banner neutral` «Tento pár je prodaný.» вместо панели; AI-карта остаётся |
  | Ручная проверка (`reviewed_by` ≠ null) | в AI-карте бейдж «Ověřeno ručně» |
  | Объявление недоступно (draft/checking/rejected чужое, удалено) | `ErrorState` `eye-off` «Inzerát není dostupný» / «Zpět do katalogu» |
- **Состояния:** загрузка — скелетон галереи + 4 строки + блок AI-карты; фото не загрузилось — плитка
  `bg.photo` с `image-off` и «Fotku se nepodařilo načíst»; офлайн — кэш, CTA disabled «Vyžaduje připojení».
- **Жесты:** горизонтальный свайп по галерее; edge-swipe назад (iOS) не конфликтует: галерея начинает
  перехват с 20 pt от края.

#### C6 Galerie (fullScreenModal)
Чёрный фон в обеих темах, фото `contain`, пинч-зум до 4×, двойной тап 1×↔2,5×, свайп вниз закрывает
(при reduce motion — без параллакса, кнопка «Zavřít» всегда видна). Подпись ракурса снизу: «Bok · 1/6».
Если есть вады, связанные с ракурсом (Q26), — список под фото.

### 6.3 Продажа (P0–P5)

Шаги потока: **1 Model · 2 Detaily · 3 Fotky · 4 Souhrn**. Шапка каждого шага: «×» (закрыть поток, черновик
остаётся) или «‹» (назад), заголовок «Nový inzerát · krok 2 ze 4», под ним `Stepper` из 4 сегментов.

#### P0 Prodat (таб)
- **Структура:** `title1` «Prodat boty»; `callout` «Nafoťte 6 fotek. AI ověří pravost a stav a váš inzerát
  dostane AI kartu.»; три шага-иконки (`camera` · `scan-search` · `badge-check`) с подписями «6 fotek»,
  «AI kontrola», «Inzerát s AI kartou»; `Button accent` «Nový inzerát»; секция «Rozpracované» — черновики
  (миниатюра, модель, «krok 2 ze 4», «Smazat» свайпом).
- **Гость:** встроенное приглашение войти (те же тексты, что A0).

#### P1 Model
- `SearchField` автофокус, «Hledat model nebo SKU»; результаты из `products`: миниатюра 56, «Nike Dunk Low»,
  `footnote` «Panda · DD1391-100». До ввода — список популярных (по количеству объявлений **[ARCH]**).
- **Пусто по запросу:** `EmptyState` `search-x` «Model v katalogu zatím není» / «Katalog modelů průběžně
  doplňujeme. Zkuste hledat podle SKU z krabice.» (Q9).
- Выбор → черновик создаётся (`draft`) → P2.

#### P2 Detaily
- Карточка выбранной модели (миниатюра + название + «Změnit»).
- **Velikost (EU)** — сетка `SizeChip` (одиночный выбор), подсказка `footnote` с пересчётом выбранной:
  «US 9,5 · UK 8,5 pro Nike».
- **Stav** — `SegmentedControl` «Nové · Nošené» (обязательно, без значения по умолчанию).
- **Cena** — `Input` `number-pad` с суффиксом «Kč», формат с пробелами при вводе; под полем «Kupující
  zaplatí {cena} Kč + doprava 100 Kč.» Валидация: целое 1–1 000 000 **[ARCH]** «Zadejte cenu v korunách».
- **Popis** — `TextArea` необязательно, 0/1000 символов, плейсхолдер «Např. nošené dvakrát, bez vad, původní
  tkaničky.»
- Липкая кнопка «Pokračovat» (disabled, пока не выбраны размер, состояние, цена; при тапе на disabled — скролл к
  первому пустому полю с ошибкой).

#### P3 Fotky
- `title2` «Nafoťte 6 povinných fotek»; `footnote` «Dobré světlo, celá bota v záběru, bez filtrů.»
- Сетка 2×3 `PhotoSlot` (§ 8.7): «Bok», «Špička», «Pata», «Podrážka», «Štítek», «Krabice». Пустой слот —
  контурная схема ракурса (SVG-иллюстрация одной линией), подпись, `camera`. Тап → лист «Vyfotit» /
  «Vybrat z galerie» / (если заполнен) «Zobrazit» · «Nahradit» · «Odebrat».
- Первое открытие слота «Štítek» — подсказка: «Štítek je uvnitř boty na jazyku. Musí být čitelné SKU a
  velikost.» Слот «Krabice» — подсказка из Q8.
- Счётчик «4 ze 6» над кнопкой; «Pokračovat» активна при 6/6.
- **Состояния слота:** пусто · загружается превью · заполнено · ошибка («Fotku se nepodařilo načíst» +
  повтор) · низкое разрешение (< 1080 px по короткой стороне **[ARCH]**) → `warning` «Fotka je málo ostrá,
  AI ji nemusí vyhodnotit» (можно оставить).
- **Разрешения:** камера/галерея запрашиваются при первом тапе; отказ → лист «Povolte přístup k fotoaparátu
  v Nastavení» + «Otevřít Nastavení» (`Linking.openSettings`).

#### P4 Souhrn
- Сводка: миниатюры 6 фото (тап → P3), модель, размер, состояние, цена, описание; у каждого блока «Upravit».
- `Banner info`: «Po odeslání fotky zkontroluje AI. Během kontroly nelze fotky měnit.»
- `Button accent` «Odeslat ke kontrole».
- **Отправка:** полноэкранный прогресс загрузки «Nahráváme fotky… 3 ze 6» (линейный прогресс), отмена
  недоступна после 100 %. Ошибка сети → `ErrorState` «Fotky se nepodařilo nahrát. Koncept je uložený.» +
  «Zkusit znovu». Успех → P5 (replace, чтобы «назад» не вёл в поток).

#### P5 Výsledek kontroly (`sell/result/[listingId]`)
Один экран, содержимое по статусу. Шапка: «Výsledek AI kontroly», кнопка «Hotovo» (→ U4).

| Статус | Вид |
|---|---|
| **checking (AI работает)** | Иллюстрация-скан: 6 миниатюр, по ним проходит лаймовая линия (при reduce motion — статичная картинка без линии). `title2` «Kontrolujeme vaše fotky» / «Kontrola obvykle trvá jen chvíli. Můžete aplikaci zavřít, dáme vám vědět.» (точное время **[ARCH]**) Шаги: ✓ «Fotky nahrány» · ◌ «AI analyzuje pravost a stav» · ○ «Výsledek». Экран сам обновляется (WebSocket/опрос **[ARCH]**). Android: предложение включить уведомления, если не включены. |
| **active (ok)** | Haptic success. `Badge` лайм «Ověřeno AI» + `title1` «Inzerát je zveřejněn»; `AICard` полная; `Button primary` «Zobrazit inzerát», `TextButton` «Prodat další pár». |
| **checking + ручная проверка** | Иконка `user-round-search` в `warning.subtle`; `title2` «Čeká na ruční kontrolu» / «AI si u některých fotek nebyla jistá, proto inzerát zkontroluje člověk. Obvykle to netrvá dlouho. Dáme vám vědět.» (Q5, Q6). Без чисел. |
| **rejected** | Иконка `shield-x` в `danger.subtle`; `title2` «Inzerát neprošel kontrolou»; при наличии — «Důvod: {text админа}» (Q19); `AICard` в варианте `rejected` (вады), без процента, если отклонил AI; советы «Co zkusit: ostřejší fotky, čitelný štítek, celá bota v záběru»; `Button primary` «Upravit fotky a zkusit znovu» (→ P3), `TextButton` danger «Smazat koncept». |
| **ошибка AI-сервиса** | «Kontrola se zdržela. Zkusíme to znovu automaticky.» **[ARCH]** ретраи очереди. |

### 6.4 Сообщения (M1–M3)

#### M1 Zprávy (таб)
- Строка `ConversationRow` 72: миниатюра пары 48 (`radius.sm`) с маленьким аватаром собеседника в углу;
  имя `bodyStrong` + время справа («14:07», «včera», «12. 3.»); вторая строка — модель пары `footnote`
  secondary; третья — последнее сообщение (1 строка, «Vy: …» для своих, «Fotka» с иконкой `image`).
  Непрочитанное: имя и текст `semibold`, точка-индикатор лайм с контуром + a11y «nepřečteno».
- Роль в конверсации меткой: «Kupuji» / «Prodávám» (`Badge neutral`), чтобы различать.
- **Пусто:** `EmptyState` `message-circle` «Zatím žádné zprávy» / «Napište prodejci přímo z detailu inzerátu.» / «Procházet katalog».
- **Гость:** приглашение войти. **Офлайн:** кэш списка + баннер.

#### M2 Chat
- **Шапка:** «‹», аватар-инициалы + имя `title3`; справа `IconButton` `ellipsis` → лист «Zobrazit inzerát».
  (Блокировки нет, Q18.)
- **Карточка пары** (закреплена под шапкой, сворачивается при скролле до одной строки): миниатюра, модель,
  «EU 43 · AI 9/10 · **5 890 Kč**», кнопка `Button sm primary` «Koupit» (только для покупателя; у продавца
  нет кнопки; `sold` → `Badge` «Prodáno»).
- **Лента:** разделители дат «Dnes», «Včera», «12. března»; пузыри `ChatBubble` (мои справа `chat.mine*`,
  чужие слева); фото в пузыре 240×240 max, тап → полноэкранный просмотр; под своими сообщениями время +
  статус: `clock` «Odesílá se» · `check` «Odesláno» · `check-check` «Přečteno» (иконка + a11y-текст) ·
  `alert-circle` danger «Neodesláno · Zkusit znovu». Сообщение, на которое я пожаловался: «Nahlášeno» `footnote`.
  Скрытое модератором: курсивом «Zpráva byla skryta moderátorem» (Q18).
- **Композер:** `IconButton` «+» (`plus`, лист «Vyfotit» / «Vybrat z galerie»), поле «Napište zprávu…» (растёт
  до 5 строк, 2000 символов), `IconButton` отправки 44 круг `accent.solid` с `arrow-up` `accent.onSolid`;
  disabled, пока пусто. Выбранное фото — превью-чип над полем с «×» и прогрессом загрузки.
- **Состояния:** загрузка — 4 скелетон-пузыря; новая конверсация — пустая лента с подсказкой в центре
  «Zeptejte se na stav, další fotky nebo předání.»; соединение потеряно — баннер `warning` «Připojování…»
  (сообщения уходят в очередь); офлайн — композер disabled «Jste offline».
- **Клавиатура и жесты:** лента инвертирована, клавиатура поднимает композер (keyboard-controller, § 10);
  скролл вниз сворачивает клавиатуру (`keyboardDismissMode="interactive"` на iOS); долгий тап по сообщению →
  action sheet: «Kopírovat» (+ «Nahlásit zprávu» для чужих). Haptic light при отправке.

#### M3 Nahlásit zprávu (лист)
«Nahlásit zprávu?» / «Zprávu uvidí administrátor SoleCheck. Odesílatel se o nahlášení nedozví.» + цитата
сообщения; `Button danger` «Nahlásit» + «Zrušit». Успех → тост «Zpráva nahlášena».

### 6.5 Корзина и оформление (K1–K5)

#### K1 Košík (таб)
- `title1` «Košík»; группы по продавцу (Q11): заголовок группы `subhead` «Prodává {jméno}»; строка `CartItem`:
  фото 72, модель, «EU 43 · Nošené · AI 9/10», цена справа, `IconButton` `trash-2` «Odebrat» (без диалога,
  тост «Odebráno · Zpět»).
- Итог (липкая панель): «Mezisoučet 8 340 Kč», «Doprava 2 × 100 Kč» (`footnote`: «Každý prodejce posílá
  zvlášť.»), «**Celkem 8 540 Kč**»; `Button primary` «Pokračovat k doručení».
- **Состояния:** пусто → `EmptyState` `shopping-bag` «Košík je prázdný» / «Procházet katalog»; пара продана
  или снята → строка приглушена, `Badge danger` «Už není k dispozici», в итог не входит, кнопка активна, если
  остались доступные; изменилась цена → `Badge warning` «Cena změněna: 5 490 Kč»; гость → приглашение войти;
  офлайн → кнопка disabled.

#### K2 Doručení
- Шапка «Doručení», шаг «1 ze 2».
- **Způsob doručení:** три `RadioCard` с логотипами перевозчиков (официальные лого — допустимое исключение из
  «одна библиотека иконок»): «Zásilkovna — výdejní místo nebo Z-BOX», «PPL — Parcelshop nebo
  Parcelbox», «Balíkovna — pobočka nebo box»; справа «100 Kč».
- **Výdejní místo:** после выбора перевозчика — строка-кнопка «Vybrat výdejní místo» (`map-pin`) → K3.
  Выбрано → название, адрес, `TextButton` «Změnit».
- **Kontakt pro dopravce:** «Jméno a příjmení», «Telefon» (`phone-pad`, префикс «+420», формат
  «777 123 456»), «E-mail» — предзаполнены из профиля; чекбокс «Uložit do profilu» (вкл).
- CTA «Pokračovat k platbě»; disabled-причина под кнопкой: «Vyberte výdejní místo».

#### K3 Výdejní místo (fullScreenModal, WebView)
Шапка «×» + «Výdejní místo · Zásilkovna». Внутри — официальный виджет перевозчика (Packeta widget, PPL
ParcelShop map, Balíkovna) в `react-native-webview`; выбор передаётся через `postMessage` **[ARCH]**.
Загрузка — скелетон-карта; ошибка/таймаут 15 s — `ErrorState` «Mapu výdejních míst se nepodařilo načíst» +
«Zkusit znovu»; отказ геолокации — виджет работает с поиском по адресу (подсказка «Zadejte město nebo PSČ»).

#### K4 Souhrn a platba
- Шаг «2 ze 2». Блоки: пары (миниатюры), доставка (перевозчик, пункт, контакт, «Změnit»), итог.
- `footnote`: «Platba kartou přes Stripe. Údaje o kartě SoleCheck neukládá.» + иконка `lock`.
- `Button accent` «Zaplatit 8 540 Kč» → Stripe PaymentSheet (системный лист Stripe, тема light/dark по
  приложению, `appearance.colors.primary` = `action.primary`, локаль `cs`).
- **Состояния:** подготовка платежа — спиннер в кнопке «Připravujeme platbu…»; пара за это время продана →
  Alert «Jeden z párů mezitím koupil někdo jiný» → K1; отмена PaymentSheet — остаёмся без ошибки; отказ карты —
  текст ошибки показывает сам PaymentSheet; сеть — `Banner danger` «Platbu se nepodařilo zahájit. Zkuste to
  znovu.»

#### K5 Výsledek platby
- **Успех:** иконка `circle-check` на `success.subtle`, `title1` «Zaplaceno. Děkujeme!», «Objednávka č.
  SC-10234» (формат номера **[ARCH]**), «Prodejce pár odešle na výdejní místo. Stav sledujte v Moje objednávky.»;
  `Button primary` «Zobrazit objednávku», `TextButton` «Pokračovat v nákupu». Haptic success. Корзина очищена.
- **Ověřujeme:** спиннер + «Ověřujeme platbu…» (до 30 s опроса).
- **Не подтвердилось за 30 s:** «Platbu ještě ověřujeme. Jakmile ji banka potvrdí, objednávka se objeví v
  Moje objednávky.» + «Moje objednávky». Свайп назад отключён на всех вариантах.

### 6.6 Аккаунт (U1–U10)

#### U1 Účet (таб)
- **Гость:** `title1` «Účet» + приглашение (Google / e-mail / «Vytvořit účet»).
- **Вошёл:** шапка: `Avatar` 56 + имя `title2` + e-mail `footnote`; затем группы `ListRow` (иконка, название,
  значение/бейдж справа, шеврон):
  - **Nákupy:** «Moje objednávky» (бейдж «1 na cestě»)
  - **Prodej:** «Moje inzeráty» (число активных), «Prodeje» (бейдж warning «2 k odeslání»), «Peněženka»
    (значение «12 480 Kč»)
  - **Zprávy:** «Konverzace» → таб Zprávy (ТЗ: список конверсаций в аккаунте)
  - **Administrace** (только admin): строка с бейджем суммарной очереди
  - **Účet:** «Osobní údaje», «Nastavení»

#### U2 Moje objednávky
Список `OrderRow`: миниатюра(ы), «Objednávka SC-10234 · 12. 3. 2026», `StatusBadge` (§ 11.3), сумма.
Сегмент сверху «Aktivní · Dokončené». Пусто: «Zatím jste nic nekoupili» / «Procházet katalog».

#### U3 Detail objednávky
- `StatusTimeline` вертикальный: «Zaplaceno 12. 3. 14:10» → «Odesláno 13. 3.» (+ «Číslo zásilky 123…»
  с кнопкой копирования, Q14) → «Doručeno». Текущий шаг — лайм-точка с контуром + жирный текст; будущие —
  контур; отменён — `x` danger «Zrušeno · peníze vráceny {datum}».
- Блоки: пары, доставка (перевозчик, пункт), платба («Zaplaceno kartou», сумма с разбивкой).
- Действия: «Napsat prodejci» (→ M2), при `shipped` — `Button primary` «Potvrdit převzetí» (Alert «Potvrdit
  převzetí? Potvrďte, až budete mít boty v ruce. Prodejci se tím uvolní peníze.») (Q13).

#### U4 Moje inzeráty
- `SegmentedControl` прокручиваемый (чипы): «Aktivní (3) · Na kontrole (1) · Koncepty (2) · Zamítnuté (0) · Prodané (5)».
- Строка: фото, модель, «EU 43 · 5 890 Kč», `StatusBadge`; для active — «AI 9/10».
- Тап: active/sold → C5 в режиме владельца; checking/rejected → P5; draft → продолжить поток.
- Действия (свайп/долгий тап): «Upravit» (active, Q23), «Stáhnout z prodeje» (active, Q22), «Smazat»
  (draft/rejected; Alert «Smazat inzerát? Tuto akci nelze vrátit.»).
- Пусто (по сегменту): «Žádné aktivní inzeráty» + «Nový inzerát».

#### U5 Prodeje / U6 Detail prodeje
- U5: как U2, но с точки зрения продавца; сегмент «K odeslání · Odeslané · Dokončené».
- U6: пара, покупатель (имя), **куда отправить**: перевозчик + пункт выдачи + контакт покупателя (имя, телефон)
  с кнопками копирования; срок отправки, если есть **[ARCH]**. Действия: `Button primary` «Označit jako
  odeslané» → лист с полем «Číslo zásilky (nepovinné)» (Q14) → «Potvrdit odeslání»; `TextButton` danger
  «Zrušit objednávku» (Alert «Zrušit objednávku? Kupujícímu vrátíme {částka}. Inzerát se znovu zveřejní.»)
  (Q15); «Napsat kupujícímu».

#### U7 Peněženka **[ARCH]** модель кошелька
- Карточка баланса (`bg.inverse`, цифры `priceLarge` `text.inverse`): «K výplatě **12 480 Kč**»; под ней
  «Čeká na doručení 5 890 Kč» с `ⓘ` → лист «Peníze za prodej připíšeme, až kupující potvrdí převzetí.»
- `Button accent` «Vybrat peníze» (disabled при 0: «Zatím nemáte co vybrat»; при открытой заявке: «Výplata se
  zpracovává»).
- История `TransactionRow`: иконка направления (`arrow-down-left` зелёным + «+» / `arrow-up-right` + «−»),
  «Prodej · Nike Dunk Low», дата, сумма со знаком (знак и иконка, не только цвет), статус для выплат
  («Zpracovává se» / «Odesláno» / «Zamítnuto»).
- Пусто: `EmptyState` `wallet` «Zatím žádné pohyby» / «Peníze za prodané páry uvidíte tady.»

#### U8 Výplata (лист, large)
- «Částka» — `Input` с суффиксом Kč, по умолчанию весь доступный баланс, `TextButton` «Vše».
- «Číslo účtu» — один `Input`, принимает `123456789/0800`, `19-123456789/0800` или IBAN `CZ65 0800 …`;
  валидация формата и контрольной суммы на клиенте; «Majitel účtu» (предзаполнено именем).
- Чекбокс «Zapamatovat účet».
- `Button accent` «Požádat o výplatu {částka}» → Alert-подтверждение с суммой и последними 4 цифрами счёта →
  тост «Žádost o výplatu odeslána» → U7. Ошибки: «Částka je vyšší než zůstatek», «Neplatné číslo účtu».

#### U9 Osobní údaje
Поля «Jméno a příjmení», «Telefon» (для перевозчиков), «E-mail» (read-only, `footnote` «E-mail nelze změnit»
**[ARCH]**), «Změnit heslo» (только для e-mail-аккаунтов → A4-подобный поток). Сохранение — кнопка «Uložit»
в шапке, активна при изменениях.

#### U10 Nastavení
- **Vzhled:** «Podle systému» (по умолчанию) · «Světlý» · «Tmavý» (радио).
- **Velikosti:** «EU» (по умолчанию) · «US» · «UK» — система, первой показываемая в карточках и деталях.
- **Oznámení:** Android — переключатель «Push oznámení» (системное разрешение); iOS (Expo Go) — строка
  `footnote` «Na iPhonu jsou oznámení dostupná jen v aplikaci, když je otevřená.»
- **Právní informace:** «Obchodní podmínky», «Zásady ochrany osobních údajů» (Q21).
- «Odhlásit se» (Alert «Odhlásit se?»), «Smazat účet» (danger, Q20: Alert «Smazat účet? Smažeme váš profil,
  inzeráty a konverzace. Tuto akci nelze vrátit.» + повторный ввод пароля / подтверждение Google).
- Внизу `footnote` «SoleCheck {verze}».

### 6.7 Админ (AD0–AD9)

Все экраны в стеке `admin/*`, вход из U1. Тот же визуальный язык, плотнее: строки 56, `footnote`-метаданные.
Каждое действие админа подтверждается и даёт тост; ошибки конкурентности («Tuto kontrolu už vyřídil jiný
administrátor.») → тост + обновление списка.

#### AD0 Administrace
Плитки-счётчики 2×2: «Ruční kontrola **4**», «Nahlášené zprávy **2**», «Uživatelé», «Katalog modelů **52**»;
(+ «Výplaty **1**», если Q17). Нулевая очередь — «Vše vyřízeno» с `check`.

#### AD1 Ruční kontrola
Список старейшие сверху: фото «Bok», модель, «EU 43 · 5 890 Kč», «AI: pravost 84 % · stav 7/10 · Sporné»,
время ожидания «čeká 3 h». Пусто: `EmptyState` `circle-check` «Žádné inzeráty ke kontrole».

#### AD2 Detail kontroly
- Сетка 6 фото с подписями ракурсов → C6 с зумом (главный инструмент).
- `AICard` вариант `admin`: все числа, вердикт («Sporné» / «Padělek?»), вады, `model_version`.
- Данные объявления: модель + SKU каталога (для сверки со «Štítek»), размер, состояние, цена, описание, продавец
  (имя, «inzerátů: 4, zamítnutých: 1» **[ARCH]**).
- Блок «Úprava hodnocení» (свёрнут): `NumberStepper` stav 1–10, редактируемый список вад.
- Липкая панель: `Button danger` «Zamítnout» → лист «Důvod zamítnutí» (обязательно; быстрые чипы «Nečitelný
  štítek», «Neodpovídá modelu», «Podezření na padělek», «Nekvalitní fotky» + свободный текст) → «Zamítnout
  inzerát»; `Button primary` «Schválit» → Alert «Schválit a zveřejnit?». После — следующий в очереди.

#### AD3 Nahlášené zprávy / AD4 Detail hlášení
- AD3: строка: текст сообщения (2 строки) или «Fotka», отправитель, «nahlášeno 12. 3. 14:20».
- AD4: само сообщение крупно, 5 сообщений до и после серым (контекст **[ARCH]**: ТЗ разрешает админу читать
  только сообщения с жалобой — если контекст недоступен, показываем только сообщение), объявление-контекст,
  участники. Действия: «Skrýt zprávu» (danger, Q18), «Vyřešeno» (primary).
- Пусто: «Žádná nahlášení».

#### AD5 Uživatelé / AD6 Uživatel a role
- AD5: поиск «Hledat e-mail nebo jméno» (обязателен, без полного списка), строки: имя, e-mail, `Badge` «Admin».
- AD6: профиль (имя, e-mail, телефон, «registrace 12. 3. 2026», число объявлений и заказов **[ARCH]**);
  `SegmentedControl` «Zákazník · Administrátor» → Alert «Udělit roli administrátora? {jméno} získá přístup
  k administraci.» Свою роль понизить нельзя: контрол disabled + «Vlastní roli nemůžete změnit».

#### AD7 Katalog modelů / AD8 Model
- AD7: поиск + фильтр по бренду; строка: фото 48, «Nike Dunk Low · Panda», «DD1391-100 · 2021»; FAB/кнопка
  в шапке «Přidat model».
- AD8 форма: «Značka» (`Select` + «Nová značka»), «Model», «Barevné provedení», «Hlavní barva» (палитра
  фильтра), «Kategorie», «Pohlaví», «SKU» (уникальность: «Model s tímto SKU už existuje»), «Datum vydání»
  (дата-пикер), «Hlavní fotka» (`PhotoSlot` одиночный). «Uložit» в шапке. Удаления нет (Q25).

#### AD9 Výplaty (условно, Q17)
Список заявок: продавец, сумма, счёт (полностью, копирование), дата; действия «Označit jako odeslané» /
«Zamítnout» (с причиной). Детали определяет architecture.md.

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

**Статус-бар:** `dark` в светлой теме, `light` в тёмной (`theme.statusBar`). На C6 всегда `light`.

**Повышенный контраст** (iOS Increase Contrast / Android high-contrast text): `text.secondary` и
`text.tertiary` → `text.primary`, `border.default` → `border.strong`. Реализуется в провайдере темы
(`AccessibilityInfo.isHighTextContrastEnabled` на Android; на iOS в Expo Go флага нет — пропускаем).

### 7.2 Контраст (проверен тестом)

WCAG 2.2 AA: текст ≥ 4,5:1, крупный текст и границы UI ≥ 3:1. `node --test design/tokens.test.ts` падает,
если любая пара ниже минимума. Результат: **51 пара × 2 темы, 0 ошибок.**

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
`alert-circle`, `trash-2`, `ellipsis`, `x`, `chevron-left`, `chevron-right`, `lock`, `wifi-off`, `eye-off`, `info`.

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
| `google` | светлая: белый + контур `border.default` + лого; тёмная: `#131314` + лого | Только «Pokračovat přes Google» (гайдлайн Google) |

Размеры: lg 52 (`radius.lg`, `button`), md 44 (`radius.md`), sm 36 (`radius.full`, `buttonSmall`). Иконка слева 20.
Loading: спиннер вместо подписи, ширина не меняется, a11y-лейбл «{подпись}, načítání». Пара кнопок в нижней
панели: secondary слева 40 %, primary/accent справа 60 %.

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
- Фото 1:1, `radius.lg`, `bg.photo`, `cover`. Поверх слева сверху `AIScoreBadge`.
- Под фото: название `bodyStrong` 2 строки максимум (модель + colorway), `footnote` secondary «EU 43 · nošené»,
  цена `price`.
- Состояния: скелетон (та же геометрия), фото не загрузилось (`image-off`), нажатие (масштаб 0,97).
- a11y: одна фокусируемая единица, лейбл «Air Jordan 1 High Chicago, velikost EU 43, nošené, 5 890 korun,
  ověřeno AI, stav 9 z 10».
- Мини-вариант (`compact`, 120 ширина) для «Další nabídky tohoto modelu» и чата.

### 8.6 AI-компоненты

**AIScoreBadge** (на карточке): пилюля `bg.raised` + level1, высота 24, `radius.full`. Внутри иконка
`shield-check` 14 `text.primary`, текст «9/10» (`badge`, `text.primary`) и точка 7 pt цвета уровня с контуром
1 `border.strong`. Точка — дополнительный признак, смысл несут иконка и число (лайм на белой пилюле не
различим, поэтому не основной сигнал).
Ручная проверка — та же пилюля, иконка `user-round-check`.

**AICard** (деталь, P5, AD2). Всегда `ai.cardBg`, `radius.xl`, отступ 16:
1. Шапка: `shield-check` + «AI kontrola SoleCheck» `title3` `ai.cardText`; справа `VerdictBadge`.
2. Две плитки `ai.cardRaised` (`radius.lg`): «**97** %» `scoreLarge` + «pravděpodobnost pravosti» + `Meter`;
   «**9** / 10» + «stav · Výborný» + `Meter`. Шкала: трек `ai.meterTrack`, заливка `ai.meterFill`, высота 6,
   `radius.full`.
3. Вады: заголовок «Zjištěné vady» `subhead`; список с иконкой `circle-alert` 16 `ai.scoreMid` + текст; пусто →
   `circle-check` + «Bez viditelných vad».
4. Подвал `footnote` `ai.cardTextSecondary`: «Kontrola 12. 3. 2026 · model {model_version}» + `IconButton` `info`
   «Jak funguje AI kontrola» → лист с объяснением и дисклеймером (Q3).

Варианты: `public` (как выше), `pending` (плитки-скелетоны + «Probíhá kontrola…»), `rejected` (без процента,
только вады, бейдж danger), `admin` (+ вердикт модели и `authenticity_pct` с двумя знаками).

**VerdictBadge**: `ok` — лайм + `shield-check` + «Ověřeno AI»; `ok` после ручной — лайм + `user-round-check` +
«Ověřeno ručně»; `review` — `warning.solid` + `shield-alert` + «Čeká na kontrolu»; `suspicious` (админ) — то же +
«Sporné»; `rejected` — `danger.solid` + `shield-x` + «Zamítnuto». Иконка + слово всегда, цвет третий признак.

**Уровни состояния** (`condition_score`): 9–10 «Výborný», 7–8 «Velmi dobrý», 5–6 «Dobrý», 3–4 «Opotřebený»,
1–2 «Silně opotřebený». Цвет точки: 7–10 `scoreHigh`, 5–6 `scoreMid`, 1–4 `scoreLow`.

### 8.7 PhotoSlot
Квадрат, `radius.lg`. Пусто: контур 1,5 пунктир `border.strong`, схема ракурса (SVG одной линией,
`text.tertiary`), подпись `caption` снизу на пилюле, `camera`. Заполнено: фото `cover`, подпись на пилюле
`bg.raised`, в углу `check` в круге `success.solid`. Загрузка: фото с оверлеем scrim + круговой прогресс.
Ошибка: `alert-circle` danger + «Zkusit znovu». Предупреждение качества: угловой бейдж `warning.solid` `!`
+ a11y «upozornění: fotka je málo ostrá». a11y: «Fotka Bok, prázdné, dvojitým klepnutím vyfotíte».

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
мин. 18, `badge`. Подписи всегда видны. a11y: `role="tab"`, «Zprávy, 3 nepřečtené», `selected`.
Почему не native tabs: нужна лайм-пилюля и одинаковый вид на обеих платформах; системные табы iOS не дают
кастомного индикатора. Компромисс: нет Liquid Glass на iOS 26.

### 8.13 Прочие
`SegmentedControl` (трек `bg.control`, выбранный сегмент `bg.raised` + level1 в светлой / `bg.controlPressed`
в тёмной, высота 40 + hitSlop), `RangeSlider` и `Slider` (трек 4 `border.default`, активная часть
`text.primary`, ручки 28 белые с контуром `border.strong`, a11y `adjustable` с шагом: цена 500 Kč, AI 1),
`ColorSwatch` (44, контур `border.default`; выбран — кольцо 2 `border.focus` + `check` контрастного цвета),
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
| **Таймауты** | Нет действий с ограничением времени, кроме кода подтверждения (срок указан текстом) и брони при оплате (**[ARCH]**, если есть — показывать оставшееся время текстом). |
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
| Фото: камера, галерея, сжатие | `expo-image-picker`, `expo-image-manipulator`, `expo-image` | ✓ | Сжатие до ~2048 px **[ARCH]** |
| Виджеты пунктов выдачи | `react-native-webview` | ✓ | K3 |
| Оплата | `@stripe/stripe-react-native` (PaymentSheet) | ✓ | Без Apple Pay в Expo Go (нужен merchant ID и своя сборка) |
| Вход через Google | `expo-auth-session` / `expo-web-browser` | ✓ | **[ARCH]** схема redirect в Expo Go |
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
пока приложение открыто; при возврате в приложение (`AppState active`) — обновление счётчиков. В U10 честный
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
| Номер заказа | `SC-10234` **[ARCH]** | |

**Плюралы** (`Intl.PluralRules('cs')`: one / few / many / other):

| Слово | 1 | 2–4 | 5+, 0 | дробь |
|---|---|---|---|---|
| pár | 1 pár | 2 páry | 5 párů | — |
| inzerát | 1 inzerát | 3 inzeráty | 5 inzerátů | — |
| zpráva | 1 zpráva | 2 zprávy | 7 zpráv | — |
| fotka | 1 fotka | 4 fotky | 6 fotek | — |
| prodejce | 1 prodejce | 2 prodejci | 5 prodejců | — |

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

### 11.3 Статусы

| Сущность | Значение | Текст | Бейдж (иконка, цвет) |
|---|---|---|---|
| listing | `draft` | Koncept | `pencil`, neutral |
| listing | `checking` (AI) | Kontroluje AI | `scan-search`, warning |
| listing | `checking` (у админа) | Čeká na ruční kontrolu | `user-round-search`, warning |
| listing | `active` | Aktivní | `circle-check`, success |
| listing | `sold` | Prodáno | `package`, neutral (`bg.inverse`) |
| listing | `rejected` | Zamítnuto | `shield-x`, danger |
| order | `payment pending` | Čeká na platbu | `clock`, warning |
| order | `paid` + `new` | Zaplaceno (kupující) / K odeslání (prodejce) | `circle-check` success / `package` warning |
| order | `shipped` | Odesláno | `truck`, info |
| order | `delivered` | Doručeno | `circle-check`, success |
| order | `cancelled` | Zrušeno | `x`, neutral |
| order | `refunded` | Peníze vráceny | `undo-2`, neutral |
| payout | заявка / выплачено / отклонено **[ARCH]** | Zpracovává se / Odesláno / Zamítnuto | `clock` warning / `circle-check` success / `x` danger |
| ai verdict | `ok` / `suspicious` / `fake` | Ověřeno AI / Sporné / Pravděpodobně padělek (только админ) | § 8.6 |

Продавцу и покупателю слово «padělek» не показываем: продавцу — «Inzerát neprošel kontrolou».

---

## Приложение: сверка с архитектурой

Когда появятся `docs/architecture.md` и `docs/api.yaml`, проверить все пометки **[ARCH]**, особенно:
модель кошелька и выплат (U7, U8, AD9, Q13, Q16, Q17), бронь пар при оплате (K4), доставку за продавца (Q11),
поля `tracking_number`, причина отказа, скрытие сообщения (Q14, Q18, Q19), снятие с продажи (Q22), структуру
`defects` (Q26), канал обновления статуса проверки и счётчиков (WebSocket / опрос), Google OAuth в Expo Go,
формат кодов подтверждения e-mail, формат номера заказа.

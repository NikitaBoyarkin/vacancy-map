# Дата и счётчик снимка читаются из снимка

Written against: `6ce52c8`

Контекст для исполнителя: это статический сайт Astro 7 (`base: "/vacancy-map"`, сборка в `docs/`) о рынке вакансий аналитиков. `public/assets/stats.json` и `dynamics.json` — единственный источник цифр снимка; `src/lib/site.ts` — единственный форматтер даты. Правило проекта уже сформулировано в `src/lib/site.ts:8-10`: «Numbers copied into prose drift; numbers read from the snapshot cannot». Сейчас оно нарушено в четырёх местах, и читатель видит на одной странице два разных снимка.

## Evidence chain

- Surface: `/about/` (карточка и раздел «Провенанс», «Ограничения»), `/eda/` (лид и «Одна дата»), панель «Рынок» и модалка «Срезы рынка» на `/`.
- Problem: `src/pages/about.astro:31` печатает `snapshot.generated` сырым ISO → в собранном `docs/about/index.html` стоит «в снимке 2026-12-03», а `:128` в том же файле — «29 ноября 2026»; `:121` — зашитые «557 открытым вакансиям», тогда как `dynamics.json.flowBase` = 578 и `stats.total` = 573. `src/pages/eda.astro:59,413` печатает сырое ISO, тогда как `role/[role].astro:46` и `company/[slug].astro:158` дают «3 декабря 2026». `src/scripts/map.ts:370,405` — «Данные за 2026-12-03» и «Снимок 2026-12-03», хотя `<details>` той же страницы (`src/pages/index.astro:217`) — «снимок 3 декабря 2026».
- Design evidence: `src/lib/site.ts:8-10` (числа только из снимка), `site.ts:57-61` (`snapshotDate()` — единственный формат), `about.astro:14` (переменная `snapshotLabel` посчитана и не используется), `src/styles/tokens.css` тут не при чём — это контракт данных, не токенов.
- Owner: `src/lib/site.ts` (формат и чтение снимка), `data/build_web.py` (форма JSON) — форма JSON не меняется.
- Scope and affected surfaces: `src/pages/about.astro`, `src/pages/eda.astro`, `src/pages/index.astro`, `src/scripts/map.ts`, `tests/test_claims_freshness.py`.
- Uncertainty: нет. Все значения воспроизводимы: `stats.json` → `generated: "2026-12-03"`, `total: 573`; `dynamics.json` → `flowBase: 578`.

## Design decision

Дата снимка рендерится одним форматтером (`snapshotDate`) и одним значением на страницу; клиентская панель получает уже отформатированную строку из разметки, а не форматирует ISO сама. Знаменатель возрастного среза читается из `dynamics.flowBase`. Новый форматтер не вводится: `snapshotDate()` уже импортирован в `about.astro` и используется пятью страницами.

## Reuse

- `snapshotDate()` — `src/lib/site.ts:58`.
- `stats()` — `src/lib/site.ts:35`; паттерн чтения JSON для новой `flowBase()` — там же (`fs` + `path.join(process.cwd(), "public/assets/…")`, кэш в модульной переменной).
- Exemplar готовой формулировки: `src/pages/role/[role].astro:46,150` — «в снимке от 3 декабря 2026».

Новый примитив не нужен: `flowBase()` — вторая функция в существующем модуле снимка, а не новая абстракция.

## Changes

1. `src/lib/site.ts`
   - Change: добавить `export function flowBase(): number` — читает `public/assets/dynamics.json`, возвращает `flowBase` (с кэшем, как `stats()`); `0`, если файла или поля нет.
   - Preserve: `snapshotDate`, `money`, `percent`, `salaryCoverage`, `navItems`, `hasSnapshotPair` без изменений.
   - Verify: `about.astro` печатает 578 вместо 557.

2. `src/pages/about.astro`
   - Change: `:31` — `в снимке {snapshot.generated}` → `в снимке {snapshotLabel}`; `:121` — `относятся к 557 открытым вакансиям` → `относятся к {flowBase()} открытым вакансиям`; `:128` — `страницы поиска, 29 ноября 2026.` → `страницы поиска, снимок {snapshotLabel}.`
   - Preserve: `:14` (`snapshotLabel`), карточки-числа из `stats()`, структура разделов.
   - Verify: в `docs/about/index.html` нет строк `2026-12-03`, `557`, `29 ноября`.

3. `src/pages/eda.astro`
   - Change: импорт `snapshotDate` из `../lib/site`; `:59` — `Снимок {eda.generated}` → `Снимок {snapshotDate(eda.generated)}`; `:413` — то же.
   - Preserve: локальные `fmt`/`money` и вся разметка страницы.
   - Verify: лид `/eda/` читается «Снимок 3 декабря 2026: 573 вакансий…».

4. `src/pages/index.astro`
   - Change: на `<main id="main" class="app">` добавить `data-snapshot-label={snapshotLabel}` (переменная уже есть, `:10`).
   - Preserve: `app`-режим, `visually-hidden` h1, все `id`, на которые опирается `map.ts`.
   - Verify: атрибут есть в `docs/index.html`.

5. `src/scripts/map.ts`
   - Change: в начале модуля (рядом с `fmt`, `:25`) вычислить `const snapshotLabel = document.querySelector("[data-snapshot-label]")?.getAttribute("data-snapshot-label") ?? "";`; в `fillStats()` (`:370`) — `Данные за ${snapshotLabel || s.generated}.`; в `renderSlices()` (`:405`) — `Снимок ${snapshotLabel || s.generated}.`
   - Preserve: все остальные строки панели и модалки, `persist()`, фолбэк на ISO, если атрибут исчезнет.
   - Verify: на `/` панель «Рынок» — «Данные за 3 декабря 2026.», модалка — «Снимок 3 декабря 2026.»

6. `tests/test_claims_freshness.py`
   - Change: заменить зашитые `STALE_TOTALS = (579, 585)` и `STALE_DATE = "24 ноября"` на вычисляемые из `public/assets/dynamics.json`: все значения `history[:-1]` — устаревшие счётчики, все `history[:-1][i][0]`, отформатированные как `snapshotDate`, — устаревшие даты; плюс проверка, что `flowBase` не вписан литералом в `src/pages/about.astro`.
   - Preserve: `CLAIM_FILES`, тест «stats — текущий снимок», тесты `SnapshotIsTheSourceTest`.
   - Verify: тест краснеет на дереве до шага 2 (содержит `557` и `29 ноября`) и зеленеет после.

## Scope

- Inherit: `/`, `/about/`, `/eda/` и все страницы, читающие `snapshotDate` (формат не меняется, только применяется).
- Verify: `/role/`, `/company/`, `/vacancy/`, `/changes/` — после сборки даты по-прежнему человеческие, ISO остаётся только в служебных местах.
- Exclude: `src/pages/vacancy/[id].astro:70` (ISO в meta description — не видимая проза), таблица провенанса `/changes/` (ISO там уместен как техническая ссылка на `data/snapshots/<дата>/`), README (`stats:begin` регенерируется `scripts/readme_stats.py`, руками не правится), дизайн-токены и вёрстка.

## Validation

- Product: открыть `/vacancy-map/about/`, `/vacancy-map/eda/`, `/vacancy-map/` — дата снимка везде «3 декабря 2026», знаменатель возраста 578.
- Interface: `/about/` (карточки, «Ограничения», «Провенанс»), `/eda/` (лид и блок «Одна дата»), `/` (панель «Рынок», модалка «Срезы рынка», `<details>` «Что это за карта», футер); ширины 360 и 1440; темы dark/light/cyberpunk — строки текстовые, регресс вёрстки не ожидается.
- System: убедиться, что на страницах не появился второй форматтер даты и что `snapshotDate` остался единственным.
- Repository: `bun run build` → exit 0; `python3 -m unittest discover tests` → ok; `bun test tests` → ok; `bun run check` → 0 errors. Затем `grep -c "2026-12-03" docs/about/index.html docs/eda/index.html` → 0 в обоих.

## Stop conditions

- Остановиться, если `python3 -m unittest discover tests` красный **до** правок (`test_readme_stats.py`, `test_eda.py`) — это отдельный дрейф, чинить его в этом плане нельзя.
- Остановиться, если `flowBase` в `dynamics.json` окажется `null` или отсутствует: тогда знаменатель надо не подставлять, а оставить прежнюю формулировку и сообщить.
- Остановиться, если `data/build_web.py` уже пишет предформатированную дату (`generatedLabel`) — тогда клиентский шаг 5 сводится к чтению этого поля, а шаг 4 не нужен; согласовать до правок.

## Design documentation

- После приёмки: в `README.md` (раздел «Как это устроено», абзац «Данные») добавить строку: «Дата снимка рендерится только `snapshotDate()`; клиентская панель читает готовую подпись из `data-snapshot-label`, ISO в видимую прозу не попадает». Разделы `/about/` в этом же PR не дублировать.

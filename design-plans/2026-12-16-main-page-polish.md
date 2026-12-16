# Главная: доступность, первый кадр и читаемость диалога

2026-12-16. Вход — просьба «улучши главную» и загруженный навык `base-ui`.
Base UI **не применяется**: в проекте нет `@astrojs/react`, ни одного импорта
`@base-ui/*`, а контракты разметки карты и состояния в `map.ts` запрещают
миграцию комбобокса и диалогов на React-примитивы. Навык использован как
 чек-лист доступности, не как библиотека. All changes in place, vanilla Astro.

## Исходное состояние (baseline)

- `bun run check`: 0 errors, 4 hints.
- `bun test tests`: 439 pass. `python3 -m unittest discover tests`: 182 pass.
- Критический путь главной: 135 092 B gzip при бюджете 143 360 B (`BUDGET_KB=140`).
- Рабочее дерево **не чисто**: ~1700 правок незакоммиченной работы
  `2026-12-15-main-slices-honesty.md`. Ни одна из них не переписывается.

## Найденное

| Ось | Что | Доказательство |
|---|---|---|
| доступность | Cyberpunk `--text-muted: #828bb8` даёт **3.72:1** на `#2f334d` (чипы, колодцы, `surface-secondary`) — ниже порога 4.5 | замер в Chrome: `.chip` 3.72; на странице 4.61, на карточке 4.86 — провал именно на wells |
| первый кадр | Preload латинского Rubik в `Base.astro` не совпадает с `src` в `fonts.css` (`?v=2`): шрифт качается **дважды**, ~25 КБ вне бюджета | `Base.astro:191` против `public/fonts/fonts.css:32`; регрессия `08c052c12` после всех perf-планов |
| первый кадр | `buildCitySelect()` сортирует 80 городов через `localeCompare(…,"ru")` до `data-rendered` | `map.ts:463`; `map-without-d3.md:116`: 39 мс на первый `localeCompare`, CPU ×4 в профиле |
| визуал | Кнопка закрытия «Срезов рынка» уезжает за кадр при прокрутке диалога | в Chrome: `scrollTop 0 → 374`, bbox close `y 83 → −291`; `.modal-card` `(surfaces.css:50)` скроллится, `.close` абсолютный |

## Решения

| REQ | Правка | Приёмка |
|---|---|---|
| REQ-001 | Cyberpunk `--text-muted` → `#99a3d4`; в комментарии — замеры по поверхностям | `tests/test_token_contrast.py`: muted ≥ 4.5 на всех поверхностях всех трёх тем; тест падает на старом `#828bb8` |
| REQ-002 | В `Base.astro` добавить `?v=2` к preload латинского Rubik | `tests/test_page_weight.py`: head-preload шрифта обязан совпадать с `src` `@font-face` (учёт query); тест падает без `?v=2` |
| REQ-003 | Перенести `buildCitySelect()` из строки 463 к строке 480 — после первого кадра, но **до** `restoreFromUrl()` | deep-link `?city=…` по-прежнему выбирает город; `data-rendered` наступает без сортировки |
| REQ-004 | `.modal-card > .close` — sticky с плаванием; `.modal-card` — тонкий скроллбар и `overscroll-behavior: contain` | в Chrome после прокрутки на низ кнопки остаётся в кадре; бюджет байт зелёный |

## Что отклонили

- **Переход на Base UI / React.** Нет `@astrojs/react`, а AGENTS.md замораживает
  разметку комбобокса, id карты и состояние/жесты в `map.ts`.
- **Уменьшать `vacancies.json` и снимать preload шрифтов.** Оба варианта с
  числами отклонены в `map-fast-start.md` / `map-frame-without-rows.md`;
  REQ-002 — не «снять», а *починить* адрес, чтобы браузер качал один файл.
- **Менять стартовый кадр карты на телефоне.** `projectFrame()` и тесты
  (`map-render.test.ts:545-582`) уже зажимают подписи в 390×844; правка фокуса
  ломает закреплённую раскладку.
- **Трогать данные/прозу снимка и незакоммиченную работу 15.12.**

## Порядок проверки

`bun run check` → `bun test tests` → `python3 -m unittest discover tests`
→ `bun run build` → повтор тестов → Chrome: close в кадре после скролла,
`?city=` deep link, контраст `.chip` в cyberpunk. Коммит/push — только по просьбе.

## Чем проверено (после правок)

- `bun run check`: 0 errors, 4 hints (те же, что до правок).
- `bun test tests`: 439 pass. `python3 -m unittest discover tests`: **184** pass
  (было 182 — добавлен `test_token_contrast.py`; красный при возврате
  `#828bb8`, проверено подменой значения).
- `bun run build`: 1679 страниц, modulepreload 1679, новый штамп `docs/.build-from`.
- `test_page_weight.py::test_font_preloads_match_font_face_src`: зелёный;
  контрольная подмена — убрать `?v=2` из копии HTML — даёт mismatch, то есть
  тест ловит именно двойную загрузку.
- Chrome (served `docs/`): один запрос `rubik-latin…woff2?v=2` вместо двух;
  `.chip` cyberpunk 5.02:1; после `scrollTop=374` крестик в кадре (`y=95`
  вместо `−291`); `?city=Екатеринбург` выбирает город из 81 option;
  `data-rendered=1`, горизонтального переполнения на 390 px нет.
- Render gate: `pass vacancy-map · circle: 263 · data-rendered='1'`.

Коммит и push **не делались** — в дереве остаются чужие незакоммиченные правки.

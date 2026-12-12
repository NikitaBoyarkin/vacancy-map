# AGENTS.md

## Публикация

- Репозиторий **публичный**, GitHub Pages **включён**: источник — ветка `main`, папка `/docs`.
  Сайт: <https://nikitaboyarkin.github.io/vacancy-map/>. Решение владельца от 2026-12-10:
  сначала публичность, потом Pages — в этом порядке, а не наоборот.
- Публикация = push в `main`: Pages пересобирает сайт из `docs/` сам, отдельного воркфлоу нет.
  Поэтому `docs/` в коммите обязан соответствовать исходникам — `bun run build` перед пушем.
- `git push` — только по явной просьбе. Локальный коммит сайт не публикует.
- Репозиторий открыт, значит в нём не должно появиться секретов: `.env` в игноре (там ключ
  PostHog, он же уезжает в клиентский бандл), в `data/contacts/` — только корпоративные
  карьерные адреса и каналы, которые сайт и так показывает на карточке компании.

## Что нельзя ломать

- `state`, фильтры, список, шортлист, сравнение и URL-состояние в `src/scripts/map.ts` —
  переносится только отрисовка и жесты.
- Контракт разметки карты (`#map`, `#hex`, `#cities`, `#points`, `#rings`, `#labels`,
  `#focus-ring`, `#legend`, `#layer-note`, `#live`) — менять только вместе с планом.
- Подсказки поиска (`#search`, `#search-results`, `#search-results-list`, `.suggest`) —
  комбобокс: `listbox` содержит только варианты, подвал и «ничего не нашлось» лежат рядом
  с ним, связь идёт через `aria-activedescendant`. Правила списка — в `search-suggest.ts`
  (сколько строк, куда уходит стрелка), разметка — `refreshSuggestions` в `map.ts`.
- Числа снимка в прозе страниц, `jsonLd` в `<Base>`, ручная правка блока цифр README —
  их ловят `tests/test_claims_freshness.py`, `tests/test_schema.py`, `tests/test_readme_stats.py`.
- Связи вакансий — инвариант, а не оформление: причина связи берётся из данных, ребро одно
  на пару (взаимное по построению), у вакансии минимум `MIN_DEGREE` соседей, потолок
  `RELATED_LIMIT`. Один индекс соседей (`src/lib/related.ts`) кормит и блок «Похожие»,
  и граф `/graph/` (`buildVacancyGraph`), поэтому «упростить» один из них нельзя.
  Держат `tests/related.test.ts` и `tests/vacancy-graph.test.ts` на реальном снимке.
- Марки вакансий не касаются друг друга ни на каком масштабе: раскладка — `layoutMarkers`
  в `src/lib/map-render.ts`, точка отходит не дальше `MARKER_SHIFT_WIDE` и иначе вливается
  в кружок с числом. Сетка экранных ячеек и порог `POINT_ZOOM` удалены: на городском кадре
  Москвы они давали 14 761 касание. Держит `tests/map-markers.test.ts` на реальном снимке.
- Блок `<!-- description:start -->…<!-- description:end -->` в теле заметки — машинный:
  его пишет `scripts/vacancy-notes.ts` из `data/descriptions/<снимок>.json`, а `notes:check`
  сверяет. Правка текста объявления руками = переписанное объявление работодателя.
  Ежедневный цикл описания не перекачивает: полный краул — только явно (`data/crawl/`).

## Описания вакансий

Владелец хочет у **всех** вакансий максимально полное описание — и у снимка hh, и у
второго источника. Урезать текст, выкидывать «воду» и заменять пересказом нельзя: это
текст работодателя, а не наш конспект. Если описания нет — страница называет состояние
словами («описание недоступно»), но молчать или выдумывать нельзя.

Где что лежит:

- hh — `data/descriptions/<снимок>.json` (Scrapy, шаг `data/crawl/`), в заметку попадает
  блок между маркерами; `scripts/daily.py` переносит кэш в новый снимок и докачивает
  только новые карточки.
- Авито — публичная ручка `careers.avito.ru/service-ats-public-api/aviwork/v1/publications/<uuid>`:
  разделы `content.attributes` (`team_description`, `responsibilities`, `requirements`,
  `wishes`, `conditions`) — дословный HTML, он и есть полное объявление. Страница
  карьерного сайта текст не отдаёт (рендерит в iframe), поэтому брать надо ручку, а не HTML.

## Два языка

- Русский — корень (`/about/`), английский — `/en/` (`/en/about/`). Русский дефолтный
  и `x-default`; английский не переезжает в отдельный домен и не заменяет русский.
- **Одна реализация, два маршрута.** Тело страницы — `src/components/pages/*.astro` с prop
  `lang`; файлы в `src/pages/...` и `src/pages/en/...` — тонкие обёртки. Новую страницу
  добавлять так же, иначе две копии разметки разойдутся.
- **`getStaticPaths` — общий** (`src/lib/routes.ts` для города, компании, роли,
  второго источника и `/changes/`; `src/lib/vacancy-paths.ts` — для страниц
  вакансий). Две копии дают английскую страницу по адресу, которого нет
  по-русски, — и `tests/test_i18n.py` это ловит. `src/pages/sitemap.xml.ts`
  берёт пути из тех же генераторов, а не выводит их третьей копией.
- **Строки — в `src/i18n/dict/<раздел>.ts`**, не в разметке. Английский словарь типизирован
  как `Record<keyof typeof ru, string>`: забытый ключ — ошибка `astro check`.
- **Текст объявления работодателя не переводится.** На английской странице он дословно
  русский под заголовком «Job description (original, Russian)» — это текст работодателя,
  а не наш конспект (см. «Описания вакансий»). Названия компаний и заголовки вакансий — тоже.
- Подписи данных (роль, опыт, формат, город) — `src/i18n/vocabulary.ts`; форматирование
  дат, денег и чисел — `src/i18n/format.ts` (`snapshotDate(lang, …)`, `money(lang, …)`).
- Контракт для страниц — `src/i18n/README.md`. Проверки — `tests/test_i18n.py` (обязательно
  после `bun run build`), плюс `test_sitemap_parity.py`, который теперь сверяет и `/en/`.

## Проверки

```bash
bun test tests                      # JS
python3 -m unittest discover tests  # Python
bun run check                       # astro check
bun run build                       # 1635 страниц (оба языка), пишет docs/
```

Сборка пишет `docs/.build-from` — отпечаток `src/` и `public/`. Правка
исходников без `bun run build` — красный `test_built_pages`, а не тихая
рассинхронизация опубликованного `docs/`. Поэтому порядок для «всё зелено»:
`bun run build`, потом оба набора тестов.

Гейт собранной страницы живёт вне репозитория:
`uv run python ~/.config/opencode/skills/d3-scripts/scripts/render_gate.py`.

## Поиск: две реализации одного ранжирования

Ядро поиска (`src/lib/search.ts`) существует дважды: TypeScript — эталон и фолбэк,
Rust/wasm (`rust/search-rs`) — то, чем карта считает на самом деле. Правит их одна
связка, а не внимательность:

- Индекс — название, компания, город, подписи карточки и **навыки** из
  `public/assets/skills.json` (`terms`, сырые названия из карточки). Файл собирает
  `data/eda.py` из самого свежего кэша `data/skills/`, не новее снимка: `daily.py`
  `enrich.py` не запускает, и файла ровно на дату снимка обычно нет.
- `tests/search-engine.test.ts` сравнивает движок с `rank` на реальном снимке (порядок,
  токены, подсказка «показали по запросу»), в том числе на подмножестве строк и на
  браузерной сборке `pkg-web/`: тест грузит её по-настоящему, с явной подгрузкой `.wasm`.
  Поменяли правило в `search.ts` и не перенесли в Rust — тест красный.
- `tests/search-artifacts.test.ts` сверяет отпечаток `src/port.rs` в `pkg/` и `pkg-web/`:
  сборка идёт в два шага, и падение между ними оставляло тесты зелёными, а браузер — на
  прошлом ядре. `bun run search:build` пишет отпечаток в оба каталога.
- `rust-anything diff rust/search-rs` сверяет порт с записанными кейсами
  (`rust/search-rs/cases.jsonl`), `gate` — формат, clippy, unsafe и размер.
- Кейсы `rank` с настоящего снимка пересобираются `node rust/bench/make-rank-inputs.ts`,
  затем `rust-anything record rust/search-rs --count 40 --inputs rust/search-rs/inputs-real.jsonl`.
- После правки `port.rs`: `bun run search:build` (обе сборки, `pkg/` и `pkg-web/`),
  потом `rust-anything record rust/search-rs --from-tests -- bun test tests/search.test.ts`.
  `pkg/` и `pkg-web/` лежат в репозитории, чтобы `bun run build` не требовал cargo.
- Замеры: `node rust/bench/search-timings.ts` (JS по запросам), `node rust/bench/engine-bench.ts`
  (JS против wasm на одном корпусе), `rust-anything bench rust/search-rs` (цена вызова через мост),
  `node --experimental-strip-types --import /tmp/ts-register.mjs rust/bench/eda-bench.ts [--engine]`
  (панель `/eda/`).

Тот же движок считает запрос на `/eda/`: `applyFilters` в `eda-model.ts` принимает ранкер
(`Ranker`), серверная сборка оставляет `rank`, браузер передаёт индекс из wasm и маску строк
от чипов. Без этого каждый keystroke в поиске `/eda/` собирал индекс заново — 18 мс против 1.9.
Порядок на обоих путях сверяет `tests/eda-query.test.ts` на реальном снимке.


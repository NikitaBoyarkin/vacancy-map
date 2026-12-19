# Полировка UI `/eda/`, `/vacancy/` и `/company/`

Дата: 2026-12-20. Статус: **сделано** (`astro check`, `bun run build`, гейты и браузерные замеры).

## Что было

Смотрел собранный `docs/` в Chromium (Playwright) на 1440 и 390, ru и en.

- `/vacancy/`, вид «Карточки»: одна колонка на 1356px, 658 карточек, страница 14 885px;
  треть ширины пустая, заголовок и вилка разъехались по краям строки 1356px.
- `/vacancy/`, вид «Таблица»: колонка «Опубликована» печатала сырой ISO `2026-12-17`.
- `/vacancy/`, вид «Таблица» на 390px: `.board-group-panel` без `min-width: 0` тянул
  трек сетки под таблицу `44rem`, и документ выходил за экран (`scrollWidth 726 > 390`).
- `/eda/`, тулбар: поиск сжимался до 191px, плейсхолдер «Название или компания»
  обрезался на «Название или компан». Причина — `width: min(16rem, 100%)` внутри
  shrink-to-fit flex-элемента.
- `/eda/`, открытые фильтры: две одинаковые кнопки «Фильтры» — `<summary>` и
  триггер Base UI-поповера под ним.
- Активные контролы (`view-btn`, кнопки выбора в поповере, fallback-чипы) залиты
  бирюзой данных `--data-cool`, хотя интерактивный акцент в системе один — синий
  `--text-accent`; бирюза — краска данных (графики, матрица).
- `/company/`: медиана в карточке не отличалась по весу от служебной подписи,
  «медиана не считается» выглядела как результат.
- Заголовки и абзацы без `text-wrap: balance / pretty`.

## Решения

| № | Решение | Почему |
|---|---|---|
| 1 | `.vacancy-card-stack` на ≥861px — `repeat(auto-fill, minmax(min(100%, 24rem), 1fr))` | 3 колонки на 1440, 1 на 390; страница `/vacancy/` 14 885 → 8 042px |
| 2 | `.board-group-panel { min-width: 0 }` | таблица скроллится внутри `.vacancy-table-wrap` (346 / 704), документ 390 |
| 3 | Дата в таблице — `fmtDate(lang, entry.published)` | «17 декабря 2026» вместо ISO, как на остальных страницах |
| 4 | `.eda-filters` и `.eda-toolbar` на всю строку, поиск `flex: 1 1 16rem; max-width: 22rem` | поиск 191 → 352px на 1440 и 350px на 390; выравнивание вправо на ≥1281 и влево на ≤1280 сохранено |
| 5 | У `<summary>` стрелка `▾/▴`, счётчик прижат вправо | кнопка фильтров читается как раскрывающийся контрол |
| 6 | Триггер поповера — `filters.choices` («Роль, опыт, формат» / «Role, experience, format») | больше не дублирует `filters.title`; ключ в обоих словарях `dict/eda.ts` |
| 7 | Активные `view-btn`, `eda-choice-button`, `.eda-choice-badge` и `.eda-filters .chip[aria-pressed]` — `--text-accent` / `--accent-ink` | один интерактивный акцент на вид; бирюза остаётся только данным |
| 8 | `.company-median` — вес 500 и `--text-normal`, `.is-missing` — 400 и `--text-muted` | значение читается первым, состояние приглушено |
| 9 | `text-wrap: balance` у `h1/h2` и заголовков колонок, `pretty` у лида/абзацев/заголовка карточки | переносы без висячих слов, по `baseline-ui` |

## Замеры после

| Что | 1440 | 390 |
|---|---|---|
| `/eda/` поиск | 352px (было 191) | 350px |
| `/eda/` поповер | x=1048, right=1400 | x=20, right=370 |
| `/vacancy/` карточки | 3 колонки (x 42 / 497 / 951), высота 8042 | 1 колонка (x 22) |
| `/vacancy/` таблица | дата «17 декабря 2026», wrap 1356 | wrap 346 / scroll 704, документ 390 |
| `scrollWidth == innerWidth` | все 6 страниц (ru+en) и все виды | все 6 страниц и все виды |
| `pageerror` | нет | нет |
| активная кнопка | bg `rgb(97,175,239)`, ink `rgb(35,39,46)` | то же |
| медиана компании | 500 / normal; missing 400 / muted | то же |

## Гейты

```bash
bun run check                     # 0 errors, 4 hints (как до правки)
bun run build                     # 1585 страниц, docs/ пересобран
python3 -m unittest discover tests        # 195 тестов: 7 унаследованных fail / 1 skip, как до правки
bun test tests                            # 439 тестов: 4 унаследованных fail, как до правки
python3 -m unittest tests.test_full_width_panels tests.test_controls_top_right \
  tests.test_eda_base_ui tests.test_vacancy_board tests.test_company_tabs   # 27 OK
```

Профильные гейты зелёные; число и состав унаследованных падений не изменились.
Playwright-прогон: 1440/390, ru и en, виды карточек/таблицы/списка, открытый
поповер и активный выбор — без переполнения документа и ошибок страницы.

## Файлы

- `src/components/EdaFilters.astro` — ширина тулбара, поиск, стрелка `<summary>`, подпись триггера, fallback-чипы;
- `src/components/react/EdaFilterPopover.tsx` — без изменений кода: подпись приходит пропом;
- `src/i18n/dict/eda.ts` — ключ `filters.choices` (ru+en);
- `src/styles/eda-base-ui.css` — акцент выбора в поповере;
- `src/styles/ui.css` — сетка карточек, `min-width` панели таблицы, акцент `view-btn`, медиана, `text-wrap`;
- `src/styles/surfaces.css` — `text-wrap` заголовков и прозы;
- `src/components/pages/VacancyBoardPage.astro` — `fmtDate` в таблице;
- `src/components/pages/CompanyIndexPage.astro` — класс `is-missing` у медианы;
- `README.md` — проза про ширину карточек и расположение фильтров `/eda/`;
- `docs/` — пересобранная сборка.

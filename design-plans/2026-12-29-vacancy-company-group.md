# `/vacancy/`: группировка по компании

Дата: 2026-12-29. Статус: **сделано**.

## Задача

Владелец: «добавь группировку по компании» к доске `/vacancy/`.

## Решения

| № | Решение | Почему |
|---|---|---|
| 1 | `company` добавлена в `GROUP_ROWS` основной доски (`role, company, experience, workplace, salary, age`) | движок уже умел группировать по компании для «Других источников»; теперь ось доступна и на основной доске |
| 2 | `company` добавлена в наборы осей `fresh`, `no-salary` и `closed` | у этих срезов есть поле `company`, а срезы — те же доски с теми же инструментами; ось не предлагается там, где данных нет |
| 3 | `company` убрана из `SLICE_GROUP_ROWS` (остались `city`, `source`) | `GROUP_ROWS` уже даёт подпись «По компании» / «By company»; дубль в двух списках ломал бы `GROUP_KEYS` и порядок в select |
| 4 | Подпись пустой компании — `card.noCompany` («компания не указана» / «company not stated»); компании сортируются по числу вакансий, затем по имени | пустая компания — честная группа, а не потерянная строка; крупные работодатели первыми, как у формата и источников |
| 5 | `page.lead` в словаре доски перечисляет компанию среди осей | лид не должен обещать старое число групп |

## Пороги

| Что | Значение |
|---|---|
| select основной доски | `role`, `company`, `experience`, `workplace`, `salary`, `age` |
| «Свежие» | `role`, `company`, `experience`, `workplace`, `salary`, `age` |
| «Без вилки» | `role`, `company`, `experience`, `workplace`, `age` |
| «Закрытые» | `role`, `company`, `experience`, `workplace`, `salary` |
| «Другие источники» | без изменений: `company`, `city`, `workplace`, `source` |
| адрес | `?g=company` / `?fresh-g=company` и т. д., как у остальных осей |

## Что проверено

- `bun run check`: 0 ошибок, 0 предупреждений, 4 hints.
- `bunx astro build`: 1381 страница, `docs/` пересобран.
- `bun test tests/vacancy-board.test.ts tests/company-board.test.ts tests/slice-boards.test.ts`: 69 pass / 0 fail.
- `python3 -m unittest tests.test_vacancy_board tests.test_company_board_views`: 21 OK.
- Playwright 1440/390: в select есть «По компании»; выбор даёт вкладки `Ozon 26`, `СБЕР 16`, `Банк ПСБ 9`, `МТС 9`, активная панель — 26 кнопок, URL `?g=company`; `scrollWidth == innerWidth`, `pageerror` нет.

## Файлы

- `src/lib/vacancy-board.ts` — `company` в `GROUP_ROWS` и `SLICE_GROUP_SET`;
- `src/i18n/dict/board.ts` — лид с компанией (ru/en);
- `tests/vacancy-board.test.ts`, `tests/slice-boards.test.ts`, `tests/test_vacancy_board.py` — гейты оси;
- `docs/`, `design-plans/2026-12-29-vacancy-company-group.md`.

## Уточнение 2026-12-29: компании кликабельны

Владелец: «кнопки при группировке по компаниям должны быть кликабельными».
Уточнено: названия компаний в полосе вкладок ведут на `/company/<slug>/`
(у кого есть страница), кнопки вакансий по-прежнему открывают вакансию.

- `VacancyBoardPage.astro` кладёт в `#employer-links` JSON-карту «имя из снимка →
  `href(lang, company/<slug>/)`» по `companyIndex(rows, 60)`; «Без компании» в
  карту не входит.
- `scripts/vacancy-board.ts` читает карту один раз и в `createGroupTabs` при
  `groupSelect.value === "company"` делает вкладку `<a class="board-group-tab
  board-group-tab--link" href=…>` для компаний с картой; остальные (меньше трёх
  вакансий, страницы нет) остаются `<button>` и переключают группу. Ссылки
  входят в `tabByKey`, поэтому активная вкладка и клавиатура работают как раньше.
- CSS: `.board-group-tab` без подчёркивания, у ссылки стрелка `↗` и акцент на
  hover.
- Проверка Playwright: 371 вкладка, 35 ссылок (Ozon → `/vacancy-map/company/ozon/`,
  СБЕР → `sber`, Банк ПСБ → `bank-psb`, МТС → `mts`), 336 кнопок; клик по Ozon
  открывает страницу компании, клик по «компания не указана» переключает группу
  (3 вакансии), клик по кнопке вакансии открывает `/vacancy/<id>/`, `pageerror`
  нет.
- `tests/test_vacancy_board.py`: `test_company_links_lead_to_company_pages`
  проверяет карту на ru и en.

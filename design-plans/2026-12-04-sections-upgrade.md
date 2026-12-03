# Апгрейд разделов vacancy-map по системе портфолио

2026-12-04 · статус: **предложение, ждёт подтверждения** · основание: разбор
`NikitaBoyarkin.github.io` (DESIGN.md, `global.css`, Base.astro, карточки, breadcrumbs,
SEO-контракт) и аудит самого vacancy-map (639 заметок / 573 вакансии, 9 тестовых файлов).

## Цель

Разделы `role/`, `company/`, `vacancy/`, `changes/`, `404` перестают быть тупиками:
у каждого — хлебные крошки, честная schema.org, мета без ISO-дат, рабочие ссылки на
соседние сущности и подпись снимка. Плюс шаг 0, без которого остальное бессмысленно:
страницы не должны существовать для вакансий, которых нет в снимке, и не должны
показывать цифры прошлого снимка.

## Не-цели

- Тело `index.astro` и `src/scripts/map.ts` не переписывается. Карта — рабочее место,
  трогаем только приём ссылок на неё (`?q=`, `?role=`, `?city=`, `#v=`).
- Палитра, темы, шрифты, `tokens.css` не меняются. Они уже совпадают с портфолио.
- Не переносим i18n, Pagefind, explorer, section-tabs, carousel — это системы
  портфолио, а не паттерны для 700-страничного каталога данных.
- Не меняем пороги `n≥3` (медиана) и `n≥5` (ячейка), коэффициент net→gross 1.13,
  состав ролей, лимит `companyIndex(…, 60)`.

## Контракты, которые нельзя сломать

| Тест | Что держит | Чем рискуем |
|---|---|---|
| `tests/test_claims_freshness.py` | ни одна дата/цифра снимка не вписана руками в `.astro`/README | любая новая подпись должна идти через `snapshotDate()`/`stats()`/`flowBase()` |
| `tests/test_sitemap_parity.py` | `<loc>` из `docs/sitemap.xml` == собранные `docs/**/index.html` | новая страница → добавить в `STATIC_PAGES` (`sitemap.xml.ts:17`) |
| `tests/test_eda.py` | пороги и форма `eda.json` | не трогаем `data/eda.py` |
| `tests/aggregates.test.ts` | `salaryStats`, `rubMids`, `cellFor`, `companyIndex`, `uniqueSlugs` | смена лимита/порога ломает тест |
| `tests/filters.test.ts` | URL-вилка, null-вилка, дефолты | новые параметры карты — только через `filters.ts` + тест |
| `tests/test_copy_contract.py` | вердикт на вакансии — третье лицо | не переписывать вердикт |

## Шаг 0 — данные (блокирующий)

1. `package.json`: `"prebuild": "bun run scripts/vacancy-notes.ts --prune --rebuild"`.
   Скрипт это поддерживает: `mode="prune"` + флаг `rebuild` (`scripts/vacancy-notes.ts:250-257`).
2. Прогон: 639 → 573 заметок, 66 сирот снимка 29.11 удаляются, 573 тела
   перезаписываются под снимок 03.12.
3. `README.md` — строки 93 («Сейчас снимок один…») и 172 («550 заметок ↔ 550 вакансий»)
   привести к факту: история из 3 точек, `/changes/` собирается, 573 заметки.

**Риск:** удаление 66 файлов. Перед прогоном дерево должно быть чистым
(`git status`), чтобы откат был `git checkout -- src/content/vacancies`. Это
единственный шаг плана, удаляющий файлы — запускается только после отдельного «да».

**Проверка:** `bun run notes:check` → `ok: 573 заметок`; `ls src/content/vacancies | wc -l` = 573;
`bun run build` → `docs/sitemap.xml` содержит 573 `/vacancy/`.

## Шаг 1 — SEO-каркас

Новый `src/lib/schema.ts` — чистые функции-билдеры (тестируются без сборки):

| Функция | Куда идёт |
|---|---|
| `dataset()` | `/`, `/eda/` (текущий дефолт) |
| `jobPosting(row, url)` | `/vacancy/<id>/` — title, datePosted, hiringOrganization, jobLocation, baseSalary (min/max, RUB), employmentType, identifier, url |
| `organization(item, url)` + `itemList(jobs)` | `/company/<slug>/` |
| `collectionPage(name, url, items)` | `/role/`, `/company/`, `/role/<slug>/?` |
| `webPage(name, url)` | `/about/`, `/changes/`, `/404` (плюс `noindex`) |
| `breadcrumbs(crumbs)` | все детальные |

`src/layouts/Base.astro`: `jsonLd` уже принимается, но его никто не передаёт
(`Base.astro:61`). Дефолт `Dataset` остаётся для карты и `/eda/`; остальные страницы
передают свой блок. `ogType="article"` на `/vacancy/<id>/`, `/company/<slug>/`,
`/role/<role>/`, `/changes/`.

Новый `src/components/Breadcrumbs.astro` — по образцу портфолио: `<nav aria-label>`
+ `<ol>`, последняя крошка `<span aria-current="page">`, один crumb не рендерится.

| Маршрут | Крошки |
|---|---|
| `/role/<x>/` | Карта → Роли (`/role/`) → x |
| `/company/<x>/` | Карта → Компании (`/company/`) → x |
| `/vacancy/<id>/` | Карта → Компании (`/company/`) → компания → заголовок |
| `/changes/` | Карта → Изменения |
| `/eda/`, `/about/` | Карта → раздел |

Исключение из правила «только из pathname»: у `/vacancy/<id>/` нет родителя в пути,
поэтому компания-родитель берётся из `entry.data.company` — и только она. Если у
компании нет страницы (`n<3`), крошка рендерится текстом, как в портфолио.

## Шаг 2 — перелинковка

| Место | Сейчас | Станет |
|---|---|---|
| `VacancyNote.astro:59,77` | компания — текст | ссылка `/company/<slug>/`, если страница существует |
| `VacancyNote.astro:61,80` | роль — текст | ссылка `/role/<slug>/` |
| `VacancyNote.astro:80` | город — текст | ссылка на карту `?city=<город>` |
| `role/[role].astro:289` | работодатели — текст | ссылка `/company/<slug>/` |
| `company/[slug].astro` | нет входа на карту | кнопка `?q=<компания>` (поиск карты ищет по `company`, `search.ts:29`) |
| `changes/[...slug].astro` | новые/ушедшие — текст | ссылки `/vacancy/<id>/` для тех, у кого есть заметка |
| все детальные | нет prev/next | навигация «предыдущая/следующая» внутри роли/компании — только если дёшево; иначе пропустить |

Набор существующих id для ссылок считается один раз на билд из `getCollection("vacancies")`,
не через `fs`. Хелпер `companySlugFor(name)` — в `src/lib/aggregates.ts` рядом с
`companyIndex`, потому что правило «страница есть при n≥3» там же.

## Шаг 3 — бедные индексы и 404

| Страница | Правки |
|---|---|
| `/company/` | подпись снимка через `snapshotDate()`, сортировка по вакансиям/медиане/имени (общий `compareTableCells` уже есть), фильтр по названию, ссылки на `/role/` и `/changes/` |
| `/role/` | подпись снимка, колонка «рынок» (медиана всех вакансий) рядом с медианой роли, ссылки на `/company/` и `/changes/` |
| `/changes/` | списки в ссылки, ссылки на затронутые роли/компании, `ogImage`, `webPage` + `ItemList`, внятное состояние «пары снимков нет» |
| `/404/` | поиск (переход на карту с `?q=`), четыре ссылки (карта, роли, компании, аналитика), `noindex`, `webPage` вместо `Dataset` |
| `/eda/` | отрендерить `formatRole` из `eda.json` (данные есть, страница не показывает), `ogImage` |

## Шаг 4 — мета-тексты без ISO

- `vacancy/[id].astro:70` — `снимок ${data.snapshot}` → `snapshotDate(data.snapshot)`.
- `company/[slug].astro:142` — title `…снимок ${snapshot}` → `snapshotLabel`.
- `description` каждой страницы — 120–200 символов, по образцу Zod-контракта портфолио.
  Клампить не нужно: пишем в диапазон руками.
- `title` вакансии получает дату в человеческом виде: `…— снимок 3 декабря`.

## Шаг 5 — тесты и гейты

| Новый/правленый тест | Проверяет |
|---|---|
| `tests/test_schema.py` (новый) | каждая страница из `src/pages/**` передаёт `jsonLd` либо входит в allow-list «дефолтный Dataset» (`index`, `eda`); на `/404` нет `Dataset` |
| `tests/test_sitemap_parity.py` | дополнительно: множество id в sitemap == id из `public/assets/vacancies.json`, то есть сироты не проходят |
| `tests/breadcrumbs.test.ts` (новый) | `pathname → crumbs` для 5 форм маршрута, включая отсутствующую компанию |
| `tests/test_claims_freshness.py` | добавить запрет `снимок 2026-` (ISO в прозе) — ловит шаг 4 |

## Проверка

```bash
cd "/Users/nikitaboarkin/Desktop/00 ide/00 portfolio/vacancy-map"
bun run notes:check && python3 -m unittest discover tests && bun test tests \
  && bun run check && bun run build \
  && python3 -m unittest tests.test_sitemap_parity -v
```

Плюс глазами: `/company/`, `/role/`, `/changes/`, `/vacancy/<id>/`, `/404` — светлая
и тёмная тема, 380px и 1280px, Tab по крошкам и ссылкам.

## Файлы

Новые: `src/lib/schema.ts`, `src/components/Breadcrumbs.astro`, `tests/test_schema.py`,
`tests/breadcrumbs.test.ts`.
Правленые (≈15): `package.json`, `README.md`, `src/layouts/Base.astro`,
`src/components/VacancyNote.astro`, `src/lib/aggregates.ts`,
`src/pages/{company/index,company/[slug],role/index,role/[role],vacancy/[id],changes/[...slug],eda,about,404}.astro`,
`src/pages/sitemap.xml.ts`, `tests/test_sitemap_parity.py`, `tests/test_claims_freshness.py`.

## Риски

| Риск | Ответ |
|---|---|
| 66 удалённых заметок не восстановить иначе как из git | шаг 0 только после чистого дерева; `git checkout -- src/content/vacancies` как откат |
| `--rebuild` перезапишет ручные правки тел заметок | тел, правленных руками, нет: 550 из 639 сгенерированы старым снимком; перед прогоном сверить `git log -- src/content/vacancies` |
| JSON-LD `JobPosting` требует дату публикации | `entry.data.published` есть; если пустая — `datePosted` не печатать, блок валиден без него |
| Breadcrumbs читают данные компании → второй источник истины | компания берётся из той же `entry`, что и страница; тест фиксирует |
| Ссылки на карту с `?city=` ломаются на составных названиях | `encodeURIComponent`, как в `role/[role].astro:247` |

## PENDING

- Шаг 0 удаляет 66 файлов — нужен отдельный «да» сверх согласия с планом.
- Коммит и пуш не выполняются: `scripts/daily.py` коммитит только данные,
  код не стейджит; коммит кода — отдельным решением.

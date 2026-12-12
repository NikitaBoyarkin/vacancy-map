# Два языка: контракт для страниц и словарей

Русский живёт в корне (`/about/`), английский — под `/en/` (`/en/about/`).
Одна реализация страницы, два маршрута-обёртки. Всё, что ниже, — общий
интерфейс; менять его без правки всех страниц нельзя.

## Ядро (`src/i18n/`)

```ts
import { href, counterpartHref, langFromPath, type Lang } from "../i18n/lang";
import { binder, plural } from "../i18n/t";
import { fmtDate, fmtMoney, fmtNumber, fmtCurrency } from "../i18n/format";
import { roleLabel, experienceLabel, workplaceLabel, gradeLabel, cityLabel } from "../i18n/vocabulary";
```

| Функция | Что делает |
|---|---|
| `href(lang, "vacancy/12/")` | `/vacancy-map/en/vacancy/12/` — всегда через неё, никаких ведущих слэшей руками |
| `counterpartHref(pathname, "en")` | тот же адрес на другом языке (для переключателя) |
| `binder(lang, dict)` | `t("key")` → строка; ключ типизирован словарём |
| `plural(lang, n, dict, "unit.vacancies")` | число + правильная форма слова |
| `fmtDate(lang, iso)` | `29 ноября 2026` / `29 November 2026` |
| `fmtMoney(lang, 212000)` | `212 000 ₽` / `₽212,000` |
| `roleLabel`, `experienceLabel`, `workplaceLabel`, `gradeLabel`, `cityLabel` | значения из снимка (данные, не наш текст) |

`src/lib/site.ts`: `stats()`, `snapshotDate(lang, iso)`, `money(lang, value)`,
`navItems(lang)`, `isNavActive(href, pathname, base, lang)`, `percent`,
`salaryCoverage()`. `src/lib/crumbs.ts`: `cityCrumbs(lang, city)` и т.д.

## Словарь раздела (`src/i18n/dict/<раздел>.ts`)

```ts
const ru = {
  "panel.filters": "Фильтры",
  "count.vacancies.one": "вакансия",
  "count.vacancies.few": "вакансии",
  "count.vacancies.many": "вакансий",
} as const;

// Ошибка типа = забытый или лишний английский ключ. Это и есть проверка.
const en: Record<keyof typeof ru, string> = {
  "panel.filters": "Filters",
  "count.vacancies.one": "job",
  "count.vacancies.few": "jobs",
  "count.vacancies.many": "jobs",
};

export const board = { ru, en };
```

Общие существительные при числе уже есть в `dict/units.ts` — не дублировать:
`plural(lang, n, units, "unit.vacancies")`.

## Страница

Тело — `src/components/pages/<Имя>Page.astro` (или несколько компонентов),
маршруты — обёртки:

```astro
---
// src/pages/en/about.astro
import AboutPage from "../../components/pages/AboutPage.astro";
---
<AboutPage lang="en" />
```

```astro
---
// src/pages/en/city/[slug].astro — динамический: тот же getStaticPaths
import CityPage from "../../../components/pages/CityPage.astro";
import { cityStaticPaths as getStaticPaths } from "../../../lib/routes";
export { getStaticPaths };
---
<CityPage lang="en" city={Astro.props.city} slug={Astro.props.slug} />
```

`<Base>` принимает `lang` и `path`; `path` — полный адрес **с** `/en/`:
`path={lang === "en" ? "/en/city/x/" : "/city/x/"}`. `lang` можно не
передавать — выводится из адреса, но в компоненте языка нет адреса, поэтому
передавать обязательно.

Внутри компонента: `<Base ... {lang}>`, `<Breadcrumbs items={...} {lang} />`,
ссылки только через `href(lang, "...")`, числа только из `stats()`.

Динамические маршруты: `getStaticPaths` берётся из `src/lib/routes.ts`
(`cityStaticPaths`, `companyStaticPaths`, `roleStaticPaths`,
`sourceStaticPaths`, `changesStaticPaths`). Если для семейства нужен свой —
положи его рядом с `routes.ts` и переиспользуй в обоих маршрутах.

## Что остаётся по-русски на английских страницах

- **Текст объявления работодателя** — дословно, без перевода и пересказа
  (`AGENTS.md`, раздел «Описания вакансий»). Английская страница даёт
  английскую шапку и подпись «Job description (original, Russian)».
- **Название компании** — как написал работодатель.
- **Заголовок вакансии** — как в объявлении.
- Значения полей (`role`, `experience`, `workplace`) переводятся через
  `vocabulary.ts` — это подписи, а не текст работодателя.

## Инварианты, которые проверяют тесты

- `bun test tests`, `python3 -m unittest discover tests` — зелёные.
- `tests/test_claims_freshness.py`: числа снимка только из `stats()`,
  дата — только через `snapshotDate(lang, ...)`.
- `tests/test_schema.py`: у страницы (или её компонента из
  `src/components/pages/`) есть `<Base ... jsonLd>`, кроме `/` и `/eda/`.
- `tests/test_sitemap_parity.py` — после `bun run build`: sitemap и
  собранные страницы совпадают как множества, **с английскими**.
- `docs/` — это опубликованный сайт (GitHub Pages отдаёт `main/docs/`), поэтому
  он коммитится: сборка пишет `docs/.build-from` (отпечаток `src/` + `public/`),
  и `tests/test_built_pages.py` падает, если `docs/` собран из других исходников.
  Правка `src/` без `bun run build` — красный тест, а не тихая рассинхронизация.
  `git push` — только по явной просьбе (см. `AGENTS.md`, «Публикация»).

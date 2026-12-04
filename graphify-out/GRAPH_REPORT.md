# Graph Report - .  (2026-12-04)

## Corpus Check
- 118 files · ~85,329 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 821 nodes · 1580 edges · 53 communities (46 shown, 7 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 95 edges (avg confidence: 0.73)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- [[_COMMUNITY_Фильтры URL-карты|Фильтры URL-карты]]
- [[_COMMUNITY_Контракт коллекции вакансий|Контракт коллекции вакансий]]
- [[_COMMUNITY_Навигация и базовый layout|Навигация и базовый layout]]
- [[_COMMUNITY_Тесты расчётного слоя EDA|Тесты расчётного слоя EDA]]
- [[_COMMUNITY_Сортировки и группировки|Сортировки и группировки]]
- [[_COMMUNITY_schema.org JSON-LD|schema.org JSON-LD]]
- [[_COMMUNITY_Доска работодателей|Доска работодателей]]
- [[_COMMUNITY_Поиск и алиасы городов|Поиск и алиасы городов]]
- [[_COMMUNITY_Агрегаты зарплат|Агрегаты зарплат]]
- [[_COMMUNITY_Страница работодателя|Страница работодателя]]
- [[_COMMUNITY_Страницы ролей|Страницы ролей]]
- [[_COMMUNITY_EDA по снимку вакансий|EDA по снимку вакансий]]
- [[_COMMUNITY_Зависимости Astro-сборки|Зависимости Astro-сборки]]
- [[_COMMUNITY_Сборщик снимков hh.ru|Сборщик снимков hh.ru]]
- [[_COMMUNITY_EDA рынка → eda.json|EDA рынка → eda.json]]
- [[_COMMUNITY_Генератор заметок вакансий|Генератор заметок вакансий]]
- [[_COMMUNITY_Страница вакансии|Страница вакансии]]
- [[_COMMUNITY_Сравнение вакансий|Сравнение вакансий]]
- [[_COMMUNITY_Пайплайн данных|Пайплайн данных]]
- [[_COMMUNITY_Контракты текста и schema.org|Контракты текста и schema.org]]
- [[_COMMUNITY_Выводы EDA-исследования|Выводы EDA-исследования]]
- [[_COMMUNITY_Сборка каталожных JSON|Сборка каталожных JSON]]
- [[_COMMUNITY_Контакты работодателей|Контакты работодателей]]
- [[_COMMUNITY_Дрейф цифр и гварды|Дрейф цифр и гварды]]
- [[_COMMUNITY_Главная страница|Главная страница]]
- [[_COMMUNITY_Дефекты данных снимка|Дефекты данных снимка]]
- [[_COMMUNITY_План апгрейда секций|План апгрейда секций]]
- [[_COMMUNITY_Источники и пайплайн снимка|Источники и пайплайн снимка]]
- [[_COMMUNITY_Подложка карты|Подложка карты]]
- [[_COMMUNITY_Хлебные крошки|Хлебные крошки]]
- [[_COMMUNITY_Паритет sitemap|Паритет sitemap]]
- [[_COMMUNITY_Цифры README|Цифры README]]
- [[_COMMUNITY_Оркестратор daily.py|Оркестратор daily.py]]
- [[_COMMUNITY_Снимок как источник истины|Снимок как источник истины]]
- [[_COMMUNITY_Профиль данных и ограничения|Профиль данных и ограничения]]
- [[_COMMUNITY_Источник данных и карта|Источник данных и карта]]
- [[_COMMUNITY_Вердикт по вилке|Вердикт по вилке]]
- [[_COMMUNITY_Сборщик HR-контактов|Сборщик HR-контактов]]
- [[_COMMUNITY_README-статистика|README-статистика]]
- [[_COMMUNITY_Дата снимка в интерфейсе|Дата снимка в интерфейсе]]
- [[_COMMUNITY_OG-карточка|OG-карточка]]
- [[_COMMUNITY_Проверка свежести утверждений|Проверка свежести утверждений]]
- [[_COMMUNITY_Гейт доказательств контактов|Гейт доказательств контактов]]
- [[_COMMUNITY_Обогащение навыками|Обогащение навыками]]
- [[_COMMUNITY_Приведение к gross|Приведение к gross]]
- [[_COMMUNITY_Конфиг TypeScript|Конфиг TypeScript]]
- [[_COMMUNITY_Геоданные регионов|Геоданные регионов]]
- [[_COMMUNITY_launchd-расписание|launchd-расписание]]
- [[_COMMUNITY_Схема коллекции контента|Схема коллекции контента]]
- [[_COMMUNITY_Сборка basemap|Сборка basemap]]
- [[_COMMUNITY_Состояние в URL и shortlist|Состояние в URL и shortlist]]

## God Nodes (most connected - your core abstractions)
1. `map.ts — canvas map, catalog, filters, shortlist, compare DOM controller` - 120 edges
2. `bindUi()` - 33 edges
3. `$()` - 30 edges
4. `../../layouts/Base.astro` - 23 edges
5. `Stats — stats.json contract` - 18 edges
6. `boot()` - 18 edges
7. `../../components/VacancyNote.astro` - 16 edges
8. `Base.astro — layout, meta, OG, JSON-LD host, footer` - 16 edges
9. `site.ts — build-time snapshot facts, nav, route gate` - 15 edges
10. `companyIndex()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `tests/test_readme_stats.py drift guard` --semantically_similar_to--> `tests/test_claims_freshness.py computed staleness`  [INFERRED] [semantically similar]
  README.md → design-plans/2026-12-03-snapshot-facts-from-data.md
- `Vacancy Compare Tests (percentile/cohort/CSV)` --semantically_similar_to--> `EDA -> public/assets/eda.json`  [INFERRED] [semantically similar]
  tests/compare.test.ts → data/eda.py
- `Vacancy Verdict Copy Contract Test` --conceptually_related_to--> `Per-Vacancy Markdown Notes Generator`  [AMBIGUOUS]
  tests/test_copy_contract.py → scripts/vacancy-notes.ts
- `Salary verdict speaks for the vacancy (plan)` --references--> `vacancy-map`  [INFERRED]
  design-plans/2026-12-03-vacancy-salary-verdict-copy.md → README.md
- `Contact belongs to company, not vacancy` --semantically_similar_to--> `Recommendation: flag cell when one employer >30% of salaries`  [INFERRED] [semantically similar]
  README.md → reports/findings-vacancy-map-2026-11-29.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Snapshot-as-single-source contract** — snapshotfacts_site_ts_rule, snapshotfacts_snapshot_date_formatter, snapshotfacts_flow_base, snapshotfacts_data_snapshot_label, snapshotfacts_claims_freshness_test, readme_readme_stats_test [INFERRED 0.85]
- **Employer as the unit of analysis** — readme_contact_company_level, readme_contacts_raw, findings_mangerok_concentration, findings_rec_concentration_guard [INFERRED 0.70]
- **Sections upgrade implementation surface** — sectionsupgrade_schema_builders, sectionsupgrade_breadcrumbs, sectionsupgrade_relinking, sectionsupgrade_meta_no_iso, sectionsupgrade_tests_gates [INFERRED 0.90]
- **The five-role vocabulary is copied into eight build units** — src_lib_aggregates_row, contentconfig_schema, pageindex, pagerole_index, pagerole_role, pagecompany_slug, pagevacancy_id, pagesitemap, pagechanges [INFERRED 0.90]
- **Small-sample rule — no median under three forks, no slice under five** — src_lib_aggregates_salary_gate, src_lib_compare_percentile, pageeda, pagechanges, src_components_vacancynote_file [INFERRED 0.80]
- **One snapshot, many readers — stats.json, dynamics.json, eda.json, frontmatter** — src_lib_site_file, src_lib_site_stats, pageeda, pagechanges, src_scripts_map [INFERRED 0.85]
- **Daily snapshot -> publish pipeline** — scripts_daily_orchestrator, data_collect_hh_snapshot, buildweb_catalog_pipeline, buildcontacts_evidence_gate [EXTRACTED 1.00]
- **Downstream consumers of build_web artifacts** — buildweb_catalog_pipeline, data_eda_site_aggregates, readmestats_readme_block, makeog_og_card, vacancynotes_content_notes, buildcontacts_evidence_gate [EXTRACTED 1.00]
- **README number claim bound to data** — tests_test_readme_stats, tests_test_claims_freshness, readmestats_readme_block, buildweb_catalog_pipeline [INFERRED 0.90]

## Communities (53 total, 7 thin omitted)

### Community 0 - "Фильтры URL-карты"
Cohesion: 0.06
Nodes (103): buildQueryString(), clampSalary(), FilterPresence, flagParam(), hasActiveFilters(), listOf(), nonEmpty(), numberList() (+95 more)

### Community 1 - "Контракт коллекции вакансий"
Cohesion: 0.11
Nodes (47): CompanyEntry — company board row contract, company-board.ts — company board grouping and sorting, plural/companiesWord/vacanciesWord — Russian declension, content.config.ts — vacancies collection definition, vacancySchema — zod frontmatter contract (.strict), 404.astro — not-found page with map search, about.astro — method, limits, provenance, changes/[...slug].astro — two-snapshot diff (+39 more)

### Community 2 - "Навигация и базовый layout"
Cohesion: 0.07
Nodes (34): ../components/PageBackdrop.astro, ../components/SiteNav.astro, base, NAV, ../../layouts/Base.astro, base, CityRow, flowBase() (+26 more)

### Community 3 - "Тесты расчётного слоя EDA"
Cohesion: 0.05
Nodes (12): EDA Calculation Layer Tests, ConcentrationTest, CorrelationTest, CoverageTest, EdaJsonTest, ExperienceCurveTest, FormatTest, GateTest (+4 more)

### Community 4 - "Сортировки и группировки"
Cohesion: 0.11
Nodes (29): compareBySalary(), Bucket, byName(), compareBy(), compareByCity(), compareByExp(), compareBySaved(), compareTableCells() (+21 more)

### Community 5 - "schema.org JSON-LD"
Cohesion: 0.10
Nodes (22): COMPANY_GROUPS, COMPANY_SORTS, AUTHOR, breadcrumbList(), collectionPage(), itemList(), itemListBody(), JsonLd (+14 more)

### Community 6 - "Доска работодателей"
Cohesion: 0.12
Nodes (26): CompanyEntry, Band, bandOf(), boardCountLabel(), byName(), companiesWord(), companyBoard(), CompanyBoardGroup (+18 more)

### Community 7 - "Поиск и алиасы городов"
Cohesion: 0.13
Nodes (26): aliasesFor(), bestWordIn(), CITY_ALIASES, distanceWithin(), ENDINGS, foldLengthSafe(), highlightRanges(), LAYOUT (+18 more)

### Community 8 - "Агрегаты зарплат"
Cohesion: 0.15
Nodes (22): cellFor(), cellOf(), CellSource, companyIndex(), Currency, djb2(), Experience, Group (+14 more)

### Community 9 - "Страница работодателя"
Cohesion: 0.08
Nodes (20): base, citySet, companyEntries, companyRows, crumbs, cutoff, cutoffDate, index (+12 more)

### Community 10 - "Страницы ролей"
Cohesion: 0.09
Nodes (17): base, cityGroups, companySlugs, crumbs, employers, EXP_ORDER, expGroups, fresh (+9 more)

### Community 11 - "EDA по снимку вакансий"
Cohesion: 0.21
Nodes (20): correlations(), describe(), distributions(), fmt_money(), gross_mid(), load_payload(), load_snapshot(), main() (+12 more)

### Community 12 - "Зависимости Astro-сборки"
Cohesion: 0.11
Nodes (18): dependencies, astro, astro-og-canvas, devDependencies, @astrojs/check, typescript, name, private (+10 more)

### Community 13 - "Сборщик снимков hh.ru"
Cohesion: 0.20
Nodes (17): build_flow(), collect_flow(), collect_pages(), ensure_areas(), fetch_json_state(), fetch_with_retry(), flatten(), main() (+9 more)

### Community 14 - "EDA рынка → eda.json"
Cohesion: 0.21
Nodes (17): canonical_skills(), coverage_block(), cut(), employer_concentration(), experience_curve(), format_of(), histogram(), main() (+9 more)

### Community 15 - "Генератор заметок вакансий"
Cohesion: 0.18
Nodes (17): body(), extras(), frontmatter(), loadRows(), main(), median(), money(), MONTHS (+9 more)

### Community 16 - "Страница вакансии"
Cohesion: 0.13
Nodes (15): ../../components/Breadcrumbs.astro, base, ../../components/VacancyNote.astro, ../data/contacts.json, Cell, CONTACT_LABEL, base, companySlugs (+7 more)

### Community 17 - "Сравнение вакансий"
Cohesion: 0.23
Nodes (14): buildCohorts(), cohortKey(), CompareCell, CompareLine, CompareRow — compare-table data shape, compareTable(), csvEscape(), formatMoney() (+6 more)

### Community 18 - "Пайплайн данных"
Cohesion: 0.15
Nodes (17): Contacts Builder with Evidence Gate, Catalog Builder (snapshots -> vacancies/stats/dynamics JSON), hh.ru Snapshot Collector, EDA -> public/assets/eda.json, Skill Enricher (hh vacancy cards -> data/skills), EDA Markdown Report Writer, Open Graph Card Generator, Daily Collect-Build-Commit Orchestrator (+9 more)

### Community 19 - "Контракты текста и schema.org"
Cohesion: 0.16
Nodes (10): Path, Vacancy Verdict Copy Contract Test, Текст вердикта на странице вакансии говорит о вакансии, а не о читателе.  `/vaca, VerdictCopyTest, Per-Page schema.org Contract Test, all_pages(), BuilderMatchesPageTypeTest, EveryPageHasJsonLdTest (+2 more)

### Community 20 - "Выводы EDA-исследования"
Cohesion: 0.17
Nodes (15): mid distribution (median 158200, mean 195100, skew 0.30), Experience-mid correlation r=0.708, Salary segments by experience, Salary segments by role, Simpson's paradox check (role x experience), Experience is the only strong driver, BI-and-web gap created by one employer (Mangerok), Recommendation: flag cell when one employer >30% of salaries (+7 more)

### Community 21 - "Сборка каталожных JSON"
Cohesion: 0.27
Nodes (12): clean_city(), grade_of(), gross_mid(), load_areas(), load_snapshot(), main(), median(), midpoint() (+4 more)

### Community 22 - "Контакты работодателей"
Cohesion: 0.27
Nodes (10): checkedLabel(), companiesWithContacts(), companyContacts, Contact, ContactsFile — contacts.json contract, ContactType, hasContacts(), sortContacts() (+2 more)

### Community 23 - "Дрейф цифр и гварды"
Cohesion: 0.22
Nodes (11): public/assets/dynamics.json market slices, scripts/readme_stats.py, tests/test_readme_stats.py drift guard, Vacancy age slices (hh counters, 576), tests/test_copy_contract.py second-person guard, Contracts that cannot break (test table), New tests: test_schema.py, breadcrumbs.test.ts, tests/test_claims_freshness.py computed staleness (+3 more)

### Community 24 - "Главная страница"
Cohesion: 0.18
Nodes (9): base, hasPair, items, jsonLd, ROLES, rows, slugs, snapshot (+1 more)

### Community 25 - "Дефекты данных снимка"
Cohesion: 0.24
Nodes (10): Currency defect: 3 EUR salaries in ruble scale, Dynamics table (585 -> 557, median 161025 -> 158200), Missing salary in 77.8% (428/550), Data state: 78% no salary plus 3 currency rows, 557 collected vs 550 mapped (7 dropped without coordinates), data/build_web.py normalization, City median rule (min 5 salaries), Role and experience medians (+2 more)

### Community 26 - "План апгрейда секций"
Cohesion: 0.24
Nodes (10): src/content/vacancies notes collection, src/components/Breadcrumbs.astro, Index pages and 404 upgrade, Non-goals: map.ts, tokens, i18n, thresholds untouched, PENDING: separate approval to delete 66 files, Sections upgrade by portfolio system (plan), Portfolio repo as design basis (DESIGN.md, global.css, Base.astro), Risk registry (deleted notes, rebuild overwrites, JobPosting date) (+2 more)

### Community 27 - "Источники и пайплайн снимка"
Cohesion: 0.22
Nodes (9): src/lib/aggregates.ts slugify + uniqueSlugs, System/business analysts excluded from scope, Canonical OR query (8 analyst formulations), scripts/daily.py daily pipeline, GitHub Pages serving docs/ (outDir), macOS TCC Full Disk Access cron caveat, Rationale: one OR query instead of eight, Site sections map (map/eda/role/company/changes/vacancy/about) (+1 more)

### Community 28 - "Подложка карты"
Cohesion: 0.36
Nodes (8): build(), mercator(), polygons_of(), project(), Печёт подложку карты: GeoJSON регионов -> один SVG в проекции Меркатора.  Подлож, Дуглас—Пекер: убирает точки, не влияющие на форму., ring_path(), simplify()

### Community 29 - "Хлебные крошки"
Cohesion: 0.33
Nodes (6): companyCrumbs(), MAP, roleCrumbs(), sectionCrumbs(), vacancyCrumbs(), MAP

### Community 30 - "Паритет sitemap"
Cohesion: 0.31
Nodes (7): Breadcrumbs Tests, Sitemap vs Built Pages / Snapshot Parity Test, built_paths(), Sitemap и собранные страницы обязаны совпадать как множества.  Sitemap строится, Сироты не проходят: id в sitemap == id в `vacancies.json`.          Это второй,, sitemap_paths(), SitemapParityTest

### Community 31 - "Цифры README"
Cohesion: 0.29
Nodes (6): README Stats Block Regenerator, README/Site Claim Freshness Test, Цифры снимка в страницах и README обязаны быть текущими, а не прошлыми.  Источни, README Numbers + Gross Mid Tests, Блок цифр в README обязан совпадать с данными.  std, не pytest: у проекта нет за, ReadmeStatsTest

### Community 32 - "Оркестратор daily.py"
Cohesion: 0.57
Nodes (7): log(), main(), pages_collected(), rotate(), run(), save_status(), stamp()

### Community 33 - "Снимок как источник истины"
Cohesion: 0.25
Nodes (3): dynamics, snapshot_date(), SnapshotIsTheSourceTest

### Community 34 - "Профиль данных и ограничения"
Cohesion: 0.38
Nodes (7): Dataset profile (550 rows x 16 fields, 59 cities), Grade unparsed in 80% of rows, mid target metric (gross x1.13 midpoint), EDA report, snapshot 2026-11-29, What did not make it (no company attributes, 2-point history), Findings summary, snapshot 2026-11-29, Stated limitations

### Community 35 - "Источник данных и карта"
Cohesion: 0.29
Nodes (7): Pre-rendered Mercator basemap SVG, 1.5-degree geocoding distance rule, hh.ru search page HTML/JSON as data source, Data provenance (hh.ru, click_that_hood, gta-map), Rationale: prerendered SVG stays sharp and cheaper than canvas, Rationale: search_field=name keeps results relevant, Two map modes (city bubbles / vacancy points)

### Community 36 - "Вердикт по вилке"
Cohesion: 0.29
Nodes (7): src/components/VacancyNote.astro, Neutral 'at median' verdict branch, Verdict share vs median computed from data.mid, Salary verdict speaks for the vacancy (plan), Second-person verdict defect ('ваша вилка'), Verdict describes the vacancy, not the reader, Cross-linking between detail pages

### Community 37 - "Сборщик HR-контактов"
Cohesion: 0.43
Nodes (6): companies_with_vacancies(), load(), main(), normalise(), Собирает публичные HR-контакты работодателей: data/contacts/raw/*.json → public/, Приводит запись к контракту или возвращает None, если она недоказуема.

### Community 38 - "README-статистика"
Cohesion: 0.48
Nodes (6): build(), main(), money(), Пересобирает цифровой блок README из stats.json и dynamics.json.  Между маркерам, render(), table()

### Community 39 - "Дата снимка в интерфейсе"
Cohesion: 0.33
Nodes (7): Meta texts without ISO dates, data-snapshot-label DOM bridge, Snapshot number drift across four surfaces, Snapshot date and counter read from snapshot (plan), site.ts rule: numbers read from snapshot cannot drift, snapshotDate() single date formatter, Plan stop conditions

### Community 40 - "OG-карточка"
Cohesion: 0.53
Nodes (5): build_svg(), main(), money(), Render the Open Graph card from the current snapshot.  `og:image` has to be a ra, snapshot_date()

### Community 42 - "Гейт доказательств контактов"
Cohesion: 0.47
Nodes (5): Contacts Evidence Gate Test, Гейт на контактах: запись без `evidence` не существует, чужая компания не проход, test_contact_without_evidence_is_dropped(), test_unknown_company_and_bad_type_are_rejected(), write_raw()

### Community 43 - "Обогащение навыками"
Cohesion: 0.60
Nodes (4): fetch_skills(), main(), Добирает ключевые навыки вакансий через api.hh.ru и кладёт их в кэш.  Выдача hh, snapshot_ids()

### Community 45 - "Конфиг TypeScript"
Cohesion: 0.40
Nodes (4): compilerOptions, types, exclude, extends

## Ambiguous Edges - Review These
- `Vacancy Verdict Copy Contract Test` → `Per-Vacancy Markdown Notes Generator`  [AMBIGUOUS]
  tests/test_copy_contract.py · relation: conceptually_related_to

## Knowledge Gaps
- **210 isolated node(s):** `name`, `type`, `private`, `dev`, `prebuild` (+205 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What is the exact relationship between `Vacancy Verdict Copy Contract Test` and `Per-Vacancy Markdown Notes Generator`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **Why does `map.ts — canvas map, catalog, filters, shortlist, compare DOM controller` connect `Фильтры URL-карты` to `Контракт коллекции вакансий`, `Навигация и базовый layout`, `Сортировки и группировки`, `Поиск и алиасы городов`, `Сравнение вакансий`, `Контакты работодателей`?**
  _High betweenness centrality (0.228) - this node is a cross-community bridge._
- **Why does `dynamics` connect `Снимок как источник истины` to `schema.org JSON-LD`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Why does `README/Site Claim Freshness Test` connect `Цифры README` to `Проверка свежести утверждений`, `Пайплайн данных`, `Контракты текста и schema.org`, `Снимок как источник истины`?**
  _High betweenness centrality (0.118) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `map.ts — canvas map, catalog, filters, shortlist, compare DOM controller` (e.g. with `CompareRow — compare-table data shape` and `Stats — stats.json contract`) actually correct?**
  _`map.ts — canvas map, catalog, filters, shortlist, compare DOM controller` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Are the 7 inferred relationships involving `bindUi()` (e.g. with `closeCompare()` and `closeSlices()`) actually correct?**
  _`bindUi()` has 7 INFERRED edges - model-reasoned connections that need verification._
- **Are the 7 inferred relationships involving `Stats — stats.json contract` (e.g. with `eda.astro — market analytics page` and `role/index.astro — role hub`) actually correct?**
  _`Stats — stats.json contract` has 7 INFERRED edges - model-reasoned connections that need verification._
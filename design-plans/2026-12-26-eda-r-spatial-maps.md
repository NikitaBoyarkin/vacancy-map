# `/eda/` → «География»: R-карты снимка (равновеликая проекция, hexmap, VSUP)

2026-12-26 · статус: **сделано** · основание: «добавь эту визуализацию в раздел
Аналитика» после стенда `design-plans/r-spatial-map/`.

## Задача

В раздел «Аналитика» (`/eda/`, вкладка «География») добавить четыре статичные
карты из R-стенда `r-spatial-maps`: города (площадь ∝ числу вакансий),
равновесный hexmap регионов, VSUP-медиану вилки с SE и hexmap + pixel
неопределённости. Сайт остаётся отчётом без JS; строки — в словаре `eda.ts`
(ru + en); дата карт и их устаревание не должны молчать.

## Решения

| Решение | Почему |
|---|---|
| Карты — `<figure>` в новой `<section class="eda-maps" id="eda-maps">` вкладки `#geo`, перед таблицей «Города» | География — единственная вкладка `/eda/` про пространство; карты отвечают на вопрос «где и сколько» раньше таблицы городов |
| Ассеты: `public/assets/r-spatial-map/*.png` + `*.webp` (`cwebp -q 92`) | `public/` копируется в `docs/` как есть; `<picture>` с WebP отдаёт ~440 КБ вместо ~1.27 МБ PNG, PNG остаётся фолбэком. Картинки `loading="lazy" decoding="async"` + `width`/`height`, чтобы не ловить layout shift |
| R-скрипт теперь зеркалит PNG в `public/assets/r-spatial-map/` и делает WebP, если есть `cwebp` | Один источник правды — `design-plans/r-spatial-map/build_maps.R`; тест сверяет байты `design-plans` ↔ `public` ↔ `docs` |
| Дата карт читается из `design-plans/r-spatial-map/checks.txt` (`snapshot generated: …`) и сравнивается с `vacancies.json.generated` | Фильтры карты не пересчитывают (они статичные); если снимок страницы новее карт, в панели печатается предупреждение «пересоберите build_maps.R», а не выдаётся старый рынок за текущий |
| Тексты — в `src/i18n/dict/eda.ts`, ru и en; без чисел снимка в подписях | Английский типизирован `Record<keyof typeof ru, string>`; числа снимка не должны переживать снимок |
| CSS — в `src/styles/eda.css` (`.eda-maps-grid`: `repeat(auto-fit, minmax(min(100%, 28rem), 1fr))`) | 2×2 на широком экране, одна колонка на узком; белая подложка картинок остаётся в любой теме |
| Тест `tests/test_eda_maps.py` | Держит ассеты (паритет стенда, `docs/`), разметку в ru/en, alt/figcaption, lazy, локаль подписей и наличие/отсутствие stale-предупреждения по дате снимка |

## Что добавлено

- `src/components/pages/EdaPage.astro`: `mapSnapshot` из `checks.txt`, `MAPS` (4 записи),
  `mapAsset()` через `BASE_URL`, `<section class="eda-maps">` в `#geo`.
- `src/i18n/dict/eda.ts`: `panel.maps.title/lead/note/stale`, по три ключа на карту
  (`maps.<id>.title/caption/alt`) в `ru` и `en`.
- `src/styles/eda.css`: `.eda-maps`, `.eda-maps-grid`, `.eda-map`, `.eda-maps-stale`.
- `public/assets/r-spatial-map/`: `cities-equal-area`, `regions-hexmap`,
  `salary-vsup`, `salary-hex-pixel` в `.png` и `.webp`.
- `design-plans/r-spatial-map/build_maps.R`: mirror в `public/assets/r-spatial-map/`
  (+WebP), README стенда обновлён.
- `tests/test_eda_maps.py`: 6 тестов.
- `README.md`: строка `/eda/` и строка файловой таблицы про R-стенд.

## Пороги

- `bun run check`: 0 ошибок, 0 предупреждений (4 hints — прежние).
- `bun run build`: **1431** страница, `docs/.build-from` обновлён (758 файлов).
- `python3 -m unittest tests.test_eda_maps -v`: **6/6 OK**; `test_eda_maps`,
  `test_eda_base_ui`, `test_built_pages` — наши проверки зелёные.
- `bun test tests`: 468 pass / 5 fail — все 5 унаследованы из `slices-honesty.test.ts`
  (нет в этом снимке `dynamics.sliceCaveats`, к правке не относятся).
- `python3 -m unittest discover tests`: 229 тестов, 7 fail / 1 skip — унаследованные
  от рассинхрона снимка 2026-12-26 с README (стат-блок 12-18, 649), кэша описаний,
  обложки, контактов и курируемых отраслей; новых падений от карт нет.
- Playwright 1440/dark, 1440/light, 1440/cyberpunk, 390/dark:
  `#geo` открывается, 4 фигуры, 4 `<img>` с `naturalWidth > 0` (1800×1275,
  1800×1200, 2025×1275, 1875×1200), `scrollWidth == innerWidth` (1440=1440,
  390=390), `pageerror` нет.

## Что проверено глазами

Скриншоты Географии на 1440 (light/dark) и 390: карты 2×2 на широком, одна
колонка на телефоне; заголовок, лид, подписи; предупреждения нет при совпадении
даты карт и снимка (2026-12-26); картинки не растянуты, alt-текст на месте.

## Чего здесь нет

- Карты статичные: фильтры `/eda/` их не пересчитывают (написано в лиде и
  примечании панели). Автопересборка карт в `daily.py` не подключена — при смене
  снимка нужно запустить `Rscript design-plans/r-spatial-map/build_maps.R`
  (иначе панель покажет предупреждение о дате карт).
- Интерактивного зума/подсказок нет; это лист отчёта, как и PNG-артефакты стенда.

## Файлы

- `src/components/pages/EdaPage.astro`, `src/i18n/dict/eda.ts`, `src/styles/eda.css`
- `public/assets/r-spatial-map/*` (8 файлов)
- `design-plans/r-spatial-map/build_maps.R`, `design-plans/r-spatial-map/README.md`
- `tests/test_eda_maps.py`, `design-plans/2026-12-26-eda-r-spatial-maps.md`
- `README.md`, `docs/` (пересобран)

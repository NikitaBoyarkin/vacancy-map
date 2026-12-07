# Fan-out план — 2026-12-07 — перенос карты на SVG (фаза 2)

Операционный артефакт для следующей сессии. В Z-core не писать.

> Дайджест-скрипт навыка прочитал чужой транскрипт (`~/.claude/projects/…obsidian…`):
> эта сессия шла в OpenCode и туда не пишется. Поэтому «сделано» ниже подтверждено
> `git log`/`git show` и чтением файлов, а не пересказом.

## Контекст для новой сессии

**Цель.** Перевести карту главной с canvas на SVG (d3), добавить два слоя, честный
«нет медианы», перелив, врезку Москвы и клавиатуру — не потеряв ни одного
существующего поведения (фильтры, список, шортлист, сравнение, URL).

**Уже сделано** (подтверждено: `git show --stat d8384991`):

- стенд `design-plans/d3-map/` переделан в прототип двух слоёв: `map.template.html`,
  `build_map.py`, собранный `map.html`, PNG обоих слоёв и узкой раскладки;
- прототип проверен: гейт 1440 и 500 — pass, мутация `704→705` краснеет,
  75 python + 208 bun зелёные;
- написаны `CONTEXT.md` (словарь) и `design-plans/2026-12-07-map-layers-and-svg.md`
  (решения, пороги, фазы, риски);
- `tests/test_map_stand.py` обновлён под строки стенда с координатами;
- рабочее дерево чистое, `HEAD = d8384991`.

**Главная не тронута:** `src/scripts/map.ts` — canvas (`map.ts:109-110`),
`src/pages/index.astro:220` — `<canvas id="map">`.

**Решения прошлой сессии** (причина → следствие):

| Решение | Причина |
|---|---|
| два слоя, стартует «плотность» | цвет по медиане честен на 10 городах из 81 |
| кольцо и подпись только у названных городов | 81 кольцо + сетка + подписи = каша |
| полый кружок = «нет медианы» | холодный цвет читался как «дёшево» |
| перелив у Москвы (r > 26 → пунктир) | один пузырь перекрывал полстраны |
| врезка Москвы с выноской | 468 точек в одном кружке, внутригородская геометрия есть |
| кадр в CSS-пикселях, не фиксированный `viewBox` | на 500 px кегль 11 сжимался до 5 px |
| средняя ступень шкалы — зелёная | `--data-cool` и `--data-mid` — один оттенок |
| клик/тап по городу = зум + `?city=` | URL — единственный источник истины |
| `d3.zoom` вместо ручной камеры | пинча на телефоне нет вообще |
| стенд — прототип на один цикл | после переезда страница сама себя показывает гейту |

**Запрещено:**

- трогать `public/assets/map-meta.json`, `public/assets/basemap.svg`,
  `scripts/build_basemap.py` — проекция и подложка зафиксированы;
- менять `state`, `applyFilters`, `renderList`, `bindUi`, шортлист, сравнение и
  URL-состояние в `src/scripts/map.ts` — переносится только отрисовка и жесты;
- вписывать в `src/pages/index.astro` числа снимка (`550`, `59 городов`, `158 200`,
  `Вилка у N%`): `tests/test_claims_freshness.py:98-105` покраснеет;
- добавлять `jsonLd` в `<Base>` на `index.astro`: `tests/test_schema.py:56-64`
  требует дефолтный `Dataset`;
- править блок цифр README между маркерами руками — только
  `python3 scripts/readme_stats.py`; прозу вне маркеров править можно
  (генератор её не трогает);
- удалять стенд раньше, чем страница начнёт сама ставить `data-error` при
  расхождении чисел;
- коммитить `docs/` до того, как `bun run build` зелёный.

**Что нельзя сломать (тесты-стражи):** `tests/test_claims_freshness.py`,
`tests/test_schema.py`, `tests/test_built_pages.py` (читает `docs/`),
`tests/test_sitemap_parity.py`, `tests/test_readme_stats.py`,
`tests/*.test.ts` (208 штук).

## Контракт разметки (замораживается здесь)

Оси A1/A2 и B1 стыкуются только через этот список. Менять его — значит менять план.

`src/pages/index.astro`, внутри `.map-area` (`index.astro:218`):

```
<div class="basemap" id="basemap"></div>          ← остаётся как есть (предрендер SVG)
<svg id="map" class="map-svg" tabindex="0" role="group"
     aria-label="…" aria-describedby="layer-note"></svg>
<div class="layers" role="group" aria-label="Слой карты">
  <button type="button" data-layer="density" aria-pressed="true">Плотность</button>
  <button type="button" data-layer="salary" aria-pressed="false">Вилка</button>
</div>
<p id="layer-note">…</p>                          ← слой-зависимое описание
<div class="legend" id="legend">
  <div class="legend-block" data-for="density">… <span id="legend-sizes"></span>
       <span id="legend-alpha"></span><span id="legend-max"></span></div>
  <div class="legend-block" data-for="salary">…</div>
</div>
<p class="focus-line" id="focus-line" hidden></p>
<p class="visually-hidden" id="live" role="status" aria-live="polite"></p>
```

Группы внутри `#map` (в этом порядке, прозрачный холст — море и суша под ним):
`#hex`, `#cities`, `#points`, `#rings`, `#labels`, `#focus-ring`.

Слои переключаются атрибутом `#map[data-layer="density|salary"]` и
`#legend[data-layer=…]` (класс/атрибут — на `#map`, дублировать на `<figure>` не надо).

**Все существующие id сохраняются без переименований:** `#map-area`, `#map-tip`,
`#tip-title`, `#tip-meta`, `#tip-pay`, `#status`, `#zoom-in`, `#zoom-out`, `#fit`,
`#detail`, `#detail-close`, `#d-company`, `#d-name`, `#d-grade`, `#d-city`,
`#d-workplace`, `#d-date`, `#d-salary`, `#d-link`, `#d-note`, `#d-save`, `#d-share`,
`#search`, `#counter`, `#panel-toggle`, `#catalog`, `#scrim`, `#reset`, `#city`,
`#clear-city`, `#salary-only`, `#salary-min`, `#salary-max`, `#salary-values`,
`#shortlist-only`, `#shortlist-count`, `#compare-open`, `#compare-count`, `#sort`,
`#group`, `#list`, `#more`, `#s-total`, `#s-median`, `#s-remote`, `#s-moscow`,
`#s-note`, `#slices-open`, `#slices`, `#slices-close`, `#slices-sub`, `#flow-chart`,
`#flow-note`, `#role-chart`, `#exp-chart`, `#history-block`, `#history-chart`,
`#compare`, `#compare-close`, `#compare-pick`, `#compare-table-wrap`, `#compare-csv`.
Удаляются: `#legend-hint` (его пишет `map.ts:1189`, этот код обязан уйти вместе с
разметкой) и статичный `#legend-max` из `index.astro:244` «320 тыс. ₽».
`#map` из `<canvas>` становится `<svg>` — `getContext("2d")` (`map.ts:110`) удаляется.

**A2 и B1 коммитятся вместе:** после A2 страница не рисует (canvas убран, SVG ещё
пустой). Между волнами 1 и 2 ничего не коммитить и не деплоить.

## Пороги (не менять по вкусу)

| Что | Значение |
|---|---|
| радиус | `clamp(3.5 + 2.2·√n, 4, 26)` px, при `n ≥ 105` упирается в 26 → перелив |
| шкала вилки | 80 000 → 212 000 → 320 000 ₽ (`#4ecdc4` → `#a8d94f` → `#ffb84d`) |
| hexbin | 28 px (24 px ≤ 860), alpha `0.18 … 0.68` по `log1p(n)` |
| подписи | топ-12 (топ-6 ≤ 860), 8 позиций, зазор `r + 12` |
| врезка | bbox 36.0–38.8° E / 55.15–56.1° N, ~200×150, скрыта ≤ 860 |
| слои по зуму | города-точки до `scale < 3.4`, вакансии с кластеризацией выше |
| медиана | ≥ 3 рублёвых вилки, иначе «нет медианы» |

## Волна 1 — независимые оси

| # | Ось | Агент | Пути | Критерий приёмки |
|---|-----|-------|------|------------------|
| A1 | Чистые функции карты + тесты, d3 по модулям | `general` | `src/lib/map-render.ts` (новый), `tests/map-render.test.ts` (новый), `package.json`, `bun.lock` | `bun test tests/map-render.test.ts` зелёный; проекция совпадает с формулой `map-meta` ≤ 0.01 px; `radius(468) === 26`; 704 точки → ожидаемое число ячеек; ни одна подпись не пересекает кольцо; `astro check` не падает |
| A2 | Разметка и стили: canvas → svg, переключатель, легенда, врезка | `general` | `src/pages/index.astro`, `src/styles/app.css`, `src/styles/tokens.css` | `bun run check` зелёный; все id из контракта на месте; в `index.astro` нет новых чисел снимка; `python3 -m unittest tests.test_schema` зелёный |

Волна 1 запускается одним сообщением: A1 и A2 не пересекаются по файлам
(`package.json`/`bun.lock` — только A1).

## Волна 2 — после волны 1

| # | Ось | Агент | Зависит от | Критерий приёмки |
|---|-----|-------|------------|------------------|
| B1 | Отрисовка и жесты в `src/scripts/map.ts` | `general` | A1, A2 | страница в dump-DOM: `data-rendered="1"`, нет `data-error`, `circle` ≥ 82; `bun test tests` и `python3 -m unittest discover tests` зелёные; `grep -c "getContext\|drawCities\|drawPoints\|hitTest" src/scripts/map.ts` = 0; пинч работает на `touch-action:none` |

B1 — единственная ось волны 2: она трогает тот же файл, что и будущая клавиатура,
поэтому клавиатура внутри неё, а не отдельной осью.

## Волна 3 — после B1

| # | Ось | Агент | Зависит от | Критерий приёмки |
|---|-----|-------|------------|------------------|
| C1 | Заявки и документация | `general` | B1 | `README.md:3,154,164,174` не обещают «canvas»; `about.astro` описывает слои и «нет медианы», ограничения (66%, 26%, координаты города) сохранены; `docs/` пересобран; `test_built_pages`, `test_claims_freshness`, `test_readme_stats`, `test_sitemap_parity` зелёные |
| C2 | Вывод стенда из эксплуатации | `cavecrew-builder` | B1 | `design-plans/d3-map/` удалён; `tests/test_map_stand.py` удалён; шаг `scripts/daily.py:97-100` и путь `:127` убраны; `python3 -m unittest discover tests` зелёный без него; сверка чисел живёт в странице и краснеет от мутации |
| C3 | Независимая верификация | `tester` | C1, C2 | гейт 1440 и 500 на собранном сайте — pass; PNG до/после; размер бандла до/после (`bun run build`); мутация одного числа → красный `data-error`; Tab/стрелки/Enter/Esc проверены вживую; отчёт с `file:line` на каждую находку |

C1 и C2 идут параллельно (разные файлы). C3 — после обеих, и это отдельный агент:
автор не проверяет сам себя.

## Промпты (по одному на ось)

### A1 — чистые функции карты

```
## Objective
Создать src/lib/map-render.ts — чистые функции без DOM, перенесённые из
design-plans/d3-map/map.template.html (эталон поведения) и src/scripts/map.ts
(эталон математики). Добавить d3 по модулям в package.json и тесты.

## Success criteria
- `bun test tests/map-render.test.ts` зелёный.
- Проекция: `projectFrame(meta, {w,h})` даёт те же координаты, что формула
  `toWorld` в src/scripts/map.ts:156-171, расхождение ≤ 0.01 px на всех 81 городах.
- `radius(468) === 26` и `radius(468) > radius(68)` (перелив помечен, но не растёт).
- `hexbins(704 точки, 28)` — стабильное число ячеек, сумма `n` = 704.
- `layoutLabels` не пересекает подпись ни с чужим кольцом, ни с другой подписью;
  первый город ставится принудительно.
- Шкала вилки клампится на 80 000/320 000 и в середине даёт `#a8d94f`.

## Constraints
- Никакого DOM, `document`, `window` в модуле — иначе не протестировать.
- Экспорт по одному на функцию; типы явные, `any` не добавлять.
- Установить сразу все модули, которые понадобятся переносу: d3-array, d3-geo,
  d3-scale, d3-shape, d3-selection, d3-transition, d3-zoom (в модуле импортируются
  только первые четыре — package.json замораживается в волне 1, чтобы B1 его не
  трогал).
- Не трогать src/scripts/map.ts, src/pages/index.astro, стили.

## Scope / File paths
src/lib/map-render.ts (создать), tests/map-render.test.ts (создать),
package.json, bun.lock.

## Result contract
status (done|blocked) + список файлов + для каждой функции: имя, file:line, тест,
чем доказано. Без вопросов и NEED-INFO.
```

### A2 — разметка и стили

```
## Objective
Заменить <canvas id="map"> на <svg id="map"> по контракту из плана и добавить
разметку слоёв, легенды, врезки и клавиатурного статуса. Стили — в app.css,
средняя ступень шкалы — новым токеном в tokens.css.

## Success criteria
- `bun run check` зелёный.
- Все id и группы из раздела «Контракт разметки» присутствуют; старые id не
  переименованы.
- `bun run build` собирается (canvas ещё не рисует — это ожидаемо).
- `python3 -m unittest tests.test_schema tests.test_claims_freshness` зелёные:
  в index.astro не появилось чисел снимка, <Base> без jsonLd.
- Мобильные правила: ≤ 860 врезка скрыта, легенда слева-снизу, переключатель
  не уезжает за экран.

## Constraints
- Не переносить отрисовку в map.ts — только разметка и CSS.
- Не менять .basemap (index.astro:219) и loadBasemap: подложка остаётся
  предрендеренным SVG под прозрачным холстом.
- Не править цифры снимка, не добавлять jsonLd, не трогать остальные страницы.
- Новый токен назвать --map-ramp-mid (значение #a8d94f) и продублировать в трёх
  темах tokens.css рядом с --data-mid.

## Scope / File paths
src/pages/index.astro, src/styles/app.css, src/styles/tokens.css.

## Result contract
status + файлы + перечень добавленных id/классов + вывод `bun run check`.
Без вопросов.
```

### B1 — отрисовка и жесты

```
## Objective
Переписать отрисовку src/scripts/map.ts на SVG через d3 data-join и заменить
ручную камеру на d3.zoom, сохранив state, фильтры, список, шортлист, сравнение
и URL-состояние без изменений.

## Success criteria
- Страница в dump-DOM: data-rendered="1", нет data-error, circle ≥ 82.
- Переключение слоёв меняет геометрию: в «плотности» видны `#hex` и кольца,
  в «вилке» — одинаковые кружки и полые для 71 города без медианы.
- Зум: колесо, кнопки, двойной клик, пинч двумя пальцами, панорама одним,
  `Home` = «Вся Россия». `?city=` ставится кликом по городу.
- Клавиатура: один Tab входит в карту, стрелки ходят по городам, Enter ставит
  фильтр, Esc снимает, `#live` объявляет город.
- `bun test tests` (208) и `python3 -m unittest discover tests` зелёные.
- В файле не осталось `getContext`, `drawCities`, `drawPoints`, `drawRings`,
  `hitTest`, `hoverAt`, `hitAt`, `centeredMarker`, `unitsPerKm`.

## Constraints
- Не менять applyFilters/renderList/bindUi/шортлист/сравнение/URL — только
  вызовы отрисовки внутри них.
- Не менять контракт разметки: id и группы — из плана.
- Радиусы, домен шкалы, пороги hexbin и подписей — из плана, не из вкуса.
- `prefers-reduced-motion`: переходы 0.
- Файл остаётся `@ts-nocheck` (перевод на типы — отдельная задача, не эта).

## Scope / File paths
src/scripts/map.ts; при необходимости — src/lib/map-render.ts (только импорт).

## Result contract
status + file:line на каждый заменённый блок + вывод трёх прогонов
(dump-DOM, bun test, unittest). Без вопросов.
```

### C1 — заявки и документация

```
## Objective
Убрать из README обещание «чистый canvas» и описать два слоя в README и
about.astro, не потеряв ограничений карты.

## Success criteria
- README.md:3 «canvas-карта без картографических библиотек» → SVG на d3 без
  Leaflet/Mapbox и без тайлов; :154 (:164, :174 тоже) переписаны так, что не
  обещают canvas.
- Блок цифр README не тронут руками; `python3 -m unittest tests.test_readme_stats`
  зелёный.
- about.astro: раздел «Два режима» (`about.astro:113`) описывает слои; добавлен абзац
  «нет медианы — это не дёшево»; абзацы про 66% Москвы, 26% вилки и «координаты
  города, не офиса» сохранены дословно.
- `bun run build`, затем `docs/` пересобран; `test_built_pages`,
  `test_claims_freshness`, `test_sitemap_parity` зелёные.

## Constraints
- Не менять сбор данных и цифры; не переписывать ограничения.
- Не добавлять ISO-дату снимка в прозу (ловит test_claims_freshness:78).
- Не коммитить, если `bun run build` красный.

## Scope / File paths
README.md, src/pages/about.astro, docs/**.

## Result contract
status + file:line каждой правки + вывод четырёх тестов. Без вопросов.
```

### C2 — вывод стенда

```
## Objective
Удалить стенд design-plans/d3-map и его следы, убедившись, что сверка чисел
живёт в самой странице.

## Success criteria
- `design-plans/d3-map/` отсутствует; `tests/test_map_stand.py` отсутствует.
- scripts/daily.py: шаг build_map.py (:97-100) и путь в git add (:127) убраны;
  `python3 scripts/daily.py` не упоминает d3-map (проверить grep'ом, не запуском).
- `python3 -m unittest discover tests` зелёный без удалённого теста.
- В design-plans/2026-12-07-map-layers-and-svg.md фаза 3 отмечена сделанной.

## Constraints
- Не удалять ничего, кроме стенда и его строк: остальные design-plans/ — код.
- Не удалять папку до того, как C1/B1 зелёные (зависимость).
- Не коммитить.

## Scope / File paths
design-plans/d3-map/**, tests/test_map_stand.py, scripts/daily.py,
design-plans/2026-12-07-map-layers-and-svg.md.

## Result contract
status + список удалённых путей + grep, доказывающий отсутствие ссылок. Без вопросов.
```

### C3 — верификация

```
## Objective
Проверить перенос независимо от авторов: гейт на собранном сайте, тесты, мутация
сверки, доступность, размер бандла.

## Success criteria
- `bun run build`, затем сервер так, чтобы docs/ был смонтирован как
  /vacancy-map/ (base path), и гейт:
  render_gate.py "http://127.0.0.1:PORT/vacancy-map/" --size 1440,900 и --size 500,900.
- Мутация: поменять одно ожидаемое число в странице → `data-error` и красный гейт;
  вернуть.
- `bun test tests`, `python3 -m unittest discover tests`, `bun run check` — зелёные.
- Размер JS-бандла до/после (из вывода `bun run build`), дельта названа числом.
- Tab/стрелки/Enter/Esc и пинч проверены в браузере; скриншоты обоих слоёв.
- Каждая находка — с file:line и severity.

## Constraints
- Только чтение и запуск; правки не делать — отдать список.
- Не принимать «зелёный гейт» за правду чисел: числа доказывает сверка.

## Scope / File paths
весь репозиторий, read-only; артефакты — PNG и отчёт в ответе.

## Result contract
status + таблица: проверка, команда, результат, file:line находки, severity.
```

## Верификация (producer ≠ verifier)

- Авторы A1, A2, B1, C1, C2 не проверяют себя: C3 — отдельный `tester`.
- Машинные гейты: `bun test tests`, `python3 -m unittest discover tests`,
  `bun run check`, `render_gate.py` на собранном сайте (1440 и 500).
- Провал оси: красный любой из команд выше, `data-error` на странице, или
  находка C3 уровня «ломает поведение».
- Мутация обязательна: без неё «сверка чисел» — обещание, а не механизм.

## Resume-команда для новой сессии

> Продолжаем фазу 2 переноса карты на SVG по плану
> `design-plans/fanout-2026-12-07-map-svg.md`. Первый шаг: волна 1 одним
> сообщением — оси A1 (`src/lib/map-render.ts` + тесты + d3 по модулям) и A2
> (разметка и стили). Перед стартом прочитать `CONTEXT.md` и
> `design-plans/2026-12-07-map-layers-and-svg.md`.

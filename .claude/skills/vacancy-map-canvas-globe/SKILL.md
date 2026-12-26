---
name: vacancy-map-canvas-globe
version: 1.0.0
description: >
  Заменяет 2D-подложку карты в `vacancy-map` на 3D-глобус Canvas 2D,
  сохраняя SVG-марки, слои, фильтры и гейты `check_map.py` / `test_page_weight.py`.
  Используй, когда просят «замени 2D карту на 3D глобус», «сделай глобус в
  vacancy-map», «переведи карту vacancy-map на canvas», «почему глобус не
  рисуется на главной» или «check_map падает после замены карты». Отличается
  от @globe-storymap тем, что это интеграция в Astro-приложение проекта с его
  DOM-контрактом и тестами, а не одиночный HTML-стенд; от
  @vacancy-map-first-frame тем, что там бюджет первого кадра, а здесь замена
  слоя подложки и жестов.
triggers:
  - "замени 2D карту на 3D глобус"
  - "сделай глобус в vacancy-map"
  - "переведи карту vacancy-map на canvas"
  - "почему глобус не рисуется на главной"
  - "check_map падает после замены карты"
mutating: true
---

# Vacancy Map Canvas Globe — 3D-подложка без переписывания марок

Проект: `/Users/nikitaboarkin/Desktop/00 ide/00 portfolio/vacancy-map`.
Рабочая директория: `src/scripts/map.ts`, `src/lib/globe.ts`,
`src/scripts/globe-render.ts`, `scripts/build_globe.py`,
`public/assets/globe-land.json`, `tests/test_page_weight.py`,
`scripts/check_map.py`.

## Contract

- Подложка — ортографический шар на `Canvas 2D` без WebGL, d3, three.js,
  тайлов и внешних картографических библиотек.
- Марки, подписи, связи, кольца, тултипы, слои «плотность» / «вилка» /
  «связи», фильтры и список остаются на прежних SVG-узлах `#map`, а не
  перерисовываются на canvas.
- Один проектор `view.project(lon, lat)` кормит canvas, марки, подписи,
  рёбра, кольца и hit-testing; задняя полусфера (`depth <= 0.02`) отсекается
  везде.
- Стартовый вид — Россия (центр из `state.meta.focus`, `zoom = 1`), все города
  снимка на видимой полусфере; городской кадр — `fitZoomForPoints` по ядру
  2–98 % в касательной плоскости, `CITY_ZOOM = 1.35` (прежнее отношение
  3.4 / 2.5), потолок 640.
- `globe-land.json` грузится после первого кадра с `fetchpriority="low"`;
  океан и сетка рисуются сразу, марки — без ожидания берегов.
- `check_map.py` проверяет поведение по `#globe.dataset.{lon,lat,zoom}` и
  `#basemap[data-painted]`; `test_page_weight.py` знает про `globe-land.json`.

## When to use

- Меняют проекцию/подложку карты на `/` и `/en/`: 2D SVG → шар, смена
  стартового кадра, жесты вращения/зума.
- Ломается `scripts/check_map.py` после правки `#basemap`, `#map` или
  `map.ts`: нет `data-rendered`, марки не там, гекс-сетка не доехала.
- Нужно добавить новую метрику/слой на глобус, не трогая DOM-контракт марок.

Not for: одиночный HTML-глобус-история без Астро (`@globe-storymap`),
бюджет байтов первого кадра (`@vacancy-map-first-frame`), статичные
SSR-разделы `/eda/` и `/company/` (`@vacancy-map-section-change`).

## Workflow

### Phase 1 — зафиксировать контракт и базу

1. Прочитать `AGENTS.md`, `src/components/pages/MapPage.astro`,
   `src/scripts/map.ts`, `src/lib/map-render.ts`, `scripts/check_map.py`,
   `tests/test_page_weight.py`, `tests/map-links.test.ts`.
2. Запомнить контракт разметки: `#map`, `#hex`, `#cities`, `#points`,
   `#rings`, `#labels`, `#focus-ring`, `#legend`, `#live`, `html[data-rendered]`.
3. В shared worktree не запускать `git add -A`; свои файлы перечислять явно.
4. Запустить `python3 scripts/check_map.py` до правок и записать, какие
   проверки уже зелёные (унаследованные падения не лечить молча).

### Phase 2 — собрать гекс-сетку суши

- `scripts/build_globe.py` читает `data/geo/world.geojson` (Natural Earth
  110m), режет сушу на гексы ~1° по сфере, отбрасывает Антарктиду
  (`lat < -60`), определяет Россию по `ISO_A3 == RUS` / `ADMIN`.
- Формат `public/assets/globe-land.json`:
  `{encoding: "zlib+base64", format: "globe-land-v1", quant: 1000,
  vertsPerCell: 6, cells, keys: ["world","ru"], data}`.
  Внутри zlib: `u8 version=1`, `varint nCells`, `u8 6`, для каждой вершины
  `zigzag varint dlon, dlat` (×1000), затем `nCells` байт ключа региона.
  На выходе ~4 200 ячеек суши, из них ~530 Россия, ~7 КБ base64.
- В `MapPage.astro`: `<canvas id="globe" role="img" aria-label>` внутри
  `#basemap` под прозрачным `#map`; preload `globe-land.json` с
  `fetchpriority="low"` вместо `basemap.svg`.
- В `tests/test_page_weight.py` заменить проверку `basemap.svg` на
  `globe-land.json`; бюджет 140 КБ не поднимать.
- Удалить мёртвые `scripts/build_basemap.py`, `public/assets/basemap.svg`,
  `src/lib/camera.ts`, `tests/camera.test.ts`, если на них больше нет ссылок.

### Phase 3 — математика и проектор

- `src/lib/globe.ts`:
  `llToVec`, `normalizeLon`, `lonDelta`, `clampLat`, `clampZoom`,
  `createGlobeView({lon,lat,zoom}, {w,h})`, `isVisible`,
  `fitZoomForPoints`, `decodeGlobeLandBytes`, `inflateGlobeLand`,
  `buildGlobeMesh`.
- `createGlobeView` возвращает `k: zoom` (псевдоним), чтобы старый код карты
  продолжал читать `view.k`; `R = baseRadius * zoom`, `baseRadius =
  min(w,h)*0.46`; `cx/cy` — центр кадра.
- Формула поворота: `xc = vx*cl + vy*sl`, `ys = -vx*sl + vy*cl`,
  `yn = cp*vz - sp*xc`, `depth = sp*vz + cp*xc`; экран
  `x = cx + ys*R`, `y = cy - yn*R`. `unproject` — обратный порядок.
- `fitZoomForPoints`: `dx = Δlon*cos(latCenter)`, `dy = Δlat` в радианах,
  квантили 2–98 %, пол 0.09° на ось, `R = min(w/(spanX*padding),
  h/(spanY*padding))`, `padding=1.35`.
- Стартовый центр брать из `state.meta.focus` (для снимка 2026-12-26 это
  `lon≈99.82`, `lat≈61.53`): все города России на видимой полусфере.

### Phase 4 — Canvas-рендер и тема

- `src/scripts/globe-render.ts`, `drawGlobe(canvas, view, mesh, dpr)`:
  1. ореол тёплым кольцом `--data-warm`; 2. океан радиальным градиентом от
  `--map-sea`; 3. градусная сетка каждые 20° (рвать подпуть при
  `depth <= 0.005`); 4. две `Path2D`-группы гексов (`world` приглушён,
  `ru` — `--map-land`), вершины через Sutherland–Hodgman по `depth >= 0`;
  5. `bbox`-отсечение ячеек ДО добавления в `Path2D`; 6. светотень и кант.
- `cellPx = R * 1° в радианах`; сетку-зазор рисовать только при
  `2 <= cellPx <= 90`, иначе на городском зуме получается частокол.
- `#basemap` и `#globe` — `pointer-events: none`; события ловит `#map`.
- На каждом кадре читать CSS-переменные `--map-sea`, `--map-land`,
  `--map-border`, `--data-warm`; `MutationObserver` на `data-theme` вызывает
  `requestDraw()`. Canvas буфер × DPR: `min(devicePixelRatio, width < 720 ? 1.5 : 2)`.
- `loadGlobeLand()`: `fetch(asset("globe-land.json"))` → `inflateGlobeLand` →
  `buildGlobeMesh`; после успеха ставить `basemapEl.dataset.painted = "1"` и
  `requestDraw()`. **`basemapEl` объявить наверху** (`const basemapEl =
  $("basemap")`), иначе `.catch` молча проглотит ReferenceError и сетка не
  приедет, хотя страница не упадёт.

### Phase 5 — адаптировать SVG-слой, не переписывая его

- `screenOf(lon,lat)` → `[view.project(lon,lat).x, .y]`.
- Добавить `depthOf(lon,lat)`; в `drawVacancies`, `aggregateCities`,
  `drawLinks`, `drawDistanceRings`, `drawLabels`, `nearestCity` отсекать
  `depth <= 0.02`.
- `aggregateCities` добавляет `depth`/`visible`; `cityOrder` фильтрует
  `visible !== false`.
- В `drawLinks`: после `buildLinkLayer` отфильтровать рёбра, у которых конец
  невидим (`layer.mode === "city"` — индексы городов, иначе `byId` точек).
- `draw()` начинается с `syncView()`; canvas рисуется первым, затем
  `hexbins` только по видимым точкам, `drawLinks`, города, вакансии, кольца,
  подписи, фокус. При `showCities = view.k < CITY_ZOOM` города рисуются,
  точки скрыты; на городском зуме наоборот.
- `zoomToCity` → `fitZoomForPoints`; `select(point, recenter)` → `flyTo`
  (`zoom: max(globe.zoom, 40)`); `zoomAt(factor, px, py)` при наличии пикселя
  делает `unproject` и центрирует точку.

### Phase 6 — жесты, перелёты и синхронизация

- `ensureGlobeControls()` один раз на `#map`:
  `pointerdown` (только левая кнопка мыши / touch), `pointermove/up/cancel`
  на `window`, `wheel` с `{passive:false}`, `dblclick`.
- Один палец: `k = 180/(π*R)`, `lon = start.lon - dx*k`,
  `lat = clampLat(start.lat + dy*k)`; скорость `d*16/dt`, инерция ×0.94 до
  `|v| < 0.002`; `reducedMotion` глушит инерцию и перелёты.
- Два пальца: `zoom = startZoom * dist/startDist`; колесо:
  `zoom = clampZoom(zoom * exp(-dy * 18e-4))`; `deltaMode===1` умножать на 16.
- Один rAF-поток `requestDraw → frameStep`: обрабатывает `fly` (460 мс,
  easeInOutCubic, кратчайшая дуга `lonDelta`, зум геометрически
  `a * (b/a)^e`) и инерцию, затем `syncView(); draw()`.
- `syncView` пишет `globeEl.dataset.lon/lat/zoom` (нужно `check_map.py`) и
  `state.camera = {x: cx, y: cy, scale: zoom}`.
- `requestDraw` не дублирует rAF: один `rafId`; при первом кадре в `boot()`
  вызвать `draw()` синхронно, если ещё нет `html[data-rendered]`.

### Phase 7 — проверки и документация

```bash
cd "/Users/nikitaboarkin/Desktop/00 ide/00 portfolio/vacancy-map"
bunx astro build                 # map-only в shared worktree: без prebuild-скриптов
bun run check                    # 0 errors
bun test tests                   # сравнить дельту, не требовать ноль
python3 -m unittest discover tests
python3 -m unittest tests.test_page_weight
python3 scripts/check_map.py
```

- `check_map.py`: заменить чтение `#basemap` transform на `globe_state()` из
  `#globe.dataset`, порог драга — `abs(dlon)>2 || abs(dlat)>2`, ждать
  `#basemap[data-painted]` и `#globe.width > 0`.
- Внешний `render_gate.py` по собранной странице: подать URL через временный
  симлинк `docs → <tmp>/vacancy-map` (база `/vacancy-map/`), иначе `file://`
  не найдёт ассеты; о провале судить по `data-rendered` и счёту `circle`, а не
  по одному скриншоту.
- Скриншоты 1440×900 dark/light, 390×844 mobile, городской кадр Москвы;
  проверить `scrollWidth == innerWidth` и отсутствие `pageerror`.
- Обновить `AboutPage.astro` (блок «Подложка» / «The basemap»), `README.md`
  (таблица файлов и абзац про подложку), `design-plans/2026-12-27-globe-map.md`.
  Проверить отсутствие символа-замены U+FFFD в правленых файлах.
- Не коммитить и не пушить без явной просьбы; `git` трогать только своими
  путями.

## What didn't work

- **Переписать и марки на canvas** — пришлось бы заменить DOM-контракт
  `#cities g.city`, `#points g.vac`, `#labels text.city-label`, `#hex
  path.hex`, 23 проверки `check_map.py`, доступность и поиск/слои. Оставили
  SVG-оверлей поверх canvas.
- **Держать старую `camera.ts` и её `translate/scale`** — ортографическая
  проекция нелинейна, горизонт и задняя полусфера не выражаются аффинным
  преобразованием; нужен `globe.ts` с шаровыми углами и `unproject`.
- **Runtime без `decompress`-кэша**: дёргать `globe-land.json` на каждый жест
  нельзя; сетка декодируется один раз (`globeMesh`) и переиспользуется.
- **Забыть `const basemapEl = $("basemap")`** — `loadGlobeLand().catch`
  печатает только `console.warn`, страница остаётся без ошибок и рисует
  океан без суши; `check_map` ловит по `#basemap[data-painted]`. Не глотать
  такие ошибки, объявлять элемент до загрузчика.
- **Считать гексы в `Path2D` без bbox-отсечения** — на городском зуме
  координаты далеких ячеек улетают в сотни тысяч пикселей; отсекать до
  `moveTo`.
- **Запускать `bunx astro build` параллельно с `python3 -m unittest discover
  tests`** — тесты читают `docs/` на середине пересборки и дают десятки
  ложных падений `test_page_weight` / i18n; строить и тестировать
  последовательно.
- **Запускать `python3 -m http.server` из корня репо для render_gate** — при
  `base: "/vacancy-map"` страница без симлинка `/vacancy-map → docs` отдаёт
  404 на ассеты. Использовать временный корень с симлинком.
- **`bun run build` в чужой рабочей копии для map-only правки** — prebuild
  запускает `vacancy-notes --prune`, `neo4j-mini`, `export-map-links`,
  `spatial_links.py` и может переписать данные; `bunx astro build` пишет те же
  `docs/` и `.build-from`, не трогая данные.
- **Ожидать ноль падений в `unittest discover`** — в этом репозитории есть
  унаследованные падения (`descriptions`, `cover`, `company industry`,
  `slices-honesty`); сравнивать дельту с базой, а не чинить чужое молча.

## The check this stands on

В этой сессии после замены подложки:

```text
bun run check                                  → 0 errors, 4 inherited hints
bunx astro build                               → 1431 страница, build-stamp 759 файлов
python3 scripts/check_map.py                   → 23/23: глобус, вид России, колесо,
                                                 двойной клик, вращение, пинч, город (zoom 527),
                                                 марки, гекс-сетка, поиск, 0 pageerror
python3 -m unittest tests.test_page_weight     → 5/5 OK (бюджет 140 КБ)
bun test tests                                 → 474 pass / 5 inherited fail (slices-honesty)
python3 -m unittest discover tests             → 229 теста / 5 inherited fail (не карта)
render_gate.py --expect circle --min 13        → pass, 227 circle, data-rendered='1'
```

Failure pattern this addresses: при замене 2D-подложки на глобус ломаются
координаты всех DOM-марок (`screenOf`), `check_map` читает несуществующий
CSS-трансформ `#basemap`, а марки и рёбра на обратной стороне шара рисуются
сквозь планету; промежуточный сбой загрузки гекс-сетки виден только по
`#basemap[data-painted]`.

## Output format

Отчёт в чат: что заменено (файлы), метрика/геометрия (ячеек суши, Россия),
результаты `check_map`, `test_page_weight`, `render_gate`, `bun run check`,
скриншоты 1440/390 × themes; отдельной строкой — какие падения унаследованы.
Правки — в перечисленных файлах, без пуша и без чужих файлов.

## Anti-patterns

- ❌ Переписывать `#cities` / `#points` на canvas ради «чистого» 3D — потеря
  контракта, клавиатуры, подсказок и 23 проверок `check_map`.
- ❌ Пускать глобус в критический путь или поднимать бюджет `140 КБ`.
- ❌ Забывать `depth`-фильтр у точек/подписей/рёбер — марки с обратной
  стороны шара видны сквозь планету.
- ❌ Делать `zoom` в старых единицах Меркатора: стартовый кадр и
  `CITY_ZOOM = 3.4` разъедутся; пересчитать порог в 1.35.
- ❌ Глотать `console.warn` загрузчика сетки и не проверять
  `#basemap[data-painted]`.
- ❌ Считать расстояния/зум города по широте/долготе без `cos(lat)` — Москва
  получает неверный кадр.
- ❌ Запускать сборку и тесты по `docs/` одновременно.

## Related skills

- @globe-storymap — канон ортографического глобуса, гексов и жестов на
  Canvas 2D; это общий одиночный артефакт, а здесь интеграция в Astro-проект
  с SVG-контрактом марок.
- @vacancy-map-first-frame — бюджет байтов и порядок загрузки главной;
  здешняя правка обязана пройти его `test_page_weight.py`.
- @vacancy-map-section-change — статичные SSR-разделы карты и их тесты; здесь
  меняется слой подложки и жесты, не разделы.

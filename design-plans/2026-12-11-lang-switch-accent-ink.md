# Активная плашка языка берёт чернила темы, а не белый

Written against: `a24c61204` (main, 2026-12-11)

## Evidence chain

- Surface: `src/components/SiteSidebar.astro:107‑139` — `.lang-switch`, активный язык рендерится
  как `<span class="lang-switch-link is-active">`; панель выводят все страницы через
  `Base.astro:215`, включая карту.
- Problem: `src/styles/shell.css:244‑247` —
  `color: var(--text-on-accent, #fff); background: var(--text-accent);`.
  `--text-on-accent` не объявлен нигде (`rg -n "text-on-accent" src/` → ровно эта строка), поэтому
  всегда работает фолбэк `#fff`. На тёмной теме это `#fff` на `#61afef` = 2.36:1, на cyberpunk
  `#fff` на `#82aaff` = 2.30:1.
- Design evidence: `--accent-ink` объявлен по темам именно как чернила для заливки акцентом
  (`tokens.css:47` dark `#23272e`, `:232` light `#ffffff`, `:300` cyberpunk `#222436`), и все
  остальные плашки на акценте читают его: `.skip-link` (`chrome.css:20‑21`) и `.badge`
  (`app.css:1467‑1468`). `tokens.css:33‑36` фиксирует порог 4.5:1, который приложение держит
  («under the 4.5 floor this app binds»). Та же пара значений даёт у этих плашек 6.34:1 на
  тёмной теме и 6.66:1 на светлой и cyberpunk.
- Owner: `src/styles/shell.css`.
- Scope and affected surfaces: панель меню на всех страницах, обе локали, все три темы.
- Uncertainty: none — значение токена и фолбэк проверяемы статически, контраст считается из тех же
  hex-значений.

## Design decision

Активная плашка читает `--accent-ink` вместо жёсткого `#fff`. Токен уже описан как единственный
источник чернил для заливки акцентом и перекрашивается вместе с землёй темы; белый фолбэк не
участвует ни в одной другой плашке и на двух тёмных землях даёт самый низкий контраст в
приложении. Правка убирает не «неудачный оттенок», а второго владельца цвета — после неё цвет
текста на акценте задаётся одним токеном во всех местах.

## Reuse

- `--accent-ink` (`src/styles/tokens.css:47`, `232`, `300`) — существующий токен, новый не нужен.
- Exemplar: `.skip-link` (`src/styles/chrome.css:13‑26`) — та же конструкция «маленькая плашка на
  заливке акцентом», где чернила берутся из токена.

## Changes

1. `src/styles/shell.css:244‑247`
   - Change: `color: var(--text-on-accent, #fff);` → `color: var(--accent-ink);`. Селектор
     `.lang-switch-link.is-active` и `background: var(--text-accent);` не меняются.
   - Preserve: заливку акцентом; неактивные ссылки переключателя (`:hover` →
     `--text-normal` / `--interactive-hover`, `shell.css:239‑242`); порядок правил — `.is-active`
     остаётся последним, чтобы hover не перебивал чернила активной плашки; размеры и
     `border-radius` сегмента.
   - Verify: `rg -n "text-on-accent" src/` → пусто; вычисленный `color` у `.lang-switch-link.is-active`
     равен значению `--accent-ink` текущей темы (`rgb(35, 39, 46)` в dark, `rgb(255, 255, 255)` в
     light, `rgb(34, 36, 54)` в cyberpunk).

## Scope

- Inherit: все страницы — панель рендерит `Base.astro`, страница её не выбирает.
- Verify: обе локали (активен `RU` и активен `EN`), три темы, состояние после переключения темы
  без перезагрузки (`theme.ts` пишет `data-theme` на `<html>`).
- Exclude: `.side-nav a[aria-current="page"]` — другой приём: там заливка `--interactive-hover`, а не
  акцент (`shell.css:196‑200`); `.chip[aria-pressed="true"]` и `.layers button[aria-pressed="true"]`
  — их заливка `--data-cool`, и они уже читают `--accent-ink`. Не вводить `--text-on-accent` в
  `tokens.css` «чтобы фолбэк стал токеном»: это сохранило бы второго владельца.

## Validation

- Product: открыть меню, посмотреть на активный язык в каждой теме — плашка читается, при
  переключении темы чернила меняются вместе с землёй, не остаются белыми.
- Interface: dark / light / cyberpunk; активен `RU` и активен `EN`; узкий (390 px) и широкий
  экран; фокус с клавиатуры на соседней ссылке переключателя.
- System: `rg -n "text-on-accent" src/` → пусто; все надписи на заливке акцентом читают
  `--accent-ink` (`.skip-link`, `.badge`, `.lang-switch-link.is-active`); третьего способа задать
  чернила на акценте не появилось.
- Repository: `bun run check` → 0 ошибок; `bun test tests` → все зелёные (в частности
  `tests/test_i18n.py`, который читает блок `.lang-switch` в собранных страницах);
  `python3 -m unittest discover tests` → OK; `bun run build` → 1635 страниц, `docs/` пересобран
  (новое имя хешированного CSS и ссылка на него в каждой странице — ожидаемо).

## Stop conditions

- Остановись, если найдётся правило, перебивающее цвет `.is-active` (другой `color` на
  `.lang-switch` или на `[data-theme]`-потомке панели) — тогда правится оно, а не эта строка.
- Остановись, если `--accent-ink` в какой-то теме окажется равен земле (проверка: контраст пары
  «акцент / accent-ink» ≥ 4.5:1 в каждой теме; сейчас 6.34 / 6.66 / 6.66).

## Design documentation

- After acceptance and validation: none. Роль `--accent-ink` уже описана в `tokens.css`; правка
  убирает единственное место, которое её не соблюдало.

# AGENTS.md

## Публикация

- Репозиторий **приватный**, GitHub Pages намеренно **выключен**. Пока проект не станет
  публичным, не включать Pages, не публиковать `docs/` и не добавлять deploy-воркфлоу —
  даже если задача звучит как «сделай, чтобы было видно».
- `docs/` — собранный сайт в репозитории. Его обновляют `bun run build` и `scripts/daily.py`;
  коммит `docs/` — это не публикация.
- Публикация — только по явному решению владельца и только в таком порядке: сначала проект
  становится публичным, потом включается Pages (`main`, папка `/docs`).
- `git push` — только по явной просьбе. Push в приватный репозиторий не делает сайт живым.

## Что нельзя ломать

- `state`, фильтры, список, шортлист, сравнение и URL-состояние в `src/scripts/map.ts` —
  переносится только отрисовка и жесты.
- Контракт разметки карты (`#map`, `#hex`, `#cities`, `#points`, `#rings`, `#labels`,
  `#focus-ring`, `#legend`, `#layer-note`, `#live`) — менять только вместе с планом.
- Числа снимка в прозе страниц, `jsonLd` в `<Base>`, ручная правка блока цифр README —
  их ловят `tests/test_claims_freshness.py`, `tests/test_schema.py`, `tests/test_readme_stats.py`.
- Блок `<!-- description:start -->…<!-- description:end -->` в теле заметки — машинный:
  его пишет `scripts/vacancy-notes.ts` из `data/descriptions/<снимок>.json`, а `notes:check`
  сверяет. Правка текста объявления руками = переписанное объявление работодателя.
  Ежедневный цикл описания не перекачивает: полный краул — только явно (`data/crawl/`).

## Проверки

```bash
bun test tests                      # JS
python3 -m unittest discover tests  # Python
bun run check                       # astro check
bun run build                       # 794 страницы, пишет docs/
```

Гейт собранной страницы живёт вне репозитория:
`uv run python ~/.config/opencode/skills/d3-scripts/scripts/render_gate.py`.

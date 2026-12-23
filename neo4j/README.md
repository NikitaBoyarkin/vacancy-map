# Neo4j: граф и мини-графы vacancy-map

Спеки и плоские источники по контракту навыка `neo4j-python-graph-build`
(драйвер `neo4j` 5.28.8; `"$rows"`-параметры, `MERGE` по бизнес-ключу,
уникальные ограничения до загрузки, без `DETACH DELETE`).

## Источники

| Спек | Источник | Что моделирует |
|---|---|---|
| `graph-spec.json` | `graphify-out/graph.json` | Код-граф проекта: `:CodeNode`, `:Hyperedge`, 14 типов связей + `:HAS_MEMBER` |
| `mini-graph-spec.json` | `src/content/vacancies/*.md` (снимок `2026-12-18`) | Граф рынка и мини-графы: `:Vacancy`, `:Role`, `:City`, `:Company`, связи `:HAS_ROLE`, `:IN_CITY`, `:AT_COMPANY`, `:SIMILAR_TO`, `:RELATED_TO` |

`prepare_sources.py` пересобирает `sources/*.json` и оба спека из источников
без сети и без кредов; `scripts/export-related.ts` экспортирует `related_to.json`
ровно из `src/lib/related.ts`. `:SIMILAR_TO` повторяет `pickNeighbours` из
`src/lib/mini-graph.ts` (проходы `city` → `role` → `company`, лимит 4, без
самостоя и дублей).

## Проекции мини-графов (один граф, четыре среза)

| Мини-граф в сайте | Проекция в Neo4j |
|---|---|
| `src/lib/mini-graph.ts` (панель карты) | `(v:Vacancy {id:$id})-[:HAS_ROLE\|IN_CITY\|AT_COMPANY]->(хаб)`, плюс до 4 `(v)-[:SIMILAR_TO {rank<4}]->(сосед)`; клиент грузит `assets/neo4j-mini.json`, показывает бейдж `Neo4j` |
| `src/lib/company-graph.ts` (страница компании) | `(c:Company {name:$name})<-[:AT_COMPANY]-(v:Vacancy)-[:HAS_ROLE]->(r:Role)`; подпись `Neo4j … :AT_COMPANY` |
| `src/lib/related-graph.ts` (похожие вакансии) | `(v:Vacancy {id:$id})-[:RELATED_TO]->(b:Vacancy)` с `reason`/`rank` (инварианты `related.ts`), подпись `Neo4j … :RELATED_TO` |
| `/graph/` (`src/lib/vacancy-graph.ts`) | все четыре метки и связи `HAS_ROLE`, `IN_CITY`, `AT_COMPANY`, `SIMILAR_TO` + подпись источника в bento-легенде |

Три вакансии с пустой компанией не получают `:AT_COMPANY` (в `at_company.json`
их нет): пустая строка не является работодателем, как и в `mini-graph.ts`.
Для «Без компании» страница компании по-прежнему берёт список из снимка.

## Команды

```bash
# 1. Пересобрать источники и спеки
uv run --with pyyaml python neo4j/prepare_sources.py

# 2. Dry-run (без БД)
uv run --with "neo4j==5.28.8" python \
  "$VAULT/.claude/skills/neo4j-python-graph-build/scripts/build_graph.py" \
  --spec neo4j/graph-spec.json
uv run --with "neo4j==5.28.8" python \
  "$VAULT/.claude/skills/neo4j-python-graph-build/scripts/build_graph.py" \
  --spec neo4j/mini-graph-spec.json

# 3. Загрузка (только при поднятом Neo4j, креды из env)
export NEO4J_URI=bolt://localhost:7687 NEO4J_USERNAME=neo4j NEO4J_PASSWORD=...
uv run --with "neo4j==5.28.8" python \
  "$VAULT/.claude/skills/neo4j-python-graph-build/scripts/build_graph.py" \
  --spec neo4j/graph-spec.json --apply --batch-size 1000 --verify-idempotent
uv run --with "neo4j==5.28.8" python \
  "$VAULT/.claude/skills/neo4j-python-graph-build/scripts/build_graph.py" \
  --spec neo4j/mini-graph-spec.json --apply --batch-size 1000 --verify-idempotent
```

`$VAULT` — путь к `/Users/nikitaboarkin/Desktop/00 obsidian/obsidian`.
Пароль не писать в репо, спеки и заметки.

## Состояние (2026-12-23)

`Verified idempotent` на `Neo4j Kernel 5.26.35` (локальный контейнер
`neo4j-vacancy-map`, `bolt://localhost:7687`, `NEO4J_AUTH=none`): оба спека
загружены с `--apply --verify-idempotent`, счётчики `AFTER == REPEAT` по всем
меткам и типам связей. Итого `1976` узлов, `10173` связи (включая `3942`
`:RELATED_TO`), `6` UNIQUENESS-ограничений
(`uniq_CodeNode_id`, `uniq_Hyperedge_id`, `uniq_Vacancy_id`, `uniq_Role_name`,
`uniq_City_name`, `uniq_Company_name`).

## Подключение к `/graph/`

`src/lib/neo4j-graph.ts` (`neo4j-driver@5.28.3`) читает Neo4j **на сборке**:

- вкладка «Вакансии»: латеральные рёбра — уникальные пары `:SIMILAR_TO`
  из Neo4j (вес по причине `city`/`role`/`company`), вместо статистического
  `buildSiblingLinks`;
- вкладка «Рынок»: сигнальные рёбра «компания/город → роль/город» — агрегаты
  `HAS_ROLE` / `IN_CITY` / `AT_COMPANY` из Neo4j;
- в легенде bento-карточек этих двух графов печатается подпись
  «Связи из Neo4j 5.26.35: 2485 пар :SIMILAR_TO…»;
- узлы по-прежнему берутся из коллекции вакансий: каждый узел обязан иметь
  страницу, а связи без известного узла отбрасываются.

Без `NEO4J_URI` (CI / GitHub Pages) адаптеры возвращают `null`, `prebuild`
удаляет старый `public/assets/neo4j-mini.json`, и все графы собираются
статическим билдером — никаких подписей и файлов из прошлой БД. Пересборка
с Neo4j:

```bash
bun run scripts/export-related.ts   # при обновлении снимка / related.ts
NEO4J_URI=bolt://localhost:7687 NEO4J_USERNAME=neo4j NEO4J_PASSWORD= bun run build
```

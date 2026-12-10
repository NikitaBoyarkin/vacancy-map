/**
 * Рабочая нагрузка `/eda/`: `buildView` пересчитывает все панели на каждое
 * движение фильтра — это единственный тяжёлый вызов страницы.
 *
 *   node rust/bench/eda-bench.ts [repeats]     # из корня репозитория
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { orderOf } from "../../src/lib/search-order.ts";
import {
  renderCities,
  renderCompanies,
  renderCoverage,
  renderCuts,
  renderEmptyNotice,
  renderExperienceChart,
  renderExperienceNote,
  renderFilterCount,
  renderGroupsNote,
  renderGroupsTable,
  renderKpi,
  renderRoleFormatTable,
  renderSalaryChart,
  renderSkillsLead,
  renderSkillsMatrix,
  renderSkillsTop,
} from "../../src/lib/eda-render.ts";
import {
  EMPTY_FILTERS,
  buildView,
  parseRows,
  type EdaState,
  type RawPayload,
  type Ranker,
  type SkillsCache,
} from "../../src/lib/eda-model.ts";

const payload: RawPayload = JSON.parse(readFileSync("public/assets/vacancies.json", "utf8"));
const rows = parseRows(payload);
const skills = JSON.parse(readFileSync("public/assets/skills.json", "utf8")).skills as SkillsCache;
const labels = { roles: payload.roles, experience: payload.experience };
const ctx: { lang: "ru"; roles: typeof payload.roles; experience: typeof payload.experience; skills: SkillsCache | null; ranker?: Ranker } = {
  lang: "ru",
  roles: payload.roles,
  experience: payload.experience,
  skills,
};

// `--engine` считает запрос тем же движком, что и браузер: индекс один раз.
if (process.argv.includes("--engine")) {
  const require = createRequire(`${process.cwd()}/rust/search-rs/`);
  const { SearchEngine } = require("./pkg/search_rs.js") as {
    SearchEngine: new (rowsJson: string) => { run(query: string, allowed?: Uint8Array): string };
  };
  const engine = new SearchEngine(
    JSON.stringify(
      rows.map((row) => [
        row.name,
        row.company,
        row.city,
        [labels.roles[row.role] ?? "", labels.experience[row.exp] ?? "", row.format],
      ]),
    ),
  );
  const adapter = {
    run: (query: string, allowed?: Uint8Array) =>
      JSON.parse(engine.run(query, allowed)) as { order: number[]; tokens: string[] },
  };
  ctx.ranker = (allRows, keep, query) =>
    orderOf(adapter, allRows.length, (index) => keep(allRows[index], index), query).order.map(
      (index) => allRows[index],
    );
}

/** Состояния, которые пользователь реально щёлкает: срез роли, формата, города и запрос. */
const STATES: EdaState[] = [
  { ...defaultState(), filters: { ...EMPTY_FILTERS } },
  { ...defaultState(), filters: { ...EMPTY_FILTERS, roles: [0, 1] } },
  { ...defaultState(), filters: { ...EMPTY_FILTERS, formats: ["удалённо"] } },
  { ...defaultState(), filters: { ...EMPTY_FILTERS, city: "Москва" } },
  { ...defaultState(), filters: { ...EMPTY_FILTERS, query: "аналитик" } },
  { ...defaultState(), axis: "city", sort: "n" },
  { ...defaultState(), axis: "company", sort: "median-desc" },
];

function defaultState(): EdaState {
  return {
    filters: { ...EMPTY_FILTERS },
    axis: "role",
    sort: "n",
  };
}

const repeats = Number(process.argv[2] ?? 1);
const perState = STATES.map(() => 0);
let sink = 0;
const start = performance.now();
for (let round = 0; round < repeats; round++) {
  for (const [stateIndex, state] of STATES.entries()) {
    const stateStart = performance.now();
    const view = buildView(rows, state, ctx);
    // Ровно то, что `draw()` кладёт в контейнеры: строки HTML, без DOM.
    const parts = [
      renderKpi("ru", view),
      renderSalaryChart("ru", view),
      renderCoverage("ru", view),
      renderGroupsTable("ru", view),
      renderGroupsNote("ru", view),
      renderExperienceChart("ru", view),
      renderExperienceNote("ru", view),
      renderCuts("ru", view),
      renderRoleFormatTable("ru", view),
      renderCompanies("ru", view),
      renderCities("ru", view),
      renderSkillsLead("ru", view),
      renderSkillsTop("ru", view),
      renderSkillsMatrix("ru", view),
      renderFilterCount("ru", view),
      renderEmptyNotice("ru", view),
    ];
    for (const part of parts) sink += part.length;
    sink += view.groups.length;
    perState[stateIndex] += performance.now() - stateStart;
  }
}
const ms = performance.now() - start;
console.log(
  `rows=${rows.length} states=${STATES.length} repeats=${repeats} sink=${sink} ` +
    `${(ms / (STATES.length * repeats)).toFixed(2)} ms/view`,
);
const label = (state: EdaState) =>
  JSON.stringify({
    roles: state.filters.roles,
    formats: state.filters.formats,
    city: state.filters.city,
    query: state.filters.query,
    axis: state.axis,
  });
for (const [index, state] of STATES.entries()) {
  console.log(`  ${(perState[index] / repeats).toFixed(2).padStart(7)} ms  ${label(state)}`);
}

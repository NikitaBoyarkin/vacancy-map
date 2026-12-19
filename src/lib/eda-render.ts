/**
 * HTML панелей `/eda/`. Один рендер на две среды: страница кладёт его в HTML
 * на сборке, `src/scripts/eda.ts` — в контейнеры при смене фильтра.
 *
 * Поэтому здесь только строки и никакого DOM: иначе серверный и клиентский
 * вид пришлось бы писать дважды, и «до клика» страница показывала бы одно,
 * а «после клика» — другое.
 *
 * Язык приходит первым аргументом, а не читается из адреса: функция не знает,
 * где её вызвали, и одна и та же панель собирается дважды — для `/eda/` и для
 * `/en/eda/`. Из языка выводится всё, что видит читатель: подписи из
 * `src/i18n/dict/eda.ts`, формы слов (`plural` + `dict/units.ts`), формат чисел
 * и денег (`fmtNumber`/`fmtMoney`) и адрес ссылки на карту (`href`). Пороги
 * (`MIN_CELL`, `MIN_MEDIAN`) приезжают в текст переменными, чтобы словарь не
 * разошёлся с моделью.
 *
 * Имена классов совпадают с `src/styles/eda.css`.
 */

import type { Lang } from "../i18n/lang";
import { href } from "../i18n/lang";
import { fmtMoney, fmtNumber } from "../i18n/format";
import { binder, plural } from "../i18n/t";
import { eda } from "../i18n/dict/eda";
import { units } from "../i18n/dict/units";
import { cityLabel, roleLabel, workplaceLabel } from "../i18n/vocabulary";
import {
  AXIS_KEYS,
  MIN_CELL,
  MIN_MEDIAN,
  type CompanyRow,
  type CutRow,
  type EdaView,
  type GroupRow,
} from "./eda-model";

/** Целое с разделителем разрядов: `148 312` / `148,312`. */
export function fmtInt(lang: Lang, value: number): string {
  return fmtNumber(lang, value);
}

/** Деньги; `null` — прочерк, а не «0 ₽». */
export function money(lang: Lang, value: number | null | undefined): string {
  return fmtMoney(lang, value);
}

/** Доля в процентах: `25,9%` / `25.9%`. */
export function fmtShare(lang: Lang, value: number): string {
  const text = String(value);
  return `${lang === "en" ? text : text.replace(".", ",")}%`;
}

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Названия компаний и навыков приходят из данных: без экранирования это XSS. */
export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? character);
}

/** Подпись группировки: «по роли», «by role» — в нижнем регистре. */
export function axisLabel(lang: Lang, view: EdaView): string {
  return binder(lang, eda)(AXIS_KEYS[view.state.axis]).toLowerCase();
}

/* ------------------------------------------------------------------ */
/* сводка и распределение                                              */
/* ------------------------------------------------------------------ */

export function renderKpi(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const { total, salary } = view;
  const iqr =
    salary.p25 !== null && salary.p75 !== null
      ? `${money(lang, salary.p25)} — ${money(lang, salary.p75)}`
      : "—";
  return [
    `<div class="card-cell"><b>${fmtInt(lang, total)}</b><span>${plural(lang, total, units, "unit.vacancies")}</span></div>`,
    `<div class="card-cell"><b>${money(lang, salary.p50)}</b><span>${t("kpi.median")}</span></div>`,
    `<div class="card-cell card-cell--range"><b>${iqr}</b><span>${t("kpi.iqr")}</span></div>`,
    `<div class="card-cell"><b>${fmtInt(lang, salary.n)}</b><span>${t("kpi.withRange")}</span></div>`,
  ].join("");
}

const DOMAIN_MIN = 50_000;
const DOMAIN_MAX = 500_000;

/** Место значения на шкале 50–500 тыс. — для полос срезов. */
function place(value: number): number {
  return Math.max(0, Math.min(100, ((value - DOMAIN_MIN) / (DOMAIN_MAX - DOMAIN_MIN)) * 100));
}

export function renderSalaryChart(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const bins = view.histogram;
  const max = Math.max(...bins.map((bin) => bin[2]), 1);
  const barWidth = bins.length ? 720 / bins.length : 0;
  const bars = bins
    .map((bin, index) => {
      const height = (bin[2] / max) * 180;
      const label = bin[1]
        ? t("chart.salary.binRange", {
            from: fmtInt(lang, bin[0]),
            to: fmtInt(lang, bin[1]),
            n: bin[2],
          })
        : t("chart.salary.binTop", { from: fmtInt(lang, bin[0]), n: bin[2] });
      return (
        `<g><title>${label}</title>` +
        `<rect class="bar" x="${(index * barWidth + 1).toFixed(2)}" y="${(200 - height).toFixed(2)}" ` +
        `width="${(barWidth - 2).toFixed(2)}" height="${height.toFixed(2)}" rx="2"></rect></g>`
      );
    })
    .join("");

  const rules = [
    { value: view.salary.p25, label: "p25" },
    { value: view.salary.p50, label: "p50" },
    { value: view.salary.p75, label: "p75" },
  ]
    .filter((rule): rule is { value: number; label: string } => rule.value !== null)
    .map((rule) => {
      const x = (Math.min(rule.value, DOMAIN_MAX) / DOMAIN_MAX) * 720;
      // Подпись стоит справа от линии, а не поверх неё: p25/p50/p75 идут
      // близко и при `anchor="middle"` наезжали друг на друга.
      const right = x > 690;
      const labelX = right ? x - 5 : x + 5;
      // Совпавшие квартили (p25 = p50) получают разные `y`, иначе метки
      // рисуются одна поверх другой.
      const y = rule.label === "p50" ? 12 : 26;
      return (
        `<g><line class="rule" x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="200"></line>` +
        `<text class="rule-label" x="${labelX.toFixed(1)}" y="${y}" ` +
        `text-anchor="${right ? "end" : "start"}">${rule.label}</text></g>`
      );
    })
    .join("");

  const ticks = [0, 100_000, 200_000, 300_000, 400_000, 500_000]
    .map(
      (tick) =>
        `<text class="tick" x="${((tick / DOMAIN_MAX) * 720).toFixed(1)}" y="218" text-anchor="middle">` +
        `${tick ? `${fmtNumber(lang, tick / 1000)}${t("chart.thousands")}` : "0"}</text>`,
    )
    .join("");

  const caption = [
    `p10 — ${money(lang, view.salary.p10)}`,
    `p25 — ${money(lang, view.salary.p25)}`,
    `p50 — ${money(lang, view.salary.p50)}`,
    `p75 — ${money(lang, view.salary.p75)}`,
    `p90 — ${money(lang, view.salary.p90)}`,
  ].join(" · ");

  if (!view.salary.n) {
    return `<p class="eda-note">${t("chart.salary.empty")}</p>`;
  }

  const aria = t("chart.salary.aria", {
    n: fmtInt(lang, view.salary.n),
    ranges: plural(lang, view.salary.n, units, "unit.salaryRanges"),
  });

  return (
    `<figure class="eda-hist"><svg data-chart="salary" viewBox="0 0 720 240" role="img" ` +
    `aria-label="${aria}">` +
    `<line class="axis" x1="0" y1="200" x2="720" y2="200"></line>${bars}${rules}${ticks}</svg>` +
    `<figcaption>${caption}</figcaption></figure>`
  );
}

export function renderCoverage(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const { coverage } = view;
  const width = Number.isFinite(coverage.share) ? ((coverage.share / 100) * 720).toFixed(1) : "0";
  const lead = `<p>${t("coverage.lead", {
    withFork: fmtInt(lang, coverage.withFork),
    total: fmtInt(lang, coverage.total),
    share: fmtShare(lang, coverage.share),
  })}</p>`;
  if (!coverage.total) {
    return `${lead}<p class="eda-note">${t("coverage.empty")}</p>`;
  }
  const figure =
    `<figure class="eda-coverage"><svg data-chart="coverage" viewBox="0 0 720 56" role="img" ` +
    `aria-label="${t("coverage.aria", { share: fmtShare(lang, coverage.share) })}">` +
    `<rect class="cov-rest" x="0" y="0" width="720" height="28" rx="4"></rect>` +
    `<rect class="cov-fork" x="0" y="0" width="${width}" height="28" rx="4"></rect>` +
    `<text class="cov-in" x="0" y="46">${t("coverage.with", { share: fmtShare(lang, coverage.share) })}</text>` +
    `<text class="cov-out" x="720" y="46" text-anchor="end">${t("coverage.without", {
      share: fmtShare(lang, Math.max(0, Math.round((100 - coverage.share) * 10) / 10)),
    })}</text></svg>` +
    `<figcaption>${t("coverage.caption", {
      withFork: fmtInt(lang, coverage.withFork),
      without: fmtInt(lang, coverage.total - coverage.withFork),
    })}</figcaption></figure>`;
  const atCeiling = coverage.atCeiling;
  const note =
    `<p class="eda-note">${t("coverage.note", {
      ceiling: money(lang, coverage.ceiling),
      max: money(lang, coverage.actualMax),
      at: atCeiling,
      forks: coverage.withFork,
    })} ` +
    (coverage.medianIsLowerBound ? t("coverage.note.lower") : t("coverage.note.hint")) +
    `</p>`;
  return `${lead}${figure}${note}`;
}

export function renderExperienceChart(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const points = view.expCurve.points;
  const max = Math.max(...points.map((point) => point.median ?? 0), 1);
  const slot = 720 / Math.max(points.length, 1);
  const bars = points
    .map((point, index) => {
      const center = index * slot + slot / 2;
      const height = point.median !== null ? (point.median / max) * 150 : 0;
      const label =
        point.median !== null
          ? t("exp.tip.median", {
              label: point.label,
              money: money(lang, point.median),
              n: point.n,
            })
          : t("exp.tip.empty", { label: point.label, n: point.n });
      const bar =
        point.median !== null
          ? `<rect class="bar" x="${(center - 45).toFixed(1)}" y="${(200 - height).toFixed(1)}" ` +
            `width="90" height="${height.toFixed(1)}" rx="3"></rect>`
          : `<text class="val" x="${center.toFixed(1)}" y="190" text-anchor="middle">${t("exp.lowData")}</text>`;
      return (
        `<g><title>${label}</title>${bar}` +
        `<text class="val" x="${center.toFixed(1)}" y="${(200 - height - 8).toFixed(1)}" text-anchor="middle">` +
        `${point.median !== null ? money(lang, point.median) : ""}</text>` +
        `<text class="lbl" x="${center.toFixed(1)}" y="224" text-anchor="middle">${esc(point.label)}</text>` +
        `<text class="n" x="${center.toFixed(1)}" y="240" text-anchor="middle">n = ${point.n}</text></g>`
      );
    })
    .join("");
  return (
    `<figure class="eda-curve"><svg data-chart="exp" viewBox="0 0 720 260" role="img" ` +
    `aria-label="${t("exp.aria")}">` +
    `<line class="axis" x1="0" y1="200" x2="720" y2="200"></line>${bars}</svg></figure>`
  );
}

export function renderExperienceNote(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const capped = view.expCurve.points
    .filter((point) => point.lowerBound)
    .map((point) => point.label);
  const correlation =
    view.expCurve.r !== null
      ? t("exp.note.correlation", { r: view.expCurve.r.toFixed(2) })
      : t("exp.note.noCorrelation");
  const ceiling = capped.length
    ? ` ${t("exp.note.ceiling", { labels: capped.join(", ") })}`
    : "";
  const warnings = view.expWarnings.length
    ? `<p class="eda-note">${view.expWarnings
        .map((row) =>
          t("exp.note.warning", {
            label: esc(row.label),
            topForks: row.topForks,
            forks: row.forks,
            top: esc(row.top),
            median: money(lang, row.medianWithout),
            n: row.withoutForks,
          }),
        )
        .join(" ")} ${t("exp.note.warningTail")}</p>`
    : "";
  return `<p class="eda-note">${correlation}${ceiling}</p>${warnings}`;
}

/* ------------------------------------------------------------------ */
/* срез по группам                                                     */
/* ------------------------------------------------------------------ */

function groupCellMoney(lang: Lang, value: number | null): string {
  return value === null ? "—" : money(lang, value);
}

export function renderGroupsTable(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  if (!view.groups.length) {
    const jobs = plural(lang, MIN_CELL, units, "unit.vacancies");
    return `<p class="eda-note">${t("groups.empty", { min: MIN_CELL, jobs })}</p>`;
  }
  const rows = view.groups
    .map((row: GroupRow) => {
      const topShare = row.concentration
        ? row.forks
          ? `<span class="eda-share-bar" aria-hidden="true"><i class="${
              row.warning ? "is-warn" : ""
            }" style="width:${Math.min(100, row.topShare)}%"></i></span>${fmtShare(lang, row.topShare)}`
          : "—"
        : "—";
      return (
        `<tr>` +
        `<td data-v="${esc(row.label)}">${esc(row.label)}</td>` +
        `<td data-v="${row.n}">${row.n}</td>` +
        `<td data-v="${row.withSalary}">${row.withSalary}</td>` +
        `<td data-v="${row.cover}">${fmtShare(lang, row.cover)}</td>` +
        `<td data-v="${row.p25 ?? ""}">${groupCellMoney(lang, row.p25)}</td>` +
        `<td data-v="${row.p50 ?? ""}"><b>${groupCellMoney(lang, row.p50)}</b></td>` +
        `<td data-v="${row.p75 ?? ""}">${groupCellMoney(lang, row.p75)}</td>` +
        `<td data-v="${esc(row.top)}" title="${esc(row.top)}">` +
        `<span class="eda-top-employer">${row.concentration && row.top ? esc(row.top) : "—"}</span></td>` +
        `<td data-v="${row.concentration ? row.topShare : ""}" class="eda-share">${topShare}</td>` +
        `<td data-v="${row.medianWithout ?? ""}">${groupCellMoney(lang, row.medianWithout)}</td>` +
        `</tr>`
      );
    })
    .join("");

  return (
    `<div class="table-scroll"><table aria-label="${t("groups.aria")}">` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("groups.col.group")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.n")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.with")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.cover")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.p25")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.median")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.p75")}</button></th>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("groups.col.top")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.topShare")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("groups.col.without")}</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

export function renderGroupsNote(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const company = view.state.axis === "company";
  const warn = view.groups.filter((row) => row.warning).map((row) => row.label);
  const gate = t("groups.note", {
    axis: axisLabel(lang, view),
    min: MIN_CELL,
    median: MIN_MEDIAN,
  });
  const warnText = company
    ? ` ${t("groups.note.company")}`
    : warn.length
      ? ` ${t("groups.note.warn", { labels: warn.map(esc).join("», «") })}`
      : ` ${t("groups.note.clear")}`;
  return `<p class="eda-note">${gate}${warnText}</p>`;
}

/* ------------------------------------------------------------------ */
/* срезы роли / опыта / формата                                        */
/* ------------------------------------------------------------------ */

function renderRangeRows(lang: Lang, rows: readonly CutRow[]): string {
  const t = binder(lang, eda);
  return rows
    .map((row) => {
      const track =
        row.p50 !== null
          ? `<div class="eda-track" aria-hidden="true">` +
            `<i style="left:${place(row.p25 ?? row.p50).toFixed(1)}%;width:${(
              place(row.p75 ?? row.p50) - place(row.p25 ?? row.p50)
            ).toFixed(1)}%"></i>` +
            `<b style="left:${place(row.p50).toFixed(1)}%"></b></div>`
          : `<div class="eda-track" aria-hidden="true"></div>`;
      return (
        `<div class="eda-range">` +
        `<span class="eda-range-label">${esc(row.label)}</span>` +
        track +
        `<span class="eda-range-value">${row.p50 !== null ? money(lang, row.p50) : t("exp.lowData")}</span>` +
        `<span class="eda-range-n">${t("cut.nOf", { withSalary: row.withSalary, n: row.n })}</span>` +
        `</div>`
      );
    })
    .join("");
}

export function renderCuts(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const cuts = [
    { title: t("cut.role"), rows: view.byRole },
    { title: t("cut.exp"), rows: view.byExp },
    { title: t("cut.format"), rows: view.byFormat },
  ];
  return cuts
    .map((cut) => {
      const body = cut.rows.length
        ? `<div class="eda-ranges">${renderRangeRows(lang, cut.rows)}</div>` +
          `<p class="eda-note">${t("cut.note", { min: MIN_CELL })}</p>`
        : `<p class="eda-note">${t("cut.empty", { min: MIN_CELL })}</p>`;
      return `<section><h2>${cut.title}</h2>${body}</section>`;
    })
    .join("");
}

/* ------------------------------------------------------------------ */
/* формат × роль, компании, города                                     */
/* ------------------------------------------------------------------ */

export function renderRoleFormatTable(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  if (!view.formatRole.length) {
    return `<p class="eda-note">${t("formatRole.empty", { min: MIN_CELL })}</p>`;
  }
  const rows = view.formatRole
    .map(
      (item) =>
        `<tr><td data-v="${esc(item.role)}">${esc(roleLabel(lang, item.role))}</td>` +
        `<td data-v="${esc(item.format)}">${esc(workplaceLabel(lang, item.format))}</td>` +
        `<td data-v="${item.n}">${item.n}</td></tr>`,
    )
    .join("");
  return (
    `<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("formatRole.col.role")}</button></th>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("formatRole.col.format")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("formatRole.col.n")}</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

function companyRow(lang: Lang, row: CompanyRow): string {
  return (
    `<tr><td data-v="${esc(row.name)}">${esc(row.name)}</td>` +
    `<td data-v="${row.n}">${row.n}</td>` +
    `<td data-v="${row.withSalary}">${row.withSalary}</td>` +
    `<td data-v="${row.median ?? ""}">${money(lang, row.median)}</td></tr>`
  );
}

export function renderCompanies(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const { companies } = view;
  const lead = `<p>${t("companies.lead", {
    share: fmtShare(lang, companies.top10Share),
    total: fmtInt(lang, companies.total),
  })}</p>`;
  if (!companies.top.length) {
    return `${lead}<p class="eda-note">${t("companies.empty")}</p>`;
  }
  const rows = companies.top.map((row) => companyRow(lang, row)).join("");
  return (
    `${lead}<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("companies.col.name")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("companies.col.n")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("companies.col.with")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("companies.col.median")}</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

export function renderCities(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  if (!view.cities.length) {
    return `<p class="eda-note">${t("cities.empty", { min: MIN_CELL })}</p>`;
  }
  // Ссылка ведёт на карту с городом в фильтре: `city` — значение снимка, а не
  // подпись, поэтому в адрес идёт `city.name`, а на экран — `cityLabel`.
  const map = href(lang, "");
  const rows = view.cities
    .map(
      (city) =>
        `<tr><td data-v="${esc(city.name)}"><a href="${map}?city=${encodeURIComponent(city.name)}">${esc(
          cityLabel(lang, city.name),
        )}</a></td>` +
        `<td data-v="${city.n}">${city.n}</td>` +
        `<td data-v="${city.withSalary}">${city.withSalary}</td>` +
        `<td data-v="${city.median ?? ""}">${money(lang, city.median)}</td></tr>`,
    )
    .join("");
  return (
    `<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("cities.col.city")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("cities.col.n")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("cities.col.with")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("cities.col.median")}</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

/* ------------------------------------------------------------------ */
/* навыки                                                              */
/* ------------------------------------------------------------------ */

export function renderSkillsLead(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const { skills } = view;
  if (!skills.available) {
    return `<p class="eda-note">${t("skills.empty")}</p>`;
  }
  return `<p>${t("skills.lead", {
    withSkills: fmtInt(lang, skills.withSkills),
    total: fmtInt(lang, skills.total),
  })}</p>`;
}

export function renderSkillsTop(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const { skills } = view;
  if (!skills.available) return `<p class="eda-note">${t("skills.top.empty")}</p>`;
  const rows = skills.top
    .map(
      (skill) =>
        `<tr><td data-v="${esc(skill.name)}">${esc(skill.name)}</td>` +
        `<td data-v="${skill.n}">${skill.n}</td>` +
        `<td data-v="${skill.share}" class="eda-share">` +
        `<span class="eda-share-bar" aria-hidden="true"><i style="width:${Math.min(100, skill.share)}%"></i></span>` +
        `${fmtShare(lang, skill.share)}</td></tr>`,
    )
    .join("");
  return (
    `<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">${t("skills.col.skill")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("skills.col.n")}</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">${t("skills.col.share")}</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

export function renderSkillsMatrix(lang: Lang, view: EdaView): string {
  const t = binder(lang, eda);
  const { skills } = view;
  if (!skills.available || !skills.matrix.length) {
    return `<p class="eda-note">${t("skills.matrix.empty", { min: MIN_CELL })}</p>`;
  }
  const peak = Math.max(
    1,
    ...skills.matrix.flatMap((row) => row.cells.map((cell) => cell.share)),
  );
  const head = skills.roles
    .map(
      (role) =>
        `<th scope="col" class="eda-matrix-role">${esc(roleLabel(lang, role))}` +
        `<span>n = ${skills.roleTotals[role] ?? 0}</span></th>`,
    )
    .join("");
  const body = skills.matrix
    .map((row) => {
      const cells = row.cells
        .map(
          (cell) =>
            `<td class="eda-cell" style="--v:${((cell.share / peak) * 100).toFixed(1)}%" data-v="${cell.share}">` +
            `${cell.n ? fmtShare(lang, cell.share) : "—"}</td>`,
        )
        .join("");
      return `<tr><th scope="row">${esc(row.name)}</th>${cells}</tr>`;
    })
    .join("");
  return (
    `<div class="table-scroll"><table class="eda-matrix" aria-label="${t("skills.matrix.aria")}">` +
    `<thead><tr><th scope="col">${t("skills.matrix.skill")}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`
  );
}

/* ------------------------------------------------------------------ */
/* состояния фильтра                                                   */
/* ------------------------------------------------------------------ */

/** Счётчик в панели фильтров: «182 из 729» / «182 of 729». */
export function renderFilterCount(lang: Lang, view: EdaView): string {
  return binder(lang, eda)("filters.count", {
    n: fmtInt(lang, view.total),
    total: fmtInt(lang, view.grandTotal),
  });
}

export function renderEmptyNotice(lang: Lang, view: EdaView): string {
  return view.total === 0 ? binder(lang, eda)("empty.notice") : "";
}

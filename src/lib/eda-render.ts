/**
 * HTML панелей `/eda/`. Один рендер на две среды: страница кладёт его в HTML
 * на сборке, `src/scripts/eda.ts` — в контейнеры при смене фильтра.
 *
 * Поэтому здесь только строки и никакого DOM: иначе серверный и клиентский
 * вид пришлось бы писать дважды, и «до клика» страница показывала бы одно,
 * а «после клика» — другое.
 *
 * Имена классов совпадают с `src/styles/eda.css`. Числа не форматируются
 * вручную: `Intl` с локалью ru-RU даёт те же пробелы и запятые, что Python.
 */

import {
  GROUP_AXES,
  MIN_CELL,
  MIN_MEDIAN,
  type CompanyRow,
  type CutRow,
  type EdaView,
  type GroupRow,
} from "./eda-model";

const nf = new Intl.NumberFormat("ru-RU");

/** Целое с разделителем разрядов: `148 312`. */
export function fmtInt(value: number): string {
  return nf.format(Math.round(value));
}

/** Деньги; `null` — прочерк, а не «0 ₽». */
export function money(value: number | null | undefined): string {
  return value == null ? "—" : `${nf.format(Math.round(value))}\u00a0₽`;
}

/** Доля в процентах с запятой: `25,9%`. */
export function fmtShare(value: number): string {
  return `${String(value).replace(".", ",")}%`;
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

/** Русская форма при числе: 1 вакансия, 2 вакансии, 704 вакансии. */
function plural(n: number, one: string, few: string, many: string): string {
  const tail = n % 100;
  if (tail >= 11 && tail <= 14) return many;
  const last = n % 10;
  if (last === 1) return one;
  return last >= 2 && last <= 4 ? few : many;
}

/** Подпись группировки: «по роли», «по опыту» — в нижнем регистре. */
export function axisLabel(view: EdaView): string {
  const axis = GROUP_AXES.find((row) => row.value === view.state.axis);
  return (axis?.label ?? "по роли").toLowerCase();
}

/* ------------------------------------------------------------------ */
/* сводка и распределение                                              */
/* ------------------------------------------------------------------ */

export function renderKpi(view: EdaView): string {
  const { total, salary } = view;
  const iqr =
    salary.p25 !== null && salary.p75 !== null
      ? `${money(salary.p25)} — ${money(salary.p75)}`
      : "—";
  return [
    `<div class="card-cell"><b>${fmtInt(total)}</b><span>${plural(total, "вакансия", "вакансии", "вакансий")}</span></div>`,
    `<div class="card-cell"><b>${money(salary.p50)}</b><span>медиана вилки</span></div>`,
    `<div class="card-cell"><b>${iqr}</b><span>межквартильный размах</span></div>`,
    `<div class="card-cell"><b>${fmtInt(salary.n)}</b><span>вакансий с вилкой</span></div>`,
  ].join("");
}

const DOMAIN_MIN = 50_000;
const DOMAIN_MAX = 500_000;

/** Место значения на шкале 50–500 тыс. — для полос срезов. */
function place(value: number): number {
  return Math.max(0, Math.min(100, ((value - DOMAIN_MIN) / (DOMAIN_MAX - DOMAIN_MIN)) * 100));
}

export function renderSalaryChart(view: EdaView): string {
  const bins = view.histogram;
  const max = Math.max(...bins.map((bin) => bin[2]), 1);
  const barWidth = bins.length ? 720 / bins.length : 0;
  const bars = bins
    .map((bin, index) => {
      const height = (bin[2] / max) * 180;
      const label = bin[1]
        ? `${fmtInt(bin[0])}–${fmtInt(bin[1])} ₽: ${bin[2]}`
        : `${fmtInt(bin[0])} ₽ и выше: ${bin[2]}`;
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
        `${tick ? `${tick / 1000}к` : "0"}</text>`,
    )
    .join("");

  const caption = [
    `p10 — ${money(view.salary.p10)}`,
    `p25 — ${money(view.salary.p25)}`,
    `p50 — ${money(view.salary.p50)}`,
    `p75 — ${money(view.salary.p75)}`,
    `p90 — ${money(view.salary.p90)}`,
  ].join(" · ");

  if (!view.salary.n) {
    return `<p class="eda-note">В этом срезе нет вакансий с вилкой — распределение не построить.</p>`;
  }

  return (
    `<figure class="eda-hist"><svg data-chart="salary" viewBox="0 0 720 240" role="img" ` +
    `aria-label="Гистограмма вилок, шаг 25 тысяч рублей, ${view.salary.n} ${plural(view.salary.n, "вилка", "вилки", "вилок")}">` +
    `<line class="axis" x1="0" y1="200" x2="720" y2="200"></line>${bars}${rules}${ticks}</svg>` +
    `<figcaption>${caption}</figcaption></figure>`
  );
}

export function renderCoverage(view: EdaView): string {
  const { coverage } = view;
  const width = Number.isFinite(coverage.share) ? ((coverage.share / 100) * 720).toFixed(1) : "0";
  const lead =
    `<p>Вилку указывают ${fmtInt(coverage.withFork)} из ${fmtInt(coverage.total)} вакансий — ` +
    `это ${fmtShare(coverage.share)}; зарплатные выводы описывают только эту долю рынка.</p>`;
  if (!coverage.total) {
    return `${lead}<p class="eda-note">Срез пуст: вилок и вакансий без вилки в нём нет.</p>`;
  }
  const figure =
    `<figure class="eda-coverage"><svg data-chart="coverage" viewBox="0 0 720 56" role="img" ` +
    `aria-label="Вилка указана в ${fmtShare(coverage.share)} вакансий">` +
    `<rect class="cov-rest" x="0" y="0" width="720" height="28" rx="4"></rect>` +
    `<rect class="cov-fork" x="0" y="0" width="${width}" height="28" rx="4"></rect>` +
    `<text class="cov-in" x="0" y="46">с вилкой — ${fmtShare(coverage.share)}</text>` +
    `<text class="cov-out" x="720" y="46" text-anchor="end">без вилки — ${fmtShare(
      Math.max(0, Math.round((100 - coverage.share) * 10) / 10),
    )}</text></svg>` +
    `<figcaption>${fmtInt(coverage.withFork)} вакансий с вилкой · ${fmtInt(
      coverage.total - coverage.withFork,
    )} без</figcaption></figure>`;
  const ceiling = coverage.atCeiling;
  const note =
    `<p class="eda-note">Потолок шкалы — ${money(coverage.ceiling)}; фактический максимум среза — ` +
    `${money(coverage.actualMax)}, на потолке ${ceiling} из ${coverage.withFork} вилок. ` +
    (coverage.medianIsLowerBound
      ? "Больше половины вилок среза стоят на потолке — медианы срезов являются оценкой снизу."
      : "Если в срезе больше половины вилок стоят на потолке, его медиана читается как оценка снизу.") +
    `</p>`;
  return `${lead}${figure}${note}`;
}

export function renderExperienceChart(view: EdaView): string {
  const points = view.expCurve.points;
  const max = Math.max(...points.map((point) => point.median ?? 0), 1);
  const slot = 720 / Math.max(points.length, 1);
  const bars = points
    .map((point, index) => {
      const center = index * slot + slot / 2;
      const height = point.median !== null ? (point.median / max) * 150 : 0;
      const label =
        point.median !== null
          ? `${point.label}: медиана ${money(point.median)}, вилок ${point.n}`
          : `${point.label}: мало данных, вилок ${point.n}`;
      const bar =
        point.median !== null
          ? `<rect class="bar" x="${(center - 45).toFixed(1)}" y="${(200 - height).toFixed(1)}" ` +
            `width="90" height="${height.toFixed(1)}" rx="3"></rect>`
          : `<text class="val" x="${center.toFixed(1)}" y="190" text-anchor="middle">мало данных</text>`;
      return (
        `<g><title>${label}</title>${bar}` +
        `<text class="val" x="${center.toFixed(1)}" y="${(200 - height - 8).toFixed(1)}" text-anchor="middle">` +
        `${point.median !== null ? money(point.median) : ""}</text>` +
        `<text class="lbl" x="${center.toFixed(1)}" y="224" text-anchor="middle">${esc(point.label)}</text>` +
        `<text class="n" x="${center.toFixed(1)}" y="240" text-anchor="middle">n = ${point.n}</text></g>`
      );
    })
    .join("");
  return (
    `<figure class="eda-curve"><svg data-chart="exp" viewBox="0 0 720 260" role="img" ` +
    `aria-label="Медиана вилки по уровням опыта">` +
    `<line class="axis" x1="0" y1="200" x2="720" y2="200"></line>${bars}</svg></figure>`
  );
}

export function renderExperienceNote(view: EdaView): string {
  const capped = view.expCurve.points
    .filter((point) => point.lowerBound)
    .map((point) => point.label);
  const correlation =
    view.expCurve.r !== null
      ? `r = ${view.expCurve.r.toFixed(2)} — корреляция Пирсона кода опыта и медианы вилки.`
      : "Корреляция не считается: недостаточно вилок.";
  const ceiling = capped.length
    ? ` Медиана среза ${capped.join(", ")} — оценка снизу: больше половины вилок равны максимуму среза.`
    : "";
  const warnings = view.expWarnings.length
    ? `<p class="eda-note">${view.expWarnings
        .map(
          (row) =>
            `${esc(row.label)}: ${row.topForks} из ${row.forks} вилок — один работодатель «${esc(
              row.top,
            )}», без него медиана ${money(row.medianWithout)} (n = ${row.withoutForks}).`,
        )
        .join(" ")} Такие срезы измеряют состав работодателей, а не ставку рынка для уровня.</p>`
    : "";
  return `<p class="eda-note">${correlation}${ceiling}</p>${warnings}`;
}

/* ------------------------------------------------------------------ */
/* срез по группам                                                     */
/* ------------------------------------------------------------------ */

function groupCellMoney(value: number | null): string {
  return value === null ? "—" : money(value);
}

export function renderGroupsTable(view: EdaView): string {
  if (!view.groups.length) {
    return (
      `<p class="eda-note">Под такие фильтры не набирается ни одной группы из ` +
      `${MIN_CELL} ${plural(MIN_CELL, "вакансии", "вакансий", "вакансий")}.</p>`
    );
  }
  const rows = view.groups
    .map((row: GroupRow) => {
      const topShare = row.concentration
        ? row.forks
          ? `<span class="eda-share-bar" aria-hidden="true"><i class="${
              row.warning ? "is-warn" : ""
            }" style="width:${Math.min(100, row.topShare)}%"></i></span>${fmtShare(row.topShare)}`
          : "—"
        : "—";
      return (
        `<tr>` +
        `<td data-v="${esc(row.label)}">${esc(row.label)}</td>` +
        `<td data-v="${row.n}">${row.n}</td>` +
        `<td data-v="${row.withSalary}">${row.withSalary}</td>` +
        `<td data-v="${row.cover}">${fmtShare(row.cover)}</td>` +
        `<td data-v="${row.p25 ?? ""}">${groupCellMoney(row.p25)}</td>` +
        `<td data-v="${row.p50 ?? ""}"><b>${groupCellMoney(row.p50)}</b></td>` +
        `<td data-v="${row.p75 ?? ""}">${groupCellMoney(row.p75)}</td>` +
        `<td data-v="${esc(row.top)}" title="${esc(row.top)}">` +
        `<span class="eda-top-employer">${row.concentration && row.top ? esc(row.top) : "—"}</span></td>` +
        `<td data-v="${row.concentration ? row.topShare : ""}" class="eda-share">${topShare}</td>` +
        `<td data-v="${row.medianWithout ?? ""}">${groupCellMoney(row.medianWithout)}</td>` +
        `</tr>`
      );
    })
    .join("");

  return (
    `<div class="table-scroll"><table aria-label="Срез по группам: вакансии, покрытие вилками, квантили и концентрация работодателя">` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Группа</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Вакансий</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">С вилкой</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Покрытие</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">p25</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Медиана</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">p75</button></th>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Топ-работодатель</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Топ-доля</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Без него</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

export function renderGroupsNote(view: EdaView): string {
  const company = view.state.axis === "company";
  const warn = view.groups.filter((row) => row.warning).map((row) => row.label);
  const gate =
    `Группировка — ${axisLabel(view)}. Срезы меньше ${MIN_CELL} вакансий не показываются, ` +
    `медиана считается от ${MIN_MEDIAN} вилок; «Без него» — медиана без топ-работодателя группы.`;
  const warnText = company
    ? " Концентрация работодателя здесь не считается: при группировке по компании топ-работодатель группы — она сама."
    : warn.length
      ? ` Доля топ-работодателя выше 30% в срезах «${warn.map(esc).join("», «")}»: разрыв по срезу может быть эффектом одного работодателя.`
      : " Ни в одной группе доля топ-работодателя не превышает 30%.";
  return `<p class="eda-note">${gate}${warnText}</p>`;
}

/* ------------------------------------------------------------------ */
/* срезы роли / опыта / формата                                        */
/* ------------------------------------------------------------------ */

function renderRangeRows(rows: readonly CutRow[]): string {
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
        `<span class="eda-range-value">${row.p50 !== null ? money(row.p50) : "мало данных"}</span>` +
        `<span class="eda-range-n">${row.withSalary} из ${row.n}</span>` +
        `</div>`
      );
    })
    .join("");
}

export function renderCuts(view: EdaView): string {
  const cuts = [
    { title: "Роль", rows: view.byRole },
    { title: "Опыт", rows: view.byExp },
    { title: "Формат работы", rows: view.byFormat },
  ];
  return cuts
    .map((cut) => {
      const body = cut.rows.length
        ? `<div class="eda-ranges">${renderRangeRows(cut.rows)}</div>` +
          `<p class="eda-note">Черта — медиана, полоса — от p25 до p75. Срезы меньше ${MIN_CELL} вакансий не показываются.</p>`
        : `<p class="eda-note">В этом срезе нет групп с ${MIN_CELL}+ вакансиями.</p>`;
      return `<section><h2>${cut.title}</h2>${body}</section>`;
    })
    .join("");
}

/* ------------------------------------------------------------------ */
/* формат × роль, компании, города                                     */
/* ------------------------------------------------------------------ */

export function renderRoleFormatTable(view: EdaView): string {
  if (!view.formatRole.length) {
    return `<p class="eda-note">Разбивка «роль × формат» в этом срезе не собрана: ячеек с ${MIN_CELL}+ вакансиями нет.</p>`;
  }
  const rows = view.formatRole
    .map(
      (item) =>
        `<tr><td data-v="${esc(item.role)}">${esc(item.role)}</td>` +
        `<td data-v="${esc(item.format)}">${esc(item.format)}</td>` +
        `<td data-v="${item.n}">${item.n}</td></tr>`,
    )
    .join("");
  return (
    `<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Роль</button></th>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Формат</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Вакансий</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

function companyRow(row: CompanyRow): string {
  return (
    `<tr><td data-v="${esc(row.name)}">${esc(row.name)}</td>` +
    `<td data-v="${row.n}">${row.n}</td>` +
    `<td data-v="${row.withSalary}">${row.withSalary}</td>` +
    `<td data-v="${row.median ?? ""}">${money(row.median)}</td></tr>`
  );
}

export function renderCompanies(view: EdaView): string {
  const { companies } = view;
  const lead =
    `<p>Топ-10 работодателей дают ${fmtShare(companies.top10Share)} всех вакансий среза. ` +
    `У большинства крупнейших компаний вилки нет, поэтому зарплатная выборка смещена к тем, кто её публикует. ` +
    `Всего работодателей: ${fmtInt(companies.total)}.</p>`;
  if (!companies.top.length) {
    return `${lead}<p class="eda-note">В этом срезе нет вакансий с указанной компанией.</p>`;
  }
  const rows = companies.top.map(companyRow).join("");
  return (
    `${lead}<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Компания</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Вакансий</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">С вилкой</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Медиана</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

export function renderCities(view: EdaView, base: string): string {
  if (!view.cities.length) {
    return `<p class="eda-note">В этом срезе нет городов с ${MIN_CELL}+ вакансиями.</p>`;
  }
  const rows = view.cities
    .map(
      (city) =>
        `<tr><td data-v="${esc(city.name)}"><a href="${base}?city=${encodeURIComponent(city.name)}">${esc(
          city.name,
        )}</a></td>` +
        `<td data-v="${city.n}">${city.n}</td>` +
        `<td data-v="${city.withSalary}">${city.withSalary}</td>` +
        `<td data-v="${city.median ?? ""}">${money(city.median)}</td></tr>`,
    )
    .join("");
  return (
    `<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Город</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Вакансий</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">С вилкой</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Медиана</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

/* ------------------------------------------------------------------ */
/* навыки                                                              */
/* ------------------------------------------------------------------ */

export function renderSkillsLead(view: EdaView): string {
  const { skills } = view;
  if (!skills.available) {
    return `<p class="eda-note">В этом срезе нет вакансий с заполненным списком навыков: карточку заполняют не все работодатели.</p>`;
  }
  return (
    `<p>Навыки берутся из карточки вакансии — списка, который заполняет работодатель. Он ` +
    `заполнен у ${fmtInt(skills.withSkills)} из ${fmtInt(skills.total)} вакансий среза, поэтому доля ` +
    `считается по заполненным, а не по всему рынку: пустая карточка значит «не указали», а не «навык не нужен».</p>`
  );
}

export function renderSkillsTop(view: EdaView): string {
  const { skills } = view;
  if (!skills.available) return `<p class="eda-note">Нечего показать: навыки в срезе не собраны.</p>`;
  const rows = skills.top
    .map(
      (skill) =>
        `<tr><td data-v="${esc(skill.name)}">${esc(skill.name)}</td>` +
        `<td data-v="${skill.n}">${skill.n}</td>` +
        `<td data-v="${skill.share}" class="eda-share">` +
        `<span class="eda-share-bar" aria-hidden="true"><i style="width:${Math.min(100, skill.share)}%"></i></span>` +
        `${fmtShare(skill.share)}</td></tr>`,
    )
    .join("");
  return (
    `<div class="table-scroll"><table>` +
    `<thead><tr>` +
    `<th scope="col" data-type="text"><button class="sort-btn" type="button">Навык</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Вакансий</button></th>` +
    `<th scope="col" data-type="number"><button class="sort-btn" type="button">Доля</button></th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

export function renderSkillsMatrix(view: EdaView): string {
  const { skills } = view;
  if (!skills.available || !skills.matrix.length) {
    return `<p class="eda-note">Матрица не строится: ни в одной роли нет ${MIN_CELL}+ заполненных карточек.</p>`;
  }
  const peak = Math.max(
    1,
    ...skills.matrix.flatMap((row) => row.cells.map((cell) => cell.share)),
  );
  const head = skills.roles
    .map(
      (role) =>
        `<th scope="col" class="eda-matrix-role">${esc(role)}` +
        `<span>n = ${skills.roleTotals[role] ?? 0}</span></th>`,
    )
    .join("");
  const body = skills.matrix
    .map((row) => {
      const cells = row.cells
        .map(
          (cell) =>
            `<td class="eda-cell" style="--v:${((cell.share / peak) * 100).toFixed(1)}%" data-v="${cell.share}">` +
            `${cell.n ? fmtShare(cell.share) : "—"}</td>`,
        )
        .join("");
      return `<tr><th scope="row">${esc(row.name)}</th>${cells}</tr>`;
    })
    .join("");
  return (
    `<div class="table-scroll"><table class="eda-matrix" aria-label="Навык × роль: доля вакансий роли, где навык назван">` +
    `<thead><tr><th scope="col">Навык</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`
  );
}

/* ------------------------------------------------------------------ */
/* состояния фильтра                                                   */
/* ------------------------------------------------------------------ */

/** Счётчик в панели фильтров: «182 из 704». */
export function renderFilterCount(view: EdaView): string {
  return `${fmtInt(view.total)} из ${fmtInt(view.grandTotal)}`;
}

export function renderEmptyNotice(view: EdaView): string {
  return view.total === 0
    ? "Под такие фильтры не подошла ни одна вакансия. Снимите часть условий или сбросьте фильтры."
    : "";
}

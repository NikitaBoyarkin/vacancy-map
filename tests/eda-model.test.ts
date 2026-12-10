/**
 * Слой `/eda/` не имеет права разойтись с аналитикой.
 *
 * `data/eda.py` считает `public/assets/eda.json`, а страницу теперь рисует
 * `src/lib/eda-model.ts` — тот же код, что пересчитывает панели в браузере при
 * смене фильтра. Два разных ответа на вопрос «какая медиана» недопустимы,
 * поэтому здесь числа модели сверяются с закоммиченным `eda.json`: разошлись —
 * красный тест, а не другой график у читателя.
 */

import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  applyFilters,
  buildEdaQuery,
  buildView,
  DEFAULT_STATE,
  EMPTY_FILTERS,
  formatOf,
  groupRows,
  parseEdaParams,
  parseRows,
  pct,
  roundHalfEven,
  skillsBlock,
  sortGroups,
  type EdaRow,
  type RawPayload,
} from "../src/lib/eda-model";
import { renderCities, renderKpi, renderSalaryChart } from "../src/lib/eda-render";

const root = path.join(import.meta.dir, "..");
const payload = JSON.parse(
  fs.readFileSync(path.join(root, "public/assets/vacancies.json"), "utf-8"),
) as RawPayload;
const eda = JSON.parse(
  fs.readFileSync(path.join(root, "public/assets/eda.json"), "utf-8"),
);
const rows = parseRows(payload);
const context = {
  lang: "ru" as const,
  roles: payload.roles,
  experience: payload.experience,
  skills: null,
};

const view = buildView(rows, DEFAULT_STATE, context);
const english = buildView(rows, DEFAULT_STATE, { ...context, lang: "en" });

const near = (actual: unknown, expected: unknown) => {
  if (expected === null) expect(actual).toBeNull();
  else expect(actual as number).toBeCloseTo(expected as number, 6);
};

describe("модель совпадает с data/eda.py", () => {
  test("выборка", () => {
    expect(view.total).toBe(eda.total);
  });

  test("квантили и гистограмма", () => {
    for (const key of ["n", "p10", "p25", "p50", "p75", "p90"] as const) {
      expect(view.salary[key]).toBe(eda.salary[key]);
    }
    expect(view.histogram).toEqual(eda.salary.histogram);
  });

  test("покрытие вилками", () => {
    expect(view.coverage).toEqual(eda.coverage);
  });

  test("кривая опыта", () => {
    expect(view.expCurve.points).toEqual(eda.expCurve.points);
    near(view.expCurve.r, eda.expCurve.r);
  });

  test("срезы role/exp/format", () => {
    expect(view.byRole).toEqual(eda.byRole);
    expect(view.byExp).toEqual(eda.byExp);
    expect(view.byFormat).toEqual(eda.byFormat);
  });

  test("концентрация работодателей по ролям", () => {
    const roleView = groupRows(rows, "role", context).filter((row) => row.forks > 0);
    expect(roleView.length).toBe(eda.concentration.length);
    roleView.forEach((row, index) => {
      const expected = eda.concentration[index];
      expect(row.label).toBe(expected.role);
      expect(row.forks).toBe(expected.forks);
      expect(row.top).toBe(expected.top);
      expect(row.topForks).toBe(expected.topForks);
      near(row.topShare, expected.share);
      near(row.p50, expected.median);
      expect(row.withoutForks).toBe(expected.withoutForks);
      near(row.medianWithout, expected.medianWithout);
      expect(row.warning).toBe(expected.warning);
    });
  });

  test("концентрация по опыту", () => {
    const expView = groupRows(rows, "exp", context);
    expect(expView.length).toBe(eda.expConcentration.length);
    expView.forEach((row, index) => {
      const expected = eda.expConcentration[index];
      expect(row.label).toBe(expected.label);
      expect(row.forks).toBe(expected.forks);
      expect(row.top).toBe(expected.top);
      expect(row.topForks).toBe(expected.topForks);
      near(row.topShare, expected.share);
      near(row.p50, expected.median);
      near(row.medianWithout, expected.medianWithout);
      expect(row.majority).toBe(expected.warning);
      expect(row.material).toBe(expected.material);
    });
  });

  test("компании", () => {
    expect(view.companies.total).toBe(eda.companies.total);
    near(view.companies.top10Share, eda.companies.top10Share);
    expect(view.companies.top).toEqual(eda.companies.top.slice(0, view.companies.top.length));
  });

  test("города и роль × формат", () => {
    // Ничьи по числу вакансий город сортирует по имени, а `eda.py` — по порядку
    // появления: сравниваем состав и числа, а не порядок равных строк.
    const byName = (rows: { name: string }[]) => [...rows].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    expect(byName(view.cities)).toEqual(byName(eda.cities));
    expect(view.formatRole).toEqual(eda.formatRole);
  });

  test("навыки", () => {
    const cache = JSON.parse(
      fs.readFileSync(path.join(root, "public/assets/skills.json"), "utf-8"),
    ) as { skills: Record<string, string[]> };
    const withSkills = buildView(rows, DEFAULT_STATE, { ...context, skills: cache.skills });
    expect(withSkills.skills).toEqual(eda.skills);
  });
});

describe("чистые функции", () => {
  test("округление как в Python", () => {
    expect(roundHalfEven(2.5)).toBe(2);
    expect(roundHalfEven(3.5)).toBe(4);
    expect(roundHalfEven(2.4)).toBe(2);
    expect(roundHalfEven(2.6)).toBe(3);
  });

  test("перцентиль интерполирует", () => {
    expect(pct([0, 100], 0.25)).toBe(25);
    expect(pct([10, 20, 30], 0.5)).toBe(20);
    expect(pct([], 0.5)).toBeNull();
  });

  test("формат: удалёнка важнее гибрида", () => {
    expect(formatOf("удалённо / гибрид")).toBe("удалённо");
    expect(formatOf("офис / гибрид")).toBe("гибрид");
    expect(formatOf("не указан")).toBe("не указан");
  });

  test("фильтр вилки не сужает выборку при полном диапазоне", () => {
    const all = applyFilters(rows, EMPTY_FILTERS);
    expect(all.length).toBe(rows.length);
    const narrowed = applyFilters(rows, { ...EMPTY_FILTERS, min: 100_000 });
    expect(narrowed.length).toBeLessThan(rows.length);
    expect(narrowed.every((row) => row.mid !== null && row.mid >= 100_000)).toBe(true);
  });

  test("фильтры по роли, опыту и формату складываются", () => {
    const filtered = applyFilters(rows, { ...EMPTY_FILTERS, roles: [1], exp: [1] });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((row) => row.role === 1 && row.exp === 1)).toBe(true);
  });

  test("поиск идёт по городу и по нескольким словам, а не подстрокой", () => {
    const base = {
      cityIndex: 0,
      company: "Ромашка",
      mid: 100_000,
      role: 0,
      exp: 0,
      format: "офис",
      published: "2026-12-01",
      url: "#",
    };
    const sample: EdaRow[] = [
      { ...base, id: 1, name: "Аналитик данных", city: "Москва" },
      { ...base, id: 2, name: "Продуктовый аналитик", city: "Санкт-Петербург" },
    ];
    const labels = { roles: ["данные", "продуктовый"], experience: ["1–3 года"] };
    const q = (query: string) =>
      applyFilters(sample, { ...EMPTY_FILTERS, query }, labels).map((row) => row.id);
    // Подстрока по «название + компания» не находила ни город, ни два слова.
    expect(q("москва")).toEqual([1]);
    expect(q("спб")).toEqual([2]);
    expect(q("аналитик москва")).toEqual([1]);
    expect(q("аналитк")).toEqual([1, 2]);
  });

  test("срез из четырёх вакансий не показывается", () => {    const thin: EdaRow[] = Array.from({ length: 4 }, (_, index) => ({
      ...rows[0],
      id: index,
      company: "A",
    }));
    expect(groupRows(thin, "company", context)).toEqual([]);
  });

  test("при группировке по компании концентрация не считается", () => {
    const companies = groupRows(rows, "company", context);
    expect(companies.length).toBeGreaterThan(0);
    expect(companies.every((row) => row.concentration === false)).toBe(true);
    expect(companies.every((row) => row.top === "" && !row.warning)).toBe(true);
    expect(groupRows(rows, "city", context).every((row) => row.concentration)).toBe(true);
  });

  test("пустая медиана уезжает в конец в обе стороны", () => {
    const groups = groupRows(rows, "company", context).map((row, index) => ({
      ...row,
      p50: index === 0 ? null : row.p50,
    }));
    expect(sortGroups(groups, "median-desc").at(-1)?.p50).toBeNull();
    expect(sortGroups(groups, "median-asc").at(-1)?.p50).toBeNull();
  });

  test("median-desc ставит большую медиану первой", () => {
    const sorted = sortGroups(groupRows(rows, "role", context), "median-desc");
    const paid = sorted.filter((row) => row.p50 !== null);
    for (let index = 1; index < paid.length; index += 1) {
      expect(paid[index - 1].p50 as number).toBeGreaterThanOrEqual(paid[index].p50 as number);
    }
  });
});

describe("английские подписи", () => {
  test("язык не меняет ни выборку, ни числа", () => {
    expect(english.total).toBe(view.total);
    expect(english.salary).toEqual(view.salary);
    expect(english.histogram).toEqual(view.histogram);
    expect(english.coverage).toEqual(view.coverage);
    expect(english.companies).toEqual(view.companies);
  });

  test("роль, опыт и формат переводятся, компания — нет", () => {
    const ROLE_EN: Record<string, string> = {
      продуктовый: "Product",
      данные: "Data",
      "BI и веб": "BI & web",
      системный: "Systems",
      другое: "Other",
    };
    const EXP_EN: Record<string, string> = {
      "без опыта": "No experience",
      "1–3 года": "1–3 years",
      "3–6 лет": "3–6 years",
      "6+ лет": "6+ years",
    };
    const FORMAT_EN: Record<string, string> = {
      офис: "On-site",
      удалённо: "Remote",
      гибрид: "Hybrid",
      разъездная: "Field",
      "не указан": "Not specified",
    };

    expect(english.byRole.length).toBe(view.byRole.length);
    expect(english.byRole.length).toBeGreaterThan(3);
    expect(english.byRole.map((row) => row.label)).toEqual(
      view.byRole.map((row) => ROLE_EN[row.label] ?? row.label),
    );
    expect(english.byExp.map((row) => row.label)).toEqual(
      view.byExp.map((row) => EXP_EN[row.label] ?? row.label),
    );
    expect(english.byFormat.map((row) => row.label)).toEqual(
      view.byFormat.map((row) => FORMAT_EN[row.label] ?? row.label),
    );
    // Компания — не подпись, а текст работодателя: она одинакова на двух языках.
    expect(english.companies.top.map((row) => row.name)).toEqual(
      view.companies.top.map((row) => row.name),
    );
  });

  test("подписи групп идут через словарь, а не через данные", () => {
    const groups = groupRows(rows, "role", { ...context, lang: "en" });
    expect(groups.map((row) => row.label)).toContain("Product");
    expect(groups.every((row) => !/[а-яё]/i.test(row.label))).toBe(true);
  });

  test("панели печатают английский текст и формат", () => {
    const kpi = renderKpi("en", english);
    expect(kpi).toContain("median salary range");
    expect(kpi).not.toContain("медиана");
    // Английская вилка — знак перед числом: ₽212,000, а не 212 000 ₽.
    expect(kpi).toMatch(/₽[\d,]+/);

    const chart = renderSalaryChart("en", english);
    expect(chart).toContain("Salary range histogram");
    expect(chart).toContain("500k");

    const cities = renderCities("en", english);
    expect(cities).toContain("/en/?city=");
    expect(cities).toContain("Moscow");

    const russian = renderCities("ru", view);
    expect(russian).toContain("?city=");
    expect(russian).not.toContain("/en/?city=");
    expect(russian).toContain("Москва");
    // В адресе ссылки стоит значение снимка, а не подпись: фильтр карты ищет
    // по «Москва», даже когда читатель видит «Moscow».
    expect(cities).toContain(encodeURIComponent("Москва"));
  });
});

describe("навыки", () => {
  const make = (ids: number[], cache: Record<string, string[]>) => {
    const sample: EdaRow[] = ids.map((id, index) => ({
      ...rows[0],
      id,
      role: index < 5 ? 0 : 1,
    }));
    return skillsBlock(sample, cache, ["a", "b"]);
  };

  test("знаменатель — заполненные карточки, а не весь снимок", () => {
    const block = make([0, 1, 2, 3], { "0": ["SQL"], "1": ["SQL"] });
    expect(block.withSkills).toBe(2);
    expect(block.total).toBe(4);
    expect(block.top[0]).toEqual({ name: "SQL", n: 2, share: 100 });
  });

  test("карточка без навыков не становится знаменателем", () => {
    expect(make([0], { "0": [] }).available).toBe(false);
  });

  test("тонкая роль уходит из матрицы", () => {
    const block = make([0, 1, 2, 3, 4, 5], {
      "0": ["SQL"],
      "1": ["SQL"],
      "2": ["SQL"],
      "3": ["SQL"],
      "4": ["SQL"],
      "5": ["SQL"],
    });
    expect(block.roles).toEqual(["a"]);
    expect(block.matrix[0].cells.length).toBe(1);
  });
});

describe("состояние в адресе", () => {
  test("дефолты не пишутся", () => {
    expect(buildEdaQuery(DEFAULT_STATE)).toBe("");
  });

  test("состояние переживает круговой обход", () => {
    const state = parseEdaParams(
      "role=1,3&exp=2&fmt=удалённо&city=Москва&company=Ozon&q=analyst&min=100000&max=300000&salaryOnly=1&g=city&sort=median-desc",
    );
    expect(state.filters.roles).toEqual([1, 3]);
    expect(state.filters.exp).toEqual([2]);
    expect(state.filters.formats).toEqual(["удалённо"]);
    expect(state.filters.city).toBe("Москва");
    expect(state.filters.company).toBe("Ozon");
    expect(state.filters.query).toBe("analyst");
    expect(state.filters.min).toBe(100000);
    expect(state.filters.max).toBe(300000);
    expect(state.filters.salaryOnly).toBe(true);
    expect(state.axis).toBe("city");
    expect(state.sort).toBe("median-desc");
    expect(parseEdaParams(buildEdaQuery(state))).toEqual(state);
  });

  test("мусор откатывается к дефолтам, перевёрнутая вилка чинится", () => {
    const state = parseEdaParams("g=nonsense&sort=nonsense&min=300000&max=100000&role=x");
    expect(state.axis).toBe("role");
    expect(state.sort).toBe("n");
    expect(state.filters.min).toBe(100000);
    expect(state.filters.max).toBe(300000);
    expect(state.filters.roles).toEqual([]);
  });

  test("чужие параметры сохраняются", () => {
    const query = buildEdaQuery(parseEdaParams("utm_source=x&g=city"), "utm_source=x");
    expect(query).toContain("utm_source=x");
    expect(query).toContain("g=city");
  });
});

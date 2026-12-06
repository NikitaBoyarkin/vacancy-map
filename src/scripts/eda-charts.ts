/**
 * Три графика раздела «Аналитика» — гистограмма вилок, покрытие вилками и
 * медиана по уровням опыта — перерисовываются d3.
 *
 * Правила, которые здесь важнее кода:
 *
 * 1. **Числа не живут в этом файле.** Данные приходят из `#eda-chart-data`,
 *    который страница собирает из `public/assets/eda.json` на сборке. Второй
 *    источник истины (пересчёт в браузере) дал бы два набора цифр, которые
 *    расходятся молча; `tests/test_claims_freshness.py` ловит именно это.
 * 2. **Разметка в HTML — не заглушка, а рабочая страница.** Никакой d3 нет —
 *    нет и перерисовки: серверный SVG остаётся, скрипт трогает его только
 *    когда `d3` реально загрузился.
 * 3. **Геометрия в координатах viewBox (720 × …), а не в пикселях DOM.**
 *    Панели вкладок скрыты через `hidden`, у скрытого контейнера ширина 0, и
 *    любая попытка измерить его дала бы пустой график на неактивной вкладке.
 * 4. **Цвета — классы и токены темы**, как у серверной версии: `.bar`,
 *    `.axis`, `.tick` уже стилизованы в `eda.astro`, поэтому переключение
 *    темы перекрашивает и d3-слой без единого хардкода в JS.
 */

type Bin = [start: number, end: number | null, count: number];
type ExpPoint = { label: string; n: number; median: number | null };

type ChartData = {
  salary: {
    n: number;
    p25: number | null;
    p50: number | null;
    p75: number | null;
    histogram: Bin[];
  };
  coverage: { share: number; withFork: number; total: number; actualMax: number | null };
  expCurve: { points: ExpPoint[]; r: number | null };
};

/** d3 приходит файлом из `public/`, а не пакетом: типов у глобала нет. */
type D3 = any;

const WIDTH = 720;
const d3: D3 | undefined = (globalThis as { d3?: D3 }).d3;

const money = new Intl.NumberFormat("ru-RU");
const rub = (value: number | null) => (value == null ? "—" : `${money.format(Math.round(value))} ₽`);
const compact = (value: number) => (value === 0 ? "0" : `${value / 1000}к`);

/** Забрать svg фигуры и очистить его; `null`, если фигуры на странице нет. */
function take(name: string): { svg: D3; plot: D3 } | null {
  const node = document.querySelector<SVGSVGElement>(`svg[data-chart="${name}"]`);
  if (!node) return null;
  const svg = d3!.select(node);
  svg.selectAll("*").remove();
  return { svg, plot: svg.append("g") };
}

function frame(
  target: { plot: D3 },
  height: number,
  margin: { top: number; right: number; bottom: number; left: number },
) {
  const plot = target.plot.attr("transform", `translate(${margin.left},${margin.top})`);
  return {
    plot,
    width: WIDTH - margin.left - margin.right,
    height: height - margin.top - margin.bottom,
  };
}

// ---------- 1. распределение вилок ----------

function drawSalary(data: ChartData): void {
  const target = take("salary");
  if (!target) return;

  const bins = data.salary.histogram;
  if (!bins.length) return;

  const step = (bins[0][1] ?? bins[0][0]) - bins[0][0];
  const [lastStart, lastEnd] = bins[bins.length - 1];
  // Последний бин в `eda.json` открытый: `[500000, null, 1]`. Его правый край —
  // фактический максимум снимка, иначе столбец «500 000 и выше» получил бы
  // нулевую ширину и исчез, хотя вилка в нём есть.
  const tail = Math.max(
    data.coverage.actualMax ?? lastStart,
    lastEnd ?? lastStart + step / 2,
  );

  const f = frame(target, 240, { top: 24, right: 10, bottom: 34, left: 38 });
  const x = d3.scaleLinear().domain([0, tail]).range([0, f.width]);
  const y = d3.scaleLinear().domain([0, d3.max(bins, (bin: Bin) => bin[2])]).nice(4).range([f.height, 0]);

  f.plot
    .append("g")
    .attr("class", "grid")
    .call(d3.axisLeft(y).ticks(4).tickSize(-f.width).tickFormat(""))
    .call((group: D3) => group.select(".domain").remove());

  f.plot
    .append("g")
    .attr("class", "axis")
    .attr("transform", `translate(0,${f.height})`)
    .call(d3.axisBottom(x).ticks(5).tickFormat(compact).tickSizeOuter(0));

  f.plot.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(4).tickSizeOuter(0));

  const bars = f.plot
    .append("g")
    .selectAll("rect")
    .data(bins.map(([start, end, count]: Bin) => ({ start, end: end ?? tail, count })))
    .join("rect")
    .attr("class", "bar")
    .attr("x", (bin: { start: number }) => x(bin.start) + 1)
    .attr("width", (bin: { start: number; end: number }) => Math.max(1.5, x(bin.end) - x(bin.start) - 2))
    .attr("y", (bin: { count: number }) => y(bin.count))
    .attr("height", (bin: { count: number }) => f.height - y(bin.count))
    .attr("rx", 2);

  bars
    .append("title")
    .text((bin: { start: number; end: number; count: number }) => `${rub(bin.start)} — ${rub(bin.end)}: ${bin.count}`);

  // Квартили и медиана: без них гистограмма отвечает «где густо», но не «где
  // середина рынка», и читатель ищет ответ в подписи под графиком.
  const rules = [
    { value: data.salary.p25, cls: "rule rule-soft", label: `p25 ${compact(Math.round(data.salary.p25 ?? 0))}`, y: -20 },
    { value: data.salary.p50, cls: "rule", label: `медиана ${rub(data.salary.p50)}`, y: -8 },
    { value: data.salary.p75, cls: "rule rule-soft", label: `p75 ${compact(Math.round(data.salary.p75 ?? 0))}`, y: -20 },
  ].filter((rule) => rule.value != null);

  f.plot
    .append("g")
    .selectAll("line")
    .data(rules)
    .join("line")
    .attr("class", (rule: { cls: string }) => rule.cls)
    .attr("x1", (rule: { value: number }) => x(rule.value))
    .attr("x2", (rule: { value: number }) => x(rule.value))
    .attr("y1", 0)
    .attr("y2", f.height);

  f.plot
    .append("g")
    .selectAll("text")
    .data(rules)
    .join("text")
    .attr("class", (rule: { cls: string }) => (rule.cls === "rule" ? "rule-text" : "rule-text is-soft"))
    .attr("x", (rule: { value: number; cls: string }) => x(rule.value) + (rule.cls.includes("soft") ? 4 : 4))
    .attr("y", (rule: { y: number }) => rule.y)
    .attr("text-anchor", "start")
    .text((rule: { label: string }) => rule.label);
}

// ---------- 2. покрытие вилками ----------

function drawCoverage(data: ChartData): void {
  const target = take("coverage");
  if (!target) return;

  const share = data.coverage.share;
  const width = d3.scaleLinear().domain([0, 100]).range([0, WIDTH])(share);

  target.plot
    .append("rect")
    .attr("class", "cov-rest")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", WIDTH)
    .attr("height", 28)
    .attr("rx", 4);

  target.plot
    .append("rect")
    .attr("class", "cov-fork")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", width)
    .attr("height", 28)
    .attr("rx", 4);

  target.plot
    .append("text")
    .attr("class", "cov-in")
    .attr("x", 0)
    .attr("y", 46)
    .text(`с вилкой — ${share}%`);

  target.plot
    .append("text")
    .attr("class", "cov-out")
    .attr("x", WIDTH)
    .attr("y", 46)
    .attr("text-anchor", "end")
    .text(`без вилки — ${(100 - share).toFixed(1)}%`);
}

// ---------- 3. опыт и медиана ----------

function drawExperience(data: ChartData): void {
  const target = take("exp");
  if (!target) return;

  const points = data.expCurve.points;
  if (!points.length) return;

  const f = frame(target, 260, { top: 26, right: 10, bottom: 44, left: 42 });
  const bx = d3
    .scaleBand()
    .domain(points.map((point: ExpPoint) => point.label))
    .range([0, f.width])
    .paddingInner(0.45)
    .paddingOuter(0.06);
  const by = d3
    .scaleLinear()
    .domain([0, d3.max(points, (point: ExpPoint) => point.median ?? 0)])
    .nice(3)
    .range([f.height, 0]);

  f.plot
    .append("g")
    .attr("class", "grid")
    .call(d3.axisLeft(by).ticks(4).tickSize(-f.width).tickFormat(""))
    .call((group: D3) => group.select(".domain").remove());

  f.plot
    .append("g")
    .attr("class", "axis")
    .attr("transform", `translate(0,${f.height})`)
    .call(d3.axisBottom(bx).tickSizeOuter(0));

  f.plot
    .append("g")
    .attr("class", "axis")
    .call(d3.axisLeft(by).ticks(4).tickFormat(compact).tickSizeOuter(0));

  const groups = f.plot
    .append("g")
    .selectAll("g")
    .data(points)
    .join("g")
    .attr("transform", (point: ExpPoint) => `translate(${bx(point.label)},0)`);

  // Столбец есть только у среза с медианой (`n >= 3` в data/eda.py). Пустое
  // место без подписи читалось бы как «0 ₽» — это неправда, там нет данных.
  groups
    .filter((point: ExpPoint) => point.median != null)
    .append("rect")
    .attr("class", "bar")
    .attr("width", bx.bandwidth())
    .attr("y", (point: ExpPoint) => by(point.median))
    .attr("height", (point: ExpPoint) => f.height - by(point.median))
    .attr("rx", 3);

  groups
    .filter((point: ExpPoint) => point.median != null)
    .append("text")
    .attr("class", "val")
    .attr("x", bx.bandwidth() / 2)
    .attr("y", (point: ExpPoint) => by(point.median) - 8)
    .attr("text-anchor", "middle")
    .text((point: ExpPoint) => rub(point.median));

  groups
    .filter((point: ExpPoint) => point.median == null)
    .append("text")
    .attr("class", "n")
    .attr("x", bx.bandwidth() / 2)
    .attr("y", f.height - 8)
    .attr("text-anchor", "middle")
    .text("мало данных");

  groups
    .append("text")
    .attr("class", "n")
    .attr("x", bx.bandwidth() / 2)
    .attr("y", f.height + 34)
    .attr("text-anchor", "middle")
    .text((point: ExpPoint) => `n = ${point.n}`);
}

function main(): void {
  const payload = document.getElementById("eda-chart-data");
  if (!d3 || !payload?.textContent) return;

  let data: ChartData;
  try {
    data = JSON.parse(payload.textContent) as ChartData;
  } catch {
    // Битый JSON — единственный случай, когда серверная разметка остаётся
    // единственной: тихо ломать график хуже, чем показать статичный.
    return;
  }

  drawSalary(data);
  drawCoverage(data);
  drawExperience(data);
  // Маркер для гейта рендера: он отличает «скрипт доработал» от «страница
  // отдала серверный SVG, потому что d3 не доехал».
  document.documentElement.dataset.edaCharts = "d3";
  document.documentElement.dataset.rendered = "1";
}

main();

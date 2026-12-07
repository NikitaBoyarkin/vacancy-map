/**
 * Внешний зарплатный ориентир: `src/data/levels-fyi.json` (собирает
 * `scripts/build_benchmarks.py`).
 *
 * Зачем отдельный источник рядом с медианой снимка. Две цифры на странице
 * компании отвечают на разные вопросы и не складываются друг с другом:
 *
 *   - медиана вилки из снимка — месячная зарплата из объявления hh.ru, только
 *     по тем 26% вакансий, где вилку вообще назвали;
 *   - медиана Levels.fyi — годовой total comp (база + акции + бонус) по
 *     самоотчётам сотрудников, по ступеням.
 *
 * Поэтому здесь нет пересчёта одной в другую: страница показывает обе и
 * подписывает, что есть что. Смешать их в одно число — соврать дважды.
 *
 * Ключ — точное имя компании после `normalizeName()`, а не поиск подстроки:
 * «Газпром нефть» и «Газпром», «СберСтрахование» и «СБЕР» — разные юрлица, и
 * склеивание по подстроке приписало бы им чужую зарплату.
 */

export type FamilyKey = "da" | "ds" | "pm" | "ba";

export interface LevelComp {
  level: string;
  median: number;
}

export interface FamilyBench {
  median: number;
  currency: string;
  location: string;
  levels: LevelComp[];
}

export interface CompanyBench {
  name: string;
  url: string;
  families: Partial<Record<FamilyKey, FamilyBench>>;
}

export interface BenchmarksFile {
  source: string;
  site: string;
  collected: string;
  families: Record<FamilyKey, string>;
  aliases: Record<string, string>;
  companies: Record<string, CompanyBench>;
}

/** Порядок строк в таблице: от аналитики к менеджменту, а не по алфавиту. */
export const FAMILY_ORDER: readonly FamilyKey[] = ["da", "ds", "pm", "ba"];

/** Служебные формы, которые в названии компании ничего не различают. */
const LEGAL = ["ооо", "ао", "пао", "оао", "зао", "ип", "группа компаний", "гк"];

/**
 * Нормализация имени: нижний регистр, «ё» → «е», пунктуация → пробел, служебные
 * формы срезаны. Обязана совпадать с `normalize()` в `scripts/build_benchmarks.py`
 * — алиасы в JSON уже лежат в этой форме, и расхождение ловится тестом.
 */
export function normalizeName(raw: string): string {
  const words = raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter(Boolean);
  while (words.length > 0 && LEGAL.includes(words[0])) words.shift();
  return words.join(" ");
}

/** Запись Levels.fyi для компании снимка или `null`, если соответствия нет. */
export function benchmarkFor(file: BenchmarksFile, company: string): CompanyBench | null {
  const slug = file.aliases[normalizeName(company)];
  if (!slug) return null;
  return file.companies[slug] ?? null;
}

const SYMBOL: Record<string, string> = { RUB: "₽", EUR: "€", USD: "$", GBP: "£" };
const amount = new Intl.NumberFormat("ru-RU");

/**
 * Годовой пакет в валюте источника. Знак после числа — как в заметках vault
 * («3 683 289 ₽»), а не через `Intl` с локалью валюты: для GBP/USD русская
 * локаль даёт «£80 081», и колонка перестаёт быть читаемой по вертикали.
 */
export function formatComp(value: number, currency: string): string {
  const sign = SYMBOL[currency] ?? currency;
  return `${amount.format(Math.round(value))}\u00a0${sign}`;
}

/**
 * Строка ступеней: «E2: 1 581 026 ₽ · E3: 3 691 700 ₽».
 *
 * Двоеточие обязательно. У Ozon и X5 ступени — просто числа («17», «18»), и без
 * разделителя строка читается как одно длинное число: «17 2 014 923 ₽».
 *
 * Одна ступень может прийти двумя строками источника с разными медианами (так
 * у Ozon: два отчёта по грейду 18). Тогда печатается диапазон «18: 3 726 675–
 * 4 286 045 ₽», а не две строки «18: …· 18: …», которые читаются как опечатка,
 * и не среднее, которого в источнике нет.
 */
export function levelsLine(family: FamilyBench): string {
  const byLevel = new Map<string, number[]>();
  for (const row of family.levels) {
    const values = byLevel.get(row.level);
    if (values) values.push(row.median);
    else byLevel.set(row.level, [row.median]);
  }
  return [...byLevel.entries()]
    .map(([level, values]) => {
      if (values.length === 1) {
        return `${level}: ${formatComp(values[0], family.currency)}`;
      }
      const low = Math.min(...values);
      const high = Math.max(...values);
      return `${level}: ${formatComp(low, family.currency)}–${formatComp(high, family.currency)}`;
    })
    .join(" · ");
}

/** Строки таблицы: только те семейства, по которым у компании есть медиана. */
export function benchmarkRows(
  file: BenchmarksFile,
  bench: CompanyBench,
): { key: FamilyKey; label: string; family: FamilyBench }[] {
  const rows: { key: FamilyKey; label: string; family: FamilyBench }[] = [];
  for (const key of FAMILY_ORDER) {
    const family = bench.families[key];
    if (family) rows.push({ key, label: file.families[key], family });
  }
  return rows;
}

/**
 * «в России», «в Германии»: локация Levels.fyi приходит по-английски одной
 * строкой. Неизвестное значение возвращается как есть — врать про падеж хуже,
 * чем показать оригинал.
 */
const LOCATION_RU: Record<string, string> = {
  Russia: "в России",
  Germany: "в Германии",
  "United Kingdom": "в Великобритании",
  "United States": "в США",
  Cyprus: "на Кипре",
  Netherlands: "в Нидерландах",
  Poland: "в Польше",
};

export function locationLabel(location: string): string {
  if (!location) return "";
  return LOCATION_RU[location] ?? location;
}

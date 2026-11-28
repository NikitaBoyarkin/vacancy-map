/**
 * Поиск по вакансиям: индекс строится один раз на 579 записей, скоринг идёт на
 * каждый keystroke (≈1 мс), поэтому debounce не нужен.
 *
 * Механика портирована из `NikitaBoyarkin.github.io/src/lib/{search-rank,fuzzy,translit}.ts`
 * с двумя отличиями. Индекс клиентский — данные уже лежат в `vacancies.json`,
 * отдельный эндпоинт не нужен. И добавлены синонимы городов и фикс раскладки:
 * на русской аудитории «спб» и «fyfkbnbr» — самые частые промахи, которых
 * обычный `includes` не видит.
 *
 * Правило лестницы: литеральное совпадение всегда выше стемминга, стемминг выше
 * опечатки, опечатка выше транслита. Поэтому переусердствовавший стеммер — это
 * косметический промах, а не ложный первый результат.
 */

export type Searchable = {
  title: string;
  company: string;
  city: string;
  /** Роль, опыт, формат, грейд — подписи, которые видит пользователь. */
  tags: string[];
};

export type Prepared<T> = {
  item: T;
  title: string;
  titleWords: string[];
  titleStems: string[];
  company: string;
  companyStems: string[];
  city: string;
  cityStems: string[];
  /** «спб», «питер», «екб» — синонимы, которые не выводятся из самого названия. */
  aliases: string[];
  aliasStems: string[];
  tagWords: string[];
  tagStems: string[];
  /** Всё мета-поле одним списком: для опечатки, не для точного тира. */
  metaWords: string[];
  translitTitle: string;
  translitHay: string;
};

export type Ranked<T> = {
  items: T[];
  /** Токены, по которым реально считали: после фикса раскладки они другие. */
  tokens: string[];
};

/**
 * Нижний регистр и `ё`→`е` — единственная свёртка.
 * Намеренно НЕ `normalize('NFKD')` со снятием диакритики: он разлагает `й` на
 * `и` + бревис, после чего «май» перестаёт совпадать сам с собой и начинает
 * совпадать с «маи».
 */
export function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е");
}

/** Слова текста в нижнем регистре; пунктуация и пробелы — разделители. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/**
 * Кириллица → латиница, нижний регистр. Латинские буквы, цифры и пунктуация
 * проходят как есть, поэтому смешанная строка («CRM: когорты») выживает, а
 * запрос, уже набранный транслитом, сравнивается сам с собой.
 */
export function translitRu(value: string): string {
  let out = "";
  for (const char of value.toLowerCase()) {
    const mapped = TRANSLIT[char];
    out += mapped === undefined ? char : mapped;
  }
  return out;
}

/**
 * QWERTY → ЙЦУКЕН по физической клавише. «fyfkbnbr» → «аналитик».
 * Латинская раскладка поверх русской — не транслит: клавиша `f` даёт «а»,
 * а не «ф», поэтому `translitRu` такой запрос не спасает.
 */
const LAYOUT: Record<string, string> = {
  q: "й",
  w: "ц",
  e: "у",
  r: "к",
  t: "е",
  y: "н",
  u: "г",
  i: "ш",
  o: "щ",
  p: "з",
  "[": "х",
  "]": "ъ",
  a: "ф",
  s: "ы",
  d: "в",
  f: "а",
  g: "п",
  h: "р",
  j: "о",
  k: "л",
  l: "д",
  ";": "ж",
  "'": "э",
  z: "я",
  x: "ч",
  c: "с",
  v: "м",
  b: "и",
  n: "т",
  m: "ь",
  ",": "б",
  ".": "ю",
  "`": "ё",
};

export function layoutToRu(value: string): string {
  let out = "";
  for (const char of value.toLowerCase()) {
    const mapped = LAYOUT[char];
    out += mapped === undefined ? char : mapped;
  }
  return out;
}

/**
 * Окончания, длинные первыми — побеждает самое длинное совпадение.
 * Адъективные и причастные формы перечислены целиком («ный», «ских»): срезать
 * только хвост оставило бы «когортн», а это не основа «когорты». Ничего здесь
 * не режет слово короче четырёх букв и не срезает голый согласный, поэтому
 * «анализ» и «когорт» остаются собой. Три буквы было мало: «могила» и «могут»
 * сходились в «мог».
 */
const ENDINGS = [
  "иями",
  "ями",
  "ами",
  "ыми",
  "ими",
  "иях",
  "иям",
  "ием",
  "ого",
  "его",
  "ому",
  "ему",
  "ную",
  "юю",
  "ая",
  "яя",
  "ое",
  "ее",
  "ые",
  "ие",
  "ый",
  "ий",
  "ой",
  "ей",
  "ых",
  "их",
  "ым",
  "им",
  "ом",
  "ем",
  "ный",
  "ная",
  "ное",
  "ные",
  "ных",
  "ным",
  "ными",
  "ного",
  "ному",
  "ский",
  "ская",
  "ское",
  "ские",
  "ских",
  "ским",
  "ться",
  "тся",
  "ать",
  "ять",
  "ить",
  "еть",
  "уть",
  "ала",
  "яла",
  "ила",
  "ела",
  "ыла",
  "али",
  "яли",
  "или",
  "ели",
  "ыли",
  "ает",
  "яет",
  "ают",
  "яют",
  "ует",
  "уют",
  "ов",
  "ев",
  "ам",
  "ям",
  "ах",
  "ях",
  "ия",
  "ии",
  "ию",
  "ишь",
  "ешь",
  "ите",
  "ете",
  "ал",
  "ял",
  "ил",
  "ел",
  "ыл",
  "ат",
  "ят",
  "ут",
  "ют",
  "ит",
  "ла",
  "ло",
  "ли",
  "ую",
  "а",
  "я",
  "ы",
  "и",
  "у",
  "ю",
  "е",
  "о",
].sort((a, b) => b.length - a.length);

const CYRILLIC = /[Ѐ-ӿ]/;

/**
 * Лёгкий русский стеммер: срезать не больше одного окончания и только если
 * основа сохраняет четыре буквы. Слова короче пяти букв и латиница
 * возвращаются как есть — у трёхбуквенного русского слова нет флексии,
 * которую стоит склеивать, а латиницу резать значит ломать английские названия.
 *
 * `ё` сворачивается первым, как в `normalize`; свёртка не меняет длину, поэтому
 * проверки ниже описывают исходное слово.
 */
export function stemRu(word: string): string {
  const w = word.toLowerCase().replace(/ё/g, "е");
  if (w.length < 5 || !CYRILLIC.test(w)) return w;
  // Мягкий знак никогда не часть основы, и его снятие — уже редукция:
  // «модель» → «модел». Прогон по списку окончаний поверх срезал бы второй раз
  // и склеил несвязанные корни («постель» → «пост»).
  if (w.endsWith("ь")) return w.slice(0, -1);
  // Множественное на «-ли» теряет только «и» («детали» → «детал»): список
  // окончаний взял бы целиком «ли» и дал «дета».
  if (w.endsWith("ли")) return w.slice(0, -1);
  for (const ending of ENDINGS) {
    if (w.length - ending.length < 4) continue;
    if (w.endsWith(ending)) return w.slice(0, w.length - ending.length);
  }
  return w;
}

/** Основы слов без повторов: скоринг идёт на каждый keystroke. */
export function stemsOf(words: string[]): string[] {
  const out: string[] = [];
  for (const word of words) {
    const stem = stemRu(word);
    if (!out.includes(stem)) out.push(stem);
  }
  return out;
}

/** Правка расстоянием, если оно `<= max`; иначе `Infinity`. */
export function distanceWithin(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1, // удаление
        cur[j - 1] + 1, // вставка
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), // совпадение/замена
      );
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    // Левенштейн не убывает по строкам — выходим, как только дешёвое
    // выравнивание уже дороже бюджета.
    if (rowMin > max) return Infinity;
    prev = cur;
  }
  return prev[b.length] <= max ? prev[b.length] : Infinity;
}

/**
 * Сколько правок может позволить токен: ни одной короче четырёх символов
 * (короткий токен нечётко совпадает со всем), одна до шести, две с семи.
 */
export function typoBudget(token: string): number {
  const length = [...token].length;
  if (length >= 7) return 2;
  if (length >= 4) return 1;
  return 0;
}

// ponytail: наивный LD по словам на каждый keystroke | when: снимок вырастет
// до десятков тысяч вакансий — тогда префиксный три.
/**
 * Лучшее расстояние от `token` до любого из `words`. Слово длиннее токена
 * сравнивается ещё и по первым `token.length` символам — так опечатка внутри
 * основы достаёт до флективной формы («когорты» → «когортный»).
 */
export function bestWordIn(token: string, words: string[], max = 2): number {
  let best = max + 1;
  for (const word of words) {
    const whole = distanceWithin(token, word, Math.min(max, best - 1));
    if (whole < best) best = whole;
    if (word.length > token.length) {
      const prefix = distanceWithin(token, word.slice(0, token.length), Math.min(max, best - 1));
      if (prefix < best) best = prefix;
    }
    if (best === 0) return 0;
  }
  return best <= max ? best : Infinity;
}

/**
 * Синонимы городов, ключ — нормализованное название без скобочного уточнения.
 * Транслит их не выводит: «Санкт-Петербург» → «sankt-peterburg», а пишут «spb».
 */
const CITY_ALIASES: Record<string, string[]> = {
  москва: ["мск", "msk", "moscow"],
  "санкт-петербург": ["спб", "питер", "петербург", "spb", "piter", "petersburg"],
  екатеринбург: ["екб", "екат", "ekb"],
  "нижний новгород": ["нн"],
  новосибирск: ["новосиб", "нск"],
  "набережные челны": ["челны"],
};

function aliasesFor(city: string): string[] {
  return CITY_ALIASES[city] ?? [];
}

export function prepare<T>(item: T, fields: Searchable): Prepared<T> {
  const title = normalize(fields.title);
  const company = normalize(fields.company);
  // «Иваново (Ивановская область)» ищется как «Иваново»: слово «область» иначе
  // совпадало бы с половиной снимка.
  const city = normalize(fields.city)
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
  const tags = fields.tags.filter(Boolean).map(normalize);
  const titleWords = wordsOf(title);
  const companyWords = wordsOf(company);
  const cityWords = wordsOf(city);
  const tagWords = tags.flatMap(wordsOf);
  const aliases = aliasesFor(city);
  return {
    item,
    title,
    titleWords,
    titleStems: stemsOf(titleWords),
    company,
    companyStems: stemsOf(companyWords),
    city,
    cityStems: stemsOf(cityWords),
    aliases,
    aliasStems: stemsOf(aliases),
    tagWords,
    tagStems: stemsOf(tagWords),
    metaWords: [...companyWords, ...cityWords, ...tagWords, ...aliases],
    translitTitle: translitRu(fields.title),
    translitHay: translitRu(`${fields.company} ${city} ${tags.join(" ")}`),
  };
}

function scoreEntry<T>(entry: Prepared<T>, tokens: string[]) {
  let score = 0;
  let matched = 0;

  for (const token of tokens) {
    const stem = stemRu(token);
    let add = 0;

    // Заголовок — самый сильный сигнал: точное равенство целиком, затем основа,
    // затем префикс, затем вхождение.
    let titleAdd = 0;
    if (entry.title === token) titleAdd = 6;
    else if (entry.titleStems.includes(stem)) titleAdd = 5;
    else if (entry.title.startsWith(token)) titleAdd = 4;
    else if (entry.title.includes(token)) titleAdd = 3;
    add += titleAdd;

    let companyAdd = 0;
    if (entry.company === token) companyAdd = 3;
    else if (entry.companyStems.includes(stem)) companyAdd = 2.5;
    else if (entry.company.includes(token)) companyAdd = 2;
    add += companyAdd;

    // Синоним города выше самого города: «спб» — осознанный ввод, а не
    // случайное совпадение подстроки.
    let cityAdd = 0;
    if (entry.aliases.includes(token) || entry.aliasStems.includes(stem)) cityAdd = 4;
    else if (entry.city === token) cityAdd = 3;
    else if (entry.cityStems.includes(stem)) cityAdd = 2.5;
    else if (entry.city.includes(token)) cityAdd = 2;
    add += cityAdd;

    // Роль, опыт, формат, грейд — подписи из интерфейса.
    let tagAdd = 0;
    if (entry.tagWords.includes(token)) tagAdd = 2;
    else if (stem.length >= 3 && entry.tagStems.some((x) => x === stem || x.startsWith(stem))) {
      tagAdd = 1.5;
    } else if (entry.tagWords.some((word) => word.includes(token))) tagAdd = 1;
    add += tagAdd;

    // Опечатка закрывает дыру, но никогда не обгоняет литеральное совпадение:
    // в поле, которое уже совпало точно, бонуса нет вовсе.
    const budget = typoBudget(token);
    if (budget) {
      if (titleAdd === 0) {
        const inTitle = bestWordIn(token, entry.titleWords, budget);
        if (inTitle === 1) add += 2;
        else if (inTitle === 2) add += 1;
      }
      if (titleAdd === 0 && companyAdd === 0 && cityAdd === 0 && tagAdd === 0) {
        if (bestWordIn(token, entry.metaWords, budget) === 1) add += 1;
      }
    }

    if (add === 0) {
      // Транслит — последняя линия: «analitik» → «Аналитик». Однобуквенная
      // латинская форма совпала бы с половиной снимка.
      const latin = translitRu(token);
      if (latin.length >= 2) {
        if (entry.translitTitle === latin) add += 3;
        else if (entry.translitTitle.includes(latin)) add += 2;
        else if (entry.translitHay.includes(latin)) add += 1;
      }
    }

    if (add > 0) {
      matched += 1;
      score += add;
    }
  }

  return { score, matched };
}

function run<T>(entries: Prepared<T>[], tokens: string[]): Ranked<T> {
  const scored = entries.map((entry, index) => ({ entry, index, ...scoreEntry(entry, tokens) }));
  // Сначала AND: только если он пуст, в дело идёт частичное совпадение.
  // Многословный запрос раньше возвращал пустоту, стоило одному токену промахнуться.
  const strict = scored.filter((row) => row.matched === tokens.length);
  const hits = (strict.length ? strict : scored.filter((row) => row.matched > 0)).sort(
    (a, b) => b.score - a.score || a.index - b.index,
  );
  return { items: hits.map((row) => row.entry.item), tokens };
}

/** Токены запроса: пробелы — разделители, `ё` и регистр свёрнуты. */
export function tokenize(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .map(normalize)
    .filter(Boolean);
}

/**
 * Отсортированные совпадения. Пустой запрос возвращает исходный порядок —
 * карта сама решает, что показать.
 *
 * Фикс раскладки — один retry и только когда прямой проход пуст: иначе «BI»
 * превращался бы в «иш» и находил случайный мусор.
 */
export function rank<T>(entries: Prepared<T>[], query: string): Ranked<T> {
  const tokens = tokenize(query);
  if (!tokens.length) return { items: entries.map((entry) => entry.item), tokens: [] };

  const direct = run(entries, tokens);
  if (direct.items.length) return direct;

  if (tokens.every((token) => /^[a-z]+$/.test(token))) {
    const swapped = tokenize(layoutToRu(tokens.join(" ")));
    if (swapped.length && swapped.join(" ") !== tokens.join(" ")) {
      const retry = run(entries, swapped);
      if (retry.items.length) return retry;
    }
  }

  return direct;
}

/**
 * Нижний регистр + `ё`→`е`, по одной кодовой единице. Контракт — смещения
 * *в исходном тексте*, поэтому свёртка не меняет длину: единица заменяется
 * только если её нижний регистр сам одна единица, а астральные символы
 * (пары суррогатов) проходят нетронутыми.
 */
function foldLengthSafe(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    let lower = char.toLowerCase();
    if (lower === "ё") lower = "е";
    out += lower.length === 1 ? lower : char;
  }
  return out;
}

const WORD = /[\p{L}\p{N}]+/gu;

/**
 * Смещения `[start, end)` в исходном `text`, которые нужно подсветить:
 * по возрастанию и без пересечений. UI превращает их в `<mark>` через
 * `textContent`, никогда через HTML, — наружу уходят только числа, поэтому
 * разметку здесь вставить неоткуда.
 *
 * Слово подсвечивается целиком, если в нём есть токен либо основа токена —
 * префикс основы слова. Именно так «выбросы» подсвечивает «выбросам», чего
 * поиск по вхождению не видит.
 */
export function highlightRanges(text: string, tokens: string[]): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  const folded = foldLengthSafe(text);
  for (const token of tokens) {
    const foldedToken = foldLengthSafe(token);
    // Однобуквенный токен подсвечивал бы каждую вторую букву.
    if (foldedToken.length < 2) continue;
    let from = 0;
    for (;;) {
      const at = folded.indexOf(foldedToken, from);
      if (at === -1) break;
      spans.push([at, at + foldedToken.length]);
      // Шаг на одну единицу, а не на длину токена: перекрытия тоже считаются.
      from = at + 1;
    }
    const stem = stemRu(foldedToken);
    if (stem.length >= 3) {
      WORD.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = WORD.exec(folded))) {
        if (stemRu(match[0]).startsWith(stem)) spans.push([match.index, match.index + match[0].length]);
      }
    }
  }
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of spans) {
    const last = merged[merged.length - 1];
    // Пересечение (или повтор токена) расширяет открытый диапазон.
    if (last && start < last[1]) {
      if (end > last[1]) last[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

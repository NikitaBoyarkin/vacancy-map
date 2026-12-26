/**
 * Поиск по вакансиям: индекс собирается один раз на весь снимок, скоринг
 * идёт на каждый keystroke (5–9 мс на полном снимке), поэтому поле в `map.ts`
 * стоит под дебаунсом 90 мс. Индекс клиентский — данные уже лежат в
 * `vacancies.json`, отдельный эндпоинт не нужен.
 *
 * Механика портирована из `NikitaBoyarkin.github.io/src/lib/{search-rank,fuzzy,translit}.ts`
 * и расширена тем, чего у справочника статей не было: синонимы городов, форматов
 * и грейдов, фикс раскладки, разбиение токена по пунктуации, коррекция опечаток
 * по словарю индекса и транслит с `x↔ks`.
 *
 * Правило лестницы: литеральное совпадение всегда выше стемминга, стемминг выше
 * опечатки, опечатка выше транслита. Поэтому переусердствовавший стеммер — это
 * косметический промах, а не ложный первый результат.
 *
 * Правило ступеней: пока прямой проход находит достаточно и каждый токен
 * зацепился буквально, запрос не трогают. Дальше — по одной ступени на промах:
 * раскладка (латиница вместо кириллицы), синонимы (грейд, формат, старое имя
 * компании, русское имя технологии), коррекция опечатки по словарю, разбиение
 * токена по пунктуации. Ступень «исправь» включается по буквальному промаху
 * токена (нет ни одного точного совпадения и есть бюджет правки) — не по числу
 * найденных строк: нечёткий проход на настоящем снимке даёт их сотни, и порог
 * «меньше пяти» не срабатывал никогда. Ступень «расширь» дополнительно
 * включается, когда у токена нет ни одного буквального совпадения: иначе шум
 * опечаток блокирует единственную правильную догадку.
 */

export type Searchable = {
  title: string;
  company: string;
  city: string;
  /** Роль, опыт, формат, грейд — подписи, которые видит пользователь. */
  tags: string[];
  /**
   * Навыки из карточки (`key_skills`). В разметке не показываются: это слова
   * объявления, а не подпись строки. Нужны, чтобы «airflow» или «jira» находили
   * вакансию, где технология названа только в карточке.
   */
  skills?: string[];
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
  /** Подписи одной строкой с одним видом тире: «3-6» ищется как «3–6 лет». */
  tagText: string;
  /** Навыки карточки словами: отдельный тир ниже подписей, выше опечатки. */
  skillWords: string[];
  skillStems: string[];
  /** Всё мета-поле одним списком: для опечатки и словаря, не для точного тира. */
  metaWords: string[];
  translitTitle: string;
  translitHay: string;
};

export type Ranked<T> = {
  items: T[];
  /** Токены, по которым реально считали: после коррекции они другие. */
  tokens: string[];
  /**
   * Запрос, который отработал вместо набранного. Не `undefined` только там, где
   * пользователю стоит об этом сказать: опечатка, раскладка, синоним. Разбиение
   * по дефису сюда не попадает — это те же слова, что он написал.
   */
  corrected?: string;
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

/**
 * Все виды тире в один дефис. В снимке опыт записан как «3–6 лет» (короткое
 * тире), а на клавиатуре набирают «3-6»; без свёртки это два разных токена и
 * вторая запись находила ноль.
 */
export function foldDashes(value: string): string {
  return value.replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-");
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
 * Транслит для сравнения с вводом на латинице: плюс `x`→`ks`.
 * Схема транслита даёт `Яндекс` → `yandeks`, а пишут `yandex`; посимвольная
 * замена `кс` на `x` не работает, поэтому обе стороны свёрнуты в `ks` —
 * `yandex` и `yandeks` встречаются, `alex` не ломается.
 */
export function latinFold(value: string): string {
  return translitRu(value).replace(/x/g, "ks");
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
  const n = b.length;
  if (Math.abs(a.length - n) > max) return Infinity;
  let prev = new Int32Array(n + 1);
  let cur = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const del = prev[j] + 1; // удаление
      const ins = cur[j - 1] + 1; // вставка
      const sub = prev[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1); // совпадение/замена
      const value = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
      cur[j] = value;
      if (value < rowMin) rowMin = value;
    }
    // Левенштейн не убывает по строкам — выходим, как только дешёвое
    // выравнивание уже дороже бюджета.
    if (rowMin > max) return Infinity;
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  const last = prev[n];
  return last <= max ? last : Infinity;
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
  return bestWordInWords(token, words, max, new Map());
}

/**
 * Тот же поиск, но с общим кэшем расстояний до слов на весь `run` одного
 * токена: `metaWords` соседних вакансий повторяются (роль, город, опыт,
 * компания), и без кэша один и тот же `distanceWithin` считается сотни раз.
 */
function bestWordInWords(
  token: string,
  words: string[],
  max: number,
  cache: Map<string, number>,
): number {
  let best = max + 1;
  const tokenLength = token.length;
  for (const word of words) {
    let whole = cache.get(word);
    if (whole === undefined) {
      whole = distanceWithin(token, word, max);
      cache.set(word, whole);
    }
    if (whole < best) best = whole;
    if (word.length > tokenLength) {
      const prefixWord = word.slice(0, tokenLength);
      let prefix = cache.get(prefixWord);
      if (prefix === undefined) {
        prefix = distanceWithin(token, prefixWord, max);
        cache.set(prefixWord, prefix);
      }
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

/**
 * Синонимы запроса, ключ — основа слова. Отдельная ступень, которая включается
 * только на «тонком» наборе (меньше пяти совпадений) и только добавляет
 * результаты к буквальным, не заменяя их: «мидл» находит одну вакансию со
 * словом «мидл» в заголовке, и за ней идут все middle. На полном наборе
 * расширение не запускается, поэтому «мид» (18 настоящих совпадений) не уезжает
 * в «middle».
 *
 * Пары здесь только межъязыковые и словарные: «сеньор» не выводится из
 * «senior» ни транслитом, ни опечаткой, а «удаленка» и «тинькофф» не встречаются
 * в индексе ни разу.
 */
const SYNONYMS: Record<string, string> = {
  сеньор: "senior",
  синьор: "senior",
  мидл: "middle",
  джуниор: "junior",
  джун: "junior",
  джуниорск: "junior",
  тимлид: "lead",
  удаленк: "удалённо",
  дистант: "удалённо",
  дистанционк: "удалённо",
  remote: "удалённо",
  office: "офис",
  hybrid: "гибрид",
  marketplace: "маркетплейс",
  fintech: "финтех",
  гибридк: "гибрид",
  тинькофф: "т-банк",
  тинек: "т-банк",
  tinkoff: "т-банк",
  продакт: "продуктовый",
  интерншип: "стажер",
  // Технологии: в объявлении стоит латинское название, в строке поиска —
  // русское. Транслит их не сводит («эксель» → «eksel», а в индексе «Excel»),
  // поэтому пара нужна руками. Ключ — основа, как её даёт `stemRu`: «эксель» →
  // «эксел», «постгреса» → «постгрес».
  питон: "python",
  пайтон: "python",
  эксел: "excel",
  постгрес: "postgres",
  кликхаус: "clickhouse",
  саентист: "scientist",
  сайентист: "scientist",
  // Обратная сторона: термин набрали латиницей, а в названии он по-русски.
  dashboard: "дашборд",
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
  const skillWords = (fields.skills ?? []).flatMap(wordsOf);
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
    tagText: foldDashes(tags.join(" · ")),
    skillWords,
    skillStems: stemsOf(skillWords),
    metaWords: [...companyWords, ...cityWords, ...tagWords, ...skillWords, ...aliases],
    translitTitle: latinFold(fields.title),
    translitHay: latinFold(
      `${fields.company} ${city} ${tags.join(" ")}${skillWords.length ? ` ${fields.skills?.join(" ")}` : ""}`,
    ),
  };
}

/** Подстрокой ищутся только токены от трёх символов: «нн» иначе находит «онлайн». */
const SUBSTRING_MIN = 3;
/** Префиксом — от двух: «в» иначе совпадает с первым словом половины заголовков. */
const PREFIX_MIN = 2;
/** Больше шести токенов запрос не различит: цена растёт, точность — нет. */
const MAX_TOKENS = 6;

/**
 * Можно ли искать этот токен вхождением в поле. Двухбуквенные латинские
 * термины («bi», «ml») границу слова получают даром: `wordsOf` режет по
 * пунктуации, и «BI-аналитик» даёт слово `bi`. Подстрокой их пускать нельзя —
 * `go` находил «gosuslugi» и «Google», `ab` — «Reliability», `ci` —
 * «Scientist», `le` — «lead» и «middle» сразу.
 */
function inField(len: number): boolean {
  return len >= SUBSTRING_MIN;
}

type TokenInfo = {
  token: string;
  stem: string;
  len: number;
  budget: number;
};

/** Всё, что зависит только от токена, считается один раз на запрос. */
function tokenInfos(tokens: string[]): TokenInfo[] {
  return tokens.map((token) => ({
    token,
    stem: stemRu(token),
    len: [...token].length,
    budget: typoBudget(token),
  }));
}

type EntryScore = { score: number; matched: number; native: boolean[] };

/** Строка прогона: чем считается релевантность и в каком порядке идёт список. */
type Row<T> = EntryScore & { entry: Prepared<T>; index: number };

/**
 * Один порядок на все прогоны: больше совпавших токенов, затем сила совпадения,
 * затем исходный порядок. Стабильный `index` в конце — не формальность: без
 * него равные строки переставлялись бы при каждом keystroke.
 */
function byStrength<T>(a: Row<T>, b: Row<T>): number {
  return b.matched - a.matched || b.score - a.score || a.index - b.index;
}

function scoreEntry<T>(
  entry: Prepared<T>,
  infos: TokenInfo[],
  typoCaches?: Map<string, number>[],
): EntryScore {
  let score = 0;
  let matched = 0;
  const native: boolean[] = [];

  for (let infoIndex = 0; infoIndex < infos.length; infoIndex += 1) {
    const { token, stem, len, budget } = infos[infoIndex];
    let add = 0;

    // Заголовок — самый сильный сигнал: точное равенство целиком, затем основа,
    // затем префикс, затем вхождение.
    let titleAdd = 0;
    if (entry.title === token) titleAdd = 6;
    else if (entry.titleStems.includes(stem)) titleAdd = 5;
    else if (len >= PREFIX_MIN && entry.title.startsWith(token)) titleAdd = 4;
    else if (inField(len) && entry.title.includes(token)) titleAdd = 3;
    add += titleAdd;

    let companyAdd = 0;
    if (entry.company === token) companyAdd = 3;
    else if (entry.companyStems.includes(stem)) companyAdd = 2.5;
    else if (inField(len) && entry.company.includes(token)) companyAdd = 2;
    add += companyAdd;

    // Синоним города выше самого города: «спб» — осознанный ввод, а не
    // случайное совпадение подстроки.
    let cityAdd = 0;
    if (entry.aliases.includes(token) || entry.aliasStems.includes(stem)) cityAdd = 4;
    else if (entry.city === token) cityAdd = 3;
    else if (entry.cityStems.includes(stem)) cityAdd = 2.5;
    else if (inField(len) && entry.city.includes(token)) cityAdd = 2;
    add += cityAdd;

    // Роль, опыт, формат, грейд — подписи из интерфейса.
    let tagAdd = 0;
    if (entry.tagWords.includes(token)) tagAdd = 2;
    else if (stem.length >= 3 && entry.tagStems.some((x) => x === stem || x.startsWith(stem))) {
      tagAdd = 1.5;
    } else if (inField(len) && entry.tagWords.some((word) => word.includes(token))) {
      tagAdd = 1;
    }
    // Диапазон опыта живёт в подписи одним куском («3–6 лет»), а словами —
    // двумя числами. «3-6» поэтому ищется по строке тегов, а не по словам.
    if (!tagAdd && len >= 3 && token.includes("-") && entry.tagText.includes(token)) tagAdd = 2;
    add += tagAdd;

    // Навыки из карточки: тот же тир, что и подписи, но ниже — это слова
    // объявления, а не подпись строки. Слово целиком важнее основы, основа
    // важнее вхождения: «sql» ищет и «SQL», и «MS SQL».
    let skillAdd = 0;
    if (entry.skillWords.includes(token)) skillAdd = 1.5;
    else if (stem.length >= 3 && entry.skillStems.some((x) => x === stem || x.startsWith(stem)))
      skillAdd = 1.25;
    else if (inField(len) && entry.skillWords.some((word) => word.includes(token)))
      skillAdd = 1;
    add += skillAdd;

    const nativeHit = titleAdd + companyAdd + cityAdd + tagAdd + skillAdd > 0;

    // Опечатка закрывает дыру, но никогда не обгоняет литеральное совпадение:
    // в поле, которое уже совпало точно, бонуса нет вовсе.
    if (budget) {
      const cache = typoCaches?.[infoIndex] ?? new Map<string, number>();
      if (titleAdd === 0) {
        const inTitle = bestWordInWords(token, entry.titleWords, budget, cache);
        if (inTitle === 1) add += 2;
        else if (inTitle === 2) add += 1;
      }
      if (!nativeHit) {
        if (bestWordInWords(token, entry.metaWords, budget, cache) === 1) add += 1;
      }
    }

    if (add === 0) {
      // Транслит — последняя линия: «analitik» → «Аналитик». Двухбуквенная
      // латинская форма сравнивается только целиком: «на» в транслите даёт
      // «na», а «na» есть в половине заголовков («analitik»), и подстрочный
      // тир возвращал весь снимок на запрос «на удаленке».
      const latin = latinFold(token);
      if (latin.length >= 2) {
        if (entry.translitTitle === latin) add += 3;
        else if (latin.length >= 3 && entry.translitTitle.includes(latin)) add += 2;
        else if (latin.length >= 3 && entry.translitHay.includes(latin)) add += 1;
      }
    }

    if (add > 0) {
      matched += 1;
      score += add;
    }
    native.push(nativeHit);
  }

  return { score, matched, native };
}

/**
 * Прогон одного набора токенов. `nativeCounts` — сколько записей совпало с
 * каждым токеном *буквально*; нулевой счётчик означает, что токен попал в
 * результат только опечаткой или транслитом, и его стоит исправить.
 *
 * `rows` возвращаются наружу, потому что слияние со ступенью синонимов не может
 * быть конкатенацией: расширенный прогон даёт более сильные совпадения, и список
 * надо пересобрать по счёту, а не приставить в хвост.
 */
function run<T>(
  entries: Prepared<T>[],
  tokens: string[],
): { items: T[]; nativeCounts: number[]; rows: Row<T>[] } {
  const infos = tokenInfos(tokens);
  const typoCaches = infos.map(() => new Map<string, number>());
  const nativeCounts = tokens.map(() => 0);
  const scored = entries.map((entry, index) => {
    const row = scoreEntry(entry, infos, typoCaches);
    row.native.forEach((hit, i) => {
      if (hit) nativeCounts[i] += 1;
    });
    return { entry, index, ...row };
  });
  // Сначала AND: только если он пуст, в дело идёт частичное совпадение.
  // Многословный запрос раньше возвращал пустоту, стоило одному токену промахнуться.
  const strict = scored.filter((row) => row.matched === tokens.length);
  const hits = (strict.length ? strict : scored.filter((row) => row.matched > 0)).sort(byStrength);
  return {
    items: hits.map((row) => row.entry.item),
    nativeCounts,
    rows: hits,
  };
}

/**
 * Словарь индекса — все слова заголовков и мета-полей со счётчиком записей.
 * Собирается только на «тонком» запросе: обычный проход его не трогает.
 */
function buildVocabulary<T>(entries: Prepared<T>[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const word of [...entry.titleWords, ...entry.metaWords]) {
      if (seen.has(word)) continue;
      seen.add(word);
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Бюджет коррекции строже обычной опечатки: там промах стоит одного места в
 * списке, здесь — всего запроса. Восьмибуквенное «проджект» лежит на расстоянии
 * двух правок от «продукт», и с общим бюджетом оно превращалось в продуктовых
 * аналитиков, теряя свои три настоящих совпадения.
 */
function correctionBudget(token: string): number {
  const length = [...token].length;
  if (length >= 9) return 2;
  if (length >= 4) return 1;
  return 0;
}

/**
 * Ближайшее слово индекса для токена без единого буквального совпадения.
 * Три ограничения держат коррекцию от выдумывания: та же первая буква (опечатка
 * редко в первой), слово встречается минимум в двух записях (редкое — плохая
 * подсказка), расстояние в пределах бюджета токена.
 */
function correctToken(token: string, vocabulary: Map<string, number>): string | null {
  const budget = correctionBudget(token);
  if (!budget) return null;
  let best: { word: string; distance: number; weight: number } | null = null;
  for (const [word, weight] of vocabulary) {
    if (weight < 2 || word[0] !== token[0]) continue;
    const distance = distanceWithin(token, word, budget);
    if (distance === Infinity || distance === 0) continue;
    if (
      !best ||
      distance < best.distance ||
      (distance === best.distance && weight > best.weight)
    ) {
      best = { word, distance, weight };
    }
  }
  return best ? best.word : null;
}

function splitTokens(tokens: string[]): string[] | null {
  const parts: string[] = [];
  let changed = false;
  for (const token of tokens) {
    const pieces = token.split(/[-/|,;:()[\]«»"]+/u).filter(Boolean);
    if (pieces.length > 1) {
      changed = true;
      parts.push(...pieces);
    } else {
      parts.push(token);
    }
  }
  return changed && parts.length ? parts : null;
}

function synonymTokens(tokens: string[]): { tokens: string[]; display: string[] } | null {
  let changed = false;
  const display = tokens.map((token) => {
    const mapped = SYNONYMS[stemRu(token)];
    if (!mapped) return token;
    changed = true;
    return mapped;
  });
  // В индекс уходит свёрнутая форма, пользователю показывается написанная:
  // «удалённо», а не «удаленно».
  return changed ? { tokens: display.map(normalize), display } : null;
}

/**
 * Предлоги и союзы: в многословном запросе они ничего не различают, а
 * «на удаленке» из-за «на» сужался до заголовков, где это слово стоит отдельно,
 * и отдавал 18 записей вместо 189 удалённых.
 */
const STOP = new Set([
  "на",
  "в",
  "во",
  "с",
  "со",
  "у",
  "о",
  "об",
  "обо",
  "по",
  "для",
  "и",
  "или",
  "не",
  "до",
  "от",
  "при",
  "за",
  "к",
  "ко",
  "же",
  "а",
  "но",
  "что",
  "как",
  "где",
  "ли",
  "это",
]);

/** Токены запроса: пробелы — разделители, `ё`, регистр и вид тире свёрнуты. */
export function tokenize(query: string): string[] {
  const all = foldDashes(query.trim())
    .split(/\s+/)
    .map(normalize)
    .filter(Boolean);
  // Однобуквенные токены — предлоги («в», «с», «у»), а не запрос: «в офисе»
  // ими сужался до заголовков, где встречается слово «в», и отдавал 24 записи
  // вместо 484 офисных. Если весь запрос из служебных слов, оставляем как есть.
  // Потолок — ПОСЛЕ выброса служебных: иначе «и в на с у о по аналитик»
  // занимал шесть мест предлогами и терял единственное значимое слово.
  const meaningful = all.filter((token) => [...token].length > 1 && !STOP.has(token));
  return (meaningful.length ? meaningful : all).slice(0, MAX_TOKENS);
}

/** Меньше этого числа буквальных совпадений запрос считается «тонким». */
const THIN_RESULTS = 5;
/**
 * Ступень раскладки трогает только токены от четырёх символов: «dbt», «sql»,
 * «bi» — настоящие термины, а не промах по клавишам.
 */
const LAYOUT_MIN = 4;
/**
 * И не меньше двух записей на выходе. Одна случайная — это уже не
 * доказательство: «dbt» превращалось в «вие» и находило ровно одну вакансию со
 * словом «reviews» (транслит даёт «vie»), после чего плашка честно сообщала
 * «показали по запросу „вие"».
 */
const LAYOUT_RESULTS = 2;

function result<T>(
  items: T[],
  tokens: string[],
  typed: string[],
  announce: boolean,
): Ranked<T> {
  const effective = tokens.join(" ");
  const changed = announce && effective !== typed.join(" ");
  return { items, tokens, corrected: changed ? effective : undefined };
}

/**
 * Слияние двух прогонов по счёту. Конкатенация здесь — ошибка: расширенный
 * прогон сильнее, когда прямой набор набрался одними опечатками, а приставленный
 * в хвост он не поднимает ни одного правильного результата наверх.
 */
function mergeRuns<T>(...runs: Row<T>[][]): T[] {
  const best = new Map<Prepared<T>, Row<T>>();
  for (const rows of runs) {
    for (const row of rows) {
      const prev = best.get(row.entry);
      if (!prev || byStrength(row, prev) < 0) best.set(row.entry, row);
    }
  }
  return [...best.values()].sort(byStrength).map((row) => row.entry.item);
}

/**
 * Отсортированные совпадения. Пустой запрос возвращает исходный порядок —
 * карта сама решает, что показать.
 *
 * Лестница идёт от «исправь запрос» к «расширь запрос». Ступень «исправь»
 * (опечатка) включается по буквальному промаху токена — нет ни одного точного
 * совпадения и есть бюджет правки; порог «меньше пяти строк» для неё не годится,
 * потому что нечёткий проход сам же и набирает сотни строк. Ступень «расширь»
 * (синонимы) включается на тонком наборе и тогда, когда у токена нет ни одного
 * буквального совпадения: иначе шум опечаток блокирует единственную правильную
 * догадку — «продакт» находил 184 вакансии со словом «продукт» и так и не
 * добирался до «продуктового».
 */
export function rank<T>(entries: Prepared<T>[], query: string): Ranked<T> {
  const typed = tokenize(query);
  if (!typed.length) return { items: entries.map((entry) => entry.item), tokens: [] };

  const direct = run(entries, typed);
  const thin = direct.items.length < THIN_RESULTS;
  // Ни одного буквального совпадения хотя бы у одного токена: набор собран
  // опечатками и транслитом, и догадка о синониме тут дороже молчания.
  const nativeGap = direct.nativeCounts.some((count) => count === 0);

  // 1. Раскладка. Латинский токен без единого буквального совпадения почти
  //    всегда набран в QWERTY поверх ЙЦУКЕН. Считаем по `nativeCounts`, а не по
  //    пустоте результата: опечаточные совпадения на латинице иначе блокировали
  //    бы починку.
  if (
    typed.every((token) => /^[a-z0-9]+$/.test(token) && token.length >= LAYOUT_MIN) &&
    direct.nativeCounts.every((n) => n === 0)
  ) {
    const swapped = tokenize(layoutToRu(typed.join(" ")));
    if (swapped.length && swapped.join(" ") !== typed.join(" ")) {
      const retry = run(entries, swapped);
      if (retry.items.length >= LAYOUT_RESULTS) return result(retry.items, swapped, typed, true);
    }
  }

  if (thin || nativeGap) {
    // 2. Синонимы. Запрос здесь не исправляется, а расширяется, поэтому
    //    результат прямого прохода остаётся в списке, а расширенный
    //    подмешивается к нему по счёту: «продакт» поднимает «продуктового
    //    аналитика» наверх, но не выбрасывает записи со словом «продукт».
    //    На полном и чистом наборе ступень не запускается, и «лид» остаётся
    //    четырьмя настоящими «лидами», а не восемью «lead».
    const synonyms = synonymTokens(typed);
    if (synonyms) {
      const mapped = [...synonyms.tokens];
      const display = [...synonyms.display];
      // Токен, которого синоним не касается и который буквально не нашёлся,
      // чиним тем же словарём здесь же. Иначе объявленная строка остаётся с
      // опечаткой: «сеньор аналатик» показывал «senior аналатик».
      const gaps = typed.map(
        (token, i) =>
          mapped[i] === typed[i] &&
          direct.nativeCounts[i] === 0 &&
          correctionBudget(token) > 0,
      );
      if (gaps.some(Boolean)) {
        const vocabulary = buildVocabulary(entries);
        gaps.forEach((gap, i) => {
          if (!gap) return;
          const fixed = correctToken(typed[i], vocabulary);
          if (!fixed) return;
          mapped[i] = fixed;
          display[i] = fixed;
        });
      }
      const retry = run(entries, mapped);
      if (retry.items.length) {
        return {
          items: mergeRuns(direct.rows, retry.rows),
          tokens: [...new Set([...typed, ...mapped])],
          corrected: display.join(" "),
        };
      }
    }
  }

  {
    // 3. Опечатка. Условие — не «мало строк»: нечёткий проход даёт на настоящем
    //    снимке сотни строк, поэтому `thin` по результату включал эту ступень
    //    только на игрушечных наборах, а «аналатик» возвращал 659 вакансий и
    //    молчал об исправлении. Считаем по буквальному промаху: у токена нет ни
    //    одного точного совпадения и есть бюджет правки.
    const fixable = typed.map(
      (token, i) => direct.nativeCounts[i] === 0 && correctionBudget(token) > 0,
    );
    if (fixable.some(Boolean)) {
      const vocabulary = buildVocabulary(entries);
      const corrected = typed.map((token, i) =>
        fixable[i] ? (correctToken(token, vocabulary) ?? token) : token,
      );
      if (corrected.some((token, i) => token !== typed[i])) {
        const fixed = run(entries, corrected);
        if (fixed.items.length) return result(fixed.items, corrected, typed, true);
      }
    }
  }

  if (direct.items.length) return result(direct.items, typed, typed, false);

  // 4. Пунктуация внутри токена: «продакт-менеджер», «дата-инженер». Целый
  //    токен проверен выше и не нашёлся, значит дефис здесь разделитель, а не
  //    часть слова. О едином запросе не сообщаем: это те же слова.
  const parts = splitTokens(typed);
  if (parts) {
    const split = run(entries, parts);
    if (split.items.length) return result(split.items, parts, typed, false);
  }

  return result(direct.items, typed, typed, false);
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
 * Текст в латинской свёртке плюс карта «смещение в свёртке → смещение в
 * оригинале». Свёртка меняет длину (ж→zh, щ→shch, x→ks), поэтому подсветить
 * транслитное совпадение можно только через такую карту: без неё `analitik`
 * находил 651 вакансию и не подсвечивал ни одной.
 */
function latinFoldMapped(text: string): { folded: string; map: number[] } {
  let folded = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const piece = latinFold(text[i]);
    for (let j = 0; j < piece.length; j++) map.push(i);
    folded += piece;
  }
  return { folded, map };
}

/**
 * Смещения `[start, end)` в исходном `text`, которые нужно подсветить:
 * по возрастанию и без пересечений. UI превращает их в `<mark>` через
 * `textContent`, никогда через HTML, — наружу уходят только числа, поэтому
 * разметку здесь вставить неоткуда.
 *
 * Слово подсвечивается целиком, если в нём есть токен либо основа токена —
 * префикс основы слова. Именно так «выбросы» подсвечивает «выбросам», чего
 * поиск по вхождению не видит. Латинский токен дополнительно ищется в
 * транслите текста.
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
    // Транслитное совпадение: токен на латинице против кириллицы в тексте.
    // Ищем только для латинских токенов — иначе русское слово подсветилось бы
    // вторым проходом по тем же местам.
    if (/[a-z]/.test(foldedToken)) {
      const latin = latinFold(foldedToken);
      if (latin.length >= 2) {
        const { folded: hay, map } = latinFoldMapped(text);
        let cursor = 0;
        for (;;) {
          const at = hay.indexOf(latin, cursor);
          if (at === -1) break;
          const start = map[at];
          const last = map[at + latin.length - 1];
          if (start !== undefined && last !== undefined) spans.push([start, last + 1]);
          cursor = at + 1;
        }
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

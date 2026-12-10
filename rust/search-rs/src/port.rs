//! The Rust port of `src/lib/search.ts`.
//!
//! Behaviour is the source function's, line for line: the same ladder of passes
//! (literal → stem → typo → translit), the same tie-break (matched tokens, then
//! strength, then original order) and the same corrections. `rust-anything diff`
//! replays the recorded cases against this file; `tests/search-engine.test.ts`
//! compares it with the TypeScript original over the whole snapshot.
//!
//! Two entry points:
//!   - `rank(entries, query)` keeps the TypeScript signature for the recorded
//!     cases: the entries arrive already prepared, as JSON.
//!   - `SearchEngine` keeps the prepared rows in wasm memory, so a keystroke
//!     sends one query string and a mask of allowed rows instead of a megabyte
//!     of index JSON. `map.ts` uses this one.

#![forbid(unsafe_code)]

use std::collections::HashMap;

use serde_json::{Value, json};

/// Одна вакансия, подготовленная к скорингу. Поле в точности повторяет
/// `Prepared<T>` из `src/lib/search.ts`, чтобы записанные кейсы читались как есть.
#[derive(Clone, Debug)]
pub struct Prepared {
    pub item: Value,
    pub title: String,
    pub title_words: Vec<String>,
    pub title_stems: Vec<String>,
    pub company: String,
    pub company_stems: Vec<String>,
    pub city: String,
    pub city_stems: Vec<String>,
    pub aliases: Vec<String>,
    pub alias_stems: Vec<String>,
    pub tag_words: Vec<String>,
    pub tag_stems: Vec<String>,
    pub tag_text: String,
    pub skill_words: Vec<String>,
    pub skill_stems: Vec<String>,
    pub meta_words: Vec<String>,
    pub translit_title: String,
    pub translit_hay: String,
    /// Те же слова в UTF-16: сравнение идёт по тем же единицам, что `a[i]` в JS.
    pub title_words16: Vec<Vec<u16>>,
    pub meta_words16: Vec<Vec<u16>>,
}

/// Поля `Prepared` в порядке объявления TS: `prepare` отдаёт ровно такой объект.
const PREPARED_FIELDS: [&str; 18] = [
    "item",
    "title",
    "titleWords",
    "titleStems",
    "company",
    "companyStems",
    "city",
    "cityStems",
    "aliases",
    "aliasStems",
    "tagWords",
    "tagStems",
    "tagText",
    "skillWords",
    "skillStems",
    "metaWords",
    "translitTitle",
    "translitHay",
];

impl Prepared {
    /// Кэш UTF-16-слов: скоринг идёт на каждый keystroke, кодировать заново нельзя.
    fn freeze_units(&mut self) {
        self.title_words16 = self.title_words.iter().map(|w| units(w)).collect();
        self.meta_words16 = self.meta_words.iter().map(|w| units(w)).collect();
    }

    fn from_value(value: &Value) -> Result<Prepared, String> {
        let field = |name: &str| -> Result<String, String> {
            value
                .get(name)
                .and_then(Value::as_str)
                .map(|text| text.to_string())
                .ok_or_else(|| format!("TypeError: entry.{name} is not a string"))
        };
        let list = |name: &str| -> Result<Vec<String>, String> {
            value
                .get(name)
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .map(|item| item.as_str().unwrap_or_default().to_string())
                        .collect()
                })
                .ok_or_else(|| format!("TypeError: entry.{name} is not an array"))
        };
        let mut row = Prepared {
            item: value.get("item").cloned().unwrap_or(Value::Null),
            title: field("title")?,
            title_words: list("titleWords")?,
            title_stems: list("titleStems")?,
            company: field("company")?,
            company_stems: list("companyStems")?,
            city: field("city")?,
            city_stems: list("cityStems")?,
            aliases: list("aliases")?,
            alias_stems: list("aliasStems")?,
            tag_words: list("tagWords")?,
            tag_stems: list("tagStems")?,
            tag_text: field("tagText")?,
            skill_words: list("skillWords")?,
            skill_stems: list("skillStems")?,
            meta_words: list("metaWords")?,
            translit_title: field("translitTitle")?,
            translit_hay: field("translitHay")?,
            title_words16: Vec::new(),
            meta_words16: Vec::new(),
        };
        row.freeze_units();
        Ok(row)
    }

    fn to_value(&self) -> Value {
        let strings = |items: &[String]| Value::Array(items.iter().cloned().map(Value::String).collect());
        let mut out = serde_json::Map::with_capacity(PREPARED_FIELDS.len());
        out.insert("item".into(), self.item.clone());
        out.insert("title".into(), Value::String(self.title.clone()));
        out.insert("titleWords".into(), strings(&self.title_words));
        out.insert("titleStems".into(), strings(&self.title_stems));
        out.insert("company".into(), Value::String(self.company.clone()));
        out.insert("companyStems".into(), strings(&self.company_stems));
        out.insert("city".into(), Value::String(self.city.clone()));
        out.insert("cityStems".into(), strings(&self.city_stems));
        out.insert("aliases".into(), strings(&self.aliases));
        out.insert("aliasStems".into(), strings(&self.alias_stems));
        out.insert("tagWords".into(), strings(&self.tag_words));
        out.insert("tagStems".into(), strings(&self.tag_stems));
        out.insert("tagText".into(), Value::String(self.tag_text.clone()));
        out.insert("skillWords".into(), strings(&self.skill_words));
        out.insert("skillStems".into(), strings(&self.skill_stems));
        out.insert("metaWords".into(), strings(&self.meta_words));
        out.insert("translitTitle".into(), Value::String(self.translit_title.clone()));
        out.insert("translitHay".into(), Value::String(self.translit_hay.clone()));
        Value::Object(out)
    }
}

fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// `\s` в JS: пробельные символы плюс BOM, которого нет в `char::is_whitespace`.
fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'..='\u{000D}'
            | ' '
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

/// `String.prototype.trim` в JS, а не `str::trim()`: BOM снимается только там.
fn js_trim(text: &str) -> &str {
    text.trim_matches(is_js_space)
}

/// Длина в единицах UTF-16, как `String.length` в JS.
fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Порядковый счётчик кодовых точек, как `[...token].length`.
fn chars_len(text: &str) -> usize {
    text.chars().count()
}

/// Port of `normalize` (`src/lib/search.ts:75`).
pub fn normalize(value: String) -> Result<String, String> {
    Ok(fold_yo(&value.to_lowercase()))
}

/// `ё`→`е` после приведения регистра: `toLowerCase` её не сворачивает.
fn fold_yo(text: &str) -> String {
    text.replace('ё', "е")
}

/// Port of `foldDashes` (`src/lib/search.ts:84`).
pub fn fold_dashes(value: String) -> Result<String, String> {
    Ok(fold_dashes_inner(&value))
}

fn fold_dashes_inner(value: &str) -> String {
    value
        .chars()
        .map(|c| match c {
            '\u{2010}'..='\u{2015}' | '\u{2212}' => '-',
            other => other,
        })
        .collect()
}

/// Буква или цифра в смысле `\p{L}` и `\p{N}` из JS. `char::is_alphanumeric`
/// берёт шире: диакритика и огласовки, которые JS считает разделителями.
fn is_word_char(c: char) -> bool {
    if c.is_ascii_alphanumeric() {
        return true;
    }
    c.is_alphanumeric() && !is_combining(c)
}

/// Комбинирующие знаки `\p{M}` — в JS они не часть `\w`-слова.
fn is_combining(c: char) -> bool {
    matches!(
        c as u32,
        0x0300..=0x036F
            | 0x0483..=0x0489
            | 0x0591..=0x05BD
            | 0x0610..=0x061A
            | 0x064B..=0x065F
            | 0x0670
            | 0x06D6..=0x06DC
            | 0x0900..=0x0903
            | 0x093A..=0x094F
            | 0x0E31
            | 0x0E34..=0x0E3A
            | 0x1AB0..=0x1AFF
            | 0x1DC0..=0x1DFF
            | 0x20D0..=0x20F0
            | 0xFE20..=0xFE2F
    )
}

/// Port of `wordsOf` (`src/lib/search.ts:89`).
pub fn words_of(text: String) -> Result<Vec<String>, String> {
    Ok(words_of_inner(&text))
}

fn words_of_inner(text: &str) -> Vec<String> {
    let lowered = text.to_lowercase();
    let mut out = Vec::new();
    let mut current = String::new();
    for c in lowered.chars() {
        if is_word_char(c) {
            current.push(c);
        } else if !current.is_empty() {
            out.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

const TRANSLIT: [(char, &str); 33] = [
    ('а', "a"),
    ('б', "b"),
    ('в', "v"),
    ('г', "g"),
    ('д', "d"),
    ('е', "e"),
    ('ё', "e"),
    ('ж', "zh"),
    ('з', "z"),
    ('и', "i"),
    ('й', "y"),
    ('к', "k"),
    ('л', "l"),
    ('м', "m"),
    ('н', "n"),
    ('о', "o"),
    ('п', "p"),
    ('р', "r"),
    ('с', "s"),
    ('т', "t"),
    ('у', "u"),
    ('ф', "f"),
    ('х', "kh"),
    ('ц', "ts"),
    ('ч', "ch"),
    ('ш', "sh"),
    ('щ', "shch"),
    ('ъ', ""),
    ('ы', "y"),
    ('ь', ""),
    ('э', "e"),
    ('ю', "yu"),
    ('я', "ya"),
];

fn translit_char(c: char) -> Option<&'static str> {
    TRANSLIT.iter().find(|(from, _)| *from == c).map(|(_, to)| *to)
}

/// Port of `translitRu` (`src/lib/search.ts:137`).
pub fn translit_ru(value: String) -> Result<String, String> {
    Ok(translit_ru_inner(&value))
}

fn translit_ru_inner(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.to_lowercase().chars() {
        match translit_char(c) {
            Some(mapped) => out.push_str(mapped),
            None => out.push(c),
        }
    }
    out
}

/// Port of `latinFold` (`src/lib/search.ts:152`).
pub fn latin_fold(value: String) -> Result<String, String> {
    Ok(latin_fold_inner(&value))
}

fn latin_fold_inner(value: &str) -> String {
    translit_ru_inner(value).replace('x', "ks")
}

const LAYOUT: [(char, char); 33] = [
    ('q', 'й'),
    ('w', 'ц'),
    ('e', 'у'),
    ('r', 'к'),
    ('t', 'е'),
    ('y', 'н'),
    ('u', 'г'),
    ('i', 'ш'),
    ('o', 'щ'),
    ('p', 'з'),
    ('[', 'х'),
    (']', 'ъ'),
    ('a', 'ф'),
    ('s', 'ы'),
    ('d', 'в'),
    ('f', 'а'),
    ('g', 'п'),
    ('h', 'р'),
    ('j', 'о'),
    ('k', 'л'),
    ('l', 'д'),
    (';', 'ж'),
    ('\'', 'э'),
    ('z', 'я'),
    ('x', 'ч'),
    ('c', 'с'),
    ('v', 'м'),
    ('b', 'и'),
    ('n', 'т'),
    ('m', 'ь'),
    (',', 'б'),
    ('.', 'ю'),
    ('`', 'ё'),
];

fn layout_char(c: char) -> Option<char> {
    LAYOUT.iter().find(|(from, _)| *from == c).map(|(_, to)| *to)
}

/// Port of `layoutToRu` (`src/lib/search.ts:197`).
pub fn layout_to_ru(value: String) -> Result<String, String> {
    let mut out = String::with_capacity(value.len());
    for c in value.to_lowercase().chars() {
        out.push(layout_char(c).unwrap_or(c));
    }
    Ok(out)
}

/// Окончания, длинные первыми — побеждает самое длинное совпадение.
const ENDINGS: [&str; 103] = [
    "иями", "ными", "ного", "ному", "ский", "ская", "ское", "ские", "ских", "ским", "ться", "ями", "ами", "ыми", "ими", "иях", "иям", "ием", "ого", "его", "ому", "ему", "ную", "ный", "ная", "ное", "ные", "ных", "ным", "тся", "ать", "ять", "ить", "еть", "уть", "ала", "яла", "ила", "ела", "ыла", "али", "яли", "или", "ели", "ыли", "ает", "яет", "ают", "яют", "ует", "уют", "ишь", "ешь", "ите", "ете", "юю", "ая", "яя", "ое", "ее", "ые", "ие", "ый", "ий", "ой", "ей", "ых", "их", "ым", "им", "ом", "ем", "ов", "ев", "ам", "ям", "ах", "ях", "ия", "ии", "ию", "ал", "ял", "ил", "ел", "ыл", "ат", "ят", "ут", "ют", "ит", "ла", "ло", "ли", "ую", "а", "я", "ы", "и", "у", "ю", "е", "о",
];

fn is_cyrillic(c: char) -> bool {
    ('\u{0400}'..='\u{04FF}').contains(&c) || ('\u{0500}'..='\u{052F}').contains(&c)
}

/// Port of `stemRu` (`src/lib/search.ts:331`).
pub fn stem_ru(word: String) -> Result<String, String> {
    Ok(stem_ru_inner(&word))
}

fn stem_ru_inner(word: &str) -> String {
    let w = fold_yo(&word.to_lowercase());
    let len = utf16_len(&w);
    if len < 5 || !w.chars().any(is_cyrillic) {
        return w;
    }
    // Мягкий знак и множественное «-ли» теряют одну букву, а не окончание из списка.
    if w.ends_with('ь') || w.ends_with("ли") {
        let mut chars: Vec<char> = w.chars().collect();
        chars.pop();
        return chars.into_iter().collect();
    }
    for ending in ENDINGS {
        let ending_len = utf16_len(ending);
        if len < ending_len || len - ending_len < 4 {
            continue;
        }
        if w.ends_with(ending) {
            return cut_utf16(&w, len - ending_len);
        }
    }
    w
}

/// Префикс длиной `units` единиц UTF-16 — как `slice(0, n)` в JS.
fn cut_utf16(text: &str, units_wanted: usize) -> String {
    let mut out = String::new();
    let mut used = 0;
    for c in text.chars() {
        let width = c.len_utf16();
        if used + width > units_wanted {
            break;
        }
        out.push(c);
        used += width;
    }
    out
}

/// Port of `stemsOf` (`src/lib/search.ts:349`).
pub fn stems_of(words: Vec<String>) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for word in words {
        let stem = stem_ru_inner(&word);
        if !out.contains(&stem) {
            out.push(stem);
        }
    }
    Ok(out)
}

/// Две строки под матрицу Левенштейна: на keystroke их тысячи, аллокация на
/// каждую пару слов стоила дороже самой правки.
struct Scratch {
    prev: Vec<usize>,
    cur: Vec<usize>,
}

impl Scratch {
    fn new() -> Self {
        Self {
            prev: Vec::new(),
            cur: Vec::new(),
        }
    }

    /// Правка расстоянием по единицам UTF-16, если оно `<= max`.
    fn distance_units(&mut self, a: &[u16], b: &[u16], max: usize) -> Option<usize> {
        if a == b {
            return Some(0);
        }
        if a.len().abs_diff(b.len()) > max {
            return None;
        }
        self.prev.clear();
        self.prev.extend(0..=b.len());
        self.cur.clear();
        self.cur.resize(b.len() + 1, 0);
        for i in 1..=a.len() {
            self.cur[0] = i;
            let mut row_min = i;
            for j in 1..=b.len() {
                let delete = self.prev[j] + 1;
                let insert = self.cur[j - 1] + 1;
                let sub = self.prev[j - 1] + usize::from(a[i - 1] != b[j - 1]);
                let value = delete.min(insert).min(sub);
                self.cur[j] = value;
                if value < row_min {
                    row_min = value;
                }
            }
            // Левенштейн не убывает по строкам: дешевле бюджета уже не станет.
            if row_min > max {
                return None;
            }
            std::mem::swap(&mut self.prev, &mut self.cur);
        }
        if self.prev[b.len()] <= max {
            Some(self.prev[b.len()])
        } else {
            None
        }
    }
}

/// Правка расстоянием с границей `max` из JS: `max` бывает дробным,
/// отрицательным, `Infinity` и `NaN`, и каждое из этого меняет исход.
fn distance_units_f64(a: &[u16], b: &[u16], max: f64) -> f64 {
    if a == b {
        return 0.0;
    }
    if (a.len() as f64 - b.len() as f64).abs() > max {
        return f64::INFINITY;
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut cur: Vec<usize> = vec![0; b.len() + 1];
    for i in 1..=a.len() {
        cur[0] = i;
        let mut row_min = i;
        for j in 1..=b.len() {
            let delete = prev[j] + 1;
            let insert = cur[j - 1] + 1;
            let sub = prev[j - 1] + usize::from(a[i - 1] != b[j - 1]);
            let value = delete.min(insert).min(sub);
            cur[j] = value;
            if value < row_min {
                row_min = value;
            }
        }
        if row_min as f64 > max {
            return f64::INFINITY;
        }
        std::mem::swap(&mut prev, &mut cur);
    }
    if (prev[b.len()] as f64) <= max {
        prev[b.len()] as f64
    } else {
        f64::INFINITY
    }
}

/// `Math.min` в JS: `NaN` побеждает, а `f64::min` его пропускает.
fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) }
}

/// Port of `distanceWithin` (`src/lib/search.ts:359`).
pub fn distance_within(a: String, b: String, max: Option<f64>) -> Result<f64, String> {
    Ok(distance_units_f64(&units(&a), &units(&b), max.unwrap_or(2.0)))
}

/// Port of `typoBudget` (`src/lib/search.ts:386`).
pub fn typo_budget(token: String) -> Result<f64, String> {
    Ok(typo_budget_inner(&token) as f64)
}

fn typo_budget_inner(token: &str) -> usize {
    let length = chars_len(token);
    if length >= 7 {
        2
    } else if length >= 4 {
        1
    } else {
        0
    }
}

/// Лучшее расстояние от токена до любого из слов. Слово длиннее токена
/// сравнивается ещё и по первым `token.length` единицам.
fn best_word_in16(
    token: &[u16],
    words: &[Vec<u16>],
    max: usize,
    scratch: &mut Scratch,
) -> Option<usize> {
    let mut best = max + 1;
    for word in words {
        if let Some(distance) = scratch.distance_units(token, word, (best - 1).min(max))
            && distance < best
        {
            best = distance;
        }
        if word.len() > token.len() {
            let prefix_len = token.len();
            if let Some(distance) =
                scratch.distance_units(token, &word[..prefix_len], (best - 1).min(max))
                && distance < best
            {
                best = distance;
            }
        }
        if best == 0 {
            return Some(0);
        }
    }
    if best <= max { Some(best) } else { None }
}

/// Port of `bestWordIn` (`src/lib/search.ts:400`). `max` — как в JS: срок
/// бюджета сравнивается с расстоянием, поэтому `-1` возвращает `0` (лучший
/// результат стартует с `max + 1`), а `Infinity` пропускает любое расстояние.
pub fn best_word_in(token: String, words: Vec<String>, max: Option<f64>) -> Result<f64, String> {
    let max = max.unwrap_or(2.0);
    let token16 = units(&token);
    let mut best = max + 1.0;
    for word in &words {
        let word16 = units(word);
        let whole = distance_units_f64(&token16, &word16, js_min(max, best - 1.0));
        if whole < best {
            best = whole;
        }
        if word16.len() > token16.len() {
            let prefix = &word16[..token16.len()];
            let distance = distance_units_f64(&token16, prefix, js_min(max, best - 1.0));
            if distance < best {
                best = distance;
            }
        }
        if best == 0.0 {
            return Ok(0.0);
        }
    }
    Ok(if best <= max { best } else { f64::INFINITY })
}

/// Синонимы городов, ключ — нормализованное название без скобочного уточнения.
const CITY_ALIASES: [(&str, &[&str]); 6] = [
    ("москва", &["мск", "msk", "moscow"]),
    (
        "санкт-петербург",
        &["спб", "питер", "петербург", "spb", "piter", "petersburg"],
    ),
    ("екатеринбург", &["екб", "екат", "ekb"]),
    ("нижний новгород", &["нн"]),
    ("новосибирск", &["новосиб", "нск"]),
    ("набережные челны", &["челны"]),
];

fn aliases_for(city: &str) -> Vec<String> {
    CITY_ALIASES
        .iter()
        .find(|(name, _)| *name == city)
        .map(|(_, aliases)| aliases.iter().map(|a| (*a).to_string()).collect())
        .unwrap_or_default()
}

/// Синонимы запроса, ключ — основа слова.
const SYNONYMS: [(&str, &str); 29] = [
    ("сеньор", "senior"),
    ("синьор", "senior"),
    ("мидл", "middle"),
    ("джуниор", "junior"),
    ("джун", "junior"),
    ("джуниорск", "junior"),
    ("тимлид", "lead"),
    ("удаленк", "удалённо"),
    ("дистант", "удалённо"),
    ("дистанционк", "удалённо"),
    ("remote", "удалённо"),
    ("office", "офис"),
    ("hybrid", "гибрид"),
    ("marketplace", "маркетплейс"),
    ("fintech", "финтех"),
    ("гибридк", "гибрид"),
    ("тинькофф", "т-банк"),
    ("тинек", "т-банк"),
    ("tinkoff", "т-банк"),
    ("продакт", "продуктовый"),
    ("интерншип", "стажер"),
    ("питон", "python"),
    ("пайтон", "python"),
    ("эксел", "excel"),
    ("постгрес", "postgres"),
    ("кликхаус", "clickhouse"),
    ("саентист", "scientist"),
    ("сайентист", "scientist"),
    ("dashboard", "дашборд"),
];

fn synonym_of(stem: &str) -> Option<&'static str> {
    SYNONYMS
        .iter()
        .find(|(from, _)| *from == stem)
        .map(|(_, to)| *to)
}

/// Строит подготовленную запись из полей; общая часть `prepare` и движка.
fn build_row(
    item: Value,
    title_raw: &str,
    company_raw: &str,
    city_raw: &str,
    tags_raw: &[String],
    skills_raw: &[String],
) -> Prepared {
    let title = normalize(title_raw.to_string()).unwrap_or_default();
    let company = normalize(company_raw.to_string()).unwrap_or_default();
    let city = strip_parens(&normalize(city_raw.to_string()).unwrap_or_default());
    let tags: Vec<String> = tags_raw
        .iter()
        .filter(|tag| !tag.is_empty())
        .map(|tag| normalize(tag.clone()).unwrap_or_default())
        .collect();
    let skill_words: Vec<String> = skills_raw
        .iter()
        .filter(|skill| !skill.is_empty())
        .flat_map(|skill| words_of_inner(&normalize(skill.clone()).unwrap_or_default()))
        .collect();
    let title_words = words_of_inner(&title);
    let company_words = words_of_inner(&company);
    let city_words = words_of_inner(&city);
    let tag_words: Vec<String> = tags.iter().flat_map(|tag| words_of_inner(tag)).collect();
    let aliases = aliases_for(&city);
    let mut meta_words: Vec<String> = Vec::new();
    meta_words.extend(company_words.iter().cloned());
    meta_words.extend(city_words.iter().cloned());
    meta_words.extend(tag_words.iter().cloned());
    meta_words.extend(skill_words.iter().cloned());
    meta_words.extend(aliases.iter().cloned());
    let translit_hay = latin_fold_inner(&format!(
        "{} {} {}{}",
        company,
        city,
        tags.join(" "),
        if skills_raw.is_empty() {
            String::new()
        } else {
            format!(" {}", skills_raw.join(" "))
        }
    ));
    let mut row = Prepared {
        item,
        title_stems: stems_of_inner(&title_words),
        title_words,
        company_stems: stems_of_inner(&company_words),
        company,
        city_stems: stems_of_inner(&city_words),
        city,
        alias_stems: stems_of_inner(&aliases),
        aliases,
        tag_stems: stems_of_inner(&tag_words),
        tag_words,
        tag_text: fold_dashes_inner(&tags.join(" · ")),
        skill_stems: stems_of_inner(&skill_words),
        skill_words,
        meta_words,
        translit_title: latin_fold_inner(title_raw),
        translit_hay,
        title: title.clone(),
        title_words16: Vec::new(),
        meta_words16: Vec::new(),
    };
    row.freeze_units();
    row
}

fn stems_of_inner(words: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in words {
        let stem = stem_ru_inner(word);
        if !out.contains(&stem) {
            out.push(stem);
        }
    }
    out
}

/// `«Иваново (Ивановская область)»` → `«Иваново»`: `\s*\([^)]*\)\s*$`.
fn strip_parens(city: &str) -> String {
    let chars: Vec<char> = city.chars().collect();
    let mut end = chars.len();
    while end > 0 && is_js_space(chars[end - 1]) {
        end -= 1;
    }
    if end == 0 || chars[end - 1] != ')' {
        return js_trim(city).to_string();
    }
    let mut index = end - 1;
    let mut open = None;
    while index > 0 {
        index -= 1;
        if chars[index] == '(' {
            open = Some(index);
            break;
        }
    }
    let Some(open) = open else {
        return js_trim(city).to_string();
    };
    let mut start = open;
    while start > 0 && is_js_space(chars[start - 1]) {
        start -= 1;
    }
    let head: String = chars[..start].iter().collect();
    js_trim(&head).to_string()
}

/// Port of `prepare` (`src/lib/search.ts:476`).
pub fn prepare(item: Value, fields: Value) -> Result<Value, String> {
    let title = string_field(&fields, "title")?;
    let company = string_field(&fields, "company")?;
    let city = string_field(&fields, "city")?;
    let tags = match fields.get("tags") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|value| value.as_str().map(|text| text.to_string()))
            .collect::<Vec<String>>(),
        _ => return Err("TypeError: Cannot read properties of undefined (reading 'filter')".into()),
    };
    let skills = match fields.get("skills") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|value| value.as_str().map(|text| text.to_string()))
            .collect::<Vec<String>>(),
        _ => Vec::new(),
    };
    let row = build_row(item, &title, &company, &city, &tags, &skills);
    Ok(row.to_value())
}

fn string_field(fields: &Value, key: &str) -> Result<String, String> {
    match fields.get(key) {
        Some(Value::String(text)) => Ok(text.clone()),
        // В JS `(42).toLowerCase` и `undefined.toLowerCase` — одна и та же ошибка.
        _ => Err("TypeError: fields.toLowerCase is not a function".into()),
    }
}

/// Подстрокой ищутся только токены от трёх символов.
const SUBSTRING_MIN: usize = 3;
/// Префиксом — от двух.
const PREFIX_MIN: usize = 2;
/// Больше шести токенов запрос не различит.
const MAX_TOKENS: usize = 6;

fn in_field(len: usize) -> bool {
    // Двухбуквенные латинские термины («bi», «ml») границу слова получают от
    // `words_of`: «BI-аналитик» даёт слово `bi`. Подстрокой их пускать нельзя —
    // `go` находил «gosuslugi» и «Google», `ab` — «Reliability», `ci` —
    // «Scientist», `le` — «lead» и «middle» сразу.
    len >= SUBSTRING_MIN
}

struct TokenInfo {
    token: String,
    stem: String,
    len: usize,
    budget: usize,
    /// Транслит токена один на запрос, а не один на каждую запись индекса.
    latin: String,
}

/// Всё, что зависит только от токена, считается один раз на запрос.
fn token_infos(tokens: &[String]) -> Vec<TokenInfo> {
    tokens
        .iter()
        .map(|token| TokenInfo {
            stem: stem_ru_inner(token),
            len: chars_len(token),
            budget: typo_budget_inner(token),
            latin: latin_fold_inner(token),
            token: token.clone(),
        })
        .collect()
}

struct EntryScore {
    score: f64,
    matched: usize,
}

#[derive(Clone)]
struct Row {
    row: usize,
    score: f64,
    matched: usize,
}

/// Один порядок на все прогоны: больше совпавших токенов, затем сила совпадения,
/// затем исходный порядок.
fn by_strength(a: &Row, b: &Row) -> std::cmp::Ordering {
    b.matched
        .cmp(&a.matched)
        .then_with(|| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .then_with(|| a.row.cmp(&b.row))
}

fn score_entry(
    entry: &Prepared,
    infos: &[TokenInfo],
    token16: &WorldTokens,
    native: &mut Vec<bool>,
    scratch: &mut Scratch,
) -> EntryScore {
    let mut score = 0.0;
    let mut matched = 0usize;
    native.clear();

    for (at, info) in infos.iter().enumerate() {
        let token = info.token.as_str();
        let stem = info.stem.as_str();
        let len = info.len;
        let mut add = 0.0;

        // Заголовок — самый сильный сигнал.
        let mut title_add = 0.0;
        if entry.title == token {
            title_add = 6.0;
        } else if entry.title_stems.iter().any(|x| x == stem) {
            title_add = 5.0;
        } else if len >= PREFIX_MIN && entry.title.starts_with(token) {
            title_add = 4.0;
        } else if in_field(len) && entry.title.contains(token) {
            title_add = 3.0;
        }
        add += title_add;

        let mut company_add = 0.0;
        if entry.company == token {
            company_add = 3.0;
        } else if entry.company_stems.iter().any(|x| x == stem) {
            company_add = 2.5;
        } else if in_field(len) && entry.company.contains(token) {
            company_add = 2.0;
        }
        add += company_add;

        // Синоним города выше самого города: «спб» — осознанный ввод.
        let mut city_add = 0.0;
        if entry.aliases.iter().any(|x| x == token) || entry.alias_stems.iter().any(|x| x == stem) {
            city_add = 4.0;
        } else if entry.city == token {
            city_add = 3.0;
        } else if entry.city_stems.iter().any(|x| x == stem) {
            city_add = 2.5;
        } else if in_field(len) && entry.city.contains(token) {
            city_add = 2.0;
        }
        add += city_add;

        // Роль, опыт, формат, грейд — подписи из интерфейса.
        let mut tag_add = 0.0;
        if entry.tag_words.iter().any(|x| x == token) {
            tag_add = 2.0;
        } else if utf16_len(stem) >= 3
            && entry
                .tag_stems
                .iter()
                .any(|x| x == stem || x.starts_with(stem))
        {
            tag_add = 1.5;
        } else if in_field(len) && entry.tag_words.iter().any(|x| x.contains(token)) {
            tag_add = 1.0;
        }
        // Диапазон опыта живёт в подписи одним куском («3–6 лет»).
        if tag_add == 0.0 && len >= 3 && token.contains('-') && entry.tag_text.contains(token) {
            tag_add = 2.0;
        }
        add += tag_add;

        // Навыки из карточки: тот же тир, что и подписи, но ниже.
        let mut skill_add = 0.0;
        if entry.skill_words.iter().any(|x| x == token) {
            skill_add = 1.5;
        } else if utf16_len(stem) >= 3
            && entry
                .skill_stems
                .iter()
                .any(|x| x == stem || x.starts_with(stem))
        {
            skill_add = 1.25;
        } else if in_field(len) && entry.skill_words.iter().any(|x| x.contains(token)) {
            skill_add = 1.0;
        }
        add += skill_add;

        let native_hit = title_add + company_add + city_add + tag_add + skill_add > 0.0;

        // Опечатка закрывает дыру, но никогда не обгоняет литеральное совпадение.
        if info.budget > 0 {
            if title_add == 0.0 {
                match best_word_in16(
                    &token16.tokens[at],
                    &entry.title_words16,
                    info.budget,
                    scratch,
                ) {
                    Some(1) => add += 2.0,
                    Some(2) => add += 1.0,
                    _ => {}
                }
            }
            if !native_hit
                && best_word_in16(
                    &token16.tokens[at],
                    &entry.meta_words16,
                    info.budget,
                    scratch,
                ) == Some(1)
            {
                add += 1.0;
            }
        }

        if add == 0.0 {
            // Транслит — последняя линия: «analitik» → «Аналитик».
            let latin = &info.latin;
            // Длины здесь в единицах UTF-16: транслит «😀» — два символа, как в JS.
            if utf16_len(latin) >= 2 {
                if entry.translit_title == *latin {
                    add += 3.0;
                } else if utf16_len(latin) >= 3 && entry.translit_title.contains(latin) {
                    add += 2.0;
                } else if utf16_len(latin) >= 3 && entry.translit_hay.contains(latin) {
                    add += 1.0;
                }
            }
        }

        if add > 0.0 {
            matched += 1;
            score += add;
        }
        native.push(native_hit);
    }

    EntryScore { score, matched }
}

/// Токены запроса в UTF-16: сравнение идёт по тем же единицам, что `a[i]` в JS.
struct WorldTokens {
    tokens: Vec<Vec<u16>>,
}

impl WorldTokens {
    fn new(tokens: &[String]) -> Self {
        Self {
            tokens: tokens.iter().map(|token| units(token)).collect(),
        }
    }
}

struct RunResult {
    items: Vec<usize>,
    native_counts: Vec<usize>,
    rows: Vec<Row>,
}

/// Прогон одного набора токенов. `native_counts` — сколько записей совпало с
/// каждым токеном буквально; ноль означает, что токен попал в результат только
/// опечаткой или транслитом, и его стоит исправить.
fn run(entries: &[Prepared], tokens: &[String], allowed: &[u8]) -> RunResult {
    let infos = token_infos(tokens);
    let token16 = WorldTokens::new(tokens);
    let mut native_counts = vec![0usize; tokens.len()];
    let mut native: Vec<bool> = Vec::with_capacity(tokens.len());
    let mut scratch = Scratch::new();
    let mut scored: Vec<Row> = Vec::with_capacity(entries.len());
    for (index, entry) in entries.iter().enumerate() {
        if allowed.get(index).copied().unwrap_or(1) == 0 {
            continue;
        }
        let score = score_entry(entry, &infos, &token16, &mut native, &mut scratch);
        for (at, hit) in native.iter().enumerate() {
            if *hit {
                native_counts[at] += 1;
            }
        }
        scored.push(Row {
            row: index,
            score: score.score,
            matched: score.matched,
        });
    }
    // Сначала AND: только если он пуст, в дело идёт частичное совпадение.
    let mut strict: Vec<Row> = scored
        .iter()
        .filter(|row| row.matched == tokens.len())
        .cloned()
        .collect();
    if strict.is_empty() {
        strict = scored.into_iter().filter(|row| row.matched > 0).collect();
    }
    strict.sort_by(by_strength);
    RunResult {
        items: strict.iter().map(|row| row.row).collect(),
        native_counts,
        rows: strict,
    }
}

/// Словарь индекса — все слова заголовков и мета-полей со счётчиком записей.
/// Порядок вставки важен: при равном весе `correctToken` оставляет первое слово.
fn build_vocabulary(entries: &[Prepared], allowed: &[u8]) -> Vec<(String, usize)> {
    let mut position: HashMap<String, usize> = HashMap::new();
    let mut counts: Vec<(String, usize)> = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        if allowed.get(index).copied().unwrap_or(1) == 0 {
            continue;
        }
        let mut seen: HashMap<&str, ()> = HashMap::new();
        for word in entry.title_words.iter().chain(entry.meta_words.iter()) {
            if seen.insert(word.as_str(), ()).is_some() {
                continue;
            }
            match position.get(word.as_str()) {
                Some(at) => counts[*at].1 += 1,
                None => {
                    position.insert(word.clone(), counts.len());
                    counts.push((word.clone(), 1));
                }
            }
        }
    }
    counts
}

/// Бюджет коррекции строже обычной опечатки: там промах стоит одного места в
/// списке, здесь — всего запроса.
fn correction_budget(token: &str) -> usize {
    let length = chars_len(token);
    if length >= 9 {
        2
    } else if length >= 4 {
        1
    } else {
        0
    }
}

/// Ближайшее слово индекса для токена без единого буквального совпадения.
fn correct_token(token: &str, vocabulary: &[(String, usize)]) -> Option<String> {
    let budget = correction_budget(token);
    if budget == 0 {
        return None;
    }
    let first_token_char = token.chars().next()?;
    let token16 = units(token);
    let mut scratch = Scratch::new();
    let mut best: Option<(String, usize, usize)> = None;
    for (word, weight) in vocabulary {
        if *weight < 2 {
            continue;
        }
        if !word.starts_with(first_token_char) {
            continue;
        }
        let distance = match scratch.distance_units(&token16, &units(word), budget) {
            Some(value) if value > 0 => value,
            _ => continue,
        };
        let better = match &best {
            None => true,
            Some((_, best_distance, best_weight)) => {
                distance < *best_distance || (distance == *best_distance && weight > best_weight)
            }
        };
        if better {
            best = Some((word.clone(), distance, *weight));
        }
    }
    best.map(|(word, _, _)| word)
}

fn split_tokens(tokens: &[String]) -> Option<Vec<String>> {
    let mut parts: Vec<String> = Vec::new();
    let mut changed = false;
    for token in tokens {
        let pieces: Vec<String> = token
            .split(['-', '/', '|', ',', ';', ':', '(', ')', '[', ']', '«', '»', '"'])
            .filter(|piece| !piece.is_empty())
            .map(|piece| piece.to_string())
            .collect();
        if pieces.len() > 1 {
            changed = true;
            parts.extend(pieces);
        } else {
            parts.push(token.clone());
        }
    }
    if changed && !parts.is_empty() { Some(parts) } else { None }
}

/// Синонимы: в индекс уходит свёрнутая форма, пользователю показывается
/// написанная («удалённо», а не «удаленно»).
fn synonym_tokens(tokens: &[String]) -> Option<(Vec<String>, Vec<String>)> {
    let mut changed = false;
    let display: Vec<String> = tokens
        .iter()
        .map(|token| match synonym_of(&stem_ru_inner(token)) {
            Some(mapped) => {
                changed = true;
                mapped.to_string()
            }
            None => token.clone(),
        })
        .collect();
    if !changed {
        return None;
    }
    let normalized = display
        .iter()
        .map(|token| normalize(token.clone()).unwrap_or_default())
        .collect();
    Some((normalized, display))
}

/// Предлоги и союзы: в многословном запросе они ничего не различают.
const STOP: [&str; 28] = [
    "на", "в", "во", "с", "со", "у", "о", "об", "обо", "по", "для", "и", "или", "не", "до", "от", "при", "за", "к", "ко", "же", "а", "но", "что", "как", "где", "ли", "это",
];

fn is_stop(token: &str) -> bool {
    STOP.contains(&token)
}

/// Port of `tokenize` (`src/lib/search.ts:791`).
fn tokenize(query: &str) -> Vec<String> {
    let folded = fold_dashes_inner(js_trim(query));
    let all: Vec<String> = folded
        .split(is_js_space)
        .filter(|part| !part.is_empty())
        .map(|part| normalize(part.to_string()).unwrap_or_default())
        .filter(|part| !part.is_empty())
        .collect();
    // Потолок — ПОСЛЕ выброса служебных слов, иначе предлоги занимают шесть
    // мест и значимое слово теряется: «и в на с у о по аналитик».
    let meaningful: Vec<String> = all
        .iter()
        .filter(|token| chars_len(token) > 1 && !is_stop(token))
        .cloned()
        .collect();
    let selected = if meaningful.is_empty() { all } else { meaningful };
    selected.into_iter().take(MAX_TOKENS).collect()
}

/// Меньше этого числа буквальных совпадений запрос считается «тонким».
const THIN_RESULTS: usize = 5;
/// Ступень раскладки трогает только токены от четырёх символов.
const LAYOUT_MIN: usize = 4;
/// И не меньше двух записей на выходе.
const LAYOUT_RESULTS: usize = 2;

fn merge_runs(runs: Vec<Vec<Row>>) -> Vec<usize> {
    let mut best: HashMap<usize, Row> = HashMap::new();
    for rows in runs {
        for row in rows {
            match best.get(&row.row) {
                Some(prev) if by_strength(&row, prev) != std::cmp::Ordering::Less => {}
                _ => {
                    best.insert(row.row, row);
                }
            }
        }
    }
    let mut rows: Vec<Row> = best.into_values().collect();
    rows.sort_by(by_strength);
    rows.into_iter().map(|row| row.row).collect()
}

fn is_ascii_token(token: &str) -> bool {
    !token.is_empty()
        && token
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

/// Что попадает в `corrected`: пустой запрос его вовсе не возвращает, а
/// проигранная лестница возвращает именно `undefined`.
enum Corrected {
    Absent,
    Undefined,
    Text(String),
}

/// Порядок совпадений и то, что сказать пользователю о его запросе.
fn rank_rows(
    entries: &[Prepared],
    allowed: &[u8],
    query: &str,
) -> (Vec<usize>, Vec<String>, Corrected) {
    let typed = tokenize(query);
    if typed.is_empty() {
        let all = (0..entries.len())
            .filter(|index| allowed.get(*index).copied().unwrap_or(1) != 0)
            .collect();
        return (all, Vec::new(), Corrected::Absent);
    }

    let direct = run(entries, &typed, allowed);
    let thin = direct.items.len() < THIN_RESULTS;
    let native_gap = direct.native_counts.contains(&0);
    let typed_joined = typed.join(" ");

    // 1. Раскладка.
    if typed.iter().all(|token| is_ascii_token(token) && chars_len(token) >= LAYOUT_MIN)
        && direct.native_counts.iter().all(|count| *count == 0)
    {
        let swapped = tokenize(&layout_to_ru(typed_joined.clone()).unwrap_or_default());
        if !swapped.is_empty() && swapped.join(" ") != typed_joined {
            let retry = run(entries, &swapped, allowed);
            if retry.items.len() >= LAYOUT_RESULTS {
                let message = Corrected::Text(swapped.join(" "));
                return (retry.items, swapped, message);
            }
        }
    }

    if thin || native_gap {
        // 2. Синонимы: запрос расширяется, а не исправляется.
        if let Some((normalized, display)) = synonym_tokens(&typed) {
            let mut mapped = normalized.clone();
            let mut shown = display.clone();
            // Токен, которого синоним не касается и который буквально не
            // нашёлся, чиним тем же словарём здесь же: иначе объявленная строка
            // остаётся с опечаткой («сеньор аналатик» → «senior аналатик»).
            let gaps: Vec<bool> = typed
                .iter()
                .enumerate()
                .map(|(at, token)| {
                    mapped[at] == *token
                        && direct.native_counts[at] == 0
                        && correction_budget(token) > 0
                })
                .collect();
            if gaps.iter().any(|gap| *gap) {
                let vocabulary = build_vocabulary(entries, allowed);
                for (at, gap) in gaps.iter().enumerate() {
                    if !*gap {
                        continue;
                    }
                    if let Some(fixed) = correct_token(&typed[at], &vocabulary) {
                        mapped[at] = fixed.clone();
                        shown[at] = fixed;
                    }
                }
            }
            let retry = run(entries, &mapped, allowed);
            if !retry.items.is_empty() {
                let items = merge_runs(vec![direct.rows.clone(), retry.rows]);
                let mut tokens: Vec<String> = typed.clone();
                for token in mapped {
                    if !tokens.contains(&token) {
                        tokens.push(token);
                    }
                }
                return (items, tokens, Corrected::Text(shown.join(" ")));
            }
        }
    }

    {
        // 3. Опечатка: токен без БУКВАЛЬНОГО совпадения и с бюджетом правки.
        //    Порог «меньше пяти строк» не годится: нечёткий проход сам набирает
        //    сотни строк, и ступень не включалась на настоящем снимке.
        let fixable: Vec<bool> = typed
            .iter()
            .enumerate()
            .map(|(at, token)| {
                direct.native_counts[at] == 0 && correction_budget(token) > 0
            })
            .collect();
        if fixable.iter().any(|flag| *flag) {
            let vocabulary = build_vocabulary(entries, allowed);
            let mut corrected: Vec<String> = typed.clone();
            let mut changed = false;
            for (at, token) in typed.iter().enumerate() {
                if !fixable[at] {
                    continue;
                }
                if let Some(fixed) = correct_token(token, &vocabulary) {
                    corrected[at] = fixed;
                    changed = true;
                }
            }
            if changed {
                let fixed = run(entries, &corrected, allowed);
                if !fixed.items.is_empty() {
                    let announce = corrected.join(" ") != typed_joined;
                    let message = if announce {
                        Corrected::Text(corrected.join(" "))
                    } else {
                        Corrected::Undefined
                    };
                    return (fixed.items, corrected, message);
                }
            }
        }
    }

    if !direct.items.is_empty() {
        return (direct.items, typed, Corrected::Undefined);
    }

    // 4. Пунктуация внутри токена: «продакт-менеджер», «дата-инженер».
    if let Some(parts) = split_tokens(&typed) {
        let split = run(entries, &parts, allowed);
        if !split.items.is_empty() {
            return (split.items, parts, Corrected::Undefined);
        }
    }

    (direct.items, typed, Corrected::Undefined)
}

/// Port of `rank` (`src/lib/search.ts:857`): записи приходят готовыми, как JSON.
pub fn rank(entries: Vec<Value>, query: String) -> Result<Value, String> {
    let mut rows: Vec<Prepared> = Vec::with_capacity(entries.len());
    for entry in entries {
        rows.push(Prepared::from_value(&entry)?);
    }
    let allowed = vec![1u8; rows.len()];
    let (order, tokens, corrected) = rank_rows(&rows, &allowed, &query);
    let items: Vec<Value> = order.into_iter().map(|index| rows[index].item.clone()).collect();
    let mut out = serde_json::Map::new();
    out.insert("items".into(), Value::Array(items));
    out.insert(
        "tokens".into(),
        Value::Array(tokens.into_iter().map(Value::String).collect()),
    );
    // `corrected: undefined` — это значение, а не отсутствие ключа: так его
    // записал `record`, и так его ждёт `diff`.
    match corrected {
        Corrected::Absent => {}
        Corrected::Undefined => {
            out.insert("corrected".into(), json!({"$undefined": true}));
        }
        Corrected::Text(text) => {
            out.insert("corrected".into(), Value::String(text));
        }
    }
    Ok(Value::Object(out))
}

// --- Движок: индекс живёт в памяти wasm между keystroke -----------------------

use wasm_bindgen::prelude::*;

/// Подготовленный индекс снимка. Строка — `[title, company, city, [tags]]`
/// или `[title, company, city, [tags], [skills]]`; запись на входе одна, на
/// запрос — только текст и маска допустимых строк.
#[wasm_bindgen]
pub struct SearchEngine {
    rows: Vec<Prepared>,
}

#[wasm_bindgen]
impl SearchEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(rows_json: String) -> Result<SearchEngine, JsError> {
        let raw: Vec<Value> =
            serde_json::from_str(&rows_json).map_err(|e| JsError::new(&format!("TypeError: {e}")))?;
        let mut rows = Vec::with_capacity(raw.len());
        for row in &raw {
            let fields = row
                .as_array()
                .ok_or_else(|| JsError::new("TypeError: row is not an array"))?;
            if fields.len() < 4 {
                return Err(JsError::new("TypeError: row needs 4 fields"));
            }
            let title = fields[0].as_str().unwrap_or_default();
            let company = fields[1].as_str().unwrap_or_default();
            let city = fields[2].as_str().unwrap_or_default();
            let tags: Vec<String> = fields[3]
                .as_array()
                .map(|list| {
                    list.iter()
                        .filter_map(|tag| tag.as_str().map(|text| text.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            // Навыки — необязательное пятое поле: старый индекс из четырёх
            // элементов остаётся валидным, а карта шлёт пятое, когда файл
            // `skills.json` догрузился.
            let skills: Vec<String> = fields
                .get(4)
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(|skill| skill.as_str().map(|text| text.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            rows.push(build_row(Value::Null, title, company, city, &tags, &skills));
        }
        Ok(SearchEngine { rows })
    }

    /// `{order: number[], tokens: string[], corrected?: string}` — JSON текстом.
    /// `allowed` — маска допустимых строк (1 — можно, 0 — отфильтрована).
    #[wasm_bindgen(js_name = "run")]
    pub fn run_query(&self, query: String, allowed: Option<Vec<u8>>) -> Result<String, JsError> {
        let mask = allowed.unwrap_or_default();
        let (order, tokens, corrected) = rank_rows(&self.rows, &mask, &query);
        let mut out = serde_json::Map::new();
        out.insert(
            "order".into(),
            Value::Array(order.into_iter().map(|index| json!(index)).collect()),
        );
        out.insert(
            "tokens".into(),
            Value::Array(tokens.into_iter().map(Value::String).collect()),
        );
        if let Corrected::Text(text) = corrected {
            out.insert("corrected".into(), Value::String(text));
        }
        serde_json::to_string(&Value::Object(out))
            .map_err(|e| JsError::new(&format!("Error: {e}")))
    }

    #[wasm_bindgen(js_name = "size")]
    pub fn size(&self) -> u32 {
        self.rows.len() as u32
    }
}
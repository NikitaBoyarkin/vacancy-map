/**
 * Словарь данных: значения из снимка, которые читатель видит как подпись.
 *
 * Роль, опыт и формат работы — это значения поля hh, а не наш текст, поэтому
 * они лежат здесь, а не в словаре разделов: одна и та же строка «офис / гибрид»
 * встречается на карте, на доске, в графе и на странице вакансии. Четыре копии
 * перевода разошлись бы на первой правке.
 *
 * Русская ветка возвращает значение как есть — это и есть подпись hh, и
 * переписывать её не нужно.
 */

import type { Lang } from "./lang";

/** Пять ролей снимка (`ROLES` в `src/lib/aggregates.ts`). */
const ROLE_EN: Record<string, string> = {
  продуктовый: "Product",
  данные: "Data",
  "BI и веб": "BI & web",
  системный: "Systems",
  другое: "Other",
};

/** Поле `experience` в снимке — четыре значения. */
const EXPERIENCE_EN: Record<string, string> = {
  "без опыта": "No experience",
  "1–3 года": "1–3 years",
  "3–6 лет": "3–6 years",
  "6+ лет": "6+ years",
  "не указан": "Not specified",
};

/**
 * Формат работы составной: «офис / удалённо / гибрид». Переводится по частям,
 * иначе таблица пришлось бы писать на все 9 встреченных комбинаций.
 */
const WORKPLACE_EN: Record<string, string> = {
  офис: "On-site",
  удалённо: "Remote",
  гибрид: "Hybrid",
  разъездная: "Field",
  "не указан": "Not specified",
};

export function roleLabel(lang: Lang, role: string): string {
  return lang === "en" ? (ROLE_EN[role] ?? role) : role;
}

export function experienceLabel(lang: Lang, experience: string): string {
  return lang === "en" ? (EXPERIENCE_EN[experience] ?? experience) : experience;
}

export function workplaceLabel(lang: Lang, workplace: string): string {
  if (lang === "ru") return workplace;
  return workplace
    .split("/")
    .map((part) => part.trim())
    .map((part) => WORKPLACE_EN[part] ?? part)
    .join(" / ");
}

/** Грейд уже латиницей (`senior`), английскому нужна заглавная. */
export function gradeLabel(lang: Lang, grade: string | null | undefined): string {
  if (!grade) return "";
  return lang === "en" ? grade.charAt(0).toUpperCase() + grade.slice(1) : grade;
}

/**
 * Названия городов на английском.
 *
 * Это не перевод, а экзоним: «Москва» — Moscow, «Санкт-Петербург» — Saint
 * Petersburg. Для городов без устоявшегося английского имени работает
 * транслитерация, поэтому карточка вакансии в Орле не остаётся с кириллицей
 * посреди английского предложения.
 */
const CITY_EN: Record<string, string> = {
  Москва: "Moscow",
  "Санкт-Петербург": "Saint Petersburg",
  Екатеринбург: "Yekaterinburg",
  Казань: "Kazan",
  Новосибирск: "Novosibirsk",
  "Нижний Новгород": "Nizhny Novgorod",
  Ижевск: "Izhevsk",
  Пермь: "Perm",
  Краснодар: "Krasnodar",
  Челябинск: "Chelyabinsk",
  Воронеж: "Voronezh",
  Тюмень: "Tyumen",
  Владимир: "Vladimir",
  Омск: "Omsk",
  Владивосток: "Vladivostok",
  Самара: "Samara",
  Уфа: "Ufa",
  Ростов: "Rostov",
  "Ростов-на-Дону": "Rostov-on-Don",
  Красноярск: "Krasnoyarsk",
  Саратов: "Saratov",
  "Нижний Тагил": "Nizhny Tagil",
  Калининград: "Kaliningrad",
  Тула: "Tula",
  Сочи: "Sochi",
  Ярославль: "Yaroslavl",
  Иркутск: "Irkutsk",
  Хабаровск: "Khabarovsk",
  "Московская область": "Moscow Oblast",
  "Ленинградская область": "Leningrad Oblast",
};

/**
 * Транслитерация по BGN/PCGN — приближение, а не стандарт: она нужна только
 * для городов, у которых нет английского имени, и только в подписи, не в
 * адресе страницы.
 */
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh",
  щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function translit(value: string): string {
  let out = "";
  for (const char of value) {
    const lower = char.toLowerCase();
    const mapped = TRANSLIT[lower];
    if (mapped === undefined) {
      out += char;
    } else if (char !== lower) {
      out += mapped.charAt(0).toUpperCase() + mapped.slice(1);
    } else {
      out += mapped;
    }
  }
  return out;
}

/** Подпись города: экзоним, если он есть, иначе транслитерация. */
export function cityLabel(lang: Lang, city: string): string {
  if (lang === "ru") return city;
  // Города в снимке бывают с уточнением в скобках: «Щербинка (Москва)».
  // Переводим обе половины — иначе получается «Shcherbinka (Moskva)»:
  // транслит там, где у места есть настоящее английское имя.
  const narrowed = city.match(/^(.*?)\s*\((.+)\)\s*$/);
  if (narrowed) {
    return `${cityLabel(lang, narrowed[1].trim())} (${cityLabel(lang, narrowed[2].trim())})`;
  }
  return CITY_EN[city] ?? translit(city);
}

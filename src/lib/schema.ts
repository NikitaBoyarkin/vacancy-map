/**
 * schema.org-блоки страниц. Чистые функции, без `astro:*` и `fs`, — поэтому
 * проверяются bun-тестом, а не глазами в `<head>`.
 *
 * До этого файла `Base.astro` печатал `Dataset` на всех 700 страницах, включая
 * 404 и список вакансий. `Dataset` честен только для карты и `/eda/`: они и
 * правда публикуют набор данных. Страница вакансии — `JobPosting`, страница
 * работодателя — `Organization`, индекс — `CollectionPage` с `ItemList`.
 *
 * Все `url` здесь абсолютные: относительный `@id` поисковик игнорирует.
 */

export type JsonLd = Record<string, unknown>;

const CONTEXT = "https://schema.org";

/**
 * Язык блока разметки. Сайт двуязычный, и `inLanguage: "ru-RU"` на английской
 * странице — такая же ошибка, как `<html lang="ru">` на ней: поисковик
 * относит страницу не к тому языку. Параметр необязательный, чтобы старые
 * вызовы собирались, но страница с переводом обязана его передать.
 */
type Lang = "ru" | "en";

const inLanguage = (lang: Lang = "ru") => (lang === "en" ? "en-US" : "ru-RU");

export const AUTHOR = {
  "@type": "Person",
  name: "Никита Бояркин",
  url: "https://nikitaboyarkin.github.io",
};

export type JobRow = {
  id: number;
  title?: string;
  company: string;
  city: string;
  published: string;
  salaryFrom?: number | null;
  salaryTo?: number | null;
  currency?: string | null;
  workplace?: string;
};

/** Набор данных снимка: карта и `/eda/` — единственные страницы, где это правда. */
export function dataset(input: {
  name: string;
  description: string;
  url: string;
  snapshot: string;
  lang?: Lang;
}): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "Dataset",
    name: input.name,
    description: input.description,
    url: input.url,
    creator: AUTHOR,
    isBasedOn: "https://hh.ru",
    temporalCoverage: input.snapshot,
    dateModified: input.snapshot,
    spatialCoverage: input.lang === "en" ? "Russia" : "Россия",
    inLanguage: inLanguage(input.lang),
    license: "https://github.com/NikitaBoyarkin/vacancy-map",
  };
}

export function webPage(input: {
  name: string;
  description: string;
  url: string;
  lang?: Lang;
}): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "WebPage",
    name: input.name,
    description: input.description,
    url: input.url,
    inLanguage: inLanguage(input.lang),
  };
}

/** Цепочка крошек. Последний элемент — текущая страница, без `item`. */
export function breadcrumbList(items: { name: string; url?: string }[]): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      ...(item.url ? { item: item.url } : {}),
    })),
  };
}

function itemListBody(items: { name: string; url: string }[]): JsonLd {
  return {
    "@type": "ItemList",
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: item.url,
    })),
  };
}

/**
 * Самодостаточный `ItemList` — с `@context`, потому что `Base` пишет каждый блок
 * в отдельный `<script>`. Для вложения в `CollectionPage` нужен `itemListBody`:
 * контекст там даёт родитель.
 */
export function itemList(items: { name: string; url: string }[]): JsonLd {
  return { "@context": CONTEXT, ...itemListBody(items) };
}

export function collectionPage(input: {
  name: string;
  description: string;
  url: string;
  items: { name: string; url: string }[];
  lang?: Lang;
}): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "CollectionPage",
    name: input.name,
    description: input.description,
    url: input.url,
    inLanguage: inLanguage(input.lang),
    mainEntity: itemListBody(input.items),
  };
}

export function organization(name: string, url: string): JsonLd {
  return { "@context": CONTEXT, "@type": "Organization", name, url };
}

/**
 * `JobPosting`. Вилка попадает в `baseSalary` только для рублей: валютную
 * вакансию нельзя выдать за рублёвую, а `currency` в разметке — часть числа.
 * `datePosted` обязателен, поэтому берётся из `published` заметки.
 */
export function jobPosting(
  row: JobRow,
  url: string,
  description?: string,
  lang: Lang = "ru",
): JsonLd {
  const block: JsonLd = {
    "@context": CONTEXT,
    "@type": "JobPosting",
    title: row.title ?? "Вакансия аналитика",
    datePosted: row.published,
    url,
    identifier: { "@type": "PropertyValue", name: "hh.ru", value: String(row.id) },
    hiringOrganization: { "@type": "Organization", name: row.company?.trim() || "не указана" },
    jobLocation: {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressLocality: row.city, addressCountry: "RU" },
    },
    inLanguage: inLanguage(lang),
  };
  if (description) block.description = description;
  if (row.workplace && row.workplace.includes("удал")) block.jobLocationType = "TELECOMMUTE";

  const isRub = row.currency === "RUR" || row.currency == null;
  const from = row.salaryFrom ?? null;
  const to = row.salaryTo ?? null;
  if (isRub && (from != null || to != null)) {
    block.baseSalary = {
      "@type": "MonetaryAmount",
      currency: "RUB",
      value: {
        "@type": "QuantitativeValue",
        ...(from != null ? { minValue: from } : {}),
        ...(to != null ? { maxValue: to } : {}),
        unitText: "MONTH",
      },
    };
  }
  return block;
}
